/**
 * What the orders screen needs to know about an order, kept apart from the
 * screen so it can be read (and tested) on its own: which tab it sits in,
 * what the admin's next step on it is, what it costs line by line, and how
 * its history reads in Arabic.
 *
 * Nothing here moves money or changes an order — it only describes one. The
 * actions it names map one-to-one onto the server's existing ones
 * (`set_payment`, `set_status`, `cancel_order`, the DELETE), so the screen can
 * never send anything the old screen did not.
 */
import type { Tone } from "../kit";
import { GUARANTEE_WARNING_MS, type GuaranteeView } from "@/lib/delivery-guarantee";
import { isDigitalOrderKind } from "@/lib/delivery-kinds";
import type { Order, OrderStatus, PaymentStatus } from "@/lib/types";

/* ───────────────────────────── Tabs ───────────────────────────── */

export type OrderTab = "waiting" | "moving" | "issue" | "completed" | "cancelled" | "all";

/**
 * The tabs, waiting first. «تنتظرك» is the shell's own badge rule
 * (`orderNeedsAction`: pending or processing), so the number on the bottom
 * bar and the number on this tab are always the same number.
 */
export const ORDER_TABS: { value: OrderTab; label: string; statuses: OrderStatus[] | null }[] = [
  { value: "waiting", label: "تنتظرك", statuses: ["pending", "processing"] },
  {
    value: "moving",
    label: "قيد التسليم",
    statuses: ["delivering", "awaiting_customer_confirmation"],
  },
  { value: "issue", label: "مشكلة", statuses: ["delivery_issue"] },
  { value: "completed", label: "مكتملة", statuses: ["completed"] },
  { value: "cancelled", label: "ملغية", statuses: ["cancelled"] },
  { value: "all", label: "الكل", statuses: null },
];

export function inTab(order: Pick<Order, "status">, tab: OrderTab): boolean {
  const spec = ORDER_TABS.find((t) => t.value === tab);
  if (!spec || !spec.statuses) return true;
  return spec.statuses.includes(order.status);
}

export function tabCounts(orders: readonly Pick<Order, "status">[]): Record<OrderTab, number> {
  const counts = { waiting: 0, moving: 0, issue: 0, completed: 0, cancelled: 0, all: 0 };
  for (const order of orders) {
    counts.all += 1;
    for (const tab of ORDER_TABS) {
      if (tab.statuses?.includes(order.status)) counts[tab.value] += 1;
    }
  }
  return counts;
}

/* ─────────────────────────── Payment ─────────────────────────── */

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: Tone }> = {
  unpaid: { label: "بانتظار الدفع", tone: "warning" },
  review: { label: "إيصال للمراجعة", tone: "warning" },
  paid: { label: "مدفوع", tone: "success" },
  rejected: { label: "دفع مرفوض", tone: "danger" },
};

export function paymentStatus(order: Pick<Order, "paymentStatus" | "paymentMethod">): {
  label: string;
  tone: Tone;
} {
  /*
    A cash order is written `unpaid` on purpose — the money arrives with the
    courier. On its own `unpaid` reads as «chase this customer for a receipt»,
    so it is named for what it is.
  */
  if (order.paymentMethod === "cash_on_delivery" && order.paymentStatus === "unpaid") {
    return { label: "الدفع عند الاستلام", tone: "info" };
  }
  return (
    PAYMENT_STATUS[order.paymentStatus] ?? {
      label: String(order.paymentStatus || "—"),
      tone: "neutral",
    }
  );
}

/**
 * Where an open order stands against its 24 hours, for the list: how long is
 * left, and louder as it runs out. `null` when there is nothing to act on.
 */
export function guaranteeBadge(
  view: GuaranteeView | undefined,
): { label: string; tone: Tone } | null {
  if (!view) return null;
  if (view.state === "late") return { label: "تأخر عن 24 ساعة", tone: "danger" };
  if (view.state === "refunded_kept") return { label: "مجاني للزبون", tone: "info" };
  if (view.state !== "running") return null;
  const minutes = Math.floor(view.remainingMs / 60_000);
  const left = minutes >= 60 ? `${Math.floor(minutes / 60)} س` : `${minutes} د`;
  return {
    label: `باقي ${left}`,
    tone: view.remainingMs <= GUARANTEE_WARNING_MS ? "warning" : "neutral",
  };
}

