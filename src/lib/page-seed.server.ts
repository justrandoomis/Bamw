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
 *
 * And neither depends on this isolate or this Cloudflare location having done
 * the work before. Each finished record is also kept in R2, keyed on the
 * catalogue revision and the build (src/lib/page-seed-store.server.ts), so the
 * order of reads is:
 *
 * 1. what this isolate already holds — its catalogue snapshot for a product,
 *    its last record for a category — when it is for the current revision;
 * 2. the record kept in R2 for the current revision, one small read;
 * 3. the build described above, and the record it makes is kept in R2 once
 *    the page has gone out, for every cold isolate and location after it.
 */
import { categoryBannerPool, BANNER_POOL_LIMIT, leadWithLightPicture } from "@/lib/categoryBanners";
import {
  DEFAULT_SORT,
  categoryShelf,
  firstScreenCount,
  shelfGenreIds,
} from "@/lib/categoryShelf";
import {
  getStore,
  getStoreMeta,
  getStoreSettings,
  hasStoreSnapshot,
  isStoreDegraded,
  storeDocRevision,
} from "@/lib/db.server";
import { applyDealToProduct, dealsCacheKey, readDealsConfig, type DealsConfig } from "@/lib/deals";
import { findProductByIdOrSlug } from "@/lib/productRouting";
import { toPublicProduct } from "@/lib/public-product.server";
import { isVisibleToPublic } from "@/lib/purchasable";
import type { CategorySeed, ProductSeed } from "@/lib/page-seed";
import { normalizePromotions, type PromotionsData } from "@/lib/promotions";
import {
  SEED_RECORD_SHAPE,
  dealsMoveWithTheClock,
  keepAlive,
  knownBuild,
  readCurrentRevision,
  readSeedRecord,
  seedRecordIsCurrent,
  writeSeedRecord,
  type SeedRecord,
} from "@/lib/page-seed-store.server";
import { answerCatalogueRead } from "@/routes/api/data";

/**
 * How long a page waits for its record before it is sent without one.
 *
 * A warm isolate answers in a few milliseconds, and a cold one with a record
 * kept in R2 in one read of the revision and one of the record. Only a page
 * whose record nobody has built for this revision yet has to read the
 * catalogue — seconds — and a blank screen for that long is worse than the
 * skeleton the page used to start with.
 */
export const SEED_DEADLINE_MS = 1_200;

function withinDeadline<T>(work: Promise<T>, ms = SEED_DEADLINE_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, ms));
  });
  return Promise.race([work.catch(() => null), late]).finally(() => clearTimeout(timer));
}

const timeLeft = (deadline: number) => deadline - Date.now();

/* --------------------------------- product -------------------------------- */

interface BuiltProduct {
  seed: ProductSeed;
  /** What a kept record needs, or null when this one must not be kept. */
  record: SeedRecord<Record<string, unknown>> | null;
}

/** The product as `/api/product` answers a shopper, from a catalogue snapshot. */
function productFromStore(
  store: Awaited<ReturnType<typeof getStore>>,
  lookup: string,
): BuiltProduct | null {
  if (!store || isStoreDegraded(store)) return null;

  const match = findProductByIdOrSlug(store.products || [], lookup);
  if (!match || !isVisibleToPublic(match)) return null;

  // The same two steps, in the same order, as /api/product's public branch.
  const builtAt = Date.now();
  const deals = readDealsConfig(store.settings as Record<string, unknown> | undefined);
  const product = toPublicProduct(
    applyDealToProduct(match as unknown as Record<string, unknown>, deals, builtAt),
  );

  /*
    Kept only under the product's own id or slug, as written — a typo, a
    different case or a title that happened to resolve is drawn but not kept,
    so the number of kept records is bounded by the catalogue and not by
    whatever URLs the world tries.
  */
  const page = lookup.trim();
  const ownName = page === String(match.id ?? "") || page === String(match.slug ?? "");
  const build = knownBuild();
  const rev = storeDocRevision(store);
  const record =
    ownName && build && rev > 0 && !dealsMoveWithTheClock(deals)
      ? {
          shape: SEED_RECORD_SHAPE,
          kind: "product" as const,
          page,
          rev,
          build,
          dealsKey: dealsCacheKey(deals, builtAt),
          deals,
          builtAt,
          seed: product,
        }
      : null;

  return { seed: { lookup, product, at: builtAt }, record };
}

