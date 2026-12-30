import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/api/public/telegram/webhook";
import { telegramPublicOrigin, telegramWebAppUrl } from "./telegram.server";

const bot = vi.hoisted(() => ({
  lookup: vi.fn(async (): Promise<{ member_no: string } | null> => null),
  answerCallbackQuery: vi.fn(),
  callTelegram: vi.fn(async () => ({ ok: true })),
  checkChannelSubscription: vi.fn(async () => ({ isMember: true })),
  sendTelegramMessage: vi.fn(),
  editTelegramMessageText: vi.fn(async () => true),
  bindSessionChat: vi.fn(async () => ({ status: "contact_required" })),
  enterContest: vi.fn(async () => ({ ok: true, entries: 1 })),
}));

vi.mock("@/lib/telegram.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./telegram.server")>()),
  ...bot,
  requireWebhookSecret: () => "test-secret",
}));
vi.mock("@/lib/d1.server", () => ({ ensureTelegramSchema: vi.fn(), d1First: bot.lookup }));
vi.mock("@/lib/member-id.server", () => ({ assignTelegramMemberNo: vi.fn() }));
vi.mock("@/lib/telegram-reach.server", () => ({ noteTelegramHeard: vi.fn() }));
vi.mock("@/lib/telegram-admin-console.server", () => ({
  handleAdminCommand: async () => false,
  handleAdminCallback: async () => false,
}));
vi.mock("@/lib/telegram-link.server", () => ({ bindSessionChat: bot.bindSessionChat }));
vi.mock("@/lib/telegram-contests.server", () => ({ enterContest: bot.enterContest }));

type Post = (ctx: { request: Request }) => Promise<Response>;
const { POST } = Route.options.server!.handlers as unknown as { POST: Post };
const chat = { type: "private", id: 42 };
const from = { id: 42 };

async function update(payload: object) {
  const request = new Request("https://example.test/api/public/telegram/webhook", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "test-secret" },
    body: JSON.stringify(payload),
  });
  expect((await POST({ request })).status).toBe(200);
}

function press(data: string, destination = chat) {
  return update({
    callback_query: {
      id: "click",
      from,
      data,
      message: { message_id: 71, chat: destination },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Telegram private menu", () => {
  it.each(["/start", "/menu"])(
    "offers direct destinations and a website fallback on %s",
    async (text) => {
      await update({ message: { chat, from, text } });
      const [, welcome, options] = bot.sendTelegramMessage.mock.calls[0];
      expect(welcome).toContain("بنانتو");
      expect(options.reply_markup.inline_keyboard).toMatchObject([
        [{ web_app: { url: telegramWebAppUrl() } }],
        [
          { web_app: { url: telegramWebAppUrl("orders") } },
          { web_app: { url: telegramWebAppUrl("support") } },
        ],
        [{ callback_data: "get_id" }, { url: telegramPublicOrigin() }],
      ]);
      expect(bot.callTelegram).toHaveBeenCalledWith("setChatMenuButton", {
        chat_id: 42,
        menu_button: expect.objectContaining({
          type: "web_app",
          web_app: { url: telegramWebAppUrl() },
        }),
      });
      expect(bot.bindSessionChat).not.toHaveBeenCalled();
    },
  );

  it("turns the subscription prompt into the same menu and registers the persistent button", async () => {
    await press("verify_sub_main");
    expect(bot.editTelegramMessageText).toHaveBeenCalledWith(
      42,
      71,
      expect.stringContaining("بنانتو"),
      expect.objectContaining({ reply_markup: expect.any(Object) }),
    );
    expect(bot.callTelegram).toHaveBeenCalledWith("setChatMenuButton", expect.any(Object));
    expect(bot.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it("sends a new menu if Telegram no longer permits editing the prompt", async () => {
    bot.editTelegramMessageText.mockResolvedValueOnce(false);
    await press("verify_sub_main");
    expect(bot.sendTelegramMessage).toHaveBeenCalledOnce();
  });

  it("keeps the verification token through the gate, with both contact options", async () => {
    const token = "b".repeat(48);
    bot.checkChannelSubscription.mockResolvedValueOnce({ isMember: false });
    await update({ message: { chat, from, text: `/start ${token}` } });
    const [, prompt, options] = bot.sendTelegramMessage.mock.calls[0];
    expect(prompt).not.toContain("*");
    expect(options.parse_mode).toBe("HTML");
    const data = options.reply_markup.inline_keyboard[1][0].callback_data;
    expect(data).toBe(`verify_sub_${token}`);
    await press(data);
    expect(bot.bindSessionChat).toHaveBeenCalledWith(token, "42", 42);
    expect(bot.callTelegram).toHaveBeenCalledWith("setChatMenuButton", expect.any(Object));
    expect(
      bot.sendTelegramMessage.mock.calls[1][2].reply_markup.inline_keyboard[0][0].web_app.url,
    ).toBe(telegramWebAppUrl(token));
    expect(
      bot.sendTelegramMessage.mock.calls[2][2].reply_markup.keyboard[0][0].request_contact,
    ).toBe(true);
    expect(bot.editTelegramMessageText).not.toHaveBeenCalled();
  });

  it("keeps a 64-byte start payload out of the prefixed callback", async () => {
    const token = "c".repeat(64);
    bot.checkChannelSubscription.mockResolvedValueOnce({ isMember: false });
    await update({ message: { chat, from, text: `/start ${token}` } });
    const verify = bot.sendTelegramMessage.mock.calls[0][2].reply_markup.inline_keyboard[1][0];
    expect(verify.url).toContain(`?start=${token}`);
    expect(verify.callback_data).toBeUndefined();
  });

  it("restores contest participation after joining without consuming a link token", async () => {
    await press("verify_sub_contest_a1234567");
    expect(bot.enterContest).toHaveBeenCalledWith("contest_a1234567", from);
    expect(bot.bindSessionChat).not.toHaveBeenCalled();
  });

  it("labels the linked member number separately from the private Telegram ID", async () => {
    bot.lookup.mockResolvedValueOnce({ member_no: "123456" });
    await press("get_id");
    expect(bot.lookup).toHaveBeenCalledWith(
      expect.stringMatching(/telegram_chat_id = \? AND l.telegram_user_id = \? AND l.verified = 1/),
      "42",
      "42",
    );
    const [, text, options] = bot.sendTelegramMessage.mock.calls[0];
    expect(text).toContain("رقم عضويتك في بنانتو  <code>123456</code>");
    expect(options.reply_markup.inline_keyboard).toMatchObject([
      [{ copy_text: { text: "123456" } }],
      [{ copy_text: { text: "42" } }],
    ]);
  });

  it("answers old identity buttons with a copyable ID", async () => {
    await press("get_id");
    expect(bot.answerCallbackQuery).toHaveBeenCalledWith("click");
    expect(
      bot.sendTelegramMessage.mock.calls[0][2].reply_markup.inline_keyboard[0][0].copy_text,
    ).toEqual({ text: "42" });
  });

  it.each([
    { type: "supergroup", id: -55 },
    { type: "private", id: 43 },
  ])("ignores member callbacks outside their chat", async (destination) => {
    await press("verify_sub_testtoken", destination);
    await press("get_id", destination);
    expect(bot.answerCallbackQuery).toHaveBeenCalledTimes(2);
    expect(bot.lookup).not.toHaveBeenCalled();
    expect(bot.bindSessionChat).not.toHaveBeenCalled();
    expect(bot.sendTelegramMessage).not.toHaveBeenCalled();
    expect(bot.editTelegramMessageText).not.toHaveBeenCalled();
  });
});
