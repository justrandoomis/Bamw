// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
  The SDK is replaced: no request leaves this test. What is checked is the
  request this code builds for Claude and what it does with every kind of
  answer — a good one is used, anything else hands the message to the
  scripted engine.
*/
const sdk = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  options: [] as Record<string, unknown>[],
  clients: [] as Record<string, unknown>[],
  next: undefined as unknown,
}));

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status?: number;
    constructor(status?: number) {
      super("api error");
      this.status = status;
    }
  }
  class AuthenticationError extends APIError {}
  class PermissionDeniedError extends APIError {}
  class BadRequestError extends APIError {}
  class NotFoundError extends APIError {}
  class APIConnectionTimeoutError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = AuthenticationError;
    static PermissionDeniedError = PermissionDeniedError;
    static BadRequestError = BadRequestError;
    static NotFoundError = NotFoundError;
    static APIConnectionTimeoutError = APIConnectionTimeoutError;
    constructor(options: Record<string, unknown>) {
      sdk.clients.push(options);
    }
    messages = {
      create: async (body: Record<string, unknown>, options: Record<string, unknown>) => {
        sdk.calls.push(body);
        sdk.options.push(options);
        if (sdk.next instanceof Error) throw sdk.next;
        return sdk.next;
      },
    };
  }
  return { default: Anthropic };
});

import Anthropic from "@anthropic-ai/sdk";
import { BUILTIN_ARTICLES } from "./kb";
import { supportAnswer } from "./engine";
import { emptyMemory, type SupportContext } from "./types";
import {
  CATALOGUE_MAX_CHARS,
  catalogueBlock,
  customerTurn,
  stableSupportPrompt,
  understand,
} from "./understand.server";
import {
  DEFAULT_MODEL,
  EFFORT,
  MAX_RETRIES,
  resetClaudeBreaker,
  TIMEOUT_MS,
} from "./claude.server";

const Errors = Anthropic as unknown as Record<string, new (status?: number) => Error>;

const ctx = (over: Partial<SupportContext> = {}): SupportContext => ({
  lang: "ar",
  userName: "علي حسن",
  orders: [],
  products: [
    { id: "p1", title: "ماريو كارت", titleEn: "Mario Kart", price: 45000, kind: "account" },
  ],
  articles: BUILTIN_ARTICLES,
  memory: emptyMemory(),
  delivery: { base: 5000, cities: [{ city: "البصرة", price: 8000 }] },
  policies: [{ key: "policy_no_refund", title: "الاسترجاع", body: "لا يوجد استرجاع بعد التسليم." }],
  wallet: {
    balance: 20000,
    currency: "IQD",
    bananaBalance: 3,
    pendingTopUps: [],
    recentTransactions: [],
  },
  ...over,
});

const answer = (text: string, stop = "end_turn") => ({
  stop_reason: stop,
  content: [
    { type: "thinking", thinking: "", signature: "sig" },
    { type: "text", text },
  ],
  usage: {
    input_tokens: 120,
    output_tokens: 80,
    cache_read_input_tokens: 1400,
    cache_creation_input_tokens: 0,
  },
});

const good = {
  intent: "price_question",
  response: "سعر ماريو كارت 45,000 د.ع ويُسلَّم في المحادثة بعد الدفع.",
  matchedProductIds: ["p1", "not-in-the-catalogue"],
  articleId: null,
  orderCode: null,
  errorCode: null,
  suggestions: ["شلون ادفع؟", "شنو الفرق بين الحساب الاساسي والثانوي؟"],
  needsHuman: false,
};

const saved = { ...process.env };
beforeEach(() => {
  sdk.calls.length = 0;
  sdk.options.length = 0;
  sdk.next = answer(JSON.stringify(good));
  resetClaudeBreaker();
  delete process.env.ANTHROPIC_MODEL;
  process.env.ANTHROPIC_API_KEY = "test-key";
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...saved };
  vi.restoreAllMocks();
});

