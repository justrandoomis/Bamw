import { useQuery } from "@tanstack/react-query";
import { rememberAfterSignIn } from "@/lib/signInReturn";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";

import AppShell from "@/components/AppShell";
import GameDetailsRequest from "@/components/GameDetailsRequest";
import ProductReviews from "@/components/ProductReviews";

import { CurrencyProvider } from "@/hub/context/CurrencyContext";
import { NotificationProvider } from "@/hub/context/NotificationContext";
import { UserProvider } from "@/hub/context/UserContext";
import { ProductDetails } from "@/components/product-details/ProductDetails";
import { gameFromProduct } from "@/hub/data/fromProduct";
import { arabicCopyKey, loadArabicCopy } from "@/hub/data/arabicCopy";
import { localResearchUrl, mergeGameResearch } from "@/hub/data/localResearch";
import { GameHub } from "@/hub/gamehub/GameHub";
import { I18nProvider } from "@/hub/i18n";
import { SearchOfferContext } from "@/components/product-details/searchOfferContext";
import { availableSearchOffers } from "@/lib/search/offers";
import { offerSearch, productSearch } from "@/lib/search/selection";
import { tr, useI18n } from "@/i18n";
import { useStoreData } from "@/hooks/useStoreData";
import { detectSchema } from "@/lib/productImport/registry";
import { getProductCategory } from "@/lib/productSection";
import { schemaForSection } from "@/lib/sectionSchema";
import { findProductByIdOrSlug, getProductSlug } from "@/lib/productRouting";
import { isProductPurchasable } from "@/lib/purchasable";
import { isBareListing } from "@/lib/bareListing";
import { useAuth } from "@/hooks/useAuth";
import { recordView } from "@/lib/view-history";
import { loadProductSeed } from "@/lib/page-seed";
import { pageTitle, titleWithBrand } from "@/lib/pageTitle";

/** The name a product page goes by, in its tab and in the history it records. */
function productTitleOf(product: Record<string, unknown>): string {
  return String(product["titleEn"] || product["title"] || product["name"] || "");
}

