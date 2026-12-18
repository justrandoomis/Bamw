import { isOpenOrder } from "./order-stage";
import { matchProducts } from "./find";
/**
 * Intent + entity detection with an explicit confidence score.
 *
 * The detector never returns a single blind answer: it returns the best intent
 * plus the runner-ups, so the reply layer can ask one clarifying question
 * instead of guessing.
 */

import { FRUSTRATION_HINTS, INTENT_PHRASES, HARDWARE_HINTS } from "./lexicon";
import {
  contentTokens,
  distance,
  findErrorCode,
  findOrderReference,
  matchAny,
  norm,
  skeleton,
  surfaces,
  tokens,
} from "./normalize";

import type { Confidence, SafeOrder, SafeProduct, SupportContext, SupportIntent } from "./types";

export interface Detection {
  intent: SupportIntent;
  candidates: SupportIntent[];
  confidence: Confidence;
  errorCode?: string;
  orderCode?: string;
  order?: SafeOrder;
  /**
   * A shop order code typed in the message that is not one of this member's
   * orders. The engine says so instead of answering about another order.
   */
  unknownOrderCode?: string;
  products: SafeProduct[];
  hardware: boolean;
  /** single-word / very short message */
  terse: boolean;
}

/** Pleasantries: they answer only when nothing else in the message scored. */
const SMALL_TALK: SupportIntent[] = ["greeting", "thanks"];

/**
 * The more specific request wins whenever both scored. «اريد الغي الطلب» names
 * the order, but what it asks for is a cancellation; «ما اكدر ادخل للموقع» is
 * about the website account, not a delivered game account.
 */
const PRECEDENCE: { intent: SupportIntent; over: SupportIntent[] }[] = [
  {
    intent: "refund_cancel",
    over: ["order_status", "order_where", "payment_receipt", "delivery_address"],
  },
  {
    intent: "site_login",
    over: ["account_login_problem", "account_credentials", "game_not_opening"],
  },
];

export function scoreIntents(input: string): { intent: SupportIntent; score: number }[] {
  const forms = surfaces(input);
  let scored: { intent: SupportIntent; score: number }[] = [];
  for (const [intent, phrases] of Object.entries(INTENT_PHRASES) as [SupportIntent, string[]][]) {
    if (!phrases.length) continue;
    const exact = SMALL_TALK.includes(intent);
    let score = 0;
    for (const phrase of phrases) {
      const hit = matchAny(forms, [phrase], { exact });
      if (hit) score += Math.min(6, Math.max(2, norm(phrase).split(" ").length * 2 + 1));
    }
    if (score > 0) scored.push({ intent, score });
  }

  // «مرحبا اريد اعرف وين وصل طلبي» is an order question that opens politely.
  if (scored.some((row) => !SMALL_TALK.includes(row.intent))) {
    scored = scored.filter((row) => !SMALL_TALK.includes(row.intent));
  }
  scored.sort((a, b) => b.score - a.score);

  for (const rule of PRECEDENCE) {
    const winner = scored.find((row) => row.intent === rule.intent);
    const top = scored[0];
    if (winner && top && top !== winner && rule.over.includes(top.intent)) {
      scored = [
        { ...winner, score: Math.max(winner.score, top.score + 1) },
        ...scored.filter((row) => row !== winner),
      ];
    }
  }

  // Anger or «nobody answers» goes to a person, whatever else was said.
  if (matchAny(forms, FRUSTRATION_HINTS)) {
    const human = scored.find((row) => row.intent === "human_agent");
    const best = scored[0]?.score ?? 0;
    scored = [
      { intent: "human_agent", score: Math.max(best + 1, human?.score ?? 0, 5) },
      ...scored.filter((row) => row.intent !== "human_agent"),
    ];
  }
  return scored;
}

/**
 * Fuzzy catalogue lookup over public product fields only.
 *
 * Arabic-written titles are transliterated and compared on a vowel-insensitive
 * consonant skeleton, so "زيلدا بريث" reaches "Breath of the Wild". When one
 * product clearly dominates, only that one is returned — the engine must not
 * ask "which one?" when the answer is obvious.
 */
