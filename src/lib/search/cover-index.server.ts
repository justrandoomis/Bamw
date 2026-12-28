import { d1First } from "../d1.server";
import { getCatalogVersion, getStore, isStoreDegraded, storeDocRevision } from "../db.server";
import { env } from "../env.server";
import { isValidTrim, TRIM_VERSION, type TrimBox } from "../imageTrim";
import {
  getNintendoMedia,
  BANNER_FIELDS,
  TEXTURE_SOURCE_FIELDS,
  WRAP_COVER_FIELDS,
  ROLE_PLACEHOLDER,
} from "../nintendoImages";
import { isGameProduct } from "../productSection";
import { toPublicProduct } from "../public-product.server";
import { filterPurchasable } from "../purchasable";
import { getPrivateBucket, readRaw } from "../storage.server";
import {
  COVER_ALGORITHM,
  COVER_MAX_BYTES,
  COVER_ROLES,
  validateCoverIndex,
  type CoverEntry,
  type CoverIndex,
} from "./cover";

export { ANALYSIS_MAX_SIDE, TRIM_VERSION, computeTrimBox } from "../imageTrim";

export type CoverSource = { id: string; role: number; url: string; trim: TrimBox | null };
const encoder = new TextEncoder();

export async function digest(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

export function collectCoverSources(products: unknown[]) {
  const sources: CoverSource[] = [];
  const games = new Set<string>();
  for (const item of filterPurchasable(products)) {
    const row = item as Record<string, unknown>;
    if (row._deleted || !isGameProduct(row) || !row.id) continue;
    const product = toPublicProduct(row);
    const id = String(product.id);
    if (games.has(id)) continue;
    games.add(id);
    const excluded = new Set<unknown>([
      ...Object.values(ROLE_PLACEHOLDER),
      ...[...BANNER_FIELDS, ...TEXTURE_SOURCE_FIELDS, ...WRAP_COVER_FIELDS].map(
        (key) => product[key],
      ),
    ]);
    for (const [role, name] of COVER_ROLES.entries()) {
      const media = getNintendoMedia(product, name);
      if (media.isPlaceholder || excluded.has(media.url) || media.url.length > 2048) continue;
      const box = isValidTrim(media.trim) ? media.trim : null;
      const trim = box && { left: box.left, top: box.top, width: box.width, height: box.height };
      sources.push({ id, role, url: media.url, trim });
    }
  }
  sources.sort((a, b) => (a.id === b.id ? a.role - b.role : a.id < b.id ? -1 : 1));
  return { eligible: games.size, sources };
}

// The private manifest alone carries provenance. A price edit does not
// invalidate a cover, a changed URL or crop invalidates it immediately.
export function sourceKey({ url, trim }: CoverSource) {
  return JSON.stringify([TRIM_VERSION, url, trim]);
}

export async function makeCoverIndex(entries: CoverEntry[]) {
  const algorithm = COVER_ALGORITHM;
  const version = await digest(JSON.stringify([algorithm, entries]));
  const index = validateCoverIndex({ algorithm, version, entries });
  if (encoder.encode(JSON.stringify(index)).byteLength > COVER_MAX_BYTES)
    throw new Error("Cover index over budget");
  return index;
}

type Manifest = { revision: number | string; index: CoverIndex; sources: string[] };
export async function readManifest(raw: string, key: string): Promise<Manifest> {
  if (
    !/^[a-f0-9]{64}$/.test(key) ||
    raw.length > COVER_MAX_BYTES * 4 ||
    (await digest(raw)) !== key
  )
    throw new Error("Invalid cover manifest");
  const manifest = JSON.parse(raw) as Manifest;
  const index = validateCoverIndex(manifest.index);
  if (
    !Array.isArray(manifest.sources) ||
    manifest.sources.length !== index.entries.length ||
    manifest.sources.some((s) => typeof s !== "string") ||
    (await makeCoverIndex(index.entries)).version !== index.version
  )
    throw new Error("Invalid cover sources");
  return manifest;
}

export async function projectCoverIndex(manifest: Manifest, sources: CoverSource[]) {
  const permitted = new Map(sources.map((source) => [source.role + source.id, sourceKey(source)]));
  const entries = manifest.index.entries.filter(
    ([id, role], i) => permitted.get(role + id) === manifest.sources[i],
  );
  return entries.length === manifest.index.entries.length
    ? manifest.index
    : makeCoverIndex(entries);
}

async function strictRevision() {
  // getCatalogVersion may fall back to the isolate's last known revision.
  const rev = Number(
    (await d1First<{ rev: number }>("SELECT MAX(rev) as rev FROM store_rev"))?.rev,
  );
  if (!Number.isSafeInteger(rev) || rev <= 0) throw new Error("Unverified cover catalogue");
  return rev;
}

export async function d1CoverSnapshot() {
  const revision = await strictRevision();
  const store = await getStore();
  async function confirm() {
    if (
      isStoreDegraded(store) ||
      storeDocRevision(store) !== revision ||
      (await getCatalogVersion()) !== revision ||
      (await strictRevision()) !== revision
    )
      throw new Error("Cover catalogue changed or degraded");
  }
  await confirm();
  return { revision, products: store.products, confirm };
}

async function localSnapshot(root: string) {
  const path = root + "/catalogue.json";
  const raw = await readRaw(path);
  if (!raw) throw new Error("Missing local cover catalogue");
  const { products } = JSON.parse(raw);
  return {
    products,
    confirm: async () => {
      if ((await readRaw(path)) !== raw) throw new Error("Changed local catalogue");
    },
  };
}

const noStore = { "cache-control": "private, no-store" };

export async function serveCovers(request: Request) {
  try {
    if (env("BANANTO_COVER_DISABLED") === "1") throw new Error("Disabled");
    const mode = env("BANANTO_COVER_LOCAL");
    const local =
      import.meta.env.DEV && !getPrivateBucket() && (mode === "fixtures" || mode === "local");
    const root = "search-cover/" + (local ? mode : "d1");
    const key = await readRaw(root + "/current");
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error("No index");
    const manifest = await readManifest((await readRaw(root + "/" + key + ".json")) ?? "", key);
    // Re-project first, even for a conditional request or an administrator.
    const snapshot = local ? await localSnapshot(root) : await d1CoverSnapshot();
    const index = await projectCoverIndex(manifest, collectCoverSources(snapshot.products).sources);
    const etag = '"' + index.version + '"';
    const headers = { ...noStore, etag, "content-type": "application/json" };
    const body = request.headers.get("if-none-match") === etag ? null : JSON.stringify(index);
    await snapshot.confirm();
    return new Response(body, { status: body ? 200 : 304, headers });
  } catch {
    return new Response(null, { status: 503, headers: { ...noStore, "retry-after": "30" } });
  }
}