/**
 * The product, exactly as `/api/product` answers a shopper — or null, and the
 * page behaves as it always has (a hidden or unknown product is decided in
 * the browser, where an admin's session can still see a hidden one).
 */
export async function productSeed(lookup: string): Promise<ProductSeed | null> {
  if (!lookup.trim()) return null;
  const deadline = Date.now() + SEED_DEADLINE_MS;

  // 1. This isolate's own snapshot: `getStore()` confirms it against the revision.
  if (hasStoreSnapshot()) {
    const store = await withinDeadline(getStore(), timeLeft(deadline));
    return store ? (productFromStore(store, lookup)?.seed ?? null) : null;
  }

  // 2. A cold isolate: the record kept for this product, if it is current.
  const page = lookup.trim();
  const revision = readCurrentRevision();
  const kept = readSeedRecord<Record<string, unknown>>("product", page);
  const read = await withinDeadline(Promise.all([revision, kept]), timeLeft(deadline));
  if (read) {
    const [rev, record] = read;
    if (seedRecordIsCurrent(record, { kind: "product", page, rev, build: knownBuild() })) {
      return { lookup, product: record.seed, at: Date.now() };
    }
  }

  // 3. The catalogue, as before — and what it makes is kept for the next cold isolate.
  const built = getStore().then((store) => productFromStore(store, lookup));
  keepAlive(
    built.then(async (result) => {
      const record = result?.record;
      if (!record) return;
      // Written only when nothing was saved since the revision was read, and nothing current is kept.
      if (record.rev !== (await revision)) return;
      if (seedRecordIsCurrent(await kept, { kind: "product", page, rev: record.rev, build: record.build })) return;
      await writeSeedRecord(record);
    }),
  );
  const result = await withinDeadline(built, timeLeft(deadline));
  return result?.seed ?? null;
}

/* -------------------------------- category -------------------------------- */

/*
  The public slim catalogue, parsed once per version.

  The cached answer is a 3 MB string; parsing it costs tens of milliseconds,
  which is more than a page should spend on every view. It is parsed when its
  ETag changes — a new revision, a deal opening, a deploy — and the shelves
  cut from it are kept beside it.
*/
let parsed:
  | { etag: string; rev: number; products: any[]; shelves: Map<string, CategoryCut> }
  | undefined;

/** What a category page's record holds: the shelf's first screen, and pictures to choose from. */
interface CategoryCut {
  cards: any[];
  total: number;
  genreIds: string[];
  /** A larger sample than one page shows, so each view can still draw its own. */
  bannerPool: string[];
}

/** A shelf nobody asked for twice need not be kept; a typo'd URL is not a shelf. */
const SHELF_MEMO_LIMIT = 24;

/** The category records this isolate last drew, checked against the revision on every view. */
const recentCategories = new Map<string, SeedRecord<CategoryCut>>();

function rememberCategory(record: SeedRecord<CategoryCut>) {
  if (!recentCategories.has(record.page) && recentCategories.size >= SHELF_MEMO_LIMIT) {
    recentCategories.clear();
  }
  recentCategories.set(record.page, record);
}

/** For tests: forget what this isolate holds. */
export function forgetPageSeedsForTests() {
  parsed = undefined;
  recentCategories.clear();
}

const CATALOGUE_URL = "https://banan.to/api/data?slim=1";

