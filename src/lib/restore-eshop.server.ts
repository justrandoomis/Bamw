import { d1Batch, invalidateStoreCache } from "./db.server";
import { d1All, d1First } from "./d1.server";
import { HOME_ROW, HOME_SNAPSHOT_SQL, decodeHomeRow } from "./home-row.server";
import { productIndexStatements } from "./product-index.server";
import { applyHiddenIntent, isProductHidden, isProductPurchasable } from "./purchasable";
import { listingPrice, resolveUnitPrice } from "./productPricing";
import type { Product } from "./types";

const marker = "migration:eshop:2026-12-27";
const cards = [
  {
    id: "prd_735da583ab004b15",
    currency: "USD",
    region: "US",
    rate: 1600,
    amounts: [5, 10, 25, 50, 70, 100],
    symbol: "$",
    oldPrice: 14500,
  },
  {
    id: "prd_2f826f550e0f431e",
    currency: "JPY",
    region: "JP",
    rate: 14.5,
    amounts: Array.from({ length: 40 }, (_, i) => (i + 1) * 500),
    symbol: "¥",
    oldPrice: 6500,
  },
];

type Row = Record<string, unknown>;
const face = (row: Row) => Number(String(row.name).replace(/[^0-9]/g, ""));
const label = (symbol: string, amount: number) => symbol + amount.toLocaleString("en-US");

// Keep the two original products, their slugs, media, fulfilment rules and type
// IDs. Never repurpose an old $20 cart selection for a new $25 denomination.
export function restoredCard(product: Product, now: string) {
  const spec = cards.find((c) => c.id === product.id);
  if (
    !spec ||
    product._deleted ||
    product.cardCurrency !== spec.currency ||
    product.cardRegion !== spec.region ||
    product.schemaId !== "gift_card" ||
    product.kind !== "digital_code" ||
    !/eshop/i.test(product.title) ||
    !isProductHidden(product) ||
    Number(product.price) !== spec.oldPrice ||
    !Array.isArray(product.types) ||
    (product.options != null && (!Array.isArray(product.options) || product.options.length > 1)) ||
    product.editions?.length
  ) {
    throw new Error("Unexpected eShop listing. Review before repricing.");
  }

  const { amounts, symbol, rate } = spec;
  const price = amounts[0] * rate;
  // Only the denominations carry a price. Pricing the region itself would
  // suppress preselection of the lowest denomination on the detail page.
  const options: Row[] = ((product.options ?? []) as Row[]).map((o) => ({
    ...o,
    price: undefined,
    originalPrice: 0,
  }));
  const optionId = String(options[0]?.id ?? "");
  const previous = new Map((product.types as Row[]).map((t) => [face(t), t]));
  const types = amounts.map((amount) => {
    const existing = previous.get(amount);
    return {
      ...existing,
      id: String(existing?.id || "typ_eshop_" + spec.region.toLowerCase() + "_" + amount),
      name: label(symbol, amount),
      optionId,
      price: amount * rate,
      originalPrice: 0,
    };
  });
  const cardValue = label(symbol, amounts[0]) + "–" + label(symbol, amounts[amounts.length - 1]);
  const result = {
    ...product,
    options,
    types,
    variants: types,
    price,
    basePrice: price,
    originalPrice: 0,
    cardValue,
    updatedAt: now,
    updated_at: now,
  };
  applyHiddenIntent(result, false);
  if (
    !isProductPurchasable(result) ||
    listingPrice(result) !== price ||
    new Set(types.map((t) => t.id)).size !== types.length ||
    types.some((t) => resolveUnitPrice(result, { typeId: t.id, optionId }).unitPrice !== t.price)
  ) {
    throw new Error("eShop price or visibility check failed");
  }
  return result;
}

export function restoreEshopCards() {
  return updateListings(
    marker,
    cards.map((c) => c.id),
    restoredCard,
  );
}

