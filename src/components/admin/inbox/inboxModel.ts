import { ADMIN_FINISHED_ORDER_STATUSES, type Order, type Thread } from "@/lib/types";
import { orderItemTitleOf } from "@/lib/order-item-title";
import { foldArabic, threadWaitsForAdmin } from "../shell/adminNav";
import type { InboxFilter } from "./types";

/**
 * What the inbox list shows, in what order — kept out of the components so the
 * list, the keyboard and "next waiting conversation" all read the same answer.
 *
 * «بانتظاري» is exactly the shell's `threadWaitsForAdmin`, so the count on the
 * tab and the count on the sidebar badge are the same number.
 */

/** The four tabs the admin uses all day, in the order they sit on screen. */
export const PRIMARY_FILTERS: { id: InboxFilter; label: string }[] = [
  { id: "waiting_me", label: "بانتظاري" },
  { id: "order_queue", label: "الطابور" },
  { id: "open_all", label: "الكل" },
  { id: "closed_tickets", label: "مغلقة" },
];

/** Every filter a stored preference may name; anything else falls back. */
export const KNOWN_FILTERS: readonly InboxFilter[] = [
  "waiting_me",
  "order_queue",
  "open_all",
  "closed_tickets",
  "open_tickets",
  "waiting_user",
  "escalated",
  "pending_reviews",
];

export const DEFAULT_FILTER: InboxFilter = "waiting_me";

export function isClosedThread(t: Thread): boolean {
  return t.status === "closed" || t.mode === "RESOLVED";
}

export function isDigitalOrderThread(t: Thread): boolean {
  return (
    (Boolean(t.orderId) ||
      t.chatType === "ORDER_SUPPORT" ||
      t.chatType === "DELIVERY" ||
      t.mode === "ORDER_PREPARATION") &&
    t.chatType !== "GENERAL_SUPPORT" &&
    t.chatType !== "AUTOMATED_SUPPORT"
  );
}

export function waitsForAdmin(t: Thread): boolean {
  return threadWaitsForAdmin(t as unknown as Record<string, unknown>);
}

export type OrderLookup = Map<string, Order>;

export function buildOrderLookup(orders: readonly Order[]): OrderLookup {
  const map: OrderLookup = new Map();
  for (const o of orders) {
    if (!o) continue;
    map.set(o.id, o);
    if (o.code) map.set(o.code, o);
  }
  return map;
}

export function linkedOrderOf(t: Thread, orders: OrderLookup): Order | undefined {
  return t.orderId ? orders.get(t.orderId) : undefined;
}

function isInOrderQueue(t: Thread, order: Order | undefined): boolean {
  if (t.status !== "open" || isClosedThread(t) || !isDigitalOrderThread(t) || !order) return false;
  return !ADMIN_FINISHED_ORDER_STATUSES.includes(order.status);
}

function isOpenTicket(t: Thread, order: Order | undefined): boolean {
  if (t.status !== "open" || isClosedThread(t)) return false;
  return !isDigitalOrderThread(t) || order?.status === "delivery_issue";
}

export function matchesFilter(t: Thread, order: Order | undefined, filter: InboxFilter): boolean {
  switch (filter) {
    case "waiting_me":
    case "needs_reply":
      return waitsForAdmin(t);
    case "order_queue":
    case "digital_queue":
    case "queue":
      return isInOrderQueue(t, order);
    case "open_all":
    case "active_chats":
      return !isClosedThread(t);
    case "closed_tickets":
      return isClosedThread(t);
    case "open_tickets":
    case "active_tickets":
      return isOpenTicket(t, order);
    case "waiting_user":
      return !isClosedThread(t) && t.mode === "WAITING_FOR_USER";
    case "waiting_admin":
      return t.mode === "WAITING_FOR_ADMIN";
    case "escalated":
      return !isClosedThread(t) && t.mode === "ESCALATED";
    case "order_preparation":
      return t.mode === "ORDER_PREPARATION";
    case "active_orders":
      return isDigitalOrderThread(t) && Boolean(order) && isInOrderQueue(t, order);
    case "completed_orders":
      return isDigitalOrderThread(t) && order?.status === "completed";
    case "other_chats":
      return isClosedThread(t) || (isDigitalOrderThread(t) && order?.status === "completed");
    /* Review submissions are not conversations; the panel lists them. */
    case "pending_reviews":
      return false;
    case "all":
    default:
      return true;
  }
}