async function publicSlimCatalogue(): Promise<{
  etag: string;
  rev: number;
  products: any[];
} | null> {
  // No cookie: answered as a shopper, never as an admin, whoever is looking.
  const response = await answerCatalogueRead(new Request(CATALOGUE_URL, { method: "GET" }));
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const etag = response.headers.get("etag") || "";
  // The revision the answer was built and cached under.
  const rev = Number(response.headers.get("x-catalog-version") || 0) || 0;
  if (etag && parsed?.etag === etag) {
    await response.body?.cancel().catch(() => undefined);
    return parsed;
  }
  const body = (await response.json().catch(() => null)) as { products?: unknown } | null;
  const products = Array.isArray(body?.products) ? (body.products as any[]) : [];
  if (products.length === 0) return null;
  if (!etag) return { etag, rev, products };
  parsed = { etag, rev, products, shelves: new Map() };
  return parsed;
}

interface BuiltCategory {
  cut: CategoryCut;
  /** What a kept record needs, or null when this one must not be kept. */
  record: SeedRecord<CategoryCut> | null;
}

async function buildCategory(categoryId: string): Promise<BuiltCategory | null> {
  const builtAt = Date.now();
  const catalogue = await publicSlimCatalogue();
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
      bannerPool: categoryBannerPool(catalogue.products, categoryId, BANNER_POOL_LIMIT * 3),
    };
    if (memo) {
      if (memo.size >= SHELF_MEMO_LIMIT) memo.clear();
      memo.set(categoryId, cut);
    }
  }

  /*
    The deals the catalogue was priced with: `/api/data` read them from this
    isolate's settings snapshot a moment ago, so this is the same snapshot.
    If they cannot be read, the record is drawn but not kept — a record whose
    deals are unknown cannot be checked against the clock later.
  */
  const settings = await getStoreSettings().catch(() => null);
  const build = knownBuild();
  const deals: DealsConfig | null = settings ? readDealsConfig(settings) : null;
  const record =
    deals && build && catalogue.rev > 0 && cut.total > 0
      ? {
          shape: SEED_RECORD_SHAPE,
          kind: "category" as const,
          page: categoryId,
          rev: catalogue.rev,
          build,
          dealsKey: dealsCacheKey(deals, builtAt),
          deals,
          builtAt,
          seed: cut,
        }
      : null;
  return { cut, record };
}

/** One view's seed from a cut: the pictures are drawn afresh for every page, as the browser draws them. */
function dress(categoryId: string, cut: CategoryCut): CategorySeed {
  const pool = [...cut.bannerPool];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i] as string;
    pool[i] = pool[j] as string;
    pool[j] = tmp;
  }
  return {
    categoryId,
    cards: cut.cards,
    total: cut.total,
    genreIds: cut.genreIds,
    // Opened by a picture the edge resizes: it is the page's largest paint.
    banners: leadWithLightPicture(pool.slice(0, BANNER_POOL_LIMIT)),
  };
}

/**
 * The first screen of a category's shelf, in its default order, with what the
 * header and the genre chips need to say the same thing they will say once
 * the whole catalogue has arrived.
 */
export async function categorySeed(categoryId: string): Promise<CategorySeed | null> {
  const deadline = Date.now() + SEED_DEADLINE_MS;
  const build = knownBuild();
  const revision = readCurrentRevision();

  // 1. What this isolate drew last; R2 is asked at the same time only when it holds nothing.
  const recent = recentCategories.get(categoryId);
  let kept: Promise<SeedRecord<CategoryCut> | null> | undefined = recent
    ? undefined
    : readSeedRecord<CategoryCut>("category", categoryId);

  const rev = (await withinDeadline(revision, timeLeft(deadline))) ?? 0;
  if (rev > 0) {
    const expect = { kind: "category" as const, page: categoryId, rev, build };
    if (seedRecordIsCurrent(recent, expect)) return dress(categoryId, recent.seed);

    // 2. The record kept in R2 for this revision.
    kept ??= readSeedRecord<CategoryCut>("category", categoryId);
    const record = await withinDeadline(kept, timeLeft(deadline));
    if (seedRecordIsCurrent(record, expect)) {
      rememberCategory(record);
      return dress(categoryId, record.seed);
    }
  }

  // 3. The catalogue, as before — and what it makes is kept for every location after this one.
  const built = buildCategory(categoryId);
  const keptBefore = kept;
  keepAlive(
    built.then(async (result) => {
      const record = result?.record;
      if (!record) return;
      // Nothing was saved between the revision read and the build.
      if (record.rev !== (await revision)) return;
      rememberCategory(record);
      const expect = { kind: "category" as const, page: categoryId, rev: record.rev, build: record.build };
      if (seedRecordIsCurrent(await (keptBefore ?? Promise.resolve(null)), expect)) return;
      await writeSeedRecord(record);
    }),
  );
  const result = await withinDeadline(built, timeLeft(deadline));
  return result ? dress(categoryId, result.cut) : null;
}

