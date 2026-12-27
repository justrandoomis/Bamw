/**
 * The four sheets behind the chat's bottom bar: a product to ask about, an
 * order, a delivery address and the wallet.
 *
 * Their own chunk, loaded at the first touch of the bar (see lazyParts):
 * between them they carry the storefront's product search index and the
 * wallet's whole top-up modal, and most visits to the chat open none of them.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { m } from "motion/react";
import { FileText, MapPin, Plus, Search, Send, ShoppingBag, Wallet, X } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useCurrency } from "@/context/CurrencyContext";
import { useAuth } from "@/hooks/useAuth";
import { tr } from "@/i18n";
import { walletApi } from "@/lib/api";
import { dinarText, walletAmountIqd, walletAmountText, type WalletUnit } from "@/lib/wallet-money";
import { cdnImage } from "@/lib/img";
import { lazyWithRetry } from "@/lib/lazyRetry";
/*
  The search engine is loaded on demand, the way the header loads it: a static
  import here made the bundler move it (and its name tables) into the chunk
  every page loads, adding ~12 KB gzip to the whole shop for a sheet few open.
*/
type SearchEngine = typeof import("@/lib/search/products");
let searchEngine: Promise<SearchEngine> | undefined;
const loadSearchEngine = () => (searchEngine ??= import("@/lib/search/products"));
import type { Address, Order, Product } from "@/lib/types";

/*
  The top-up modal (cards, Binance, banana codes) is the wallet page's; in the
  chat it opens from one button in one sheet, so it is fetched on that press.
  Imported here directly, it also tied the shop's coupon rules into the same
  chunk as the modal, and every page then downloaded the modal with them.
*/
const LazyTopUpModal = lazyWithRetry(() =>
  import("@/components/wallet/TopUpModal").then((mod) => ({ default: mod.TopUpModal })),
);

const priceOf = (product: Product) => Number(product.price ?? 0);

