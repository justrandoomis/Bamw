import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendTelegramMessage } from "./telegram.server";
import {
  buildRechargeReviewKeyboard,
  notifyAdminCustomerMessage,
  notifyAdminDiscTrade,
  notifyAdminGameRequest,
  notifyAdminNewOrder,
  notifyAdminOtpChannelDown,
  notifyAdminUsedListing,
  notifyAdminWalletTopUp,
} from "./telegram-notifications.server";
import type { Order, ProductRequest } from "./types";

vi.mock("./telegram.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./telegram.server")>()),
  sendTelegramMessage: vi.fn(async () => ({ ok: true, result: { message_id: 25 } })),
  telegramPublicOrigin: () => "https://store.test",
  telegramMiniAppDeepLink: (target: string) => `https://t.me/testbot?startapp=${target}`,
}));
vi.mock("./telegram-admin.server", () => ({ telegramAdminIds: () => ["123456"] }));
vi.mock("./telegram-bindings.server", () => ({
  envBinding: () => null,
  readBindings: async () => new Map(),
}));
vi.mock("./telegram-support-reply.server", () => ({ rememberSupportLink: vi.fn() }));
vi.mock("./db.server", () => ({ getStoreSettings: async () => ({ usdExchangeRate: 1400 }) }));

const user = { id: "usr_1", name: "علي <أحمد>\n& محمد" };
const order: Order = {
  id: "ord_1",
  code: "BN-12345",
  userId: user.id,
  userName: user.name,
  threadId: "thr_1",
  status: "pending",
  paymentMethod: "cash_on_delivery",
  paymentStatus: "unpaid",
  total: 25000,
  currency: "IQD",
  needsAddress: true,
  createdAt: "",
  updatedAt: "",
  events: [],
  items: [
    {
      id: "line_1",
      productId: "prd_1",
      title: "Game <A>",
      kind: "physical",
      quantity: 2,
      unitPrice: 12500,
      meta: { optionName: "نسخة & قرص" },
    },
  ],
};

function card() {
  expect(sendTelegramMessage).toHaveBeenCalledOnce();
  const [, text, options] = vi.mocked(sendTelegramMessage).mock.calls[0]!;
  expect(options).toMatchObject({
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  });
  const buttons = (options?.reply_markup as { inline_keyboard: unknown[][] }).inline_keyboard;
  return { text, buttons };
}

describe("Telegram admin cards", () => {
  beforeEach(() => vi.clearAllMocks());

  it("puts payment first and offers the right thread, order and acknowledgement", async () => {
    await notifyAdminNewOrder({ user, order });
    const { text, buttons } = card();
    expect(text).toContain("<code>BN-12345</code>\n<b>25,000 د.ع</b> · الدفع عند الاستلام");
    expect(text).toContain("علي &lt;أحمد&gt; &amp; محمد");
    expect(text).toContain("Game &lt;A&gt;</b>\nنسخة &amp; قرص\nشحن · 2 × 12,500 د.ع");
    expect(buttons).toMatchObject([
      [
        { url: "https://store.test/admin?tab=messages&thread=thr_1", style: "primary" },
        { url: "https://t.me/testbot?startapp=order_ord_1" },
      ],
      [{ callback_data: "ord:ack:ord_1" }],
    ]);
  });

  it("omits pasted credentials from customer names before sending the order", async () => {
    await notifyAdminNewOrder({ user: { ...user, name: "password: secret123" }, order });
    expect(card().text).not.toContain("secret123");
  });

  it("never recommends a failing Telegram verification channel as its own backup", async () => {
    await notifyAdminOtpChannelDown({ channel: "telegram", status: 403, errorCode: "BLOCKED" });
    const [, text] = vi.mocked(sendTelegramMessage).mock.calls[0]!;
    expect(text).toContain("BLOCKED");
    expect(text).not.toMatch(/تلقائياً|ما زال يعمل|WaSender/);
  });

  it("does not offer reply or acknowledgement without an order conversation", async () => {
    await notifyAdminNewOrder({ user, order: { ...order, threadId: "" } });
    const { text, buttons } = card();
    expect(text).not.toContain("«رد»");
    expect(buttons).toMatchObject([[{ url: "https://store.test/admin?tab=orders" }, {}]]);
  });

  it("quotes customer text separately and escapes the inbox query parameter", async () => {
    await notifyAdminCustomerMessage({
      user,
      thread: { id: "support&A" },
      message: { text: "طلب <جديد>", senderRole: "user" },
    });
    const { text, buttons } = card();
    expect(text).toContain("<blockquote>طلب &lt;جديد&gt;</blockquote>");
    expect(buttons[0]?.[0]).toMatchObject({
      url: "https://store.test/admin?tab=messages&thread=support%26A",
    });
  });

  it("keeps the rate lock and separates review, private code display and decisions", async () => {
    await notifyAdminWalletTopUp({
      user,
      requestId: "rrq_1",
      method: "eshop_card",
      amount: 10,
      hasEshopCode: true,
      proofUrl: "/private-receipt",
    });
    const { text, buttons } = card();
    expect(text).toContain("$10");
    expect(text).toContain("14,000 د.ع");
    expect(text).not.toContain("/private-receipt");
    expect(buttons).toMatchObject([
      [
        { url: "https://t.me/testbot?startapp=wallet_rrq_1" },
        { url: "https://store.test/admin?tab=wallet_mgmt" },
      ],
      [{ callback_data: "rq:code:rrq_1" }],
      [
        { callback_data: "rq:ok:rrq_1:14000", style: "success" },
        { callback_data: "rq:no:rrq_1", style: "danger" },
      ],
    ]);
  });

  it("keeps navigation when callbacks cannot fit without truncating an id or quote", async () => {
    const id = "a".repeat(57);
    await notifyAdminNewOrder({ user, order: { ...order, id } });
    expect(card().buttons).toHaveLength(1);
    expect(buildRechargeReviewKeyboard(id, true, 14000).inline_keyboard).toHaveLength(1);
  });

  it("links to the staff queues and preserves selection of the requested game", async () => {
    await notifyAdminDiscTrade({ user, tradeId: "tr_1", gameName: "game", platform: "Switch" });
    expect(card().buttons).toMatchObject([
      [{ url: "https://store.test/admin?tab=services_disc_trades" }],
    ]);
    vi.clearAllMocks();
    await notifyAdminUsedListing({ user, listingId: "ls_1", priceIqd: 3000, title: "console" });
    expect(card().buttons).toMatchObject([[{ url: "https://store.test/admin?tab=used_listings" }]]);
    vi.clearAllMocks();
    const request = { id: "game&1", productName: "game", requestType: "new" } as ProductRequest;
    await notifyAdminGameRequest({ user, request });
    expect(card().buttons).toMatchObject([
      [{ url: "https://store.test/admin?tab=game_requests&gameRequest=game%261" }],
    ]);
  });
});
