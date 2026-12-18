/**
 * What each notification says, and where its button goes.
 *
 * One event, one message: Telegram, the browser and the email are three
 * renderings of the same title, lines and link, so they cannot tell a member
 * three different things.
 *
 * Nothing here ever holds a delivered account, a password or a code — the
 * conversation events carry `memberMessagePreview`, which says that the
 * account is ready and not what it is, and the others are built from an order
 * code and an amount. A notification is forwarded, searched and shown on a
 * locked screen.
 *
 * Pure: no database, no environment.
 */
import { NOTIFICATION_ROUTES, type MemberEventType } from "./notification-routing";
import { STAFF_TEAM_NAME } from "./redaction";

interface Addressed {
  userId: string;
}

/** Something a person at the shop put in a conversation. */
export interface ThreadEvent extends Addressed {
  type: "chat_reply" | "credentials_sent" | "verification_code_sent" | "order_shipping";
  threadId: string;
  orderId?: string | undefined;
  subject: string;
  /** `memberMessagePreview` — computed before it is queued, so the raw body never is. */
  preview: string;
  messageId: string;
  createdAt: string;
}

interface OrderRef extends Addressed {
  orderId: string;
  orderCode: string;
}

export interface OrderPlacedEvent extends OrderRef {
  type: "order_placed";
  totalIqd?: number | undefined;
}

export interface OrderStatusEvent extends OrderRef {
  type: "order_status" | "order_completed";
  /** The new state, in words a customer reads. Never the stored identifier. */
  statusText?: string | undefined;
}

export interface OrderClosedEvent extends OrderRef {
  type: "order_cancelled" | "order_refunded";
  /** What went back to the wallet. Present on a cancellation that refunded too. */
  amountIqd?: number | undefined;
  /** Said in place of the standard line, when the caller knows better. */
  statusText?: string | undefined;
}

/** The delivery guarantee ran out: the member may now wait or take their money back. */
export interface DeliveryOverdueEvent extends OrderRef {
  type: "delivery_overdue";
}

export interface TopUpEvent extends Addressed {
  type: "topup_approved" | "topup_rejected";
  requestId: string;
  /** The credited figure, which can differ from the one requested. */
  amountIqd?: number | undefined;
}

/** A notice whose words the caller already has: a release, a request, a reward. */
export interface NoticeEvent extends Addressed {
  type: "release_alert" | "request_update" | "referral_reward";
  /** What makes a repeat a repeat: the alert, the request and its new state, the reward. */
  key: string;
  title: string;
  body: string;
  /** Same-origin path the button opens. */
  path: string;
  button?: string | undefined;
}

export type MemberEvent =
  | ThreadEvent
  | OrderPlacedEvent
  | OrderStatusEvent
  | OrderClosedEvent
  | DeliveryOverdueEvent
  | TopUpEvent
  | NoticeEvent;

// Every event in the routing table can be built, and nothing outside it can.
type Missing = Exclude<MemberEventType, MemberEvent["type"]>;
const _everyEventHasAShape: [Missing] extends [never] ? true : Missing = true;
void _everyEventHasAShape;

export interface NotificationCopy {
  /** Leads the Telegram message only; a browser notification has its own icon. */
  emoji: string;
  title: string;
  /** Plain-text paragraphs. */
  lines: string[];
  button: string;
  /** Same-origin path. */
  path: string;
  /** A Mini App destination, where one exists; the plain link otherwise. */
  startParam?: string;
  /** A newer browser notification with the same tag replaces the older one. */
  tag: string;
  /**
   * An id a customer quotes back to support, shown in the Telegram message as
   * something they can copy with a tap.
   */
  code?: string;
}

const money = (amount: number | undefined): string =>
  Number.isFinite(amount) && Number(amount) > 0
    ? `${Math.round(Number(amount)).toLocaleString("en-US")} د.ع`
    : "";

/** Where a tap on an order or chat notification lands. */
export function chatPathFor(thread: { orderId?: string | undefined }): string {
  return thread.orderId ? `/orders/${encodeURIComponent(thread.orderId)}` : "/chat";
}

