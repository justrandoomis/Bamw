import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { createSqliteD1, PRODUCT_INDEX_SCHEMA } from "@/test/sqlite-d1";
import {
  cartLinePrice,
  initialVariantName,
  listingPrice,
  resolveUnitPrice,
} from "./productPricing";
import { buildProductView } from "./productImport/productView";
import { isProductPurchasable } from "./purchasable";

const db = createSqliteD1([
  ...PRODUCT_INDEX_SCHEMA,
  "CREATE TABLE store_rev (rev INTEGER PRIMARY KEY, updated_at TEXT)",
  "CREATE TABLE store_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)",
]);
vi.mock("./env.server", () => ({
  getEnv: () => ({ bananto: db }),
  env: () => undefined,
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
const { restoreEshopCards } = await import("./restore-eshop.server");
const us = "prd_735da583ab004b15";
const jp = "prd_2f826f550e0f431e";
const read = (id: string) =>
  JSON.parse(
    String(
      db.raw.prepare("SELECT value FROM store_kv WHERE key = ?").get("store:product:" + id)?.value,
    ),
  );

beforeEach(() => {
  db.raw.exec(
    "DELETE FROM store_rev; DELETE FROM store_kv; DELETE FROM product_index; INSERT INTO store_rev VALUES(8,'before'); INSERT INTO product_index(id) VALUES('unrelated');",
  );
  for (const id of [us, jp]) {
    const amounts =
      id === us
        ? [10, 20, 50, 70, 100, 150, 200]
        : Array.from({ length: 40 }, (_, i) => (i + 1) * 500);
    const product = {
      id,
      title: "Nintendo eShop Gift Card",
      kind: "digital_code",
      schemaId: "gift_card",
      isHidden: true,
      is_hidden: true,
      status: "نشط",
      isActive: true,
      isInfiniteStock: true,
      coverImage: "/kept.webp",
      cardCurrency: id === us ? "USD" : "JPY",
      cardRegion: id === us ? "US" : "JP",
      price: id === us ? 14500 : 6500,
      cost: 1234,
      categoryId: "cat_gift_cards",
      options: id === us ? [] : [{ id: "jpy_500", name: "Japan" }],
      types: amounts.map((n) => ({
        id: "old_" + n,
        price: 100,
        name: (id === us ? "$" : "¥") + n.toLocaleString("en-US"),
        cost: n,
      })),
      variants: [{ id: "stale", price: 50, name: "stale" }],
    };
    db.raw
      .prepare("INSERT INTO store_kv VALUES (?, ?, 'before')")
      .run("store:product:" + id, JSON.stringify(product));
  }
});
afterAll(() => db.close());

it("updates the original USA range without changing its URL, SKU, prices or Japan", async () => {
  await restoreEshopCards();
  const original = {
    ...read(us),
    slug: "usa-5-200",
    sku: "USA-200",
    seoTitle: "Card $5–$200",
    highlights: ["$5 to $200 options", "USA region"],
  };
  db.raw
    .prepare("UPDATE store_kv SET value=? WHERE key=?")
    .run(JSON.stringify(original), "store:product:" + us);
  const japan = read(jp);
  const { correctEshopDescription } = await import("./restore-eshop.server");
  expect(await correctEshopDescription()).toBe(true);
  expect(await correctEshopDescription()).toBe(false);
  expect(read(jp)).toEqual(japan);
  expect(read(us)).toEqual({
    ...original,
    seoTitle: "Card $5–$100",
    highlights: ["$5 to $100 options", "USA region"],
  });
});

it("refuses removed face values from an older cart before any wallet debit", async () => {
  await restoreEshopCards();
  const store = await import("./db.server");
  const { createOrderForUser } = await import("./orders.server");
  const catalog = vi.spyOn(store, "getStore").mockResolvedValueOnce({
    products: [read(us)],
  } as Awaited<ReturnType<typeof store.getStore>>);
  try {
    await expect(
      createOrderForUser({ id: "shopper" } as Parameters<typeof createOrderForUser>[0], [
        { productId: us, quantity: 1, typeId: "old_20" },
      ]),
    ).rejects.toThrow("card_value_unavailable");
  } finally {
    catalog.mockRestore();
  }
});

it("restores the original two listings exactly once and charges all 46 selected amounts", async () => {
  expect(await restoreEshopCards()).toBe(true);
  expect(await restoreEshopCards()).toBe(false);
  expect(db.raw.prepare("SELECT rev FROM store_rev").all()).toEqual([{ rev: 9 }]);
  expect(db.raw.prepare("SELECT count(*) AS n FROM product_index").get()?.n).toBe(3);
  for (const id of [us, jp]) {
    const product = read(id);
    expect(isProductPurchasable(product)).toBe(true);
    expect(product).toMatchObject({ coverImage: "/kept.webp", cost: 1234 });
    const amounts =
      id === us ? [5, 10, 25, 50, 70, 100] : Array.from({ length: 40 }, (_, i) => 500 * (i + 1));
    const expected = amounts.map((n) => n * (id === us ? 1600 : 14.5));
    const view = buildProductView(product, "ar")!;
    expect(product.types).toEqual(product.variants);
    expect(listingPrice(product)).toBe(expected[0]);
    expect(view.variants.map((t) => t.price)).toEqual(expected);
    expect(initialVariantName(view.variants, view.price, view.options)).toBe(
      id === us ? "$5" : "¥500",
    );
    expect(
      db.raw.prepare("SELECT price,hidden FROM product_index WHERE id=?").get(id),
    ).toMatchObject({ price: expected[0], hidden: 0 });
    for (const [i, row] of view.variants.entries()) {
      const choice = { optionId: row.optionId, typeId: row.id };
      expect(resolveUnitPrice(product, choice).unitPrice).toBe(expected[i]);
      expect(cartLinePrice(product, { ...choice, price: 100 })).toBe(expected[i]);
    }
  }
  expect(read(us).types[1]).toMatchObject({ id: "old_10", cost: 10 });
  expect(read(us).types[2].id).not.toBe("old_20");
});
it("rolls back listings and receipt together if a concurrent edit changes an overlay", async () => {
  const original = db.batch.bind(db);
  vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
    db.raw
      .prepare("UPDATE store_kv SET value = ? WHERE key = ?")
      .run('{"edited":true}', "store:product:" + us);
    return original(statements);
  });
  await expect(restoreEshopCards()).rejects.toThrow();
  expect(read(us)).toEqual({ edited: true });
  expect(read(jp).isHidden).toBe(true);
  expect(db.raw.prepare("SELECT rev FROM store_rev").get()?.rev).toBe(8);
  expect(db.raw.prepare("SELECT COUNT(*) AS n FROM store_kv").get()?.n).toBe(2);
});
