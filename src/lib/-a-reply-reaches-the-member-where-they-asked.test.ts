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

describe("which channels a reply goes out on", () => {
  const base = { memberFound: true, emailReady: true, emailDeliverable: true, pushReady: true };

  it("is every channel, for a member who never touched a switch", () => {
    expect(notify.replyChannels({ ...base, settings: {} })).toEqual([
      "telegram",
      "browser",
      "email",
    ]);
  });

  it("is none, for a member who switched support replies off", () => {
    expect(
      notify.replyChannels({ ...base, settings: { notifications: { messages: false } } }),
    ).toEqual([]);
  });

  it("drops exactly the channel they switched off", () => {
    const off = (channel: string) => ({ notifications: { channels: { [channel]: false } } });
    expect(notify.replyChannels({ ...base, settings: off("email") })).toEqual([
      "telegram",
      "browser",
    ]);
    expect(notify.replyChannels({ ...base, settings: off("telegram") })).toEqual([
      "browser",
      "email",
    ]);
    expect(notify.replyChannels({ ...base, settings: off("browser") })).toEqual([
      "telegram",
      "email",
    ]);
  });

  it("leaves out what the owner has not set up, and an address that is not real", () => {
    expect(
      notify.replyChannels({ ...base, settings: {}, pushReady: false, emailReady: false }),
    ).toEqual(["telegram"]);
    expect(notify.replyChannels({ ...base, settings: {}, emailDeliverable: false })).toEqual([
      "telegram",
      "browser",
    ]);
  });

  it("is Telegram, as before, for a member the lookup could not find", () => {
    expect(notify.replyChannels({ ...base, settings: undefined, memberFound: false })).toEqual([
      "telegram",
    ]);
  });
});

