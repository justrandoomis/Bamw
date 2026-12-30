/**
 * Telling a customer that something happened: one event, one notice.
 *
 * `notifyMember(event)` is the only door. Every sender in the shop — a reply
 * in a conversation, a delivery, a refund, a top-up decision — names the event
 * and the thing it happened to; which channel carries it is decided here from
 * `notification-routing.ts`, and what it says by `notification-copy.ts`.
 *
 * ## What this replaces
 *
 * A support reply was sent on Telegram, the browser and email at once, so the
 * same line arrived three times; everything else — an order cancelled, a
 * top-up approved — went to Telegram alone, inline, once, so a member without
 * Telegram heard nothing and a Telegram timeout lost the notice for good.
 *
 * ## The rules it keeps
 *
 * - **The thing is the thing; the notice about it is not.** `notifyMember`
 *   never throws and never fails the write that called it: one small write and
 *   a hand-off to the queue.
 * - **Once.** An event is claimed by its own key before it is queued, so a
 *   double press, a retried request and a repeated cron run are one notice.
 * - **Not lost.** Each part is its own envelope on the notifications queue and
 *   is retried on its own; a Telegram that turns out to be blocked hands over
 *   to the browser in the same delivery. Without a queue (local development)
 *   it sends directly, as the outbox always has.
 * - **Decided when it is sent.** Switches, links and what the member has
 *   already read are looked up at delivery, not when the event happened.
 * - **The member's "no" is final, a lookup failure is not a "no".**
 * - **Never the secret.** See `notification-copy.ts`.
 */
import { emailConfigured, isDeliverableEmail, sendEmail } from "@/services/email/resend";

import { chatRealtime } from "./chat-realtime.server";
import { d1Run, d1RunChanges, getD1 } from "./d1.server";
import { findUserById, getThread } from "./db.server";
import { memberEventEmail } from "./member-event-email";
import { memberMessagePreview } from "./memberMessagePreview";
import { memberTelegram } from "./member-reach.server";
import {
  eventKey,
  isThreadEvent,
  notificationCopy,
  threadEventType,
  type MemberEvent,
  type NotificationCopy,
  type ThreadEvent,
} from "./notification-copy";
import { enqueueNotification } from "./notification-outbox.server";
import {
  NOTIFICATION_ROUTES,
  routeEvent,
  type InstantChannel,
  type MemberEventType,
} from "./notification-routing";
import { memberHasPush, pushToMember } from "./push-subscriptions.server";
import { joinShared, SCHEMA_WAIT_MS, trackShared } from "./shared-wait.server";
import {
  escapeHtml,
  sendTelegramMessage,
  telegramMiniAppDeepLink,
  telegramPublicOrigin,
} from "./telegram.server";

export type { MemberEvent } from "./notification-copy";

/* ---------------------------------------------------------------- the rules */

/**
 * How long a conversation event waits on the queue before it is decided. An
 * open chat marks what arrives as read at most ten seconds later
 * (`markOpenThreadRead` in ChatView), so by then the thread itself says
 * whether the member saw it.
 */
export const READ_GRACE_SECONDS = 12;
/** Several replies in a row are one buzz, unless the member read in between. */
export const BURST_WINDOW_MS = 90 * 1000;
/** An order of ten accounts is one delivery email, not ten. */
export const DELIVERY_EMAIL_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Whether the member has already seen a message in its conversation.
 *
 * The read mark is the answer. "Online" is not: presence outlives a closed tab
 * by a minute, and trusting it would drop the reply of exactly the member who
 * has just put the phone down. It only stands in for the mark when the message
 * is too fresh to have been marked — where there was no queue to wait on.
 */
export function alreadySeen(input: {
  userLastReadAt?: string | undefined;
  messageCreatedAt: string;
  online: boolean;
  now?: number;
}): boolean {
  const created = Date.parse(input.messageCreatedAt);
  const readAt = Date.parse(input.userLastReadAt ?? "");
  if (!Number.isNaN(readAt) && !Number.isNaN(created) && readAt >= created) return true;
  const age = (input.now ?? Date.now()) - created;
  return input.online && age < 5_000;
}

