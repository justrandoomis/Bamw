// @vitest-environment node
import { describe, expect, it } from "vitest";

import { supportAnswer, generatedReplyIsSafe, paymentAnswer } from "./engine";
import { detect } from "./intent";
import { articlesFromAdmin, articlesFromGuides, BUILTIN_ARTICLES } from "./kb";
import { detectLang } from "./normalize";
import { emptyMemory, type SafeOrder, type SafeProduct, type SupportContext } from "./types";
import { TOPUP_METHODS } from "../../components/wallet/methods";
import { supportAnswer as clientAnswer } from "../support";

/**
 * Real customer phrasings, Iraqi dialect first, and what the assistant must do
 * with each. Every row was a wrong answer once: a greeting that swallowed the
 * question, «احد» inside «واحد» handing a shopper to staff, a city name that
 * showed the customer's own order card, a cancel request answered with the
 * order status.
 */

const products: SafeProduct[] = [
  {
    id: "p1",
    title: "ماريو كارت 8 ديلوكس",
    titleEn: "Mario Kart 8 Deluxe",
    price: 45000,
    kind: "account",
  },
  {
    id: "p2",
    title: "زيلدا بريث اوف ذا وايلد",
    titleEn: "The Legend of Zelda Breath of the Wild",
    price: 40000,
    kind: "account",
  },
  { id: "p3", title: "فيفا 24", titleEn: "EA Sports FC 24", price: 35000, kind: "account" },
  { id: "p4", title: "يد تحكم برو", titleEn: "Pro Controller", price: 90000, kind: "accessory" },
  {
    id: "p5",
    title: "جهاز سويتش OLED",
    titleEn: "Nintendo Switch OLED",
    price: 480000,
    kind: "hardware",
  },
  { id: "p6", title: "بوكيمون سكارليت", titleEn: "Pokemon Scarlet", price: 50000, kind: "account" },
];

const unpaidOrder: SafeOrder = {
  id: "o1",
  code: "BN-482913",
  status: "pending",
  paymentStatus: "unpaid",
  total: 45000,
  currency: "IQD",
  needsAddress: false,
  hasAddress: false,
  items: [
    { id: "i1", productId: "p1", title: "ماريو كارت 8 ديلوكس", kind: "account", quantity: 1 },
  ],
  createdAt: "",
  updatedAt: "",
};

function ctx(extra: Partial<SupportContext> = {}, withOrders = true): SupportContext {
  return {
    lang: "ar",
    userName: "احمد علي",
    orders: withOrders ? [unpaidOrder] : [],
    products,
    articles: BUILTIN_ARTICLES,
    memory: emptyMemory(),
    wallet: {
      balance: 5000,
      currency: "IQD",
      bananaBalance: 120,
      pendingTopUps: [],
      recentTransactions: [],
    },
    ...extra,
  };
}

type Row = {
  message: string;
  intent: string;
  reason?: string;
  escalate?: boolean;
  orders?: boolean;
  /** text that must NOT appear in the answer */
  not?: RegExp;
  /** text that must appear in the answer */
  has?: RegExp;
};

