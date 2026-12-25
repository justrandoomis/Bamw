import { homeGames } from "./homeShelf";
import { applyDealToProduct, readDealsConfig } from "./deals";
import { toPublicProduct } from "./public-product.server";
import { isProductPurchasable } from "./purchasable";
import type { StoreDoc } from "./types";

// Outside the store: namespace so this derived row cannot be loaded as a store section.
// Bump the key if the ranking or required inputs change.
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
export function homeRow(doc: Pick<StoreDoc, "products" | "settings">, rev: number) {
  const products = homeGames(doc.products as Product[])
    .slice(0, 8)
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
  return { rev, products, deals: readDealsConfig(doc.settings) };
}

export function publicCards(row: ReturnType<typeof homeRow>) {
  const now = Date.now();
  return row.products
    .filter(isProductPurchasable)
    .map((product) => card(toPublicProduct(applyDealToProduct(product, row.deals, now))));
}
