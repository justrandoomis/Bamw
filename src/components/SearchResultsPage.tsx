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
import { X } from "lucide-react";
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
import { CameraButton } from "./search/CameraButton";
import { readPhoto, forgetPhoto } from "@/lib/search/photoSession";
import {
  catalogueIndex,
  catalogueQuery,
  searchStorefront,
  removeStoreChip,
  parseStoreQuery,
  suggestSearch,
} from "@/lib/search/storefront";
import { useProgressiveList } from "@/hooks/useProgressiveList";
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

const reasons = {
  number: "رقم الجزء مختلف",
  platform: "الجهاز مختلف",
  edition: "الإصدار مختلف",
  offer: "العرض لا يطابق الشروط",
};
const empty: Record<string, unknown>[] = [];
type Matches = ReturnType<typeof searchStorefront>["matches"];
function Results({ rows }: { rows: Matches }) {
  const { t } = useI18n();
  // Reset via React key. No search term or visual result goes into shelf storage.
  const { visible, done, showMore, sentinelRef } = useProgressiveList(rows, {
    initial: 24,
    step: 24,
  });
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4" dir="ltr">
        {visible.map(({ product, offer }) => (
          <ProductCard
            key={String(product.id)}
            product={product}
            offer={offer}
            imageRole="front-box"
          />
        ))}
      </div>
      {!done && (
        <button
          type="button"
          ref={typeof IntersectionObserver !== "undefined" ? sentinelRef : undefined}
          className="mx-auto mt-5 block rounded-full border border-border px-6 py-3 text-sm font-bold"
          onClick={showMore}
        >
          {t("عرض المزيد")}
        </button>
      )}
    </>
  );
}

