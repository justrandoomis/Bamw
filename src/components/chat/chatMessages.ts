/**
 * The member's conversation, as plain data.
 *
 * Everything here is free of React so the rules the chat screen leans on —
 * how a fresh page of messages is folded into the one on screen, which chip
 * means "a person, please", what the order card may say about money — can be
 * checked on their own, without a browser.
 */
import type { ChatMessage, Order, Thread } from "@/lib/types";

export type MessageStatus = "sending" | "sent" | "failed";

export type DisplayMessage = {
  id: string;
  clientMessageId?: string;
  sender: "ai" | "user";
  text: string;
  type?:
    | "text"
    | "product"
    | "location"
    | "wallet"
    | "order"
    | "image"
    | "audio"
    | "account_card"
    | "digital_order_card"
    | "review_request"
    | "review_submitted"
    | "order_completed";
  payload?: Record<string, unknown>;
  createdAt?: string;
  status?: MessageStatus;
  uploadProgress?: number;
  /**
   * Why a send failed, in the member's language.
   *
   * The server answers with a precise reason — the format cannot be converted,
   * the hourly upload limit is spent, storage did not confirm the write — and
   * the catch used to discard all of it. A dropped packet and an unsupported
   * photo then looked identical, and the only report a member could make was
   * "sending the image fails".
   */
  failureReason?: string;
  /** Drawn by this page only (an out-of-hours notice); the server never stored it. */
  localOnly?: boolean;
  /**
   * Who really wrote it. `sender` only knows "the member" and "not the
   * member", which drew the assistant, a person on the team and the system's
   * own notes as the same grey bubble.
   */
  senderRole?: ChatMessage["senderRole"];
  /** The team member's name, or «الدعم الآلي» for the assistant. */
  senderName?: string;
  /** The stored kind (`login_proof`, `system`, …), kept for the rules that read it. */
  kind?: string;
};

/* ------------------------------------------------------------------------ */
/* Folding a fresh page into the conversation on screen                      */
/* ------------------------------------------------------------------------ */

const timeOf = (message: DisplayMessage): number => {
  const t = message.createdAt ? Date.parse(message.createdAt) : NaN;
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
};

/**
 * Folds the newest page from the server into what is on screen.
 *
 * A live stream that dropped for a minute — a phone locking, a lift, a tunnel —
 * delivered nothing for that minute, and nothing ever asked for it again: the
 * reply the member was waiting for simply was not there until they reloaded.
 * Re-reading the newest page and merging by id is what closes the gap.
 *
 * - A message already shown is replaced by the server's copy (same id).
 * - The member's own optimistic bubble is replaced by the stored copy that
 *   carries its `clientMessageId`, so it does not appear twice.
 * - A message never seen is put where its time says it belongs.
 * - Nothing on screen is removed: older pages loaded by scrolling up, and a
 *   failed message waiting for its retry, stay where they are.
 *
 * Returns `previous` itself when nothing changed, so a state setter can skip
 * the re-render.
 */
export function mergeNewestPage(
  previous: readonly DisplayMessage[],
  incoming: readonly DisplayMessage[],
): DisplayMessage[] {
  if (!incoming.length) return previous as DisplayMessage[];
  const result = [...previous];
  let changed = false;
  const fresh: DisplayMessage[] = [];

  for (const message of incoming) {
    const byId = result.findIndex((m) => m.id === message.id);
    if (byId !== -1) {
      const current = result[byId]!;
      // A bubble the member is still uploading keeps its own progress.
      if (current.status === "sending") continue;
      if (!sameMessage(current, message)) {
        result[byId] = {
          ...message,
          ...(current.clientMessageId ? { clientMessageId: current.clientMessageId } : {}),
        };
        changed = true;
      }
      continue;
    }
    const byClientId = message.clientMessageId
      ? result.findIndex(
          (m) => m.clientMessageId === message.clientMessageId || m.id === message.clientMessageId,
        )
      : -1;
    if (byClientId !== -1) {
      result[byClientId] = { ...message, status: "sent" };
      changed = true;
      continue;
    }
    fresh.push(message);
  }

  fresh.sort((a, b) => timeOf(a) - timeOf(b));
  for (const message of fresh) {
    const t = timeOf(message);
    const at = result.findIndex((m) => timeOf(m) > t);
    if (at === -1) result.push(message);
    else result.splice(at, 0, message);
    changed = true;
  }

  return changed ? result : (previous as DisplayMessage[]);
}

