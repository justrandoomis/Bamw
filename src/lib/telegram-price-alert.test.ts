import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyStore, invalidateStoreCache, updateStore } from "./db.server";
import { sendTelegramMessage } from "./telegram.server";
import type { Product } from "./types";

vi.mock("./d1.server", () => ({
  getD1: () => null,
  d1First: vi.fn(),
  d1All: vi.fn(),
  d1Run: vi.fn(),
}));
vi.mock("./storage.server", () => ({
  mutateJson: vi.fn(),
  readJson: async (key: string) =>
    key === "store.json"
      ? { ...emptyStore, products: [original] }
      : [
          { id: "buyer", favorites: [original.id] },
          { id: "other", favorites: ["another"] },
          {
            id: "muted",
            favorites: [original.id],
            settings: { notifications: { promotions: false } },
          },
        ],
}));
vi.mock("./telegram-notifications.server", () => ({
  getUserTelegramChatId: async (id: string) => `chat-${id}`,
}));
vi.mock("./telegram.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./telegram.server")>()),
  sendTelegramMessage: vi.fn(async () => ({ ok: true })),
  telegramPublicOrigin: () => "https://store.test",
}));

const original: Product = {
  id: "game 1",
  title: "Game <B>\n& Friends",
  price: 30000,
  options: [{ id: "basic", name: "عادي", price: 25000 }],
  stock: 1,
  status: "نشط",
  categoryId: "games",
};

async function save(patch: Partial<Product>) {
  await updateStore((current) => ({ ...current, products: [{ ...original, ...patch }] }));
}

describe("Telegram price alerts for favourites", () => {
  beforeEach(() => {
    invalidateStoreCache();
    vi.clearAllMocks();
  });

  it("compares storefront prices and opens the exact product for opted-in watchers only", async () => {
    await save({ price: 21000 });
    expect(sendTelegramMessage).toHaveBeenCalledOnce();
    const [chat, text, options] = vi.mocked(sendTelegramMessage).mock.calls[0]!;
    expect(chat).toBe("chat-buyer");
    expect(text).toContain("Game &lt;B&gt; &amp; Friends");
    expect(text).toContain("25,000 د.ع");
    expect(text).toContain("<b>21,000 د.ع</b>");
    expect(text).toContain("التوفير  <b>4,000 د.ع</b>");
    expect(options).toMatchObject({
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: {
        inline_keyboard: [[{ web_app: { url: "https://store.test/product/game%201" } }]],
      },
    });
  });

  it("does not advertise savings when the price rises", async () => {
    await save({ price: 32000, options: [] });
    const [, text] = vi.mocked(sendTelegramMessage).mock.calls[0]!;
    expect(text).toContain("ارتفع السعر");
    expect(text).not.toContain("التوفير");
  });

  it("skips hidden, unpriced and unchanged listings", async () => {
    await save({ price: 27000 });
    await save({ price: 14000, isHidden: true });
    await save({ price: 0, options: [] });
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
});
