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
  telegramExtra?: { text: string; destination: "wallet" | "support" };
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
      const details = {
        chat_reply: {
          emoji: "💬",
          title: event.orderId ? "رسالة في محادثة طلبك" : `ردّ من ${STAFF_TEAM_NAME}`,
          line: event.preview.replace(/^(?:💬|📸|🎤|🎁|📋)\s*/u, ""),
          button: "فتح المحادثة",
        },
        order_shipping: {
          emoji: "🚚",
          title: "تحديث الشحن",
          line: "افتح محادثة الطلب للاطّلاع على آخر تفاصيل التوصيل.",
          button: "متابعة الشحنة",
        },
        credentials_sent: {
          emoji: "🎮",
          title: "حساب اللعبة جاهز",
          line: "افتح محادثة الطلب لعرض بيانات الدخول واتّبع تعليمات التفعيل.",
          button: "عرض بيانات الحساب",
        },
        verification_code_sent: {
          emoji: "🔐",
          title: "وصل رمز التحقق لطلبك",
          line: "افتح محادثة الطلب الآن واستخدم الرمز لإكمال تسجيل الدخول.",
          button: "عرض الرمز",
        },
      }[event.type];
      const subject = event.subject.trim();
      return {
        emoji: details.emoji,
        title: details.title,
        lines: [...(subject ? [subject] : []), details.line],
        button: details.button,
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
              "تابع حالة الطلب وتواصل معنا من محادثته.",
            ].filter(Boolean),
          };
        case "order_status":
          return {
            ...base,
            emoji: "📦",
            title: "تغيّرت حالة طلبك",
            lines: [event.statusText || "افتح الطلب للاطّلاع على آخر تحديث."],
            button: "متابعة الطلب",
          };
        case "order_completed":
          return {
            ...base,
            emoji: "🎉",
            title: "اكتمل طلبك",
            lines: [event.statusText || "شكراً لاختيارك بنانتو. إذا احتجت مساعدة، راسلنا في محادثة الطلب."],
            button: "محادثة الطلب",
          };
        case "order_cancelled":
        case "order_refunded": {
          const back = money(event.amountIqd);
          const refunded = event.type === "order_refunded" || Boolean(back);
          return {
            ...base,
            emoji: refunded ? "↩️" : "❌",
            title: refunded ? "عاد المبلغ إلى محفظتك" : "أُلغي طلبك",
            lines: [
              event.statusText ||
                (refunded
                  ? back
                    ? `المبلغ المسترد  ${back}`
                    : "افتح المحفظة لمراجعة الرصيد."
                  : "إذا كان لديك استفسار، راسلنا في محادثة الطلب."),
            ],
            button: "محادثة الطلب",
            ...(refunded ? { telegramExtra: { text: "عرض المحفظة", destination: "wallet" as const } } : {}),
          };
        }
        case "delivery_overdue":
          return {
            ...base,
            emoji: "⏰",
            title: "تأخّر تسليم طلبك",
            lines: [
              "نعتذر عن التأخير. مرّت 24 ساعة ولم يكتمل التسليم.",
              "افتح الطلب لاختيار ما يناسبك ومراجعة خيارات استرداد المبلغ.",
            ],
            button: "عرض خيارات الطلب",
          };
      }
      break;
    }

    case "topup_approved": {
      const amount = money(event.amountIqd);
      return {
        emoji: "✅",
        title: "تم شحن محفظتك",
        lines: [
          ...(amount ? [`أضفنا إلى رصيدك  ${amount}`] : []),
          "يمكنك استخدام رصيدك الآن.",
        ],
        button: "عرض الرصيد",
        path: "/wallet",
        startParam: "wallet",
        tag: `topup-${event.requestId}`,
      };
    }
    case "topup_rejected": {
      const amount = money(event.amountIqd);
      return {
        emoji: "❌",
        title: "لم يُقبل طلب الشحن",
        lines: [
          ...(amount ? [`مبلغ الطلب  ${amount}`] : []),
          "تأكد من وضوح الإيصال وصحة المبلغ قبل إعادة الإرسال.",
        ],
        button: "فتح المحفظة",
        path: "/wallet",
        startParam: "wallet",
        telegramExtra: { text: "تواصل مع الدعم", destination: "support" },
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