export const Route = createFileRoute("/product/$productId")({
  validateSearch: productSearch,
  /*
    The product, read on the server for the page it is drawn into — so the
    HTML arrives with the product on it and its picture in the first bytes,
    instead of a skeleton waiting on the JavaScript and then on
    /api/product. Null in the browser (a tap inside the app) and for a product
    the server will not show a shopper; the page then loads as it always has.
    See src/lib/page-seed.server.ts.
  */
  loader: async ({ params }) => ({ seed: await loadProductSeed(params.productId) }),
  head: ({ params, loaderData, match }) => ({
    /*
      The page's own record, requested while the HTML is still parsing rather
      than after the JavaScript has run. Same URL and credentials mode as the
      query below, so the browser hands that fetch this response.

      Not when the server already drew the page from it: the query below
      starts with that record and never makes the request, and a preload
      nothing uses is a request and a console warning for nothing.
    */
    links:
      loaderData?.seed || match.search.offer
        ? []
        : [
            {
              rel: "preload",
              as: "fetch",
              href: `/api/product?id=${encodeURIComponent(params.productId)}`,
              crossOrigin: "anonymous" as const,
            },
          ],
    meta: [
      /*
        The product's own name when the server drew the page from its record,
        the same words the page sets once it is running — not a generic
        "product details" that a share, a tab or a search result then shows.
      */
      {
        title: loaderData?.seed?.product
          ? titleWithBrand(productTitleOf(loaderData.seed.product as Record<string, unknown>))
          : pageTitle("تفاصيل المنتج — بنانا ستور"),
      },
      {
        name: "description",
        content: "كل تفاصيل المنتج: الأسعار والتوفر، المواصفات، الأداء والمراجعات.",
      },
      { property: "og:title", content: "تفاصيل المنتج — بنانا ستور" },
      {
        property: "og:description",
        content: "كل تفاصيل المنتج والأسعار في صفحة واحدة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProductPage,
});

// Research is optional. A missing static file must never block the catalogue page.
async function readResearch(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal });
  return response.ok ? response.json() : null;
}

function ProductPage() {
  const { productId } = Route.useParams();
  const { offer: offerKey } = Route.useSearch();
  const navigate = useNavigate();
  /*
    `isLoading` matters here, not just `user`.

    The session query resolves after first paint, so a signed-in customer who
    presses a request button in that window looks signed out and gets bounced
    to /auth. The panel is handed `undefined` while the answer is unknown and
    waits instead of guessing.
  */
  const { user, isLoading: sessionLoading } = useAuth();
  const isAdmin = Boolean((user as { isAdmin?: boolean } | null | undefined)?.isAdmin);

  /*
    The record the server drew this page from, when it did. Exactly what
    /api/product answers a shopper, so it is that query's first answer rather
    than a second source the page has to reconcile.
  */
  const { seed } = Route.useLoaderData();
  const seeded = seed && seed.lookup === productId ? seed : null;

  // 1. Instant cache access via shared store data
  const { data: storeData } = useStoreData();
  const cachedProduct = useMemo(
    () =>
      findProductByIdOrSlug(storeData?.products, productId) as Record<string, unknown> | undefined,
    [storeData?.products, productId],
  );

  // 2. Fetch full product payload if needed
  const {
    data: singleProductData,
    isLoading: isSingleLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: offerKey
      ? ["product", productId, "shopper-selection", offerKey]
      : isAdmin
        ? ["product", productId, "admin", user?.id]
        : ["product", productId],
    enabled: !sessionLoading,
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `/api/product?id=${encodeURIComponent(productId)}${offerKey ? "&shopper=1" : ""}`,
        {
          signal,
          ...(offerKey ? { cache: "no-store" as const, credentials: "omit" as const } : {}),
        },
      );
      if (!res.ok) {
        if (res.status === 404) return null;
        throw new Error("failed_to_fetch_product");
      }
      const body = await res.json();
      return body.product as Record<string, unknown>;
    },
    ...(seeded && !isAdmin && !offerKey
      ? { initialData: seeded.product, initialDataUpdatedAt: seeded.at }
      : {}),
    staleTime: offerKey ? 0 : 5 * 60_000,
    ...(offerKey ? { refetchOnWindowFocus: false, gcTime: 0 } : { gcTime: 30 * 60_000 }),
  });

  // Staff payloads have a separate cache key and never seed the public query.

  // Merge: single full product takes precedence, fallback to cached product immediately
  // A stale listing (or the staff editor's raw record) cannot validate a search choice.
  const product = offerKey ? singleProductData : singleProductData || cachedProduct;
  const isLoading = offerKey
    ? sessionLoading || isFetching
    : !product && (sessionLoading || isSingleLoading);
  const selectedOffer = useMemo(() => {
    if (!product || !offerKey) return;
    for (const choice of availableSearchOffers(product)) {
      if (offerSearch(choice).offer === offerKey) return choice;
    }
  }, [product, offerKey]);

  const lang = useI18n((s) => s.lang);
  const locale = lang === "ar" ? "ar" : "en";

  /*
    The Game Hub belongs to Nintendo Switch Games and nothing else. Every other
    section — hardware, amiibo, accessories, gift cards, used, bundles — renders
    its own schema-driven details page.
  */
  const section = useMemo(() => (product ? getProductCategory(product) : undefined), [product]);
  const isGame = section === "game";

  const { data: researchIndex } = useQuery({
    queryKey: ["game-details", "index"],
    enabled: isGame && typeof window !== "undefined",
    queryFn: ({ signal }) => readResearch("/game-details/index.json", signal),
    staleTime: 5 * 60_000,
    retry: false,
    throwOnError: false,
  });
  const researchUrl = isGame ? localResearchUrl(product?.id, researchIndex) : undefined;
  const { data: research } = useQuery({
    queryKey: ["game-details", "entry", researchUrl],
    enabled: !!researchUrl && typeof window !== "undefined",
    queryFn: ({ signal }) => (researchUrl ? readResearch(researchUrl, signal) : null),
    staleTime: Infinity,
    retry: false,
    throwOnError: false,
  });
  const displayProduct = useMemo(
    () => (product && researchUrl ? mergeGameResearch(product, research) : product),
    [product, researchUrl, research],
  );

  /*
    A listing that carries a name and a price and nothing else.

    Derived rather than flagged — the same predicate the admin table counts
    with — so the panel disappears by itself the moment the game is written up,
    with nothing to remember to turn off. Judged on the *merged* record, which
    means the instant answer from the cached listing can differ from the one a
    second later when the full record arrives; that is correct, and the panel
    appearing late is better than it appearing on a game that has a cover.
  */
  const isBare = useMemo(
    () => (displayProduct ? isBareListing(displayProduct) : false),
    [displayProduct],
  );

  const schema = useMemo(
    () =>
      product && !isGame
        ? ((section ? schemaForSection(section) : undefined) ?? detectSchema(product))
        : undefined,
    [product, section, isGame],
  );

  // Only similar games need a catalogue scan. Let the product paint first,
  // including on client navigation when the catalogue is already in memory.
  const products = storeData?.products;
  const [similarFor, setSimilarFor] = useState<{ productId: string; products: typeof products }>();
  useEffect(() => {
    if (!isGame || !products?.length) return;
    const ready = () => setSimilarFor({ productId, products });
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(ready, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(ready, 50);
    return () => window.clearTimeout(timer);
  }, [isGame, productId, products]);
  const similarProducts =
    similarFor?.productId === productId && similarFor.products === products ? products : undefined;
  const copyKey =
    isGame && locale === "ar" && displayProduct ? arabicCopyKey(displayProduct) : undefined;
  const { data: arabicCopy } = useQuery({
    queryKey: ["game-details", "ar", copyKey],
    enabled: !!copyKey,
    queryFn: () => (copyKey ? loadArabicCopy(copyKey) : null),
    staleTime: Infinity,
    retry: 1,
    throwOnError: false,
  });
  const game = useMemo(() => {
    if (!isGame || !product || !displayProduct) return null;
    const game = gameFromProduct(displayProduct, locale, similarProducts, arabicCopy ?? undefined);
    // Cart, sale eligibility, release alerts and offer selection read the live record.
    return displayProduct === product ? game : { ...game, rawProduct: product };
  }, [displayProduct, product, isGame, locale, similarProducts, arabicCopy]);

  // Kept on the user's device; sent with a support message as a hint only.
  useEffect(() => {
    if (product) {
      const productTitle = productTitleOf(product as Record<string, unknown>);
      document.title = titleWithBrand(productTitle);
      recordView(String(product["id"] ?? productId), productTitle);
    }
  }, [product, productId]);

  if (isLoading) {
    return (
      <AppShell currentView="details" hideNav>
        <div className="mx-auto max-w-6xl space-y-4 p-4">
          <div className="aspect-[16/9] w-full animate-pulse rounded-3xl bg-[var(--page-2)]" />
          <div className="h-6 w-1/2 animate-pulse rounded-full bg-[var(--page-2)]" />
          <div className="h-40 w-full animate-pulse rounded-3xl bg-[var(--page-2)]" />
        </div>
      </AppShell>
    );
  }

  if (offerKey && !selectedOffer) {
    return (
      <AppShell currentView="details" hideNav>
        <div
          role="alert"
          data-search-offer="changed"
          className="mx-auto my-8 max-w-md space-y-4 rounded-2xl border border-border bg-card p-5 text-center"
        >
          <p>
            {isError
              ? tr("تعذّر تحميل البيانات")
              : tr("تغيّر سعر العرض أو لم يعد متاحاً. راجع السعر واختر عرضاً متاحاً.")}
          </p>
          <button
            type="button"
            className="min-h-11 rounded-xl bg-primary px-4 text-primary-foreground"
            onClick={() => {
              if (isError) void refetch();
              else if (product)
                void navigate({
                  to: "/product/$productId",
                  params: { productId },
                  search: {},
                  replace: true,
                });
              else void navigate({ to: "/search" });
            }}
          >
            {isError ? tr("إعادة المحاولة") : product ? tr("تفاصيل المنتج") : tr("البحث")}
          </button>
        </div>
      </AppShell>
    );
  }

  if (!product) {
    return (
      <AppShell currentView="details" hideNav>
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
          <p className="text-muted-foreground">{tr("لم يتم العثور على هذا المنتج.")}</p>
          <button
            onClick={() => void navigate({ to: "/" })}
            className="rounded-xl bg-[var(--brand-red)] px-4 py-2 text-sm font-bold text-white"
          >
            {tr("رجوع للمتجر")}
          </button>
        </div>
      </AppShell>
    );
  }

  if (game && isGame) {
    return (
      <I18nProvider>
        <CurrencyProvider>
          <UserProvider>
            <NotificationProvider>
              {/* The page's one main landmark: this view has no AppShell around it. */}
              <main className="clay-canvas relative min-h-screen text-foreground">
                <SearchOfferContext.Provider value={selectedOffer} key={offerKey}>
                  <GameHub
                    game={game}
                    onNavigateGuide={(slug) => {
                      const el = document.getElementById("guides");
                      el?.scrollIntoView({ behavior: "smooth" });
                    }}
                  />
                </SearchOfferContext.Provider>
                {/*
                  Below the hub rather than inside it. The hub drops every
                  section it has no data for, so on one of these listings it is
                  already short — and the panel lands where the page ends
                  instead of interrupting a layout built for a game with
                  everything filled in.
                */}
                {/*
                  Judged on its own, not folded into the panel below.

                  The seventeen Japanese-only titles in the supplier catalogue
                  are all bare listings today, so it would work either way — and
                  would stop working the day somebody writes one of them up,
                  taking the warning away with the panel. A customer buying a
                  game they cannot read is a refund whatever else the page has.
                */}
                {product["englishSupport"] === false && (
                  <div className="px-4 pb-4">
                    <p className="mx-auto flex max-w-5xl items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm font-bold text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {tr(
                        "هذه اللعبة لا تدعم اللغة الإنجليزية — واجهتها ونصوصها يابانية أو صينية.",
                      )}
                    </p>
                  </div>
                )}

                {isBare && (
                  <div className="px-4 pb-16">
                    <GameDetailsRequest
                      productId={String(product["id"] ?? productId)}
                      productTitle={String(product["titleEn"] || product["title"] || "")}
                      platform={String(product["platform"] ?? "")}
                      isSignedIn={sessionLoading ? undefined : Boolean(user)}
                      onSignIn={() => {
                        rememberAfterSignIn(window.location.pathname);
                        void navigate({ to: "/auth" });
                      }}
                    />
                  </div>
                )}
              </main>
            </NotificationProvider>
          </UserProvider>
        </CurrencyProvider>
      </I18nProvider>
    );
  }

  return (
    <AppShell currentView="details" hideNav>
      <div className="min-h-screen">
        <SearchOfferContext.Provider value={selectedOffer} key={offerKey}>
          <ProductDetails product={product} schema={schema} />
        </SearchOfferContext.Provider>
        <div className="mx-auto max-w-6xl px-4 py-8">
          <ProductReviews productId={String(product["id"])} />
        </div>
      </div>
    </AppShell>
  );
}
