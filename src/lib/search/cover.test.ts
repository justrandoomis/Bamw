import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import {
  allowedAsset,
  buildCovers,
  publish,
  remoteFiles,
} from "../../../scripts/search-cover-build.mjs";
import { picture } from "../../../scripts/search-cover-fixtures.mjs";
import * as cover from "./cover";
import * as server from "./cover-index.server";
import { matchesNintendoPlatformFilter } from "../nintendoListing";

const state = vi.hoisted(() => ({
  rev: 1,
  version: 1,
  loaded: 1,
  degraded: false,
  disabled: false,
  products: [] as Record<string, unknown>[],
  storage: new Map<string, string>(),
}));
vi.mock("../db.server", () => ({
  getCatalogVersion: async () => state.version,
  getStore: async () => ({ products: state.products }),
  isStoreDegraded: () => state.degraded,
  storeDocRevision: () => state.loaded,
}));
vi.mock("../d1.server", () => ({ d1First: async () => ({ rev: state.rev }) }));
vi.mock("../env.server", () => ({
  env: (key: string) => (key === "BANANTO_COVER_DISABLED" && state.disabled ? "1" : undefined),
}));
vi.mock("../storage.server", () => ({
  getPrivateBucket: () => ({}),
  readRaw: async (key: string) => state.storage.get(key),
}));
const app = { ...cover, ...server };
const game = {
  kind: "game",
  id: "a",
  price: 7000,
  platform: "switch1",
  cartridgeImage: "/covers/a.png",
  cost: 1234,
};
const twin = { ...game, id: "b", platform: "switch2" };
const path = "search-cover/d1/";
const files = {
  read: async (key: string) => state.storage.get(path + key),
  write: async (key: string, value: string) => {
    state.storage.set(path + key, value);
  },
  image: async (url: string) => picture(url.charCodeAt(8)),
};
const fetchIndex = (etag?: string) =>
  app.serveCovers(
    new Request("https://local.test/api/search-covers", {
      headers: etag ? { "if-none-match": etag } : undefined,
    }),
  );
beforeEach(() => {
  state.rev = state.version = state.loaded = 1;
  state.degraded = state.disabled = false;
  state.storage.clear();
  state.products = [game, twin];
});

describe("cover assets from the release runner", () => {
  beforeEach(() => {
    vi.stubEnv("D1_DATABASE_ID", "example");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "account");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "dummy");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("recovers only original public product files and keeps authentication on the bucket origin", async () => {
    const image = new Uint8Array(await picture(13));
    const calls: { url: URL; options: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (input: string, options: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, options });
      if (url.hostname === "assets.nintendo.com")
        return new Response(null, {
          status: 302,
          headers: { location: "https://banan.to/api/files/products/a/front.webp" },
        });
      if (url.hostname === "banan.to") return new Response(null, { status: 403 });
      return new Response(image);
    });
    const remote = remoteFiles();
    const recovered = await remote.image("/api/files/products/a/front.webp?size=123");
    expect(new Uint8Array(recovered)).toEqual(image);
    for (const url of [
      "/api/files/chat/a/file.png",
      "/api/files/orders/a/file.png",
      "https://assets.nintendo.com/image/upload/icon",
      "https://assets.nintendo.com.evil/api/files/products/a/front.png",
      "/api/files/products/a%2F..%2Fchat/front.webp",
    ])
      await expect(remote.image(url)).rejects.toThrow();
    const signed = calls.filter((c) => new Headers(c.options.headers).has("authorization"));
    expect(signed).toHaveLength(1);
    expect(signed[0].url.origin).toBe("https://api.cloudflare.com");
    expect(signed[0].url.pathname.endsWith("/objects/files/products/a/front.webp")).toBe(true);
    expect(signed[0].options.redirect).toBe("error");
    expect(remote.transfers.r2).toBe(1);
  });
  it("caps fallback bytes and refuses the first publication when most sources fail", async () => {
    const image = new Uint8Array(await picture(14));
    const writes = vi.fn();
    vi.stubGlobal("fetch", async (input: string, options: RequestInit) => {
      const url = new URL(input);
      if (options.method === "PUT") writes();
      if (url.pathname.endsWith("/a.png"))
        return new Response(image, { headers: { "content-type": "image/png" } });
      if (url.hostname === "banan.to") return new Response(null, { status: 403 });
      return new Response(image, { headers: { "content-length": String(10 * 1024 * 1024 + 1) } });
    });
    const remote = remoteFiles();
    const snapshot = {
      revision: 1,
      products: ["a", "b", "c"].map((id) => ({
        ...game,
        id,
        cartridgeImage: "/api/files/products/" + id + ".png",
      })),
      confirm: vi.fn(),
    };
    const result = await buildCovers(app, snapshot, remote);
    expect(result.stats).toMatchObject({
      assets: 3,
      failedDownloads: 2,
      indexed: 1,
      transfers: { r2Failed: 2, http: 1 },
    });
    await expect(publish(app, remote, snapshot, result)).rejects.toThrow(/most cover assets/);
    expect(writes).not.toHaveBeenCalled();
  });
});

