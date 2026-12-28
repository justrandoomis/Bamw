import { computeTrimBox, type TrimBox } from "../imageTrim";

// Version covers the sample grid, alpha compositing, bit order and colour depth.
export const COVER_ALGORITHM = 1;
export const COVER_MAX_BYTES = 8 * 1024 * 1024;
export const COVER_ROLES = ["front-box", "square-card", "detail-cover"] as const;
export type CoverEntry = [productId: string, role: number, hash: string];
export type CoverIndex = { algorithm: number; version: string; entries: CoverEntry[] };

export function validateCoverIndex(value: unknown): CoverIndex {
  const data = value as Partial<CoverIndex> | null;
  const invalid = () => new Error("Invalid cover index");
  if (
    !data ||
    data.algorithm !== COVER_ALGORITHM ||
    typeof data.version !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.version) ||
    Object.keys(data).length !== 3 ||
    !Array.isArray(data.entries) ||
    !data.entries.length ||
    data.entries.length > 45000
  )
    throw invalid();
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (!Array.isArray(entry) || entry.length !== 3) throw invalid();
    const [id, role, hash] = entry;
    if (
      typeof id !== "string" ||
      !/^[^\s\p{Cc}]{1,160}$/u.test(id) ||
      !Number.isInteger(role) ||
      role < 0 ||
      role >= COVER_ROLES.length ||
      typeof hash !== "string" ||
      !/^[a-f0-9]{80}$/.test(hash) ||
      seen.has(role + id)
    )
      throw invalid();
    seen.add(role + id);
  }
  return value as CoverIndex;
}

type Pixels = Uint8ClampedArray | Uint8Array;
const cos = Array.from({ length: 8 }, (_, k) =>
  Array.from({ length: 32 }, (_, x) => Math.cos(((x + 0.5) * k * Math.PI) / 32)),
);
const whole = { left: 0, top: 0, width: 1, height: 1 };

function pack(values: number[], pivot: number) {
  let result = "";
  for (let i = 0; i < values.length; i += 4) {
    let nibble = 0;
    for (let j = i; j < i + 4; j++) nibble = (nibble << 1) | Number(values[j] > pivot);
    result += nibble.toString(16);
  }
  return result;
}

function lowFrequencies(luma: Float64Array) {
  // Separable low 8x8 DCT-II. DC is excluded from both the pivot and bitset.
  const horizontal = new Float64Array(32 * 8);
  for (let y = 0; y < 32; y++) {
    for (let u = 0; u < 8; u++) {
      for (let x = 0; x < 32; x++) horizontal[y * 8 + u] += cos[u][x] * luma[y * 32 + x];
    }
  }
  const coeffs = [0];
  for (let k = 1; k < 64; k++) {
    let sum = 0;
    for (let y = 0; y < 32; y++) sum += horizontal[y * 8 + (k % 8)] * cos[k >> 3][y];
    coeffs.push(Math.round(sum));
  }
  const median = coeffs.slice(1).sort((a, b) => a - b)[31];
  coeffs[0] = median;
  return pack(coeffs, median);
}

/**
 * Unpremultiplied sRGB RGBA, over white. Sample 4x4 subpixels per cell of a
 * 32x32 grid, irrespective of source aspect ratio. Row-major, MSB first:
 * 64 DCT bits, 64 horizontal differences, then 4x4 RGB444 patch means.
 */
