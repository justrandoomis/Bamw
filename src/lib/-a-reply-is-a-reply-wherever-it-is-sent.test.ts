/**
 * @vitest-environment node
 *
 * One rule for what the shop's message does to a conversation, from the inbox,
 * from Telegram, or as a queue reminder — and the queue rules for a customer's
 * message.
 *
 * A reply typed in Telegram reached the customer and changed nothing else: the
 * conversation stayed on «بانتظاري» with yesterday's preview, and a bot thread
 * answered that way stayed the bot's. The update id was also claimed before
 * the write, so a write that failed was never retried — Telegram's retry was
 * refused as a "duplicate" of a reply that never arrived.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Thread } from "./types";
import { applyAdminReply, applyHandOver, isAssistantThread } from "./chat-thread-state";

const thread = (over: Partial<Thread> = {}): Thread => ({
  id: "thr_1",
  userId: "usr_1",
  userName: "x",
  subject: "s",
  status: "open",
  lastMessageAt: "2026-12-14T10:00:00.000Z",
  createdAt: "2026-12-14T09:00:00.000Z",
  ...over,
});
const msg = (text: string) => ({
  createdAt: "2026-12-14T11:00:00.000Z",
  kind: "text" as const,
  body: { text },
});

describe("a reply from the shop", () => {
  it("answers: off the waiting list, open, preview and clock moved", () => {
    const next = applyAdminReply(
      thread({
        status: "closed",
        needsAdmin: true,
        humanRequested: true,
        mode: "WAITING_FOR_ADMIN",
      }),
      msg("تم الحل"),
    );
    expect(next).toMatchObject({
      status: "open",
      mode: "ADMIN_ACTIVE",
      needsAdmin: false,
      humanRequested: false,
      aiPaused: true,
      lastMessageAt: "2026-12-14T11:00:00.000Z",
      lastAdminMessageAt: "2026-12-14T11:00:00.000Z",
      lastMessagePreview: "تم الحل",
    });
  });

  it("makes a bot thread a person's, and leaves an order thread's kind alone", () => {
    expect(applyAdminReply(thread({ chatType: "AUTOMATED_SUPPORT" }), msg("x")).chatType).toBe(
      "GENERAL_SUPPORT",
    );
    expect(
      applyAdminReply(thread({ chatType: "ORDER_SUPPORT", orderId: "o" }), msg("x")).chatType,
    ).toBe("ORDER_SUPPORT");
  });

  it("as a reminder, moves the preview but leaves an unread customer waiting", () => {
    const next = applyAdminReply(thread({ needsAdmin: true, humanRequested: true }), msg("⏳"), {
      reminder: true,
    });
    expect(next).toMatchObject({
      needsAdmin: true,
      humanRequested: true,
      lastMessagePreview: "⏳",
    });
    expect(next.lastMessageAt).toBe("2026-12-14T11:00:00.000Z");
  });

  it("keeps the preview to one line of at most 200 characters", () => {
    const next = applyAdminReply(thread(), msg("ب".repeat(1000)));
    expect(next.lastMessagePreview!.length).toBeLessThanOrEqual(200);
  });
});

describe("whose conversation it is", () => {
  it("is the assistant's only while nobody has handed it over", () => {
    const bot = thread({ chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    expect(isAssistantThread(bot)).toBe(true);
    expect(isAssistantThread({ ...bot, aiPaused: true })).toBe(false);
    expect(isAssistantThread({ ...bot, mode: "ADMIN_ACTIVE" })).toBe(false);
    expect(isAssistantThread(applyHandOver(bot, "2026-12-14T11:00:00.000Z"))).toBe(false);
    // An admin who switched the assistant back on has handed it back.
    expect(isAssistantThread({ ...bot, lastAdminMessageAt: "2026-12-14T10:00:00.000Z" })).toBe(
      true,
    );
  });
});

describe("a customer's message in the queue", () => {
  it("keeps their place, and re-enters only from a snooze or a closed thread", async () => {
    const { customerReentryState } = await import("./chat-queue.server");
    const entered = "2026-12-14T08:00:00.000Z";
    const now = "2026-12-14T12:00:00.000Z";
    const queued = thread({ orderId: "o", queueStatus: "queued", queueEnteredAt: entered });
    expect(customerReentryState(queued, now).queueEnteredAt).toBe(entered);
    expect(customerReentryState({ ...queued, queueStatus: "snoozed" }, now).queueEnteredAt).toBe(
      now,
    );
    expect(customerReentryState({ ...queued, queueEnteredAt: undefined }, now).queueEnteredAt).toBe(
      now,
    );
    const reopened = customerReentryState({ ...queued, status: "closed", mode: "RESOLVED" }, now);
    expect(reopened).toMatchObject({ status: "open", mode: "ORDER_PREPARATION", needsAdmin: true });
    expect(reopened.queueEnteredAt).toBe(now);
  });
});

/* ------------------------------ the Telegram reply ----------------------------- */

