import React, { memo, useEffect, useState } from "react";
import { Search, MessageSquare, Bell, BellOff, X, Keyboard, TextSearch } from "lucide-react";
import type { Thread, Order } from "@/lib/types";
import type { InboxFilter } from "./types";
import {
  ORDER_ITEM_TITLE_UNAVAILABLE_AR,
  orderTitleSummary,
  resolveOrderTitles,
  unresolvedTitleIds,
} from "@/lib/order-item-title";
import {
  PRIMARY_FILTERS,
  formatWait,
  isClosedThread,
  isDigitalOrderThread,
  isUnreadForAdmin,
  linkedOrderOf,
  waitLevel,
  waitingSince,
  waitsForAdmin,
  type OrderLookup,
} from "./inboxModel";

/**
 * Log an order whose items cannot be named — once, with ids only.
 *
 * An order item carries the account it was delivered with, so nothing but the
 * ids goes to the console.
 */
const reportedUnnamedOrders = new Set<string>();
function reportUnnamedItems(orderId: string, items: unknown) {
  if (reportedUnnamedOrders.has(orderId)) return;
  const unresolved = unresolvedTitleIds(resolveOrderTitles(items as never));
  if (unresolved.length === 0) return;
  reportedUnnamedOrders.add(orderId);
  console.warn("[inbox:order_items_unnamed]", { orderId, unresolved });
}

/** Smaller filters, one swipe away under the four main tabs. */
const SUB_FILTERS: { id: InboxFilter; label: string }[] = [
  { id: "open_tickets", label: "التذاكر المفتوحة" },
  { id: "waiting_user", label: "بانتظار العميل" },
  { id: "escalated", label: "المصعّدة" },
  { id: "pending_reviews", label: "التقييمات بحاجة إلى موافقة" },
];

interface CustomerListProps {
  /** Already filtered and sorted for the active tab (see `filterThreads`). */
  threads: Thread[];
  counts: Partial<Record<InboxFilter, number>>;
  orderLookup: OrderLookup;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  activeFilter: InboxFilter;
  onChangeFilter: (filter: InboxFilter) => void;
  searchTerm: string;
  onChangeSearchTerm: (term: string) => void;
  isLoading?: boolean;
  /** Review submissions waiting for a decision — counted server-side, not from threads. */
  pendingReviewCount?: number;
  /** Conversations the customer wrote in while the inbox was open. */
  fresh?: ReadonlyMap<string, number>;
  soundOn?: boolean;
  onToggleSound?: () => void;
  onShowShortcuts?: () => void;
  /** «بحث في كل المحادثات»: every conversation ever, not only this list. */
  onOpenGlobalSearch?: (seed?: string) => void;
}

/** A clock for the wait labels, so «٣ د» becomes «٤ د» without a refetch. */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function relativeTime(iso: string | undefined, now: number) {
  if (!iso) return "";
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `${mins} د`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} س`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} يوم`;
  return new Date(iso).toLocaleDateString("ar-IQ", { month: "numeric", day: "numeric" });
}

function statusOf(t: Thread, order: Order | undefined) {
  if (isClosedThread(t) || order?.status === "completed")
    return { label: "مكتمل", tone: "text-emerald-700 dark:text-emerald-400" };
  if (t.mode === "WAITING_FOR_USER" || t.queueStatus === "snoozed")
    return { label: "بانتظار العميل", tone: "text-sky-700 dark:text-sky-400" };
  if (t.mode === "ESCALATED") return { label: "مصعّدة", tone: "text-red-600 dark:text-red-400" };
  if (t.mode === "ORDER_PREPARATION" || t.mode === "ADMIN_ACTIVE")
    return { label: "قيد التجهيز", tone: "text-violet-700 dark:text-violet-400" };
  if (isDigitalOrderThread(t))
    return { label: "بانتظار التجهيز", tone: "text-amber-700 dark:text-amber-400" };
  return { label: "مفتوحة", tone: "text-muted-foreground" };
}

const KIND_LABEL: Record<string, string> = {
  AUTOMATED_SUPPORT: "آلي",
  GENERAL_SUPPORT: "دعم",
  DELIVERY: "تسليم",
  ORDER_SUPPORT: "طلب",
};

interface ThreadRowProps {
  thread: Thread;
  order: Order | undefined;
  isSelected: boolean;
  isFresh: boolean;
  queueRank: number | null;
  showWait: boolean;
  now: number;
  onSelect: (id: string) => void;
}

