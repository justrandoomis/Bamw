/**
 * The product page and the category page arrive drawn from the server.
 *
 * What must hold: the server draws exactly what a shopper's browser would have
 * drawn from the same data — the record /api/product gives a shopper, never an
 * admin's copy, never a hidden product — and the shelf it cuts is the head of
 * the very shelf the page computes once the catalogue arrives. And a date must
 * read the same on the server as in any browser, or React throws the server's
 * page away when it takes over.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ doc: { products: [] as any[], settings: {} as any } }));
const catalogue = vi.hoisted(() => ({ body: "" as string, etag: 'W/"1"', status: 200 }));

vi.mock("@/lib/db.server", () => ({
  getStore: async () => store.doc,
  getStoreSettings: async () => store.doc.settings,
  // A warm isolate: the product page reads its own snapshot, as it always has.
  hasStoreSnapshot: () => true,
  isStoreDegraded: () => false,
  storeDocRevision: () => 0,
}));
vi.mock("@/routes/api/data", () => ({
  answerCatalogueRead: async () =>
    new Response(catalogue.body, { status: catalogue.status, headers: { etag: catalogue.etag } }),
}));

import { categoryShelf, firstScreenCount } from "./categoryShelf";
import { categorySeed, productSeed } from "./page-seed.server";
import { formatDate } from "@/hub/utils/format";

const game = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: id,
  title: id,
  titleEn: id,
  category: "nintendo_games",
  price: 10000,
  nintendoCardImage: `/api/files/products/${id}/square.jpg`,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

describe("a product page drawn on the server", () => {
  beforeEach(() => {
    store.doc = {
      products: [
        game("visible", { cost: 4000, supplier: "someone" }),
        game("hidden", { isHidden: true }),
        game("inactive", { status: "inactive" }),
      ],
      settings: {},
    };
  });

  it("carries the shopper's copy of a visible product", async () => {
    const seed = await productSeed("visible");
    expect(seed?.lookup).toBe("visible");
    expect(seed?.product["id"]).toBe("visible");
    // The same serializer as /api/product: private fields never reach the page.
    expect(seed?.product).not.toHaveProperty("cost");
    expect(seed?.product).not.toHaveProperty("supplier");
  });

  it("draws nothing for a hidden, inactive or unknown product", async () => {
    // Decided in the browser as before, where an admin's session can see it.
    expect(await productSeed("hidden")).toBeNull();
    expect(await productSeed("inactive")).toBeNull();
    expect(await productSeed("no-such-game")).toBeNull();
    expect(await productSeed("  ")).toBeNull();
  });
});

describe("a category page drawn on the server", () => {
  const products = Array.from({ length: 40 }, (_, i) =>
    game(`g${String(i).padStart(2, "0")}`, { createdAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z` }),
  );

  beforeEach(() => {
    catalogue.body = JSON.stringify({ products });
    catalogue.etag = `W/"${Math.random()}"`;
    catalogue.status = 200;
  });

  it("is the head of the shelf the page computes, in the same order", async () => {
    const seed = await categorySeed("nintendo_games");
    const shelf = categoryShelf(products, "nintendo_games", {
      sortBy: "best_sellers",
      platform: "all",
      selectedGenre: "all",
    });
    expect(seed?.total).toBe(shelf.length);
    expect(seed?.cards.map((p) => p.id)).toEqual(
      shelf.slice(0, firstScreenCount("nintendo_games")).map((p) => p.id),
    );
  });

  it("sends a first screen, never the whole catalogue", async () => {
    const seed = await categorySeed("nintendo_games");
    expect(seed?.cards.length).toBe(firstScreenCount("nintendo_games"));
    expect(seed!.cards.length).toBeLessThan(products.length);
  });

  it("draws nothing when the catalogue cannot be read", async () => {
    catalogue.status = 503;
    expect(await categorySeed("nintendo_games")).toBeNull();
  });
});

describe("a date reads the same on the server and in every browser", () => {
  it("is told in the shop's time zone, whatever the machine's", () => {
    // 22:30 UTC on the 27th is already the 28th in Baghdad.
    expect(formatDate("2017-04-27T22:30:00.000Z")).toBe("Apr 28, 2017");
    // A bare date is that date.
    expect(formatDate("2017-04-28")).toBe("Apr 28, 2017");
  });
});