const time = (iso: string | undefined | null): number => {
  if (!iso) return Number.NaN;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : Number.NaN;
};

/**
 * Since when the customer has been waiting for the shop.
 *
 * There is no "first unanswered message" on a thread, so this takes the
 * earliest moment the thread records after the shop last wrote: the request
 * for a person, the queue entry, the customer's last message. With no reply
 * from the shop yet, that is simply the earliest of them.
 */
export function waitingSince(t: Thread): number {
  const lastAdmin = time(t.lastAdminMessageAt);
  const candidates = [t.escalatedAt, t.queueEnteredAt, t.lastUserMessageAt, t.lastMessageAt]
    .map(time)
    .filter((ms) => Number.isFinite(ms) && (!Number.isFinite(lastAdmin) || ms > lastAdmin));
  if (candidates.length) return Math.min(...candidates);
  const fallback = time(t.lastMessageAt);
  return Number.isFinite(fallback) ? fallback : time(t.createdAt);
}

/** The customer wrote after the shop last read the conversation. */
export function isUnreadForAdmin(t: Thread): boolean {
  const lastUser = time(t.lastUserMessageAt);
  if (!Number.isFinite(lastUser)) return false;
  const read = time(t.adminLastReadAt);
  return !Number.isFinite(read) || lastUser > read;
}