function sameMessage(a: DisplayMessage, b: DisplayMessage): boolean {
  return (
    a.text === b.text &&
    a.type === b.type &&
    a.status === b.status &&
    a.senderRole === b.senderRole &&
    JSON.stringify(a.payload ?? null) === JSON.stringify(b.payload ?? null)
  );
}

/** Appends one message unless a bubble with its id (or its client id) is already shown. */
export function appendUnique(previous: DisplayMessage[], message: DisplayMessage): DisplayMessage[] {
  const present = previous.some(
    (m) =>
      m.id === message.id ||
      (message.clientMessageId !== undefined && m.clientMessageId === message.clientMessageId),
  );
  return present ? previous : [...previous, message];
}

/** The newest time among messages the server has confirmed. */
export function newestConfirmedAt(messages: readonly DisplayMessage[]): number {
  let newest = 0;
  for (const message of messages) {
    if (message.status === "sending" || message.status === "failed") continue;
    const t = message.createdAt ? Date.parse(message.createdAt) : NaN;
    if (Number.isFinite(t) && t > newest) newest = t;
  }
  return newest;
}

/**
 * One bubble per stored message.
 *
 * The live stream and the send's own answer can both bring the member's
 * message, and an idempotent retry is answered with the copy already on
 * screen; swapping the pending bubble for it then left two. The first one
 * stays, in its place.
 */
export function uniqueById(messages: DisplayMessage[]): DisplayMessage[] {
  const seen = new Set<string>();
  let dropped = false;
  const kept = messages.filter((message) => {
    if (seen.has(message.id)) {
      dropped = true;
      return false;
    }
    seen.add(message.id);
    return true;
  });
  return dropped ? kept : messages;
}

/**
 * Where to ask the server to continue from: `<createdAt>,<id>` of the newest
 * message it stored that this screen holds.
 *
 * A pending or failed bubble, a card drawn out of a reply and a notice this
 * page made itself were never stored under their ids, so none of them can be
 * the cursor — the server would skip what came after its own copy.
 */
export function newestCursor(messages: readonly DisplayMessage[]): string | null {
  let best: DisplayMessage | null = null;
  let bestAt = -Infinity;
  for (const message of messages) {
    if (message.status === "sending" || message.status === "failed") continue;
    if (message.localOnly || message.id.includes("-card-") || !message.createdAt) continue;
    const t = Date.parse(message.createdAt);
    if (!Number.isFinite(t)) continue;
    if (t > bestAt || (t === bestAt && best !== null && message.id > best.id)) {
      best = message;
      bestAt = t;
    }
  }
  return best ? `${best.createdAt},${best.id}` : null;
}

/**
 * Whether the thread list knows of a message this screen has not got.
 *
 * The thread list is already polled every few seconds for the history drawer,
 * so comparing its `lastMessageAt` with the newest message on screen is a
 * missed-message check that costs no extra request at all — the backstop for
 * a live stream that looks connected but has stopped delivering.
 */
export function threadIsAhead(
  lastMessageAt: string | undefined,
  messages: readonly DisplayMessage[],
): boolean {
  if (!lastMessageAt) return false;
  const serverAt = Date.parse(lastMessageAt);
  if (!Number.isFinite(serverAt)) return false;
  const newest = newestConfirmedAt(messages);
  // A second of slack: the thread row and the message row are stamped apart.
  return newest > 0 && serverAt - newest > 1000;
}

/* ------------------------------------------------------------------------ */
/* Chips and requests for a person                                           */
/* ------------------------------------------------------------------------ */

/**
 * Every way a chip or a typed message asks for a person.
 *
 * The chips say it four ways — «التحدث مع موظف», «التحدث مع الإدارة»,
 * «التحدث مع المشرف», «التواصل مع المشرف» — and only two were recognised, so
 * «👤 التحدث مع موظف» went out as text, the assistant answered it with the
 * same chip, and the member went round in a circle.
 */
const STAFF_REQUEST = /موظف|الإدارة|الادارة|المشرف|الدعم البشري|تحدث مع الدعم/;
const STAFF_REQUEST_LATIN =
  /^(talk to (support|admin|a person|staff)|live support|human support|destekle görüş|bi piştgiriyê re biaxive)$/i;

export function asksForPerson(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  // A long message that merely mentions «المشرف» is a message, not a request.
  if (value.length > 40) return false;
  return STAFF_REQUEST.test(value) || STAFF_REQUEST_LATIN.test(value);
}