describe("when Claude is asked at all", () => {
  it("without ANTHROPIC_API_KEY nothing is sent and the rules answer", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GEMINI_API_KEY = "old-key";
    const hint = await understand("بيش ماريو كارت", ctx(), []);
    expect(hint).toBeUndefined();
    expect(sdk.calls).toHaveLength(0);
    expect(supportAnswer("بيش ماريو كارت", ctx(), hint).trace.reason).not.toBe(
      "ai_generated_response",
    );
  });

  it("a message carrying a password is never sent", async () => {
    expect(await understand("الباسورد مالتي Ahmed@2024", ctx(), [])).toBeUndefined();
    expect(sdk.calls).toHaveLength(0);
  });
});

describe("the request", () => {
  it("uses Claude Haiku 5.5 by default, low effort, a JSON schema and a short cap", async () => {
    await understand("بيش ماريو كارت", ctx(), []);
    const body = sdk.calls[0] as Record<string, any>;
    expect(DEFAULT_MODEL).toBe("claude-haiku-5-5");
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.output_config.effort).toBe(EFFORT);
    expect(EFFORT).toBe("low");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.additionalProperties).toBe(false);
    expect(body.max_tokens).toBeGreaterThanOrEqual(1000);
    expect(body.max_tokens).toBeLessThanOrEqual(4000);
    // No sampling parameters and no prefill: both are 400s on this model.
    expect(body).not.toHaveProperty("temperature");
    expect(body.messages.at(-1).role).toBe("user");
  });

  it("ANTHROPIC_MODEL overrides the model", async () => {
    process.env.ANTHROPIC_MODEL = "claude-sonnet-5-5";
    await understand("بيش ماريو كارت", ctx(), []);
    expect((sdk.calls[0] as Record<string, unknown>).model).toBe("claude-sonnet-5-5");
  });

  it("has a time limit and at most one retry", async () => {
    await understand("بيش ماريو كارت", ctx(), []);
    expect(sdk.clients.at(-1)).toMatchObject({ timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
    expect(TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    expect(MAX_RETRIES).toBeLessThanOrEqual(1);
    expect(sdk.options[0]?.["signal"]).toBeInstanceOf(AbortSignal);
  });

  it("puts the cache breakpoint on the shop's part, and the customer after it", async () => {
    await understand("بيش ماريو كارت", ctx(), [{ role: "user", text: "مرحبا" }]);
    const body = sdk.calls[0] as Record<string, any>;
    expect(body.system).toHaveLength(1);
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });

    const stable: string = body.system[0].text;
    expect(stable).toContain("SHOP FACTS");
    expect(stable).toContain("البصرة");
    // Nothing about this customer or this message is in the cached part.
    expect(stable).not.toContain("علي حسن");
    expect(stable).not.toContain("بيش ماريو كارت");
    expect(stable).not.toContain("20000");
    // The whole public catalogue is in the cached part (owner, 2026-12-15).
    expect(stable).toContain("p1 | ماريو كارت | Mario Kart | 45000 | account");

    const turn: string = body.messages[0].content[0].text;
    expect(turn).toContain("علي حسن");
    expect(turn).toContain("بيش ماريو كارت");
    expect(body.messages[0].content[0]).not.toHaveProperty("cache_control");
  });

  it("the shop's part is the same bytes for two customers and two messages", () => {
    const one = stableSupportPrompt(ctx());
    const two = stableSupportPrompt(
      ctx({ userName: "زينب", lang: "en", orders: [], wallet: undefined }),
    );
    expect(two).toBe(one);
    expect(one).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("reflects the saved trade setting while retaining the pause for older contexts", () => {
    const paused = "new trade-in requests are paused";
    expect(stableSupportPrompt(ctx())).toContain(paused);
    expect(stableSupportPrompt(ctx({ discTradePaused: true }))).toContain(paused);
    const open = stableSupportPrompt(ctx({ discTradePaused: false }));
    expect(open).not.toContain(paused);
    expect(open).toContain("wallet credit or an offline game at /disc_trade");
  });

  it("names the reply language per message, outside the cached part", () => {
    expect(customerTurn("how much is mario kart", ctx(), [])).toContain("en (English)");
    expect(customerTurn("بەخێربێیت، نرخی چەندە", ctx(), [])).toContain("ckb");
    expect(customerTurn("fiyatı ne kadar", ctx({ lang: "tr" }), [])).toContain("tr (Turkish)");
    expect(customerTurn("بيش", ctx(), [])).toContain("ar (Arabic)");
  });

  it("logs token counts in one line and never the customer's words", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await understand("بيش ماريو كارت", ctx(), []);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toMatch(/in=120 out=80 cache_read=1400 cache_write=0/);
    expect(line).not.toMatch(/ماريو|علي|45,000/);
  });
});

