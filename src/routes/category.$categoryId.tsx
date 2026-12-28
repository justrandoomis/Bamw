import { createFileRoute, useNavigate } from "@tanstack/react-router";
import AppShell from "@/components/AppShell";
import { useStoreData } from "@/hooks/useStoreData";
import { ProductCard } from "@/components/ProductCard";
import { NintendoGameCard } from "@/components/NintendoGameCard";
import { useState, useMemo } from "react";
import { trCount, useI18n } from "@/i18n";
import { dirOf } from "@/lib/prefs";
import { Tag, ChevronDown, Gamepad2 } from "lucide-react";
import { CategoryBannerSlideshow } from "@/components/CategoryBannerSlideshow";
import { categoryBannerPool, leadWithLightPicture } from "@/lib/categoryBanners";
import { useProgressiveList } from "@/hooks/useProgressiveList";
import { useNearViewport, useNintendoCatalogue } from "@/hooks/useNintendoCatalogue";
import { CatalogueTitleCard } from "@/components/games-db/CatalogueTitleCard";
import { GAME_GENRES, canonicalGenreIds } from "@/lib/genres";
import {
  DEFAULT_SORT,
  prepareCategoryShelf,
  firstScreenCount,
  isNintendoGamesCategory,
  type PlatformOption,
  type SortOption,
} from "@/lib/categoryShelf";
import { loadCategorySeed } from "@/lib/page-seed";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/category/$categoryId")({
  /*
    The first screen of the shelf, cut on the server from the same public
    catalogue the browser downloads, so the HTML arrives with the cards and
    their pictures on it instead of a grid of grey boxes waiting on three
    megabytes of JSON. Null in the browser (a tap inside the app): the page
    then loads as it always has. See src/lib/page-seed.server.ts.
  */
  loader: async ({ params }) => ({ seed: await loadCategorySeed(params.categoryId) }),
  /*
    The shelf's name in the tab, in the reader's language. Without it every
    category page carried the root's Arabic shop title.
  */
  head: ({ params }) => ({
    meta: [
      {
        title: pageTitle(
          `${getCategoryInfo(params.categoryId, (key) => key).title} — بنانا ستور`,
        ),
      },
    ],
  }),
  component: CategoryPage,
});

interface GenreItem {
  id: string;
  label: string;
}

