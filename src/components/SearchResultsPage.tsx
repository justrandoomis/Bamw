/**
 * The results page.
 *
 * Kept out of the route file on purpose: a route module is rewritten by the
 * router's code-splitter, which hands `component` back as a lazily-loaded
 * chunk — so a test that renders it suspends on a module it cannot await, and
 * the page nobody can render in a test is the page nobody tests. The route
 * keeps what only a route can own — the URL contract and the page metadata —
 * and reads `q` out of the URL for this component to answer.
 */
import { Search as SearchIcon, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CatalogueTitleCard } from "@/components/games-db/CatalogueTitleCard";
import {
  useNearViewport,
  useNintendoCatalogue,
  type NintendoCatalogue,
} from "@/hooks/useNintendoCatalogue";
import { useNavigate } from "@tanstack/react-router";

import AppShell from "@/components/AppShell";
import { ProductCard } from "@/components/ProductCard";
import { useI18n } from "@/i18n";
import { getProductCategory, type CategoryType } from "@/lib/productSection";
import { filterPurchasable } from "@/lib/purchasable";
import {
  catalogueIndex,
  catalogueQuery,
  searchProducts,
  suggestSearch,
} from "@/lib/search/products";
import { useStoreData } from "@/hooks/useStoreData";
import { playSound } from "@/utils/audio";

const SECTION_LABELS: Record<CategoryType, string> = {
  game: "الألعاب",
  hardware: "الأجهزة",
  accessory: "الملحقات",
  amiibo: "أميبو",
  gift_card: "بطاقات الشحن",
  used: "المستعمل",
  bundle: "الحزم",
};

/** Shown when the box is empty, and when a query found nothing. */
const SUGGESTIONS = ["زيلدا", "ماريو كارت", "بوكيمون", "بطاقة شحن", "سويتش 2", "أميبو"];