export function notificationCopy(event: MemberEvent): NotificationCopy {
  switch (event.type) {
    case "chat_reply":
    case "order_shipping":
    case "credentials_sent":
    case "verification_code_sent": {
      const title = {
        chat_reply: `رسالة جديدة من ${STAFF_TEAM_NAME}`,
        order_shipping: "تحديث على شحن طلبك",
        credentials_sent: "وصلت بيانات طلبك",
        verification_code_sent: "وصل رمز التحقق",
      }[event.type];
      const subject = event.subject.trim();
      return {
        emoji: {
          chat_reply: "💬",
          order_shipping: "🚚",
          credentials_sent: "🎮",
          verification_code_sent: "🔐",
        }[event.type],
        title,
        lines: [...(subject ? [`في محادثة: ${subject}`] : []), event.preview],
        button: "فتح المحادثة",
        path: chatPathFor(event),
        startParam: event.orderId ? `order_${event.orderId}` : `chat_${event.threadId}`,
        tag: `chat-${event.threadId}`,
      };
    }

    case "order_placed":
    case "order_status":
    case "order_completed":
    case "order_cancelled":
    case "order_refunded":
    case "delivery_overdue": {
      const base = {
        path: chatPathFor(event),
        startParam: `order_${event.orderId}`,
        tag: `order-${event.orderId}`,
        code: event.orderCode,
        button: "فتح الطلب",
      };
      switch (event.type) {
        case "order_placed":
          return {
            ...base,
            emoji: "✅",
            title: "استلمنا طلبك",
            lines: [
              money(event.totalIqd) ? `الإجمالي: ${money(event.totalIqd)}` : "",
              "نجهّزه الآن، ونخبرك هنا فور وصول بياناته.",
            ].filter(Boolean),
          };
        case "order_status":
          return {
            ...base,
            emoji: "📦",
            title: "تحديث على طلبك",
            lines: [event.statusText || "تم تحديث حالة طلبك."],
          };
        case "order_completed":
          return {
            ...base,
            emoji: "🎉",
            title: "اكتمل طلبك",
            lines: [event.statusText || "تم تسليم طلبك بالكامل. شكراً لثقتك بنا."],
          };
        case "order_cancelled":
        case "order_refunded": {
          const back = money(event.amountIqd);
          const refunded = event.type === "order_refunded" || Boolean(back);
          return {
            ...base,
            emoji: refunded ? "↩️" : "❌",
            title: refunded ? "أُعيد مبلغ طلبك إلى محفظتك" : "أُلغي طلبك",
            lines: [
              event.statusText ||
                (refunded
                  ? back
                    ? `أُلغي الطلب وعاد ${back} إلى محفظتك، ويمكنك استخدامه الآن.`
                    : "أُلغي الطلب وعاد مبلغه إلى محفظتك، ويمكنك استخدامه الآن."
                  : "إن كان لديك سؤال فراسلنا من محادثة الطلب."),
            ],
          };
        }
        case "delivery_overdue":
          return {
            ...base,
            emoji: "⏰",
            title: "تأخّر تسليم طلبك",
            lines: [
              "مضت 24 ساعة ولم يكتمل التسليم، ونعتذر عن ذلك.",
              "افتح الطلب لتختار: تنتظر التسليم، أو تسترجع المبلغ إلى محفظتك.",
            ],
            button: "اختر ما يناسبك",
          };
      }
      break;
    }

    case "topup_approved": {
      const amount = money(event.amountIqd);
      return {
        emoji: "✅",
        title: "أُضيف الرصيد إلى محفظتك",
        lines: [
          amount
            ? `تمت الموافقة على طلب الشحن، وأُضيف ${amount} إلى محفظتك.`
            : "تمت الموافقة على طلب الشحن.",
          "الرصيد جاهز للاستخدام الآن.",
        ],
        button: "فتح المحفظة",
        path: "/wallet",
        tag: `topup-${event.requestId}`,
      };
    }
    case "topup_rejected": {
      const amount = money(event.amountIqd);
      return {
        emoji: "❌",
        title: "لم يُقبل طلب الشحن",
        lines: [
          ...(amount ? [`المبلغ: ${amount}`] : []),
          "راجع صورة الإيصال ثم أعد الإرسال، أو راسلنا إن كنت ترى أن هناك خطأ.",
        ],
        button: "فتح المحفظة",
        path: "/wallet",
        tag: `topup-${event.requestId}`,
      };
    }

    case "release_alert":
    case "request_update":
    case "referral_reward":
      return {
        emoji: { release_alert: "🎮", request_update: "🎯", referral_reward: "🎁" }[event.type],
        title: event.title,
        lines: event.body
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        button: event.button || "فتح المتجر",
        path: event.path,
        tag: `${event.type}-${event.key}`.slice(0, 120),
      };
  }
  // Unreachable: the switch covers every event. A message beats a crash.
  return { emoji: "🔔", title: "إشعار من بنانا ستور", lines: [], button: "فتح المتجر", path: "/", tag: "banana" };
}

/**
 * What makes a repeat a repeat, and for how long.
 *
 * Derived from the thing that happened, never from the moment of sending. An
 * order's refund is one key however it came about — an admin's cancel and the
 * member's own refund cannot both announce the same money.
 */
export function eventKey(event: MemberEvent): { key: string; windowMs: number } {
  const forGood = 30 * 24 * 60 * 60 * 1000;
  switch (event.type) {
    case "chat_reply":
    case "order_shipping":
    case "credentials_sent":
    case "verification_code_sent":
      return { key: event.messageId, windowMs: forGood };
    case "order_status":
      // A double press is one notice; the same state reached again tomorrow is news.
      return {
        key: `order_status:${event.orderId}:${event.statusText ?? ""}`.slice(0, 200),
        windowMs: 10 * 60 * 1000,
      };
    case "order_cancelled":
    case "order_refunded":
      return {
        key:
          event.type === "order_refunded" || Number(event.amountIqd ?? 0) > 0
            ? `order_refunded:${event.orderId}`
            : `order_cancelled:${event.orderId}`,
        windowMs: forGood,
      };
    case "order_placed":
    case "order_completed":
    case "delivery_overdue":
      return { key: `${event.type}:${event.orderId}`, windowMs: forGood };
    case "topup_approved":
    case "topup_rejected":
      return { key: `${event.type}:${event.requestId}`, windowMs: forGood };
    case "release_alert":
    case "request_update":
    case "referral_reward":
      return { key: `${event.type}:${event.key}`.slice(0, 200), windowMs: forGood };
  }
}

/** The event a message in a conversation is, from its kind. */
export function threadEventType(kind: string | undefined): ThreadEvent["type"] {
  switch (kind) {
    case "item_credentials":
      return "credentials_sent";
    case "item_verification_code":
      return "verification_code_sent";
    case "shipping_update":
      return "order_shipping";
    default:
      return "chat_reply";
  }
}

export function isThreadEvent(event: MemberEvent): event is ThreadEvent {
  return NOTIFICATION_ROUTES[event.type]?.inThread === true;
}