describe("local cover matching", () => {
  it("keeps editions grouped for the platform filter and rejects empty or unrelated inputs", async () => {
    const source = await files.image(game.cartridgeImage);
    const { index, stats } = await buildCovers(app, await app.d1CoverSnapshot(), files);
    expect(stats.decoded).toBe(1);
    const resized = await sharp(source).resize(112).jpeg({ quality: 35 }).toBuffer();
    const { data, info } = await sharp(resized)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ids = app.matchCovers(index, data, info.width, info.height);
    expect(ids).toEqual(["a", "b"]);
    expect(
      state.products.filter(
        (p) => ids.includes(String(p.id)) && matchesNintendoPlatformFilter(p, "switch2"),
      ),
    ).toEqual([twin]);
    const foreign = await sharp(await picture(2100))
      .ensureAlpha()
      .raw()
      .toBuffer();
    expect(app.matchCovers(index, foreign, 320, 480)).toEqual([]);
    expect(app.matchCovers(index, new Uint8Array(40000), 100, 100)).toEqual([]);
    expect(app.fingerprint(data, 12, 12)).toBeNull();
  });
  it("normalizes orientation once and permits square artwork without an offline offer", async () => {
    const original = await picture(26, true);
    const rotated = await sharp(original)
      .rotate(270)
      .withMetadata({ orientation: 6 })
      .png()
      .toBuffer();
    const products = [
      {
        ...game,
        cartridgeImage: undefined,
        nintendoCardImage: "/covers/b.png",
        coverImage: "/covers/c.png",
      },
    ];
    const result = await buildCovers(
      app,
      { products, revision: 1 },
      { image: async (url: string) => (url.includes("b.png") ? rotated : original) },
    );
    expect(result.index.entries.map((e: cover.CoverEntry) => e[1])).toEqual([1, 2]);
    expect(result.index.entries[0][2]).toBe(result.index.entries[1][2]);
  });
  it("rejects untrusted origins, redirects to private destinations, stale schemas and malformed rows", () => {
    expect(allowedAsset("https://assets.nintendo.com/image/upload/a")).toBe(true);
    for (const url of [
      "http://assets.nintendo.com/a",
      "https://assets.nintendo.com:8123/a",
      "https://u@assets.nintendo.com/a",
      "https://assets.nintendo.com.evil/a",
      "https://127.0.0.1/a",
      "/api/auth",
      "/api/files/../private",
    ])
      expect(allowedAsset(url)).toBe(false);
    const row = ["g", 0, "a".repeat(80)];
    const data = { algorithm: app.COVER_ALGORITHM, version: "f".repeat(64), entries: [row] };
    for (const invalid of [
      null,
      {},
      { ...data, algorithm: -1 },
      { ...data, secret: "x" },
      { ...data, entries: [row, row] },
      { ...data, entries: [["g", 4, row[2]]] },
      { ...data, entries: [["g", 1, "b"]] },
    ])
      expect(() => app.validateCoverIndex(invalid)).toThrow();
  });
});