/* --------------------------------------------------- once per event, or window */

const SLOT_RETENTION_MS = 31 * 24 * 60 * 60 * 1000;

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
      await d1Run(
        `CREATE INDEX IF NOT EXISTS member_notify_throttle_sent_idx
           ON member_notify_throttle (sent_at)`,
      );
      /*
        Past the longest window in `eventKey` a slot can never block anything
        again. Cleared once per isolate, through the index, so it reads only
        the rows it deletes.
      */
      await d1Run(
        `DELETE FROM member_notify_throttle WHERE sent_at < ?`,
        Date.now() - SLOT_RETENTION_MS,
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
    /* The worst case is one notice fewer inside the window. */
  }
}

/* -------------------------------------------------------------- dispatcher */

export const MEMBER_EVENT_ENVELOPE = "member_event";

/** What travels on the queue: one part of one event. */
export interface MemberEventPart {
  part: "instant" | "email";
  event: MemberEvent;
  /** The event's key and the moment it was claimed, for the email's own dedupe. */
  idem: string;
}

export type NotifyOutcome = "sent" | "duplicate" | "skipped" | "failed";

/**
 * Tell a member about an event. Never throws; safe to await after any write.
 *
 *     await notifyMember({ type: "delivery_overdue", userId, orderId, orderCode });
 */
