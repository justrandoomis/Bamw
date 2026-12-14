/**
 * Telling a member the shop replied — on every channel they allow.
 *
 * ## What this replaces
 *
 * `appendMessage` used to end with an inline Telegram send: a member who had
 * linked Telegram heard about a support reply, and everyone else — most of
 * the shop's web members — heard nothing until they happened to come back.
 *
 * Now an admin reply fans out to:
 *   - Telegram, exactly as before (same text, same «فتح المحادثة» button);
 *   - the browser, on every device the member turned notifications on;
 *   - email, to an address the member gave us, at most once per conversation
 *     per half hour, and not when they are already reading.
 *
 * ## The rules it keeps
 *
 * - **The message is the thing; the notification is not.** `notifyMemberOfReply`
 *   never throws and never fails the write that called it.
 * - **Off the request path.** Each channel is its own envelope on the
 *   notifications queue, with its own dedupe key, so a Telegram 429 retries
 *   Telegram and does not send the email twice. Without a queue (local
 *   development, a deployment without the binding) it sends directly, as the
 *   outbox always has.
 * - **The member's "no" is final, a lookup failure is not a "no".** The
 *   category (`messages`) and each channel switch are read from their settings;
 *   a member the lookup cannot find still gets the Telegram message they would
 *   have got before this existed.
 * - **Never the secret.** Every channel carries `memberMessagePreview` — "your
 *   account is ready, open the app" — never a delivered password or code.
 */
import { emailConfigured, isDeliverableEmail, sendEmail } from "@/services/email/resend";

import { chatRealtime } from "./chat-realtime.server";
import { d1Run, d1RunChanges, getD1 } from "./d1.server";
import { findUserById, getThread } from "./db.server";
import { supportReplyEmail } from "./member-reply-email";
import { memberMessagePreview } from "./memberMessagePreview";
import { enqueueNotification } from "./notification-outbox.server";
import { STAFF_TEAM_NAME } from "./redaction";
import { allowsNotification, type NotificationChannel } from "./notification-preferences";
import { pushToMember, webPushConfigured } from "./push-subscriptions.server";
import { joinShared, SCHEMA_WAIT_MS, trackShared } from "./shared-wait.server";
import { getUserTelegramChatId } from "./telegram-notifications.server";
import {
  escapeHtml,
  sendTelegramMessage,
  telegramMiniAppDeepLink,
  telegramPublicOrigin,
} from "./telegram.server";

/* ---------------------------------------------------------------- the rules */

/** At most one support-reply email per conversation in this window. */
export const EMAIL_THROTTLE_MS = 30 * 60 * 1000;
/**
 * How long the email waits on the queue before deciding. A member who opens
 * the chat in those two minutes has seen the reply, and an email about it
 * afterwards is noise.
 */
export const EMAIL_GRACE_SECONDS = 120;
/** Read the conversation this recently, and they are taken to be on it. */
export const RECENTLY_READ_MS = 5 * 60 * 1000;

export interface ChannelInputs {
  /** The member's `settings`, or undefined when the lookup did not find them. */
  settings: object | undefined | null;
  memberFound: boolean;
  email?: string | undefined;
  emailReady: boolean;
  emailDeliverable: boolean;
  pushReady: boolean;
}

/**
 * Which channels a support reply goes out on, decided from what is in hand.
 *
 * A member the lookup did not find gets Telegram alone: that is what the
 * shop did before channels existed, and an unfound row is not their "no".
 */
export function replyChannels(input: ChannelInputs): NotificationChannel[] {
  if (!input.memberFound) return ["telegram"];
  const allows = (channel: NotificationChannel) =>
    allowsNotification(input.settings, "messages", channel);
  const channels: NotificationChannel[] = [];
  if (allows("telegram")) channels.push("telegram");
  if (input.pushReady && allows("browser")) channels.push("browser");
  if (input.emailReady && input.emailDeliverable && allows("email")) channels.push("email");
  return channels;
}

/**
 * Whether the email should wait: the member read the reply, read the thread
 * moments ago, or is on it now.
 */
export function memberIsOnThread(input: {
  userLastReadAt?: string | undefined;
  messageCreatedAt: string;
  online: boolean;
  now?: number;
}): boolean {
  if (input.online) return true;
  const readAt = Date.parse(input.userLastReadAt ?? "");
  if (Number.isNaN(readAt)) return false;
  const created = Date.parse(input.messageCreatedAt);
  if (!Number.isNaN(created) && readAt >= created) return true;
  return (input.now ?? Date.now()) - readAt < RECENTLY_READ_MS;
}

/** Where a tap on any of the notifications lands. */
export function chatPathFor(thread: { orderId?: string | undefined }): string {
  return thread.orderId ? `/orders/${encodeURIComponent(thread.orderId)}` : "/chat";
}

/* ------------------------------------------------------------ the throttle */