describe("cover provenance and publication", () => {
  it("drops ineligible records, banners and wraps including deleted products", () => {
    const { eligible, sources } = app.collectCoverSources([
      game,
      { ...game, id: "hidden", is_hidden: true },
      { ...game, id: "inactive", isActive: false },
      { ...game, id: "deleted", _deleted: true },
      { ...game, id: "card", kind: "gift_card" },
      { ...game, id: "wrap", wrapUrl: game.cartridgeImage },
      { ...game, id: "banner", bannerImage: game.cartridgeImage },
    ]);
    expect(eligible).toBe(3);
    expect(sources.map((s) => s.id)).toEqual(["a"]);
  });
  it("reuses unchanged content, reacts to crops and changed bytes at the same URL", async () => {
    const snapshot = await app.d1CoverSnapshot();
    const a = await buildCovers(app, snapshot, files);
    const b = await buildCovers(
      app,
      { ...snapshot, products: [{ ...game, price: 18000 }, twin] },
      files,
      a.cache,
    );
    expect(b.stats.decoded).toBe(0);
    expect(b.index).toEqual(a.index);
    const c = await buildCovers(
      app,
      {
        ...snapshot,
        products: [
          { ...game, isHidden: true },
          twin,
          { ...game, id: "new", cartridgeImage: "/covers/n.png" },
        ],
      },
      files,
      b.cache,
    );
    expect(c.stats.decoded).toBe(1);
    expect(c.index.entries.map((e: cover.CoverEntry) => e[0])).toEqual(["b", "new"]);
    const edited = await buildCovers(app, snapshot, { image: async () => picture(83) }, b.cache);
    expect(edited.stats.decoded).toBe(1);
    expect(edited.index.version).not.toBe(a.index.version);
    const cropped = await buildCovers(
      app,
      {
        ...snapshot,
        products: [
          { ...game, cartridgeImageTrim: { left: 0.07, top: 0, width: 0.86, height: 1 } },
          twin,
        ],
      },
      files,
      b.cache,
    );
    expect(cropped.stats.decoded).toBe(1);
    expect(cropped.index.entries[0][2]).not.toBe(cropped.index.entries[1][2]);
  });
  it("checks current visibility before a conditional response, failing closed even on revision fallback", async () => {
    const snapshot = await app.d1CoverSnapshot();
    await publish(app, files, snapshot, await buildCovers(app, snapshot, files));
    const response = await fetchIndex();
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toMatch(/covers\/|price|cost|revision|cacheKeys|sources/);
    const etag = response.headers.get("etag")!;
    expect((await fetchIndex(etag)).status).toBe(304);
    state.rev = state.loaded = state.version = 2;
    state.products = [{ ...game, hidden: true }, twin];
    const fresh = await fetchIndex(etag);
    expect(fresh.status).toBe(200);
    expect((await fresh.json()).entries.map((e: cover.CoverEntry) => e[0])).toEqual(["b"]);
    state.products = [{ ...twin, cartridgeImage: "/covers/x.png" }];
    expect((await fetchIndex(etag)).status).toBe(503);
    state.products = [twin];
    state.rev = 0;
    expect((await fetchIndex(etag)).status).toBe(503);
    state.rev = 2;
    state.disabled = true;
    expect((await fetchIndex(etag)).status).toBe(503);
  });
  it("keeps the previous pointer on failed integrity checks or a concurrent save", async () => {
    const snapshot = await app.d1CoverSnapshot();
    const result = await buildCovers(app, snapshot, files);
    state.storage.set(path + "current", "old");
    await expect(
      publish(app, { ...files, read: async () => "corrupt" }, snapshot, result),
    ).rejects.toThrow();
    for (const overrides of [
      { rev: 0 },
      { version: 2 },
      { loaded: 0 },
      { degraded: true },
      { rev: 2, version: 2, loaded: 2 },
    ]) {
      Object.assign(state, { rev: 1, version: 1, loaded: 1, degraded: false }, overrides);
      await expect(publish(app, files, snapshot, result)).rejects.toThrow();
      expect(state.storage.get(path + "current")).toBe("old");
    }
  });
});
