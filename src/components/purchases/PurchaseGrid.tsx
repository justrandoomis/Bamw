/**
 * «ألعابي»: every item the member bought, newest first.
 *
 * Pages of orders arrive from `/api/my-purchases`; search and the filter chips
 * work on what has arrived (`filterPurchases`), and «عرض المزيد» fetches the
 * next page. A member's history is usually one page, so for almost everyone
 * the search covers everything they ever bought.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Gamepad2, Loader2, Search, X } from "lucide-react";
import { useMemo, useState } from "react";

import { tr } from "@/i18n";
import { api } from "@/lib/api";
import {
  filterPurchases,
  PURCHASE_FILTERS,
  type PurchaseFilter,
  type PurchaseItem,
} from "@/lib/purchases";
import { cn } from "@/lib/utils";

import PurchaseCard from "./PurchaseCard";
import PurchaseSheet from "./PurchaseSheet";

export const PURCHASES_QUERY_KEY = ["orders", "purchases"] as const;

export default function PurchaseGrid({
  enabled,
  authLoading,
}: {
  enabled: boolean;
  authLoading: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PurchaseFilter>("all");
  const [open, setOpen] = useState<{ item: PurchaseItem; showAccount: boolean } | null>(null);

  const purchases = useInfiniteQuery({
    queryKey: PURCHASES_QUERY_KEY,
    queryFn: ({ pageParam }) => api.myPurchases(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 30_000,
  });

  const all = useMemo(
    () => purchases.data?.pages.flatMap((page) => page.items) ?? [],
    [purchases.data],
  );
  const shown = useMemo(() => filterPurchases(all, { query, filter }), [all, query, filter]);

  if (authLoading || (enabled && purchases.isLoading)) return <PurchaseGridSkeleton />;

  if (purchases.isError && all.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-sm font-bold text-muted-foreground">
          {tr("تعذر تحميل مشترياتك. تحقق من الاتصال وحاول مرة أخرى.")}
        </p>
        <button
          type="button"
          onClick={() => void purchases.refetch()}
          className="min-h-11 rounded-2xl bg-foreground px-6 text-sm font-black text-background"
        >
          {tr("حاول مرة أخرى")}
        </button>
      </div>
    );
  }

  if (all.length === 0 && !purchases.hasNextPage) return <PurchasesEmpty />;

  return (
    <div data-purchase-grid="" className="space-y-4">
      <label className="relative block">
        <span className="sr-only">{tr("ابحث في مشترياتك")}</span>
        <Search
          className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tr("ابحث باسم اللعبة أو رقم الطلب")}
          className="h-12 w-full rounded-2xl border border-border/60 bg-card ps-11 pe-11 text-[16px] [&::-webkit-search-cancel-button]:appearance-none text-foreground outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={tr("مسح البحث")}
            className="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </label>

      <div
        role="group"
        aria-label={tr("تصفية")}
        className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {PURCHASE_FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
            className={cn(
              "min-h-10 shrink-0 whitespace-nowrap rounded-full px-4 text-xs font-black transition-colors",
              filter === option.id
                ? "bg-foreground text-background shadow-sm"
                : "border border-border bg-card text-muted-foreground",
            )}
          >
            {tr(option.label)}
          </button>
        ))}
      </div>

      {shown.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shown.map((item) => (
            <li key={item.key} className="min-w-0">
              <PurchaseCard
                item={item}
                onOpen={() => setOpen({ item, showAccount: false })}
                onShowAccount={() => setOpen({ item, showAccount: true })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-12 text-center text-sm font-bold text-muted-foreground">
          {tr("لا توجد نتائج لهذا البحث")}
        </p>
      )}

      {purchases.hasNextPage ? (
        <button
          type="button"
          onClick={() => void purchases.fetchNextPage()}
          disabled={purchases.isFetchingNextPage}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card text-sm font-black text-foreground disabled:opacity-60"
        >
          {purchases.isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {tr("عرض المشتريات الأقدم")}
        </button>
      ) : null}

      <PurchaseSheet
        item={open?.item ?? null}
        showAccount={open?.showAccount ?? false}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

export function PurchaseGridSkeleton() {
  return (
    <div data-purchase-skeleton="" className="space-y-4" aria-busy="true">
      <div className="h-12 animate-pulse rounded-2xl bg-card" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="overflow-hidden rounded-[1.5rem] border border-border/40 bg-card">
            <div className="aspect-square animate-pulse bg-muted" />
            <div className="space-y-2 p-3">
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PurchasesEmpty() {
  return (
    <div data-purchases-empty="" className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-muted">
        <Gamepad2 className="h-10 w-10 text-muted-foreground" />
      </div>
      <h2 className="mb-2 text-xl font-black text-foreground">{tr("لم تشترِ أي لعبة بعد")}</h2>
      <p className="mb-8 max-w-xs text-sm text-muted-foreground">
        {tr("عندما تشتري لعبة أو حساباً ستجده هنا مع بياناته، بدون البحث داخل كل طلب.")}
      </p>
      <Link
        to="/"
        className="flex min-h-12 items-center rounded-2xl bg-[var(--brand-red)] px-8 text-sm font-black text-white shadow-lg shadow-rose-500/20 transition-all active:scale-95"
      >
        {tr("ابدأ التسوق")}
      </Link>
    </div>
  );
}
