/**
 * How the shop can reach one member, and which customers it cannot reach.
 *
 * "Active" means a message sent now would arrive: Telegram linked and the bot
 * not blocked, a browser subscription that is still alive, an address that is
 * a real one and not the placeholder a phone or Telegram sign-up is given.
 *
 * One member costs at most four indexed reads. The customers' count reads the
 * orders in progress through their status index and stops at a limit.
 */
import { emailConfigured, isDeliverableEmail } from "@/services/email/resend";

import { d1All, getD1 } from "./d1.server";
import {
  allowsNotification,
  readNotificationChannels,
  type NotificationChannels,
} from "./notification-preferences";
import { reachLevel, type ReachLevel, type UsableChannels } from "./notification-routing";
import { ensurePushSchema, memberHasPush, webPushConfigured } from "./push-subscriptions.server";
import { getUserTelegramChatId } from "./telegram-notifications.server";
import { ensureTelegramReachTable, telegramChatIsGone } from "./telegram-reach.server";

/** Telegram, for one member: the chat to send to, or why there is none. */
export interface TelegramReach {
  chatId?: string;
  state: "on" | "blocked" | "off";
}

export async function memberTelegram(userId: string): Promise<TelegramReach> {
  const chatId = await getUserTelegramChatId(userId);
  if (!chatId) return { state: "off" };
  return (await telegramChatIsGone(chatId)) ? { state: "blocked" } : { chatId, state: "on" };
}

export interface MemberReach {
  level: ReachLevel;
  /** `muted`: it would work, and the member switched it off. */
  telegram: "on" | "muted" | "blocked" | "off";
  /** `unavailable`: the owner has not set the keys, so nothing may offer it. */
  browser: "on" | "muted" | "off" | "unavailable";
  email: "on" | "muted" | "off" | "unavailable";
}

interface MemberShape {
  id: string;
  email?: string | undefined;
  settings?: object | undefined | null;
}

function describeReach(
  usable: UsableChannels,
  channels: NotificationChannels,
  telegramState: TelegramReach["state"],
): Pick<MemberReach, "telegram" | "browser" | "email"> {
  const state = (works: boolean, on: boolean) => (works ? (on ? "on" : "muted") : "off");
  return {
    telegram: telegramState === "blocked" ? "blocked" : state(usable.telegram, channels.telegram),
    browser: webPushConfigured() ? state(usable.browser, channels.browser) : "unavailable",
    email: emailConfigured() ? state(usable.email, channels.email) : "unavailable",
  };
}

export async function memberReach(member: MemberShape): Promise<MemberReach> {
  const [telegram, browser] = await Promise.all([
    memberTelegram(member.id),
    memberHasPush(member.id),
  ]);
  const usable: UsableChannels = {
    telegram: telegram.state === "on",
    browser,
    email: emailConfigured() && isDeliverableEmail(member.email),
  };
  return {
    level: reachLevel(member.settings, usable),
    ...describeReach(usable, readNotificationChannels(member.settings), telegram.state),
  };
}

/* ----------------------------------------------- the customers nobody reaches */

/** Orders where the shop still owes the customer something, or waits on them. */
const IN_PROGRESS = [
  "pending",
  "processing",
  "delivering",
  "awaiting_customer_confirmation",
  "delivery_issue",
] as const;

/** An order older than this is a bookkeeping matter, not somebody waiting today. */
const LOOK_BACK_DAYS = 30;
export const UNREACHABLE_SCAN_LIMIT = 200;

export interface UnreachableCustomer {
  userId: string;
  name: string;
  orderId: string;
  orderCode: string;
  orderedAt: string;
  level: Exclude<ReachLevel, "instant">;
  /** Linked, but the bot is blocked: asking them to link again is the wrong ask. */
  telegramBlocked: boolean;
}

/**
 * Customers with an order in progress whom neither Telegram nor a browser
 * reaches, newest order first.
 *
 * The inner query is bounded and reads the newest orders of five statuses
 * through `orders_status_idx`; everything joined to it is a primary-key or
 * user-id lookup.
 */
export async function unreachableCustomers(
  now = Date.now(),
): Promise<{ customers: UnreachableCustomer[]; capped: boolean }> {
  if (!getD1()) return { customers: [], capped: false };
  // Both are made on first use, and a missing table would fail the join.
  await Promise.all([ensurePushSchema(), ensureTelegramReachTable()]);

  const rows = await d1All<{
    order_id: string;
    code: string;
    created_at: string;
    user_id: string;
    name: string | null;
    email: string | null;
    settings: string | null;
    chat_id: string | number | null;
    gone: string | null;
    push: number;
  }>(
    `SELECT o.id AS order_id, o.code, o.created_at, o.user_id,
            u.name, u.email, u.settings,
            l.telegram_chat_id AS chat_id, g.chat_id AS gone,
            EXISTS (SELECT 1 FROM push_subscriptions AS p WHERE p.user_id = o.user_id) AS push
       FROM (
         SELECT id, code, created_at, user_id FROM orders
          WHERE status IN (${IN_PROGRESS.map((status) => `'${status}'`).join(", ")})
            AND created_at >= ?
          ORDER BY created_at DESC
          LIMIT ${UNREACHABLE_SCAN_LIMIT}
       ) AS o
       JOIN users AS u ON u.id = o.user_id
       LEFT JOIN telegram_links AS l ON l.user_id = o.user_id
       LEFT JOIN telegram_unreachable AS g ON g.chat_id = CAST(l.telegram_chat_id AS TEXT)`,
    new Date(now - LOOK_BACK_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  );

  const customers = new Map<string, UnreachableCustomer>();
  for (const row of rows) {
    if (customers.has(row.user_id)) continue;
    let settings: object | undefined;
    try {
      settings = JSON.parse(row.settings || "{}") as object;
    } catch {
      settings = undefined;
    }
    // A member who switched order updates off chose the silence; they are not missing one.
    if (
      !allowsNotification(settings, "orders", "telegram") &&
      !allowsNotification(settings, "orders", "browser")
    ) {
      continue;
    }
    const level = reachLevel(settings, {
      telegram: row.chat_id !== null && row.chat_id !== undefined && !row.gone,
      browser: webPushConfigured() && Number(row.push) > 0,
      email: emailConfigured() && isDeliverableEmail(row.email),
    });
    if (level === "instant") continue;
    customers.set(row.user_id, {
      userId: row.user_id,
      name: String(row.name ?? "").trim() || "عميل",
      orderId: row.order_id,
      orderCode: row.code,
      orderedAt: row.created_at,
      level,
      telegramBlocked: Boolean(row.gone),
    });
  }
  return { customers: [...customers.values()], capped: rows.length >= UNREACHABLE_SCAN_LIMIT };
}
