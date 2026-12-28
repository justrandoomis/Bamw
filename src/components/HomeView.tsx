import { m, AnimatePresence } from "motion/react";
import { Link, useNavigate } from "@tanstack/react-router";
import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy } from "react";
import { useStoreData } from "../hooks/useStoreData";
import { tr, useTranslation } from "../i18n";
import { useCurrency } from "../context/CurrencyContext";
import { BananaIcon } from "./Icons";
import { Headset, CreditCard, Wallet, Star, Trophy, Sparkles } from "lucide-react";
import { playSound } from "../utils/audio";
import { onlyPictured, squareCardFirst } from "@/lib/listingOrder";
import { filterPurchasable } from "@/lib/purchasable";
import { getProductCategory, isGameProduct } from "@/lib/productSection";
import { productImageUrl } from "@/lib/productImages";
import { listingPrice } from "@/lib/productPricing";
import {
  CartridgeStrip,
  ProductStrip,
  CartridgeSkeleton,
  NintendoGameStrip,
} from "./ProductStrips";
import type { AccountBundle } from "@/lib/types";
import { rankByPreference } from "@/lib/recommend";
import { useAuth } from "@/hooks/useAuth";
import { cdnImage } from "@/lib/img";
import { resolveNintendoImageUrl } from "@/lib/nintendoImages";
import { homeGames } from "@/lib/homeShelf";
import { preloadImage } from "@/lib/imagePreloader";
import { LazySection } from "./LazySection";
import { useSlideshowPaused } from "@/hooks/useSlideshowPaused";
import { StoreServices } from "./StoreServices";
import { SectionErrorBoundary } from "./SectionErrorBoundary";
import { isUnderMaintenance } from "@/lib/maintenance";
import { usePromotionsState } from "@/hooks/usePromotions";
import { PROMO_SLIDE_MS, PromoSlideView, isPromoSlide, promoSlides } from "./HomePromoSlides";
import { pageHasSettled, usePageSettled } from "@/hooks/usePageSettled";
import { prefersReducedMotion, useReducedMotion } from "@/hooks/useReducedMotion";
import type { PromotionsData } from "@/lib/promotions";


// LazySection gates rendering. Split these imports as well so code for the
// lower shelves does not block hydration of the header and the first games.
const BundleStrip = lazy(() => import("./BundleStrip").then((m) => ({ default: m.BundleStrip })));
const HomeBananaMarket = lazy(() =>
  import("./HomeBananaMarket").then((m) => ({ default: m.HomeBananaMarket })),
);
const HomeGameZone = lazy(() => import("./HomeGameZone"));
const NintendoNews = lazy(() => import("./NintendoNews"));

const iconMap: Record<string, any> = {
  Headset,
  CreditCard,
  Wallet,
  Star,
  Trophy,
};

/**
 * Deprecated shim.
 *
 * This module used to own image selection for every Nintendo surface, via a
 * `getNintendoCardImage` chain that ended in a hardcoded table of "known"
 * covers matched by title substring — so any product whose name contained
 * "mario party" advertised a different game's *banner*. Selection now lives in
 * `@/lib/nintendoImages`, which has one documented fallback order per usage and
 * no per-game entries at all.
 *
 * Kept only so callers outside this file keep compiling; prefer
 * `resolveNintendoImage(product, usage)` or `<NintendoCover>` directly.
 *
 * @deprecated Use `resolveNintendoImage` from `@/lib/nintendoImages`.
 */
export function getNintendoCardImage(product: Record<string, any>): string {
  return resolveNintendoImageUrl(product, "listing-card");
}

// Mount inside LazySection so square-art sorting and image resolution wait
// for the shelf to approach the viewport. Keep the same cards across taps.
function CartridgeShelf({
  adminProducts,
  clickedId,
  onSelect,
}: Omit<React.ComponentProps<typeof CartridgeStrip>, "games"> & { adminProducts: any[] }) {
  const cartridgeCards = useMemo(
    () =>
      squareCardFirst(adminProducts.filter((p) => isGameProduct(p))).map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.titleEn || p.english_name || p.title || "Game",
        price: p.price ?? 0,
        source: p,
        subtitle: p.developer || p.publisher || "Nintendo Switch",
        rating: p.metacriticRating ?? null,
        platform: p.platform,
      })),
    [adminProducts],
  );
  return <CartridgeStrip games={cartridgeCards} clickedId={clickedId} onSelect={onSelect} />;
}