const TABLE: Row[] = [
  // 1. A greeting no longer swallows the question.
  { message: "شلون اشحن المحفظة", intent: "banana_wallet", reason: "wallet_topup_methods" },
  {
    message: "مرحبا اريد اعرف وين وصل طلبي",
    intent: "order_where",
    reason: "order_status_from_order_data",
  },
  { message: "السلام عليكم عندي مشكلة", intent: "unknown", reason: "problem_needs_kind" },
  { message: "هاي اللعبة بكم", intent: "price_question" },
  { message: "Is this available on switch lite?", intent: "product_search", not: /^Hello/ },
  { message: "السلام عليكم", intent: "greeting", reason: "greeting" },
  { message: "هلو", intent: "greeting" },
  { message: "شكرا", intent: "thanks" },

  // 5/6. Human requests found; no hand-off from «واحد» or «supported».
  { message: "اريد اكلم الادارة", intent: "human_agent", escalate: true },
  { message: "اريد احجي ويا موظف", intent: "human_agent", escalate: true },
  { message: "اريد اكلم صاحب المتجر", intent: "human_agent", escalate: true },
  { message: "خدمة العملاء وينهم", intent: "human_agent", escalate: true },
  { message: "ليش محد يرد", intent: "human_agent", escalate: true },
  { message: "الادمن ما يرد", intent: "human_agent", escalate: true },
  { message: "انتو نصابين ما وصلني الحساب", intent: "human_agent", escalate: true, orders: false },
  { message: "اريد اشتري واحد ماريو كارت", intent: "product_search", escalate: false },
  { message: "is it supported on switch lite", intent: "unknown", escalate: false },

  // 10. Cancel/refund: found, ahead of the order, never promised, handed over.
  {
    message: "اريد الغي الطلب",
    intent: "refund_cancel",
    reason: "refund_to_staff",
    escalate: true,
    not: /مجاناً|يمكن إلغاء/,
  },
  { message: "رجعولي فلوسي", intent: "refund_cancel", escalate: true },
  { message: "ابي ارجع اللعبة", intent: "refund_cancel", escalate: true },

  // 11. Word clashes.
  {
    message: "اكدر ادفع رصيد اسيا؟",
    intent: "payment_how",
    reason: "faq_payment",
    not: /آسيا باي|AsiaPay/,
  },
  { message: "توصلون للبصرة؟", intent: "delivery_info", not: /BN-482913/ },
  { message: "هل اكو توصيل لاربيل وبكم", intent: "delivery_info", not: /BN-482913/ },

  // 4. «الحساب» alone is not a credentials question; site login gets reset steps.
  {
    message: "نسيت الباسورد مال حسابي بالموقع",
    intent: "site_login",
    reason: "site_password_reset",
    has: /\/auth/,
  },
  { message: "الحساب ما يشتغل", intent: "account_login_problem", not: /قيد التجهيز/ },
  {
    message: "ما وصلني الحساب",
    intent: "account_credentials",
    reason: "credentials_no_order",
    orders: false,
    not: /قيد التجهيز/,
  },
  {
    message: "ما وصلني الحساب",
    intent: "account_credentials",
    reason: "credentials_order_unpaid",
    has: /لم يُدفع/,
  },

  // 13. A bare order code is a lookup, answered in Arabic.
  {
    message: "BN-482913",
    intent: "order_status",
    reason: "order_status_from_order_data",
    has: /طلبك BN-482913/,
  },
  {
    message: "BN-999999",
    intent: "order_status",
    reason: "order_code_not_found",
    not: /BN-482913/,
  },
  { message: "متوفرة يد تحكم برو؟", intent: "product_search", reason: "catalogue_match" },

  // 9. Secrets are refused before anything else reads them.
  {
    message: "رقم البطاقة 4111-1111-1111-1111",
    intent: "unknown",
    reason: "sensitive_secret",
    has: /لا ترسل/,
  },
  {
    message: "الباسورد مالتي Ahmed@2024 والايميل ahmed@gmail.com ما يدخل",
    intent: "unknown",
    reason: "sensitive_secret",
  },

  // English phrasing.
  { message: "how much is mario kart", intent: "price_question", reason: "catalogue_match" },
  { message: "the game is not working", intent: "game_not_opening" },
];

