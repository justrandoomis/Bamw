/**
 * @vitest-environment node
 */
/**
 * Next to «what about» (orders, support replies, promotions) a member now
 * chooses «how»: the browser, email, Telegram. Held here:
 *
 *   - an unset switch means what happens today, so nothing is silenced on
 *     deploy — every channel defaults to on;
 *   - only booleans under the three known names are ever stored;
 *   - saving one switch leaves the others where they were;
 *   - the Telegram switch covers every Telegram message the shop sends — the
 *     senders written before channels existed included — except the sign-in
 *     code, which is not a preference.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  allowsNotification,
  DEFAULT_NOTIFICATION_CHANNELS,
  readNotificationChannels,
  sanitizeNotificationChannels,
} from "./notification-preferences";

describe("a member who never touched a channel switch", () => {
  it("is reached on every channel, as before", () => {
    expect(DEFAULT_NOTIFICATION_CHANNELS).toEqual({ browser: true, email: true, telegram: true });
    expect(readNotificationChannels(undefined)).toEqual(DEFAULT_NOTIFICATION_CHANNELS);
    expect(readNotificationChannels({ notifications: { orders: false } })).toEqual(
      DEFAULT_NOTIFICATION_CHANNELS,
    );
  });

  it("is not silenced by a blob an older version, or a hand, wrote", () => {
    for (const channels of [null, "off", [], 0, { email: "no", telegram: 0, browser: null }]) {
      expect(
        readNotificationChannels({ notifications: { channels } }),
        JSON.stringify(channels),
      ).toEqual(DEFAULT_NOTIFICATION_CHANNELS);
    }
  });
});

describe("what may be stored", () => {
  it("is the three channel booleans, and nothing else", () => {
    expect(
      sanitizeNotificationChannels({
        channels: { email: false, telegram: true, browser: false, sms: true, admin: true },
      }),
    ).toEqual({ email: false, telegram: true, browser: false });
    expect(sanitizeNotificationChannels({ channels: { email: "false" } })).toEqual({});
    expect(sanitizeNotificationChannels({ orders: false })).toEqual({});
    expect(sanitizeNotificationChannels(null)).toEqual({});
  });

  it("is merged over what is stored, so one switch does not reset the rest", () => {
    const profile = readFileSync("src/routes/api/profile.ts", "utf8");
    expect(profile).toContain("...readNotificationChannels(user.settings)");
    expect(profile).toContain("...sanitizeNotificationChannels(data.settings.notifications)");
  });
});

describe("a member who switched a channel off", () => {
  const settings = { notifications: { channels: { telegram: false, email: false } } };

  it("is not sent anything on it", () => {
    expect(allowsNotification(settings, "messages", "email")).toBe(false);
    expect(allowsNotification(settings, "messages", "telegram")).toBe(false);
    expect(allowsNotification(settings, "messages", "browser")).toBe(true);
  });

  it("is spared every Telegram message, the older senders included", () => {
    // `allowsNotification(settings, "orders")` is how every earlier sender asks — on Telegram.
    expect(allowsNotification(settings, "orders")).toBe(false);
    expect(allowsNotification(settings, "promotions")).toBe(false);
  });

  it("still gets their sign-in code", () => {
    expect(allowsNotification(settings, "security")).toBe(true);
    expect(allowsNotification(settings, "security", "telegram")).toBe(true);
  });

  it("is asked about through the same server check every Telegram sender uses", () => {
    const guard = readFileSync("src/lib/notification-preferences.server.ts", "utf8");
    expect(guard).toContain('channel: NotificationChannel = "telegram"');
    expect(guard).toContain("allowsNotification(user.settings, category, channel)");
  });
});

describe("a category switched off", () => {
  it("wins over every channel", () => {
    const settings = { notifications: { messages: false, channels: { email: true } } };
    expect(allowsNotification(settings, "messages", "email")).toBe(false);
    expect(allowsNotification(settings, "messages", "browser")).toBe(false);
  });
});
