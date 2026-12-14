/**
 * «مشترياتي» — the member's purchased items, one card per order line.
 *
 * The orders page answers "what is happening with my order"; this answers
 * "what did I buy, and where is my account for it". A member looking for the
 * game they bought months ago used to open every order chat in turn to find
 * it. Here every line of every order is flattened into one list that can be
 * searched by title or order code and filtered by what is still on its way.
 *
 * No server imports: the server builds `PurchaseItem`s with the same rules the
 * screen filters with, and both are tested without a database.
 *
 * What a `PurchaseItem` deliberately does NOT carry: an account user, a
 * password, a code, a PIN. The list says only whether delivered account data
 * exists (`hasAccountData`); the sheet asks for it on demand, one line at a
 * time, through `POST /api/my-purchases` (see `purchases.server.ts`).
 */
import { isPhysicalKind } from "./coupons";
import type { Order, OrderItem, OrderStatus, PaymentStatus } from "./types";

/** What kind of thing was bought, in the words the shop uses for it. */
export type PurchaseKind =
  "account" | "code" | "bundle" | "preorder" | "hardware" | "accessory" | "physical" | "used";

/** Where one line is in its hand-over. */
export type PurchaseDelivery =
  "waiting" | "partial" | "shipping" | "delivered" | "problem" | "cancelled";

export interface PurchaseItem {
  /** `orderId:itemId` — unique across the list. */
  key: string;
  orderId: string;
  orderCode: string;
  orderItemId: string;
  productId: string;
  /** The title the member bought, as written on the order. */
  title: string;
  /** The catalogue's English title, when the product still exists. */
  titleEn?: string;
  image?: string;
  kind: PurchaseKind;
  /** True for lines that are handed over rather than shipped. */
  digital: boolean;
  /** "Switch", "Switch 2", … when known. */
  platform?: string;
  /** The edition / option the member picked. */
  option?: string;
  quantity: number;
  unitPrice: number;
  currency: string;
  orderTotal: number;
  orderedAt: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  cashOnDelivery: boolean;
  delivery: PurchaseDelivery;
  /** Slots handed over / slots expected, for a line delivered in parts. */
  deliveredCount: number;
  expectedCount: number;
  /** Delivered account data (an account, a code) exists for this line. */
  hasAccountData: boolean;
  isGift: boolean;
  /** Where «شراء مرة أخرى» goes: the product, or the bundle. */
  productPath: "product" | "bundle";
}

export interface PurchasesPage {
  items: PurchaseItem[];
  /** Pass back as `before` for the next page; null on the last one. */
  nextCursor: string | null;
}

/* ------------------------------------------------------------------ kinds */

const CODE_KINDS = new Set(["digital_code", "code", "gift_card"]);

export function purchaseKindOf(raw: unknown): PurchaseKind {
  const kind = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (CODE_KINDS.has(kind)) return "code";
  if (kind === "bundle") return "bundle";
  if (kind === "preorder") return "preorder";
  if (kind === "hardware" || kind === "device") return "hardware";
  if (kind === "accessory") return "accessory";
  if (kind === "used") return "used";
  if (kind === "physical" || kind === "collectible") return "physical";
  // account, offline_account, online_account, the importer's "game", or none.
  return "account";
}

/** The kind's label. Arabic is the key; the screen passes it through tr(). */
export const PURCHASE_KIND_LABEL: Record<PurchaseKind, string> = {
  account: "حساب رقمي",
  code: "كود رقمي",
  bundle: "باقة ألعاب",
  preorder: "طلب مسبق",
  hardware: "جهاز",
  accessory: "إكسسوار",
  physical: "نسخة فعلية",
  used: "مستعمل",
};

/** "Switch", "Switch 2" or both, from whatever the order or catalogue stored. */
export function platformLabel(raw: unknown): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  const lower = value.toLowerCase().replace(/[\s_-]+/g, "");
  if (lower === "both" || lower === "switch,switch2" || lower === "switch/switch2") {
    return "Switch · Switch 2";
  }
  if (lower === "switch2" || lower === "ns2" || lower === "nintendoswitch2") return "Switch 2";
  if (lower === "switch" || lower === "ns" || lower === "nintendoswitch") return "Switch";
  return value.length > 18 ? value.slice(0, 18) : value;
}

/* --------------------------------------------------------------- delivery */

/** Statuses of an `order_delivery_items` row once the member has it in hand. */
const DELIVERED_ROW = new Set(["sent", "proof_received", "otp_sent", "completed"]);

export interface DeliveryRowLite {
  orderItemId: string | null;
  deliveryItemId: string;
  status: string;
}

