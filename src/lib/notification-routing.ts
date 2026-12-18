/**
 * Which channel carries which event to a customer — the one table.
 *
 * ## The owner's rules (2026-12-16)
 *
 *   - Telegram first, when it is linked and the bot is not blocked; otherwise
 *     the browser (Web Push). One of the two, never both: the same thing said
 *     twice on one phone is noise.
 *   - Email only for essential events — an order delivered, cancelled or
 *     refunded, the 24-hour guarantee, a top-up decided. Never for a chat
 *     message. An essential email goes out next to Telegram or the browser,
 *     unless the member switched email off: it is the copy they can find later.
 *   - A reply they are reading is not announced.
 *
 * Pure, so the table can be tested and read by the browser too. What sends is
 * `member-notify.server.ts`; what each message says is `notification-copy.ts`.
 *
 * Two notices are deliberately outside this table. A sign-in or verification
 * code is delivered by `otp.server.ts` on the channel the member asked for it
 * on, and «your password changed» by `password-notice.server.ts` on every
 * channel they have — neither is a preference, and neither may be collapsed
 * into "one channel".
 */
import {
  allowsNotification,
  readNotificationChannels,
  type NotificationCategory,
} from "./notification-preferences";

export type MemberEventType =
  /** A person at the shop wrote in a conversation. */
  | "chat_reply"
  /** An account or a code was handed over: the delivery. */
  | "credentials_sent"
  /** The sign-in code the member's console is waiting for. */
  | "verification_code_sent"
  | "order_placed"
  | "order_shipping"
  | "order_status"
  | "order_completed"
  | "order_cancelled"
  | "order_refunded"
  /** The 24-hour delivery guarantee ran out. */
  | "delivery_overdue"
  | "topup_approved"
  | "topup_rejected"
  /** The game a member asked to be told about is out. */
  | "release_alert"
  /** Something the member asked the shop for moved: a game request, a listing. */
  | "request_update"
  /** Their own money from the referral programme. */
  | "referral_reward";

/**
 * `requested` is what a member asked for by name, or their own money: no
 * category switch covers it, so a «promotions» toggle set months ago cannot
 * cancel a request made yesterday. The channel switches still apply.
 */
export type EventCategory = Exclude<NotificationCategory, "security"> | "requested";

export interface EventRule {
  category: EventCategory;
  /** Essential: also emailed, when the member has a real address and left email on. */
  email: boolean;
  /** Happens in a conversation: not announced once the member has read it there. */
  inThread: boolean;
}

export const NOTIFICATION_ROUTES: Readonly<Record<MemberEventType, EventRule>> = {
  chat_reply: { category: "messages", email: false, inThread: true },
  credentials_sent: { category: "orders", email: true, inThread: true },
  verification_code_sent: { category: "orders", email: false, inThread: true },
  order_placed: { category: "orders", email: false, inThread: false },
  order_shipping: { category: "orders", email: false, inThread: true },
  order_status: { category: "orders", email: false, inThread: false },
  order_completed: { category: "orders", email: false, inThread: false },
  order_cancelled: { category: "orders", email: true, inThread: false },
  order_refunded: { category: "orders", email: true, inThread: false },
  delivery_overdue: { category: "orders", email: true, inThread: false },
  topup_approved: { category: "orders", email: true, inThread: false },
  topup_rejected: { category: "orders", email: true, inThread: false },
  release_alert: { category: "requested", email: false, inThread: false },
  request_update: { category: "requested", email: false, inThread: false },
  referral_reward: { category: "requested", email: false, inThread: false },
};

export type InstantChannel = "telegram" | "browser";

/** What can actually reach the member right now, whatever their switches say. */
export interface UsableChannels {
  /** Linked, and the bot is not blocked. */
  telegram: boolean;
  /** At least one live browser subscription. */
  browser: boolean;
  /** Sending is set up and the account has a real address. */
  email: boolean;
}

export interface Route {
  /**
   * In order of preference. The first that takes the message ends it; the next
   * is tried only when the one before is found to be dead while sending.
   */
  instant: InstantChannel[];
  email: boolean;
}

/** Decide one event for one member. */
export function routeEvent(
  type: MemberEventType,
  settings: object | undefined | null,
  usable: UsableChannels,
): Route {
  const rule = NOTIFICATION_ROUTES[type];
  const channels = readNotificationChannels(settings);
  const allowed = (channel: InstantChannel | "email") =>
    rule.category === "requested"
      ? channels[channel]
      : allowsNotification(settings, rule.category, channel);

  const instant: InstantChannel[] = [];
  if (usable.telegram && allowed("telegram")) instant.push("telegram");
  if (usable.browser && allowed("browser")) instant.push("browser");
  return { instant, email: rule.email && usable.email && allowed("email") };
}

/**
 * How well the shop can reach a member.
 *
 *   - `instant` — Telegram or a browser: they hear of every reply and update;
 *   - `email`   — only the essentials, by email;
 *   - `none`    — nothing; they find out by opening the shop.
 */
export type ReachLevel = "instant" | "email" | "none";

export function reachLevel(
  settings: object | undefined | null,
  usable: UsableChannels,
): ReachLevel {
  const channels = readNotificationChannels(settings);
  if ((usable.telegram && channels.telegram) || (usable.browser && channels.browser)) {
    return "instant";
  }
  return usable.email && channels.email ? "email" : "none";
}