export default function SearchResultsPage({ q = "" }: { q?: string }) {
  const navigate = useNavigate();
  const { t, lang } = useI18n();

  const [draft, setDraft] = useState(q);
  const [section, setSection] = useState<CategoryType | "all">("all");
  const inputRef = useRef<HTMLInputElement>(null);

  /* The URL is the source of truth; a back or forward navigation rewrites the box. */
  useEffect(() => setDraft(q), [q]);

  /*
    Typing rewrites the URL after a beat, replacing the entry rather than
    pushing one. `replace` is the whole reason this is bearable: without it a
    six-letter query buries the page the customer came from under six history
    entries.
  */
  useEffect(() => {
    if (draft === q) return;
    const timer = setTimeout(() => {
      void navigate({ to: "/search", search: draft ? { q: draft } : {}, replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, q, navigate]);

  const { data: store, isPending } = useStoreData();

  const products = useMemo(
    () =>
      filterPurchasable<Record<string, unknown>>(
        (store?.products ?? []) as Record<string, unknown>[],
      ),
    [store?.products],
  );

  /* Indexing the catalogue costs about twice what answering a query does, so
     it happens once per catalogue rather than once per keystroke — and once
     per visit rather than once per page: the header's box shares the same
     index (see `catalogueIndex`). */
  const index = useMemo(
    () => catalogueIndex((store?.products ?? []) as Record<string, unknown>[]),
    [store?.products],
  );

  const results = useMemo(
    () => (q.trim() ? searchProducts(index, q, { limit: 60 }) : []),
    [index, q],
  );

  /* «هل تقصد…»: when the shop has nothing for the query, the nearest one it has something for. */
  const suggestion = useMemo(
    () =>
      q.trim() && results.length === 0 && index.length > 0
        ? suggestSearch(index, q, { limit: 8 })
        : null,
    [index, q, results.length],
  );

  const sections = useMemo(() => {
    const counts = new Map<CategoryType, number>();
    for (const row of results) {
      const key = getProductCategory(row.product);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [results]);

  /* A filter that survived its own result set would show an empty page. */
  useEffect(() => {
    if (section !== "all" && !sections.some(([key]) => key === section)) setSection("all");
  }, [sections, section]);

  const shown = useMemo(
    () =>
      section === "all"
        ? results
        : results.filter((row) => getProductCategory(row.product) === section),
    [results, section],
  );

  const submit = (value: string) => {
    const next = value.trim();
    inputRef.current?.blur();
    void navigate({ to: "/search", search: next ? { q: next } : {} });
  };

  const askFor = (suggestion: string) => {
    playSound("bumper_end", 0.5);
    setDraft(suggestion);
    submit(suggestion);
  };

  /*
    The shop carries some seventeen hundred games; Nintendo's index has twenty
    thousand. The rest of them — the ones the shop does not sell — answer the
    same query right here, below the shop's own results, where any of them can
    be asked for. Games only: a filter to gift cards or consoles leaves them out.
  */
  /*
    Nintendo's index matches every word exactly, so a typo there finds
    nothing: the shop's own words correct it first («zelad» → «zelda»). Asked
    once the catalogue is in hand, so a corrected query is not fetched twice.
  */
  const catalogueQ = useMemo(() => (q.trim() ? catalogueQuery(index, q.trim()) : ""), [index, q]);
  const catalogue = useNintendoCatalogue(
    { q: catalogueQ, sort: "new" },
    { enabled: Boolean(q.trim()) && (!isPending || products.length > 0) },
  );
  const showCatalogue = Boolean(q.trim()) && (section === "all" || section === "game");
  const catalogueFound = showCatalogue && catalogue.total > 0;
  const catalogueWaiting = showCatalogue && catalogue.isPending;

  return (
    /*
      «search», not «store».

      This page has a search box of its own, holding the query that is in the
      URL. The header's box is suppressed on exactly this view — and while this
      said «store» the suppression never fired, so the page carried two boxes
      that did not agree about what had been typed.
    */
    <AppShell currentView="search">
      <div className="min-h-screen bg-[var(--page)] px-4 pt-6 pb-24">
        <div className="mx-auto w-full max-w-6xl">
          <h1 className="sr-only">{t("البحث")}</h1>

          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              submit(draft);
            }}
            className="relative"
          >
            <input
              ref={inputRef}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("ابحث عن لعبة أو بطاقة أو جهاز...")}
              aria-label={t("ابحث عن لعبة أو بطاقة أو جهاز...")}
              className="h-12 w-full rounded-full border border-border bg-card px-5 ps-12 text-sm font-semibold text-foreground shadow-sm outline-none transition-colors focus:border-primary/60"
            />
            <SearchIcon className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            {draft && (
              <button
                type="button"
                onClick={() => {
                  setDraft("");
                  inputRef.current?.focus();
                }}
                aria-label={t("مسح البحث")}
                className="absolute end-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-muted/70"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </form>

          {/* One live region for the whole page: screen readers hear the count change. */}
          <p className="mt-3 min-h-5 text-xs font-bold text-muted-foreground" aria-live="polite">
            {!q.trim()
              ? t("اكتب اسم اللعبة التي تبحث عنها")
              : isPending && products.length === 0
                ? t("جارٍ البحث...")
                : results.length === 0
                  ? catalogueFound
                    ? `${catalogue.total.toLocaleString("en-US")} ${t("لعبة من فهرس نينتندو لـ")} «${q}»`
                    : catalogueWaiting
                      ? t("جارٍ البحث...")
                      : `${t("لا توجد نتائج لـ")} «${q}»`
                  : `${results.length} ${t("نتيجة لـ")} «${q}»`}
          </p>

          {sections.length > 1 && (
            <div className="no-scrollbar mt-3 flex w-full max-w-full gap-2 overflow-x-auto pb-1">
              {[["all", results.length] as const, ...sections].map(([key, count]) => (
                <button
                  key={key}
                  onPointerDown={() => playSound("bumper_end", 0.5)}
                  onClick={() => setSection(key as CategoryType | "all")}
                  aria-pressed={section === key}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    section === key
                      ? "border-border bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  {key === "all" ? t("كل النتائج") : t(SECTION_LABELS[key as CategoryType])} (
                  {count})
                </button>
              ))}
            </div>
          )}

          {suggestion && results.length === 0 ? (
            <div className="mt-6">
              <button
                type="button"
                onClick={() => askFor(suggestion.query)}
                className="text-sm font-bold text-muted-foreground transition-colors hover:text-foreground"
              >
                {t("هل تقصد")}{" "}
                <span className="text-foreground underline underline-offset-4" dir="auto">
                  «{suggestion.query}»
                </span>
                {lang === "ar" || lang === "ku" ? "؟" : "?"}
              </button>
              <div className="mt-4 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4" dir="ltr">
                {suggestion.results.map((row) => (
                  <ProductCard
                    key={String(row.product["id"])}
                    product={row.product}
                    imageRole="front-box"
                  />
                ))}
              </div>
            </div>
          ) : null}

          {isPending && products.length === 0 ? (
            <div className="flex justify-center py-24">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-border border-t-red-500" />
            </div>
          ) : shown.length > 0 || catalogueFound || catalogueWaiting || suggestion ? (
            <>
              {shown.length > 0 ? (
                <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4" dir="ltr">
                  {shown.map((row) => (
                    <ProductCard
                      key={String(row.product["id"])}
                      product={row.product}
                      imageRole="front-box"
                    />
                  ))}
                </div>
              ) : null}
              {showCatalogue ? <NintendoMatches catalogue={catalogue} /> : null}
            </>
          ) : (
            <div className="mt-6 rounded-3xl border border-dashed border-border bg-card px-6 py-16 text-center">
              <div className="mb-4 text-5xl">{q.trim() ? "🔍" : "🎮"}</div>
              <h2 className="mb-1 text-lg font-bold text-foreground">
                {q.trim() ? t("لم نجد ما يطابق بحثك") : t("ابحث في المتجر")}
              </h2>
              <p className="mb-6 text-sm text-muted-foreground">
                {q.trim()
                  ? t("جرّب اسمًا أقصر أو الاسم بالإنجليزية")
                  : t("اكتب اسم اللعبة، أو جرّب أحد الاقتراحات")}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => askFor(suggestion)}
                    className="rounded-full border border-border bg-muted/60 px-3.5 py-1.5 text-xs font-bold text-foreground transition-colors hover:bg-muted"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

/**
 * The Nintendo games that answer the query and that the shop does not sell:
 * the same cards as the games shelf's, «اطلبها» where a price would be.
 */
function NintendoMatches({ catalogue }: { catalogue: NintendoCatalogue }) {
  const { t } = useI18n();
  const sentinelRef = useNearViewport(catalogue.fetchNextPage);
  if (catalogue.isPending) {
    return (
      <div className="flex justify-center py-10">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-border border-t-red-500" />
      </div>
    );
  }
  if (!catalogue.items.length) return null;
  return (
    <section className="mt-10" aria-labelledby="nintendo-matches">
      <h2 id="nintendo-matches" className="text-[16px] font-black text-foreground">
        {t("من فهرس نينتندو")}
      </h2>
      <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
        <span dir="ltr" className="tabular-nums">
          {catalogue.total.toLocaleString("en-US")}
        </span>{" "}
        {t("لعبة غير متوفرة في المتجر الآن. اطلب أي لعبة ونوفّرها لك.")}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 lg:grid-cols-5 xl:grid-cols-6">
        {catalogue.items.map((item) => (
          <CatalogueTitleCard key={item.slug} item={item} />
        ))}
      </div>
      {catalogue.hasNextPage ? (
        <div ref={sentinelRef} className="flex justify-center py-6">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-red-500" />
        </div>
      ) : null}
    </section>
  );
}