/** The chip offered when the assistant says it is handing over. */
export const SUPPORT_CHIP = "👤 التحدث مع موظف";

/**
 * The assistant's own chips for its last reply, with a way to a person when it
 * said it would hand over.
 */
export function botChips(body: Record<string, unknown> | undefined): string[] {
  if (!body) return [];
  const raw = Array.isArray(body["suggestions"]) ? body["suggestions"] : [];
  const chips = raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
  if (body["escalate"] === true && !chips.some(asksForPerson)) chips.push(SUPPORT_CHIP);
  return chips.slice(0, 6);
}

/** Whether a message's payload is the "the team is away" notice, in either spelling. */
export function isOfflineNotice(payload: Record<string, unknown> | undefined): boolean {
  if (!payload) return false;
  return Boolean(
    payload["isOfflineNotice"] ||
    payload["offlineNotice"] ||
    payload["action"] === "switch_to_automated_support",
  );
}

/* ------------------------------------------------------------------------ */
/* Cards the assistant attaches                                              */
/* ------------------------------------------------------------------------ */

/**
 * The product and picture cards an assistant reply carries, as bubbles.
 *
 * The server has always put them in `body.cards`; only the guest path drew
 * them, so a signed-in member was told «هذه اللعبة متوفرة» with nothing to tap.
 */
export function cardBubbles(
  messageId: string,
  body: Record<string, unknown> | undefined,
  createdAt?: string,
): DisplayMessage[] {
  const cards = Array.isArray(body?.["cards"]) ? (body!["cards"] as unknown[]) : [];
  const bubbles: DisplayMessage[] = [];
  cards.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const card = raw as Record<string, unknown>;
    const id = `${messageId}-card-${index}`;
    const text = typeof card["text"] === "string" ? card["text"] : "";
    if (card["kind"] === "product" && card["id"]) {
      bubbles.push({
        id,
        sender: "ai",
        senderRole: "assistant",
        text,
        type: "product",
        payload: {
          id: String(card["id"]),
          name: typeof card["name"] === "string" ? card["name"] : "",
          image: typeof card["image"] === "string" ? card["image"] : "",
        },
        ...(createdAt ? { createdAt } : {}),
        status: "sent",
      });
    } else if (card["kind"] === "image" && typeof card["url"] === "string") {
      bubbles.push({
        id,
        sender: "ai",
        senderRole: "assistant",
        text,
        type: "image",
        payload: { imageUrl: card["url"] },
        ...(createdAt ? { createdAt } : {}),
        status: "sent",
      });
    }
  });
  return bubbles;
}

/* ------------------------------------------------------------------------ */
/* Money words on the order card                                             */
/* ------------------------------------------------------------------------ */

export type PaymentSummary = {
  /** «محفظة بنانا», «الدفع عند الاستلام», or null when it is not known. */
  method: string | null;
  /** The state of the payment in words, or null when it is not known. */
  status: string | null;
  tone: "paid" | "waiting" | "problem" | "unknown";
  /** True only when the money has actually been taken. */
  isPaid: boolean;
};

/**
 * What the order card and the invoice may say about payment.
 *
 * Both said «مدفوع من المحفظة» for every order, so a cash-on-delivery order
 * nobody had paid for yet, and a transfer still under review, were shown as
 * settled from the wallet. Only the order's own fields are read; when there is
 * no order to read, nothing is claimed.
 */
export function paymentSummary(
  order: Pick<Order, "paymentMethod" | "paymentStatus"> | null | undefined,
  locale: "ar" | "en" = "ar",
  fallbackStatus?: string,
): PaymentSummary {
  const ar = locale === "ar";
  const status = order?.paymentStatus ?? (fallbackStatus || undefined);
  /*
    An order with no method recorded predates the choice, and every one of
    those was a wallet order (see `Order.paymentMethod`). With no order at all
    there is nothing to say.
  */
  const method = order ? (order.paymentMethod ?? "wallet") : undefined;
  const methodLabel =
    method === "cash_on_delivery"
      ? ar
        ? "الدفع عند الاستلام"
        : "Cash on delivery"
      : method === "wallet"
        ? ar
          ? "محفظة بنانا"
          : "Banana wallet"
        : null;

  switch (status) {
    case "paid":
      return {
        method: methodLabel,
        status:
          method === "cash_on_delivery"
            ? ar
              ? "مدفوع عند الاستلام"
              : "Paid on delivery"
            : method === "wallet"
              ? ar
                ? "مدفوع من المحفظة"
                : "Paid from wallet"
              : ar
                ? "مدفوع"
                : "Paid",
        tone: "paid",
        isPaid: true,
      };
    case "review":
      return {
        method: methodLabel,
        status: ar ? "الدفع قيد المراجعة" : "Payment under review",
        tone: "waiting",
        isPaid: false,
      };
    case "unpaid":
      return {
        method: methodLabel,
        status:
          method === "cash_on_delivery"
            ? ar
              ? "يُدفع عند الاستلام"
              : "Pay on delivery"
            : ar
              ? "غير مدفوع بعد"
              : "Not paid yet",
        tone: "waiting",
        isPaid: false,
      };
    case "rejected":
      return {
        method: methodLabel,
        status: ar ? "تعذر تأكيد الدفع" : "Payment not confirmed",
        tone: "problem",
        isPaid: false,
      };
    default:
      return { method: methodLabel, status: null, tone: "unknown", isPaid: false };
  }
}

