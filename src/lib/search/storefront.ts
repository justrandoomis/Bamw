import type { Product } from "../types";
import { matchesNintendoPlatformFilter } from "../nintendoListing";
import { numberTwin } from "./names";
import { normalize } from "./normalize";
import { catalogueIndex, searchStoreTitles, type IndexedProduct } from "./products";
import { findSearchOffer, type SearchOffer } from "./offers";
import { parseStoreQuery, type StoreQuery } from "./storeQuery";

export { parseStoreQuery, removeStoreChip, type StoreChip, type StoreQuery } from "./storeQuery";
export { warmCatalogueIndex, catalogueIndex, catalogueQuery, suggestSearch } from "./products";

export interface StoreMatch {
  product: Product;
  offer?: SearchOffer;
}
export interface StoreAlternative {
  product: Product;
  reason: "number" | "platform" | "edition" | "offer";
}
export interface StoreResults {
  parsed: StoreQuery;
  matches: StoreMatch[];
  alternatives: StoreAlternative[];
}

/** A console suffix, a price or a number in the description is never a sequel. */
function hasPart(entry: IndexedProduct, part: string): boolean {
  const roman = numberTwin(part);
  return entry.terms.some(
    (term, i) =>
      entry.weights[i] === 1 &&
      (term === part || term === roman || term.match(/\d+/g)?.includes(part)),
  );
}

function secondaryProduct(entry: IndexedProduct): boolean {
  return (
    entry.product.isDlc === true ||
    entry.product.kind === "gift_card" ||
    entry.product.categoryId === "cat_gift_cards" ||
    /boostercoursepass|expansionpass|seasonpass|giftcard|dlc|بطاقهشحن|اضافه/.test(entry.nameBlob)
  );
}

/** One path for the full page and its first six suggestions. No display limit here. */
export function searchStorefront(
  products: readonly Record<string, unknown>[],
  raw: string,
  visualIds?: readonly string[],
): StoreResults {
  const parsed = parseStoreQuery(raw);
  const { title, chips, conflict } = parsed;
  const matches: StoreMatch[] = [];
  const alternatives: StoreAlternative[] = [];
  const results = { parsed, matches, alternatives };
  if (conflict || (!title && !chips.length && !visualIds) || visualIds?.length === 0)
    return results;

  const index = catalogueIndex(products);
  const visual = visualIds && new Map(visualIds.map((id, i) => [String(id), i]));
  const parts = normalize(title).match(/\d+/g) ?? [];
  const offers = new Map<IndexedProduct, SearchOffer>();
  const rejected = new Map<string, StoreAlternative>();
  function eligible(entry: IndexedProduct) {
    const product = entry.product as Product;
    const id = String(product.id);
    if (product.id == null || !id || (visual && !visual.has(id))) return false;
    function reject(reason: StoreAlternative["reason"]) {
      if (title && !visual && !rejected.has(id)) rejected.set(id, { product, reason });
      return false;
    }
    if (!parts.every((part) => hasPart(entry, part))) return reject("number");
    if (!chips.length) return true;
    const offer = findSearchOffer(product, parsed);
    if (offer === null) {
      if (parsed.platform && !matchesNintendoPlatformFilter(product, parsed.platform))
        return reject("platform");
      return reject(parsed.edition ? "edition" : "offer");
    }
    if (offer) offers.set(entry, offer);
    return true;
  }

  const ranked = title ? searchStoreTitles(index, title, eligible) : index.filter(eligible);
  if (!title) {
    ranked.sort((a, b) =>
      visual
        ? visual.get(String(a.product.id))! - visual.get(String(b.product.id))!
        : b.sales - a.sales || a.displayOrder - b.displayOrder,
    );
  } else if (!parsed.purchase && !/booster|expansion|season|gift|eshop|شحن/i.test(title)) {
    // A popular add-on can repeat the entire title of its parent game.
    ranked.sort((a, b) => Number(secondaryProduct(a)) - Number(secondaryProduct(b)));
  }
  if (parsed.cheapest)
    ranked.sort((a, b) => (offers.get(a)?.price ?? Infinity) - (offers.get(b)?.price ?? Infinity));

  const seen = new Set<string>();
  for (const entry of ranked) {
    const product = entry.product as Product;
    const id = String(product.id);
    if (seen.has(id)) continue;
    seen.add(id);
    matches.push({ product, offer: offers.get(entry) });
  }
  for (const [id, item] of rejected) {
    if (!seen.has(id)) alternatives.push(item);
    if (alternatives.length === 3) break;
  }
  return results;
}