const d1Statements: string[] = [];
let appendFails = false;
const recordAdminReply = vi.fn(async (t: Thread) => t);
const appended: unknown[] = [];

vi.mock("./d1.server", () => ({
  d1First: async () => ({
    telegram_chat_id: "42",
    telegram_message_id: 7,
    conversation_id: "thr_1",
    user_id: "usr_1",
  }),
  d1Run: async (sql: string) => {
    d1Statements.push(sql.replace(/\s+/g, " ").trim());
  },
  cfEnv: () => ({}),
  d1All: async () => [],
}));
vi.mock("./db.server", () => ({
  appendMessageOnce: async (_id: string, message: unknown) => {
    if (appendFails) throw new Error("D1 is down");
    appended.push(message);
    return {
      message: { ...(message as object), createdAt: "2026-12-14T11:00:00.000Z" },
      duplicate: false,
    };
  },
  getThread: async () => thread({ needsAdmin: true }),
}));
vi.mock("./chat-queue.server", async (original) => ({
  ...(await original<typeof import("./chat-queue.server")>()),
  recordAdminReply: (t: Thread, ...rest: unknown[]) => recordAdminReply(t, ...(rest as [])),
}));
vi.mock("./telegram-admin.server", () => ({
  isAdminGroupMessage: () => true,
  isAdminPrivateMessage: () => true,
}));
vi.mock("./telegram-bindings.server", () => ({ boundGroupId: async () => "42" }));
vi.mock("./telegram-attachments.server", () => ({
  attachmentOf: () => null,
  storeTelegramAttachment: async () => ({ ok: false }),
}));
vi.mock("./env.server", () => ({ env: () => "" }));

describe("a reply typed in Telegram", () => {
  beforeEach(() => {
    d1Statements.length = 0;
    appended.length = 0;
    appendFails = false;
    recordAdminReply.mockClear();
  });

  const reply = {
    chat: { id: 42 },
    from: { id: 1, first_name: "سارة" },
    reply_to_message: { message_id: 7 },
    text: "تم",
  };

  it("marks the conversation answered, like a reply from the inbox", async () => {
    const { handleAdminPrivateReply } = await import("./telegram-support-reply.server");
    expect(await handleAdminPrivateReply(reply, 1001)).toBe("posted");
    expect(recordAdminReply).toHaveBeenCalledTimes(1);
    expect(appended[0]).toMatchObject({ clientMessageId: "tg:1001", senderRole: "admin" });
  });

  it("gives the update back when the write fails, so Telegram's retry can post it", async () => {
    const { handleAdminPrivateReply } = await import("./telegram-support-reply.server");
    appendFails = true;
    await expect(handleAdminPrivateReply(reply, 1002)).rejects.toThrow("D1 is down");
    expect(d1Statements.some((s) => s.startsWith("DELETE FROM telegram_processed_updates"))).toBe(
      true,
    );
    expect(recordAdminReply).not.toHaveBeenCalled();
  });
});
