/**
 * A page drawn on the server in a Cloudflare location that has not served the
 * shop lately still arrives drawn.
 *
 * What must hold: the order of reads is this isolate's own record, then the
 * record kept in R2 for the current revision, then the catalogue — and a kept
 * record is used only while it is exactly what a fresh build would draw: the
 * same catalogue revision, the same build of the Worker, the same deals
 * window, under a day old, and for this very page. Anything else is rebuilt,
 * and a record built from a catalogue that changed while it was being built is
 * never kept.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rev: 7,
  build: "abc123def456abc123def456abc123def456abcd",
  catalogue: { body: "", rev: 7, etag: 'W/"1"', hang: false },
  catalogueReads: 0,
  storeReads: 0,
  warmIsolate: false,
  docRev: 7,
  doc: { products: [] as any[], settings: {} as any },
  objects: new Map<string, string>(),
  gets: 0,
  puts: 0,
}));

vi.mock("@/lib/build-commit", () => ({
  BUILD_COMMIT_UNKNOWN: "unknown",
  buildCommit: () => state.build,
}));
vi.mock("@/lib/d1.server", () => ({
  d1First: async () => ({ rev: state.rev }),
}));
vi.mock("@/lib/storage.server", () => ({
  getPrivateBucket: () => ({
    get: async (key: string) => {
      state.gets++;
      const text = state.objects.get(key);
      return text === undefined ? null : { size: text.length, text: async () => text };
    },
    put: async (key: string, value: string) => {
      state.puts++;
      state.objects.set(key, value);
    },
    list: async () => ({ objects: [] }),
    delete: async () => undefined,
  }),
}));
vi.mock("@/lib/db.server", () => ({
  getStore: async () => {
    state.storeReads++;
    return state.doc;
  },
  getStoreSettings: async () => state.doc.settings,
  hasStoreSnapshot: () => state.warmIsolate,
  isStoreDegraded: () => false,
  storeDocRevision: () => state.docRev,
}));
vi.mock("@/routes/api/data", () => ({
  answerCatalogueRead: async () => {
    state.catalogueReads++;
    // A cold location: the catalogue takes longer than any page will wait.
    if (state.catalogue.hang) await new Promise(() => undefined);
    return new Response(state.catalogue.body, {
      status: 200,
      headers: {
        etag: state.catalogue.etag,
        "x-catalog-version": String(state.catalogue.rev),
      },
    });
  },
}));

import { categorySeed, forgetPageSeedsForTests, productSeed } from "./page-seed.server";
import { dealsCacheKey } from "./deals";
import { homeGames } from "./homeShelf";
import {
  SEED_RECORD_MAX_AGE_MS,
  SEED_RECORD_SHAPE,
  seedRecordIsCurrent,
  seedRecordKey,
  type SeedRecord,
} from "./page-seed-store.server";

const game = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: `${id}-slug`,
  title: id,
  titleEn: id,
  category: "nintendo_games",
  price: 10000,
  nintendoCardImage: `/api/files/products/${id}/square.jpg`,
  screenshots: [`https://assets.example/${id}/shot.jpg`],
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

const shelfOf = (prefix: string) => Array.from({ length: 30 }, (_, i) => game(`${prefix}${i}`));

function setCatalogue(products: any[], rev: number) {
  state.catalogue.body = JSON.stringify({ products });
  state.catalogue.rev = rev;
  state.catalogue.etag = `W/"${rev}-${Math.random()}"`;
}

/** Lets the work a page left behind (the R2 write) finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const categoryKey = seedRecordKey("category", "nintendo_games");

beforeEach(() => {
  forgetPageSeedsForTests();
  state.rev = 7;
  state.build = "abc123def456abc123def456abc123def456abcd";
  state.catalogue.hang = false;
  state.catalogueReads = 0;
  state.storeReads = 0;
  state.warmIsolate = false;
  state.docRev = 7;
  state.doc = { products: [game("g1", { cost: 4000 })], settings: {} };
  state.objects.clear();
  state.gets = 0;
  state.puts = 0;
  setCatalogue(shelfOf("a"), 7);
});

it("serves eight current home games across isolates without waiting for the catalogue", async () => {
  const { homeShelfSeed, rememberHomeShelf } = await import("./home-shelf.server");
  const products = [game("unpriced", { price: 0 }), ...shelfOf("home")];
  const deals = { enabled: false, campaigns: [] };
  const key = dealsCacheKey(deals);
  rememberHomeShelf(products, 0, deals, key);
  expect(await homeShelfSeed()).toBeNull();
  rememberHomeShelf(products, state.rev, deals, key);
  const expected = homeGames(products).slice(0, 8);
  expect(expected).toHaveLength(8);
  expect(expected.some((item) => item.id === "unpriced")).toBe(false);
  expect(await homeShelfSeed()).toEqual(expected);
  await settle();
  expect(state.puts).toBe(1);
  vi.resetModules();
  const cold = await import("./home-shelf.server");
  expect(await cold.homeShelfSeed()).toEqual(expected);
  state.rev++;
  expect(await cold.homeShelfSeed()).toBeNull();
  state.rev--;
  state.build = "another-build";
  expect(await cold.homeShelfSeed()).toBeNull();
  expect(state.catalogueReads + state.storeReads).toBe(0);
});

describe("a category page in a cold location", () => {
  it("is built once, kept, and then read from R2 by an isolate that has nothing", async () => {
    const first = await categorySeed("nintendo_games");
    expect(first?.cards.length).toBe(18);
    expect(state.catalogueReads).toBe(1);
    await settle();
    expect(state.puts).toBe(1);
    expect(JSON.parse(state.objects.get(categoryKey)!).rev).toBe(7);

    // Another isolate, in a location whose catalogue cache is empty.
    forgetPageSeedsForTests();
    state.catalogue.hang = true;
    const second = await categorySeed("nintendo_games");
    expect(second?.cards.map((p) => p.id)).toEqual(first?.cards.map((p) => p.id));
    expect(second?.total).toBe(first?.total);
    expect(second?.banners.length).toBeGreaterThan(0);
    expect(state.catalogueReads).toBe(1);
  });

  it("asks this isolate's own record before R2", async () => {
    await categorySeed("nintendo_games");
    await settle();
    const gets = state.gets;
    state.catalogue.hang = true;
    expect(await categorySeed("nintendo_games")).not.toBeNull();
    expect(state.gets).toBe(gets);
    expect(state.catalogueReads).toBe(1);
  });

  it("is never drawn from a record older than the last save", async () => {
    await categorySeed("nintendo_games");
    await settle();

    // A save: the revision moves and the shelf changes.
    state.rev = 8;
    setCatalogue(shelfOf("b"), 8);
    const fromThisIsolate = await categorySeed("nintendo_games");
    expect(fromThisIsolate?.cards[0]?.id).toMatch(/^b/);

    forgetPageSeedsForTests();
    const fromAnother = await categorySeed("nintendo_games");
    expect(fromAnother?.cards[0]?.id).toMatch(/^b/);
    await settle();
    expect(JSON.parse(state.objects.get(categoryKey)!).rev).toBe(8);
  });

  it("rebuilds rather than reads a record from R2 that a save has passed", async () => {
    await categorySeed("nintendo_games");
    await settle();
    forgetPageSeedsForTests();
    state.rev = 8;
    setCatalogue(shelfOf("b"), 8);
    const seed = await categorySeed("nintendo_games");
    expect(seed?.cards[0]?.id).toMatch(/^b/);
    expect(state.catalogueReads).toBe(2);
  });

  it("does not keep a record built from a catalogue that changed while it was built", async () => {
    // The revision read says 8; the catalogue answer was built at 7.
    state.rev = 8;
    setCatalogue(shelfOf("a"), 7);
    expect(await categorySeed("nintendo_games")).not.toBeNull();
    await settle();
    expect(state.puts).toBe(0);
  });

  it("does not read a record kept by another build of the Worker", async () => {
    await categorySeed("nintendo_games");
    await settle();
    forgetPageSeedsForTests();
    state.build = "fff000fff000fff000fff000fff000fff000ffff";
    state.catalogue.hang = true;
    expect(await categorySeed("nintendo_games")).toBeNull();
  });

  it("keeps nothing when the build cannot name its commit", async () => {
    state.build = "unknown";
    expect(await categorySeed("nintendo_games")).not.toBeNull();
    await settle();
    expect(state.gets).toBe(0);
    expect(state.puts).toBe(0);
  });

  it("keeps nothing for a category with no shelf", async () => {
    await categorySeed("no_such_category");
    await settle();
    expect(state.puts).toBe(0);
  });

  it("writes nothing when R2 already holds this revision", async () => {
    await categorySeed("nintendo_games");
    await settle();
    expect(state.puts).toBe(1);
    // R2 holds a current record; a build that happens anyway does not write it again.
    forgetPageSeedsForTests();
    await categorySeed("nintendo_games");
    await settle();
    expect(state.puts).toBe(1);
  });
});

describe("a product page on a cold isolate", () => {
  it("is drawn from the kept record without reading the catalogue", async () => {
    state.warmIsolate = false;
    const first = await productSeed("g1");
    expect(first?.product["id"]).toBe("g1");
    expect(first?.product).not.toHaveProperty("cost");
    expect(state.storeReads).toBe(1);
    await settle();
    expect(state.puts).toBe(1);

    const second = await productSeed("g1");
    expect(second?.product).toEqual(first?.product);
    expect(state.storeReads).toBe(1);
  });

  it("reads the catalogue again after a save", async () => {
    await productSeed("g1");
    await settle();
    state.rev = 8;
    state.docRev = 8;
    state.doc = { products: [game("g1", { price: 12000 })], settings: {} };
    const seed = await productSeed("g1");
    expect(seed?.product["price"]).toBe(12000);
    expect(state.storeReads).toBe(2);
    await settle();
    expect(JSON.parse(state.objects.get(seedRecordKey("product", "g1"))!).rev).toBe(8);
  });

  it("does not keep a product read from a snapshot older than the revision", async () => {
    state.rev = 8;
    state.docRev = 7;
    expect(await productSeed("g1")).not.toBeNull();
    await settle();
    expect(state.puts).toBe(0);
  });

  it("keeps a product only under its own id or slug", async () => {
    expect((await productSeed("G1"))?.product["id"]).toBe("g1");
    await settle();
    expect(state.puts).toBe(0);
    await productSeed("g1-slug");
    await settle();
    expect(state.puts).toBe(1);
  });

  it("uses the isolate's own snapshot when it has one, and asks R2 nothing", async () => {
    state.warmIsolate = true;
    expect((await productSeed("g1"))?.product["id"]).toBe("g1");
    expect(state.gets).toBe(0);
    expect(state.storeReads).toBe(1);
  });

  it("keeps nothing while a deal moves prices by the clock", async () => {
    state.doc.settings = {
      deals: {
        enabled: true,
        campaigns: [{ id: "c1", occasion: "eid", percent: 10, enabled: true }],
      },
    };
    await productSeed("g1");
    await settle();
    expect(state.puts).toBe(0);
  });
});

describe("whether a kept record is still true", () => {
  const record = (extra: Partial<SeedRecord<unknown>> = {}): SeedRecord<unknown> => ({
    shape: SEED_RECORD_SHAPE,
    kind: "category",
    page: "nintendo_games",
    rev: 7,
    build: "b1",
    dealsKey: "",
    deals: { enabled: false, campaigns: [] },
    builtAt: 1_000_000_000_000,
    seed: { cards: [] },
    ...extra,
  });
  const expectFor = (extra: Record<string, unknown> = {}) => ({
    kind: "category" as const,
    page: "nintendo_games",
    rev: 7,
    build: "b1",
    now: 1_000_000_000_000 + 1_000,
    ...extra,
  });

  it("is when everything matches", () => {
    expect(seedRecordIsCurrent(record(), expectFor())).toBe(true);
  });

  it("is not for another revision, build, page or kind", () => {
    expect(seedRecordIsCurrent(record(), expectFor({ rev: 8 }))).toBe(false);
    expect(seedRecordIsCurrent(record(), expectFor({ rev: 0 }))).toBe(false);
    expect(seedRecordIsCurrent(record(), expectFor({ build: "b2" }))).toBe(false);
    expect(seedRecordIsCurrent(record(), expectFor({ build: null }))).toBe(false);
    expect(seedRecordIsCurrent(record(), expectFor({ page: "nintendo_devices" }))).toBe(false);
    expect(seedRecordIsCurrent(record(), expectFor({ kind: "product" }))).toBe(false);
    expect(seedRecordIsCurrent(record({ shape: 99 }), expectFor())).toBe(false);
  });

  it("is not past a day, the life the catalogue cache gives a revision", () => {
    const now = 1_000_000_000_000 + SEED_RECORD_MAX_AGE_MS;
    expect(seedRecordIsCurrent(record(), expectFor({ now }))).toBe(false);
  });

  it("is not once a timed deal's five-minute window has moved", () => {
    const deals = { enabled: true, campaigns: [{ id: "c1" } as any] };
    const builtAt = 1_000_000_200_000;
    const kept = record({ deals, builtAt, dealsKey: `deals:${Math.floor(builtAt / 300_000)}` });
    expect(seedRecordIsCurrent(kept, expectFor({ now: builtAt + 1_000 }))).toBe(true);
    expect(seedRecordIsCurrent(kept, expectFor({ now: builtAt + 300_000 }))).toBe(false);
  });

  it("keeps odd ids under a hashed key and plain ones as they are", () => {
    expect(seedRecordKey("category", "nintendo_games")).toBe("page-seed/category/nintendo_games.json");
    expect(seedRecordKey("product", "Zelda/../x")).toMatch(/^page-seed\/product\/h-[0-9a-f]{16}\.json$/);
    expect(seedRecordKey("product", "لعبة")).toMatch(/^page-seed\/product\/h-[0-9a-f]{16}\.json$/);
  });
});