describe("the dispatcher", () => {
  it("sends Telegram, the browser and the email for one reply", async () => {
    await notify.notifyMemberOfReply(thread, reply());
    expect(sendTelegramMessage).toHaveBeenCalledTimes(1);
    expect(pushToMember).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    const [chatId, text, options] = sendTelegramMessage.mock.calls[0]!;
    expect(chatId).toBe("5551");
    expect(text).toContain("رسالة جديدة من فريق بنانا ستور");
    expect(text).toContain("&lt;مستعجل>"); // the customer-chosen subject is escaped
    expect(JSON.stringify(options)).toContain("chat_thr_1");

    const [, push] = pushToMember.mock.calls[0]!;
    expect(push).toMatchObject({
      title: "رد جديد من فريق بنانا ستور",
      tag: "chat-thr_1",
      url: "/chat",
    });
  });

  it("sends nothing when support replies are switched off", async () => {
    state.member = member({ messages: false });
    await notify.notifyMemberOfReply(thread, reply());
    expect(sendTelegramMessage).not.toHaveBeenCalled();
    expect(pushToMember).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("opens the order chat when the reply is in one", async () => {
    await notify.notifyMemberOfReply({ ...thread, orderId: "ord_9" }, reply());
    expect(pushToMember.mock.calls[0]![1]).toMatchObject({ url: "/orders/ord_9" });
    expect(JSON.stringify(sendTelegramMessage.mock.calls[0]![2])).toContain("order_ord_9");
  });

  it("never carries a delivered password or code, on any channel", async () => {
    await notify.notifyMemberOfReply(
      { ...thread, id: "thr_secret" },
      reply(
        { email: "buyer@example.com", password: "S3cr3t-P4ss", title: "Zelda" },
        "item_credentials",
      ),
    );
    const everything = JSON.stringify([
      sendTelegramMessage.mock.calls,
      pushToMember.mock.calls,
      sendEmail.mock.calls,
    ]);
    expect(everything).not.toContain("S3cr3t-P4ss");
    expect(everything).not.toContain("buyer@example.com");
    expect(everything).toContain("Zelda");
  });

  it("never throws — not when the lookup fails, not when every send fails", async () => {
    state.lookupThrows = true;
    sendTelegramMessage.mockRejectedValueOnce(new Error("telegram down"));
    await expect(notify.notifyMemberOfReply(thread, reply())).resolves.toBeUndefined();

    state.lookupThrows = false;
    pushToMember.mockRejectedValueOnce(new Error("push down"));
    sendEmail.mockRejectedValueOnce(new Error("resend down"));
    await expect(
      notify.notifyMemberOfReply({ ...thread, id: "thr_fail" }, reply()),
    ).resolves.toBeUndefined();
  });

  it("still sends Telegram, as before, when the member lookup fails", async () => {
    state.lookupThrows = true;
    await notify.notifyMemberOfReply({ ...thread, id: "thr_lookup" }, reply());
    expect(sendTelegramMessage).toHaveBeenCalledTimes(1);
    expect(pushToMember).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does nothing for a thread with no member", async () => {
    await notify.notifyMemberOfReply({ id: "thr_x" }, reply());
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });

  it("skips the browser push for a reply the open chat already marked read", async () => {
    const message = reply();
    state.thread = { userLastReadAt: new Date(Date.parse(message.createdAt) + 1000).toISOString() };
    await notify.notifyMemberOfReply({ ...thread, id: "thr_read" }, message);
    expect(pushToMember).not.toHaveBeenCalled();
    expect(sendTelegramMessage).toHaveBeenCalledTimes(1);
  });
});

describe("the email", () => {
  it("is sent at most once per conversation in half an hour", async () => {
    await notify.notifyMemberOfReply({ ...thread, id: "thr_mail" }, reply());
    await notify.notifyMemberOfReply({ ...thread, id: "thr_mail" }, reply());
    await notify.notifyMemberOfReply({ ...thread, id: "thr_mail" }, reply());
    expect(sendEmail).toHaveBeenCalledTimes(1);
    // A different conversation is its own half hour.
    await notify.notifyMemberOfReply({ ...thread, id: "thr_mail_2" }, reply());
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it("names the reply and links to the chat, keyed to the message so Resend sends it once", async () => {
    const message = reply({ text: "حسابك جاهز" });
    await notify.notifyMemberOfReply({ ...thread, id: "thr_content" }, message);
    const [sent] = sendEmail.mock.calls[0]! as [Record<string, string>];
    expect(sent["to"]).toBe("ali@example.com");
    expect(sent["subject"]).toContain("رد جديد من الدعم");
    expect(sent["text"]).toContain("حسابك جاهز");
    expect(sent["text"]).toContain("https://banan.to/chat");
    expect(sent["html"]).toContain('dir="rtl"');
    expect(sent["idempotencyKey"]).toBe(`support-reply:${message.id}`);
  });

  it("waits while the member is on the conversation", async () => {
    state.online = true;
    await notify.notifyMemberOfReply({ ...thread, id: "thr_online" }, reply());
    expect(sendEmail).not.toHaveBeenCalled();
    expect(pushToMember).toHaveBeenCalledTimes(1);
  });

  it("waits when they read the conversation a moment ago", async () => {
    state.thread = { userLastReadAt: new Date(Date.now() - 60_000).toISOString() };
    await notify.notifyMemberOfReply({ ...thread, id: "thr_recent" }, reply());
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("is not sent to a placeholder address", async () => {
    state.member = { ...member()!, email: "p9647700000000@phone.banana.local" };
    await notify.notifyMemberOfReply({ ...thread, id: "thr_placeholder" }, reply());
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("gives its half hour back when the send fails, so the retry can go", async () => {
    sendEmail.mockResolvedValueOnce({ success: false, errorCode: "EMAIL_UNREACHABLE" } as never);
    const notice = {
      channel: "email" as const,
      userId: "usr_1",
      threadId: "thr_retry",
      subject: "",
      preview: "x",
      messageId: "msg_retry",
      createdAt: new Date().toISOString(),
    };
    await expect(notify.deliverMemberReply(notice)).rejects.toThrow();
    await expect(notify.deliverMemberReply(notice)).resolves.toBeUndefined();
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe("the throttle", () => {
  it("lets one claim through per window", async () => {
    const now = Date.UTC(2026, 11, 13);
    expect(await notify.claimSlot("k:test", 30 * 60_000, now)).toBe(now);
    expect(await notify.claimSlot("k:test", 30 * 60_000, now + 10 * 60_000)).toBeNull();
    expect(await notify.claimSlot("k:test", 30 * 60_000, now + 31 * 60_000)).toBe(
      now + 31 * 60_000,
    );
  });

  it("reads 'on the thread' from presence or a recent read", () => {
    const created = "2026-12-13T12:00:00.000Z";
    const now = Date.parse(created) + 20 * 60_000;
    expect(notify.memberIsOnThread({ messageCreatedAt: created, online: true, now })).toBe(true);
    expect(notify.memberIsOnThread({ messageCreatedAt: created, online: false, now })).toBe(false);
    expect(
      notify.memberIsOnThread({
        messageCreatedAt: created,
        userLastReadAt: "2026-12-13T12:00:05.000Z",
        online: false,
        now,
      }),
    ).toBe(true);
    expect(
      notify.memberIsOnThread({
        messageCreatedAt: created,
        userLastReadAt: "2026-12-13T11:00:00.000Z",
        online: false,
        now,
      }),
    ).toBe(false);
  });
});

describe("appendMessage", () => {
  it("hands an admin reply to the dispatcher and guards the call", async () => {
    const { readFileSync } = await import("node:fs");
    const db = readFileSync("src/lib/db.server.ts", "utf8");
    const block = db.slice(
      db.indexOf("// Notification: Chat Message"),
      db.indexOf("return full;\n}"),
    );
    expect(block).toContain('full.senderRole === "admin"');
    expect(block).toContain("notifyMemberOfReply(thread, full)");
    expect(block).toContain("catch (notifyErr)");
    // The Telegram send is the dispatcher's now; the old inline copy is gone.
    expect(block).not.toContain("sendTelegramMessage(");
  });
});

describe("who the reply is from", () => {
  it("is the team on every channel, never the staff member who wrote it", async () => {
    const staffName = "سارة الموظفة";
    const message = {
      ...reply({ text: "حسابك جاهز" }),
      senderRole: "admin",
      senderName: staffName,
    };
    await notify.notifyMemberOfReply({ ...thread, id: "thr_staff_name" }, message);

    const [, text] = sendTelegramMessage.mock.calls[0]! as [string, string];
    const [, push] = pushToMember.mock.calls[0]! as [string, Record<string, string>];
    const [sent] = sendEmail.mock.calls[0]! as [Record<string, string>];
    expect(text).toContain("فريق بنانا ستور");
    expect(push["title"]).toContain("فريق بنانا ستور");
    for (const out of [text, JSON.stringify(push), JSON.stringify(sent)]) {
      expect(out).not.toContain(staffName);
    }
  });
});