export default function SearchResultsPage({
  q = "",
  initialSection = "all",
  coverVisit,
}: {
  q?: string;
  initialSection?: CategoryType | "all";
  coverVisit?: string;
}) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(q);
  const [section, setSection] = useState(initialSection);
  const inputRef = useRef<HTMLInputElement>(null);
  const photo = readPhoto(coverVisit);
  const store = useStoreData();
  const products = (store.data?.products ?? empty) as Record<string, unknown>[];
  const failed = store.isError && !products.length;
  const pending = store.isPending && !products.length;
  const index = useMemo(() => catalogueIndex(products), [products]);
  const { parsed, matches, alternatives } = useMemo(
    () => searchStorefront(products, q, photo?.ids),
    [products, q, photo],
  );
  const active = !!(photo || q.trim());
  const typing = draft !== q;
  useEffect(() => setDraft(q), [q]);
  useEffect(() => setSection(initialSection), [initialSection]);
  const queryParams = (value: string, filter: CategoryType | "all") => ({
    ...(value ? { q: value } : {}),
    ...(filter === "all" ? {} : { section: filter }),
  });
  // During an edit, old product links are hidden until the URL catches up.
  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(
      () =>
        void navigate({
          to: "/search",
          search: queryParams(draft, section),
          replace: true,
          ...(photo ? { state: { coverVisit } } : {}),
        }),
      250,
    );
    return () => clearTimeout(timer);
  }, [typing, draft, navigate, section, coverVisit, photo]);
  function submit(
    text: string,
    filter = section,
    visit = photo ? coverVisit : undefined,
    replace = false,
  ) {
    const value = text.trim().slice(0, 120);
    setDraft(value);
    setSection(filter);
    inputRef.current?.blur();
    void navigate({
      to: "/search",
      search: queryParams(value, filter),
      ...(replace ? { replace: true } : {}),
      ...(visit ? { state: { coverVisit: visit } } : {}),
    });
  }
  const counts = useMemo(() => {
    const counts = new Map<CategoryType, number>();
    for (const row of matches) {
      const key = getProductCategory(row.product);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [matches]);
  const shown = useMemo(
    () =>
      section === "all"
        ? matches
        : matches.filter((row) => getProductCategory(row.product) === section),
    [matches, section],
  );
  const suggestion = useMemo(
    () =>
      !photo &&
      section === "all" &&
      parsed.title &&
      !parsed.chips.length &&
      !matches.length &&
      !alternatives.length &&
      index.length &&
      !/[0-9٠-٩۰-۹]/.test(parsed.title)
        ? suggestSearch(index, parsed.title, { limit: 8 })
        : null,
    [photo, section, parsed, index, matches, alternatives],
  );
  const games = section === "all" || section === "game";
  const catalogueQ = useMemo(() => {
    if (photo || !games || !parsed.allowNintendo) return "";
    const title = catalogueQuery(index, parsed.title).trim();
    // A correction can turn a typo into a stop word or an accessory. Sending
    // only "switch" would fetch unrelated new releases from games-db.
    return title === parsed.title || parseStoreQuery(title).allowNintendo ? title : "";
  }, [index, photo, games, parsed]);
  const showCatalogue = !!catalogueQ && !pending && !failed && !typing;
  const catalogue = useNintendoCatalogue(
    {
      q: catalogueQ,
      sort: "new",
      platform: parsed.platform,
      shopGenre: parsed.genre?.toLowerCase(),
    },
    { enabled: showCatalogue },
  );
  const catalogueFound = showCatalogue && catalogue.total > 0;
  const catalogueWaiting = showCatalogue && catalogue.isPending;
  const ready = !failed && !pending && !typing;
  const none = active && !shown.length && !catalogueFound && !catalogueWaiting;
  const queryLabel = q.trim() ? " «" + q + "»" : "";
  const badge =
    "inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-bold hover:bg-muted";
  return (
    <AppShell currentView="search">
      <main
        className="min-h-screen bg-[var(--page)] px-4 pt-6 pb-24"
        dir={lang === "ar" || lang === "ku" ? "rtl" : "ltr"}
      >
        <div className="mx-auto w-full max-w-6xl">
          <h1 className="sr-only">{t("البحث")}</h1>
          <form
            role="search"
            className="flex items-center rounded-full border border-border bg-card px-1 shadow-sm focus-within:border-primary/70"
            onSubmit={(event) => {
              event.preventDefault();
              submit(draft);
            }}
          >
            <CameraButton onResult={(key) => submit(draft, section, key, true)} />
            <input
              type="search"
              ref={inputRef}
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={120}
              dir="auto"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setDraft(q);
                  inputRef.current?.blur();
                }
              }}
              placeholder={t("ابحث عن لعبة أو بطاقة أو جهاز...")}
              aria-label={t("ابحث عن لعبة أو بطاقة أو جهاز...")}
              className="h-12 min-w-0 flex-1 bg-transparent px-2 text-base font-semibold text-foreground outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
            {draft && (
              <button
                type="button"
                aria-label={t("مسح البحث")}
                className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted"
                onClick={() => {
                  setDraft("");
                  inputRef.current?.focus();
                }}
              >
                <X size={18} />
              </button>
            )}
          </form>
          {(photo || (!typing && parsed.chips.length > 0)) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {photo && (
                <button
                  type="button"
                  aria-label={t("مسح الصورة")}
                  data-private
                  data-clarity-mask="true"
                  data-sentry-block="true"
                  className={badge + " ph-no-capture rr-block"}
                  onClick={() => {
                    forgetPhoto();
                    submit(draft, section, "", true);
                  }}
                >
                  <canvas
                    width={photo.thumbnail.width}
                    height={photo.thumbnail.height}
                    className="h-9 rounded-lg"
                    ref={(node) => {
                      node?.getContext("2d")?.drawImage(photo.thumbnail, 0, 0);
                    }}
                  />
                  {t("الغلاف")} <X size={14} />
                </button>
              )}
              {!typing &&
                parsed.chips.map((chip) => (
                  <button
                    type="button"
                    className={badge}
                    key={chip.start}
                    onClick={() => submit(removeStoreChip(q, chip), section, coverVisit, true)}
                  >
                    <bdi className="break-all">{q.slice(chip.start, chip.end)}</bdi>
                    <X size={14} />
                  </button>
                ))}
            </div>
          )}
          {photo && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("رابط المشاركة يشمل النص والفلاتر فقط.")}
            </p>
          )}
          {!typing && parsed.around != null && (
            <button
              type="button"
              className={badge + " mt-2"}
              onClick={() => inputRef.current?.focus()}
            >
              {t("السعر تقريبي. اكتب حدًا أعلى أو نطاقًا لتصفية العروض.")}
            </button>
          )}
          <p
            aria-live="polite"
            className="mt-3 min-h-5 break-words text-sm font-bold text-muted-foreground"
          >
            {!active && !typing
              ? t("اكتب اسم اللعبة التي تبحث عنها")
              : failed
                ? t("تعذّر تحميل المتجر")
                : pending || typing
                  ? t("جارٍ البحث...")
                  : shown.length
                    ? shown.length + " " + t("نتيجة لـ") + (queryLabel || " " + t("الغلاف"))
                    : catalogueFound
                      ? catalogue.total.toLocaleString("en-US") +
                        " " +
                        t("لعبة من فهرس نينتندو لـ") +
                        queryLabel
                      : catalogueWaiting
                        ? t("جارٍ البحث...")
                        : t("لا توجد نتائج لـ") + (queryLabel || " " + t("الغلاف"))}
          </p>
          {failed && (
            <button type="button" className={badge} onClick={() => void store.refetch()}>
              {t("إعادة المحاولة")}
            </button>
          )}
          {ready && (
            <>
              {photo && shown.length > 1 && (
                <h2 className="mt-3 font-black">{t("اختَر النسخة")}</h2>
              )}
              {(counts.length > 1 || section !== "all") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    ["all", matches.length] as const,
                    ...counts,
                    ...(section !== "all" && !counts.some(([key]) => key === section)
                      ? [[section, 0] as const]
                      : []),
                  ].map(([key, count]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={section === key}
                      onClick={() => {
                        playSound("bumper_end", 0.5);
                        submit(draft, key, coverVisit, true);
                      }}
                      className={
                        section === key
                          ? "min-h-11 rounded-full bg-foreground px-3 text-xs font-bold text-background"
                          : badge
                      }
                    >
                      {key === "all" ? t("كل النتائج") : t(SECTION_LABELS[key])} ({count})
                    </button>
                  ))}
                </div>
              )}
              {shown.length > 0 && (
                <Results key={JSON.stringify([q, section, coverVisit])} rows={shown} />
              )}
              {suggestion && (
                <div className="mt-5">
                  <button
                    type="button"
                    className="py-2 text-sm font-semibold underline"
                    onClick={() => submit(suggestion.query)}
                  >
                    {t("هل تقصد")} <bdi>«{suggestion.query}»</bdi>
                  </button>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4" dir="ltr">
                    {suggestion.results.map((row) => (
                      <ProductCard
                        key={String(row.product.id)}
                        product={row.product}
                        imageRole="front-box"
                      />
                    ))}
                  </div>
                </div>
              )}
              {none && photo && (
                <p className="mt-4 rounded-xl bg-card p-4 text-sm font-bold">
                  {t("لا يتوافق الغلاف مع الفلاتر أو لم يعد متاحًا. امسح الصورة أو عدّل البحث.")}
                </p>
              )}
              {none && parsed.discovery && (
                <p className="mt-3 text-sm">
                  {t("قد تنقصنا معلومات اللغة أو اللعب. جرّب إزالة القيد.")}
                </p>
              )}
              {parsed.conflict && (
                <p className="mt-3 text-sm">{t("بعض الشروط متعارضة. أزل أحدها.")}</p>
              )}
              {!photo && section === "all" && !shown.length && alternatives.length > 0 && (
                <section className="mt-6">
                  <h2 className="font-black">{t("بدائل قريبة")}</h2>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4" dir="ltr">
                    {alternatives.slice(0, 4).map((row) => (
                      <div key={row.product.id} className="min-w-0">
                        <p className="mb-2 text-center text-xs font-bold">
                          {t(reasons[row.reason])}
                        </p>
                        <ProductCard product={row.product} imageRole="front-box" />
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {showCatalogue && <NintendoMatches catalogue={catalogue} />}
              {!photo && (!active || none) && !suggestion && (
                <div className="mt-6 rounded-3xl border border-dashed border-border bg-card px-5 py-10 text-center">
                  <h2 className="text-lg font-black">
                    {active ? t("لم نجد ما يطابق بحثك") : t("ابحث في المتجر")}
                  </h2>
                  <p className="mb-4 mt-1 text-sm text-muted-foreground">
                    {active
                      ? t("جرّب اسمًا أقصر أو الاسم بالإنجليزية")
                      : t("اكتب اسم اللعبة، أو جرّب أحد الاقتراحات")}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((word) => (
                      <button
                        type="button"
                        key={word}
                        className={badge}
                        onClick={() => submit(word, "all")}
                      >
                        {t(word)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {none && games && !photo && parsed.purchase !== "card" && (
                <a
                  className="mt-5 block text-center text-sm font-bold underline"
                  href={
                    parsed.title
                      ? "/add_game?name=" + encodeURIComponent(parsed.title)
                      : "/add_game"
                  }
                >
                  {t("طلب إضافة لعبة")}
                </a>
              )}
            </>
          )}
        </div>
      </main>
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
  if (catalogue.isError)
    return (
      <p role="alert" className="mt-5 text-sm">
        {t("تعذّر تحميل فهرس نينتندو.")}
      </p>
    );
  if (!catalogue.items.length) return null;
  return (
    <section className="mt-10" aria-labelledby="nintendo-matches">
      <h2 id="nintendo-matches" className="text-[16px] font-black text-foreground">
        <span>{t("من فهرس نينتندو")}</span> · {t("غير متوفرة حالياً • اطلبها")}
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