let throttleReady: Promise<void> | undefined;
const localThrottle = new Map<string, number>();

function ensureThrottleSchema(): Promise<void> {
  if (!getD1()) return Promise.resolve();
  if (!throttleReady) {
    throttleReady = (async () => {
      await d1Run(`CREATE TABLE IF NOT EXISTS member_notify_throttle (
        key TEXT PRIMARY KEY,
        sent_at INTEGER NOT NULL
      )`);
      /*
        A slot older than a day can never block anything again; clearing them
        once per isolate keeps the table to the conversations of the last day.
      */
      await d1Run(
        `DELETE FROM member_notify_throttle WHERE sent_at < ?`,
        Date.now() - 24 * 60 * 60 * 1000,
      );
    })().catch((error) => {
      throttleReady = undefined;
      throw error;
    });
    trackShared(throttleReady);
    return throttleReady;
  }
  const shared = throttleReady;
  return joinShared(shared, {
    label: "member-notify-throttle",
    waitMs: SCHEMA_WAIT_MS,
    restart: () => {
      if (throttleReady === shared) throttleReady = undefined;
      return ensureThrottleSchema();
    },
  });
}

/**
 * Take the slot for `key` if the last one is older than `windowMs`.
 *
 * One statement: the upsert only writes when the stored stamp is old enough,
 * and the change count says whether this caller won — so two replies racing
 * through two isolates cannot both send. Returns the stamp it wrote, for
 * `releaseSlot`, or null when the slot was taken.
 */
export async function claimSlot(
  key: string,
  windowMs: number,
  now = Date.now(),
): Promise<number | null> {
  if (!getD1()) {
    const last = localThrottle.get(key) ?? 0;
    if (now - last < windowMs) return null;
    localThrottle.set(key, now);
    return now;
  }
  await ensureThrottleSchema();
  const changes = await d1RunChanges(
    `INSERT INTO member_notify_throttle (key, sent_at) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at
     WHERE member_notify_throttle.sent_at <= ?`,
    key,
    now,
    now - windowMs,
  );
  return changes > 0 ? now : null;
}

/** Give a slot back after the send it was taken for failed, so a retry can take it. */
export async function releaseSlot(key: string, stamp: number): Promise<void> {
  try {
    if (!getD1()) {
      if (localThrottle.get(key) === stamp) localThrottle.delete(key);
      return;
    }
    await d1Run(`DELETE FROM member_notify_throttle WHERE key = ? AND sent_at = ?`, key, stamp);
  } catch {
    /* The worst case is one email fewer, half an hour from now. */
  }
}

/* -------------------------------------------------------------- dispatcher */

export interface ReplyNotice {
  channel: NotificationChannel;
  userId: string;
  threadId: string;
  orderId?: string | undefined;
  subject: string;
  /** `memberMessagePreview` — computed before it is queued, so the raw body never is. */
  preview: string;
  messageId: string;
  createdAt: string;
}

export const MEMBER_REPLY_ENVELOPE = "member_reply";

interface ThreadShape {
  id: string;
  userId?: string | undefined;
  orderId?: string | undefined;
  subject?: string | undefined;
}

interface MessageShape {
  id: string;
  kind?: string | undefined;
  body?: Record<string, unknown> | undefined;
  createdAt: string;
}

/**
 * Called by `appendMessage` for every admin reply. Never throws.
 */
