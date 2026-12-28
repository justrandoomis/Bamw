/**
 * Which products stand on a category's shelf, and in what order.
 *
 * Lifted out of `/category/$categoryId` unchanged, so the server can draw the
 * first screen of the shelf into the HTML with the very same rules the page
 * uses once the catalogue has arrived in the browser. Two copies of these
 * rules would sooner or later disagree, and the cards would rearrange
 * themselves under the shopper's thumb the moment the page came alive.
 */
import { UNRANKED, bestSellerRank } from "@/lib/bestSellers";
import { productGenreIds } from "@/lib/genres";
import { picturedFirst } from "@/lib/listingOrder";
import { freshnessScore, releaseTime } from "@/lib/listingSort";
import { matchesNintendoPlatformFilter } from "@/lib/nintendoListing";
import { listingPricing } from "@/lib/productPricing";
import { getProductCategory } from "@/lib/productSection";
import { isVisibleToPublic } from "@/lib/purchasable";

/*
  «اجعل الالعاب الاكثر مبيعا عالميا تظهر افتراضيا وليس ترتيب عشوائي»

  `best_sellers` is new and is the default. `newest` is kept, because it is a
  real thing a customer might want — it simply was not a sensible DEFAULT for a
  catalogue where 1,530 games were imported in one batch and therefore all share
  a timestamp to the minute, which reads as no order at all.
*/
export type SortOption =
  | "best_sellers"
  | "newest"
  | "price_asc"
  | "price_desc"
  | "rating"
  | "release_date";
export type PlatformOption = "all" | "switch1" | "switch2";

export const DEFAULT_SORT: SortOption = "best_sellers";

/** The games shelf, under any of the ids it has been known by. */
export function isNintendoGamesCategory(categoryId: string): boolean {
  return (
    categoryId === "nintendo-switch-games" ||
    categoryId === "cat_nintendo" ||
    categoryId === "nintendo_games" ||
    categoryId === "cat_1"
  );
}

/**
 * How many cards the shelf draws in its first render — and so how many the
 * server draws into the HTML.
 *
 * A phone's first screen and a little more: six rows of three games, six rows
 * of two products; three rows on the widest grid. It used to be sixty games
 * in one render, which on a throttled phone was one long task of its own right
 * when the page should be answering a thumb. The shelf grows from here by
 * itself as soon as it is on screen (see useProgressiveList), a step per task,
 * so the member still finds the same cards below — they are just not all
 * drawn in the same breath.
 */
export function firstScreenCount(categoryId: string): number {
  return isNintendoGamesCategory(categoryId) ? 18 : 12;
}

/** Is this product, visible to the public, on this category's shelf at all? */
export function isOnCategoryShelf(p: any, categoryId: string): boolean {
  // Basic visibility & active check
  if (!isVisibleToPublic(p)) return false;

  // Category check
  const targetCat = categoryId.toLowerCase();
  const resolved = getProductCategory(p);

  if (targetCat === "all") return true;
  if (
    targetCat === "nintendo_games" ||
    targetCat === "cat_nintendo" ||
    targetCat === "nintendo-switch-games"
  ) {
    return resolved === "game";
  }
  if (targetCat === "hardware" || targetCat === "cat_hardware") return resolved === "hardware";
  if (targetCat === "amiibo" || targetCat === "cat_amiibo") return resolved === "amiibo";
  if (targetCat === "accessories" || targetCat === "cat_accessories")
    return resolved === "accessory";
  if (targetCat === "gift-cards" || targetCat === "gift_cards" || targetCat === "cat_gift_cards") {
    return resolved === "gift_card";
  }
  if (targetCat === "used" || targetCat === "cat_used") return resolved === "used";
  const pCat = String(p.category || p.categoryId || "").toLowerCase();
  return pCat === targetCat || resolved === targetCat;
}

/**
 * The shop's genres some product on this shelf has.
 *
 * Only the shop's own genres, and only those some product here has. Every
 * distinct raw genre and tag used to become a chip of its own — over 200 on
 * this page, Arabic beside raw English, "football" beside "football / soccer",
 * Nintendo's "Shop Shop" and "Other". Each raw string now folds into the
 * shop's genres (src/lib/genres.ts), so the row is one short, Arabic list in a
 * fixed order.
 */
export function shelfGenreIds(products: readonly any[] | undefined, categoryId: string): Set<string> {
  const present = new Set<string>();
  if (!products) return present;
  for (const p of products) {
    if (!isOnCategoryShelf(p, categoryId)) continue;
    for (const id of productGenreIds(p)) present.add(id);
  }
  return present;
}

type ShelfFilters = { platform: PlatformOption; selectedGenre: string };

/** The server and the browser share the same visibility, ordering and filter rules. */
export function categoryShelf(
  products: readonly any[] | undefined,
  categoryId: string,
  options: ShelfFilters & { sortBy: SortOption },
): any[] {
  if (!products) return [];
  const filtered = products.filter(
    (p) => isOnCategoryShelf(p, categoryId) && matchesFilters(p, options, productGenreIds),
  );
  return sortShelf(filtered, options.sortBy);
}

