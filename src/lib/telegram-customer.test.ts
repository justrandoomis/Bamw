import { describe, expect, it } from "vitest";
import { customerReceipt } from "./telegram-customer.server";
import { telegramMiniAppDeepLink } from "./telegram.server";

const game = {
  id: "line_1",
  productId: "game_1",
  title: "Game <One> & Two",
  quantity: 2,
  unitPrice: 12500,
  kind: "game" as const,
  unitCost: 8000,
  meta: { optionName: "نسخة\nخاصة", password: "never-forward-me" },
};
const receipt = {
  id: "ord_7",
  code: "BN-123456",
  paymentMethod: "wallet" as const,
  paymentStatus: "paid" as const,
  total: 23000,
  discountAmount: 2000,
  items: [game],
};

describe("the Telegram receipt handed to the buyer", () => {
  it("uses the checkout total, keeps secrets out, and opens this order", () => {
    const { text, options } = customerReceipt(receipt, 0);
    expect(text).toContain("<code>BN-123456</code>");
    expect(text).toContain("Game &lt;One&gt; &amp; Two · نسخة خاصة × 2");
    expect(text).toContain("الخصم  2,000 د.ع");
    expect(text).toContain("<b>23,000 د.ع</b>");
    expect(text).toContain("مدفوع من المحفظة");
    expect(text).toContain("مشترياتك الرقمية");
    expect(text).not.toMatch(/8,000|never-forward-me|التوصيل|المندوب/);
    expect(options).toMatchObject({
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: {
        inline_keyboard: [
          [
            { url: telegramMiniAppDeepLink("order_ord_7"), style: "primary" },
            { copy_text: { text: receipt.code } },
          ],
        ],
      },
    });
  });

  it("tells a cash buyer to pay the courier, with the delivery fee already in the total", () => {
    const { text } = customerReceipt(
      {
        ...receipt,
        items: [{ ...game, kind: "physical" }],
        paymentStatus: "unpaid",
        paymentMethod: "cash_on_delivery",
        total: 28000,
      },
      5000,
    );
    expect(text).toContain("التوصيل  5,000 د.ع");
    expect(text).toContain("<b>28,000 د.ع</b>");
    expect(text).toContain("الدفع عند الاستلام");
    expect(text).toContain("للمندوب");
    expect(text).not.toMatch(/محفظة|تحويل|رقمية|33,000/);
  });

  it("keeps large carts readable and distinguishes mixed orders", () => {
    const items = Array.from({ length: 49 }, () => ({ ...game, title: "🎮".repeat(5000) }));
    const { text } = customerReceipt(
      {
        ...receipt,
        items: [...items, { ...game, kind: "physical" }],
      },
      0,
    );
    expect(text).toContain("47");
    expect(text).toContain("وشحن");
    expect(text).not.toContain("�");
    expect(text.length).toBeLessThan(1600);
  });
});
