/**
 * A customer asking about a password used to silence the whole notification.
 *
 * `findForbiddenSecret` runs on the fully-assembled body and the caller drops
 * the message entirely — which is right for a body the shop composed: one that
 * has to be censored to be sent was assembled wrongly, and sending the
 * censored half would hide that.
 *
 * It is wrong for a customer's own words, and those are interpolated straight
 * into the support and escalation cards. A member writing "كلمة المرور: 1234"
 * while asking for help tripped the guard, and the admin was never told that
 * customer had written in at all. A member typing about a password is not a
 * bug in the shop's code — it is somebody needing help, and losing them
 * silently is the worst outcome on offer.
 *
 * Untrusted text is scrubbed at the boundary where it enters now. The guard
 * keeps dropping anything the shop writes itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  notifyAdminCustomerMessage,
  notifyAdminHumanSupportRequest,
} from "./telegram-notifications.server";
import { rememberSupportLink } from "./telegram-support-reply.server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findForbiddenSecret, redactSecrets } from "./telegram-admin-routing.server";

const notifications = readFileSync(
  resolve(process.cwd(), "src/lib/telegram-notifications.server.ts"),
  "utf8",
);

describe("redactSecrets", () => {
  it("takes the secret out and leaves the sentence", () => {
    const scrubbed = redactSecrets("مرحبا، كلمة المرور: 1234 لا تعمل معي");
    expect(scrubbed).not.toContain("كلمة المرور:");
    expect(scrubbed).toContain("مرحبا");
    expect(scrubbed).toContain("لا تعمل معي");
  });

  it("leaves nothing the guard would still object to", () => {
    /*
      The point of the whole change: scrubbed customer text must not trip the
      guard, or the notification is dropped anyway and nothing was gained.
    */
    for (const text of [
      "كلمة المرور: 1234",
      "the password: hunter2 does not work",
      "رمز التحقق 445566 ما وصلني",
      "api_key = abcdefghijklmnop",
      "密码: 8899",
    ]) {
      expect(findForbiddenSecret(redactSecrets(text)), text).toBeUndefined();
    }
  });

  it("removes every occurrence, not only the first", () => {
    const scrubbed = redactSecrets("كلمة المرور: 1111 و كلمة المرور: 2222");
    expect(findForbiddenSecret(scrubbed)).toBeUndefined();
    expect(scrubbed.match(/«محذوف»/g) ?? []).toHaveLength(2);
  });

  it("does not carry state between calls", () => {
    /*
      A shared `/g` regex keeps `lastIndex` between uses, so the second caller
      would start scanning half-way through their own text and miss a match.
    */
    const once = redactSecrets("كلمة المرور: 1234");
    const twice = redactSecrets("كلمة المرور: 1234");
    expect(twice).toBe(once);
  });

  it("leaves an ordinary message completely alone", () => {
    const text = "سلام، طلبي رقم ١٢٣ ما وصل لحد الآن، شكراً";
    expect(redactSecrets(text)).toBe(text);
  });
});

describe("the guard still drops what the shop composed wrongly", () => {
  it("is unchanged: a bare secret in a shop-written body is refused", () => {
    expect(findForbiddenSecret("كلمة المرور: 1234")).toBe("password");
    expect(findForbiddenSecret("api_key = abc")).toBe("api_key");
  });
});

describe("every customer-written field is scrubbed on the way in", () => {
  it.each([
    ["the game request's notes", "redactSecrets(request.notes)"],
    ["the game request's product name", "redactSecrets(request.productName)"],
  ])("%s", (_name, marker) => {
    expect(notifications).toContain(marker);
  });

  it("keeps the thread subject out of Telegram", () => {
    expect(notifications).not.toContain("thread.subject");
    expect(notifications).toContain("escapeHtml(redactSecrets(request.productName)");
  });
});

vi.mock("./env.server", () => ({
  env: (name: string) => {
    if (name === "TELEGRAM_BOT_TOKEN") return "test-token";
    if (name === "TELEGRAM_ADMIN_CHAT_ID") return "123456";
    return "";
  },
}));
vi.mock("./telegram-bindings.server", () => ({
  envBinding: () => null,
  readBindings: async () => new Map([["support", { chatId: "-100999", messageThreadId: 42 }]]),
}));
vi.mock("./telegram-support-reply.server", () => ({ rememberSupportLink: vi.fn() }));
let destination: "group" | "private";
vi.mock("./db.server", () => ({
  getStoreSettings: async () => ({ telegramDelivery: { support: destination } }),
}));