export function findProducts(input: string, products: SafeProduct[], limit = 3): SafeProduct[] {
  const normalizedInput = norm(input).toLowerCase();

  // 1. General category matches: Accessories
  const isAccessoryQuery =
    /(\b(accessories|accessory|latest accessories|controller|joycon|joy-con|dock|case|grip|charger|aksesuar|aksesuarlar)\b)|(اكسسوار|إكسسوار|ملحقات|يد تحكم|جوي كون|كفر|قاعدة|شاحن|جراب)/i.test(
      normalizedInput,
    );

  if (isAccessoryQuery) {
    /*
      A named accessory beats the category: «متوفرة يد تحكم برو؟» is the Pro
      Controller, not every listing whose title has «يد» in it — that list put
      a Switch OLED next to it.
    */
    const named = scoreByTitle(input, products);
    if (named.length) return named.slice(0, limit);

    const text = (p: SafeProduct) =>
      `${p.title} ${p.titleEn || ""} ${p.genre || ""} ${(p.tags || []).join(" ")}`;
    const looksAccessory = (p: SafeProduct) =>
      /\b(accessory|accessories|controller|joycon|joy-con|dock|grip|charger)\b/i.test(text(p)) ||
      /اكسسوار|ملحق|يد تحكم|كفر|قاعدة|شاحن/i.test(text(p));
    // The kind decides first; a console only shows when nothing else does.
    const byKind = products.filter((p) => p.kind === "accessory");
    const byWords = products.filter(
      (p) => p.kind !== "accessory" && p.kind !== "hardware" && looksAccessory(p),
    );
    const accessories = [...byKind, ...byWords];
    if (accessories.length) return accessories.slice(0, limit);
    const hardware = products.filter((p) => p.kind === "hardware");
    if (hardware.length) return hardware.slice(0, limit);
  }

  // 2. General category matches: Games / Browse
  const isGeneralGameQuery =
    /(\b(browse games|games|all games|latest games|lîstik|oyunlar)\b)|(تصفح الالعاب|تصفح الألعاب|العاب|ألعاب|جديد الالعاب)/i.test(
      normalizedInput,
    );

  if (isGeneralGameQuery) {
    const games = products.filter(
      (p) =>
        p.kind === "account" ||
        p.kind === "offline_account" ||
        p.kind === "online_account" ||
        p.kind === "physical",
    );
    if (games.length) return games.slice(0, limit);
  }

  const named = scoreByTitle(input, products, limit);
  return named.length ? named : matchProducts(input, products, limit).products;
}

/** Title match on the consonant skeleton; one dominant product comes back alone. */
function scoreByTitle(input: string, products: SafeProduct[], limit = 3): SafeProduct[] {
  const terms = contentTokens(input);
  const termKeys = terms
    .map((term) => ({ term, key: skeleton(term) }))
    .filter((row) => row.key.length > 1);
  if (!termKeys.length) return [];

  const scored = products
    .map((product) => {
      const titleKeys = [...contentTokens(product.title), ...contentTokens(product.titleEn ?? "")]
        .map((word) => skeleton(word))
        .filter(Boolean);
      const extra = norm(
        [product.genre, product.publisher, (product.tags ?? []).join(" ")]
          .filter(Boolean)
          .join(" "),
      );

      let hits = 0;
      let score = 0;
      for (const { term, key } of termKeys) {
        const exact = titleKeys.includes(key);
        const near =
          !exact &&
          titleKeys.some(
            (titleKey) =>
              Math.abs(titleKey.length - key.length) <= 1 &&
              distance(titleKey, key) <= (key.length >= 4 ? 1 : 0),
          );
        if (exact || near) {
          hits += 1;
          score += (exact ? 6 : 4) + Math.min(4, key.length);
          continue;
        }
        if (extra.includes(term)) score += 1;
      }
      if (!hits) return { product, score: 0, hits: 0 };
      score += Math.round((hits / termKeys.length) * 10);
      if (hits === termKeys.length) score += 6;
      return { product, score, hits };
    })
    .filter((row) => row.hits > 0)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best) return [];
  const runnerUp = scored[1];
  if (!runnerUp || best.hits > runnerUp.hits || best.score - runnerUp.score >= 6)
    return [best.product];
  return scored
    .filter((row) => row.hits === best.hits && best.score - row.score <= 5)
    .slice(0, limit)
    .map((row) => row.product);
}

/**
 * Resolve which order the message is about. Explicit code wins, then the thread
 * order, then the conversation focus, then the newest matching order.
 */
