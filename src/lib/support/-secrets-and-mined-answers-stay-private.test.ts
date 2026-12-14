// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
  The storage and the model are replaced: these tests are about what leaves
  this code — to Claude, into the knowledge base, into the assistant's context.
*/
const db = vi.hoisted(() => ({
  messages: [] as unknown[],
  store: {} as Record<string, unknown>,
  saved: undefined as unknown,
  threads: [] as unknown[],
}));
vi.mock("../db.server", () => ({
  getMessages: async () => db.messages,
  getRecentMessages: async () => db.messages,
  getStore: async () => db.store,
  updateStore: async (fn: (doc: Record<string, unknown>) => unknown) => {
    db.saved = fn(db.store);
  },
  listThreads: async () => db.threads,
  listOrdersByUser: async () => [],
  findUserById: async () => ({ id: "u1", name: "علي حسن", settings: {} }),
}));
vi.mock("../d1.server", () => ({ d1All: async () => [] }));

const claude = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[], reply: "" }));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status?: number;
  }
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static BadRequestError = class extends APIError {};
    static NotFoundError = class extends APIError {};
    messages = {
      create: async (request: Record<string, unknown>) => {
        claude.calls.push(request);
        return {
          stop_reason: "end_turn",
          content: [{ type: "text", text: claude.reply }],
          usage: { input_tokens: 1, output_tokens: 1 },
        };
      },
    };
  }
  return { default: Anthropic };
});

import {
  mineAllResolvedThreads,
  mineKnowledgeFromThread,
  containsUnsafeContent,
} from "./kb-mining.server";
import { looksLikeSecret, redactSecrets, detectSensitive } from "./sensitive";
import { historyForModel, understand } from "./understand.server";
import { findErrorCode } from "./normalize";
import { BUILTIN_ARTICLES } from "./kb";
import { emptyMemory, type SupportContext } from "./types";
import { buildSupportContext } from "../support-context.server";

const ctx = (): SupportContext => ({
  lang: "ar",
  orders: [],
  products: [{ id: "p1", title: "ماريو كارت", price: 45000, kind: "account" }],
  articles: BUILTIN_ARTICLES,
  memory: emptyMemory(),
});

describe("a secret in a message is recognised", () => {
  it.each([
    "رقم البطاقة 4111-1111-1111-1111",
    "4111 1111 1111 1111",
    "الباسورد مالتي Ahmed@2024 والايميل ahmed@gmail.com ما يدخل",
    "الباسورد: Banana 2024 xyz!",
    "Your password is Hunter2",
    "كلمة السر الجديده Zz_99xx",
    "الرقم اللي ورا البطاقة 123",
    "cvv 456",
  ])("«%s»", (text) => {
    expect(looksLikeSecret(text)).toBe(true);
    expect(detectSensitive(text)).toBe("secret");
  });

  it.each([
    "نسيت الباسورد مال حسابي بالموقع",
    "الباسورد غلط",
    "my password is wrong",
    "مشكلة بالحساب الايشوب يطلب باسورد",
    "BN-482913",
    "2137-8056",
    "07701234567",
    "سعر ماريو كارت 45000",
  ])("not «%s»", (text) => {
    expect(looksLikeSecret(text)).toBe(false);
  });

  it("redacts the secret and keeps the rest", () => {
    const out = redactSecrets(
      "رقم البطاقة 4111-1111-1111-1111 والباسورد: Banana 2024 xyz! ما يدخل",
    );
    expect(out).not.toMatch(/4111|Banana|2024|xyz/);
    expect(out).toContain("ما يدخل");
  });

  it("a card number is not read as a device error code", () => {
    expect(findErrorCode("رقم البطاقة 4111-1111-1111-1111")).toBeUndefined();
    expect(findErrorCode("يطلع خطأ 2137-8056")).toBe("2137-8056");
  });
});