describe("customer text sent to Telegram", () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ ok: true, result: { message_id: 77 } }),
  );
  const thread = { id: "thr_1", subject: "private subject", orderId: "ord_1" };
  const user = { id: "usr_1", name: "أحمد" };

  beforeEach(() => {
    destination = "group";
    vi.clearAllMocks();
    vi.stubGlobal("fetch", send);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function sentCard() {
    expect(send).toHaveBeenCalledTimes(1);
    return JSON.parse(String(send.mock.calls[0]![1].body)) as { text: string; reply_markup: unknown };
  }

  async function notify(text?: string, imageUrl?: string) {
    const message = { senderRole: "user", text, imageUrl };
    expect(await notifyAdminCustomerMessage({ thread, message, user })).toMatchObject({ ok: true });
    return sentCard();
  }

  it("sends the caption, preserves line breaks and ties the reply to the order", async () => {
    const card = await notify("وين طلبي؟\n<b>صورة</b> & إيصال", "/api/files/chat/usr_1/pay.jpg");
    expect(card).toMatchObject({ chat_id: "-100999", message_thread_id: 42, parse_mode: "HTML" });
    expect(card).toMatchObject({ link_preview_options: { is_disabled: true } });
    expect(card.text).toContain("وين طلبي؟\n&lt;b&gt;صورة&lt;/b&gt; &amp; إيصال");
    expect(card.text).toContain("مرفق");
    expect(JSON.stringify(card)).not.toMatch(/private subject|pay\.jpg/);
    expect(JSON.stringify(card.reply_markup)).toContain("order_ord_1");
    expect(rememberSupportLink).toHaveBeenCalledWith({
      telegramChatId: "-100999",
      telegramMessageId: 77,
      conversationId: thread.id,
      orderId: thread.orderId,
      userId: user.id,
    });
  });

  it("keeps ordinary password questions visible in the private chat", async () => {
    destination = "private";
    const text = "نسيت الباسورد مال حسابي بالموقع";
    const card = await notify(text);
    expect(card).toMatchObject({ chat_id: "123456" });
    expect(card.text).toContain(text);
  });

  it("preserves a customer’s order reference and console error code", async () => {
    const text = "طلبي BN-482913 يطلعلي كود 2137-8056";
    expect((await notify(text)).text).toContain(text);
  });

  it("identifies an attachment without inventing a caption", async () => {
    const card = await notify(undefined, "/api/files/chat/usr_1/clip.mp4");
    expect(card.text).toContain("مقطع فيديو");
    expect(card.text).not.toMatch(/نص الرسالة|undefined|clip\.mp4/);
  });

  it.each([
    ["كلمة المرور: pineapple", "pineapple"],
    ["كلمة السر: orange", "orange"],
    ["player_one|Pass1", "Pass1"],
    ["player_one\nMagicPass!42", "MagicPass"],
    ["الباسورد مالتي Ahmed@2024", "Ahmed@2024"],
    ["رمز التحقق ٤٨٣٩٢٠", "٤٨٣٩٢٠"],
    ["🙋 طلب التحدث مع الإدارة\n123456", "123456"],
    ["api_key = hiddenValue", "hiddenValue"],
    ["player@example.com\nMagicPass!42", "MagicPass"],
    ["بطاقتي 4111 1111 1111 1111", "4111"],
  ])("still sends a notice without exposing sensitive text (%#)", async (text, secret) => {
    const card = await notify(text);
    expect(card.text).toContain("لوحة الإدارة");
    expect(card.text).not.toContain(secret);
  });

  it("keeps long escaped messages valid and retains the attachment and reply button", async () => {
    destination = "private";
    const card = await notify("هاي " + "🍌<&".repeat(999), "/api/files/chat/usr_1/photo.jpg");
    expect(card.text.length).toBeLessThanOrEqual(4096);
    expect(card.text).toContain("هاي 🍌&lt;&amp;");
    expect(card.text).toContain("اختُصرت");
    expect(card.text).not.toMatch(/&(?!lt;|amp;)|[\uD800-\uDFFF]/u);
    expect(card.text).toContain("مرفق");
    expect(card.reply_markup).toBeDefined();
  });

  it("checks for secrets beyond the part that fits in Telegram", async () => {
    destination = "private";
    const card = await notify("player_one " + "أ".repeat(3900) + "\nكلمة المرور: banana");
    expect(card.text).toContain("لوحة الإدارة");
    expect(card.text).not.toMatch(/player_one|banana/);
  });

  it("shows the customer's words in the dedicated support request too", async () => {
    await notifyAdminHumanSupportRequest({ threadId: thread.id, user, lastUserText: "مساعدة <عاجلة>" });
    expect(sentCard().text).toContain("مساعدة &lt;عاجلة&gt;");
  });

  it("never forwards staff text as customer text", async () => {
    const message = { senderRole: "admin", text: "staff only" };
    expect(await notifyAdminCustomerMessage({ thread, message, user })).toMatchObject({ skipped: true });
    expect(send).not.toHaveBeenCalled();
  });
});
