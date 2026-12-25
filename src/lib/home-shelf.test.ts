import { beforeEach, expect, it, vi } from "vitest";
import { listingPricing } from "./productPricing";
import { advanceHomeRow, homeRow, publicCards } from "./home-row.server";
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

it("removes hidden games and ranks new games without copying their private fields", () => {
  const initial = homeRow(doc, 7);
  const hidden = advanceHomeRow(initial, { saved: { ...initial.products[0], hidden: true } }, 8);
  expect(publicCards(hidden).map((p) => p.id)).toEqual(initial.products.slice(1, 9).map((p) => p.id));
  const added = advanceHomeRow(hidden, { saved: { ...game("new"), sales: 800 } }, 9);
  expect(publicCards(added)[0].id).toBe("new");
  expect(JSON.stringify(publicCards(added))).not.toMatch(/private-marker|cost|5500|supplier/);
  expect(initial.rev).toBe(7);
});

it("limits a stalled recovery without cancelling the database repair", async () => {
  vi.useFakeTimers();
  try {
    let resume!: (doc: StoreDoc) => void;
    db.load.mockReturnValue(new Promise<StoreDoc>((resolve) => { resume = resolve; }));
    const result = homeShelfSeed();
    await vi.advanceTimersByTimeAsync(451);
    expect(await result).toBeNull();
    resume(doc);
    await vi.advanceTimersByTimeAsync(1);
    expect(db.write).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
