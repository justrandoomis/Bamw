/**
 * Which messages a member has asked to receive.
 *
 * ## What this replaces
 *
 * `/telegram/notifications` was a mock. Four toggles, a fake half-second
 * spinner, and `setSettings` on local component state — the comment beside it
 * said "In a real app, fetch actual notification settings here". A member who
 * turned promotional messages off watched the switch slide across and kept
 * receiving them, and had no way to find out that it had done nothing.
 *
 * A preference nothing reads is still a mock, just a persisted one. So this
 * module is both halves: the shape that is stored on the member, and the
 * decision every member-facing send now goes through.
 *
 * ## Why the default is on
 *
 * Every one of these messages is being delivered today. Defaulting a category
 * to off would silently stop notifications for every member who never opens
 * this screen — a change nobody asked for, dressed up as a preference. So an
 * unset preference means what happens now, and only an explicit "off" changes
 * anything.
 *
 * ## Why security cannot be switched off
 *
 * The sign-in code is delivered over Telegram. A member who switches that off
 * is a member who cannot sign in, and who will not connect their own toggle to
 * the code that never arrives. It is shown on the screen as always on rather
 * than as a switch that refuses to move.
 *
 * ## Channels: where, next to what about
 *
 * A message is sent on a channel only when both its category and that channel
 * are on. The categories say what the member wants to hear about; the
 * channels say how — the browser on a device they turned on, their email, or
 * Telegram. They are stored side by side under `notifications.channels`.
 *
 * Every channel defaults to on, and for each the reason is the same as for
 * the categories — an unset switch means what happens today, or what the
 * member has already asked for:
 *
 *   - `telegram` — every member-facing Telegram message is delivered today.
 *     Off by default would cut every linked member off on deploy.
 *   - `browser` — nothing is ever sent until the member turns notifications on
 *     for a device, which is itself the explicit yes: the switch is a master
 *     off for every device at once, not a second consent.
 *   - `email` — sent for a few things worth finding in an inbox weeks later:
 *     an order delivered, cancelled or refunded, the delivery guarantee, a
 *     wallet top-up decided. Never for a chat message, whatever is stored here
 *     from the time it was (`allowsNotification` answers no). Only to an
 *     address the member gave us themselves — a placeholder is never mailed —
 *     and each one says where to turn it off.
 *
 * Which event goes where is `notification-routing.ts`; this is only what the
 * member has said no to.
 *
 * Security stays exempt from the channel switches as it is from the category
 * ones: the Telegram switch never stops a sign-in code.
 */

export type NotificationCategory = "orders" | "messages" | "promotions" | "security";

export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  "orders",
  "messages",
  "promotions",
  "security",
];

/** The categories a member may turn off. `security` is deliberately absent. */
export const SWITCHABLE_CATEGORIES: readonly Exclude<NotificationCategory, "security">[] = [
  "orders",
  "messages",
  "promotions",
];

export interface NotificationPreferences {
  /** Order placed, status changed, account delivered, top-up approved. */
  orders: boolean;
  /** A reply from support. */
  messages: boolean;
  /** A price drop on a favourite, a discount code after a review. */
  promotions: boolean;
  /**
   * How, as opposed to what about. Optional so a blob written before channels
   * existed is still a valid one — read through `readNotificationChannels`.
   */
  channels?: NotificationChannels;
}

export type NotificationChannel = "browser" | "email" | "telegram";

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  "browser",
  "email",
  "telegram",
];

export interface NotificationChannels {
  /** Web Push to the devices the member turned on. */
  browser: boolean;
  /** An email to the member's own address, for essential events only. */
  email: boolean;
  /** The shop's Telegram bot. */
  telegram: boolean;
}

export const DEFAULT_NOTIFICATION_CHANNELS: NotificationChannels = {
  browser: true,
  email: true,
  telegram: true,
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  orders: true,
  messages: true,
  promotions: true,
};