export default function HomeView({
  initialGames,
  onGameClick,
  promotionsSeed = null,
  promotionsSeedFresh = true,
}: {
  onGameClick: (game: any, withTransition?: boolean) => void;
  initialGames?: ReturnType<typeof homeGames> | null;
  /** The offer switches the server read for this page, when it did. */
  promotionsSeed?: PromotionsData | null;
  /** False when the server drew from its location's last answer: checked once on arrival. */
  promotionsSeedFresh?: boolean;
}) {
  const [clickedCartridgeId, setClickedCartridgeId] = useState<number | string | null>(null);
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  /*
    `useTranslation()`, not `useI18n().t`.

    The store's `t` is the legacy translator whose keys *are* Arabic source
    strings — `if (lang === "ar") return key`. Handed a dotted path it returns
    the path, which is why "common.viewAll" and an untranslated
    "Latest Nintendo releases" were rendering to shoppers. The workaround
    further down (`t(k) === k ? "…" : t(k)`) was the symptom.
  */
  const { t, dir } = useTranslation();
  const { formatGenericPrice } = useCurrency();

  const { data: store, isPending, isError, refetch, isFetching } = useStoreData();
  const hasProducts = Array.isArray(store?.products) && store.products.length > 0;

  const { user } = useAuth();
  // Suggestions follow the genres the member picked at signup / in preferences.
  /*
    The front page shows only what has artwork.

    Fifteen hundred games came in from the supplier's sheet with no covers, and
    the «أحدث الألعاب» strip below is sorted by when a product was added — so
    all of them arrived in front of the whole shop at once and the home page
    became a wall of placeholders. They are not hidden and they are not
    unbuyable; they simply do not go in the display window. A category page,
    the games page and search all still list them, after the pictured ones.
  */
  const adminProducts: any[] = useMemo(
    () =>
      rankByPreference(
        onlyPictured(filterPurchasable<any>(Array.isArray(store?.products) ? store.products : [])),
        user?.preferredGenres,
      ),
    [store?.products, user?.preferredGenres],
  );
  const nintendoGames: any[] = useMemo(
    () =>
      Array.isArray(store?.products) ? homeGames(store.products) : (initialGames ?? []),
    [store?.products, initialGames],
  );
  const adminCategories: any[] = useMemo(
    () => (Array.isArray(store?.categories) ? store.categories : []),
    [store?.categories],
  );

  /*
    Every fixed shelf, filled once. A shelf with nothing on it is not drawn at
    all: a heading and «عرض الكل» over an empty row is a label for a section
    that has nothing in it, and the home page carried several of them for
    things the shop does not stock yet. While the catalogue is still loading
    the shelves stay, so their skeletons hold the page's shape.
  */
  const shelvesLoading = isPending && adminProducts.length === 0;
  const { hardwareShelf, amiiboShelf, giftCardShelf, usedShelf, hasCartridges } = useMemo(() => {
    const hardwareShelf: any[] = [];
    const amiiboShelf: any[] = [];
    const giftCardShelf: any[] = [];
    const usedShelf: any[] = [];
    let hasCartridges = false;
    for (const p of adminProducts) {
      const section = getProductCategory(p);
      if (section === "game") hasCartridges = true;
      else if (section === "hardware" || section === "accessory") {
        if (hardwareShelf.length < 12) hardwareShelf.push(p);
      } else if (section === "amiibo" && amiiboShelf.length < 12) amiiboShelf.push(p);
      else if (section === "gift_card" && giftCardShelf.length < 12) giftCardShelf.push(p);
      else if (section === "used" && usedShelf.length < 12) usedShelf.push(p);
    }
    return { hardwareShelf, amiiboShelf, giftCardShelf, usedShelf, hasCartridges };
  }, [adminProducts]);
  const shows = (items: unknown[]) => shelvesLoading || items.length > 0;

  /*
    A new function on every render made every
    cartridge on the shelf re-render on every tap. Start navigation on the tap
    itself. The animation can run while the route arrives.
  */
  const onGameClickRef = useRef(onGameClick);
  onGameClickRef.current = onGameClick;
  const selectCartridge = useCallback((game: any) => {
    const animate = !prefersReducedMotion();
    if (animate) setClickedCartridgeId(game.id);
    onGameClickRef.current(game, animate);
  }, []);
  useEffect(() => {
    if (clickedCartridgeId === null) return;
    const clear = setTimeout(() => setClickedCartridgeId(null), 400);
    return () => clearTimeout(clear);
  }, [clickedCartridgeId]);

  /*
    The admin's own category shelves, built once per catalogue.

    This was done inline in the JSX: for every custom category, a filter over
    the whole catalogue (2,000+ products) plus a picture lookup per match —
    on EVERY render of the home page, which re-renders each time the hero
    changes slide. One pass now groups the products by category, and only when
    the catalogue or the category list actually changes.
  */
  const customShelves = useMemo(() => {
    const shelves = adminCategories
      .filter((category) => {
        if (!category) return false;
        const catId = String(category.id || category.key || "").toLowerCase();
        const catTitle = String(category.title || category.name || "").toLowerCase();
        if (
          catId === "nintendo-switch-games" ||
          catId === "cat_nintendo" ||
          catId === "nintendo_games" ||
          catId === "cat_1" ||
          catId === "hardware" ||
          catId === "cat_hardware" ||
          catId === "accessories" ||
          catId === "cat_accessories" ||
          catId === "amiibo" ||
          catId === "cat_amiibo" ||
          catId === "gift-cards" ||
          catId === "cat_gift_cards" ||
          catId === "used" ||
          catId === "cat_used" ||
          catId === "bundles" ||
          catTitle.includes("nintendo switch") ||
          catTitle.includes("هاردوير") ||
          catTitle.includes("إكسسوار") ||
          catTitle.includes("amiibo") ||
          catTitle.includes("تعبئة") ||
          catTitle.includes("مستخدم")
        ) {
          return false;
        }
        return true;
      });
    if (shelves.length === 0) return [];
    const byCategory = new Map<unknown, any[]>();
    for (const category of shelves) byCategory.set(category.id, []);
    for (const p of adminProducts) {
      const a = byCategory.get(p.category);
      if (a) a.push(p);
      const b = byCategory.get(p.categoryId);
      if (b && b !== a) b.push(p);
    }
    return shelves
      .map((category) => {
        const mapGame = (p: any) => ({
          id: p.id,
          slug: p.slug,
          title: p.titleEn || p.english_name || p.title || "Item",
          price: p.price ?? 0,
          image: resolveNintendoImageUrl(p, "listing-card"),
          source: p,
          subtitle: p.developer || p.publisher || category.title || category.name || "",
          rating: p.metacriticRating ?? null,
          platform: p.platform,
        });
        return { category, products: (byCategory.get(category.id) ?? []).map(mapGame) };
      })
      .filter((shelf) => shelf.products.length > 0);
  }, [adminCategories, adminProducts]);

  /*
    The hero is the shop's own two drawn slides (3+1 offer, banana wheel).
    «remove old hero» — owner, 2026-11-20: the admin's picture banners no
    longer show beside them. They come back only if both drawn slides are
    switched off, so the hero is never empty.
  */
  const { promotions, settled: promotionsSettled } = usePromotionsState(
    promotionsSeed,
    promotionsSeedFresh,
  );
  const navigate = useNavigate();
  const activeBanners = useMemo(() => {
    const banners = Array.isArray(store?.banners) ? store.banners : [];
    const drawn = promoSlides({
      buy3get1: promotions.buy3get1.enabled,
      wheel: !isUnderMaintenance("roulette"),
    });
    return drawn.length > 0 ? drawn : banners.filter((b) => b && b.isActive !== false);
  }, [store?.banners, promotions.buy3get1.enabled]);

  /*
    No speculative downloads from the home page.

    It used to warm 35 game covers (at a width no card on this page asks for,
    so none of them was ever drawn from that copy) and the 3D case texture
    (130 KB, for a viewer that lives on the product page and loads it itself)
    the moment the catalogue landed — on a slow phone, a megabyte competing
    with the shelves the visitor is actually looking at. Only the picture
    banners, which this hero does show, are warmed.
  */
  useEffect(() => {
    // When automatic rotation is off, only warm the visible image.
    activeBanners.slice(0, prefersReducedMotion() ? 1 : 3).forEach((b) => {
      // The same width the hero <img> asks for, so the preload is the image it shows
      // (1200 here and 1400 there were two different URLs: two downloads, no warm-up).
      if (b?.imageUrl) preloadImage(b.imageUrl, { width: 1400 });
    });
  }, [activeBanners]);

  /*
    Real covers for the drawn slides, which keep changing them: a pool of
    distinct games (one per title, so two editions never sit side by side),
    taken from the best forty and shuffled once per visit.
  */
  const promoCovers = useMemo(() => {
    const seenTitle = new Set<string>();
    const seenUrl = new Set<string>();
    const pool: string[] = [];
    for (const p of adminProducts) {
      if (pool.length >= 40) break;
      if (!isGameProduct(p)) continue;
      const url = resolveNintendoImageUrl(p, "listing-card");
      if (!url || /placeholder/i.test(url) || seenUrl.has(url)) continue;
      const title = String(p.titleEn || p.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
        .replace(/\b(deluxe|edition|nintendo switch 2|switch 2|remastered)\b/g, "")
        .trim();
      if (title && seenTitle.has(title)) continue;
      seenUrl.add(url);
      if (title) seenTitle.add(title);
      pool.push(cdnImage(url, { width: 240 }));
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    return pool.slice(0, 24);
  }, [adminProducts]);

  const playHoverSound1 = () => playSound("hover_s", 0.8);
  const playHoverSound2 = () => playSound("hover", 0.8);

  const defaultHeroFallback = (
    <div className="w-full h-full flex flex-col justify-center items-center text-center p-6 pt-[calc(var(--header-h)+0.25rem)] sm:pt-6 bg-gradient-to-br from-[#E60012] via-[#C40010] to-[#80000A] text-white select-none">
      <div className="flex items-center gap-2 mb-2">
        <span className="bg-white/20 text-white text-xs font-black px-3 py-1 rounded-full uppercase tracking-wider">
          Banana Store
        </span>
      </div>
      <h2 className="text-white text-2xl sm:text-4xl font-black mb-2 drop-shadow-md">
        Nintendo Switch Games & Accounts
      </h2>
      <p className="text-white/90 text-sm sm:text-lg max-w-lg font-medium drop-shadow-sm">
        {tr("ألعاب وحسابات نينتندو سويتش مع تسليم فوري ودعم مباشر")}
      </p>
    </div>
  );

  return (
    // Visible from the first paint (it used to fade in from 0 after hydration).
    <m.div
      initial={false}
      animate={{ opacity: 1 }}
      className="relative z-10 flex flex-col"
    >
      {/*
        A catalogue that could not be read says so.

        `isError` was destructured and never rendered: when /api/data failed and
        no usable snapshot was left, `isPending` went false, `hasProducts` stayed
        false, and every product section drew its heading over nothing. That is
        the blank page — headings present, rows missing, no way to tell whether
        the store was empty or the request had failed. The shell, the banners and
        the services above still render; only the catalogue reports itself.
      */}
      {isClient && isError && !hasProducts ? (
        <div className="mx-auto my-6 w-full max-w-2xl px-4">
          <div className="rounded-2xl border border-[var(--brand-red,#e11d48)]/30 bg-[var(--bad-bg,#fee)] p-4 text-center">
            <p className="text-sm font-bold text-[var(--brand-red-dark,#c00)]">
              {tr("تعذر تحميل قائمة المنتجات")}
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[var(--brand-red,#e11d48)] px-4 py-2 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {isFetching ? tr("جارٍ إعادة المحاولة...") : tr("إعادة المحاولة")}
            </button>
          </div>
        </div>
      ) : null}

      {/* Hero Banner Section */}
      <SectionErrorBoundary sectionName="HeroBanner" fallback={defaultHeroFallback}>
        <HomeHero
          banners={activeBanners}
          /*
            The drawn slides need only the offer switches, not the catalogue:
            their covers fill in when it lands («May be empty», see
            HomePromoSlides). Waiting on 3–4 MB of products kept a grey box
            where the hero is for seconds on a slow phone. Picture banners —
            used only when both drawn slides are off — still come from the
            catalogue, so they still wait for it.
          */
          /*
            Drawn on the server when it read the offer switches (the route's
            loader): the slide is in the HTML, so the largest block above the
            fold no longer swaps from a grey box to the slide once the
            JavaScript has run. Without them both sides wait, as before.
          */
          showSkeleton={
            !promotionsSettled ||
            (isPending && !hasProducts && !activeBanners.some(isPromoSlide))
          }
          fallback={defaultHeroFallback}
          promoRepeat={promotions.buy3get1.repeat}
          promoCovers={promoCovers}
          onGameClick={onGameClick}
        />
      </SectionErrorBoundary>

      {/* Main Content Area */}
      <div
        className={`bg-[var(--page)] rounded-t-[24px] pt-0 -mt-6 pb-12 px-0 space-y-8 relative shadow-[0_-10px_20px_rgba(0,0,0,0.1)] z-10 flex-1 max-w-full overflow-hidden`}
      >
        {/* Store Services and Guides - Moved outside categories loop to ensure it always renders */}
        <SectionErrorBoundary sectionName="StoreServices">
          <Suspense
            fallback={
              <div className="h-20 animate-pulse animate-skeleton-shimmer bg-muted/10 rounded-2xl mx-4" />
            }
          >
            <StoreServices />
          </Suspense>
        </SectionErrorBoundary>

        {/* Section 1: Square Nintendo Switch game cards */}
        {shows(nintendoGames) ? (
          <SectionErrorBoundary sectionName="NintendoGameShelf">
            <section className="mt-2 w-full max-w-full">
              <div className="mb-3 flex items-center justify-between gap-2 px-4 sm:px-8">
                <h3 className="truncate text-xl font-bold text-foreground">
                  {t("home.nintendoSwitchGames")}
                </h3>
                <Link
                  to="/category/$categoryId"
                  params={{ categoryId: "nintendo_games" }}
                  className="shrink-0 px-2 py-1 text-sm font-bold text-orange-700 transition-colors hover:text-orange-800 dark:text-orange-500 dark:hover:text-orange-400"
                >
                  {t("common.viewAll")}
                  <span className="sr-only"> — {t("home.nintendoSwitchGames")}</span>
                </Link>
              </div>

              <NintendoGameStrip
                products={nintendoGames}
                formatPrice={formatGenericPrice}
                direction={dir}
              />
            </section>
          </SectionErrorBoundary>
        ) : null}

        {/* Section 2: Account Bundles (Horizontal Strip) */}
        <SectionErrorBoundary sectionName="BundleStrip">
          <LazySection rootMargin="500px 0px">
            {store?.bundles?.some((bundle) => bundle.isActive !== false) ? (
              <Suspense fallback={<div aria-hidden="true" className="h-40" />}>
                <BundleStrip bundles={store.bundles as AccountBundle[]} products={store.products ?? []} />
              </Suspense>
            ) : null}
          </LazySection>
        </SectionErrorBoundary>

        {/* Section 3: Existing cartridge shelf, moved without changing its cards or order */}
        {shelvesLoading || hasCartridges ? (
          <SectionErrorBoundary sectionName="CartridgeShelf">
            <section className="relative mt-2 pb-2 w-full max-w-full">
              <div className="mb-3 px-4 sm:px-8 flex items-center justify-between">
                <h3 className="truncate text-xl font-bold text-foreground">
                  {t("home.nintendoSwitchGames")}
                </h3>
              </div>

              <div className="relative mb-6 mt-2 min-h-[200px] w-full max-w-full">
                <LazySection placeholder={<CartridgeSkeleton />}>
                  <CartridgeShelf
                    adminProducts={adminProducts}
                    clickedId={clickedCartridgeId}
                    onSelect={selectCartridge}
                  />
                </LazySection>

                <div className="absolute bottom-[-18px] left-0 right-0 flex flex-col z-0">
                  <div className="h-[6px] w-full bg-gradient-to-b from-[var(--gray-1)] to-[var(--gray-2)]"></div>
                  <div className="h-[12px] w-full bg-gradient-to-b from-[var(--gray-3)] to-[var(--gray-4)] shadow-[0_15px_25px_rgba(0,0,0,0.15)]"></div>
                </div>
              </div>
            </section>
          </SectionErrorBoundary>
        ) : null}

        {/* Dynamic / Custom Categories */}
        {isClient &&
          customShelves.map(({ category, products: categoryProducts }) => {
              return (
                <SectionErrorBoundary key={category.id} sectionName={`Category_${category.id}`}>
                  <LazySection>
                    <section className="mt-6 w-full max-w-full">
                      <div className="flex items-center justify-between gap-2 mb-4 px-4 sm:px-8">
                        <h3 className="text-xl font-bold text-foreground">
                          {t(category.title || category.name || "Category")}
                        </h3>
                        <Link
                          to="/category/$categoryId"
                          params={{ categoryId: category.id }}
                          className="text-orange-700 hover:text-orange-800 dark:text-orange-500 dark:hover:text-orange-400 px-2 py-1 text-sm font-bold transition-colors"
                        >
                          {t("common.viewAll")}
                          <span className="sr-only">
                            {" — "}
                            {t(category.title || category.name || "Category")}
                          </span>
                        </Link>
                      </div>
                      <ProductStrip
                        products={categoryProducts}
                        onSelect={(product: any) => onGameClick(product)}
                        formatPrice={formatGenericPrice}
                        onPress={() => playSound("bumper_end", 0.6)}
                        ratingIcon={<BananaIcon className="w-3 h-3 sm:w-4 sm:h-4" solid />}
                        loading={isPending && adminProducts.length === 0}
                      />
                    </section>
                  </LazySection>
                </SectionErrorBoundary>
              );
            })}

        {/* Section 5: Hardware & Accessories */}
        {shows(hardwareShelf) ? (
          <SectionErrorBoundary sectionName="HardwareAccessories">
            <LazySection>
              <section className="mt-8 w-full max-w-full">
                <div className="flex items-center justify-between gap-2 mb-4 px-4 sm:px-8">
                  <h3 className="text-xl font-bold text-foreground">{tr("أجهزة الهاردوير وملحقاتها")}</h3>
                  <Link
                    to="/category/$categoryId"
                    params={{ categoryId: "hardware" }}
                    className="text-[#a65809] dark:text-[#EA8918] text-sm font-bold hover:underline"
                  >
                    {tr("عرض الكل")}<span className="sr-only"> — {tr("أجهزة الهاردوير وملحقاتها")}</span>
                  </Link>
                </div>
                <ProductStrip
                  products={hardwareShelf.map((p) => ({
                    id: p.id,
                    slug: p.slug,
                    title: p.titleEn || p.english_name || p.title || "Hardware",
                    subtitle: p.developer || p.publisher || "Hardware & Accessories",
                    price: p.price ?? 0,
                    image: resolveNintendoImageUrl(p, "listing-card"),
                    source: p,
                    rating: p.metacriticRating,
                  }))}
                  onSelect={(product: any) => onGameClick(product)}
                  formatPrice={formatGenericPrice}
                  onPress={() => playSound("bumper_end", 0.6)}
                  ratingIcon={<BananaIcon className="w-3 h-3 sm:w-4 sm:h-4" solid />}
                  loading={isPending && adminProducts.length === 0}
                />
              </section>
            </LazySection>
          </SectionErrorBoundary>
        ) : null}

        {/* Section 6: Amiibo */}
        {shows(amiiboShelf) ? (
          <SectionErrorBoundary sectionName="Amiibo">
            <LazySection>
              <section className="mt-8 w-full max-w-full">
                <div className="flex items-center justify-between gap-2 mb-4 px-4 sm:px-8">
                  <h3 className="text-xl font-bold text-foreground">{tr("مجسمات amiibo")}</h3>
                  <Link
                    to="/category/$categoryId"
                    params={{ categoryId: "amiibo" }}
                    className="text-[#a65809] dark:text-[#EA8918] text-sm font-bold hover:underline"
                  >
                    {tr("عرض الكل")}<span className="sr-only"> — {tr("مجسمات amiibo")}</span>
                  </Link>
                </div>
                <ProductStrip
                  products={amiiboShelf.map((p) => ({
                    id: p.id,
                    slug: p.slug,
                    title: p.titleEn || p.english_name || p.title || "Amiibo",
                    subtitle: p.developer || "Amiibo",
                    price: p.price ?? 0,
                    image: resolveNintendoImageUrl(p, "listing-card"),
                    source: p,
                    rating: p.metacriticRating,
                  }))}
                  onSelect={(product: any) => onGameClick(product)}
                  formatPrice={formatGenericPrice}
                  onPress={() => playSound("bumper_end", 0.6)}
                  ratingIcon={<BananaIcon className="w-3 h-3 sm:w-4 sm:h-4" solid />}
                  loading={isPending && adminProducts.length === 0}
                />
              </section>
            </LazySection>
          </SectionErrorBoundary>
        ) : null}

        {/* Section 7: Gift Cards */}
        {shows(giftCardShelf) ? (
          <SectionErrorBoundary sectionName="GiftCards">
            <LazySection>
              <section className="mt-8 w-full max-w-full">
                <div className="flex items-center justify-between gap-2 mb-4 px-4 sm:px-8">
                  <h3 className="text-xl font-bold text-foreground">
                    {tr("كروت التعبئة Nintendo Gift Cards")}
                  </h3>
                  <Link
                    to="/category/$categoryId"
                    params={{ categoryId: "gift-cards" }}
                    className="text-[#a65809] dark:text-[#EA8918] text-sm font-bold hover:underline"
                  >
                    {tr("عرض الكل")}<span className="sr-only"> — {tr("كروت التعبئة Nintendo Gift Cards")}</span>
                  </Link>
                </div>
                <ProductStrip
                  products={giftCardShelf.map((p) => ({
                    id: p.id,
                    slug: p.slug,
                    title: p.titleEn || p.english_name || p.title || "Gift Card",
                    subtitle: p.developer || "Gift Card",
                    // The price the details page opens on and the picture its
                    // hero leads with — a strip that prints the base price and
                    // the box-art chain contradicted the very page it links to.
                    price: listingPrice(p),
                    image: productImageUrl(p, "listing"),
                    source: p,
                    rating: p.metacriticRating,
                  }))}
                  onSelect={(product: any) => onGameClick(product)}
                  formatPrice={formatGenericPrice}
                  onPress={() => playSound("bumper_end", 0.6)}
                  ratingIcon={<BananaIcon className="w-3 h-3 sm:w-4 sm:h-4" solid />}
                  loading={isPending && adminProducts.length === 0}
                />
              </section>
            </LazySection>
          </SectionErrorBoundary>
        ) : null}

        {/* Section 8: Used Parts & Games */}
        {shows(usedShelf) ? (
          <SectionErrorBoundary sectionName="Used">
            <LazySection>
              <section className="mt-8 w-full max-w-full">
                <div className="flex items-center justify-between gap-2 mb-4 px-4 sm:px-8">
                  <h3 className="text-xl font-bold text-foreground">{tr("القطع والألعاب المستخدمة")}</h3>
                  <Link
                    to="/category/$categoryId"
                    params={{ categoryId: "used" }}
                    className="text-[#a65809] dark:text-[#EA8918] text-sm font-bold hover:underline"
                  >
                    {tr("عرض الكل")}<span className="sr-only"> — {tr("القطع والألعاب المستخدمة")}</span>
                  </Link>
                </div>
                <ProductStrip
                  products={usedShelf.map((p) => ({
                    id: p.id,
                    slug: p.slug,
                    title: p.titleEn || p.english_name || p.title || "Used",
                    subtitle: p.developer || "Used",
                    price: p.price ?? 0,
                    image: resolveNintendoImageUrl(p, "listing-card"),
                    source: p,
                    rating: p.metacriticRating,
                  }))}
                  onSelect={(product: any) => onGameClick(product)}
                  formatPrice={formatGenericPrice}
                  onPress={() => playSound("bumper_end", 0.6)}
                  ratingIcon={<BananaIcon className="w-3 h-3 sm:w-4 sm:h-4" solid />}
                  loading={isPending && adminProducts.length === 0}
                />
              </section>
            </LazySection>
          </SectionErrorBoundary>
        ) : null}

        {/*
          Section 9: Banana Market. Not shown while the market is under
          maintenance: a home page should not invite a member into a door that
          is closed. The page itself explains, for anyone who arrives by link.
        */}
        {isUnderMaintenance("bananaMarket") || isUnderMaintenance("bananas") ? null : (
          <SectionErrorBoundary sectionName="BananaMarket">
            <LazySection rootMargin="500px 0px">
              <Suspense
                fallback={
                  <div className="h-40 animate-pulse animate-skeleton-shimmer bg-muted/10 rounded-3xl mx-4" />
                }
              >
                <HomeBananaMarket />
              </Suspense>
            </LazySection>
          </SectionErrorBoundary>
        )}

        {/*
          Section 9.5: Games & Prizes — «فوق الأخبار وتحت سوق الموز», exactly
          where the owner put it. Hidden while the roulette is under maintenance,
          for the same reason as the market above.
        */}
        {isUnderMaintenance("roulette") ? null : (
          <SectionErrorBoundary sectionName="HomeGameZone">
            <LazySection rootMargin="500px 0px">
              <Suspense fallback={<div aria-hidden="true" className="h-40" />}>
                <HomeGameZone />
              </Suspense>
            </LazySection>
          </SectionErrorBoundary>
        )}

        {/* Section 10: News */}
        <SectionErrorBoundary sectionName="NintendoNews">
          <LazySection rootMargin="500px 0px">
            <section className="mt-8 mb-12 w-full max-w-full">
              <div className="flex items-center gap-2 mb-4 px-4 sm:px-8">
                <h3 className="text-xl font-bold text-foreground">{tr("أحدث أخبار نينتندو")}</h3>
              </div>
              <Suspense
                fallback={
                  <div className="h-40 animate-pulse animate-skeleton-shimmer bg-muted/10 rounded-3xl mx-4" />
                }
              >
                <NintendoNews />
              </Suspense>
            </section>
          </LazySection>
        </SectionErrorBoundary>
      </div>
    </m.div>
  );
}

/**
 * The hero slideshow, in a component of its own.
 *
 * Its slide index used to be HomeView state, so every slide change — every
 * few seconds, for as long as the home page is open — re-rendered the whole
 * home page: every shelf, every strip, and the inline remapping of the
 * cartridge shelf's two thousand games. Here a slide change re-renders the
 * slide and nothing else. Markup and timings are unchanged.
 */
function HomeHero({
  banners,
  showSkeleton,
  fallback,
  promoRepeat,
  promoCovers,
  onGameClick,
}: {
  banners: any[];
  showSkeleton: boolean;
  fallback: React.ReactNode;
  promoRepeat: boolean;
  promoCovers: string[];
  onGameClick: (game: any, withTransition?: boolean) => void;
}) {
  const navigate = useNavigate();
  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);
  const [failedBanners, setFailedBanners] = useState<Record<string | number, boolean>>({});

  /*
    The slide on screen when the page arrives is drawn in its final pose, and
    nothing in the hero moves — no flip, no drift, no next slide — until the
    page has settled (see usePageSettled). Every slide after it plays its
    entrance as before, and so does the first one when the home page is
    opened from inside the app, where there is nothing left to load.
  */
  const pageSettled = usePageSettled();
  const heroRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const paused = useSlideshowPaused(heroRef) || !pageSettled || reduced;
  const [arrivedSettled] = useState(pageHasSettled);
  const [advanced, setAdvanced] = useState(false);
  // The index test covers the render in which the hero first moves on (the effect below runs after it).
  const enter = !reduced && (arrivedSettled || advanced || currentBannerIndex !== 0);

  /* A drawn slide stays up long enough for its animation to land. */
  const currentIsPromo = isPromoSlide(banners[currentBannerIndex]);
  useEffect(() => {
    if (currentBannerIndex !== 0) setAdvanced(true);
  }, [currentBannerIndex]);
  useEffect(() => {
    if (banners.length <= 1 || paused) return;
    const timer = setTimeout(
      () => setCurrentBannerIndex((prev) => (prev + 1) % banners.length),
      currentIsPromo ? PROMO_SLIDE_MS : 5000,
    );
    return () => clearTimeout(timer);
  }, [banners.length, currentBannerIndex, currentIsPromo, paused]);

  return (
    <div ref={heroRef} className="w-full aspect-[16/9] sm:aspect-[21/9] min-h-[270px] max-h-[360px] sm:max-h-[440px] md:max-h-[500px] relative z-0 overflow-hidden flex bg-gradient-to-br from-[#1b1c20] to-[#2d1215]">
      {showSkeleton ? (
        <div className="w-full h-full bg-[var(--surface)] animate-pulse animate-skeleton-shimmer" />
      ) : banners.length > 0 ? (
        <div
          className="w-full h-full relative"
          style={{
            backgroundColor: banners[currentBannerIndex]?.bgColor || "transparent",
          }}
        >
          <AnimatePresence mode="wait" initial={false}>
            {(() => {
              const banner = banners[currentBannerIndex];
              if (!banner) return fallback;
              const isImgFailed = failedBanners[banner.id];

              return (
                <m.div
                  key={banner.id}
                  className="absolute inset-0 cursor-pointer"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduced ? 0 : 0.4, ease: "easeInOut" }}
                  onClick={() => {
                    if (isPromoSlide(banner)) {
                      void navigate({ to: banner.to });
                      return;
                    }
                    if (banner.targetUrl) {
                      try {
                        const opened = window.open(
                          banner.targetUrl,
                          "_blank",
                          "noopener,noreferrer",
                        );
                        if (!opened) {
                          window.location.href = banner.targetUrl;
                        }
                      } catch (err) {
                        console.warn("Frame blocked window.open:", err);
                      }
                    } else {
                      onGameClick({ title: "Banner", id: banner.id }, false);
                    }
                  }}
                >
                  {isPromoSlide(banner) ? (
                    <PromoSlideView
                      slide={banner}
                      repeat={promoRepeat}
                      covers={promoCovers}
                      paused={paused}
                      enter={enter}
                    />
                  ) : banner.imageUrl && !isImgFailed ? (
                    <img
                      src={cdnImage(banner.imageUrl, { width: 1400 })}
                      alt="Hero"
                      className="w-full h-full object-cover"
                      decoding="async"
                      loading="eager"
                      fetchPriority={currentBannerIndex === 0 ? "high" : "auto"}
                      onError={() => {
                        setFailedBanners((prev) => ({ ...prev, [banner.id]: true }));
                      }}
                      style={{
                        transform: `translate(${banner.posX || 0}px, ${banner.posY || 0}px) scale(${banner.scale || 1})`,
                      }}
                    />
                  ) : banner.title || banner.subtitle ? (
                    <div className="w-full h-full flex flex-col justify-center items-center text-center p-6 bg-gradient-to-br from-[#E60012] to-[#80000A] text-white">
                      {banner.title && (
                        <h2 className="text-white text-2xl sm:text-3xl font-black mb-2">
                          {banner.title}
                        </h2>
                      )}
                      {banner.subtitle && (
                        <p className="text-white/80 text-base sm:text-lg">{banner.subtitle}</p>
                      )}
                    </div>
                  ) : (
                    fallback
                  )}
                </m.div>
              );
            })()}
          </AnimatePresence>

          {banners.length > 1 && (
            <div className="absolute bottom-[23px] sm:bottom-[39px] left-1/2 -translate-x-1/2 flex flex-row-reverse z-10">
              {banners.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`${idx + 1} / ${banners.length}`}
                  aria-current={currentBannerIndex === idx ? "true" : undefined}
                  className="flex h-6 items-center px-[9px]"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentBannerIndex(idx);
                  }}
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all ${currentBannerIndex === idx ? "w-5 bg-white shadow" : "w-1.5 bg-white/40"}`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        fallback
      )}
    </div>
  );
}