describe("the AI model", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    claude.calls.length = 0;
    claude.reply = JSON.stringify({
      intent: "greeting",
      response: "أهلاً",
      matchedProductIds: [],
      articleId: null,
      orderCode: null,
      errorCode: null,
      suggestions: [],
      needsHuman: false,
    });
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it("is not called with another provider's key", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GEMINI_API_KEY = "gemini-key";
    process.env.LOVABLE_API_KEY = "lovable-key";
    expect(await understand("مرحبا", ctx(), [])).toBeUndefined();
    expect(claude.calls).toHaveLength(0);
  });

  it("never receives a message carrying a secret", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    expect(await understand("الباسورد مالتي Ahmed@2024", ctx(), [])).toBeUndefined();
    expect(claude.calls).toHaveLength(0);
  });

  it("gets a token cap, the message once and no hard-coded shop facts", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const hint = await understand("مرحبا", ctx(), [
      { role: "user", text: "رقم البطاقة 4111-1111-1111-1111" },
      { role: "assistant", text: "لا ترسل" },
      { role: "user", text: "مرحبا" },
    ]);
    expect(hint?.intent).toBe("greeting");
    const call = claude.calls[0] as {
      max_tokens: number;
      system: { text: string }[];
      messages: { content: { text: string }[] }[];
    };
    expect(call.max_tokens).toBeGreaterThan(0);

    const turn = call.messages[0]!.content[0]!.text;
    const customer = JSON.parse(turn.slice("CUSTOMER\n".length, turn.indexOf("\n\nMESSAGE\n"))) as {
      conversation: { text: string }[];
    };
    expect(customer.conversation.map((item) => item.text)).toEqual(["رقم البطاقة •••", "لا ترسل"]);
    expect(JSON.stringify(call)).not.toContain("4111");

    // The shop's facts come from its settings, never from the instructions.
    const instructions = call.system[0]!.text.split("\n\nSHOP FACTS\n\n")[0]!;
    expect(instructions).not.toMatch(/24-48h|lifetime|ZainCash|AsiaPay|Visa/);
    expect(instructions).toMatch(/never ask for/i);
  });

  it("history keeps earlier turns and drops only the repeated current message", () => {
    const out = historyForModel("وين طلبي", [
      { role: "user", text: "مرحبا" },
      { role: "assistant", text: "أهلاً" },
      { role: "user", text: "وين طلبي" },
    ]);
    expect(out.map((item) => item.text)).toEqual(["مرحبا", "أهلاً"]);
  });
});

describe("knowledge mined from staff chats", () => {
  const thread = { id: "t1", status: "closed", mode: "RESOLVED", userName: "محمد جاسم" } as never;
  const say = (senderRole: string, text: string) => ({ senderRole, body: { text } });

  beforeEach(() => {
    db.saved = undefined;
    db.store = { settings: { kbArticles: [] } };
    db.threads = [thread];
  });

  it.each([
    "هلا احمد، تفضل بيانات حسابك الجديد الايميل: ali.k@gmail.com والباسورد: Banana 2024 xyz! وسجل دخول على الجهاز وارسل صورة",
    "حبيبي محمد جاسم حسن رقمك 07701234567 وعنوانك بغداد الكرادة شارع 62 قرب جامع الرحمن، المندوب يوصلك باجر",
    "Your password is Hunter2 and the account email is kid1999 at gmail dot com, sign in on the Switch now please",
  ])("drops a pair whole when it holds personal data: %s", (text) => {
    expect(containsUnsafeContent(text, "محمد جاسم")).toBe(true);
  });

  it("keeps only safe pairs, and they wait for an admin", async () => {
    db.messages = [
      say("user", "اللعبة تطلب انترنت كل مرة شسوي"),
      say("admin", "شغل وضع الطيران قبل فتح اللعبة وراح تشتغل بدون انترنت"),
      say("user", "ما اكدر ادخل للحساب"),
      say("admin", "الايميل: ali.k@gmail.com والباسورد: Banana 2024 xyz! جرب هسه"),
      say("user", "ممكن توصلوه للبيت"),
      say("admin", "اكيد، عنوانك بغداد الكرادة شارع 62 قرب جامع الرحمن"),
    ];
    const items = await mineKnowledgeFromThread(thread);
    expect(items).toHaveLength(1);
    expect(items[0]!.status).toBe("pending_review");

    await mineAllResolvedThreads();
    const saved = db.saved as { settings: { kbArticles: { status: string; steps: string }[] } };
    expect(saved.settings.kbArticles).toHaveLength(1);
    expect(saved.settings.kbArticles[0]!.status).toBe("pending_review");
    expect(JSON.stringify(saved)).not.toMatch(/Banana|gmail|الكرادة/);
  });
});

describe("the assistant's context", () => {
  it("holds only public products, the published policy, real top-up methods and delivery fees", async () => {
    db.messages = [];
    db.store = {
      products: [
        { id: "v", title: "ظاهر", price: 1000, kind: "account" },
        { id: "h", title: "مخفي", price: 1000, kind: "account", isHidden: true },
        { id: "d", title: "مسودة", price: 1000, kind: "account", visibility: "draft" },
        { id: "s", title: "موقوف", price: 1000, kind: "account", status: "موقوف" },
      ],
      settings: { deliveryBase: 6000, deliveryExceptions: [{ city: "البصرة", price: 9000 }] },
    };
    const context = await buildSupportContext({
      user: { id: "u1", name: "علي" } as never,
      thread: { id: "t1" } as never,
    });
    expect(context.products.map((p) => p.id)).toEqual(["v"]);
    expect(context.delivery).toEqual({ base: 6000, cities: [{ city: "البصرة", price: 9000 }] });
    expect(context.topUpMethods).not.toContain("crypto");
    expect(context.topUpMethods).toContain("zain_cash");
    expect(context.policies?.some((p) => p.key === "policy_no_refund" && p.summary)).toBe(true);
  });
});