export interface OpenIssueLite {
  /** The slot the member reported, or null for the order as a whole. */
  deliveryItemId: string | null;
}

/**
 * One line's hand-over state, from the canonical delivery rows when the order
 * has them and from the order document when it predates them.
 */
export function lineDelivery(
  order: Pick<Order, "status" | "deliveryIssueOpenedAt">,
  item: Pick<
    OrderItem,
    "id" | "kind" | "quantity" | "credsSentAt" | "completedAt" | "shippedAt" | "deliveredAt"
  >,
  rows: DeliveryRowLite[],
  issues: OpenIssueLite[],
): { delivery: PurchaseDelivery; delivered: number; expected: number; hasAccountData: boolean } {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
  if (order.status === "cancelled") {
    return { delivery: "cancelled", delivered: 0, expected: quantity, hasAccountData: false };
  }

  if (isPhysicalKind(item.kind)) {
    const delivered = Boolean(item.deliveredAt) || order.status === "completed";
    return {
      delivery: delivered
        ? "delivered"
        : item.shippedAt || order.status === "delivering"
          ? "shipping"
          : "waiting",
      delivered: delivered ? quantity : 0,
      expected: quantity,
      hasAccountData: false,
    };
  }

  const mine = rows.filter((row) => row.orderItemId === item.id);
  const slotIds = new Set(mine.map((row) => row.deliveryItemId));
  const problem = issues.some(
    (issue) => issue.deliveryItemId === null || slotIds.has(issue.deliveryItemId),
  );
  const deliveredRows = mine.filter((row) => DELIVERED_ROW.has(row.status)).length;

  if (mine.length > 0) {
    // One slot per copy bought (`ensureOrderDeliveryRecords`); a slot not yet created is still owed.
    const expected = Math.max(mine.length, quantity);
    const delivery: PurchaseDelivery = problem
      ? "problem"
      : deliveredRows >= expected
        ? "delivered"
        : deliveredRows > 0
          ? "partial"
          : "waiting";
    return { delivery, delivered: deliveredRows, expected, hasAccountData: deliveredRows > 0 };
  }

  // An order from before the delivery table: the order document is the record.
  const legacyDelivered =
    Boolean(item.credsSentAt) ||
    Boolean(item.completedAt) ||
    order.status === "completed" ||
    order.status === "awaiting_customer_confirmation";
  const delivery: PurchaseDelivery =
    problem || order.status === "delivery_issue"
      ? "problem"
      : legacyDelivered
        ? "delivered"
        : "waiting";
  return {
    delivery,
    delivered: legacyDelivered ? quantity : 0,
    expected: quantity,
    hasAccountData: Boolean(item.credsSentAt) || legacyDelivered,
  };
}

/* ------------------------------------------------------------- flattening */

export interface CatalogueLite {
  titleEn?: string;
  platform?: string;
  image?: string;
}

/** Every line of one order as `PurchaseItem`s. */
export function purchaseItemsOf(
  order: Order,
  rows: DeliveryRowLite[],
  issues: OpenIssueLite[],
  catalogue: Map<string, CatalogueLite>,
): PurchaseItem[] {
  const items = Array.isArray(order.items) ? order.items : [];
  return items
    .filter((item) => item && item.id && String(item.title ?? "").trim())
    .map((item) => {
      const productId = String(item.productId ?? "");
      const product = catalogue.get(productId);
      const state = lineDelivery(order, item, rows, issues);
      const kind = purchaseKindOf(item.kind);
      const option =
        String(item.meta?.optionName ?? "").trim() ||
        String(
          (item.meta as Record<string, unknown> | undefined)?.["bundleOptionName"] ?? "",
        ).trim() ||
        String(item.edition ?? "").trim();
      const platform = platformLabel(item.meta?.platform) ?? platformLabel(product?.platform);
      const image = String(item.image ?? "").trim() || product?.image || "";
      return {
        key: `${order.id}:${item.id}`,
        orderId: order.id,
        orderCode: String(order.code ?? ""),
        orderItemId: item.id,
        productId,
        title: String(item.title).trim(),
        ...(product?.titleEn ? { titleEn: product.titleEn } : {}),
        ...(image ? { image } : {}),
        kind,
        digital: !isPhysicalKind(item.kind),
        ...(platform ? { platform } : {}),
        ...(option ? { option } : {}),
        quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
        unitPrice: Number(item.unitPrice) || 0,
        currency: String(order.currency || "IQD"),
        orderTotal: Number(order.total) || 0,
        orderedAt: String(order.createdAt ?? ""),
        orderStatus: order.status,
        paymentStatus: order.paymentStatus,
        cashOnDelivery: order.paymentMethod === "cash_on_delivery",
        delivery: state.delivery,
        deliveredCount: state.delivered,
        expectedCount: state.expected,
        hasAccountData: state.hasAccountData,
        isGift: Boolean(order.isGift),
        productPath: kind === "bundle" ? "bundle" : "product",
      } satisfies PurchaseItem;
    });
}

