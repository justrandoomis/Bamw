import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  History,
  LoaderCircle,
  Plus,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { tr, useI18n } from "@/i18n";
import { dirOf } from "@/lib/prefs";
import { useAuth } from "@/hooks/useAuth";
import { loadSiteContent } from "@/lib/content.functions";
import {
  activeOptions,
  DEFAULT_CONTENT,
  localized,
  statusCopy,
  type AddGameData,
  type SelectOption,
} from "@/lib/content";
import type { ProductRequest } from "@/lib/types";
import { askAboutTelegramAfterOrder } from "@/lib/telegramNudge";
import { requestProductPath, requestTitleKey } from "@/lib/request-game-match";
import PageHeader from "@/components/PageHeader";
import { RequestProduct } from "@/components/services/RequestProduct";
import { useRequestProducts } from "@/hooks/useRequestProducts";
import { LoginGate } from "@/components/services/ServiceBits";
import { ServiceHeading } from "@/components/services/ServiceHeading";
import { serviceText } from "@/lib/service-text";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/add_game")({
  validateSearch: (search: Record<string, unknown>): { name?: string } => {
    const name = typeof search.name === "string" ? search.name.trim().slice(0, 120) : "";
    return name ? { name } : {};
  },
  loader: async () => await loadSiteContent(),
  head: () => ({
    meta: [
      { title: pageTitle("طلب إضافة لعبة — بنانتو") },
      {
        name: "description",
        content: "ابحث عن لعبتك في متجر بنانتو، وإذا لم تكن متوفرة أرسل طلب توفيرها وتابع حالته.",
      },
      { property: "og:title", content: "طلب إضافة لعبة — بنانتو" },
      {
        property: "og:description",
        content: "ابحث عن لعبتك، وإذا لم تكن متوفرة أرسل طلب توفيرها وتابع حالته خطوة بخطوة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AddGamePage,
});

type CatalogGame = { game_id: string; title: string; platform?: string };

const panel = "rounded-2xl border border-border bg-card p-4 sm:p-6";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-foreground disabled:opacity-55";
const field =
  "min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-primary";
const quiet = "min-h-11 rounded-xl px-3 text-sm font-bold text-muted-foreground hover:bg-muted";
const defaultOptions = {
  requestType: "",
  platform: "",
  preferredVersion: "",
  preferredRegion: "",
  contactMethod: "",
};

function AddGamePage() {
  const lang = useI18n((s) => s.lang);
  const { user, isLoading } = useAuth();
  const cfg = Route.useLoaderData().addGame as AddGameData;
  const { name } = Route.useSearch();
  const text = (ar: string, en: string, turkish: string, ku: string) =>
    serviceText(lang, ar, en, turkish, ku);
  const L = (key: string, fallback?: string) => {
    const copy = localized(cfg, key, lang);
    return fallback && (!copy || copy === localized(DEFAULT_CONTENT.addGame, key, "ar"))
      ? fallback
      : tr(copy);
  };
  const visible = (key: string) => cfg.section_visibility?.[key] !== false;
  const [term, setTerm] = useState(name ?? "");
  const query = term.trim();
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<CatalogGame | null>(null);
  const [sent, setSent] = useState<ProductRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(defaultOptions);
  const [notes, setNotes] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLHeadingElement>(null);
  const { store, results, exact, titles } = useRequestProducts(debounced);
  const canSearch = cfg.enabled !== false && visible("search");
  const pending = query !== debounced || store.isPending;
  const ready = query.length >= 2 && !pending && !store.isError;
  const available = !!exact?.length;
  const openGame = text("فتح اللعبة", "Open game", "Oyunu aç", "کردنەوەی یاری");
  const order = L(
    "manual_request_cta",
    text("اطلبها", "Request this game", "Oyunu iste", "داوای بکە"),
  );

  useEffect(() => {
    setTerm(name ?? "");
    setPicked(null);
    setSent(null);
  }, [name]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 210);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (picked || sent) next.current?.focus();
  }, [picked, sent]);

  // The Nintendo catalogue can suggest a more precise title. Only a public
  // shop listing establishes availability, even if suggestions are offline.
  const suggestions = useQuery({
    queryKey: ["game-request-suggestions", debounced],
    enabled:
      canSearch &&
      ready &&
      !picked &&
      !sent &&
      !available &&
      !results.length &&
      debounced.length >= 3,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        "/api/game-catalog?mode=search&q=" + encodeURIComponent(debounced),
        { signal },
      );
      if (!response.ok) throw new Error("catalogue");
      const payload = await response.json();
      return (payload.items ?? []) as CatalogGame[];
    },
    retry: false,
    staleTime: 60_000,
  });

  const history = useQuery({
    queryKey: ["my-game-requests", user?.id],
    enabled: !!user && visible("history"),
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/game-requests?mine=1", { signal });
      if (!response.ok) throw new Error("history");
      const data = await response.json();
      return data.requests as ProductRequest[];
    },
    refetchInterval: 60_000,
  });

  const choices: { key: keyof typeof defaultOptions; title: string; options: SelectOption[] }[] = [
    {
      key: "requestType",
      title: tr("نوع الطلب"),
      options: activeOptions(cfg.allowed_request_types),
    },
    { key: "platform", title: tr("الجهاز / المنصة"), options: activeOptions(cfg.platforms) },
    { key: "preferredVersion", title: tr("النسخة"), options: activeOptions(cfg.versions) },
    { key: "preferredRegion", title: tr("المنطقة"), options: activeOptions(cfg.regions) },
    {
      key: "contactMethod",
      title: tr("طريقة التواصل"),
      options: activeOptions(cfg.contact_methods),
    },
  ];

  function choose(game: CatalogGame) {
    setPicked(game);
    const platform = choices[1].options.find((o) => o.value === game.platform)?.value ?? "";
    setForm({ ...defaultOptions, platform, requestType: choices[0].options[0]?.value || "game" });
    setNotes("");
  }

  function reset(title = "") {
    setSent(null);
    setPicked(null);
    setTerm(title);
    requestAnimationFrame(() => input.current?.focus());
  }

  async function submit() {
    if (!user || !picked || submitting) return;
    setSubmitting(true);
    try {
      const response = await fetch("/api/game-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          productName: picked.title,
          gameId: picked.game_id,
          notes: notes.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409 && data.productId) {
          window.location.assign(requestProductPath(String(data.productId)));
          return;
        }
        toast.error(data.error || tr("فشل إرسال الطلب"));
        return;
      }
      setSent(data.request);
      setPicked(null);
      if (visible("history")) void history.refetch();
      askAboutTelegramAfterOrder(String(data.request.id));
    } catch {
      toast.error(tr("حدث خطأ في الاتصال، حاول ثانية"));
    } finally {
      setSubmitting(false);
    }
  }

  const title = L(
    "hero_title",
    text("طلب إضافة لعبة", "Request a game", "Oyun iste", "داواکردنی یاری"),
  );
  const subtitle = L(
    "hero_subtitle",
    text(
      "ابحث عن اللعبة بالاسم. إذا لم تجدها، اطلب توفيرها وتابع الرد هنا.",
      "Search by title. If it’s missing, request it and track the reply here.",
      "Adıyla ara. Bulamazsan oyunu iste ve yanıtı burada takip et.",
      "بە ناو بگەڕێ. ئەگەر نەبوو داوای بکە و لێرە وەڵامەکە ببینە.",
    ),
  );
  const retry = tr("إعادة المحاولة");
  const notFound = L(
    "not_found_title",
    text(
      "لم نجد اللعبة في المتجر",
      "No listing found",
      "Mağazada bulunamadı",
      "یارییەکە نەدۆزرایەوە",
    ),
  );
  const detailsTitle = picked?.title ?? query;
  const catalog =
    suggestions.data
      ?.filter(
        (item) =>
          item.title &&
          item.game_id &&
          item.title.length <= 120 &&
          !titles.has(requestTitleKey(item.title)) &&
          requestTitleKey(item.title) !== requestTitleKey(query),
      )
      .slice(0, 3) ?? [];

  return (
    <div dir={dirOf(lang)} className="min-h-screen bg-background">
      <PageHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pt-6 pb-32">
        {visible("hero") ? (
          <ServiceHeading page="add_game" lang={lang} title={title} description={subtitle} />
        ) : (
          <h1 className="sr-only">{title}</h1>
        )}
        {!canSearch ? (
          <section className={panel}>
            <h2 className="font-bold">{tr("الخدمة متوقفة مؤقتاً")}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {tr("سنعيد تفعيل خدمة طلب الألعاب قريباً.")}
            </p>
          </section>
        ) : sent ? (
          <section className={panel + " space-y-3 text-center"} role="status">
            <CheckCircle2
              className="mx-auto size-9 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
            <h2 ref={next} tabIndex={-1} className="text-xl font-black">
              {L("success_title", tr("تم استلام طلبك بنجاح!"))}
            </h2>
            <bdi className="block font-bold [overflow-wrap:anywhere]">{sent.productName}</bdi>
            <p className="text-sm text-muted-foreground">{L("success_description")}</p>
            <p className="text-xs text-muted-foreground">
              {tr("رقم الطلب:")} <bdi>{sent.id}</bdi>
            </p>
            <button type="button" className={primary} onClick={() => reset()}>
              {tr("طلب لعبة أخرى")}
            </button>
          </section>
        ) : picked ? (
          <section className={panel + " space-y-4"}>
            <div className="flex items-center justify-between gap-3">
              <h2
                ref={next}
                tabIndex={-1}
                className="min-w-0 text-lg font-black [overflow-wrap:anywhere]"
              >
                <bdi>{detailsTitle}</bdi>
              </h2>
              <button
                type="button"
                className={quiet + " shrink-0"}
                disabled={submitting}
                onClick={() => reset(detailsTitle)}
              >
                {tr("تعديل")}
              </button>
            </div>
            {!user ? (
              <LoginGate
                title={L("login_gate_title")}
                description={L("login_gate_description")}
                redirect={"/add_game?name=" + encodeURIComponent(detailsTitle)}
              />
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <h3 className="font-bold">{L("form_title")}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{L("form_helper")}</p>
                <div className="grid grid-cols-2 gap-3">
                  {choices
                    .filter(({ key, options }) => options.length > (key === "requestType" ? 1 : 0))
                    .map(({ key, title, options }) => (
                      <label
                        key={key}
                        className={`grid min-w-0 content-end gap-1.5 text-sm font-bold ${key === "platform" || key === "requestType" ? "col-span-2 sm:col-span-1" : ""} ${key === "contactMethod" ? "col-span-2 sm:col-span-1" : ""}`}
                      >
                        {title}
                        <select
                          className={field}
                          value={form[key]}
                          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                        >
                          {key !== "requestType" && <option value="">{tr("اختياري")}</option>}
                          {options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {tr(localized(o, "label", lang))}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                </div>
                <label className="grid gap-1.5 text-sm font-bold">
                  {tr("ملاحظات")}
                  <textarea
                    rows={2}
                    maxLength={1000}
                    className={field}
                    value={notes}
                    placeholder={tr("أي تفاصيل أخرى ترغب بإخبارنا بها...")}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </label>
                {L("footer_note") && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {L("footer_note")}
                  </p>
                )}
                <button className={primary + " w-full"} disabled={submitting} type="submit">
                  {submitting && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
                  {L("submit_button")}
                </button>
              </form>
            )}
          </section>
        ) : (
          <section className={panel + " space-y-4"}>
            <div className="space-y-2">
              <label htmlFor="game-search" className="block text-base font-black">
                {L("search_title", text("اسم اللعبة", "Game title", "Oyun adı", "ناوی یاری"))}
              </label>
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  id="game-search"
                  type="text"
                  role="searchbox"
                  autoComplete="off"
                  maxLength={120}
                  ref={input}
                  className={field + " px-12"}
                  value={term}
                  placeholder={L(
                    "search_placeholder",
                    text(
                      "مثلاً Mario Kart أو زيلدا",
                      "Try Mario Kart or Zelda",
                      "Mario Kart veya Zelda",
                      "بۆ نموونە Mario Kart یان زێلدا",
                    ),
                  )}
                  onChange={(e) => setTerm(e.target.value)}
                />
                {term && (
                  <button
                    type="button"
                    className="absolute end-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:bg-muted"
                    aria-label={tr("مسح البحث")}
                    onClick={() => reset()}
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                )}
              </div>
            </div>
            <div aria-live="polite" aria-atomic="true">
              {query.length < 2 ? (
                <p className="text-sm text-muted-foreground">
                  {text(
                    "اكتب حرفين على الأقل للبحث بالعربية أو الإنجليزية.",
                    "Enter at least two letters in Arabic or English.",
                    "Arapça veya İngilizce en az iki harf gir.",
                    "بە عەرەبی یان ئینگلیزی دوو پیت یان زیاتر بنووسە.",
                  )}
                </p>
              ) : pending ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle aria-hidden className="size-4 animate-spin" />
                  {tr("جارٍ البحث...")}
                </p>
              ) : store.isError ? (
                <div role="alert">
                  <p>
                    {text(
                      "تعذّر التحقق من المتجر.",
                      "Couldn’t check the store.",
                      "Mağaza kontrol edilemedi.",
                      "نەتوانرا فرۆشگا بپشکنرێت.",
                    )}
                  </p>
                  <button type="button" className={quiet} onClick={() => void store.refetch()}>
                    {retry}
                  </button>
                </div>
              ) : (
                <div className="space-y-1 text-sm">
                  <h2 className="font-bold">
                    {available
                      ? L(
                          "available_title",
                          text(
                            "متوفرة في المتجر",
                            "Available in the store",
                            "Mağazada mevcut",
                            "لە فرۆشگا بەردەستە",
                          ),
                        )
                      : results.length
                        ? text(
                            "ألعاب بأسماء مشابهة",
                            "Similar titles",
                            "Benzer oyunlar",
                            "یارییە هاوشێوەکان",
                          )
                        : notFound}
                  </h2>
                  {(available || !results.length) && (
                    <p className="text-muted-foreground">
                      {available
                        ? L("available_description")
                        : L(
                            "not_found_description",
                            text(
                              "يمكنك طلبها بهذا الاسم.",
                              "You can request this title.",
                              "Bu adla isteyebilirsin.",
                              "دەتوانیت بەم ناوە داوای بکەیت.",
                            ),
                          )}
                    </p>
                  )}
                </div>
              )}
            </div>
            {ready && !!results.length && (
              <div className="divide-y divide-border">
                {results.slice(0, 5).map((product) => (
                  <a
                    key={String(product.id)}
                    href={requestProductPath(String(product.id))}
                    className="flex min-h-16 items-center gap-3 rounded-lg py-2 hover:bg-muted"
                  >
                    <RequestProduct product={product} />
                    <span className="inline-flex items-center gap-1 text-xs font-bold">
                      {openGame}
                      <ArrowUpRight aria-hidden className="size-4" />
                    </span>
                  </a>
                ))}
                {results.length > 5 && (
                  <a
                    className="block py-3 text-center text-sm font-bold"
                    href={"/search?q=" + encodeURIComponent(query)}
                  >
                    {tr("عرض المزيد")}
                  </a>
                )}
              </div>
            )}
            {ready && !available && (
              <div className="space-y-3">
                {!!results.length && (
                  <p className="text-sm text-muted-foreground">
                    {text(
                      "لم تجد النسخة التي تريدها؟",
                      "Can’t find your edition?",
                      "İstediğin sürüm yok mu?",
                      "وەشانی دڵخوازت نەدۆزییەوە؟",
                    )}
                  </p>
                )}
                <button
                  className={primary + " w-full"}
                  type="button"
                  disabled={isLoading}
                  onClick={() => choose({ game_id: "", title: query })}
                >
                  <Plus aria-hidden className="size-4 shrink-0" />
                  {order}
                  <bdi className="max-w-[58%] truncate">{query}</bdi>
                </button>
                {!results.length && !!catalog.length && (
                  <div className="space-y-1 border-t border-border pt-3 text-sm">
                    <h3 className="font-bold">
                      {L(
                        "catalog_match_title",
                        text(
                          "أسماء مقترحة من دليل الألعاب",
                          "Suggested titles",
                          "Önerilen oyunlar",
                          "ناوە پێشنیارکراوەکان",
                        ),
                      )}
                    </h3>
                    <p className="text-muted-foreground">
                      {L(
                        "catalog_match_description",
                        text(
                          "اختر العنوان الكامل لطلبه.",
                          "Choose a full title to request it.",
                          "İstemek için tam adı seç.",
                          "ناوی تەواو هەڵبژێرە.",
                        ),
                      )}
                    </p>
                    {catalog.map((game) => (
                      <button
                        key={game.game_id}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg py-2 text-start font-medium hover:bg-muted"
                        type="button"
                        onClick={() => choose(game)}
                      >
                        <bdi>{game.title}</bdi>
                        <Plus aria-hidden className="size-4 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {user && visible("history") && (
          <section id="requests" className={panel + " scroll-mt-20"}>
            <h2 className="flex items-center gap-2 font-black">
              <History aria-hidden className="size-5" />
              {L("history_title", text("طلباتي", "My requests", "İsteklerim", "داواکارییەکانم"))}
            </h2>
            {history.isPending ? (
              <LoaderCircle
                className="mt-3 size-5 animate-spin"
                aria-label={tr("جارٍ التحميل...")}
              />
            ) : history.isError ? (
              <button type="button" className={quiet} onClick={() => void history.refetch()}>
                {retry}
              </button>
            ) : !history.data?.length ? (
              <div className="mt-3 text-sm text-muted-foreground">
                <p className="font-bold">
                  {L(
                    "history_empty_title",
                    text(
                      "لا توجد طلبات بعد",
                      "No requests yet",
                      "Henüz istek yok",
                      "هێشتا هیچ داواکارییەک نییە",
                    ),
                  )}
                </p>
                <p className="mt-1">{L("history_empty_description")}</p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {history.data.map((item) => {
                  const status = statusCopy(cfg.status_content, item.status, lang);
                  return (
                    <li key={item.id} className="space-y-2 py-3 text-sm [overflow-wrap:anywhere]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <bdi className="font-bold">{item.productName}</bdi>
                        <span className="rounded-lg bg-muted px-2 py-1 text-xs font-semibold">
                          {tr(status.title)}
                        </span>
                      </div>
                      {item.userVisibleNote && (
                        <p className="whitespace-pre-wrap">{item.userVisibleNote}</p>
                      )}
                      {item.status === "added" && item.linkedProductId && (
                        <a href={requestProductPath(item.linkedProductId)} className={primary}>
                          {openGame}
                          <ArrowUpRight aria-hidden className="size-4" />
                        </a>
                      )}
                      <details>
                        <summary className="min-h-9 cursor-pointer py-2 text-xs font-bold text-muted-foreground">
                          {tr("تفاصيل الطلب")} · <bdi>{item.id}</bdi>
                        </summary>
                        <ol className="space-y-3 border-s-2 border-border ps-3">
                          {item.statusHistory.map((entry, i) => {
                            const stage = statusCopy(cfg.status_content, entry.status, lang);
                            return (
                              <li key={i}>
                                <p className="font-bold">
                                  {tr(stage.title)}{" "}
                                  <time
                                    className="text-xs font-normal text-muted-foreground"
                                    dateTime={entry.timestamp}
                                  >
                                    {new Date(entry.timestamp).toLocaleDateString(lang)}
                                  </time>
                                </p>
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  {tr(stage.description)}
                                </p>
                              </li>
                            );
                          })}
                        </ol>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {canSearch && !sent && !picked && visible("how_it_works") && (
          <details className="group px-1 text-sm">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-bold">
              {L(
                "how_it_works_title",
                text(
                  "كيف أطلب لعبة؟",
                  "How do I request a game?",
                  "Nasıl oyun isterim?",
                  "چۆن داوای یاری بکەم؟",
                ),
              )}
              <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
            </summary>
            <ol className="mt-3 grid gap-4 sm:grid-cols-3">
              {[...(cfg.how_it_works ?? [])]
                .sort((a, b) => a.sort_order - b.sort_order)
                .map((step, i) => (
                  <li key={step.id}>
                    <h3 className="font-bold">
                      {i + 1}. {tr(localized(step, "title", lang))}
                    </h3>
                    <p className="mt-1 leading-relaxed text-muted-foreground">
                      {tr(localized(step, "description", lang))}
                    </p>
                  </li>
                ))}
            </ol>
            <p className="mt-4 text-xs leading-6 text-muted-foreground">
              {(cfg.trust_items ?? []).map((t) => tr(localized(t, "label", lang))).join(" · ")}
            </p>
          </details>
        )}
      </main>
    </div>
  );
}