/* ------------------------------------------------------------------------ */
/* Unread conversations                                                      */
/* ------------------------------------------------------------------------ */

/**
 * Conversations with something the member has not read.
 *
 * The history button showed `threads.length` in the colours of an unread
 * badge, so a member with six old conversations was told six things were
 * waiting. The open conversation is being read and does not count.
 */
export function unreadThreadCount(
  threads: ReadonlyArray<Pick<Thread, "id" | "lastMessageAt" | "userLastReadAt">>,
  openThreadId?: string,
): number {
  let count = 0;
  for (const thread of threads) {
    if (thread.id === openThreadId) continue;
    if (isThreadUnread(thread)) count += 1;
  }
  return count;
}

export function isThreadUnread(thread: Pick<Thread, "lastMessageAt" | "userLastReadAt">): boolean {
  const last = Date.parse(thread.lastMessageAt ?? "");
  if (!Number.isFinite(last)) return false;
  const read = Date.parse(thread.userLastReadAt ?? "");
  if (!Number.isFinite(read)) return true;
  return last > read + 1000;
}

/* ------------------------------------------------------------------------ */
/* The sign-in proof                                                         */
/* ------------------------------------------------------------------------ */

const PROOF_IN_HAND = new Set(["proof_received", "awaiting_otp", "otp_sent", "completed"]);

/**
 * Whether the sign-in proof for one delivered account has reached the shop.
 *
 * It lived only in page state, so after a reload the card asked for a proof
 * the member had already sent, and «التالي» stayed locked. The server knows:
 * the delivery stage of the account in hand, and the `login_proof` message the
 * upload leaves in the thread.
 */
export function proofAlreadySent(input: {
  itemId?: string;
  deliveryItemId?: string;
  sentThisVisit?: boolean;
  metrics?: {
    deliveryStage?: string;
    activeDeliveryItemId?: string | null;
    activeOrderItemId?: string | null;
  } | null;
  messages: readonly DisplayMessage[];
}): boolean {
  if (input.sentThisVisit) return true;
  const { itemId, deliveryItemId, metrics } = input;
  if (!itemId && !deliveryItemId) return false;
  if (metrics?.deliveryStage && PROOF_IN_HAND.has(metrics.deliveryStage)) {
    if (deliveryItemId && metrics.activeDeliveryItemId === deliveryItemId) return true;
    if (!deliveryItemId && itemId && metrics.activeOrderItemId === itemId) return true;
  }
  return input.messages.some((message) => {
    if (message.kind !== "login_proof") return false;
    const body = message.payload ?? {};
    if (deliveryItemId) return body["deliveryItemId"] === deliveryItemId;
    return body["itemId"] === itemId;
  });
}

/* ------------------------------------------------------------------------ */
/* Text direction                                                            */
/* ------------------------------------------------------------------------ */

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_LETTER = /[A-Za-z]/;

/**
 * The direction one bubble's text is laid out in.
 *
 * Arabic screens keep right-to-left whatever the first word is — «Mario Kart
 * World اشتغل عندي» must not read backwards. But a message with no Arabic in
 * it at all — an email, a password, a code — forced into right-to-left had its
 * punctuation moved to the wrong end: «user@mail.com.» came out as
 * «.user@mail.com», which is exactly the text a member copies from.
 */
export function bubbleTextDir(text: string, isRtl: boolean): "rtl" | "ltr" | "auto" {
  if (!isRtl) return "auto";
  if (!ARABIC_LETTER.test(text) && LATIN_LETTER.test(text)) return "ltr";
  return "rtl";
}