export function fingerprint(
  data: Pixels,
  width: number,
  height: number,
  box: TrimBox = whole,
): string | null {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width * box.width < 24 ||
    height * box.height < 24 ||
    data.length !== width * height * 4
  )
    return null;
  const luma = new Float64Array(1024);
  const rgb = new Float64Array(48);
  let sum = 0,
    squares = 0;
  for (let y = 0; y < 128; y++) {
    const row =
      Math.min(height - 1, Math.floor(height * (box.top + ((y + 0.5) / 128) * box.height))) * width;
    for (let x = 0; x < 128; x++) {
      const i =
        (row +
          Math.min(width - 1, Math.floor(width * (box.left + ((x + 0.5) / 128) * box.width)))) *
        4;
      const alpha = data[i + 3] / 255;
      const white = 255 - data[i + 3];
      const r = data[i] * alpha + white,
        g = data[i + 1] * alpha + white,
        b = data[i + 2] * alpha + white;
      const colour = ((y >> 5) * 4 + (x >> 5)) * 3;
      rgb[colour] += r;
      rgb[colour + 1] += g;
      rgb[colour + 2] += b;
      luma[(y >> 2) * 32 + (x >> 2)] += (r * 0.299 + g * 0.587 + b * 0.114) / 16;
    }
  }
  for (const v of luma) {
    sum += v;
    squares += v * v;
  }
  if (squares / 1024 - (sum / 1024) ** 2 < 12 ** 2) return null;
  const differences: number[] = [];
  for (let y = 0; y < 32; y += 4) {
    let previous = 0;
    for (let k = 0; k <= 8; k++) {
      let total = 0;
      for (let j = 0; j < 4; j++) {
        const start = (y + j) * 32 + Math.round(k * 3.5);
        for (let x = start; x < start + 4; x++) total += luma[x];
      }
      if (k) differences.push(Math.round((total - previous) / 16));
      previous = total;
    }
  }
  if (differences.filter((n) => Math.abs(n) >= 3).length < 6) return null;
  return (
    lowFrequencies(luma) +
    pack(differences, 1) +
    Array.from(rgb, (c) => Math.floor(c / 16384).toString(16)).join("")
  );
}

const counts = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
function hex(hash: string, i: number) {
  const c = hash.charCodeAt(i);
  return c < 58 ? c - 48 : c - 87;
}
function distance(a: string, b: string) {
  let p = 0,
    d = 0,
    colour = 0;
  for (let i = 0; i < 16; i++) p += counts[hex(a, i) ^ hex(b, i)];
  for (let i = 16; i < 32; i++) d += counts[hex(a, i) ^ hex(b, i)];
  for (let i = 32; i < 80; i++) colour += Math.abs(hex(a, i) - hex(b, i));
  return (0.52 * p) / 64 + (0.32 * d) / 64 + (0.16 * colour) / (48 * 15);
}

// These are distances, not probabilities. See scripts/search-cover-benchmark.mjs.
// Synthetic calibration: accepted distortions ≤ .157, unrelated ≥ .284,
// small edition badges around .055, unrelated runner-up gaps ≥ .175.
export const MAX_DISTANCE = 0.2;
export const EDITION_GAP = 0.075;

export function scoreCovers(index: CoverIndex, data: Pixels, width: number, height: number) {
  const hash = fingerprint(data, width, height);
  if (!hash) return [];
  const trim = computeTrimBox(data, width, height);
  const queries = new Set([hash]);
  for (const box of [
    trim,
    { left: 0.04, top: 0.04, width: 0.92, height: 0.92 },
    { left: 0, top: 0.09, width: 1, height: 0.91 },
  ]) {
    if (!box) continue;
    const variant = fingerprint(data, width, height, box);
    if (variant) queries.add(variant);
  }
  const best = new Map<string, number>();
  for (const [id, , candidate] of index.entries) {
    let score = best.get(id) ?? Infinity;
    for (const query of queries) score = Math.min(score, distance(query, candidate));
    best.set(id, score);
  }
  return Array.from(best, ([id, score]) => ({ id, score })).sort((a, b) => a.score - b.score);
}

export function matchCovers(
  index: CoverIndex,
  data: Pixels,
  width: number,
  height: number,
): string[] {
  const scores = scoreCovers(index, data, width, height);
  if (!scores.length || scores[0].score > MAX_DISTANCE) return [];
  const cutoff = Math.min(MAX_DISTANCE, scores[0].score + EDITION_GAP);
  return scores.filter((item) => item.score <= cutoff).map((item) => item.id);
}