export const PAYMENT_FILTERS: { id: string; label: string }[] = [
  { id: "unpaid", label: "بانتظار الدفع" },
  { id: "review", label: "إيصال للمراجعة" },
  { id: "paid", label: "مدفوع" },
  { id: "rejected", label: "مرفوض" },
  { id: "cod", label: "الدفع عند الاستلام" },
];

export function matchesPayment(
  order: Pick<Order, "paymentStatus" | "paymentMethod">,
  filter: string | undefined,
): boolean {
  if (!filter) return true;
  if (filter === "cod") return order.paymentMethod === "cash_on_delivery";
  return order.paymentStatus === filter;
}

/* ─────────────────────────── Search ─────────────────────────── */

/** Digits only, so «0770 123 4567», «+964 770…» and «07701234567» all meet. */
const digits = (value: unknown) => String(value ?? "").replace(/\D+/g, "");

export function orderPhone(order: Pick<Order, "address">): string {
  return String(order.address?.phone ?? "").trim();
}

/** By code, customer name, phone, member id or a product's title. */
export function matchesSearch(order: Order, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const text = [
    order.code,
    order.id,
    order.userName,
    order.userId,
    order.address?.fullName,
    ...(order.items ?? []).map((item) => item?.title),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (text.includes(q.replace(/^#/, ""))) return true;
  const qDigits = digits(q);
  if (qDigits.length >= 4) {
    const phone = digits(orderPhone(order));
    /* «0770…» and «964770…» are the same number. */
    const local = qDigits.replace(/^964/, "").replace(/^0/, "");
    if (phone && local && phone.includes(local)) return true;
  }
  return false;
}

/* ─────────────────────────── Next step ─────────────────────────── */

export type NextAction =
  | { kind: "payment"; label: string; paymentStatus: PaymentStatus }
  | { kind: "status"; label: string; status: OrderStatus }
  | { kind: "chat"; label: string };

export function hasDigitalLines(order: Pick<Order, "items">): boolean {
  return (order.items ?? []).some((item) => isDigitalOrderKind(item?.kind));
}

/**
 * The one thing the admin most likely does next with this order — the button
 * on its card. `null` when nothing is the admin's to do (done, cancelled, or
 * waiting on the customer).
 *
 * Digital lines are handed over from the chat's delivery tool, which is also
 * the only door that completes such an order (the server refuses `completed`
 * for them), so their step is the chat.
 */
export function nextAction(order: Order): NextAction | null {
  const status = order.status;
  if (status === "cancelled" || status === "completed") return null;

  const cash = order.paymentMethod === "cash_on_delivery";
  if (order.paymentStatus === "review" || (order.paymentStatus === "unpaid" && !cash)) {
    if (status === "pending") {
      return { kind: "payment", label: "تأكيد الدفع", paymentStatus: "paid" };
    }
  }
  if (order.paymentStatus === "rejected") return { kind: "chat", label: "مراسلة الزبون" };
  if (status === "delivery_issue") return { kind: "chat", label: "حل المشكلة" };

  if (hasDigitalLines(order)) {
    if (status === "awaiting_customer_confirmation") return null;
    return { kind: "chat", label: "التسليم في المحادثة" };
  }

  switch (status) {
    case "pending":
      return { kind: "status", label: "بدء التجهيز", status: "processing" };
    case "processing":
      return { kind: "status", label: "أُرسل للتوصيل", status: "delivering" };
    case "delivering":
    case "awaiting_customer_confirmation":
      return { kind: "status", label: "تم التسليم", status: "completed" };
    default:
      return null;
  }
}

/** Order states the admin may set by hand. `cancelled` has its own door (it refunds). */
export const SETTABLE_STATUSES: OrderStatus[] = [
  "pending",
  "processing",
  "delivering",
  "awaiting_customer_confirmation",
  "delivery_issue",
  "completed",
];

/** The server refuses to delete a paid order that is still live. */
export function canDelete(order: Pick<Order, "status" | "paymentStatus">): boolean {
  if (order.status === "cancelled") return true;
  return order.status === "completed" && order.paymentStatus !== "paid";
}

/* ─────────────────────────── Money ─────────────────────────── */

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The order's own figures, for showing — goods, discount, delivery, total.
 * Delivery is what the total exceeds the discounted goods by (checkout builds
 * `total` as goods − discount + delivery), never below zero.
 */
export function orderAmounts(order: Pick<Order, "items" | "discountAmount" | "total">) {
  const goods = (order.items ?? []).reduce(
    (sum, item) => sum + num(item?.unitPrice) * Math.max(1, Math.floor(num(item?.quantity) || 1)),
    0,
  );
  const discount = Math.max(0, num(order.discountAmount));
  const total = num(order.total);
  const delivery = Math.max(0, total - Math.max(0, goods - discount));
  return { goods, discount, delivery, total };
}

export function itemCount(order: Pick<Order, "items">): number {
  return (order.items ?? []).reduce(
    (sum, item) => sum + Math.max(1, Math.floor(num(item?.quantity) || 1)),
    0,
  );
}

/* ─────────────────────────── History ─────────────────────────── */

const EVENT_LABELS: Record<string, string> = {
  order_created: "أُنشئ الطلب",
  set_status: "تغيّرت الحالة",
  status_changed: "تغيّرت الحالة",
  set_payment: "تغيّرت حالة الدفع",
  cancel_order: "أُلغي الطلب",
  complete_order: "اكتمل الطلب",
  order_completed: "اكتمل الطلب",
  order_auto_completed: "اكتمل الطلب تلقائياً",
  complete_digital_and_next: "اكتمل التسليم الرقمي",
  complete_digital_manual: "أُكمل يدوياً",
  delivery_completed: "اكتمل التسليم",
  send_credentials: "أُرسلت بيانات الحساب",
  send_delivery_credentials: "أُرسلت بيانات الحساب",
  delivery_credentials_sent: "أُرسلت بيانات الحساب",
  direct_send_credentials: "أُرسلت بيانات الحساب",
  send_verification_code: "أُرسل رمز التحقق",
  send_delivery_otp: "أُرسل رمز التحقق",
  delivery_otp_sent: "أُرسل رمز التحقق",
  send_delivery_code: "أُرسل الكود",
  delivery_code_sent: "أُرسل الكود",
  send_instructions: "أُرسلت التعليمات",
  mark_logged_in: "سجّل الزبون الدخول",
  delivery_proof_received: "وصل إثبات الدخول",
  mark_shipped: "شُحن",
  mark_delivered: "سُلِّم",
  delivery_issue: "فُتحت مشكلة تسليم",
  delivery_issue_opened: "فُتحت مشكلة تسليم",
  delivery_issue_resolved: "حُلّ بلاغ التسليم",
  send_discount: "أُرسل كود خصم",
  telegram_admin_new_order: "وصل إشعار تيليجرام",
  digital_order_card: "أُرسلت بطاقة الطلب",
};

export function eventLabel(type: unknown): string {
  return EVENT_LABELS[String(type ?? "")] ?? "تحديث";
}

/** Days left before the server's cleanup removes a cancelled order (it keeps them 7 days). */
export function autoDeleteNotice(order: Order, now = Date.now()): string | null {
  if (order.status !== "cancelled") return null;
  const at = Date.parse(order.cancelledAt || order.updatedAt || order.createdAt);
  if (Number.isNaN(at)) return null;
  const remaining = Math.max(0, Math.ceil(7 - (now - at) / 86_400_000));
  if (remaining > 2) return `يُحذف نهائياً بعد ${remaining} أيام`;
  if (remaining === 2) return "يُحذف نهائياً بعد يومين";
  if (remaining === 1) return "يُحذف نهائياً خلال 24 ساعة";
  return "يُحذف نهائياً خلال ساعات";
}

export const createdAtOf = (order: Pick<Order, "createdAt">) => {
  const at = Date.parse(String(order.createdAt ?? ""));
  return Number.isNaN(at) ? 0 : at;
};
