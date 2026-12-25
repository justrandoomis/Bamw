import { beforeEach, expect, it, vi } from "vitest";
import { listingPricing } from "./productPricing";
import { homeRow, publicCards } from "./home-row.server";
import { homeShelfSeed } from "./home-shelf.server";
import type { StoreDoc } from "./types";

const db = vi.hoisted(() => ({
  first: vi.fn(),
  write: vi.fn(),
  load: vi.fn(),
  revision: vi.fn(),
}));
vi.mock("./d1.server", () => ({ d1First: db.first, d1Run: db.write }));
vi.mock("./db.server", () => ({ getStore: db.load, storeDocRevision: db.revision }));

const game = (id: string) => ({
  id,
  title: id,
  category: "nintendo_games",
  price: 10000,
  cost: 5500,
  options: [{ price: 7000, originalPrice: 9000, cost: 5500, internalNote: "private-marker" }],
  supplierPassword: "private-marker",
  nintendoCardImage: "/square.jpg",
});
const doc = {
  products: [
    { ...game("hidden"), hidden: true },
    { ...game("draft"), status: "draft" },
    { ...game("unpriced"), price: 0 },
    ...Array.from({ length: 12 }, (_, i) => game("public" + i)),
  ],
  settings: {},
} as unknown as StoreDoc;
beforeEach(() => {
  vi.resetAllMocks();
  db.load.mockResolvedValue(doc);
  db.revision.mockReturnValue(7);
  db.write.mockResolvedValue(undefined);
  db.first.mockResolvedValue({ rev: 7, value: null });
});

it("renders the first eight in one database read without a Worker cache or a full catalogue", async () => {
  const row = homeRow(doc, 7);
  db.first.mockResolvedValue({ rev: 7, value: JSON.stringify(row) });
  const cards = await homeShelfSeed();
  expect(cards).toHaveLength(8);
  expect(cards?.every((p) => String(p.id).startsWith("public"))).toBe(true);
  expect(JSON.stringify(cards)).not.toMatch(/private-marker|cost|5500|supplier/);
  expect(listingPricing(cards?.[0])).toEqual({ unitPrice: 7000, originalUnitPrice: 9000 });
  expect(db.first).toHaveBeenCalledOnce();
  expect(db.load).not.toHaveBeenCalled();
  expect(db.write).not.toHaveBeenCalled();
});

it.each([null, "{", JSON.stringify(homeRow(doc, 6))])(
  "repairs missing, corrupt or outdated rows on first render #%#",
  async (value) => {
    db.first.mockResolvedValue({ rev: 7, value });
    expect(await homeShelfSeed()).toEqual(publicCards(homeRow(doc, 7)));
    expect(db.write).toHaveBeenCalledOnce();
    expect(db.write.mock.calls[0].at(-1)).toBe(7);
  },
);

it("discards the backfill if another writer commits while the catalogue loads", async () => {
  db.first.mockResolvedValueOnce({ rev: 7 }).mockResolvedValue({ rev: 8 });
  expect(await homeShelfSeed()).toBeNull();
  expect(db.write).not.toHaveBeenCalled();
});

it("does not publish a partial or stale source document", async () => {
  db.revision.mockReturnValue(0);
  expect(await homeShelfSeed()).toBeNull();
  expect(db.write).not.toHaveBeenCalled();
});

it("tolerates a failed repair write and fails closed on read errors", async () => {
  db.write.mockRejectedValue(new Error("offline"));
  expect(await homeShelfSeed()).toHaveLength(8);
  db.first.mockRejectedValue(new Error("offline"));
  expect(await homeShelfSeed()).toBeNull();
});