export function OrderSelectionView({
  orders,
  onSend,
}: {
  orders: Order[];
  onSend: (order: Order) => void;
}) {
  return (
    <div className="flex h-full flex-col overflow-y-auto pb-4 text-right" dir="rtl">
      <h2 className="mb-4 text-xl font-bold text-[var(--ink)]">{tr("اختيار الطلب")}</h2>
      <div className="flex-1 space-y-3 overflow-y-auto pb-4">
        {orders.map((order) => (
          <div
            key={order.id}
            style={{ contentVisibility: "auto", containIntrinsicSize: "auto 155px" }}
            className="flex flex-col gap-2 rounded-xl border border-[var(--line)] bg-card p-4 shadow-xs transition-colors hover:border-[var(--ink)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-lg font-bold text-[var(--ink)]">{order.code}</span>
              <span
                className={`rounded-md px-2 py-1 text-xs font-bold ${
                  order.status === "completed"
                    ? "bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400"
                    : "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400"
                }`}
              >
                {order.status === "completed" ? tr("تم التسليم") : tr("قيد التجهيز")}
              </span>
            </div>
            <p className="text-sm text-[var(--ink)]/70">
              {order.items.map((item) => item.title).join("، ")}
            </p>
            <div className="mt-2 flex items-center justify-between border-t border-[var(--line)]/50 pt-2">
              <span className="font-bold text-[var(--ink)]">
                {order.total.toLocaleString()} {order.currency}
              </span>
              <button
                onClick={() => onSend(order)}
                className="rounded-xl bg-[var(--surface-3)] px-4 py-2 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--page)] cursor-pointer"
              >
                {tr("اختيار")}
              </button>
            </div>
          </div>
        ))}
        {orders.length === 0 && (
          <div className="py-10 text-center">
            <FileText className="mx-auto mb-3 h-12 w-12 text-[var(--line)] opacity-50" />
            <p className="font-medium text-[var(--muted-ink)]">{tr("لا توجد طلبات بعد")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProductSelectionView({
  products,
  favorites,
  purchased,
  onSend,
}: {
  products: Product[];
  favorites: (string | number)[];
  purchased: Product[];
  onSend: (product: Product) => void;
}) {
  const [tab, setTab] = useState("search");
  const [searchQuery, setSearchQuery] = useState("");

  const tabs = [
    { id: "search", label: tr("البحث بالموقع") },
    { id: "fav", label: tr("المفضلة") },
    { id: "purchases", label: tr("المشتريات") },
    { id: "history", label: tr("سجل المشاهدة") },
  ];

  const history = useMemo(() => {
    if (typeof window === "undefined") return [] as Product[];
    try {
      const ids = JSON.parse(localStorage.getItem("recentlyViewed") ?? "[]") as (string | number)[];
      return ids
        .map((id) => products.find((product) => String(product.id) === String(id)))
        .filter((product): product is Product => Boolean(product));
    } catch {
      return [];
    }
  }, [products]);

  /*
    The product list a customer searches to ask about something.

    It was `String(titleEn || english_name || title).includes(searchQuery)`,
    with no `toLowerCase` anywhere — so «zelda» found nothing while «Zelda»
    found the game, and an Arabic query found nothing at all, because the
    Arabic name is in `titleAr`. Same engine as the storefront's search now,
    which is where the folding, the typo tolerance and the Arabic live.
  */
  const [engine, setEngine] = useState<SearchEngine | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSearchEngine().then((loaded) => {
      if (alive) setEngine(loaded);
    });
    return () => {
      alive = false;
    };
  }, []);
  const productIndex = useMemo(
    () =>
      engine ? engine.buildProductIndex(products as unknown as Record<string, unknown>[]) : null,
    [engine, products],
  );

  const getProducts = () => {
    if (tab === "search") {
      // An empty box browses, as it did before: the tab is a list first and a
      // search second.
      if (!searchQuery.trim()) return products.slice(0, 30);
      // Until the engine arrives (a moment after the sheet opens) the box
      // filters by plain text so typing is never ignored.
      if (!engine || !productIndex) {
        const q = searchQuery.trim().toLowerCase();
        return products
          .filter((product) =>
            [product.title, (product as { titleEn?: string }).titleEn]
              .filter(Boolean)
              .some((t) => String(t).toLowerCase().includes(q)),
          )
          .slice(0, 30);
      }
      return engine
        .searchProducts(productIndex, searchQuery, { limit: 30 })
        .map((row) => row.product as unknown as Product);
    }
    if (tab === "fav")
      return products.filter((product) =>
        favorites.some((id) => String(id) === String(product.id)),
      );
    if (tab === "purchases") return purchased;
    return history;
  };

  const list = getProducts();

  return (
    <div className="flex h-full flex-col overflow-y-auto pb-4 text-right" dir="rtl">
      <h2 className="mb-4 text-xl font-bold text-[var(--ink)]">{tr("إرسال منتج")}</h2>
      <div
        className="scrollbar-hide mb-4 flex shrink-0 gap-2 overflow-x-auto pb-2"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition-all cursor-pointer ${
              tab === t.id
                ? "bg-[var(--ink)] text-[var(--page)] shadow-xs"
                : "bg-[var(--surface-3)] text-[var(--ink)] hover:bg-[var(--line)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "search" && (
        <div className="relative mb-4 shrink-0">
          <input
            type="text"
            placeholder={tr("ابحث عن منتج...")}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-[48px] w-full rounded-xl border border-[var(--line)] bg-card pl-4 pr-10 text-right focus:border-[var(--ink)] focus:outline-none"
          />
          <Search className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--muted-ink)]" />
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto pb-4">
        {list.map((product) => (
          <div
            key={String(product.id)}
            className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-card p-3 shadow-xs transition-colors hover:border-[var(--ink)]/30"
          >
            <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg bg-[var(--surface)] text-2xl font-bold text-[var(--ink)]/30">
              {product.image ? (
                <img
                  src={cdnImage(String(product.image))}
                  alt={String((product.titleEn || product.english_name || product.title) ?? "")}
                  className="h-full w-full object-cover"
                />
              ) : (
                String((product.titleEn || product.english_name || product.title) ?? "?").slice(
                  0,
                  1,
                )
              )}
            </div>
            <div className="flex-1 text-right">
              <h3 className="line-clamp-1 text-[14px] font-semibold text-[var(--ink)]" dir="ltr">
                {String((product.titleEn || product.english_name || product.title) ?? "")}
              </h3>
              <p className="mb-1 text-[11px] text-[var(--muted-ink)]">
                {String(product.genre ?? product.publisher ?? "")}
              </p>
              <p className="text-[13px] font-bold text-[var(--ink)]">
                {priceOf(product).toLocaleString()}
              </p>
            </div>
            <button
              onClick={() => onSend(product)}
              className="shrink-0 rounded-xl bg-[var(--surface-3)] p-3 text-[var(--ink)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--page)] cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        ))}
        {list.length === 0 && (
          <div className="py-10 text-center">
            <ShoppingBag className="mx-auto mb-3 h-12 w-12 text-[var(--line)] opacity-50" />
            <p className="font-medium text-[var(--muted-ink)]">{tr("لا توجد منتجات مطابقة")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function LocationSelectionView({
  addresses,
  onSend,
}: {
  addresses: Address[];
  onSend: (label: string) => void;
}) {
  const [mode, setMode] = useState("list");
  const [newLocation, setNewLocation] = useState("");

  if (mode === "new") {
    return (
      <div
        className="flex h-full flex-col overflow-y-auto overflow-x-hidden pb-4 text-right"
        dir="rtl"
      >
        {/*
          The heading first in the DOM and `justify-between` to separate them,
          rather than an auto margin pushing the close button to a physical
          edge — in a panel that is always RTL, `ml-auto` put the X where the
          title should begin.
        */}
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-xl font-bold text-[var(--ink)]">
            {tr("موقع جديد")}
          </h2>
          <button
            onClick={() => setMode("list")}
            className="shrink-0 rounded-full bg-[var(--surface-3)] p-2 text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="relative mb-4 flex h-48 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-3)]">
          <div className="relative z-10 flex flex-col items-center">
            <div className="absolute h-4 w-4 animate-ping rounded-full bg-red-500" />
            <MapPin className="relative z-10 -mt-5 h-10 w-10 text-red-600 drop-shadow-md" />
          </div>
        </div>
        <input
          type="text"
          value={newLocation}
          onChange={(event) => setNewLocation(event.target.value)}
          placeholder={tr("اكتب عنوان التوصيل بالتفصيل...")}
          className="mb-4 h-[48px] w-full shrink-0 rounded-xl border border-[var(--line)] bg-card px-4 text-right focus:border-[var(--ink)] focus:outline-none"
        />
        <button
          onClick={() => newLocation.trim() && onSend(newLocation.trim())}
          className={`w-full rounded-xl py-3 font-bold transition-colors cursor-pointer ${
            newLocation.trim()
              ? "bg-[var(--ink)] text-[var(--page)] hover:bg-[var(--ink-strong)]"
              : "cursor-not-allowed bg-[var(--line)] text-white"
          }`}
        >
          {tr("تأكيد وإرسال")}
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex h-full flex-col overflow-y-auto overflow-x-hidden pb-4 text-right"
      dir="rtl"
    >
      <h2 className="mb-4 text-xl font-bold text-[var(--ink)]">{tr("إرسال موقع")}</h2>
      <div className="relative mb-4 flex h-32 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-3)] shadow-inner">
        <div className="relative z-10 flex items-center gap-2 rounded-full border border-[var(--line)] bg-card px-4 py-2 shadow-xs">
          <div className="h-2 w-2 rounded-full bg-green-500" />
          <span className="text-sm font-bold text-[var(--ink)]">
            {tr("عناوين التوصيل الخاصة بك")}
          </span>
        </div>
      </div>
      <div className="space-y-3 overflow-y-auto pb-4">
        <h3 className="text-sm font-bold text-[var(--ink)]/70">{tr("عناويني المحفوظة")}</h3>
        {addresses.map((address) => (
          <button
            key={address.id}
            onClick={() =>
              onSend(
                `${address.label} (${address.city}${address.street ? `، ${address.street}` : ""})`,
              )
            }
            className="group flex w-full items-center justify-between rounded-xl border border-[var(--line)] bg-card p-4 shadow-xs transition-colors hover:border-[var(--ink)] cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-[var(--surface)] p-2 text-[var(--ink)]">
                <MapPin className="h-5 w-5" />
              </div>
              <span className="text-[14px] font-bold text-[var(--ink)]">{address.label}</span>
            </div>
            <Send className="h-4 w-4 text-[var(--muted-ink)] transition-colors group-hover:text-[var(--ink)]" />
          </button>
        ))}

        <button
          onClick={() => setMode("new")}
          className="mt-4 flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--ink)] p-4 text-[var(--page)] shadow-xs transition-colors hover:bg-[var(--ink-strong)] cursor-pointer"
        >
          <MapPin className="h-5 w-5" />
          <span className="text-[14px] font-bold">{tr("موقع جديد...")}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * The wallet inside the conversation is the same wallet as everywhere else.
 *
 * It used to show the sum of the member's orders under a "balance" heading and
 * offer three payment buttons that only posted a chat message — nothing it
 * displayed or did touched the real wallet. It now reads the real balance and
 * the real ledger, and tops up through the very same modal and endpoints as
 * /wallet, so a top-up started here is a top-up.
 *
 * Sending money to another person is not a feature this site has, so the
 * amount box is what it always really was: a message to support asking about a
 * transfer. It now says so, and refuses an amount the member does not have.
 */
export function WalletView({
  onSend,
  settings,
}: {
  onSend: (value: string) => void;
  settings: Record<string, any>;
}) {
  const { usdIqdRate } = useCurrency();
  const [unit, setUnit] = useState<WalletUnit>("IQD");
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  // Mounted from the first press on, so the modal can play its closing animation.
  const topUpUsed = useTopUpUsed(isTopUpOpen);

  const balance = Number(user?.walletBalance ?? 0);

  const transactions = useQuery({
    queryKey: ["wallet-transactions", user?.id],
    queryFn: () => walletApi.getTransactions(),
    enabled: Boolean(user),
  });

  const afterWalletChange = () => {
    void queryClient.invalidateQueries({ queryKey: ["me"] });
    void queryClient.invalidateQueries({ queryKey: ["wallet-transactions"] });
    setIsTopUpOpen(false);
  };

  const recharge = useMutation({
    mutationFn: (payload: any) => walletApi.recharge({ ...payload, action: "recharge" }),
    onSuccess: () => {
      toast.success(tr("تم إرسال طلب الشحن للمراجعة"));
      afterWalletChange();
    },
    onError: (error: Error) => toast.error(error.message || tr("تعذر إرسال طلب الشحن")),
  });

  const consumeBanan = useMutation({
    mutationFn: (code: string) => walletApi.consumeBanan(code),
    onSuccess: (res: any) => {
      if (res?.success) {
        toast.success(
          `${tr("تم تفعيل الكود وإضافة")} ${Number(res.amount).toLocaleString()} ${tr("د.ع لرصيدك")}`,
        );
        afterWalletChange();
      } else {
        toast.error(res?.error || tr("كود غير صالح"));
      }
    },
    onError: (error: Error) => toast.error(error.message || tr("كود غير صالح")),
  });

  const numericAmount = Number(amount);
  const iqd = walletAmountIqd(numericAmount, unit, usdIqdRate);
  const amountIsValid = iqd != null && iqd > 0;
  const overBalance = amountIsValid && iqd > balance;
  const amountLabel = amountIsValid ? walletAmountText(numericAmount, unit, iqd) : "";
  const recent = (transactions.data?.transactions ?? []).slice(0, 4);

  return (
    <div
      className="flex h-full flex-col overflow-y-auto overflow-x-hidden pb-4 text-right"
      dir="rtl"
    >
      <h2 className="mb-4 text-xl font-bold text-[var(--ink)]">{tr("المحفظة")}</h2>

      <div className="relative mb-6 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[var(--ink)] to-[var(--ink-strong)] p-6 text-[var(--surface)] shadow-lg">
        <div className="absolute right-0 top-0 -mr-10 -mt-10 h-32 w-32 rounded-full bg-card/5 blur-xl" />
        <div className="absolute bottom-0 left-0 -mb-8 -ml-8 h-24 w-24 rounded-full bg-primary/15 blur-lg" />

        <div className="relative z-10 flex items-start justify-between">
          <div>
            <p className="mb-1 text-sm font-medium opacity-80">{tr("رصيد المحفظة")}</p>
            <h3 className="mb-4 text-3xl font-black">{dinarText(balance)}</h3>
          </div>
          <Wallet className="h-8 w-8 opacity-50" />
        </div>
        <button
          onClick={() => setIsTopUpOpen(true)}
          className="relative z-10 flex w-fit items-center gap-1 rounded-xl bg-card px-4 py-2 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--surface)] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          {tr("تعبئة الرصيد")}
        </button>
      </div>

      {recent.length > 0 && (
        <div className="mb-6 space-y-2">
          <h3 className="text-sm font-bold text-[var(--ink)]/70">{tr("آخر الحركات")}</h3>
          <div className="space-y-1.5">
            {recent.map((entry: any) => {
              const value = Number(entry?.amount ?? 0);
              return (
                <div
                  key={String(entry?.id ?? `${entry?.createdAt}-${value}`)}
                  className="flex items-center justify-between rounded-xl border border-[var(--line)] bg-card px-3 py-2 text-xs"
                >
                  <span className="truncate font-medium text-[var(--ink)]/80">
                    {String(entry?.description || entry?.type || tr("حركة على المحفظة"))}
                  </span>
                  <span
                    className={`shrink-0 font-bold ${
                      value < 0 ? "text-rose-600" : "text-emerald-600"
                    }`}
                  >
                    {value < 0 ? "−" : "+"}
                    {dinarText(Math.abs(value))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!confirmStep ? (
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-[var(--ink)]/70">
            {tr("اطلب تحويل مبلغ عبر الدعم")}
          </h3>
          <p className="-mt-2 text-[11px] leading-relaxed text-[var(--muted-ink)]">
            {tr("نرسل طلب التحويل إلى محادثة الدعم البشري. إرسال الطلب لا يخصم من رصيدك.")}
          </p>
          <div className="flex gap-2" role="group" aria-label={tr("عملة المبلغ")}>
            {(["IQD", "USD"] as const).map(code => (
              <button type="button" key={code} aria-pressed={unit === code}
                onClick={() => { if (code !== unit) { setAmount(""); setUnit(code); } }}
                className="min-h-11 flex-1 rounded-xl border border-border font-bold aria-pressed:bg-foreground aria-pressed:text-background">
                {code === "IQD" ? tr("دينار عراقي") : tr("دولار أمريكي")}
              </button>
            ))}
          </div>
          <div className="relative">
            <input
              type="number"
              aria-label={tr("المبلغ")}
              min={unit === "USD" ? 0.01 : 1}
              step={unit === "USD" ? 0.01 : 1}
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
              className="h-[56px] w-full rounded-xl border border-[var(--line)] bg-card px-4 text-right text-lg font-bold focus:border-[var(--ink)] focus:outline-none"
            />
            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-[var(--muted-ink)]">
              {unit === "USD" ? "$" : tr("د.ع")}
            </span>
          </div>
          {overBalance && (
            <p className="text-xs font-bold text-rose-600">
              {tr("المبلغ أكبر من رصيدك الحالي")} — {dinarText(balance)}
            </p>
          )}
          <button
            onClick={() => {
              if (amountIsValid && !overBalance) setConfirmStep(true);
            }}
            disabled={!amountIsValid || overBalance}
            className={`h-[56px] w-full rounded-xl text-lg font-bold text-white transition-colors cursor-pointer ${
              amountIsValid && !overBalance
                ? "bg-[var(--ink)] hover:bg-[var(--ink-strong)]"
                : "cursor-not-allowed bg-[var(--line)]"
            }`}
          >
            {tr("تأكيد")}
          </button>
        </div>
      ) : (
        <m.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="space-y-5 rounded-2xl border border-[var(--line)] bg-card p-6 shadow-xs"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
            <Send className="ms-1 h-6 w-6 rtl:-scale-x-100" />
          </div>
          <div className="text-center">
            <h3 className="text-lg font-bold text-[var(--ink)]">{tr("تأكيد الطلب")}</h3>
            <p className="mt-2 text-[var(--ink)]/70">
              {tr("سنرسل للدعم طلب تحويل بقيمة")}{" "}
              <span className="text-lg font-bold text-[var(--ink)]">
                {amountLabel}
              </span>
            </p>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => setConfirmStep(false)}
              className="h-[50px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] font-bold text-[var(--ink)] transition-colors hover:bg-[var(--surface-3)] cursor-pointer"
            >
              {tr("إلغاء")}
            </button>
            <button
              disabled={!amountIsValid || overBalance}
              onClick={() => onSend(amountLabel)}
              className="h-[50px] flex-[2] rounded-xl bg-[var(--ink)] font-bold text-[var(--page)] transition-colors hover:bg-[var(--ink-strong)] cursor-pointer"
            >
              {tr("إرسال الطلب")}
            </button>
          </div>
        </m.div>
      )}

      {topUpUsed && (
        <Suspense fallback={null}>
          <LazyTopUpModal
            open={isTopUpOpen}
            onOpenChange={setIsTopUpOpen}
            onSuccess={afterWalletChange}
            settings={settings}
            onRecharge={(payload: any) => recharge.mutateAsync(payload)}
            onConsumeBanan={(code: string) => consumeBanan.mutateAsync(code)}
            isPending={recharge.isPending || consumeBanan.isPending}
          />
        </Suspense>
      )}
    </div>
  );
}

/** True from the first time the top-up modal is opened. */
function useTopUpUsed(open: boolean): boolean {
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  return used;
}