describe("the answer", () => {
  it("a valid reply is checked and used", async () => {
    const hint = await understand("بيش ماريو كارت", ctx(), []);
    expect(hint).toMatchObject({
      intent: "price_question",
      productId: "p1",
      matchedProductIds: ["p1"],
      needsHuman: false,
    });
    expect(hint?.generatedSuggestions).toHaveLength(2);
    const reply = supportAnswer("بيش ماريو كارت", ctx(), hint);
    expect(reply.trace.reason).toBe("ai_generated_response");
    expect(reply.text).toBe(good.response);
  });

  it.each([
    ["a refusal", () => answer("", "refusal")],
    ["a reply cut off at max_tokens", () => answer('{"intent":"greeting","resp', "max_tokens")],
    ["text that is not JSON", () => answer("أهلاً بك")],
    ["JSON without a reply", () => answer(JSON.stringify({ ...good, response: "" }))],
    ["no text block at all", () => ({ ...answer(""), content: [] })],
  ])("%s falls back to the rules", async (_label, make) => {
    sdk.next = make();
    const hint = await understand("بيش ماريو كارت", ctx(), []);
    expect(hint).toBeUndefined();
    expect(supportAnswer("بيش ماريو كارت", ctx(), hint).trace.reason).not.toBe(
      "ai_generated_response",
    );
  });

  it("a timeout falls back, and the next messages skip Claude for a while", async () => {
    sdk.next = new Errors["APIConnectionTimeoutError"]!();
    expect(await understand("بيش ماريو كارت", ctx(), [])).toBeUndefined();
    expect(sdk.calls).toHaveLength(1);

    sdk.next = answer(JSON.stringify(good));
    expect(await understand("بيش ماريو كارت", ctx(), [])).toBeUndefined();
    expect(sdk.calls).toHaveLength(1);

    resetClaudeBreaker();
    expect(await understand("بيش ماريو كارت", ctx(), [])).toBeDefined();
    expect(sdk.calls).toHaveLength(2);
  });

  it("a rejected key falls back without throwing", async () => {
    sdk.next = new Errors["AuthenticationError"]!(401);
    expect(await understand("بيش ماريو كارت", ctx(), [])).toBeUndefined();
  });

  it("a reply that breaks the guard is not shown even though it is valid JSON", async () => {
    sdk.next = answer(JSON.stringify({ ...good, response: "راح نرجعلك المبلغ كامل." }));
    const hint = await understand("ابي ارجع فلوسي", ctx(), []);
    expect(hint?.generatedResponse).toBeDefined();
    expect(supportAnswer("ابي ارجع فلوسي", ctx(), hint).trace.reason).not.toBe(
      "ai_generated_response",
    );
  });
});

describe("the catalogue in the cached part", () => {
  it("lists every product once, one line each, and stops at the size cap", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: `p${i}`,
      title: `لعبة رقم ${i} | مع فاصل`,
      titleEn: `Game ${i}`,
      price: 10000 + i,
      kind: "account" as const,
    }));
    const block = catalogueBlock(ctx({ products: many }));
    expect(block.length).toBeLessThanOrEqual(CATALOGUE_MAX_CHARS);
    const lines = block.split("\n");
    expect(lines[0]).toBe("p0 | لعبة رقم 0 مع فاصل | Game 0 | 10000 | account | ");
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.length).toBeGreaterThan(1000);
  });
});