export async function notifyMember(event: MemberEvent): Promise<NotifyOutcome> {
  try {
    const rule = NOTIFICATION_ROUTES[event?.type];
    if (!rule || !event.userId) return "skipped";

    const { key, windowMs } = eventKey(event);
    const slot = `event:${key}`;
    let stamp: number | null = null;
    /*
      A message is stored once under its own id — a resend returns the stored
      row before it gets here — so a conversation event needs no claim, and a
      busy chat costs no extra write per reply.
    */
    if (!rule.inThread) {
      try {
        stamp = await claimSlot(slot, windowMs);
        if (stamp === null) return "duplicate";
      } catch (error) {
        // Sent on an unclaimed key rather than not at all; the queue's ledger still dedupes it.
        console.warn("[member-notify:claim_failed]", {
          type: event.type,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const idem = stamp === null ? key : `${key}:${stamp}`;

    const send = (part: MemberEventPart["part"], delaySeconds: number) => {
      const payload: MemberEventPart = { part, event, idem };
      return enqueueNotification(
        {
          type: MEMBER_EVENT_ENVELOPE,
          payload,
          dedupeKey: `${MEMBER_EVENT_ENVELOPE}:${part}:${idem}`,
        },
        () => deliverMemberEvent(payload),
        delaySeconds > 0 ? { delaySeconds } : {},
      );
    };

    const [instant] = await Promise.all([
      send("instant", rule.inThread ? READ_GRACE_SECONDS : 0),
      ...(rule.email && emailConfigured() ? [send("email", 0)] : []),
    ]);
    if (instant === "failed") {
      // Nothing took it: let whoever tries again get through.
      if (stamp !== null) await releaseSlot(slot, stamp);
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.warn("[member-notify:dispatch_failed]", {
      type: event?.type,
      error: error instanceof Error ? error.message : String(error),
    });
    return "failed";
  }
}

/**
 * Record that an event's notice has gone out by another hand, so `notifyMember`
 * treats the next one as the repeat it is. Never throws.
 */
export async function markEventTold(event: MemberEvent): Promise<void> {
  const { key, windowMs } = eventKey(event);
  await claimSlot(`event:${key}`, windowMs).catch(() => null);
}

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

/** Called by `appendMessage` for every message the shop writes. Never throws. */
export async function notifyMemberOfReply(
  thread: ThreadShape,
  message: MessageShape,
): Promise<void> {
  await notifyMember({
    type: threadEventType(message.kind),
    userId: String(thread.userId ?? ""),
    threadId: thread.id,
    orderId: thread.orderId,
    // Free text and captions may contain credentials. Only the event kind may leave the app.
    subject: "",
    preview: memberMessagePreview({ kind: message.kind }),
    messageId: message.id,
    createdAt: message.createdAt,
  });
}

/* ---------------------------------------------------------------- delivery */

/** A failure worth the queue's retry. Anything else is logged and dropped. */
class RetryableNotifyError extends Error {}

/**
 * Deliver one part of one event. Run by the queue consumer, or directly when
 * there is no queue.
 *
 * Throws only when trying again later could succeed; a member who cannot be
 * reached, or has already seen it, is not a failure.
 */
export async function deliverMemberEvent(payload: MemberEventPart): Promise<void> {
  const event = payload?.event;
  if (!event?.userId || !NOTIFICATION_ROUTES[event.type]) return;
  if (payload.part === "email") return deliverEmail(event, payload.idem);
  await deliverInstant(event);
}

async function settingsOf(userId: string): Promise<object | undefined> {
  try {
    return (await findUserById(userId))?.settings;
  } catch (error) {
    // Unknown is not "no": the notice still goes on the channels that work.
    console.warn("[member-notify:lookup_failed]", {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

async function deliverInstant(event: MemberEvent): Promise<void> {
  if (!isThreadEvent(event)) {
    await sendCopy(event.type, event.userId, notificationCopy(event));
    return;
  }

  const readAt = await readMark(event);
  if (
    alreadySeen({
      userLastReadAt: readAt,
      messageCreatedAt: event.createdAt,
      online: await isOnline(event),
    })
  ) {
    return;
  }

  /*
    A burst of replies is one buzz. The window shrinks to the time since the
    member last read, so a reply written after they looked is always news. A
    sign-in code is never folded into anything: they are holding the console.
  */
  const burst =
    event.type === "verification_code_sent" ? "" : `burst:${event.type}:${event.threadId}`;
  let stamp: number | null = null;
  if (burst) {
    const sinceRead = Date.now() - Date.parse(readAt ?? "");
    const windowMs = Number.isNaN(sinceRead)
      ? BURST_WINDOW_MS
      : Math.max(0, Math.min(BURST_WINDOW_MS, sinceRead));
    stamp = await claimSlot(burst, windowMs).catch(() => Date.now());
    if (stamp === null) return;
  }
  try {
    await sendCopy(event.type, event.userId, notificationCopy(event));
  } catch (error) {
    if (burst && stamp !== null) await releaseSlot(burst, stamp);
    throw error;
  }
}

async function readMark(event: ThreadEvent): Promise<string | undefined> {
  try {
    return (await getThread(event.threadId))?.userLastReadAt;
  } catch {
    return undefined;
  }
}

async function isOnline(event: ThreadEvent): Promise<boolean> {
  // Asked only while the answer could matter; a queued event is older than this.
  if (Date.now() - Date.parse(event.createdAt) >= 5_000) return false;
  try {
    return await chatRealtime.isUserOnline(event.threadId, event.userId);
  } catch {
    return false;
  }
}

/**
 * Send one message on the first channel that takes it, and say which did.
 *
 * Throws when a channel that exists could not be used just now, so the queue
 * tries again; returns null when there is no channel at all.
 *
 * `telegramHtml` replaces the standard Telegram text, for the one message with
 * a layout of its own (the review invitation).
 */
export async function sendCopy(
  type: MemberEventType,
  userId: string,
  copy: NotificationCopy,
  options: { telegramHtml?: string } = {},
): Promise<InstantChannel | null> {
  const [settings, telegram, browser] = await Promise.all([
    settingsOf(userId),
    memberTelegram(userId),
    memberHasPush(userId),
  ]);
  const route = routeEvent(type, settings, {
    telegram: telegram.state === "on",
    browser,
    email: false,
  });

  let busy = false;
  for (const channel of route.instant) {
    const outcome =
      channel === "telegram"
        ? await overTelegram(telegram.chatId!, copy, options.telegramHtml)
        : await overBrowser(userId, copy);
    if (outcome === "taken") return channel;
    if (outcome === "busy") busy = true;
  }
  if (busy) throw new RetryableNotifyError("no channel took the notice just now");
  return null;
}

/** `gone`: this channel never will. `busy`: it refused for now, and did not deliver. */
type SendOutcome = "taken" | "gone" | "busy";

async function overTelegram(
  chatId: string,
  copy: NotificationCopy,
  html?: string,
): Promise<SendOutcome> {
  const text =
    html ??
    [
      `${copy.emoji} <b>${escapeHtml(copy.title)}</b>`,
      ...(copy.code ? [`رقم الطلب  <code>${escapeHtml(copy.code)}</code>`] : []),
      "",
      ...copy.lines.map((line) => escapeHtml(line)),
    ].join("\n").trimEnd();
  const action = {
    text: copy.button,
    url: copy.startParam
      ? telegramMiniAppDeepLink(copy.startParam)
      : `${telegramPublicOrigin()}${copy.path}`,
    style: "primary",
  };
  const result = await sendTelegramMessage(chatId, text, {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [[
        action,
        ...(copy.code && copy.code.length <= 256
          ? [{ text: "نسخ رقم الطلب", copy_text: { text: copy.code } }]
          : []),
      ]],
    },
  });
  if (result?.ok) return "taken";
  const code = Number(result?.error_code ?? result?.status ?? 0);
  /*
    No answer at all — a timeout — may still have been delivered. Ask Telegram
    again rather than say the same thing in a second place.
  */
  if (code === 0) throw new RetryableNotifyError("Telegram did not answer");
  // 403: they blocked the bot, and `sendTelegramMessage` has noted it.
  return code === 429 || code >= 500 ? "busy" : "gone";
}

async function overBrowser(userId: string, copy: NotificationCopy): Promise<SendOutcome> {
  const tally = await pushToMember(
    userId,
    {
      title: copy.title,
      body: [...(copy.code ? [`الطلب ${copy.code}`] : []), ...copy.lines].join("\n"),
      tag: copy.tag,
      url: copy.path,
    },
    { topic: copy.tag },
  );
  if (tally.sent > 0) return "taken";
  return tally.failed > 0 ? "busy" : "gone";
}

async function deliverEmail(event: MemberEvent, idem: string): Promise<void> {
  if (!NOTIFICATION_ROUTES[event.type].email || !emailConfigured()) return;

  // Not found out is not "no address": let the queue ask again.
  const member = await findUserById(event.userId);
  if (!member || !isDeliverableEmail(member.email)) return;
  const usable = { telegram: false, browser: false, email: true };
  if (!routeEvent(event.type, member.settings, usable).email) return;

  const slot =
    event.type === "credentials_sent" ? `email:delivery:${event.orderId || event.threadId}` : "";
  let stamp: number | null = null;
  if (slot) {
    stamp = await claimSlot(slot, DELIVERY_EMAIL_WINDOW_MS);
    if (stamp === null) return;
  }

  const content = memberEventEmail({
    copy: notificationCopy(event),
    origin: telegramPublicOrigin(),
  });
  const sent = await sendEmail({
    to: member.email,
    subject: content.subject,
    text: content.text,
    html: content.html,
    idempotencyKey: `member-event:${idem}`,
  });
  if (sent.success) return;
  if (slot && stamp !== null) await releaseSlot(slot, stamp);
  if (
    sent.errorCode === "EMAIL_UNREACHABLE" ||
    sent.errorCode === "EMAIL_RATE_LIMITED" ||
    sent.errorCode === "EMAIL_SEND_FAILED"
  ) {
    throw new RetryableNotifyError("the event email was not delivered");
  }
}
