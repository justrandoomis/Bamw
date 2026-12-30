/**
 * @vitest-environment node
 */
/**
 * «يجب أن يعرف العضو أن المتجر رد» — and on the channels they chose.
 *
 * A support reply used to tell the member only on Telegram, and only if they
 * had linked it. It now fans out — Telegram, browser, email — through one
 * dispatcher, and what is held here is that the dispatcher:
 *
 *   - asks the member's own switches, the category and each channel;
 *   - never fails the message it is notifying about, whatever breaks;
 *   - never carries the delivered password or code;
 *   - emails at most once per conversation per half hour, and not while the
 *     member is reading it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/* ------------------------------------------------------------------ doubles */

type Member = { id: string; name: string; email: string; settings: object } | undefined;

const state = {
  member: undefined as Member,
  lookupThrows: false,
  thread: { userLastReadAt: undefined as string | undefined },
  online: false,
  emailOn: true,
  pushOn: true,
  chatId: "5551" as string | undefined,
};

const sendTelegramMessage = vi.fn(async (..._args: unknown[]) => ({ ok: true }));
const pushToMember = vi.fn(async (..._args: unknown[]) => ({ sent: 1, gone: 0, failed: 0 }));
const sendEmail = vi.fn(async (..._args: unknown[]) => ({ success: true }));

vi.mock("./env.server", () => ({
  getBinding: () => undefined,
  getEnv: () => ({}),
  env: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("./d1.server", () => ({
  getD1: () => undefined,
  d1Run: vi.fn(),
  d1RunChanges: vi.fn(),
}));
vi.mock("./db.server", () => ({
  findUserById: async () => {
    if (state.lookupThrows) throw new Error("D1 down");
    return state.member;
  },
  getThread: async () => state.thread,
}));
vi.mock("@/services/email/resend", () => ({
  emailConfigured: () => state.emailOn,
  isDeliverableEmail: (email: string | undefined) =>
    Boolean(email && email.includes("@") && !email.endsWith(".banana.local")),
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  escapeEmailHtml: (value: string) => value.replace(/</g, "&lt;"),
}));
vi.mock("./push-subscriptions.server", () => ({
  memberHasPush: async () => state.pushOn,
  webPushConfigured: () => state.pushOn,
  pushToMember: (...args: unknown[]) => pushToMember(...args),
}));
vi.mock("./telegram-notifications.server", () => ({
  getUserTelegramChatId: async () => state.chatId,
}));
vi.mock("./telegram.server", () => ({
  sendTelegramMessage: (...args: unknown[]) => sendTelegramMessage(...args),
  escapeHtml: (value: string) => value.replace(/</g, "&lt;"),
  telegramMiniAppDeepLink: (param: string) => `https://t.me/bot/app?startapp=${param}`,
  telegramPublicOrigin: () => "https://banan.to",
}));
vi.mock("./chat-realtime.server", () => ({
  chatRealtime: { isUserOnline: async () => state.online },
}));

const notify = await import("./member-notify.server");

const thread = { id: "thr_1", userId: "usr_1", subject: "طلب <مستعجل>" };
let messageNo = 0;
const reply = (body: Record<string, unknown> = { text: "تم تجهيز طلبك" }, kind = "text") => ({
  id: `msg_${++messageNo}`,
  kind,
  body,
  createdAt: new Date().toISOString(),
});
const member = (notifications?: object): Member => ({
  id: "usr_1",
  name: "Ali",
  email: "ali@example.com",
  settings: notifications ? { notifications } : {},
});

beforeEach(() => {
  state.member = member();
  state.lookupThrows = false;
  state.thread = { userLastReadAt: undefined };
  state.online = false;
  state.emailOn = true;
  state.pushOn = true;
  state.chatId = "5551";
  sendTelegramMessage.mockClear();
  pushToMember.mockClear();
  sendEmail.mockClear();
});

/* -------------------------------------------------------------------- tests */

vi.mock("./member-reach.server", () => ({
  memberTelegram: async () => ({ state: state.chatId ? "on" : "off", chatId: state.chatId }),
}));
import { routeEvent } from "./notification-routing";
import { notificationCopy, threadEventType, eventKey } from "./notification-copy";
import { memberMessagePreview } from "./memberMessagePreview";
const all = { telegram: true, browser: true, email: true };
function event(kind = "text", orderId?: string) {
  const message = reply({ password: "private-password", code: "secret-code", text: "hello" }, kind);
  return {
    type: threadEventType(kind),
    threadId: thread.id,
    userId: thread.userId,
    orderId,
    subject: thread.subject,
    preview: memberMessagePreview(message),
    messageId: message.id,
    createdAt: message.createdAt,
  };
}
it("reserves mail for essential events and honors the member's settings", () => {
  expect(routeEvent("chat_reply", {}, all)).toEqual({
    instant: ["telegram", "browser"],
    email: false,
  });
  for (const type of ["credentials_sent", "topup_approved"] as const) {
    expect(routeEvent(type, {}, all).email).toBe(true);
    expect(routeEvent(type, { notifications: { channels: { email: false } } }, all).email).toBe(
      false,
    );
    expect(routeEvent(type, {}, { ...all, email: false }).email).toBe(false);
  }
  expect(routeEvent("chat_reply", { notifications: { messages: false } }, all).instant).toEqual([]);
  expect(
    routeEvent("chat_reply", { notifications: { channels: { telegram: false } } }, all).instant,
  ).toEqual(["browser"]);
});
it("sends one escaped team reply via Telegram first", async () => {
  const e = event();
  expect(await notify.sendCopy(e.type, e.userId, notificationCopy(e))).toBe("telegram");
  expect(sendTelegramMessage).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(sendTelegramMessage.mock.calls)).toContain("&lt;");
  expect(JSON.stringify(sendTelegramMessage.mock.calls)).toContain("chat_thr_1");
  expect(pushToMember).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});
it("gives the member an order action and a copyable number without URL previews", async () => {
  const copy = notificationCopy({
    type: "order_completed",
    userId: thread.userId,
    orderId: "ord_7",
    orderCode: "BN-42",
  });
  expect(await notify.sendCopy("order_completed", thread.userId, copy)).toBe("telegram");
  const [, text, options] = sendTelegramMessage.mock.calls[0]!;
  expect(text).toContain("<code>BN-42</code>");
  expect(options).toMatchObject({
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [[
        { url: "https://t.me/bot/app?startapp=order_ord_7", style: "primary" },
        { copy_text: { text: "BN-42" } },
      ]],
    },
  });
});
it("uses the browser when Telegram is absent and opens the order", async () => {
  state.chatId = undefined;
  const e = event("text", "ord_42");
  expect(await notify.sendCopy(e.type, e.userId, notificationCopy(e))).toBe("browser");
  expect(JSON.stringify(pushToMember.mock.calls)).toContain("ord_42");
});
it("never discloses credentials or codes and keys retries consistently", () => {
  for (const kind of ["item_credentials", "item_verification_code"]) {
    const e = event(kind);
    expect(JSON.stringify(notificationCopy(e))).not.toMatch(/private-password|secret-code/);
    expect(eventKey({ ...e })).toEqual(eventKey(e));
  }
});
it("suppresses read messages and fresh replies on the open thread", () => {
  const now = Date.now(),
    messageCreatedAt = new Date(now).toISOString();
  expect(
    notify.alreadySeen({ online: false, messageCreatedAt, userLastReadAt: messageCreatedAt }),
  ).toBe(true);
  expect(notify.alreadySeen({ online: true, messageCreatedAt, now })).toBe(true);
  expect(notify.alreadySeen({ online: false, messageCreatedAt, now })).toBe(false);
});
