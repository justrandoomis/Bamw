import PageHeader from "@/components/PageHeader";
import { readTradePricing } from "@/lib/trade-pricing";
import { TRADE_MAIN_FLOW, TRADE_PRICING_MODE_BADGE_STYLE } from "@/lib/trade-calc";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  Gamepad2,
  History,
  Info,
  Search,
  Sparkles,
  Trash2,
  Wallet,
  Banknote,
  X,
} from "lucide-react";
import { m, AnimatePresence } from "motion/react";
import { toast } from "sonner";

import { tr, useI18n } from "@/i18n";
import { useAuth } from "@/hooks/useAuth";
import { MaintenanceNotice } from "@/components/MaintenanceNotice";
import { TradeReward, OfflineInstructions } from "@/components/services/TradeReward";
import { ServiceHeading } from "@/components/services/ServiceHeading";
import { serviceText } from "@/lib/service-text";
import { dirOf } from "@/lib/prefs";
import {
  conditionCategories,
  tradePausedFor,
  tradePhotoLimit,
  type ExchangeGame,
} from "@/lib/disc-exchange";
import { loadSiteContent } from "@/lib/content.functions";
import { localized, statusCopy } from "@/lib/content";
import type { DiscTradeData } from "@/lib/content";
import {
  CATEGORY_LABEL_AR,
  TRADE_STATUS_LABEL_AR,
  TRADE_STATUS_BADGE_STYLE,
  normalizeTradeStatus,
  groupRulesByCategory,
  type TradeRule,
  type TradeStatus,
} from "@/lib/trade-calc";
import {
  ChoiceCard,
  LoginGate,
  Skeleton,
  StatusTimeline,
  Stepper,
  formatIqd,
} from "@/components/services/ServiceBits";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/disc_trade")({
  loader: async () => await loadSiteContent(),
  head: () => ({
    meta: [
      { title: pageTitle("استبدال ومقايضة الأقراص — بنانتو") },
      {
        name: "description",
        content: "استبدل قرصك برصيد في المحفظة أو لعبة أوفلاين.",
      },
      { property: "og:title", content: "استبدال ومقايضة الأقراص — بنانتو" },
      {
        property: "og:description",
        content: "ابحث عن لعبتك، حدد حالتها، وشاهد قيمة الاستبدال المتوقعة قبل الإرسال.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DiscTradePage,
});

/**
 * The stepper follows the canonical lifecycle, not the editable copy list.
 *
 * It used to be its own hardcoded array of the old status keys, and the labels
 * came from `status_content` in the store settings — so a store whose settings
 * still held the previous keys rendered raw identifiers like `waiting_review`
 * straight to the customer. Deriving the steps from `TRADE_MAIN_FLOW` and
 * falling back to the built-in Arabic labels means the stepper is right even
 * when the editable copy has not been updated.
 */
const FLOW = TRADE_MAIN_FLOW;

interface CatalogGame {
  game_id: string;
  title: string;
  canonical_name?: string;
  platform?: string;
  trade_enabled?: number | boolean;
  cover_url?: string;
  trade_value_iqd?: number;
  store_offer_bonus_iqd?: number;
  switch_version?: string;
  edition?: string;
  region?: string;
  is_custom?: boolean;
}

interface TradeRow {
  id: string;
  game_name: string;
  platform?: string;
  status: string;
  created_at: string;
  final_iqd?: number | null;
  admin_valuation_iqd?: number | null;
  cover_url?: string | null;
  admin_notes?: string | null;
}

function DiscTradePage() {
  const lang = useI18n((s) => s.lang);
  const dir = dirOf(lang);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const content = Route.useLoaderData();
  const cfg = content.discTrade as DiscTradeData;
  const L = (key: string) => localized(cfg as unknown as Record<string, unknown>, key, lang);
  const visible = (key: string) =>
    cfg.section_visibility?.[key] !== false ||
    (key === "history" &&
      trades.some((t) => !["completed", "rejected", "cancelled"].includes(t.status)));
  /*
    «وقف ميزه استبدال الاقراص وجعلها تحت الصيانه». New trades stop; the history
    below stays, because a member with a trade in progress still has to follow
    it, accept the offer or cancel — and the server keeps those open.
  */
  const tradePaused = tradePausedFor(cfg);

  const [step, changeStep] = useState(0);
  const wizardRef = useRef<HTMLElement>(null);
  const [target, setTarget] = useState<ExchangeGame | null>(null);
  const setStep = (index: number) => {
    setAccepted(false);
    changeStep(index);
    wizardRef.current?.focus({ preventScroll: true });
    wizardRef.current?.scrollIntoView({ block: "start" });
  };
  const [term, setTerm] = useState("");
  const [platformFilter, setPlatformFilter] = useState<"all" | "switch2" | "switch1" | "top">(
    "all",
  );
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<CatalogGame[]>([]);
  const [game, setGame] = useState<CatalogGame | null>(null);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [notes, setNotes] = useState("");
  const offline = selections.payout_method === "offline_game";
  const walletMethod = selections["payout_method"] === "cash" ? "cash" : "store_credit";
  const payout = offline ? "offline_game" : walletMethod;
  const [accepted, setAccepted] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const maxPhotos = tradePhotoLimit(cfg.photos_max);

  const {
    data: rulesData,
    isError: rulesError,
    isLoading: rulesLoading,
    refetch: retryRules,
  } = useQuery({
    queryKey: ["trade_rules"],
    queryFn: async () => {
      const response = await fetch("/api/disc-trade?scope=rules");
      if (!response.ok) throw new Error("trade_rules");
      return response.json();
    },
    enabled: !tradePaused && !!user,
  });
  const rules = useMemo(() => (rulesData?.rules || []) as TradeRule[], [rulesData]);
  const grouped = useMemo(() => groupRulesByCategory(rules), [rules]);
  const categories = conditionCategories(rules, selections);

  // Featured / catalog list from official dataset
  const {
    data: featuredData,
    isLoading: catalogLoading,
    isError: catalogError,
    refetch: refreshCatalog,
  } = useQuery({
    queryKey: ["trade_catalog_featured"],
    queryFn: async () => {
      const res = await fetch("/api/game-catalog?mode=search&q=&limit=36");
      if (!res.ok) throw new Error("trade_catalog");
      return res.json();
    },
    enabled: !tradePaused && !!user,
  });
  const featuredGames = useMemo(() => (featuredData?.items || []) as CatalogGame[], [featuredData]);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2 || tradePaused || !user) {
      setSearching(false);
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/game-catalog?mode=search&q=${encodeURIComponent(q)}&limit=24`,
        );
        if (!res.ok) throw new Error("catalog_search");
        const data = await res.json();
        if (!cancelled) setResults((data.items || []) as CatalogGame[]);
      } catch {
        if (!cancelled) {
          setResults([]);
          toast.error(tr("تعذّر البحث، أعد المحاولة."));
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, tradePaused, user]);

  const displayedGames = useMemo(() => {
    const source = (term.trim().length >= 2 ? results : featuredGames).filter(
      (g) => g.trade_enabled !== 0 && g.trade_enabled !== false,
    );
    if (platformFilter === "switch2") {
      return source.filter(
        (g) =>
          g.switch_version?.includes("2") ||
          g.title?.toLowerCase().includes("switch 2") ||
          g.canonical_name?.toLowerCase().includes("switch 2"),
      );
    }
    if (platformFilter === "switch1") {
      return source.filter(
        (g) =>
          !g.switch_version?.includes("2") &&
          !g.title?.toLowerCase().includes("switch 2") &&
          !g.canonical_name?.toLowerCase().includes("switch 2"),
      );
    }
    if (platformFilter === "top") {
      return [...source].sort(
        (a, b) => Number(b.trade_value_iqd || 0) - Number(a.trade_value_iqd || 0),
      );
    }
    return source;
  }, [term, results, featuredGames, platformFilter]);

  const isCustom = game?.is_custom === true;

  const answeredCategories = categories.filter((cat) => Boolean(selections[cat])).length;
  const conditionProgress = categories.length
    ? Math.round((answeredCategories / categories.length) * 100)
    : 0;

  const {
    data: quoteData,
    isFetching: quoting,
    isError: quoteError,
    refetch: retryQuote,
  } = useQuery({
    queryKey: ["trade_quote", game?.game_id, selections],
    queryFn: async () => {
      const res = await fetch("/api/disc-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "quote", game_id: game?.game_id, selections }),
      });
      if (!res.ok) throw new Error("trade_quote");
      return res.json();
    },
    enabled: !tradePaused && !!user && !!game?.game_id && !isCustom,
  });
  const quote = isCustom ? null : quoteData?.quote;
  const priced = isCustom ? false : Boolean(quoteData?.priced);

  const {
    data: historyData,
    isLoading: historyLoading,
    isError: historyError,
    refetch: retryHistory,
  } = useQuery({
    queryKey: ["my_disc_trades", user?.id],
    queryFn: async () => {
      const res = await fetch("/api/disc-trade");
      if (!res.ok) throw new Error("trade_history");
      return res.json();
    },
    enabled: !!user,
  });
  const trades = (historyData?.items || []) as TradeRow[];

  const startEvaluation = () => {
    setSelections({ payout_method: payout });
    setPhotos([]);
    setNotes("");
    setStep(1);
  };

  const pickGame = (g: CatalogGame) => {
    setGame({ ...g, is_custom: false, platform: g.platform || "Nintendo Switch" });
    startEvaluation();
    setResults([]);
    setTerm("");
  };

  const startManual = () => {
    setGame({
      game_id: "custom",
      is_custom: true,
      title: term.trim(),
      platform: "Nintendo Switch",
    });
    startEvaluation();
    setResults([]);
  };

  const onPickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setUploading(true);
    try {
      for (const file of files.slice(0, maxPhotos - photos.length)) {
        const dataUrl: string = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("read_failed"));
          reader.readAsDataURL(file);
        });
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dataUrl, folder: "uploads" }),
        });
        const data = await res.json();
        if (!res.ok || !data.url) {
          toast.error(data.error || tr("تعذر رفع الصورة"));
          continue;
        }
        setPhotos((prev) => [...prev, data.url as string]);
      }
    } catch {
      toast.error(tr("تعذر رفع الصورة"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = useMutation({
    mutationFn: async () => {
      const title = (game?.title || "").trim();
      if (!title) throw new Error(tr("اسم اللعبة مطلوب"));
      if (cfg.photos_required !== false && photos.length === 0) {
        throw new Error(tr("صور القرص مطلوبة للمعاينة"));
      }
      const res = await fetch("/api/disc-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          is_custom: isCustom,
          game_id: isCustom ? null : game?.game_id,
          game_name: title,
          platform: game?.platform || "Nintendo Switch",
          selections,
          notes: notes.trim() || null,
          payout_type: payout,
          accepted,
          offline_game_id: offline ? target?.id : undefined,
          photo_url: photos[0] ?? null,
          images: photos.map((url) => ({ url })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || tr("فشل إرسال الطلب"));
      return data as { id: string };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
      setSubmittedId(data.id);
      window.scrollTo({ top: 0 });
      toast.success(L("success_title") || tr("تم إرسال طلب المقايضة بنجاح!"));
    },
    onError: (err: Error) => {
      toast.error(err.message);
      void queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
    },
  });

  const cancelTrade = useMutation({
    mutationFn: async (trade: { id: string; updated_at: string }) => {
      const res = await fetch("/api/disc-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          trade_id: trade.id,
          expected_at: trade.updated_at,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
      toast.success(tr("تم إلغاء الطلب بنجاح"));
    },
    onError: (err: Error) => {
      toast.error(err.message);
      void queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
    },
  });

  const acceptOffer = useMutation({
    mutationFn: async (trade: { id: string; updated_at: string }) => {
      const res = await fetch("/api/disc-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "accept",
          trade_id: trade.id,
          expected_at: trade.updated_at,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to accept offer");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
      toast.success(tr("تم قبول العرض! بانتظار تسليم اللعبة للمحل أو الشحن"));
    },
    onError: (err: Error) => {
      toast.error(err.message);
      void queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
    },
  });

  const reset = () => {
    setSubmittedId(null);
    setStep(0);
    setGame(null);
    setSelections({});
    setTarget(null);
    setPhotos([]);
    setNotes("");
    setAccepted(false);
    setTerm("");
  };

  const Back = dir === "rtl" ? ArrowRight : ArrowLeft;
  const gameLabel = serviceText(
    lang,
    "مقابل لعبة أوفلاين",
    "Offline game",
    "Çevrimdışı oyun",
    "یاری ئۆفلاین",
  );
  const creditLabel = serviceText(
    lang,
    "مقابل رصيد في المحفظة",
    "Wallet credit",
    "Cüzdan bakiyesi",
    "باڵانسی جزدان",
  );
  const stepLabels = [tr("اللعبة"), tr("الحالة"), tr("الصور"), tr("العرض")];

  return (
    <div className="min-h-screen bg-background selection:bg-primary/20" dir={dir}>
      <PageHeader />

      <main className="max-w-3xl mx-auto px-4 pt-6 pb-32 space-y-6">
        <ServiceHeading
          page="disc_trade"
          lang={lang}
          title={(visible("hero") && L("hero_title")) || tr("تبديل الأقراص")}
          description={visible("hero") ? L("hero_subtitle") : undefined}
        />

        {(visible("steps") || visible("hero")) && (
          <details className="rounded-2xl bg-card border border-border px-4">
            <summary className="cursor-pointer text-sm font-bold py-4">
              {tr("كيف تتم عملية المقايضة؟")}
            </summary>
            <div className="space-y-3 pb-4">
              {visible("hero") && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {[
                    L("hero_badge"),
                    ...(cfg.trust_items ?? []).map((it) =>
                      localized(it as unknown as Record<string, unknown>, "label", lang),
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {visible("steps") && (
                <ol className="space-y-2">
                  {[...(cfg.steps ?? [])]
                    .sort((a, b) => a.sort_order - b.sort_order)
                    .map((s, i) => (
                      <li key={s.id} className="flex gap-2 text-sm">
                        <span
                          aria-hidden
                          className="grid place-items-center shrink-0 size-6 text-xs font-bold rounded-full bg-muted"
                        >
                          {i + 1}
                        </span>
                        <div>
                          <strong>
                            {localized(s as unknown as Record<string, unknown>, "title", lang)}
                          </strong>
                          <p className="text-muted-foreground">
                            {localized(
                              s as unknown as Record<string, unknown>,
                              "description",
                              lang,
                            )}
                          </p>
                        </div>
                      </li>
                    ))}
                </ol>
              )}
              <p className="text-sm leading-relaxed">
                {tr(
                  "راجع عرض الإدارة قبل تسليم قرصك. بعد الفحص تحصل على رصيد في محفظتك أو على اللعبة الأوفلاين المتفق عليها.",
                )}
              </p>
              <a
                href="/policy?tab=trade"
                className="inline-flex items-center gap-1.5 text-sm underline font-bold"
              >
                <Info className="w-4 h-4" aria-hidden="true" />{" "}
                {tr("شروط وسياسة المقايضة المعتمدة")}
              </a>
            </div>
          </details>
        )}

        {user && trades.length > 0 && visible("history") && (
          <a className="block w-fit underline font-semibold text-sm" href="#trade-history">
            {tr("متابعة طلباتي")} ({trades.length})
          </a>
        )}
        {tradePaused ? (
          <MaintenanceNotice feature="discTrade" />
        ) : !user ? (
          <LoginGate
            title={L("login_gate_title") || tr("سجّل دخولك لحفظ التقييم")}
            description={
              L("login_gate_description") ||
              tr("تحتاج لتسجيل الدخول لحفظ التقييم وإرسال طلب المقايضة ومتابعة رصيد المحفظة.")
            }
            redirect="/disc_trade"
          />
        ) : submittedId ? (
          <m.section
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="rounded-3xl border border-border bg-card p-8 md:p-10 text-center shadow-sm"
          >
            <div className="mx-auto mb-4 grid place-items-center w-16 h-16 rounded-2xl bg-primary/10 text-primary">
              <CheckCircle2 className="w-9 h-9" aria-hidden="true" />
            </div>
            <h2 className="text-2xl font-black text-foreground">{L("success_title")}</h2>
            <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto leading-relaxed">
              {L("success_description")}
            </p>

            <div className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-muted px-4 py-2 text-xs font-mono font-bold text-foreground">
              <span>{tr("رقم الطلب:")}</span>
              <span>{submittedId}</span>
            </div>

            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={reset}
                className="px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition-opacity shadow-sm"
              >
                {tr("طلب مقايضة أخرى")}
              </button>
            </div>
          </m.section>
        ) : (
          <section
            tabIndex={-1}
            ref={wizardRef}
            className="scroll-mt-24 outline-none rounded-3xl border border-border bg-card p-4 md:p-6 shadow-sm"
          >
            <Stepper
              steps={stepLabels}
              current={step}
              onGo={uploading || submit.isPending ? undefined : setStep}
            />

            <AnimatePresence mode="wait">
              {step === 0 && (
                <m.div
                  key="step-0"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="mt-6 space-y-6"
                >
                  <TradeReward
                    offline={offline}
                    target={target}
                    onChange={(method) =>
                      setSelections((prev) => ({ ...prev, payout_method: method }))
                    }
                    onGame={setTarget}
                  />

                  {(!offline || target) && (
                    <>
                      <div>
                        <h2 className="font-black text-lg text-foreground">{L("search_title")}</h2>
                        <div className="relative mt-3">
                          <Search
                            className={`absolute ${dir === "rtl" ? "right-4" : "left-4"} top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none`}
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            maxLength={120}
                            aria-label={L("search_title")}
                            placeholder={L("search_placeholder")}
                            value={term}
                            onChange={(e) => setTerm(e.target.value)}
                            className={`w-full bg-background border-2 border-border focus:border-primary rounded-2xl py-4 ${
                              dir === "rtl" ? "pr-12 pl-12" : "pl-12 pr-12"
                            } text-base outline-none transition-colors shadow-sm`}
                          />
                          {term && (
                            <button
                              type="button"
                              aria-label={tr("مسح البحث")}
                              onClick={() => setTerm("")}
                              className={`absolute ${dir === "rtl" ? "left-4" : "right-4"} top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1`}
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            ["all", tr("جميع الألعاب")],
                            ["switch1", "Switch"],
                            ["switch2", "Switch 2"],
                            ["top", tr("الأعلى قيمة")],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={platformFilter === id}
                            onClick={() => setPlatformFilter(id)}
                            className={`min-h-10 px-3 rounded-xl text-xs font-bold ${platformFilter === id ? "bg-foreground text-background" : "bg-muted hover:text-foreground"}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {catalogError && !term && (
                        <button
                          type="button"
                          className="text-sm underline min-h-11"
                          onClick={() => void refreshCatalog()}
                        >
                          {tr("تعذّر تحميل الألعاب، أعد المحاولة")}
                        </button>
                      )}
                      {(searching || (catalogLoading && !term)) && (
                        <div className="space-y-3" aria-busy="true">
                          <Skeleton className="h-20" />
                          <Skeleton className="h-20" />
                        </div>
                      )}

                      {!searching && displayedGames.length > 0 && (
                        <div>
                          <div className="text-xs font-bold text-muted-foreground mb-2.5 flex items-center justify-between">
                            <span>
                              {term.trim().length >= 2
                                ? `${tr("نتائج البحث")} (${displayedGames.length})`
                                : `${tr("ألعاب الكتالوج المعتمد للمقايضة")} (${displayedGames.length})`}
                            </span>
                            <span className="text-[11px] text-primary font-bold">
                              {tr("القيمة الأساسية للعبة")}
                            </span>
                          </div>

                          <ul className="divide-y divide-border rounded-2xl border border-border overflow-hidden max-h-[300px] overflow-y-auto bg-background shadow-sm">
                            {displayedGames.map((g) => {
                              const baseVal = Number(g.trade_value_iqd || 0);

                              return (
                                <li key={g.game_id || g.title}>
                                  <button
                                    type="button"
                                    onClick={() => pickGame(g)}
                                    className="w-full flex items-center gap-2.5 p-3 text-start hover:bg-muted/50 transition-colors"
                                  >
                                    {g.cover_url ? (
                                      <img
                                        src={g.cover_url}
                                        alt={g.title}
                                        loading="lazy"
                                        className="w-12 h-16 rounded-lg object-cover shrink-0 shadow-sm"
                                      />
                                    ) : (
                                      <span className="grid place-items-center w-12 h-16 rounded-lg bg-muted shrink-0">
                                        <Gamepad2
                                          className="w-5 h-5 text-muted-foreground"
                                          aria-hidden="true"
                                        />
                                      </span>
                                    )}
                                    <span className="flex-1 min-w-0">
                                      <span className="block font-bold text-sm text-foreground [overflow-wrap:anywhere]">
                                        {g.canonical_name || g.title}
                                      </span>
                                      <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mt-1">
                                        {g.switch_version ? (
                                          <span className="bg-primary/10 text-primary font-bold text-[10px] px-2 py-0.5 rounded">
                                            {g.switch_version}
                                          </span>
                                        ) : (
                                          <span>{g.platform || "Nintendo Switch"}</span>
                                        )}
                                        {baseVal > 0 ? (
                                          <span className="font-bold text-foreground">
                                            {formatIqd(baseVal)}
                                          </span>
                                        ) : (
                                          <span>{tr("السعر بعد الفحص")}</span>
                                        )}
                                      </span>
                                    </span>

                                    <div className="text-end shrink-0">
                                      <ChevronRight
                                        className={`w-4 h-4 text-muted-foreground inline-block mt-1 ${
                                          dir === "rtl" ? "rotate-180" : ""
                                        }`}
                                        aria-hidden="true"
                                      />
                                    </div>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <div className="flex-auto">
                          <p className="font-bold text-sm">{L("no_game_title")}</p>
                          <p className="text-xs mt-1 text-muted-foreground">
                            {L("no_game_description")}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={startManual}
                          className="px-4 min-h-11 rounded-xl bg-muted font-bold text-sm"
                        >
                          {L("manual_entry_title") || tr("إدخال يدوي مباشر")}
                        </button>
                      </div>
                    </>
                  )}
                </m.div>
              )}

              {step === 1 && game && (
                <m.div
                  key="step-1"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="mt-6 space-y-6"
                >
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted p-3.5 border border-border">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {game.cover_url ? (
                        <img
                          src={game.cover_url}
                          alt={game.title}
                          loading="lazy"
                          className="w-11 h-14 rounded-lg object-cover shrink-0 shadow-sm"
                        />
                      ) : (
                        <span className="grid place-items-center w-11 h-14 rounded-lg bg-background shrink-0">
                          <Gamepad2 className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                        </span>
                      )}
                      <div className="flex-1 min-w-0">
                        {isCustom ? (
                          <input
                            type="text"
                            aria-label={tr("اسم اللعبة")}
                            value={game.title}
                            maxLength={120}
                            onChange={(e) =>
                              setGame((g) => (g ? { ...g, title: e.target.value } : g))
                            }
                            placeholder={tr("اكتب اسم اللعبة...")}
                            className="w-full bg-background border border-border rounded-xl px-3 py-1.5 text-sm outline-none focus:border-primary"
                          />
                        ) : (
                          <p className="font-bold text-sm truncate text-foreground">{game.title}</p>
                        )}
                        <p className="text-xs text-muted-foreground mt-0.5">{game.platform}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(0)}
                      className="text-xs font-bold text-primary hover:underline shrink-0 px-2"
                    >
                      {tr("تغيير")}
                    </button>
                  </div>

                  <div>
                    <h2 className="font-black text-lg text-foreground">{L("condition_title")}</h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      {L("condition_description")}
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{ width: `${conditionProgress}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-bold text-muted-foreground tabular-nums">
                        {answeredCategories}/{categories.length || 0}
                      </span>
                    </div>
                  </div>

                  {rulesError ? (
                    <button
                      type="button"
                      className="underline min-h-11"
                      onClick={() => void retryRules()}
                    >
                      {tr("إعادة المحاولة")}
                    </button>
                  ) : rulesLoading ? (
                    <div className="space-y-2">
                      <Skeleton className="h-16 w-full" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  ) : (
                    categories.map((cat) => {
                      const override = cfg.condition_category_content?.[cat];
                      const options = grouped[cat] ?? [];
                      if (!options.length) return null;
                      const answered = Boolean(selections[cat]);
                      return (
                        <fieldset key={cat} className="border-t border-border pt-3">
                          <legend className="px-1 text-xs font-bold text-foreground inline-flex items-center gap-1.5">
                            {answered && (
                              <CheckCircle2
                                className="w-3.5 h-3.5 text-primary"
                                aria-hidden="true"
                              />
                            )}
                            {override?.title_ar || CATEGORY_LABEL_AR[cat] || cat}
                          </legend>
                          {override?.description_ar && (
                            <p className="text-xs text-muted-foreground mb-2">
                              {override.description_ar}
                            </p>
                          )}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-1">
                            {options.map((r) => (
                              <ChoiceCard
                                key={r.key}
                                selected={selections[cat] === r.key}
                                title={lang === "en" && r.label_en ? r.label_en : r.label_ar}
                                hint={
                                  Number(r.percent) !== 0
                                    ? `${Number(r.percent) > 0 ? "+" : ""}${r.percent}%`
                                    : undefined
                                }
                                onSelect={() => setSelections((s) => ({ ...s, [cat]: r.key }))}
                              />
                            ))}
                          </div>
                        </fieldset>
                      );
                    })
                  )}

                  <div className="rounded-2xl bg-muted p-4" aria-live="polite">
                    <p className="text-[11px] font-bold text-muted-foreground">
                      {tr("القيمة التقديرية الحالية")}
                    </p>
                    {quoteError ? (
                      <button
                        type="button"
                        className="min-h-11 underline"
                        onClick={() => void retryQuote()}
                      >
                        {tr("إعادة المحاولة")}
                      </button>
                    ) : quoteData?.trade_enabled === false ? (
                      <p role="alert">{tr("المقايضة غير متاحة لهذه اللعبة حالياً")}</p>
                    ) : isCustom ? (
                      <p className="mt-1 text-sm font-bold text-foreground">
                        {tr("السعر بعد المراجعة من فريق بنانتو")}
                      </p>
                    ) : quoting ? (
                      <Skeleton className="mt-2 h-8 w-32" />
                    ) : priced && quote ? (
                      <p className="mt-1 text-2xl font-black text-foreground">
                        {formatIqd(Number(quote.final_iqd))}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm font-bold text-foreground">
                        {tr("السعر بعد المراجعة من فريق بنانتو")}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground inline-flex items-center gap-1">
                      {offline ? (
                        <>
                          {gameLabel} · <bdi>{target?.title}</bdi>
                        </>
                      ) : (
                        tr("تُضاف القيمة إلى محفظتك بعد فحص القرص")
                      )}
                    </p>
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(0)}
                      className="flex-1 py-3 rounded-2xl bg-muted font-bold text-foreground inline-flex items-center justify-center gap-2 hover:bg-muted/80 transition-colors text-sm"
                    >
                      <Back className="w-4 h-4" aria-hidden="true" /> {tr("رجوع")}
                    </button>
                    <button
                      type="button"
                      disabled={
                        !game.title.trim() ||
                        rulesLoading ||
                        rulesError ||
                        quoteError ||
                        quoting ||
                        quoteData?.trade_enabled === false ||
                        answeredCategories < categories.length
                      }
                      onClick={() => setStep(2)}
                      className="flex-1 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50 hover:opacity-90 transition-opacity shadow-sm"
                    >
                      {tr("متابعة")}
                    </button>
                  </div>
                </m.div>
              )}

              {step === 2 && (
                <m.div
                  key="step-2"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="mt-6 space-y-6"
                >
                  <div>
                    <h2 className="font-black text-lg text-foreground">{L("photos_title")}</h2>
                    <p className="mt-1 text-sm">
                      {cfg.photos_required ? tr("مطلوب") : tr("اختياري")} ·{" "}
                      <bdi>
                        {photos.length}/{maxPhotos}
                      </bdi>
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">{L("photos_description")}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    {photos.map((url) => (
                      <div
                        key={url}
                        className="relative rounded-2xl overflow-hidden border border-border aspect-square shadow-sm"
                      >
                        <img
                          src={url}
                          alt={tr("صورة اللعبة")}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label={tr("حذف الصورة")}
                          onClick={() => setPhotos((p) => p.filter((u) => u !== url))}
                          className="absolute top-1.5 end-1.5 grid place-items-center w-7 h-7 rounded-full bg-background/90 text-foreground hover:bg-rose-500 hover:text-white transition-colors shadow-sm"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {photos.length < maxPhotos && (
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        disabled={uploading}
                        className="aspect-square rounded-2xl border-2 border-dashed border-border flex flex-col items-center justify-center text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors disabled:opacity-60 bg-muted/20"
                      >
                        <Camera className="w-6 h-6" aria-hidden="true" />
                        <span className="text-xs font-bold mt-1.5">
                          {uploading ? tr("جارٍ الرفع…") : tr("إضافة صورة")}
                        </span>
                      </button>
                    )}
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    multiple
                    className="hidden"
                    onChange={onPickFiles}
                  />

                  <fieldset>
                    <legend className="text-xs font-bold text-foreground mb-2">
                      {tr("ملاحظات إضافية (اختياري)")}
                    </legend>
                    <textarea
                      rows={3}
                      aria-label={tr("ملاحظات إضافية (اختياري)")}
                      maxLength={1000}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={tr("أي تفاصيل إضافية حول حالة الغلاف أو القرص...")}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 outline-none focus:border-primary text-sm resize-none shadow-sm"
                    />
                  </fieldset>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setStep(1)}
                      className="flex-1 py-3 rounded-2xl bg-muted font-bold text-foreground text-sm hover:bg-muted/80 transition-colors"
                    >
                      {tr("رجوع")}
                    </button>
                    <button
                      type="button"
                      disabled={uploading || (cfg.photos_required !== false && photos.length === 0)}
                      onClick={() => setStep(3)}
                      className="flex-1 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50 hover:opacity-90 transition-opacity shadow-sm"
                    >
                      {tr("شاهد العرض")}
                    </button>
                  </div>
                </m.div>
              )}

              {step === 3 && (
                <m.div
                  key="step-3"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="mt-6 space-y-6"
                >
                  <h2 className="font-black text-lg text-foreground">{L("offer_title")}</h2>
                  <div className="rounded-xl bg-muted px-4 py-3 text-sm">
                    <p className="font-bold [overflow-wrap:anywhere]">
                      <bdi>{game?.title}</bdi>
                    </p>
                    <p className="mt-1 leading-relaxed [overflow-wrap:anywhere]">
                      {offline ? (
                        <>
                          {gameLabel} · <bdi>{target?.title}</bdi>
                        </>
                      ) : (
                        creditLabel
                      )}
                    </p>
                    <p className="text-muted-foreground mt-1">
                      {tr("الصور")} · {photos.length}
                    </p>
                    {notes.trim() && (
                      <p className="text-muted-foreground [overflow-wrap:anywhere]">{notes}</p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-border p-5 bg-background space-y-4 shadow-sm">
                    {quoting ? (
                      <Skeleton className="h-10 w-40" />
                    ) : priced && quote ? (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-border pb-4">
                          <div>
                            <span className="text-xs font-bold text-muted-foreground block">
                              {tr("القيمة التقديرية الحالية")}
                            </span>
                            <span className="text-3xl font-black text-foreground">
                              {formatIqd(Number(quote.final_iqd))}
                            </span>
                          </div>

                          {!offline && Number(quote.store_offer_bonus_iqd) > 0 && (
                            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2">
                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                                {tr("مكافأة مشتريات المتجر الإضافية:")}
                              </span>
                              <span className="text-base font-black text-emerald-600 dark:text-emerald-400">
                                +{formatIqd(Number(quote.store_offer_bonus_iqd))}
                              </span>
                            </div>
                          )}
                        </div>

                        <ul className="space-y-2 pt-1">
                          <li className="flex justify-between text-xs text-muted-foreground">
                            <span>{tr("القيمة الأساسية للعبة")}</span>
                            <span className="font-bold">{formatIqd(Number(quote.base_iqd))}</span>
                          </li>
                          {(quote.lines ?? []).map(
                            (l: {
                              key: string;
                              label: string;
                              percent: number;
                              amount_iqd: number;
                            }) => (
                              <li
                                key={`${l.key}-${l.label}`}
                                className="flex justify-between text-xs text-muted-foreground"
                              >
                                <span>
                                  {l.label} ({l.percent > 0 ? "+" : ""}
                                  {l.percent}%)
                                </span>
                                <span className="font-bold">{formatIqd(l.amount_iqd)}</span>
                              </li>
                            ),
                          )}

                          {!offline && Number(quote.store_offer_bonus_iqd) > 0 && (
                            <li className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400 pt-2 border-t border-dashed border-border font-bold">
                              <span className="flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5" />
                                {tr("إجمالي القيمة عند الشراء من المتجر:")}
                              </span>
                              <span>
                                {formatIqd(
                                  Number(
                                    quote.store_offer_total_iqd ||
                                      quote.final_iqd + quote.store_offer_bonus_iqd,
                                  ),
                                )}
                              </span>
                            </li>
                          )}
                        </ul>
                      </>
                    ) : (
                      <p className="text-sm font-bold text-foreground">
                        {tr("السعر النهائي يتم تحديده بعد مراجعة وفحص القرص من فريق بنانتو.")}
                      </p>
                    )}
                    <p className="mt-4 text-xs text-muted-foreground bg-muted/40 p-3 rounded-xl">
                      {L("valuation_notice")}
                    </p>
                  </div>

                  <p className="text-sm leading-relaxed">
                    {offline
                      ? <OfflineInstructions lang={lang} />
                      : tr("تُضاف القيمة إلى محفظتك بعد فحص القرص")}
                  </p>
                  <a
                    className="block underline text-sm font-semibold"
                    href="/policy?tab=trade"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {tr("شروط وسياسة المقايضة المعتمدة")}
                  </a>

                  <label className="flex items-start gap-3 text-xs text-foreground cursor-pointer bg-card border border-border p-3.5 rounded-xl hover:border-primary/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(e) => setAccepted(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-primary rounded shrink-0"
                    />
                    <span className="leading-relaxed">{L("policy_checkbox")}</span>
                  </label>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      disabled={submit.isPending}
                      onClick={() => setStep(2)}
                      className="flex-1 py-3 rounded-2xl bg-muted font-bold text-foreground text-sm hover:bg-muted/80 transition-colors"
                    >
                      {tr("رجوع")}
                    </button>
                    <button
                      type="button"
                      disabled={
                        !accepted ||
                        submit.isPending ||
                        quoting ||
                        quoteError ||
                        quoteData?.trade_enabled === false
                      }
                      onClick={() => submit.mutate()}
                      className="flex-1 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50 hover:opacity-90 transition-opacity shadow-sm"
                    >
                      {submit.isPending ? tr("جارٍ الإرسال…") : L("submit_button")}
                    </button>
                  </div>
                </m.div>
              )}
            </AnimatePresence>
          </section>
        )}

        {/* Trade History */}
        {user && visible("history") && (
          <section id="trade-history" className="scroll-mt-20 space-y-4">
            <h2 className="font-black text-lg text-foreground flex items-center gap-2">
              <History className="w-5 h-5 text-primary" aria-hidden="true" />
              {L("history_title")}
            </h2>
            {historyError ? (
              <button
                type="button"
                className="underline min-h-11"
                onClick={() => void retryHistory()}
              >
                {tr("إعادة المحاولة")}
              </button>
            ) : historyLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-28" />
                <Skeleton className="h-28" />
              </div>
            ) : trades.length === 0 ? (
              <div className="rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
                <p className="font-bold text-foreground">{L("history_empty_title")}</p>
                <p className="text-sm text-muted-foreground mt-1">
                  {L("history_empty_description")}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {trades.map((trade: any) => {
                  const normStatus = normalizeTradeStatus(trade.status) as TradeStatus;
                  const idx = FLOW.indexOf(normStatus);
                  const copy = statusCopy(cfg.status_content, normStatus, lang);
                  const terminal = normStatus === "rejected" || normStatus === "cancelled";
                  const nodes = FLOW.map((s, i) => {
                    const c = statusCopy(cfg.status_content, s, lang);
                    // Never show a raw status key: fall back to the canonical
                    // Arabic label when the editable copy has no entry.
                    const title = c.title && c.title !== s ? c.title : TRADE_STATUS_LABEL_AR[s];
                    return {
                      status: s,
                      title,
                      description: i === idx ? c.description : "",
                      done: idx > i,
                      current: idx === i,
                    };
                  });
                  // Approximate vs approved, never merged into one ambiguous figure.
                  const pricing = readTradePricing(trade);
                  const badgeStyle =
                    TRADE_STATUS_BADGE_STYLE[normStatus] || "bg-primary/10 text-primary";

                  return (
                    <article
                      key={trade.id}
                      className="rounded-3xl border border-border bg-card p-5 md:p-6 shadow-sm hover:border-primary/30 transition-colors space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-bold text-foreground text-base [overflow-wrap:anywhere]">
                            <bdi>{trade.game_name}</bdi>
                          </h3>
                          <p className="text-sm mt-1 [overflow-wrap:anywhere]">
                            {trade.exchangeGame ? (
                              <>
                                {gameLabel} ·{" "}
                                <a
                                  className="underline"
                                  href={`/product/${encodeURIComponent(trade.exchangeGame.id)}`}
                                >
                                  <bdi>{trade.exchangeGame.title}</bdi>
                                </a>
                              </>
                            ) : trade.payoutMethod === "cash" ? (
                              tr("نقداً")
                            ) : (
                              creditLabel
                            )}
                          </p>
                          <span
                            className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              TRADE_PRICING_MODE_BADGE_STYLE[pricing.mode]
                            }`}
                          >
                            {pricing.modeLabel}
                          </span>
                          <p className="text-xs text-muted-foreground mt-1">
                            {new Date(trade.created_at).toLocaleDateString(
                              lang === "ar" ? "ar-EG" : "en-US",
                              { year: "numeric", month: "short", day: "numeric" },
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-3.5 py-1 text-xs font-black border ${badgeStyle}`}
                          >
                            {TRADE_STATUS_LABEL_AR[normStatus] || copy.title}
                          </span>
                        </div>
                      </div>

                      {/*
                        Two lines, always both present. The approved price shows
                        a dash until an admin has actually committed to one, so
                        an estimate is never mistaken for a final offer.
                      */}
                      <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/40 p-3">
                        <div>
                          <span className="block text-[11px] font-bold text-muted-foreground">
                            {tr("السعر التقريبي")}
                          </span>
                          <span
                            className={`text-sm font-black ${
                              pricing.estimateIqd !== null
                                ? "text-foreground"
                                : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {pricing.estimateLabel}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-bold text-muted-foreground">
                            {tr("السعر النهائي المعتمد")}
                          </span>
                          <span
                            className={`text-sm font-black ${
                              pricing.approvedIqd !== null
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground"
                            }`}
                          >
                            {pricing.approvedLabel}
                          </span>
                        </div>
                      </div>

                      {/*
                        Said the way the member was actually paid.

                        This announced "credited to your wallet" for every
                        settled trade, including the cash ones — telling
                        somebody their money is somewhere it is not, and
                        sending them to a wallet page that would not show it.
                      */}
                      {trade.payout_credited === 1 &&
                        (trade.payoutMethod === "offline_game" ? (
                          <p className="rounded-xl bg-muted p-3 text-sm font-semibold">
                            {serviceText(
                              lang,
                              "أكدت الإدارة تسليم اللعبة الأوفلاين.",
                              "Staff confirmed delivery of the offline game.",
                              "Çevrimdışı oyun teslimatı onaylandı.",
                              "گەیاندنی یاریی ئۆفلاین پشتڕاست کرایەوە.",
                            )}
                          </p>
                        ) : trade.payoutMethod === "cash" || trade.payout_type === "cash" ? (
                          <div className="flex items-center gap-1.5 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                            <Banknote className="w-4 h-4" />
                            {tr("اكتملت المقايضة. مبلغ")}{" "}
                            {Number(
                              trade.payout_amount_credited ?? pricing.approvedIqd ?? 0,
                            ).toLocaleString()}{" "}
                            {tr("د.ع يُسلَّم نقداً حسب اختيارك.")}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                            <span className="flex items-center gap-1.5">
                              <Wallet className="w-4 h-4" />
                              {tr("تم إيداع مبلغ المقايضة")} (
                              {Number(
                                trade.payout_amount_credited ?? pricing.approvedIqd ?? 0,
                              ).toLocaleString()}{" "}
                              {tr("د.ع")}) {tr("في محفظتك بنجاح!")}
                            </span>
                            <a href="/wallet" className="underline hover:opacity-80">
                              {tr("عرض المحفظة")}
                            </a>
                          </div>
                        ))}

                      {terminal ? (
                        <p className="text-sm text-muted-foreground bg-muted/40 p-3 rounded-xl">
                          {copy.description}
                        </p>
                      ) : (
                        <div>
                          <details>
                            <summary className="cursor-pointer py-2 font-bold text-sm">
                              {tr("تتبّع مراحل الطلب")}
                            </summary>
                            <StatusTimeline nodes={nodes} />
                          </details>
                        </div>
                      )}

                      {trade.publicReply && (
                        <p className="rounded-2xl bg-primary/5 border border-primary/15 p-3.5 text-xs text-foreground font-medium">
                          <strong className="block text-primary text-[11px] mb-0.5">
                            {tr("ملاحظات الإدارة:")}
                          </strong>
                          {trade.publicReply}
                        </p>
                      )}

                      {/* User Actions based on status */}
                      {normStatus === "awaiting_customer_approval" && (
                        <div className="pt-2 border-t border-border flex flex-wrap items-center justify-end gap-2.5">
                          <button
                            type="button"
                            disabled={cancelTrade.isPending || acceptOffer.isPending}
                            onClick={() => {
                              if (window.confirm(tr("تأكيد إلغاء طلب المقايضة؟")))
                                cancelTrade.mutate(trade);
                            }}
                            className="px-3.5 py-1.5 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                          >
                            {tr("إلغاء الطلب")}
                          </button>
                          <button
                            type="button"
                            disabled={cancelTrade.isPending || acceptOffer.isPending}
                            onClick={() => acceptOffer.mutate(trade)}
                            className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity shadow-sm"
                          >
                            {acceptOffer.isPending
                              ? tr("جارٍ القبول...")
                              : tr("قبول العرض وتسليم اللعبة")}
                          </button>
                        </div>
                      )}

                      {(normStatus === "awaiting_pricing" ||
                        normStatus === "priced" ||
                        normStatus === "customer_approved" ||
                        normStatus === "awaiting_receipt") && (
                        <div className="pt-2 border-t border-border flex justify-end">
                          <button
                            type="button"
                            disabled={cancelTrade.isPending || acceptOffer.isPending}
                            onClick={() => {
                              if (window.confirm(tr("تأكيد إلغاء طلب المقايضة؟")))
                                cancelTrade.mutate(trade);
                            }}
                            className="text-xs text-rose-500 hover:underline font-bold px-2 py-1"
                          >
                            {cancelTrade.isPending
                              ? tr("جارٍ الإلغاء...")
                              : tr("إلغاء طلب المقايضة")}
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
