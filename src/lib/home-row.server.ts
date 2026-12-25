import { homeGames } from "./homeShelf";
import { applyDealToProduct, readDealsConfig } from "./deals";
import { toPublicProduct } from "./public-product.server";
import { isProductPurchasable } from "./purchasable";
import type { StoreDoc } from "./types";

// Outside the store: namespace so this derived row cannot be loaded as a store section.
// Bump the key if the ranking or required inputs change.
export const HOME_SNAPSHOT_SQL = `SELECT MAX(rev) AS rev, (SELECT value FROM store_kv WHERE key = ?) AS value FROM store_rev`;
export const HOME_ROW = "listing:home:v1";
type Product = Record<string, unknown>;
const cardFields = new Set([
  "id",
  "title",
  "titleEn",
  "titleAr",
  "english_name",
  "subtitle",
  "slug",
  "seriesName",
  "seriesNameEn",
  "series",
  "originalPrice",
  "price",
  "status",
  "isActive",
  "kind",
  "platform",
  "switch2Enhanced",
  "category",
  "categoryId",
  "categoryTitle",
  "category_id",
  "category_title",
  "schemaId",
  "schema_id",
  "englishSupport",
  "genre",
  "genres",
  "developer",
  "publisher",
  "metacriticRating",
  "metacriticScore",
  "rating",
  "cartridgeImage",
  "cartridgeImageTrim",
  "nintendoCardImage",
  "nintendoCardImageTrim",
  "nintendo_card_image",
  "squareGameImage",
  "squareImage",
  "square_card_image",
  "image",
  "coverImage",
  "coverImageTrim",
  "coverHiResImage",
  "coverUrl",
  "box_front_url",
  "banner",
  "bannerImage",
  "listingImage",
  "mainImage",
  "frontImage",
  "packagingFrontImage",
  "thumbnailImage",
  "cardArtwork",
  "card_artwork",
  "listing_image",
  "main_image",
  "cover_image",
  "front_image",
  "packaging_front_image",
  "thumbnail_image",
  "cartridge_image",
  "brand",
  "releaseDate",
  "release_date",
  "releaseYear",
  "release_year",
  "createdAt",
  "created_at",
  "updatedAt",
  "updated_at",
  "stock",
  "sales",
  "displayOrder",
  "isHidden",
  "is_hidden",
  "hidden",
  "visibility",
  "badges",
  "tags",
  "deal",
  "options",
  "types",
]);
const priceInputs = [
  "cost",
  "costPrice",
  "baseCost",
  "basePrice",
  "accountPrice",
  "accountOnlinePrice",
];
const lists = ["types", "options", "variants", "editions", "dlcs"];

function card(product: Product) {
  return Object.fromEntries(Object.entries(product).filter(([key]) => cardFields.has(key)));
}

// Price floors must be applied at request time, even on a scheduled deal boundary.
// Only prices and costs are needed from variants. Never serialize these inputs to HTML.
export const HOME_LIMIT = 8;
// Keep a second row in D1 so a delete can promote the next game without scanning the store.
export const HOME_RESERVE = 2 * HOME_LIMIT;
function candidates(source: Product[]) {
  return homeGames(source)
    .slice(0, HOME_RESERVE)
    .map((p) => {
      const row: Product = card(p);
      for (const key of priceInputs) row[key] = p[key];
      for (const key of lists) {
        const list = p[key];
        if (Array.isArray(list)) {
          row[key] = list.map((item) => ({
            price: item?.price,
            originalPrice: item?.originalPrice,
            cost: item?.cost,
          }));
        }
      }
      return row;
    });
}

export function homeRow(doc: Pick<StoreDoc, "products" | "settings">, rev: number) {
  return {
    rev,
    products: candidates(doc.products as Product[]),
    deals: readDealsConfig(doc.settings),
  };
}

export function decodeHomeRow(
  value: string | null,
  rev: number,
): ReturnType<typeof homeRow> | null {
  if (!value) return null;
  try {
    const row = JSON.parse(value);
    if (
      row?.rev === rev &&
      Array.isArray(row.products) &&
      row.products.length <= HOME_RESERVE &&
      row.products.every((p: unknown) => p && typeof p === "object") &&
      Array.isArray(row.deals?.campaigns)
    )
      return row;
  } catch {
    // Leave malformed projections to the recovery path.
  }
  return null;
}

export type HomeChange = { saved: Product; source?: StoreDoc } | { deleted: string };

export function advanceHomeRow(row: ReturnType<typeof homeRow>, change: HomeChange, rev: number) {
  const saved = "saved" in change ? change.saved : null;
  const id = String("deleted" in change ? change.deleted : change.saved.id);
  const source = ("source" in change && change.source?.products) || row.products;
  const index = source.findIndex((p) => String(p.id) === id);
  const products = [...source] as Product[];
  if (index !== -1) products.splice(index, 1);
  if (saved) products.splice(Math.max(index, 0), 0, saved);
  return { ...row, rev, products: candidates(products) };
}

export function publicCards(row: ReturnType<typeof homeRow>) {
  const now = Date.now();
  return row.products
    .filter(isProductPurchasable)
    .slice(0, HOME_LIMIT)
    .map((product) => card(toPublicProduct(applyDealToProduct(product, row.deals, now))));
}