export async function notifyMemberOfReply(
  thread: ThreadShape,
  message: MessageShape,
): Promise<void> {
  try {
    const userId = String(thread.userId ?? "");
    if (!userId) return;

    let member: Awaited<ReturnType<typeof findUserById>>;
    try {
      member = await findUserById(userId);
    } catch (error) {
      console.warn("[member-notify:lookup_failed]", {
        error: error instanceof Error ? error.message : String(error),
      });
      member = undefined;
    }

    const channels = replyChannels({
      settings: member?.settings,
      memberFound: Boolean(member),
      email: member?.email,
      emailReady: emailConfigured(),
      emailDeliverable: isDeliverableEmail(member?.email),
      pushReady: webPushConfigured(),
    });
    if (channels.length === 0) return;

    const base = {
      userId,
      threadId: thread.id,
      orderId: thread.orderId,
      subject: String(thread.subject ?? ""),
      preview: memberMessagePreview({ kind: message.kind, body: message.body }),
      messageId: message.id,
      createdAt: message.createdAt,
    };

    await Promise.all(
      channels.map((channel) => {
        const notice: ReplyNotice = { ...base, channel };
        return enqueueNotification(
          {
            type: MEMBER_REPLY_ENVELOPE,
            payload: notice,
            dedupeKey: `${MEMBER_REPLY_ENVELOPE}:${channel}:${message.id}`,
          },
          () => deliverMemberReply(notice),
          channel === "email" ? { delaySeconds: EMAIL_GRACE_SECONDS } : {},
        );
      }),
    );
  } catch (error) {
    console.warn("[member-notify:dispatch_failed]", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/* ---------------------------------------------------------------- delivery */

/** A failure worth the queue's retry. Anything else is logged and dropped. */
class RetryableNotifyError extends Error {}

/**
 * Deliver one channel of one reply. Run by the queue consumer, or directly
 * when there is no queue.
 *
 * Throws only when trying again later could succeed, which is what the
 * consumer's retry is for; a member who cannot be reached on a channel is
 * not a failure.
 */
export async function deliverMemberReply(notice: ReplyNotice): Promise<void> {
  if (!notice?.userId || !notice.threadId || !notice.messageId) return;
  switch (notice.channel) {
    case "telegram":
      return deliverTelegram(notice);
    case "browser":
      return deliverBrowser(notice);
    case "email":
      return deliverEmail(notice);
    default:
      return;
  }
}

async function deliverTelegram(notice: ReplyNotice): Promise<void> {
  const chatId = await getUserTelegramChatId(notice.userId);
  if (!chatId) return;
  /*
    The text and the button `appendMessage` sent before this moved here:
    one message, with a way back into the conversation. It is from the team,
    never from the staff member who wrote the reply.
  */
  const result = await sendTelegramMessage(
    chatId,
    `💬 <b>رسالة جديدة من ${STAFF_TEAM_NAME}</b>\n\nفي محادثة: ${escapeHtml(notice.subject)}\n\n${escapeHtml(notice.preview)}`,
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "💬 فتح المحادثة",
              url: telegramMiniAppDeepLink(
                notice.orderId ? `order_${notice.orderId}` : `chat_${notice.threadId}`,
              ),
            },
          ],
        ],
      },
    },
  );
  // A member who blocked the bot (403) will have blocked it on the retry too.
  const code = Number(result?.error_code ?? result?.status ?? 0);
  if (!result?.ok && (code === 0 || code === 429 || code >= 500)) {
    throw new RetryableNotifyError("telegram reply notification was not delivered");
  }
}

async function readReceiptFor(notice: ReplyNotice): Promise<string | undefined> {
  try {
    return (await getThread(notice.threadId))?.userLastReadAt;
  } catch {
    return undefined;
  }
}

async function deliverBrowser(notice: ReplyNotice): Promise<void> {
  /*
    A member whose open chat already marked the reply read has seen it; a
    notification about it now would be an echo. Only "read after it was
    sent" counts here — unlike email, a push is cheap and collapses by tag.
  */
  const readAt = Date.parse((await readReceiptFor(notice)) ?? "");
  if (!Number.isNaN(readAt) && readAt >= Date.parse(notice.createdAt)) return;

  const tally = await pushToMember(
    notice.userId,
    {
      title: `رد جديد من ${STAFF_TEAM_NAME}`,
      body: notice.preview,
      tag: `chat-${notice.threadId}`,
      url: chatPathFor(notice),
    },
    { topic: `c${notice.threadId}` },
  );
  if (tally.sent === 0 && tally.failed > 0) {
    throw new RetryableNotifyError("browser reply notification was not delivered");
  }
}

async function deliverEmail(notice: ReplyNotice): Promise<void> {
  if (!emailConfigured()) return;

  // Read again at send time: the switch may have moved while this waited.
  const member = await findUserById(notice.userId);
  if (!member || !isDeliverableEmail(member.email)) return;
  if (!allowsNotification(member.settings, "messages", "email")) return;

  const thread = await getThread(notice.threadId);
  let online = false;
  try {
    online = await chatRealtime.isUserOnline(notice.threadId, notice.userId);
  } catch {
    online = false;
  }
  if (
    memberIsOnThread({
      userLastReadAt: thread?.userLastReadAt,
      messageCreatedAt: notice.createdAt,
      online,
    })
  ) {
    return;
  }

  const slotKey = `email:${notice.threadId}`;
  const stamp = await claimSlot(slotKey, EMAIL_THROTTLE_MS);
  if (stamp === null) return;

  const origin = telegramPublicOrigin();
  const content = supportReplyEmail({
    name: member.name,
    preview: notice.preview,
    chatUrl: `${origin}${chatPathFor(notice)}`,
    settingsUrl: `${origin}/profile`,
  });
  const sent = await sendEmail({
    to: member.email,
    subject: content.subject,
    text: content.text,
    html: content.html,
    idempotencyKey: `support-reply:${notice.messageId}`,
  });
  if (!sent.success) {
    await releaseSlot(slotKey, stamp);
    if (
      sent.errorCode === "EMAIL_UNREACHABLE" ||
      sent.errorCode === "EMAIL_RATE_LIMITED" ||
      sent.errorCode === "EMAIL_SEND_FAILED"
    ) {
      throw new RetryableNotifyError("support reply email was not delivered");
    }
  }
}