function CategoryPage() {
  const { categoryId } = Route.useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const direction = dirOf(lang);

  const [sortBy, setSortBy] = useState<SortOption>("best_sellers");
  const [platform, setPlatform] = useState<PlatformOption>("all");
  const [selectedGenre, setSelectedGenre] = useState<string>("all");
  /*
    The games shelf in two halves: the shop's own games, and the rest of
    Nintendo's to ask for. Both by default, the shop's first; either alone
    from the pills in the header, so the eighteen thousand are one tap away
    rather than seventeen hundred cards down.
  */
  const [source, setSource] = useState<"all" | "shop" | "catalogue">("all");

  /*
    The slim catalogue, through the app's own hook.

    This page called `useQuery({ queryKey: ["store"], queryFn: api.store })`,
    and `api.store` is `/api/data` with no `?slim=1` — the FULL catalogue: every
    product with its description in three languages, its story chapters,
    guides, FAQs, reviews and galleries. Measured against a reconstruction of
    production's 1,714 products that is a 6.78 MB payload the server spends
    64–94 ms building and 28–31 ms serialising on every cold isolate, against a
    78-field slim projection the rest of the app already uses.

    It was worse than one page fetching too much. `useStoreData` uses the SAME
    query key with a different `queryFn`, and TanStack Query keeps one Query
    per key whose options every observer overwrites on render — so this page's
    heavy fetcher became the installed fetcher for every later refetch,
    including the focus refetch that only the slim hook enables. The document
    head preloads `/api/data?slim=1`; on this page that preload could never be
    used, because it is a different URL and therefore a different cache entry
    in both the service worker and the edge. The visitor downloaded the
    catalogue twice and waited on the larger one.

    One observer, one fetcher, one payload — and the preload finally lands.
  */
  const { data: store, isLoading: storeLoading } = useStoreData();

  /*
    What the server drew, until the catalogue is here.

    The seed is the default shelf — best sellers, every device, every genre —
    so it stands in only while that is what the member is looking at. Choose
    another order or filter before the catalogue lands and the page shows its
    skeleton, as it always did, rather than a first screen in the wrong order.
    Once the catalogue is here the page is computed from it as before; the
    same rules cut the seed (src/lib/categoryShelf.ts), so the cards already
    on screen stay where they are.
  */
  const { seed: loadedSeed } = Route.useLoaderData();
  const seed = loadedSeed && loadedSeed.categoryId === categoryId ? loadedSeed : null;

  const categoryInfo = useMemo(() => getCategoryInfo(categoryId, t), [categoryId, t]);

  const isNintendoGames = isNintendoGamesCategory(categoryId);

  /*
    «the games shoud be on /category/nintendo_games not sepearted page»

    Every other Nintendo game — the titles of Nintendo's index the shop does
    not sell live, about eighteen thousand — follows the shop's own games in
    the same grid, under the same chips, a page at a time from the server.
    They are not in the catalogue document every visitor downloads.

    «Best sellers», price and rating orders have no meaning for a game with no
    price here; for these the shelf uses Nintendo's downloads rank. The date
    orders use the release date.
  */
  const catalogue = useNintendoCatalogue(
    {
      platform: platform === "all" ? "" : platform,
      shopGenre: selectedGenre === "all" ? "" : selectedGenre,
      sort: sortBy === "newest" || sortBy === "release_date" ? "new" : "popular",
    },
    { enabled: isNintendoGames },
  );
  const catalogueGenres = catalogue.genres;

  // Only a change of catalogue or category needs another pass over the genre tags.
  const shelf = useMemo(
    () => store?.products ? prepareCategoryShelf(store.products, categoryId) : null,
    [store?.products, categoryId],
  );
  const filterShelf = useMemo(() => shelf?.order(sortBy), [shelf, sortBy]);

  const availableGenres = useMemo<GenreItem[]>(() => {
    const fromShelf = shelf?.genreIds ?? seed?.genreIds;
    if (!fromShelf) return [];

    /*
      Only the shop's own genres, and only those some product here has (see
      `shelfGenreIds`) — and the genres of the rest of Nintendo's games below,
      folded the same way.
    */
    const present = new Set(fromShelf);
    if (isNintendoGames) {
      for (const facet of catalogueGenres) for (const id of canonicalGenreIds(facet.id)) present.add(id);
    }
    const shelves: GenreItem[] = GAME_GENRES.filter((g) => present.has(g.id));

    // If no specific genres were extracted, supply all standard game genres for Nintendo
    if (shelves.length === 0 && isNintendoGames) {
      return GAME_GENRES;
    }

    return shelves;
  }, [shelf, seed, isNintendoGames, catalogueGenres]);

  const seedApplies =
    !store?.products &&
    seed !== null &&
    sortBy === DEFAULT_SORT &&
    platform === "all" &&
    selectedGenre === "all";

  const products = useMemo(() => {
    if (!filterShelf) return seedApplies && seed ? seed.cards : [];
    return filterShelf({ platform, selectedGenre });
  }, [filterShelf, seedApplies, seed, platform, selectedGenre]);
  /* The seed carries a first screen; the count is the whole shelf's. */
  const productCount = seedApplies && seed ? seed.total : products.length;
  const isLoading = storeLoading && !seedApplies;

  /*
    The pictures behind the header, bounded to a poolful.

    This built a Set of EVERY screenshot, gallery image, hero and wallpaper URL
    across every product in the category — on the games shelf that is thousands
    of strings — and then an effect preloaded all of them at once with
    `new Image()`, each `onload` writing to a `loadedBannerIndices` map that no
    part of the render ever read. Thousands of requests and thousands of full
    page re-renders, for a value nobody used, on a page that also had 1,714
    product cards mounted.

    `categoryBannerPool` keeps the same eligibility rules and samples them down
    to two dozen, and the slideshow below fetches only the picture it is about
    to show.
  */
  /*
    The server's pool when it drew the page, kept for the visit: re-drawing it
    once the catalogue lands would swap the picture behind the title a second
    after it appeared — the largest thing on the screen, changing for nothing.
  */
  const productBanners = useMemo(
    () => seed?.banners ?? leadWithLightPicture(categoryBannerPool(store?.products, categoryId)),
    [seed, store?.products, categoryId],
  );
  /* The header's first picture is in the server's HTML and is the page's largest paint. */
  const headerLeads = Boolean(seed) && productBanners.length > 0;

  /*
    A screenful at a time, growing as the member scrolls, never shrinking.
    See useProgressiveList: mounting all 1,714 cards at once is where both the
    scroll stutter and the "the products load again when I scroll back up"
    came from.
  */
  const shelfProducts = useMemo(
    () => (isNintendoGames && source === "catalogue" ? [] : products),
    [isNintendoGames, source, products],
  );
  const {
    visible: visibleProducts,
    sentinelRef,
    done: allShown,
  } = useProgressiveList(shelfProducts, {
    initial: firstScreenCount(categoryId),
    step: isNintendoGames ? 45 : 20,
    /*
      What counts as a DIFFERENT shelf — and nothing else does.

      `products` is a fresh array every time the catalogue query answers, and
      it answers on every visit: the device's snapshot paints first and the
      network's replaces it, then a focus or the fifteen-second staleness
      refetches again. Resetting on the array would throw a member who is 800
      cards down back to the first sixty a second after they started
      scrolling — «تحمل المنتجات من جديد» exactly, which is the fault this
      window exists to fix.
    */
    resetKey: `${categoryId}|${sortBy}|${platform}|${selectedGenre}|${source}`,
  });

  /* The rest of Nintendo's games come after the shop's own, once those are all on screen. */
  /*
    `allShown` judges the list it was given, and while the seed stands in that
    list is the first screen only — the rest of the shelf is still to come.
  */
  const shelfComplete = allShown && !(seedApplies && seed && seed.total > seed.cards.length);
  const showCatalogue = isNintendoGames && shelfComplete && source !== "shop";
  const catalogueSentinelRef = useNearViewport(catalogue.fetchNextPage);
  const catalogueTotal = isNintendoGames ? catalogue.total : 0;
  const shownTotal =
    source === "shop" ? productCount : source === "catalogue" ? catalogueTotal : productCount + catalogueTotal;
  const hasGames = shelfProducts.length > 0 || (source !== "shop" && catalogueTotal > 0);

  const unit = isNintendoGames ? trCount(shownTotal, "لعبة") : trCount(shownTotal, "منتج");
  const platformOptions: { id: PlatformOption; label: string }[] = [
    { id: "all", label: t("الكل") },
    { id: "switch1", label: "Switch 1" },
    { id: "switch2", label: "Switch 2" },
  ];
  const filtersActive = selectedGenre !== "all" || platform !== "all" || source !== "all";
  /* Nothing to sort and nothing to filter: the toolbar would be a bar of nothing. */
  const showToolbar = isLoading || hasGames || filtersActive;
  const resetFilters = () => {
    setSelectedGenre("all");
    setPlatform("all");
    setSortBy("best_sellers");
    setSource("all");
  };
  const sourcePills = isNintendoGames
    ? ([
        { id: "shop", label: t("في المتجر"), count: productCount },
        { id: "catalogue", label: t("للطلب"), count: catalogueTotal },
      ] as const)
    : [];

  return (
    <AppShell currentView="store" onBack={() => navigate({ to: "/" })}>
      <div className="min-h-screen pb-24" dir={direction}>
        {/*
          The shelf's own name, finally. The banner used to fill the width
          edge to edge with an empty block where the title belonged, so the
          page never said what it was. Now it is a card of clay: the games'
          own art behind, darkened at the foot so the name reads over it.
        */}
        <header className="px-3 pt-3 sm:px-4 sm:pt-4">
          <div
            className={`relative mx-auto max-w-7xl overflow-hidden rounded-[28px] border border-[var(--clay-rim)] shadow-lg ${categoryInfo.bgColor}`}
          >
            <div className="absolute inset-0 select-none" aria-hidden="true">
              <CategoryBannerSlideshow banners={productBanners} priority={headerLeads} />
            </div>
            <div
              aria-hidden="true"
              className="absolute inset-0 z-10 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
            />
            <div className="relative z-20 flex min-h-[188px] flex-col justify-end p-5 text-white sm:min-h-[248px] sm:p-8">
              <p className="text-[12px] font-bold text-white/80 sm:text-[13px]">
                <span dir="ltr" className="tabular-nums">
                  {shownTotal.toLocaleString("en-US")}
                </span>{" "}
                {unit}
              </p>
              <h1 className="mt-0.5 text-[26px] font-black leading-[1.1] tracking-[-0.02em] text-balance sm:text-[38px]">
                {categoryInfo.title}
              </h1>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-white/85 sm:text-[15px]">
                {categoryInfo.description}
              </p>
              {sourcePills.length > 0 && catalogueTotal > 0 ? (
                <div role="group" aria-label={t("مصدر الألعاب")} className="mt-3 flex flex-wrap gap-1.5">
                  {sourcePills.map((pill) => {
                    const pressed = source === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => setSource(pressed ? "all" : pill.id)}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-black backdrop-blur transition-colors ${
                          pressed
                            ? "bg-white text-[#8B0000] shadow-md"
                            : "border border-white/35 bg-white/15 text-white hover:bg-white/25"
                        }`}
                      >
                        {pill.label}
                        <span dir="ltr" className="tabular-nums opacity-80">
                          {pill.count.toLocaleString("en-US")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/*
          One toolbar for every width, kept under the top bar while the shelf
          scrolls: the device as a segmented control (a pressed track with the
          chosen segment raised out of it), the order, and the genres.
        */}
        {showToolbar ? (
          /*
            No blur on phones. A sticky bar that blurs what scrolls beneath it
            re-blurs a grid of game covers on every scroll frame — the same
            cost the bottom dock dropped on phones. Phones get the bar a shade
            more opaque instead; wider screens keep the frosted glass.
          */
          <div className="sticky top-[var(--header-h)] z-30 px-3 pt-3 sm:px-4">
            <div className="mx-auto max-w-7xl rounded-[22px] border border-[var(--clay-rim)] bg-[var(--page)]/95 p-2 shadow-md md:bg-[var(--page)]/85 md:backdrop-blur-xl">
              <div className="flex items-center gap-2">
                {isNintendoGames ? (
                  <div
                    role="group"
                    aria-label={t("الجهاز")}
                    className="flex min-w-0 shrink items-center gap-0.5 rounded-full bg-muted/70 p-1"
                  >
                    {platformOptions.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setPlatform(option.id)}
                        aria-pressed={platform === option.id}
                        className={`min-h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-[12px] font-bold transition-colors ${
                          platform === option.id
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="relative ms-auto flex shrink-0 items-center">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label={t("الفترة والترتيب")}
                    className="min-h-9 cursor-pointer appearance-none rounded-full border border-[var(--clay-rim)] bg-card pe-8 ps-3.5 text-[12px] font-bold text-foreground shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-red)]/40"
                  >
                    <option value="best_sellers">{t("الأكثر مبيعًا عالميًا")}</option>
                    <option value="newest">{t("الأحدث")}</option>
                    <option value="release_date">{t("تاريخ الإصدار")}</option>
                    <option value="price_asc">{t("السعر: من الأقل")}</option>
                    <option value="price_desc">{t("السعر: من الأعلى")}</option>
                    <option value="rating">{t("التقييم")}</option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute end-3 h-3.5 w-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
              </div>

              {availableGenres.length > 0 ? (
                <div
                  role="group"
                  aria-label={t("التصنيف")}
                  className="no-scrollbar -mx-2 mt-2 flex min-w-0 items-center gap-1.5 overflow-x-auto px-2 pb-0.5 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
                >
                  <Tag
                    className="h-3.5 w-3.5 shrink-0 text-[var(--brand-red)]"
                    aria-hidden="true"
                  />
                  {[{ id: "all", label: t("الكل") }, ...availableGenres].map((g) => {
                    const isSelected =
                      g.id === "all"
                        ? selectedGenre === "all"
                        : selectedGenre === g.id || selectedGenre === g.label;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() =>
                          setSelectedGenre(isSelected || g.id === "all" ? "all" : g.id)
                        }
                        aria-pressed={isSelected}
                        className={`min-h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[12px] font-bold transition-colors ${
                          isSelected
                            ? "bg-[var(--brand-red)] text-primary-foreground"
                            : "border border-[var(--clay-rim)] bg-card text-muted-foreground shadow-sm hover:text-foreground"
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* The shelf */}
        <div
          className={`mx-auto flex max-w-7xl flex-col gap-6 pt-4 ${isNintendoGames ? "px-3 sm:px-4" : "px-4"}`}
        >
          <div className="min-w-0 flex-1">
            {/* No shop game matches yet the rest of Nintendo's are still on their way: not «no games». */}
            {isLoading || (isNintendoGames && shelfProducts.length === 0 && catalogue.isPending) ? (
              <div
                className={
                  isNintendoGames
                    ? "grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 lg:grid-cols-5 xl:grid-cols-6"
                    : "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                }
                dir={isNintendoGames ? direction : "ltr"}
              >
                {Array.from({ length: isNintendoGames ? 12 : 8 }, (_, i) => i).map((i) => (
                  <div
                    key={i}
                    className={`${isNintendoGames ? "aspect-[4/5] rounded-[20px]" : "aspect-[3/4] rounded-[22px]"} animate-pulse bg-muted/50`}
                  />
                ))}
              </div>
            ) : hasGames ? (
              <div className="flex flex-col gap-6">
                <div
                  /* Read by useStoreData: the catalogue can wait behind these cards. */
                  data-server-shelf={seedApplies ? "" : undefined}
                  className={
                    isNintendoGames
                      ? "grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 lg:grid-cols-5 xl:grid-cols-6"
                      : "grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5"
                  }
                  dir={isNintendoGames ? direction : "ltr"}
                >
                  {/*
                    A plain div with a CSS reveal, not a `motion.div` with
                    `whileInView`. That wrapper installed an
                    IntersectionObserver PER CARD — 1,714 of them on this shelf,
                    all live while the member scrolls — to do what one CSS
                    animation on mount does for nothing. With the window above
                    growing a screenful at a time, a card mounts just before it
                    is reached, so the reveal still happens where it used to.
                  */}
                  {/*
                    No per-card entrance any more: the window above mounts
                    cards ~1200px before they are reached, so the fade ran
                    off-screen for nothing — 45 animations at a time on every
                    growth, on top of the layout of the new cards.
                  */}
                  {visibleProducts.map((p: any, index: number) => (
                    <div key={p.id} className="min-w-0">
                      {isNintendoGames ? (
                        <NintendoGameCard
                          product={p}
                          /*
                            The first screen's cards are asked for from the
                            HTML. When the server drew the header's picture,
                            that picture is the page's largest paint and the
                            cards ask at low priority: the browser raised the
                            ones on the first screen to «high», and Google's
                            phone estimate waited for all of them (about
                            600 KB) before it counted the header. Without that
                            picture the first row leads, as before.
                          */
                          priority={!headerLeads && index < 2}
                          eager={index < 6}
                          quiet={headerLeads}
                          titleAs="h2"
                        />
                      ) : (
                        <ProductCard product={p} imageRole="front-box" />
                      )}
                    </div>
                  ))}

                  {/*
                    The rest of Nintendo's games, in the same grid. A full-width
                    line first says why these carry «اطلبها» and no price.
                  */}
                  {showCatalogue && catalogue.items.length > 0 ? (
                    <>
                      <div className="col-span-full mt-2 rounded-[22px] border border-[var(--clay-rim)] bg-card px-4 py-3 shadow-sm sm:mt-4">
                        <h2 className="text-[14.5px] font-black text-foreground sm:text-[16px]">
                          {t("كل ألعاب نينتندو الأخرى")}
                        </h2>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground sm:text-[13px]">
                          <span dir="ltr" className="tabular-nums">
                            {catalogueTotal.toLocaleString("en-US")}
                          </span>{" "}
                          {t("لعبة من فهرس نينتندو الرسمي، غير متوفرة في المتجر الآن. اطلب أي لعبة ونوفّرها لك.")}
                        </p>
                      </div>
                      {catalogue.items.map((item) => (
                        <div key={`n-${item.slug}`} className="min-w-0">
                          <CatalogueTitleCard item={item} />
                        </div>
                      ))}
                    </>
                  ) : null}
                </div>

                {!shelfComplete ? (
                  <div ref={sentinelRef} className="flex justify-center py-6">
                    <span className="sr-only">{t("جاري تحميل المزيد")}</span>
                    <div
                      className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-[var(--brand-red)]"
                      aria-hidden="true"
                    />
                  </div>
                ) : showCatalogue && (catalogue.hasNextPage || catalogue.isPending) ? (
                  <div ref={catalogueSentinelRef} className="flex justify-center py-6">
                    <span className="sr-only">{t("جاري تحميل المزيد")}</span>
                    <div
                      className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-[var(--brand-red)]"
                      aria-hidden="true"
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mx-auto mt-6 flex max-w-md flex-col items-center rounded-[28px] border border-[var(--clay-rim)] bg-card px-6 py-12 text-center shadow-md">
                <div className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-muted/70">
                  <Gamepad2 className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
                </div>
                {/*
                  Two different empties: a filter that matched nothing can be
                  undone, a section with nothing in it yet cannot — offering
                  «reset the filters» there points at a button that does nothing.
                */}
                <h2 className="mt-4 text-[18px] font-black text-foreground">
                  {filtersActive
                    ? isNintendoGames
                      ? t("لا توجد ألعاب متطابقة")
                      : t("لا توجد منتجات متطابقة")
                    : t("لا توجد منتجات في هذا القسم بعد")}
                </h2>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {filtersActive
                    ? t("جرب تغيير خيارات التصفية أو اختيار تصنيف آخر")
                    : t("تصفّح بقية أقسام المتجر حتى نضيف منتجات هنا.")}
                </p>
                <button
                  type="button"
                  onClick={filtersActive ? resetFilters : () => navigate({ to: "/" })}
                  className="mt-5 min-h-11 rounded-full bg-[var(--brand-red)] px-5 text-[13px] font-bold text-primary-foreground"
                >
                  {filtersActive ? t("إعادة تعيين الفلاتر") : t("العودة إلى المتجر")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function getCategoryInfo(id: string, t: (k: string) => string) {
  const base = {
    title: t(id) || id,
    description: t("تصفح أحدث المنتجات"),
    bgColor: "bg-gradient-to-br from-gray-800 to-black",
    icon: "🎮",
  };

  switch (id) {
    case "nintendo-switch-games":
    case "cat_nintendo":
    case "nintendo_games":
      return {
        ...base,
        title: t("ألعاب نينتندو سويتش"),
        description: t("مجموعة واسعة من الألعاب الرقمية والفيزيائية"),
        bgColor: "bg-gradient-to-br from-[#E60012] to-[#8B0000]",
        icon: "🎰",
      };
    case "hardware":
      return {
        ...base,
        title: t("أجهزة الهاردوير وملحقاتها"),
        description: t("أحدث أجهزة نينتندو وملحقاتها الأصلية"),
        bgColor: "bg-gradient-to-br from-[#2D3436] to-[#000000]",
        icon: "🎮",
      };
    case "amiibo":
      return {
        ...base,
        title: t("مجسمات amiibo"),
        description: t("شخصياتك المفضلة بلمسة سحرية"),
        bgColor: "bg-gradient-to-br from-[#00B894] to-[#006266]",
        icon: "👾",
      };
    case "accessories":
      return {
        ...base,
        title: t("الإكسسوارات"),
        description: t("حقائب، حافظات، وكل ما يحتاجه جهازك"),
        bgColor: "bg-gradient-to-br from-[#FAB1A0] to-[#E17055]",
        icon: "🎧",
      };
    case "gift-cards":
      return {
        ...base,
        title: t("كروت التعبئة"),
        description: t("بطاقات هدايا لمختلف المتاجر العالمية"),
        bgColor: "bg-gradient-to-br from-[#0984E3] to-[#4834D4]",
        icon: "💳",
      };
    case "used":
      return {
        ...base,
        title: t("القطع والألعاب المستخدمة"),
        description: t("ألعاب وقطع بحالة ممتازة وبأسعار توفيرية"),
        bgColor: "bg-gradient-to-br from-[#6C5CE7] to-[#2D3436]",
        icon: "♻️",
      };
    default:
      return base;
  }
}
