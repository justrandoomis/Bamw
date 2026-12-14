/**
 * What a message does to the conversation it lands in.
 *
 * Every path that writes into a thread — the store chat, the admin inbox, a
 * reply typed in Telegram, a queue reminder, the assistant — used to decide
 * the thread's new state for itself, and they disagreed. A Telegram reply left
 * the conversation on the admin's «بانتظاري» list with an old preview; a bot
 * thread an admin had taken over kept the bot's kind, so the customer's next
 * message notified nobody and was never even saved as the last thing said.
 *
 * These are pure functions over a `Thread`, so the rules can be read and
 * tested in one place, and every writer applies the same ones.
 */
import type { ChatMessage, Thread, ThreadMode } from "./types";

/** Longest preview kept on a thread: the inbox shows one line of it. */
export const PREVIEW_MAX_CHARS = 200;

/** A one-line preview, never longer than the inbox can use. */
export function clampPreview(text: string | undefined | null): string {
  const flat = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > PREVIEW_MAX_CHARS ? `${flat.slice(0, PREVIEW_MAX_CHARS - 1)}…` : flat;
}

/** What the inbox shows for a message: its text, or what kind of thing it is. */
export function previewOfMessage(message: Pick<ChatMessage, "kind" | "body">): string {
  const body = (message.body ?? {}) as Record<string, unknown>;
  if (typeof body["audioUrl"] === "string" || message.kind === "audio") return "🎤 رسالة صوتية";
  const title = typeof body["title"] === "string" ? body["title"] : "";
  const text = typeof body["text"] === "string" ? body["text"] : "";
  if (text.trim()) return clampPreview(text);
  if (title.trim()) return clampPreview(title);
  if (message.kind === "video") return "🎬 مقطع فيديو";
  if (typeof body["imageUrl"] === "string" || message.kind === "image") return "📷 صورة";
  return "مرفق";
}

/** An order conversation, by any of the three ways one is marked. */
export function isOrderThread(thread: Pick<Thread, "orderId" | "chatType">): boolean {
  return (
    Boolean(thread.orderId) || thread.chatType === "ORDER_SUPPORT" || thread.chatType === "DELIVERY"
  );
}

/** Modes in which a person, not the assistant, owns the conversation. */
const PERSON_MODES: ThreadMode[] = ["ADMIN_ACTIVE", "WAITING_FOR_ADMIN", "ESCALATED", "ADMIN_ONLY"];

/**
 * Has this conversation been handed to a person?
 *
 * The kind can still say `AUTOMATED_SUPPORT` on threads written before the
 * kind was changed on hand-over, so the state is read as well as the label: an
 * admin who paused the assistant, replied, or was asked for owns it now.
 */
export function isHandedToPerson(
  thread: Pick<Thread, "aiPaused" | "needsAdmin" | "humanRequested" | "mode">,
): boolean {
  /*
    Not `lastAdminMessageAt`: an admin who answered and then switched the
    assistant back on (mode AI_ACTIVE, not paused) has handed it back, and the
    assistant must answer again.
  */
  if (thread.aiPaused || thread.needsAdmin || thread.humanRequested) return true;
  return Boolean(thread.mode && PERSON_MODES.includes(thread.mode));
}

/**
 * Is this a conversation the assistant answers?
 *
 * Only an `AUTOMATED_SUPPORT` thread with no order behind it that nobody has
 * handed to a person. Everything else is a person's conversation: it is saved,
 * queued and announced like one.
 */
export function isAssistantThread(thread: Thread): boolean {
  if (thread.chatType !== "AUTOMATED_SUPPORT") return false;
  if (isOrderThread(thread)) return false;
  return !isHandedToPerson(thread);
}

/**
 * The kind a conversation takes when a person takes it over.
 *
 * A bot thread an admin answers, or the assistant hands over, becomes human
 * support — the badge in the member's history says so, the 24-hour expiry no
 * longer applies, and the customer's next message goes to the queue rather
 * than to a silent assistant. An order thread keeps its kind.
 */
function kindForPerson(thread: Thread): Thread["chatType"] {
  return thread.chatType === "AUTOMATED_SUPPORT" && !thread.orderId
    ? "GENERAL_SUPPORT"
    : thread.chatType;
}

/**
 * A reply from the shop: the admin has answered.
 *
 * `reminder` is the queue's nudge — «نرجو الرد…». It is the shop's message and
 * moves the preview and the clock, but it is not an answer: a customer who had
 * written something nobody has read yet must stay on «بانتظاري», so the
 * waiting flags are left exactly as they were.
 */
export function applyAdminReply(
  thread: Thread,
  message: Pick<ChatMessage, "createdAt" | "kind" | "body">,
  options: { reminder?: boolean; preview?: string } = {},
): Thread {
  const preview = clampPreview(options.preview ?? previewOfMessage(message));
  if (options.reminder) {
    return {
      ...thread,
      lastMessageAt: message.createdAt,
      lastMessagePreview: preview,
      lastAdminMessageAt: message.createdAt,
      mode: "WAITING_FOR_USER",
    };
  }
  return {
    ...thread,
    chatType: kindForPerson(thread),
    status: "open",
    mode: "ADMIN_ACTIVE",
    aiPaused: true,
    needsAdmin: false,
    /*
      The person the customer asked for has answered. Left set, the request
      outlived the reply and the conversation stayed on «بانتظاري».
    */
    humanRequested: false,
    lastAdminMessageAt: message.createdAt,
    lastMessageAt: message.createdAt,
    lastMessagePreview: preview,
    adminLastReadAt: message.createdAt,
    inactivityReminders: [],
  };
}

/**
 * The assistant promised a person («سأحوّلك للإدارة»), so hand it to one.
 *
 * The same state a member's own «تحدث مع الإدارة» produces: waiting for an
 * admin, the assistant silent from here on.
 */
export function applyHandOver(thread: Thread, at: string): Thread {
  return {
    ...thread,
    chatType: kindForPerson(thread),
    status: "open",
    mode: "WAITING_FOR_ADMIN",
    aiPaused: true,
    needsAdmin: true,
    humanRequested: true,
    escalatedAt: at,
  };
}

/**
 * A copy of a thread a member may be sent over the realtime stream.
 *
 * The fields a conversation screen reads, and nothing about the shop's own
 * handling of it (reminders sent, internal timestamps).
 */
export function memberSafeThread(thread: Thread): Thread {
  const slim: Partial<Thread> = {
    id: thread.id,
    userId: thread.userId,
    userName: thread.userName,
    subject: thread.subject,
    status: thread.status,
    createdAt: thread.createdAt,
    lastMessageAt: thread.lastMessageAt,
  };
  const optional = [
    "orderId",
    "chatType",
    "mode",
    "aiPaused",
    "needsAdmin",
    "humanRequested",
    "queueStatus",
    "lastMessagePreview",
    "userLastReadAt",
    "adminLastReadAt",
    "expiresAt",
  ] as const;
  for (const key of optional) {
    const value = thread[key];
    if (value !== undefined) (slim as Record<string, unknown>)[key] = value;
  }
  return slim as Thread;
}

/** The kinds of message a member may send. Everything else is the shop's. */
export const MEMBER_MESSAGE_KINDS = ["text", "image", "video", "audio"] as const;