/** Where the preferences live inside `users.settings`. */
export const NOTIFICATION_SETTINGS_KEY = "notifications";

/**
 * Read the preferences out of a member's settings blob.
 *
 * Anything missing, malformed or of the wrong type reads as the default, so a
 * settings blob written by an older version of the app — or by hand — cannot
 * silence a member by accident.
 */
export function readNotificationPreferences(
  settings: object | undefined | null,
): NotificationPreferences {
  // `object` rather than an index signature, so a declared `UserSettings`
  // passes without every caller casting it first.
  const raw = (settings as Record<string, unknown> | undefined)?.[NOTIFICATION_SETTINGS_KEY];
  if (!raw || typeof raw !== "object") return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  const row = raw as Record<string, unknown>;
  const read = (key: Exclude<NotificationCategory, "security">) =>
    typeof row[key] === "boolean" ? (row[key] as boolean) : DEFAULT_NOTIFICATION_PREFERENCES[key];
  return {
    orders: read("orders"),
    messages: read("messages"),
    promotions: read("promotions"),
  };
}

/** Only the three switchable keys, as booleans — nothing else is stored. */
export function sanitizeNotificationPreferences(input: unknown): Partial<NotificationPreferences> {
  if (!input || typeof input !== "object") return {};
  const row = input as Record<string, unknown>;
  const clean: Partial<NotificationPreferences> = {};
  for (const key of SWITCHABLE_CATEGORIES) {
    if (typeof row[key] === "boolean") clean[key] = row[key] as boolean;
  }
  return clean;
}

/** The channel switches, each falling back to its default the same way the categories do. */
export function readNotificationChannels(
  settings: object | undefined | null,
): NotificationChannels {
  const raw = (settings as Record<string, unknown> | undefined)?.[NOTIFICATION_SETTINGS_KEY];
  const channels =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>)["channels"] : undefined;
  if (!channels || typeof channels !== "object" || Array.isArray(channels)) {
    return { ...DEFAULT_NOTIFICATION_CHANNELS };
  }
  const row = channels as Record<string, unknown>;
  const read = (key: NotificationChannel) =>
    typeof row[key] === "boolean" ? (row[key] as boolean) : DEFAULT_NOTIFICATION_CHANNELS[key];
  return { browser: read("browser"), email: read("email"), telegram: read("telegram") };
}

/**
 * The channel booleans a save sent, under `channels`, and nothing else.
 *
 * Partial on purpose: the profile route merges it over what is stored, so a
 * screen that sends only `{ channels: { email: false } }` — or, like the older
 * Telegram screen, no `channels` at all — leaves the other switches alone.
 */
export function sanitizeNotificationChannels(input: unknown): Partial<NotificationChannels> {
  if (!input || typeof input !== "object") return {};
  const channels = (input as Record<string, unknown>)["channels"];
  if (!channels || typeof channels !== "object") return {};
  const row = channels as Record<string, unknown>;
  const clean: Partial<NotificationChannels> = {};
  for (const key of NOTIFICATION_CHANNELS) {
    if (typeof row[key] === "boolean") clean[key] = row[key] as boolean;
  }
  return clean;
}

/**
 * May this category be sent to this member, on this channel?
 *
 * `security` is always true: a sign-in code is not a preference, on any
 * channel.
 *
 * The channel defaults to Telegram because every caller written before
 * channels existed sends on Telegram — the order updates, the top-up verdict,
 * the price alert. So the Telegram switch covers every Telegram message the
 * shop sends, without each of those senders having to learn about it.
 */
export function allowsNotification(
  settings: object | undefined | null,
  category: NotificationCategory,
  channel: NotificationChannel = "telegram",
): boolean {
  if (category === "security") return true;
  // Email is for what `notification-routing.ts` calls essential, all of it order and wallet news.
  if (channel === "email" && category !== "orders") return false;
  return (
    readNotificationPreferences(settings)[category] && readNotificationChannels(settings)[channel]
  );
}
