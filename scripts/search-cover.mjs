import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  application,
  buildCovers,
  localFiles,
  remoteFiles,
  publish,
} from "./search-cover-build.mjs";
import { fixtures } from "./search-cover-fixtures.mjs";

const { values: flags } = parseArgs({
  options: {
    ...Object.fromEntries(
      [
        "local",
        "fixtures",
        "d1",
        "publish",
        "full",
        "dry-run",
        "verify",
        "prepare",
        "incremental",
      ].map((key) => [key, { type: "boolean" }]),
    ),
    rollback: { type: "string" },
  },
});
const modes = ["local", "fixtures", "d1"].filter((name) => flags[name]);
if (
  modes.length !== 1 ||
  (flags.publish && (!flags.d1 || flags["dry-run"])) ||
  (flags.prepare && !flags.fixtures) ||
  (flags.full && flags.incremental) ||
  (flags.rollback && flags.verify)
)
  throw new Error(
    "Choose --fixtures [--prepare], --local or --d1 [--publish]. Add --full, --incremental, --dry-run, --verify or --rollback <key>",
  );
const mode = modes[0];
const dry = !!flags["dry-run"];
// Same D1 binding as offline-cover-export, even when only the account and
// API credentials are configured for the Actions runner.
if (flags.d1 && !process.env.D1_DATABASE_ID) {
  const config = await readFile(resolve("wrangler.jsonc"), "utf8");
  const id = config.match(/"database_name"\s*:\s*"bananto"\s*,\s*"database_id"\s*:\s*"([0-9a-f-]{36})"/i);
  process.env.D1_DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID || id?.[1] || "";
}
const local = localFiles(resolve(".data", "search-cover", mode));
const files = flags.d1 ? remoteFiles() : local;
const app = await application();

async function catalogue() {
  if (flags.d1) return app.d1CoverSnapshot();
  let raw = await files.read("catalogue.json");
  if (flags.fixtures && ((!raw && !flags.verify && !flags.rollback) || flags.prepare)) {
    const { products, images } = await fixtures();
    raw = JSON.stringify({ products });
    if (!dry) {
      for (const [key, data] of images) await files.write(key, data);
      await files.write("catalogue.json", raw);
    } else files.image = (url) => images.get(url.slice(8));
  }
  if (!raw) throw new Error("Missing catalogue.json");
  return {
    products: JSON.parse(raw).products,
    revision: await app.digest(raw),
    async confirm() {
      if (!dry && (await files.read("catalogue.json")) !== raw)
        throw new Error("Catalogue changed during build");
    },
  };
}

const snapshot = await catalogue();
if (flags.verify || flags.rollback) {
  const key = flags.rollback ?? (await files.read("current"));
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error("Missing index version");
  const manifest = await app.readManifest(await files.read(key + ".json"), key);
  const permitted = await app.projectCoverIndex(
    manifest,
    app.collectCoverSources(snapshot.products).sources,
  );
  if (permitted.version !== manifest.index.version)
    throw new Error("A cover changed or was hidden. Rebuild before switching.");
  await snapshot.confirm();
  if (flags.rollback && !dry) {
    if (flags.d1 && !flags.publish) throw new Error("--publish required to update R2");
    await files.write("current", key);
    if (!flags.d1) await local.write("index.json", JSON.stringify(permitted));
  }
  console.log(
    JSON.stringify({
      mode,
      key,
      version: permitted.version,
      entries: permitted.entries.length,
      verified: true,
    }),
  );
} else {
  let cache = {};
  let previous;
  if (!flags.full) {
    const current = await files.read("current");
    if (current) {
      if (!/^[a-f0-9]{64}$/.test(current))
        throw new Error("Invalid pointer. Use --full for recovery.");
      previous = await app.readManifest(await files.read(current + ".json"), current);
      cache = Object.fromEntries(
        (previous.cacheKeys ?? []).map((key, i) => [key, previous.index.entries[i][2]]),
      );
    }
  }
  const result = await buildCovers(app, snapshot, files, cache);
  const { key, index, stats } = result;
  console.log(JSON.stringify({ mode, key, version: index.version, ...stats }));
  await app.readManifest(result.raw, key);
  await snapshot.confirm();
  if (!dry) {
    if (previous && Object.values(stats.roles).some((role) => role.failed > 0)) {
      const available = new Set(index.entries.map(([id, role]) => role + id));
      const sources = new Map(
        app
          .collectCoverSources(snapshot.products)
          .sources.map((s) => [s.role + s.id, app.sourceKey(s)]),
      );
      if (
        previous.index.entries.some(
          ([id, role], i) =>
            !available.has(role + id) && sources.get(role + id) === previous.sources[i],
        )
      )
        throw new Error(
          "Previously indexed asset unavailable. Retry or investigate before a full rebuild.",
        );
    }
    await publish(app, flags.publish ? files : local, snapshot, result);
    await local.write("index.json", JSON.stringify(index));
  }
}
