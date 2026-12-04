/**
 * @vitest-environment node
 */
/**
 * The catalogue's rows and its revision number come from the same moment.
 *
 * They were two parallel reads. A save landing between them gave the old rows
 * the new number, and everything keyed on that number — the Worker's
 * catalogue cache, the page records kept in R2 — held the old catalogue as the
 * current one until the next save. Here a save lands exactly there: right
 * after the rows are read, before the number is.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(":memory:");
let saveLandsAfterRowsRead = false;
let batchAvailable = true;

function saveNow() {
  db.prepare(`UPDATE store_kv SET value = ? WHERE key = 'store:products'`).run(
    JSON.stringify([product(2000)]),
  );
  db.prepare(`INSERT INTO store_rev (rev, updated_at) VALUES (2, 'now')`).run();
}

vi.mock("./d1.server", () => ({
  d1Ready: async () => true,
  d1All: async (sql: string, ...binds: unknown[]) => {
    const rows = db.prepare(sql).all(...(binds as never[]));
    if (saveLandsAfterRowsRead && /FROM store_kv/.test(sql)) {
      saveLandsAfterRowsRead = false;
      saveNow();
    }
    return rows;
  },
  d1First: async (sql: string, ...binds: unknown[]) => db.prepare(sql).get(...(binds as never[])),
  d1Run: async () => {},
  d1RunChanges: async () => 0,
  d1BatchRun: async () => [],
  getD1: () => ({
    prepare: (sql: string) => db.prepare(sql),
    ...(batchAvailable
      ? {
          // One transaction: every statement sees the same moment, and no
          // save can land between them.
          batch: async (statements: { all: () => unknown[] }[]) =>
            statements.map((statement) => ({ results: statement.all() })),
        }
      : {}),
  }),
  ensureSchema: async () => {},
  ensureUsersSchema: async () => {},
}));
vi.mock("./storage.server", () => ({
  listKeys: async () => [],
  mutateJson: async () => undefined,
  readJson: async (_key: string, fallback: unknown) => fallback,
  writeJson: async () => undefined,
}));
vi.mock("./whatsapp.server", () => ({ sendWhatsappMessage: async () => undefined }));
vi.mock("./telegram.server", () => ({ sendTelegramMessage: async () => undefined }));

const store = await import("./db.server");

function product(price: number) {
  return {
    id: "prd_00001",
    title: "Game 1",
    titleEn: "Game 1",
    slug: "game-1",
    price,
    stock: 3,
    status: "نشط",
    categoryId: "cat_nintendo",
    displayOrder: 1,
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

beforeEach(() => {
  db.exec(`DROP TABLE IF EXISTS store_kv`);
  db.exec(`DROP TABLE IF EXISTS store_rev`);
  db.exec(`CREATE TABLE store_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE store_rev (rev INTEGER PRIMARY KEY, updated_at TEXT NOT NULL)`);
  const insert = db.prepare(`INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?)`);
  insert.run("store", JSON.stringify({ categories: [{ id: "cat_nintendo", title: "ألعاب" }] }), "now");
  insert.run("store:products", JSON.stringify([product(1000)]), "now");
  db.prepare(`INSERT INTO store_rev (rev, updated_at) VALUES (1, 'now')`).run();
  store.invalidateStoreCache();
  saveLandsAfterRowsRead = false;
  batchAvailable = true;
});

function priceOf(doc: Awaited<ReturnType<typeof store.getStore>>): number {
  return Number((doc.products?.[0] as { price?: number } | undefined)?.price);
}

describe("the catalogue and its number are read together", () => {
  it("labels the rows with the revision they were read at, even when a save lands mid-read", async () => {
    saveLandsAfterRowsRead = true;
    const doc = await store.getStore();
    const label = store.storeDocRevision(doc);
    // Either the old catalogue with the old number, or the new with the new —
    // never the old prices under the new number.
    expect([`${priceOf(doc)}@${label}`]).toContain(label === 2 ? "2000@2" : "1000@1");
    expect(label).toBe(1);
  });

  it("still reads the catalogue where D1 has no batch", async () => {
    batchAvailable = false;
    const doc = await store.getStore();
    expect(priceOf(doc)).toBe(1000);
    expect(store.storeDocRevision(doc)).toBe(1);
  });
});
