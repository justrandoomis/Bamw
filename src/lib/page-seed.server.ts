/**
 * What the server draws into the HTML of a product page and a category page.
 *
 * Until now both pages were sent as skeletons, and the browser drew them only
 * after it had downloaded and run the JavaScript and then fetched the page's
 * data — on a phone on a slow line, the product's picture appeared about six
 * seconds after the page was asked for, and nothing in the HTML told the
 * browser which picture that would be. Here the server answers with the same
 * record the browser would have fetched, so the page arrives drawn and its
 * main picture is in the first bytes.
 *
 * No new road to the database. Each page reads the catalogue the way its own
 * browser request already did:
 *
 * - a product page through `getStore()`, the same snapshot `/api/product`
 *   reads — and the page then no longer asks `/api/product` at all, so a page
 *   view costs the database the same or less than before;
 * - a category page through the very function behind `GET /api/data`, as a
 *   shopper with no cookie, so it is answered from the copy held in the
 *   Worker's cache for the current revision, built only on a miss — the same
 *   miss the shopper's own catalogue request would otherwise have paid for a
 *   moment later.
 *
 * Neither ever holds the page back for long: past {@link SEED_DEADLINE_MS} the
 * page is sent as it was before (drawn in the browser) and the read finishes
 * for the requests that follow.
 */
import { answerCatalogueRead } from "@/routes/api/data";
import { categoryBannerPool } from "@/lib/categoryBanners";
import {
  DEFAULT_SORT,
  categoryShelf,
  firstScreenCount,
  shelfGenreIds,
} from "@/lib/categoryShelf";
import { getStore, isStoreDegraded } from "@/lib/db.server";
import { applyDealToProduct, readDealsConfig } from "@/lib/deals";
import { findProductByIdOrSlug } from "@/lib/productRouting";
import { toPublicProduct } from "@/lib/public-product.server";
import { isVisibleToPublic } from "@/lib/purchasable";
import type { CategorySeed, ProductSeed } from "@/lib/page-seed";

/**
 * How long a page waits for its record before it is sent without one.
 *
 * A warm isolate answers in a few milliseconds. A cold one may have to read
 * the catalogue — seconds — and a blank screen for that long is worse than
 * the skeleton the page used to start with.
 */
export const SEED_DEADLINE_MS = 1_200;

function withinDeadline<T>(work: Promise<T>, ms = SEED_DEADLINE_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work.catch(() => null), late]).finally(() => clearTimeout(timer));
}

/**
 * The product, exactly as `/api/product` answers a shopper — or null, and the
 * page behaves as it always has (a hidden or unknown product is decided in
 * the browser, where an admin's session can still see a hidden one).
 */
export async function productSeed(lookup: string): Promise<ProductSeed | null> {
  if (!lookup.trim()) return null;
  const store = await withinDeadline(getStore());
  if (!store || isStoreDegraded(store)) return null;

  const match = findProductByIdOrSlug(store.products || [], lookup);
  if (!match || !isVisibleToPublic(match)) return null;

  // The same two steps, in the same order, as /api/product's public branch.
  const deals = readDealsConfig(store.settings as Record<string, unknown> | undefined);
  const product = toPublicProduct(
    applyDealToProduct(match as unknown as Record<string, unknown>, deals),
  );
  return { lookup, product, at: Date.now() };
}

/*
  The public slim catalogue, parsed once per version.

  The cached answer is a 3 MB string; parsing it costs tens of milliseconds,
  which is more than a page should spend on every view. It is parsed when its
  ETag changes — a new revision, a deal opening, a deploy — and the shelves
  cut from it are kept beside it.
*/
let parsed: { etag: string; products: any[]; shelves: Map<string, ShelfCut> } | undefined;

interface ShelfCut {
  cards: any[];
  total: number;
  genreIds: string[];
}

/** A shelf nobody asked for twice need not be kept; a typo'd URL is not a shelf. */
const SHELF_MEMO_LIMIT = 24;

const CATALOGUE_URL = "https://banan.to/api/data?slim=1";

async function publicSlimCatalogue(): Promise<{ etag: string; products: any[] } | null> {
  // No cookie: answered as a shopper, never as an admin, whoever is looking.
  const response = await answerCatalogueRead(new Request(CATALOGUE_URL, { method: "GET" }));
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const etag = response.headers.get("etag") || "";
  if (etag && parsed?.etag === etag) {
    await response.body?.cancel().catch(() => undefined);
    return parsed;
  }
  const body = (await response.json().catch(() => null)) as { products?: unknown } | null;
  const products = Array.isArray(body?.products) ? (body.products as any[]) : [];
  if (products.length === 0) return null;
  if (!etag) return { etag, products };
  parsed = { etag, products, shelves: new Map() };
  return parsed;
}

/**
 * The first screen of a category's shelf, in its default order, with what the
 * header and the genre chips need to say the same thing they will say once
 * the whole catalogue has arrived.
 */
export async function categorySeed(categoryId: string): Promise<CategorySeed | null> {
  const catalogue = await withinDeadline(publicSlimCatalogue());
  if (!catalogue) return null;

  const memo = parsed && parsed.etag === catalogue.etag ? parsed.shelves : undefined;
  let cut = memo?.get(categoryId);
  if (!cut) {
    const shelf = categoryShelf(catalogue.products, categoryId, {
      sortBy: DEFAULT_SORT,
      platform: "all",
      selectedGenre: "all",
    });
    cut = {
      cards: shelf.slice(0, firstScreenCount(categoryId)),
      total: shelf.length,
      genreIds: [...shelfGenreIds(catalogue.products, categoryId)],
    };
    if (memo) {
      if (memo.size >= SHELF_MEMO_LIMIT) memo.clear();
      memo.set(categoryId, cut);
    }
  }

  return {
    categoryId,
    ...cut,
    // Drawn afresh for every page, as the browser draws it: a shuffled pool.
    banners: categoryBannerPool(catalogue.products, categoryId),
  };
}
