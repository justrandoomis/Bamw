import { createFileRoute } from "@tanstack/react-router";

import { updateUser } from "@/lib/db.server";
import { body, guard, json } from "@/lib/http.server";
import { maskEmail } from "@/lib/member-reply-email";
import { claimSlot } from "@/lib/member-notify.server";
import {
  allowsNotification,
  readNotificationChannels,
  readNotificationPreferences,
} from "@/lib/notification-preferences";
import {
  deletePushSubscription,
  hasPushSubscription,
  listPushSubscriptions,
  pushToMember,
  savePushSubscription,
  vapidKeys,
  webPushConfigured,
} from "@/lib/push-subscriptions.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { requireUser } from "@/lib/session.server";
import { checkPushSubscription, deviceLabel } from "@/lib/web-push/subscription";
import { emailConfigured, isDeliverableEmail, sendEmail } from "@/services/email/resend";

/**
 * How the shop reaches the signed-in member: what each channel can do for
 * them, their switches, and the browser-push subscription of this device.
 *
 * Every channel the owner has not configured answers `enabled: false`, and
 * the screens hide it rather than offer a button that cannot work.
 */

/** One test per member per minute: the button sends to every channel they have on. */
const TEST_WINDOW_MS = 60_000;

interface NotificationsBody {
  action?: "subscribe" | "unsubscribe" | "status" | "test";
  subscription?: unknown;
  endpoint?: string;
}

export const Route = createFileRoute("/api/notifications")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const me = await requireUser(request);
          const pushOn = webPushConfigured();
          const devices = pushOn ? await listPushSubscriptions(me.id) : [];
          const emailOn = emailConfigured() && isDeliverableEmail(me.email);
          return json({
            push: {
              enabled: pushOn,
              publicKey: pushOn ? (vapidKeys()?.publicKey ?? null) : null,
              devices: devices.length,
            },
            email: {
              // Sending is set up at all; `enabled` adds that this member has an address.
              configured: emailConfigured(),
              enabled: emailOn,
              // Masked even to its owner: the screen only needs it recognisable.
              address: emailOn ? maskEmail(me.email) : null,
            },
            preferences: readNotificationPreferences(me.settings),
            channels: readNotificationChannels(me.settings),
          });
        }),

      POST: async ({ request }) =>
        guard(async () => {
          const me = await requireUser(request);
          const data = await body<NotificationsBody>(request);

          if (data.action === "status") {
            const endpoint = typeof data.endpoint === "string" ? data.endpoint : "";
            return json({
              subscribed: endpoint ? await hasPushSubscription(me.id, endpoint) : false,
            });
          }

          if (data.action === "subscribe") {
            if (!webPushConfigured()) return json({ error: "push_off" }, { status: 409 });
            const throttle = await consumeRateLimit(request, "push-subscribe", 20, 60 * 60, me.id);
            if (!throttle.allowed) return rateLimitResponse(throttle.retryAfter);
            const checked = checkPushSubscription(data.subscription);
            if (!checked.ok) return json({ error: checked.error }, { status: 400 });
            await savePushSubscription(
              me.id,
              checked.subscription,
              deviceLabel(request.headers.get("user-agent")),
            );
            /*
              Turning a device on is an explicit yes to browser notifications,
              so a master switch they once turned off comes back on — otherwise
              the button would appear to work and nothing would ever arrive.
            */
            if (!readNotificationChannels(me.settings).browser) {
              await updateUser(me.id, (user) => ({
                ...user,
                settings: {
                  ...user.settings,
                  notifications: {
                    ...readNotificationPreferences(user.settings),
                    channels: { ...readNotificationChannels(user.settings), browser: true },
                  },
                },
              }));
            }
            return json({ ok: true, subscribed: true });
          }

          if (data.action === "unsubscribe") {
            const endpoint = typeof data.endpoint === "string" ? data.endpoint : "";
            if (!endpoint) return json({ error: "invalid_endpoint" }, { status: 400 });
            await deletePushSubscription(me.id, endpoint);
            return json({ ok: true, subscribed: false });
          }

          if (data.action === "test") {
            if ((await claimSlot(`test:${me.id}`, TEST_WINDOW_MS)) === null) {
              return json({ error: "too_soon" }, { status: 429 });
            }
            const reached = { browser: 0, telegram: false, email: false };

            if (allowsNotification(me.settings, "messages", "browser")) {
              reached.browser = (
                await pushToMember(me.id, {
                  title: "إشعار تجريبي",
                  body: "هكذا يصلك رد الدعم على هذا الجهاز.",
                  tag: "banana-test",
                  url: "/profile",
                })
              ).sent;
            }

            if (allowsNotification(me.settings, "messages", "telegram")) {
              try {
                const [{ getUserTelegramChatId }, { sendTelegramMessage }] = await Promise.all([
                  import("@/lib/telegram-notifications.server"),
                  import("@/lib/telegram.server"),
                ]);
                const chatId = await getUserTelegramChatId(me.id);
                if (chatId) {
                  const sent = await sendTelegramMessage(
                    chatId,
                    "🔔 <b>إشعار تجريبي</b>\n\nهكذا يصلك رد الدعم على تلغرام.",
                    { parse_mode: "HTML" },
                  );
                  reached.telegram = Boolean(sent?.ok);
                }
              } catch {
                reached.telegram = false;
              }
            }

            if (
              emailConfigured() &&
              isDeliverableEmail(me.email) &&
              allowsNotification(me.settings, "messages", "email")
            ) {
              const sent = await sendEmail({
                to: me.email,
                subject: "إشعار تجريبي — بنانتو",
                text: "هكذا يصلك رد الدعم على بريدك.",
                html: '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;">هكذا يصلك رد الدعم على بريدك.</div>',
              });
              reached.email = sent.success;
            }

            return json({ ok: true, reached });
          }

          return json({ error: "invalid_action" }, { status: 400 });
        }),
    },
  },
});