/** Keep the established URL and SKU. Only the original marketing copy
 * still advertised a $200 option after the six new amounts went live. */
export function correctEshopDescription() {
  return updateListings(marker + ":description", [cards[0].id], (product) => {
    if (
      product.id !== cards[0].id ||
      product.cardValue !== "$5–$100" ||
      product.cardCurrency !== "USD" ||
      !Array.isArray(product.types) ||
      product.types.map(face).join(",") !== cards[0].amounts.join(",")
    ) {
      throw new Error("eShop denominations have changed");
    }
    const corrected = { ...product };
    const range = (text: string) =>
      text.replace(/\$5( to |–)\$200/g, (_match, join) => "$5" + join + "$100");
    for (const field of ["description_short", "seoTitle", "seoDescription", "ogDescription"]) {
      const value = product[field];
      if (typeof value === "string") corrected[field] = range(value);
    }
    if (Array.isArray(product.highlights)) {
      corrected.highlights = product.highlights.map((x) => (typeof x === "string" ? range(x) : x));
    }
    return corrected;
  });
}

/** One native D1 transaction. The unique receipt prevents repeat deliveries of
 * the cron from overwriting later edits. A revision or overlay change between
 * reading and committing must roll the entire change back. */
async function updateListings(
  marker: string,
  ids: string[],
  transform: (product: Product, now: string) => Product,
) {
  if (await d1First(`SELECT 1 FROM store_kv WHERE key = ?`, marker)) return false;
  const keys = ids.map((id) => "store:product:" + id);
  const snapshot = await d1First<{ rev: number; value: string | null }>(
    HOME_SNAPSHOT_SQL,
    HOME_ROW,
  );
  if (!snapshot?.rev) throw new Error("No catalogue revision");
  const rows = await d1All<{ key: string; value: string }>(
    `SELECT key, value FROM store_kv WHERE key IN (${keys.map(() => "?").join(",")}) ORDER BY key`,
    ...keys,
  );
  const now = new Date().toISOString();
  const products = rows.map((r) => transform(JSON.parse(r.value), now));
  if (
    rows.length !== keys.length ||
    products.some((p, i) => rows[i].key !== "store:product:" + p.id)
  )
    throw new Error("Expected existing eShop overlays");
  const next = snapshot.rev + 1;
  const home = decodeHomeRow(snapshot.value, snapshot.rev);
  // The home snapshot contains games only. Carry its revision forward without
  // requiring a cold catalogue read after a change to two gift cards.
  const statements = [
    {
      sql: "INSERT INTO store_kv(key,value,updated_at) VALUES (?, ?, ?)",
      params: [marker, String(next), now],
    },
    {
      sql: "INSERT INTO store_rev(rev,updated_at) SELECT CASE WHEN MAX(rev) = ? THEN ? ELSE MAX(rev) END, ? FROM store_rev",
      params: [snapshot.rev, next, now],
    },
    ...rows
      .map((r, i) => ({
        sql: "UPDATE store_kv SET value = ?, updated_at = ? WHERE key = ? AND value = ?",
        params: [JSON.stringify(products[i]), now, r.key, r.value],
      }))
      .flatMap((update) => [
        update,
        {
          // Abort with a duplicate receipt on a failed compare-and-swap.
          sql: "INSERT INTO store_kv(key,value,updated_at) SELECT ?, ?, ? WHERE changes() <> 1",
          params: [marker, "conflict", now],
        },
      ]),
    ...productIndexStatements(products, next, new Map()),
    ...(home
      ? [
          {
            sql: "UPDATE store_kv SET value = ?, updated_at = ? WHERE key = ?",
            params: [JSON.stringify({ ...home, rev: next }), now, HOME_ROW],
          },
        ]
      : []),
    { sql: "DELETE FROM store_rev WHERE rev < ?", params: [next] },
  ];
  await d1Batch(statements, { atomic: true });
  invalidateStoreCache();
  return true;
}