describe("Iraqi customer messages get the right answer", () => {
  for (const row of TABLE) {
    it(`«${row.message}» → ${row.intent}${row.reason ? ` / ${row.reason}` : ""}`, () => {
      const reply = supportAnswer(row.message, ctx({}, row.orders ?? true));
      expect(reply.trace.intent).toBe(row.intent);
      if (row.reason) expect(reply.trace.reason).toBe(row.reason);
      if (row.escalate !== undefined) expect(reply.escalate).toBe(row.escalate);
      if (row.not) expect(reply.text).not.toMatch(row.not);
      if (row.has) expect(reply.text).toMatch(row.has);
    });
  }

  it("a named accessory comes back alone, without a console beside it", () => {
    const reply = supportAnswer("متوفرة يد تحكم برو؟", ctx());
    expect(reply.cards.map((card) => (card.kind === "product" ? card.id : ""))).toEqual(["p4"]);
  });

  it("a generic accessory question lists accessories before consoles", () => {
    const found = detect("اريد اكسسوارات", ctx()).products;
    expect(found[0]?.kind).toBe("accessory");
    expect(found.some((p) => p.kind === "hardware")).toBe(false);
  });
});

describe("payment is answered from the checkout's own data", () => {
  it("names every wallet top-up method the shop lists, and nothing it does not take", () => {
    const text = supportAnswer("شلون ادفع", ctx()).text;
    for (const method of TOPUP_METHODS.filter((m) => m.key !== "crypto")) {
      expect(text).toContain(method.label);
    }
    expect(text).not.toMatch(/FIB|المصرف العراقي الأول|آسيا باي|AsiaPay|فيزا/);
  });

  it("offers crypto only when the settings name an address", () => {
    expect(paymentAnswer(ctx(), "ar")).not.toContain("عملات رقمية");
    expect(paymentAnswer(ctx({ topUpMethods: ["zain_cash", "crypto"] }), "ar")).toContain(
      "عملات رقمية",
    );
  });

  it("allows cash on delivery for a console and never for a digital game", () => {
    const console = products.find((p) => p.id === "p5")!;
    const game = products.find((p) => p.id === "p1")!;
    expect(paymentAnswer(ctx(), "ar", console)).toMatch(/عند الاستلام أيضاً/);
    expect(paymentAnswer(ctx(), "ar", game)).toMatch(/من المحفظة فقط/);
  });
});

describe("delivery questions use the shop's delivery settings", () => {
  it("quotes the per-city fee when the city is in the owner's list", () => {
    const reply = supportAnswer(
      "توصلون للبصرة؟",
      ctx({ delivery: { base: 5000, cities: [{ city: "البصرة", price: 8000 }] } }),
    );
    expect(reply.text).toContain("8,000");
    expect(reply.cards).toEqual([]);
  });

  it("invents no fee and no delivery time without settings", () => {
    const reply = supportAnswer("توصلون للبصرة؟", ctx());
    expect(reply.text).not.toMatch(/\d/);
    expect(reply.text).not.toMatch(/ساعة|ساعات|يوم|أيام/);
  });
});

describe("the assistant hands over instead of going round in circles", () => {
  it("escalates on the second message in a row it cannot place", () => {
    const first = supportAnswer("قسم بالله ما فاهم", ctx());
    expect(first.trace.reason).toBe("unknown_intent");
    expect(first.escalate).toBe(false);
    const second = supportAnswer("طيب شسوي هسه", ctx({ memory: first.memory }));
    expect(second.escalate).toBe(true);
    expect(second.trace.reason).toBe("unknown_twice");
    expect(second.text).toMatch(/أحوّلك لموظف/);
  });

  it("an answered message in between resets the count", () => {
    const first = supportAnswer("قسم بالله ما فاهم", ctx());
    const placed = supportAnswer("شلون ادفع", ctx({ memory: first.memory }));
    const again = supportAnswer("طيب شسوي هسه", ctx({ memory: placed.memory }));
    expect(again.escalate).toBe(false);
  });
});

