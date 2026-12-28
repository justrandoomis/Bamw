import { build } from "esbuild";
import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, lstat, unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { SERVING_BUCKET } from "./lib/r2-buckets.mjs";

const maxBytes = 10 * 1024 * 1024;
const maxPixels = 24_000_000;
const parallel = 4;

export async function application() {
  // Reuse the storefront types and resolvers without adding Sharp to the Worker.
  const outfile = resolve(".data", "cover-" + randomUUID() + ".mjs");
  await mkdir(resolve(".data"), { recursive: true });
  await build({
    stdin: {
      contents:
        'export * from "./src/lib/search/cover";export * from "./src/lib/search/cover-index.server";',
      resolveDir: process.cwd(),
    },
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    logLevel: "silent",
    alias: { "@": resolve("src") },
    external: ["cloudflare:workers", "sharp"],
    define: { "import.meta.env.DEV": "false" },
    plugins: [
      {
        name: "cover-reader",
        setup(plugin) {
          // Same virtuals as offline-cover-export. Never run schema migrations from this reader.
          plugin.onResolve(
            { filter: /^(#tanstack-router-entry|#tanstack-start-entry|tanstack-start-manifest:)/ },
            ({ path }) => ({ path, namespace: "start" }),
          );
          plugin.onLoad({ namespace: "start", filter: /.*/ }, () => ({
            contents: "export default {}; export const getStartManifest = () => ({});",
          }));
          plugin.onResolve({ filter: /\/d1\.server$/ }, ({ path }) => ({
            path,
            namespace: "readonly",
          }));
          plugin.onLoad({ namespace: "readonly", filter: /.*/ }, () => ({
            contents:
              'export * from "./src/lib/d1.server.ts";export async function ensureSchema(){} export async function ensureUsersSchema(){}',
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  try {
    return await import(pathToFileURL(outfile).href);
  } finally {
    await unlink(outfile);
  }
}

export async function atomicWrite(root, file, data) {
  await mkdir(root, { recursive: true });
  const tmp = resolve(root, randomUUID() + ".tmp");
  await writeFile(tmp, data, { flag: "wx" });
  await rename(tmp, resolve(root, file));
}

export function localFiles(root) {
  return {
    async read(key) {
      try {
        return await readFile(resolve(root, key), "utf8");
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async write(key, data) {
      await atomicWrite(root, key, data);
    },
    async image(url) {
      if (!/^\/covers\/[a-z0-9][a-z0-9_.-]{0,150}\.(?:jpe?g|png|webp|avif)$/i.test(url))
        throw new Error("Local cover must be in the catalogue directory");
      const file = resolve(root, url.slice("/covers/".length));
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > maxBytes) throw new Error("Invalid local cover");
      return readFile(file);
    },
  };
}

async function bounded(response, cap) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > cap) {
    await response.body?.cancel();
    throw new Error("Cover download refused: " + response.status);
  }
  let size = 0;
  const buffers = [];
  for await (const bytes of response.body) {
    size += bytes.length;
    if (size > cap) throw new Error("Cover size limit");
    buffers.push(bytes);
  }
  return Buffer.concat(buffers);
}

export function allowedAsset(value) {
  const url = new URL(value, "https://banan.to");
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  if (["banan.to", "www.banan.to"].includes(url.hostname))
    return /^\/api\/files\/[a-z0-9][a-z0-9/_-]*\.(?:avif|png|webp|jpe?g)$/i.test(url.pathname);
  return [
    "assets.nintendo.com",
    "assets.nintendo.eu",
    "img-eshop.cdn.nintendo.net",
    "store-jp.nintendo.com",
    "www.nintendo.com",
    "www.nintendo.co.jp",
    "www.nintendo.com.hk",
    "store.nintendo.co.jp",
    "images.igdb.com",
  ].includes(url.hostname);
}

// Only a public product path from the catalogue can authorize a fallback.
// A redirect target, private attachment path or arbitrary R2 key cannot.
function productKey(original) {
  if (!["https://banan.to", "https://www.banan.to"].includes(original.origin)) return null;
  const { pathname } = original;
  if (
    pathname.length > 510 ||
    !/^\/api\/files\/products\/(?:[a-z0-9_-]{1,160}\/)*[a-z0-9_-]{1,96}\.(?:avif|png|webp|jpe?g)$/i.test(
      pathname,
    )
  )
    return null;
  return pathname.slice("/api/".length);
}

export function remoteFiles() {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!account || !token || !(process.env.D1_DATABASE_ID || process.env.CLOUDFLARE_D1_DATABASE_ID))
    throw new Error("D1 and R2 credentials required");
  const prefix =
    "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(account) +
    "/r2/buckets/" +
    SERVING_BUCKET +
    "/objects/";
  const transfers = { http: 0, r2: 0, blocked: 0, r2Failed: 0, disallowed: 0 };
  async function object(key, body) {
    if (!/^(?:current|[a-f0-9]{64}\.json)$/.test(key)) throw new Error("Invalid index key");
    return fetch(prefix + "search-cover/d1/" + key, {
      method: body ? "PUT" : "GET",
      headers: { authorization: "Bearer " + token },
      body,
      signal: AbortSignal.timeout(30000),
      redirect: "error",
    });
  }
  return {
    async read(key) {
      const response = await object(key);
      if (response.status === 404) return null;
      return (await bounded(response, 32 * 1024 * 1024)).toString("utf8");
    },
    async write(key, body) {
      const response = await object(key, body);
      if (!response.ok) throw new Error("Index write failed: " + response.status);
    },
    transfers,
    async image(value) {
      const signal = AbortSignal.timeout(12000);
      let url = new URL(value, "https://banan.to");
      for (let i = 0; i < 3; i++) {
        if (!allowedAsset(url)) {
          transfers.disallowed++;
          throw new Error("Unknown asset origin");
        }
        const response = await fetch(url, { redirect: "manual", signal }).catch(() => null);
        if (!response || (!response.ok && (response.status < 300 || response.status >= 400))) {
          if (response?.status === 403 || response?.status === 401) transfers.blocked++;
          await response?.body?.cancel();
          // Do not escalate a redirected URL to an authenticated bucket read.
          const key = i === 0 ? productKey(url) : null;
          if (!key) throw new Error("Cover unavailable");
          try {
            const bucket = await fetch(prefix + key, {
              method: "GET",
              headers: { authorization: "Bearer " + token },
              redirect: "error",
              signal: AbortSignal.timeout(12000),
            });
            const bytes = await bounded(bucket, maxBytes);
            transfers.r2++;
            return bytes;
          } catch {
            transfers.r2Failed++;
            throw new Error("R2 product cover unavailable");
          }
        }
        const location = response.headers.get("location");
        if (location && [301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          url = new URL(location, url);
          continue;
        }
        if (!/^image\/(avif|jpeg|png|webp)\b/i.test(response.headers.get("content-type"))) {
          await response.body?.cancel();
          throw new Error("Not a cover");
        }
        const bytes = await bounded(response, maxBytes);
        transfers.http++;
        return bytes;
      }
      throw new Error("Too many redirects");
    },
  };
}

async function decode(app, bytes, trim) {
  // Same auto-orientation and trim policy as frameCover. Analyse and hash
  // the one oriented RGBA surface, without a second lossy JPEG encode.
  if (!bytes.length || bytes.length > maxBytes) throw new Error("Invalid cover length");
  const image = sharp(bytes, { limitInputPixels: maxPixels, failOn: "error" });
  const meta = await image.metadata();
  if (!["png", "jpeg", "webp", "heif"].includes(meta.format) || (meta.pages || 1) > 1)
    throw new Error("Unsupported cover");
  const {
    data,
    info: { width, height },
  } = await image
    .rotate()
    .resize({
      width: app.ANALYSIS_MAX_SIDE,
      height: app.ANALYSIS_MAX_SIDE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = trim ?? app.computeTrimBox(data, width, height);
  const aspect = (width * (box?.width ?? 1)) / (height * (box?.height ?? 1));
  if (aspect > 1.12 || aspect < 0.4) throw new Error("Wide artwork or sleeve");
  const hash = app.fingerprint(data, width, height, box ?? undefined);
  if (!hash) throw new Error("Weak cover");
  return hash;
}

export async function buildCovers(app, snapshot, files, cache = {}) {
  const started = performance.now();
  const { eligible, sources } = app.collectCoverSources(snapshot.products);
  const groups = new Map();
  for (const source of sources) {
    if (!groups.has(source.url)) groups.set(source.url, []);
    groups.get(source.url).push(source);
  }
  const pending = groups.entries();
  const hashes = new Map(),
    results = new Map(),
    keys = new Map();
  let decoded = 0,
    failedDownloads = 0;
  async function work() {
    for (const [url, group] of pending) {
      let bytes;
      try {
        bytes = await files.image(url);
      } catch {
        failedDownloads++;
        continue;
      }
      const content = createHash("sha256").update(bytes).digest("hex");
      for (const source of group) {
        const key = await app.digest(
          JSON.stringify([app.COVER_ALGORITHM, app.TRIM_VERSION, source.trim, content]),
        );
        if (!hashes.has(key)) {
          if (typeof cache[key] === "string" && /^[a-f0-9]{80}$/.test(cache[key]))
            hashes.set(key, cache[key]);
          else {
            decoded++;
            hashes.set(
              key,
              decode(app, bytes, source.trim).catch(() => null),
            );
          }
        }
        const hash = await hashes.get(key);
        if (hash) {
          keys.set(source, key);
          results.set(source, hash);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: parallel }, work));
  const rows = sources.filter((s) => results.has(s));
  const stats = {
    eligible,
    indexed: new Set(rows.map((s) => s.id)).size,
    roles: Object.fromEntries(
      app.COVER_ROLES.map((name, i) => {
        const attempted = sources.filter((s) => s.role === i).length;
        const indexed = rows.filter((s) => s.role === i).length;
        return [name, { indexed, missing: eligible - attempted, failed: attempted - indexed }];
      }),
    ),
    assets: groups.size,
    failedDownloads,
    indexedAssets: new Set(rows.map((row) => row.url)).size,
    productsWithSources: new Set(sources.map((row) => row.id)).size,
    ...(files.transfers ? { transfers: { ...files.transfers } } : {}),
    decoded,
  };
  if (!rows.length) throw new Error("No usable covers: " + JSON.stringify(stats));
  const index = await app.makeCoverIndex(rows.map((s) => [s.id, s.role, results.get(s)]));
  const body = JSON.stringify(index);
  const raw = JSON.stringify({
    revision: snapshot.revision,
    index,
    sources: rows.map(app.sourceKey),
    cacheKeys: rows.map((source) => keys.get(source)),
  });
  return {
    raw,
    index,
    key: await app.digest(raw),
    cache: Object.fromEntries(rows.map((source) => [keys.get(source), results.get(source)])),
    stats: {
      ...stats,
      bytes: Buffer.byteLength(body),
      gzip: gzipSync(body).length,
      ms: Math.round(performance.now() - started),
    },
  };
}

// Publish the immutable object first and read it back. Only the last,
// single-object write changes what readers see.
export async function publish(app, files, snapshot, result) {
  const { raw, key, stats } = result;
  // Keep the previous pointer intact even on the first run or --full,
  // when there is no prior manifest against which to detect an outage.
  if (
    files.transfers &&
    (stats.failedDownloads * 2 > stats.assets || stats.indexedAssets * 2 < stats.assets)
  ) {
    throw new Error(
      "Refusing to publish: most cover assets failed to download or decode. " +
        JSON.stringify(stats),
    );
  }
  await app.readManifest(raw, key);
  await files.write(key + ".json", raw);
  await app.readManifest(await files.read(key + ".json"), key);
  await snapshot.confirm();
  await files.write("current", key);
}