function resolveOrder(
  input: string,
  ctx: SupportContext,
  hardware: boolean,
): {
  order?: SafeOrder;
  orderCode?: string;
  typedCode?: { code: string; found: boolean; explicit: boolean };
} {
  const reference = findOrderReference(input);
  if (reference) {
    const wanted = norm(reference.code.replace(/^BN-?/i, ""));
    const own = [...ctx.orders, ...(ctx.activeOrder ? [ctx.activeOrder] : [])];
    const byCode = own.find((order) => {
      const have = norm(order.code);
      return have === norm(reference.code) || have.endsWith(wanted);
    });
    if (byCode) {
      return {
        order: byCode,
        orderCode: byCode.code,
        typedCode: { code: reference.code, found: true, explicit: reference.explicit },
      };
    }
    // A shop-style code that is not this member's: never answer with another order.
    if (reference.explicit) {
      return { typedCode: { code: reference.code, found: false, explicit: true } };
    }
  }
  if (ctx.activeOrder) return { order: ctx.activeOrder, orderCode: ctx.activeOrder.code };

  const words = new Set(tokens(input));
  const named = ctx.orders.find((order) =>
    order.items.some((item) =>
      tokens(item.title).some(
        (word) =>
          word.length >= 4 &&
          words.has(word) &&
          !["لعبة", "العاب", "حساب", "سويتش", "switch", "game", "account"].includes(word),
      ),
    ),
  );
  if (named) return { order: named, orderCode: named.code };
  const focused = ctx.memory.focusOrderCode
    ? ctx.orders.find((order) => order.code === ctx.memory.focusOrderCode)
    : undefined;
  if (focused) return { order: focused, orderCode: focused.code };

  if (hardware) {
    const physical = ctx.orders.find((order) =>
      order.items.some((item) => item.kind === "hardware"),
    );
    if (physical) return { order: physical, orderCode: physical.code };
  }
  const newest = ctx.orders.find(isOpenOrder) ?? ctx.orders[0];
  return newest ? { order: newest, orderCode: newest.code } : {};
}

/** Words that only address the reader: they add no request to a greeting. */
const ADDRESS_WORDS = [
  "يا",
  "اخي",
  "اخوي",
  "حبيبي",
  "عيني",
  "استاذ",
  "شباب",
  "الغالي",
  "bro",
  "please",
  "there",
];

/** Two or more words left once the greeting/thanks phrases are taken out. */
function saysMoreThanSmallTalk(input: string): boolean {
  let rest = ` ${norm(input)} `;
  const phrases = [
    ...(INTENT_PHRASES.greeting ?? []),
    ...(INTENT_PHRASES.thanks ?? []),
    ...ADDRESS_WORDS,
  ]
    .map((phrase) => norm(phrase))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const phrase of phrases) rest = rest.split(` ${phrase} `).join("  ");
  const left = rest.split(" ").filter((word) => word.length > 1);
  return left.length >= 2;
}

export function detect(input: string, ctx: SupportContext): Detection {
  const forms = surfaces(input);
  const scored = scoreIntents(input);
  const hardware = Boolean(matchAny(forms, HARDWARE_HINTS));
  const errorCode = findErrorCode(input);
  const terse = tokens(input).length <= 2;

  // Products can be named in the message, or inherited from the page/history.
  let products = findProducts(input, ctx.products);
  if (!products.length && ctx.pageContext?.productId) {
    const onPage = ctx.products.find((product) => product.id === ctx.pageContext?.productId);
    if (onPage) products = [onPage];
  }
  if (!products.length && ctx.memory.focusProductId) {
    const focused = ctx.products.find((product) => product.id === ctx.memory.focusProductId);
    if (focused) products = [focused];
  }

  const { order, orderCode, typedCode } = resolveOrder(input, ctx, hardware);

  const top = scored[0];
  const second = scored[1];
  let intent: SupportIntent = top?.intent ?? "unknown";

  /*
    A greeting or a thank-you answers only a message that is little more than
    that. «السلام عليكم عندي مشكلة» carries a request the lexicon may not
    know; the greeting reply would bury it.
  */
  if ((intent === "greeting" || intent === "thanks") && saysMoreThanSmallTalk(input)) {
    intent = "unknown";
  }
  let confidence: Confidence = "low";

  if (top) {
    const gap = top.score - (second?.score ?? 0);
    if (top.score >= 5 && gap >= 2) confidence = "high";
    else if (top.score >= 3) confidence = "medium";
    else confidence = "low";
  }

  // An error code is hard evidence of a device problem.
  if (errorCode && intent !== "account_login_problem") {
    intent = "game_not_opening";
    confidence = "high";
  }

  // A message that is only a product name is a catalogue lookup.
  if (intent === "unknown" && products.length) {
    intent = "product_search";
    confidence = products.length === 1 ? "high" : "medium";
  }

  // A bare order code («BN-482913») asks about that order.
  if (intent === "unknown" && typedCode && (typedCode.found || typedCode.explicit)) {
    intent = "order_status";
    confidence = typedCode.found ? "high" : "medium";
  }

  // Single word inside an order thread most often asks about that order.
  if (intent === "unknown" && terse && ctx.activeOrder) {
    intent = "order_status";
    confidence = "medium";
  }

  const candidates = scored.slice(0, 3).map((row) => row.intent);

  return {
    intent,
    candidates,
    confidence,
    ...(errorCode ? { errorCode } : {}),
    ...(orderCode ? { orderCode } : {}),
    ...(order ? { order } : {}),
    ...(typedCode && !typedCode.found ? { unknownOrderCode: typedCode.code } : {}),
    products,
    hardware,
    terse,
  };
}