function matchesFilters(
  product: any,
  { platform, selectedGenre }: ShelfFilters,
  genres: (product: any) => Set<string>,
) {
  return (
    (selectedGenre === "all" || genres(product).has(selectedGenre)) &&
    matchesNintendoPlatformFilter(product, platform)
  );
}

/**
 * A single catalogue revision and category. Build the genre chips from the
 * same sets that answer taps. All sorts are stable and use only row fields,
 * so filtering the ordered list preserves the order of ties and pictured rows.
 * Keep this index local to the route, never across catalogue revisions.
 */
export function prepareCategoryShelf(products: readonly any[], categoryId: string) {
  const rows = products.filter((p) => isOnCategoryShelf(p, categoryId));
  const byProduct = new Map<any, Set<string>>();
  const genreIds = new Set<string>();
  for (const p of rows) {
    const ids = productGenreIds(p);
    byProduct.set(p, ids);
    for (const id of ids) genreIds.add(id);
  }
  const genres = (p: any) => byProduct.get(p)!;
  return {
    genreIds,
    order(sortBy: SortOption) {
      const ordered = sortShelf(rows.slice(), sortBy);
      return (filters: ShelfFilters) =>
        filters.platform === "all" && filters.selectedGenre === "all"
          ? ordered
          : ordered.filter((p) => matchesFilters(p, filters, genres));
    },
  };
}

/** Called with a fresh array. Never mutate the catalogue or the prepared rows. */
function sortShelf(filtered: any[], sortBy: SortOption): any[] {
  /*
    Sort keys computed ONCE per product, not inside the comparator.

    Both date sorts built their key in a closure the comparator called on
    BOTH operands, so a sort of 1,714 games ran that closure about 29,270
    times — each call constructing up to two `Date`s and running up to two
    regexes over a string. Measured on this catalogue: 35.2 ms against 2.9 ms
    for the identical ordering with the key computed once per product.

    This is the ordinary decorate–sort–undecorate, and it is exactly
    equivalent: the same key function, the same tie-break on id, just not
    recomputed n log n times.
  */
  const keyed =
    sortBy === "release_date"
      ? new Map(filtered.map((p: any) => [p, releaseTime(p)]))
      : sortBy === "newest" ||
          !["best_sellers", "price_asc", "price_desc", "rating"].includes(sortBy)
        ? new Map(filtered.map((p: any) => [p, freshnessScore(p)]))
        : null;

  /*
    The best-seller rank, computed once per product for the same reason every
    other sort key here is: the comparator runs about 29,270 times on this
    shelf, and `bestSellerRank` folds and scans a title.

    Freshness is the tiebreak, so the thousand-odd games the list does not
    name keep the order they had before — this puts a head on the shelf, it
    does not reshuffle the tail.
  */
  /*
    «السعر: من الأقل» has to sort by the number ON the card.

    It sorted by `product.price`, which since the card started leading with
    the ordinary offline account is not what any of these cards print — a
    product whose offline tier is a row has a `price` no customer sees. A
    cheapest-first shelf that disagrees with its own visible prices is worse
    than no sort at all. Computed once per product, like every other key here.
  */
  const priced =
    sortBy === "price_asc" || sortBy === "price_desc"
      ? new Map(filtered.map((p: any) => [p, listingPricing(p).unitPrice || 0]))
      : null;

  const ranked =
    sortBy === "best_sellers"
      ? new Map(
          filtered.map((p: any) => [
            p,
            [bestSellerRank(p.titleEn || p.english_name || p.title), freshnessScore(p)] as const,
          ]),
        )
      : null;

  filtered.sort((a: any, b: any) => {
    switch (sortBy) {
      case "best_sellers": {
        const [rankA, freshA] = ranked?.get(a) ?? [UNRANKED, 0];
        const [rankB, freshB] = ranked?.get(b) ?? [UNRANKED, 0];
        if (rankA !== rankB) return rankA - rankB;
        if (freshA !== freshB) return freshB - freshA;
        return String(b.id || "").localeCompare(String(a.id || ""));
      }
      case "price_asc":
        return (priced?.get(a) ?? 0) - (priced?.get(b) ?? 0);
      case "price_desc":
        return (priced?.get(b) ?? 0) - (priced?.get(a) ?? 0);
      case "rating":
        return (Number(b.metacriticRating) || 0) - (Number(a.metacriticRating) || 0);
      default: {
        const valA = keyed?.get(a) ?? 0;
        const valB = keyed?.get(b) ?? 0;
        if (valA !== valB) return valB - valA;
        return String(b.id || "").localeCompare(String(a.id || ""));
      }
    }
  });

  /*
    Whatever the member chose to sort by, a listing with no artwork comes
    after the ones that have it. A stable partition, so «الأرخص» is still
    cheapest-first inside each group rather than being scrambled by a second
    sort on a boolean.
  */
  return picturedFirst(filtered);
}