/** «٣ د», «١ س ٢٠ د», «٢ يوم» — short enough for a list row on a phone. */
export function formatWait(ms: number): string {
  if (!Number.isFinite(ms) || ms < 60_000) return "الآن";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} د`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const rest = mins % 60;
    return rest ? `${hours} س ${rest} د` : `${hours} س`;
  }
  return `${Math.floor(hours / 24)} يوم`;
}

/** How loud a wait is: under 5 minutes is fine, over 15 is late. */
export function waitLevel(ms: number): "ok" | "warn" | "late" {
  if (!Number.isFinite(ms) || ms < 5 * 60_000) return "ok";
  return ms < 15 * 60_000 ? "warn" : "late";
}

const digitsOnly = (text: string) =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");

/** Name, phone, order code, product, subject or the last message. */
export function matchesSearch(t: Thread, order: Order | undefined, query: string): boolean {
  const folded = foldArabic(query);
  if (!folded) return true;
  const haystack = foldArabic(
    [
      t.userName,
      t.subject,
      t.lastMessagePreview,
      t.orderId,
      order?.code,
      order?.userName,
      order?.address?.fullName,
      ...(order?.items ?? []).map((item) => orderItemTitleOf(item)),
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (folded.split(" ").every((word) => haystack.includes(word))) return true;

  /* A phone typed as 0770…, +964 770… or with Arabic digits finds the same one. */
  const queryDigits = digitsOnly(query).replace(/^0+/, "");
  if (queryDigits.length >= 4 && order?.address?.phone) {
    return digitsOnly(order.address.phone).includes(queryDigits);
  }
  return false;
}

function sortFor(filter: InboxFilter, list: Thread[]): Thread[] {
  if (filter === "order_queue" || filter === "digital_queue" || filter === "queue") {
    // Strict FIFO, snoozed customers at the very end.
    return [...list].sort((a, b) => {
      const aSnoozed = a.queueStatus === "snoozed";
      const bSnoozed = b.queueStatus === "snoozed";
      if (aSnoozed !== bSnoozed) return aSnoozed ? 1 : -1;
      const aTime = time(a.queueEnteredAt || a.escalatedAt || a.createdAt) || 0;
      const bTime = time(b.queueEnteredAt || b.escalatedAt || b.createdAt) || 0;
      return aTime - bTime;
    });
  }
  if (filter === "waiting_me" || filter === "needs_reply") {
    // Whoever has waited longest first.
    return [...list].sort((a, b) => (waitingSince(a) || 0) - (waitingSince(b) || 0));
  }
  // Everything else: the most recent conversation first.
  return [...list].sort(
    (a, b) =>
      (time(b.lastMessageAt || b.createdAt) || 0) - (time(a.lastMessageAt || a.createdAt) || 0),
  );
}

/**
 * The threads one tab shows, sorted the way that tab is worked.
 *
 * `keepId` is the conversation the admin has open: replying to it takes it off
 * «بانتظاري», and a row that vanished from under the cursor would make j/k
 * and the list jump. It stays until the admin moves on (a search still hides
 * it, because then the admin asked for something else).
 */
export function filterThreads(
  threads: readonly Thread[],
  orders: OrderLookup,
  filter: InboxFilter,
  search = "",
  keepId: string | null = null,
): Thread[] {
  const list = threads.filter((t) => {
    const order = linkedOrderOf(t, orders);
    const inTab = matchesFilter(t, order, filter) || (keepId !== null && t.id === keepId);
    return inTab && matchesSearch(t, order, search);
  });
  return sortFor(filter, list);
}

export function countFilters(
  threads: readonly Thread[],
  orders: OrderLookup,
): Partial<Record<InboxFilter, number>> {
  const counts: Partial<Record<InboxFilter, number>> = {};
  for (const id of KNOWN_FILTERS) counts[id] = 0;
  for (const t of threads) {
    const order = linkedOrderOf(t, orders);
    for (const id of KNOWN_FILTERS) {
      if (matchesFilter(t, order, id)) counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  return counts;
}

/** The conversation that has waited longest, other than the one just handled. */
export function nextWaitingThreadId(
  threads: readonly Thread[],
  orders: OrderLookup,
  excludeId: string | null,
): string | null {
  const waiting = filterThreads(
    threads.filter((t) => t.id !== excludeId),
    orders,
    "waiting_me",
  );
  return waiting[0]?.id ?? null;
}

/** The thread j / k (or ↓ / ↑) lands on. */
export function stepThread(
  list: readonly Thread[],
  currentId: string | null,
  step: 1 | -1,
): string | null {
  if (!list.length) return null;
  const index = currentId ? list.findIndex((t) => t.id === currentId) : -1;
  if (index === -1) return list[step === 1 ? 0 : list.length - 1]!.id;
  const next = Math.min(list.length - 1, Math.max(0, index + step));
  return list[next]!.id;
}

/**
 * The placeholders a ready reply may carry, filled from the conversation.
 * A missing value takes its placeholder away cleanly — «أهلاً {الاسم}» with no
 * name reads «أهلاً», not «أهلاً undefined».
 */
export const REPLY_VARIABLES = [
  { token: "{الاسم}", label: "اسم العميل" },
  { token: "{رقم_الطلب}", label: "رقم الطلب" },
] as const;

export function fillReplyTemplate(
  text: string,
  values: { name?: string | null; orderCode?: string | null },
): string {
  const firstName = (values.name || "").trim().split(/\s+/)[0] || "";
  const unnamed = !firstName || firstName === "عميل";
  const code = (values.orderCode || "").trim();
  return (
    text
      .replace(/\{الاسم\}/g, unnamed ? "" : firstName)
      // No «#»: in a right-to-left sentence it jumps to the far side of the code.
      .replace(/\{رقم_الطلب\}/g, code)
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+([،,.!؟?])/g, "$1")
      .replace(/^[ \t]+|[ \t]+$/gm, "")
  );
}
