#!/usr/bin/env node
/**
 * Writes a WebP copy beside every AVIF picture the catalogue points at.
 *
 * ## Why
 *
 * Cloudflare's edge resizer cannot read AVIF («ERROR 9520: Original image has
 * unsupported format»), so every phone downloads a stored AVIF at full size —
 * the category page's header was a 1920×931, 179 KB original (PageSpeed,
 * 2026-12-05). The page now asks the resizer for `avif-webp/<path>.webp`
 * instead of `<path>.avif`, and `/api/files` answers that path with the AVIF until the
 * copy exists (src/lib/avifCopy.ts). This script makes the copies exist.
 *
 * ## What it does, and what it never does
 *
 * For each `/api/files/…/<name>.avif` the catalogue references, it reads the
 * AVIF from the bucket the shop serves from, converts it with sharp to WebP at
 * the same pixel size, and PUTs it under the NEW key `files/avif-webp/<path>.webp`
 * — a folder nothing else writes to.
 *
 *   - IT NEVER OVERWRITES. A copy key already in the bucket is skipped, and
 *     each key is asked for again immediately before its PUT.
 *   - IT NEVER DELETES, and it writes no catalogue field: the page finds the
 *     copy by its name, and the AVIF stays where it is, as the fallback.
 *   - EVERY COPY IS PROVED: the WebP is sniffed before the PUT and read back
 *     from the bucket afterwards, compared by length.
 *
 * Dry run unless `--apply` is passed.
 *
 * Usage:
 *   node scripts/avif-webp-copies.mjs                          # dry run, catalogue from D1
 *   node scripts/avif-webp-copies.mjs --catalogue data.json    # dry run from a saved /api/data
 *   node scripts/avif-webp-copies.mjs --measure                # dry run that also converts, in memory
 *   node scripts/avif-webp-copies.mjs --apply [--limit 20]     # write the copies
 * Env (for the bucket and D1): CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, D1_DATABASE_ID
 */
import { build } from "esbuild";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { pacedFetch } from "./lib/cloudflare-pace.mjs";
import { sniffImage } from "./lib/image-probe.mjs";
import { commonPrefix, listPrefix } from "./lib/r2-listing.mjs";
import { SERVING_BUCKET } from "./lib/r2-buckets.mjs";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .matchAll(/--([\w-]+)(?:[= ]([^\s-][^\s]*))?/g)
    .map((m) => [m[1], m[2] ?? "true"]),
);
const APPLY = args.apply === "true";
const MEASURE = args.measure === "true";
const LIMIT = args.limit && args.limit !== "true" ? Number(args.limit) : Infinity;
const CATALOGUE_FILE = args.catalogue && args.catalogue !== "true" ? args.catalogue : null;
const R2_ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const R2_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const CONCURRENCY = 4;
/* The same quality `/api/upload` stores a WebP at (imageProcessor.ts). */
const WEBP_QUALITY = 90;
const PRIVATE_FOLDERS = /^files\/(chat|uploads|wallets|orders|support|receipts|documents)\//i;

const lines = [];
const say = (t = "") => {
  lines.push(t);
  console.log(t);
};
const flush = () => {
  const text = lines.join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
  }
  try {
    writeFileSync("avif-webp-copies.md", text);
  } catch {
    /* The report is a convenience; failing to write it must not fail the run. */
  }
};
const outputs = [];
const cleanup = () => outputs.forEach((file) => rmSync(file, { force: true }));
const fail = (message) => {
  say();
  say(`**Stopped: ${message}**`);
  flush();
  cleanup();
  process.exit(1);
};

/** Bundle one TypeScript entry with the app's `@/` alias and import it. */
async function load(entry, name) {
  const outfile = path.resolve(`.avif-copies-${name}.mjs`);
  outputs.push(outfile);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    logLevel: "silent",
    alias: { "@": path.resolve("src") },
    external: ["cloudflare:workers", "node:async_hooks", "node:crypto", "sharp"],
    plugins: [
      {
        name: "stub-start-virtuals",
        setup(pluginBuild) {
          const virtual =
            /^(#tanstack-router-entry|#tanstack-start-entry|tanstack-start-manifest:)/;
          pluginBuild.onResolve({ filter: virtual }, (a) => ({
            path: a.path,
            namespace: "start-virtual",
          }));
          pluginBuild.onLoad({ filter: /.*/, namespace: "start-virtual" }, () => ({
            contents: "export default {}; export const getStartManifest = () => ({});",
            loader: "js",
          }));
        },
      },
    ],
  });
  return import(`file://${outfile.replace(/\\/g, "/")}`);
}

const objectUrl = (key) =>
  `https://api.cloudflare.com/client/v4/accounts/${R2_ACCOUNT}/r2/buckets/${SERVING_BUCKET}/objects/` +
  key.split("/").map(encodeURIComponent).join("/");
const auth = () => ({ authorization: `Bearer ${R2_TOKEN}` });