/* ------------------------------- promotions ------------------------------- */

/**
 * How long the home page waits for the offer switches.
 *
 * They come from the same settings read `/api/promotions` makes, which an
 * isolate holds in memory for a minute at a time (and then confirms with one
 * small read). A cold isolate reads them from the database; past this the page
 * goes out as before — the hero drawn in the browser — and the read finishes
 * for the requests that follow. Short on purpose: the whole page waits on it.
 */
export const PROMOTIONS_SEED_DEADLINE_MS = 150;

/**
 * The last answer this Cloudflare location read, kept in its cache.
 *
 * A cold isolate seldom reads the settings inside the deadline (Google's
 * phone test on 2026-12-05: the home page went out with a grey box where the
 * hero goes, and the slide was drawn only after the JavaScript and
 * `/api/promotions` had run, seconds later). Only then is this read, and what
 * it gives is marked as possibly old: the browser asks `/api/promotions` again
 * as the page starts, so a switch changed meanwhile is right a moment later.
 */
type EdgeCache = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};
const edgeCache = (): EdgeCache | undefined =>
  (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;

/** Bumped when the shape of PromotionsData changes. */
const PROMOTIONS_EDGE_KEY = "https://banan.to/__edge/page-seed/promotions/v1";
/** A cache read is a millisecond or two; never let it hold the page. */
const PROMOTIONS_EDGE_DEADLINE_MS = 50;
/** What this isolate last kept, so an unchanged answer is not written again. */
let promotionsKept: string | null = null;

async function keepPromotionsAtEdge(promotions: PromotionsData): Promise<void> {
  const cache = edgeCache();
  const body = JSON.stringify(promotions);
  if (!cache || body === promotionsKept) return;
  await cache.put(
    new Request(PROMOTIONS_EDGE_KEY),
    new Response(body, {
      headers: { "content-type": "application/json", "cache-control": "max-age=86400" },
    }),
  );
  promotionsKept = body;
}

async function promotionsFromEdge(): Promise<PromotionsData | null> {
  const cache = edgeCache();
  if (!cache) return null;
  const hit = await cache.match(new Request(PROMOTIONS_EDGE_KEY));
  return hit ? normalizePromotions(await hit.json()) : null;
}

export interface PromotionsSeed {
  promotions: PromotionsData;
  /** False when it is this location's last answer, not one read just now. */
  fresh: boolean;
}

/** The offer switches exactly as `/api/promotions` answers them, or null. */
export async function promotionsSeed(): Promise<PromotionsSeed | null> {
  const read = getStoreMeta().then((store) =>
    normalizePromotions((store as { content?: { promotions?: unknown } }).content?.promotions),
  );
  keepAlive(read.then(keepPromotionsAtEdge));
  const promotions = await withinDeadline(read, PROMOTIONS_SEED_DEADLINE_MS);
  if (promotions) return { promotions, fresh: true };
  const kept = await withinDeadline(promotionsFromEdge(), PROMOTIONS_EDGE_DEADLINE_MS);
  return kept ? { promotions: kept, fresh: false } : null;
}

/** For tests: forget what this isolate has kept. */
export function resetPromotionsSeedForTests(): void {
  promotionsKept = null;
}