const ThreadRow = memo(function ThreadRow({
  thread: t,
  order,
  isSelected,
  isFresh,
  queueRank,
  showWait,
  now,
  onSelect,
}: ThreadRowProps) {
  const waiting = waitsForAdmin(t);
  const unread = isUnreadForAdmin(t) && !isSelected;
  const waitMs = now - waitingSince(t);
  const level = waitLevel(waitMs);
  const status = statusOf(t, order);
  const code = order?.code || (t.orderId ? t.orderId.slice(-6) : "");
  /*
    The name comes from the order's own items and nowhere else — a subject
    line or "منتج رقمي" would read like a real product when the lookup failed.
  */
  const productName = t.orderId
    ? order
      ? orderTitleSummary(order.items)
      : ORDER_ITEM_TITLE_UNAVAILABLE_AR
    : "";
  if (order) reportUnnamedItems(order.id, order.items);

  return (
    /* The fill sits on the row, not the button, so the button stays a flat row. */
    <li className={isSelected ? "bg-muted" : isFresh ? "bg-primary/[0.07]" : undefined}>
      <button
        type="button"
        data-thread-id={t.id}
        aria-current={isSelected ? "true" : undefined}
        onClick={() => onSelect(t.id)}
        className="relative flex w-full min-h-[68px] items-start gap-3 px-3 py-2.5 text-right transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50"
      >
        {isSelected && (
          <span aria-hidden className="absolute inset-y-2 right-0 w-[3px] rounded-l bg-primary" />
        )}
        <span className="relative mt-0.5 grid size-10 shrink-0 place-items-center rounded-full border border-border bg-foreground/[0.05] text-sm font-bold text-foreground">
          {t.userName ? t.userName.charAt(0).toUpperCase() : "؟"}
          {queueRank !== null && (
            <span
              className={`absolute -top-1 -left-1 grid h-[18px] min-w-[18px] place-items-center rounded-full border px-1 text-[10px] font-black tabular-nums ${
                queueRank === 1
                  ? "border-amber-600 bg-amber-500 text-white"
                  : "border-border bg-card text-foreground"
              }`}
            >
              {queueRank}
            </span>
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={`truncate text-[13px] ${unread ? "font-black text-foreground" : "font-bold text-foreground/90"}`}
            >
              {t.userName || "عميل بدون اسم"}
            </span>
            {unread && (
              <span
                aria-label="رسالة غير مقروءة"
                className="size-2 shrink-0 rounded-full bg-primary"
              />
            )}
            {code && (
              <span
                className="shrink-0 font-mono text-[11px] font-bold text-muted-foreground"
                dir="ltr"
              >
                #{code}
              </span>
            )}
            <span
              className={`ms-auto shrink-0 text-[11px] tabular-nums ${
                showWait && waiting
                  ? level === "late"
                    ? "font-bold text-red-600 dark:text-red-400"
                    : level === "warn"
                      ? "font-bold text-amber-700 dark:text-amber-400"
                      : "text-muted-foreground"
                  : "text-muted-foreground"
              }`}
              title={showWait && waiting ? "ينتظر منذ" : "آخر رسالة"}
            >
              {showWait && waiting
                ? formatWait(waitMs)
                : relativeTime(t.lastMessageAt || t.createdAt, now)}
            </span>
          </span>

          <span
            className={`mt-0.5 block truncate text-xs ${unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}
          >
            {t.lastMessagePreview || "لا توجد رسائل سابقة"}
          </span>

          <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className={`shrink-0 font-bold ${status.tone}`}>{status.label}</span>
            {t.queueStatus === "snoozed" && (
              <span className="shrink-0 font-bold text-amber-700 dark:text-amber-300">مؤجل</span>
            )}
            {queueRank === 1 && (
              <span className="shrink-0 font-bold text-amber-700 dark:text-amber-300">
                دوره الآن
              </span>
            )}
            {t.chatType && !productName && (
              <span className="shrink-0">{KIND_LABEL[t.chatType] ?? ""}</span>
            )}
            {productName && <span className="min-w-0 truncate">{productName}</span>}
          </span>
        </span>
      </button>
    </li>
  );
});

export function CustomerList({
  threads,
  counts,
  orderLookup,
  selectedThreadId,
  onSelectThread,
  activeFilter,
  onChangeFilter,
  searchTerm,
  onChangeSearchTerm,
  isLoading = false,
  pendingReviewCount = 0,
  fresh,
  soundOn = false,
  onToggleSound,
  onShowShortcuts,
  onOpenGlobalSearch,
}: CustomerListProps) {
  const now = useMinuteClock();
  const isQueue = activeFilter === "order_queue";
  const showWait = activeFilter === "waiting_me";
  let rank = 0;

  // Keep the open conversation in view when j/k moves through a long list.
  useEffect(() => {
    if (!selectedThreadId) return;
    const row = document.querySelector<HTMLElement>(
      `[data-thread-id="${CSS.escape(selectedThreadId)}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedThreadId]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-card" dir="rtl">
      <div className="shrink-0 space-y-2 border-b border-border p-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-black text-foreground">المحادثات</h2>
          {(counts.waiting_me ?? 0) > 0 && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-black text-primary-foreground tabular-nums">
              {counts.waiting_me} بانتظارك
            </span>
          )}
          <span className="ms-auto flex items-center">
            {onOpenGlobalSearch && (
              <button
                type="button"
                onClick={() => onOpenGlobalSearch(undefined)}
                className="flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-bold text-foreground hover:bg-muted md:h-9 md:text-xs"
                title="بحث في كل المحادثات: الحسابات والأكواد والهواتف والطلبات"
              >
                <TextSearch className="size-4" aria-hidden="true" />
                بحث في كل المحادثات
              </button>
            )}
            {onShowShortcuts && (
              <button
                type="button"
                onClick={onShowShortcuts}
                className="hidden size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:grid"
                title="اختصارات لوحة المفاتيح (?)"
                aria-label="اختصارات لوحة المفاتيح"
              >
                <Keyboard className="size-4" />
              </button>
            )}
            {onToggleSound && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-pressed={soundOn}
                className={`grid size-11 place-items-center rounded-lg hover:bg-muted md:size-9 ${
                  soundOn ? "text-foreground" : "text-muted-foreground"
                }`}
                title={soundOn ? "إيقاف صوت الرسائل الجديدة" : "تشغيل صوت عند وصول رسالة جديدة"}
                aria-label={soundOn ? "إيقاف صوت الرسائل الجديدة" : "تشغيل صوت الرسائل الجديدة"}
              >
                {soundOn ? <Bell className="size-4" /> : <BellOff className="size-4" />}
              </button>
            )}
          </span>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            id="inbox-search-input"
            placeholder="ابحث بالاسم، الهاتف، رقم الطلب أو الرسالة"
            value={searchTerm}
            onChange={(e) => onChangeSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (searchTerm) onChangeSearchTerm("");
                else e.currentTarget.blur();
              }
            }}
            enterKeyHint="search"
            /* 16px on a phone, or iOS zooms the page on focus. */
            className="h-11 w-full rounded-lg border border-border bg-background pl-10 pr-9 text-[16px] text-foreground placeholder:text-muted-foreground/80 focus:border-primary focus:outline-none md:h-9 md:text-[13px] [&::-webkit-search-cancel-button]:hidden"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => onChangeSearchTerm("")}
              className="absolute left-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground md:size-7"
              aria-label="مسح البحث"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          className="grid grid-cols-4 gap-1 rounded-lg border border-border p-0.5"
        >
          {PRIMARY_FILTERS.map((f) => {
            const selected = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onChangeFilter(f.id)}
                className="flex h-10 min-w-0 items-center justify-center gap-1 rounded-md px-1 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground aria-selected:bg-foreground aria-selected:text-background md:h-8"
              >
                <span className="truncate">{f.label}</span>
                <span
                  className={`shrink-0 text-[10px] tabular-nums ${selected ? "opacity-80" : ""} ${
                    f.id === "waiting_me" && !selected && (counts.waiting_me ?? 0) > 0
                      ? "font-black text-primary"
                      : ""
                  }`}
                >
                  {counts[f.id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 no-scrollbar">
          {SUB_FILTERS.map((f) => {
            /*
              The review count comes from the server, not from `threads`: a
              submission has no conversation to be counted in.
            */
            const count = f.id === "pending_reviews" ? pendingReviewCount : (counts[f.id] ?? 0);
            const selected = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onChangeFilter(selected ? "open_all" : f.id)}
                aria-pressed={selected}
                className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background md:h-7"
              >
                <span>{f.label}</span>
                <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        {isLoading ? (
          <div className="space-y-px p-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-[68px] animate-pulse bg-foreground/[0.04]" />
            ))}
          </div>
        ) : threads.length === 0 ? (
          <div className="space-y-2 p-10 text-center text-xs text-muted-foreground">
            <MessageSquare className="mx-auto size-8 text-muted-foreground/30" />
            {activeFilter === "pending_reviews" ? (
              <>
                <div className="font-semibold">التقييمات تظهر في اللوحة المجاورة</div>
                <p className="text-[11px] text-muted-foreground/70">
                  التقييم ليس محادثة، لذلك لا يظهر في هذه القائمة.
                </p>
              </>
            ) : searchTerm ? (
              <>
                <div className="font-semibold">لا توجد محادثات مطابقة</div>
                <p className="text-[11px] text-muted-foreground/70">
                  البحث يشمل هذا التبويب فقط — جرّب «الكل» أو «مغلقة».
                </p>
                {onOpenGlobalSearch && (
                  <button
                    type="button"
                    onClick={() => onOpenGlobalSearch(searchTerm)}
                    className="mx-auto mt-2 flex h-11 max-w-full items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[13px] font-bold text-foreground hover:bg-muted"
                  >
                    <TextSearch className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">ابحث في كل المحادثات عن «{searchTerm}»</span>
                  </button>
                )}
              </>
            ) : activeFilter === "waiting_me" ? (
              <>
                <div className="font-semibold">لا أحد ينتظرك الآن</div>
                <p className="text-[11px] text-muted-foreground/70">
                  كل المحادثات تمت متابعتها. الرسائل الجديدة تظهر هنا تلقائياً.
                </p>
              </>
            ) : (
              <div className="font-semibold">لا توجد محادثات هنا</div>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {threads.map((t) => {
              const order = linkedOrderOf(t, orderLookup);
              const queueRank =
                isQueue && t.queueStatus !== "snoozed" && isDigitalOrderThread(t) ? ++rank : null;
              return (
                <ThreadRow
                  key={t.id}
                  thread={t}
                  order={order}
                  isSelected={selectedThreadId === t.id}
                  isFresh={Boolean(fresh?.has(t.id))}
                  queueRank={queueRank}
                  showWait={showWait}
                  now={now}
                  onSelect={onSelectThread}
                />
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