const inBatches = async (items, worker) => {
  const out = new Array(items.length);
  let next = 0;
  const run = async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await worker(items[i], i);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, run));
  return out;
};

/** Every `/api/files/…avif` string anywhere in `value`, with where it was found. */
function collectAvifKeys(value, where, found) {
  if (typeof value === "string") {
    for (const match of value.matchAll(/\/api\/files\/([^\s"'?#)]+?\.avif)(?=$|[\s"'?#)])/gi)) {
      const key = `files/${match[1]}`;
      if (PRIVATE_FOLDERS.test(key)) continue;
      if (!found.has(key)) found.set(key, new Set());
      found.get(key).add(where);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectAvifKeys(item, where, found));
    return;
  }
  if (value && typeof value === "object") {
    for (const [field, inner] of Object.entries(value)) {
      collectAvifKeys(inner, where.includes(".") ? where : `${where}.${field}`, found);
    }
  }
}

async function readObject(key) {
  const res = await pacedFetch(objectUrl(key), {
    headers: auth(),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 404) return { missing: true };
  if (!res.ok) return { error: `read ${res.status}` };
  return { bytes: Buffer.from(await res.arrayBuffer()) };
}

async function toWebp(bytes) {
  const sharpModule = await import("sharp");
  const sharp = sharpModule.default ?? sharpModule;
  const out = await sharp(bytes, { failOnError: false })
    .rotate()
    .webp({ quality: WEBP_QUALITY, effort: 5, smartSubsample: true })
    .toBuffer({ resolveWithObject: true });
  return { webp: out.data, width: out.info.width, height: out.info.height };
}

/** Read, convert, re-check the target is absent, put, read back. */
async function copyOne(row) {
  const source = await readObject(row.key);
  if (source.missing) return { ...row, ok: false, why: "source not in bucket" };
  if (source.error) return { ...row, ok: false, why: source.error };
  const kind = sniffImage(source.bytes);
  if (kind !== "image/avif") return { ...row, ok: false, why: `source is ${kind ?? "not an image"}` };

  let converted;
  try {
    converted = await toWebp(source.bytes);
  } catch (error) {
    return { ...row, ok: false, why: `convert: ${String(error?.message ?? error).slice(0, 80)}` };
  }
  if (sniffImage(converted.webp) !== "image/webp") return { ...row, ok: false, why: "output not WebP" };
  const measured = { avifBytes: source.bytes.length, webpBytes: converted.webp.length, width: converted.width, height: converted.height };
  if (!APPLY) return { ...row, ok: true, measured };

  /* Asked again right before the write: never overwrite, even a copy made a minute ago. */
  const existing = await readObject(row.copyKey);
  if (!existing.missing) {
    return { ...row, ok: false, why: existing.error ? `pre-check ${existing.error}` : "copy appeared; left alone" };
  }

  const put = await pacedFetch(objectUrl(row.copyKey), {
    method: "PUT",
    headers: { ...auth(), "content-type": "image/webp" },
    body: converted.webp,
    signal: AbortSignal.timeout(60_000),
  });
  if (!put.ok) return { ...row, ok: false, why: `write ${put.status}` };

  const back = await readObject(row.copyKey);
  if (!back.bytes || back.bytes.length !== converted.webp.length) {
    return { ...row, ok: false, why: `read-back ${back.bytes ? back.bytes.length : back.error ?? "missing"}` };
  }
  return { ...row, ok: true, measured };
}

/* ------------------------------------------------------------------------- */

if (!process.env["D1_DATABASE_ID"] && process.env["CLOUDFLARE_D1_DATABASE_ID"]) {
  process.env["D1_DATABASE_ID"] = process.env["CLOUDFLARE_D1_DATABASE_ID"];
}
if (!process.env["D1_DATABASE_ID"] && !CATALOGUE_FILE) {
  try {
    const config = readFileSync(path.resolve("wrangler.jsonc"), "utf8");
    const found = config.match(/"database_id"\s*:\s*"([0-9a-fA-F-]{36})"/);
    if (found) process.env["D1_DATABASE_ID"] = found[1];
  } catch {
    /* Reported below as an unreadable catalogue. */
  }
}

say(`# WebP copies of AVIF pictures — ${APPLY ? "**APPLY**" : MEASURE ? "dry run (measuring)" : "dry run"}`);
say();

let avifCopy;
try {
  avifCopy = await load("src/lib/avifCopy.ts", "path");
} catch (error) {
  fail(`could not build the path helper: ${String(error).split("\n")[0]}`);
}

let store;
try {
  if (CATALOGUE_FILE) {
    store = JSON.parse(readFileSync(path.resolve(CATALOGUE_FILE), "utf8"));
    say(`- Catalogue: \`${path.basename(CATALOGUE_FILE)}\` (a saved copy — hidden products may be missing)`);
  } else {
    const app = await load("scripts/lib/bucket-relocate-entry.ts", "store");
    store = await app.getStore();
    say("- Catalogue: D1 (every product, hidden ones included)");
  }
} catch (error) {
  fail(`could not read the catalogue: ${String(error).split("\n")[0]}`);
}
const products = Array.isArray(store?.products) ? store.products : [];
if (!products.length) fail("the catalogue is empty — nothing decided");

const found = new Map();
for (const product of products) collectAvifKeys(product, "products", found);
for (const [top, value] of Object.entries(store)) {
  if (top !== "products") collectAvifKeys(value, top, found);
}

const rows = [];
for (const [key, where] of found) {
  const copyKey = avifCopy.avifWebpCopyPath(key);
  if (!copyKey) continue;
  rows.push({ key, copyKey, where: [...where].join(" ") });
}
rows.sort((a, b) => a.key.localeCompare(b.key));

const byField = new Map();
for (const [, where] of found) {
  for (const w of where) byField.set(w, (byField.get(w) ?? 0) + 1);
}
const productsWithAvif = new Set(rows.map((r) => /files\/products\/([^/]+)\//.exec(r.key)?.[1]).filter(Boolean));

say(`- Products: **${products.length.toLocaleString("en-US")}**, with an AVIF: **${productsWithAvif.size}**`);
say(`- Distinct AVIF pictures referenced: **${rows.length}**`);
say();
say("| Where | AVIF pictures |");
say("|---|---:|");
for (const [w, n] of [...byField].sort((a, b) => b[1] - a[1])) say(`| \`${w}\` | ${n} |`);
say();

const r2 = { account: R2_ACCOUNT, token: R2_TOKEN };
let toMake = rows;
let haveCopy = 0;
let sourceMissing = 0;
if (R2_ACCOUNT && R2_TOKEN) {
  /* Two listings, one per folder: the AVIFs, and the copies beside them. */
  const sourceRoot = commonPrefix(rows.map((r) => r.key));
  const copyRoot = commonPrefix(rows.map((r) => r.copyKey));
  const sources = await listPrefix(SERVING_BUCKET, sourceRoot, r2);
  const copies = await listPrefix(SERVING_BUCKET, copyRoot, r2);
  if (!sources || !copies) {
    fail(`could not list \`${sourceRoot}\` and \`${copyRoot}\` in \`${SERVING_BUCKET}\` — nothing decided from half a listing`);
  }
  toMake = [];
  for (const row of rows) {
    if (copies.has(row.copyKey)) haveCopy += 1;
    else if (!sources.has(row.key)) sourceMissing += 1;
    else toMake.push(row);
  }
  say(`| In \`${SERVING_BUCKET}\` | Pictures |`);
  say("|---|---:|");
  say(`| copy already there (left alone) | ${haveCopy} |`);
  say(`| AVIF itself missing (skipped) | ${sourceMissing} |`);
  say(`| copy to write | ${toMake.length} |`);
  say();
} else {
  say("_No Cloudflare credentials: the bucket was not read. Every referenced AVIF is listed as a copy to write._");
  say();
  if (APPLY) fail("--apply needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
}

const chosen = toMake.slice(0, Number.isFinite(LIMIT) ? LIMIT : toMake.length);
say("## Plan (first 15)");
say();
for (const row of chosen.slice(0, 15)) say(`- \`${row.key}\` → \`${row.copyKey}\``);
if (chosen.length > 15) say(`- … and ${chosen.length - 15} more`);
say();

const payload = { apply: APPLY, referenced: rows.length, haveCopy, sourceMissing, toMake: toMake.length, rows: chosen };
if (args.json && args.json !== "true") writeFileSync(args.json, JSON.stringify(payload, null, 2));

if (!APPLY && !MEASURE) {
  say(`**Dry run. Nothing was written.** ${chosen.length} copies would be written; no existing object is touched.`);
  flush();
  cleanup();
  process.exit(0);
}
if (!R2_ACCOUNT || !R2_TOKEN) fail("--measure needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");

const results = await inBatches(chosen, copyOne);
const done = results.filter((r) => r?.ok);
const refused = results.filter((r) => r && !r.ok);
const avifTotal = done.reduce((n, r) => n + (r.measured?.avifBytes ?? 0), 0);
const webpTotal = done.reduce((n, r) => n + (r.measured?.webpBytes ?? 0), 0);

say(`- ${APPLY ? "Written and read back" : "Converted in memory (not written)"}: **${done.length}**`);
say(`- Refused: **${refused.length}**`);
say(`- Stored size: AVIF ${(avifTotal / 1024 / 1024).toFixed(1)} MB → WebP copies ${(webpTotal / 1024 / 1024).toFixed(1)} MB (the copies are only ever read by the resizer)`);
say();
if (refused.length) {
  say("## Refused");
  say();
  for (const row of refused.slice(0, 40)) say(`- \`${row.key}\` — ${row.why}`);
  say();
}
say(
  APPLY
    ? "**Done. Nothing was overwritten or deleted, and no catalogue field changed.**"
    : "**Dry run. Nothing was written.**",
);
flush();
cleanup();
process.exit(refused.length && APPLY ? 1 : 0);