describe("language", () => {
  it("a code or a number does not switch an Arabic conversation to English", () => {
    expect(detectLang("BN-482913", "ar")).toBe("ar");
    expect(detectLang("2137-8056", "ar")).toBe("ar");
  });

  it("Sorani in Arabic script is answered in Arabic, not Kurmanji Latin", () => {
    expect(detectLang("سڵاو نرخی ماریۆ کارت چەندە", "ar")).toBe("ar");
    expect(detectLang("سڵاو نرخی ماریۆ کارت چەندە", "ku")).toBe("ar");
    const reply = supportAnswer("سڵاو نرخی ماریۆ کارت چەندە", ctx({ lang: "ku" }));
    expect(reply.text).toMatch(/[؀-ۿ]/);
  });
});

describe("knowledge-base articles", () => {
  it("a disabled or pending article never answers", () => {
    const rows = articlesFromAdmin([
      { id: "a", title: "live", steps: "x" },
      { id: "b", title: "off", steps: "x", status: "disabled" },
      { id: "c", title: "mined", steps: "x", status: "pending_review" },
      { id: "d", title: "approved", steps: "x", status: "approved" },
    ]);
    expect(rows.map((row) => row.id)).toEqual(["a", "d"]);
  });

  it("guide ids cannot collide with admin article ids", () => {
    const admin = articlesFromAdmin([{ title: "one", steps: "x" }]);
    const guides = articlesFromGuides([{ title: "two", body: "y" }]);
    expect(admin[0]!.id).not.toBe(guides[0]!.id);
  });

  it("an article marked escalate hands over after its steps", () => {
    const articles = [
      ...BUILTIN_ARTICLES,
      ...articlesFromAdmin([
        {
          id: "kb_admin_ban",
          title: "الحساب محظور",
          match: "محظور، باند",
          steps: "لا تحاول الدخول",
          escalate: true,
        },
      ]),
    ];
    const reply = supportAnswer("الحساب محظور ما يدخل", ctx({ articles }));
    expect(reply.trace.reason).toBe("article_escalate");
    expect(reply.escalate).toBe(true);
    expect(reply.text).toContain("لا تحاول الدخول");
  });
});

describe("a model-written reply is checked before it is shown", () => {
  const c = ctx();

  it("passes an honest answer with a catalogue price", () => {
    expect(generatedReplyIsSafe("سعر ماريو كارت 45,000 د.ع ويُسلَّم في المحادثة.", c)).toBe(true);
    expect(generatedReplyIsSafe("ماريو كارت بـ 45 ألف", c)).toBe(true);
  });

  it("refuses a price the catalogue does not have", () => {
    expect(generatedReplyIsSafe("سعر ماريو كارت 30,000 د.ع فقط!", c)).toBe(false);
  });

  it("refuses refund and discount promises and requests for secrets", () => {
    expect(generatedReplyIsSafe("لا تقلق، راح نرجعلك المبلغ كامل.", c)).toBe(false);
    expect(generatedReplyIsSafe("We will refund you today.", c)).toBe(false);
    expect(generatedReplyIsSafe("نعطيك خصم 20% على طلبك الجاي", c)).toBe(false);
    expect(generatedReplyIsSafe("ارسل لي كلمة السر حتى أتحقق من حسابك", c)).toBe(false);
    expect(generatedReplyIsSafe("Please send me the verification code", c)).toBe(false);
  });

  it("a refused reply falls back to the scripted answer", () => {
    const reply = supportAnswer("اريد الغي الطلب", c, {
      intent: "refund_cancel",
      generatedResponse: "تم! راح نرجعلك فلوسك خلال ساعة.",
    });
    expect(reply.trace.reason).toBe("refund_to_staff");
    expect(reply.text).not.toContain("راح نرجعلك");
  });
});

describe("hidden products stay hidden", () => {
  it("the browser assistant never offers a hidden or inactive product", () => {
    const reply = clientAnswer("بكم ماريو كارت", {
      products: [
        { id: "h1", title: "ماريو كارت 8 ديلوكس", price: 45000, kind: "account", isHidden: true },
        { id: "h2", title: "ماريو كارت لايف", price: 30000, kind: "account", isActive: false },
      ] as never,
      orders: [],
    });
    expect(reply.cards).toEqual([]);
  });
});