/* ---------------------------------------------------------- what it shows */

export type ChipTone = "green" | "blue" | "amber" | "red" | "gray";

/**
 * The one status a card shows. A delivered account is «تم التسليم» even on an
 * order whose payment is still being checked; anything not yet delivered on an
 * unpaid order is waiting for the payment, not for the shop.
 */
export function purchaseChip(item: PurchaseItem): { label: string; tone: ChipTone } {
  if (item.delivery === "cancelled") return { label: "ملغي", tone: "gray" };
  if (item.delivery === "problem") return { label: "توجد مشكلة", tone: "red" };
  if (item.delivery === "delivered") return { label: "تم التسليم", tone: "green" };
  if (!item.cashOnDelivery && item.paymentStatus === "unpaid") {
    return { label: "بانتظار الدفع", tone: "amber" };
  }
  if (item.paymentStatus === "review") return { label: "الدفع قيد المراجعة", tone: "amber" };
  if (item.paymentStatus === "rejected") return { label: "الدفع مرفوض", tone: "red" };
  if (item.delivery === "partial") return { label: "تم تسليم جزء", tone: "blue" };
  if (item.delivery === "shipping") return { label: "قيد الشحن", tone: "blue" };
  return { label: "قيد التجهيز", tone: "blue" };
}

/** Still on its way: not delivered, not cancelled. */
export function isStillComing(item: PurchaseItem): boolean {
  return item.delivery !== "delivered" && item.delivery !== "cancelled";
}

export type PurchaseFilter = "all" | "digital" | "physical" | "waiting";

export const PURCHASE_FILTERS: { id: PurchaseFilter; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "digital", label: "رقمي" },
  { id: "physical", label: "فعلي" },
  { id: "waiting", label: "بانتظار التسليم" },
];

/** Lower-case, no Arabic diacritics, one spelling of alef/yaa/taa marbuta. */
export function foldSearch(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function matchesQuery(item: PurchaseItem, query: string): boolean {
  const q = foldSearch(query);
  if (!q) return true;
  const haystack = foldSearch(
    [item.title, item.titleEn, item.orderCode, item.platform, item.option]
      .filter(Boolean)
      .join(" "),
  );
  // Every word typed appears somewhere: «زيلدا 2024» finds the order of that year's Zelda.
  return q.split(" ").every((word) => haystack.includes(word));
}

/** The list the screen shows: filtered, searched, newest first. */
export function filterPurchases(
  items: PurchaseItem[],
  options: { query?: string; filter?: PurchaseFilter },
): PurchaseItem[] {
  const filter = options.filter ?? "all";
  return items
    .filter((item) => {
      if (filter === "digital" && !item.digital) return false;
      if (filter === "physical" && item.digital) return false;
      if (filter === "waiting" && !isStillComing(item)) return false;
      return matchesQuery(item, options.query ?? "");
    })
    .sort((a, b) => (a.orderedAt < b.orderedAt ? 1 : a.orderedAt > b.orderedAt ? -1 : 0));
}

/* ---------------------------------------------------------------- cursor */

/** `created_at~id` of the last order on a page: the next page starts after it. */
export function encodePurchaseCursor(createdAt: string, orderId: string): string {
  return `${createdAt}~${orderId}`;
}

export function decodePurchaseCursor(
  raw: string | null | undefined,
): { createdAt: string; orderId: string } | null {
  const value = String(raw ?? "").trim();
  const at = value.lastIndexOf("~");
  if (at <= 0 || at === value.length - 1 || value.length > 200) return null;
  return { createdAt: value.slice(0, at), orderId: value.slice(at + 1) };
}

/* ----------------------------------------------------------- account data */

/** One hand-over of account data for a line, as the sheet shows it. */
export interface PurchaseAccountCard {
  id: string;
  sentAt: string;
  title?: string;
  /** The sign-in name (an email or a username). */
  accountUser?: string;
  password?: string;
  /** An eShop / gift card code. */
  code?: string;
  pin?: string;
  /** A password exists but was stored encrypted and is shown only in the chat. */
  protectedPassword?: boolean;
}

export interface PurchaseAccountResponse {
  cards: PurchaseAccountCard[];
  /**
   * An account handed over before the chat cards existed: the user name is
   * here, the password is revealed through `/api/reveal-password`.
   */
  legacy?: { accountUser: string; passwordAvailable: boolean };
}
