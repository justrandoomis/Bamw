/**
 * AI understanding & generation layer (server only).
 *
 * Powered by Google Gemini (@google/genai). Provides deep store knowledge,
 * professional customer service tone, and strict language matching
 * (Arabic, English, Kurdish, Turkish).
 */

import { GoogleGenAI } from "@google/genai";
import { isUnderMaintenance } from "../maintenance";
import { topUpMethodsFor } from "./engine";
import { findProducts } from "./intent";
import { contentTokens, detectLang, looksSorani, skeleton } from "./normalize";
import { looksLikeSecret, redactSecrets } from "./sensitive";
import type { SupportCard, SupportContext, SupportIntent, SupportLang } from "./types";

const INTENTS: SupportIntent[] = [
  "greeting",
  "thanks",
  "human_agent",
  "order_status",
  "order_where",
  "payment_how",
  "payment_receipt",
  "delivery_address",
  "delivery_info",
  "account_credentials",
  "site_login",
  "account_login_problem",
  "game_not_opening",
  "primary_device",
  "verification_code",
  "refund_cancel",
  "price_question",
  "product_search",
  "banana_wallet",
  "warranty",
  "tried_already",
  "unknown",
];

export interface SupportHint {
  intent?: SupportIntent;
  productId?: string;
  matchedProductIds?: string[];
  articleId?: string;
  orderCode?: string;
  errorCode?: string;
  needsHuman?: boolean;
  generatedResponse?: string;
  generatedSuggestions?: string[];
}

/** Catalogue slice the model is allowed to choose from (public fields only). */
function candidateProducts(message: string, ctx: SupportContext) {
  const found = findProducts(message, ctx.products, 8);
  const keys = contentTokens(message)
    .map((token) => skeleton(token))
    .filter((key) => key.length > 1);

  const related = keys.length
    ? ctx.products.filter((product) =>
        [product.title, product.titleEn ?? ""].some((title) =>
          contentTokens(title).some((word) => keys.some((key) => skeleton(word) === key)),
        ),
      )
    : [];

  // Also include accessories / hardware if relevant
  const accessories =
    /accessories|accessory|controller|joycon|dock|case|grip|اكسسوار|يد|ملحق/i.test(message)
      ? ctx.products.filter((p) => p.kind === "accessory" || p.kind === "hardware")
      : [];

  const pool = [...found, ...accessories, ...related].slice(0, 30);
  const seen = new Set<string>();
  return pool.filter((product) => !seen.has(product.id) && seen.add(product.id));
}

function parseJson(raw: string): Record<string, unknown> | undefined {
  const text = raw.replace(/```json|```/g, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

let coolDownUntil = 0;
const COOL_DOWN_MS = 30_000;
/** The whole call, SDK attempt and REST fallback together. */
const TIMEOUT_MS = 8_000;
/** A chat answer, not an essay: caps cost and the size of a bad answer. */
const MAX_OUTPUT_TOKENS = 700;
const DEFAULT_MODEL = "gemini-3.7-flash";

function trip(reason: string) {
  coolDownUntil = Date.now() + COOL_DOWN_MS;
  console.error(`[support/understand] AI temporary cooldown: ${reason}`);
}

/**
 * Ask Gemini model for intelligent analysis & full multilingual reply generation.
 *
 * Only `GEMINI_API_KEY` is used: another provider's key does not work on
 * Google's endpoint, so without this one the call is skipped and the scripted
 * engine answers. The key travels in the `x-goog-api-key` header, never in a
 * URL that could be logged.
 */
async function callGemini(
  systemInstruction: string,
  userPrompt: string,
): Promise<string | undefined> {
  if (Date.now() < coolDownUntil) return undefined;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return undefined;
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        temperature: 0.2,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal: signal,
      },
    });

    return response.text || undefined;
  } catch (err) {
    // Out of time: the scripted answer goes out now, not after a second try.
    if (signal.aborted) {
      trip("timeout");
      return undefined;
    }
    // Fallback: direct REST API if SDK encounters any environment difference
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
            maxOutputTokens: MAX_OUTPUT_TOKENS,
          },
        }),
        signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        return data?.candidates?.[0]?.content?.parts?.[0]?.text;
      }
    } catch {
      // ignore
    }

    trip(`AI error: ${String(err)}`);
    return undefined;
  }
}

/**
 * The conversation as the model sees it: secrets redacted, and the current
 * message once — the route reads the thread after storing it, so the last
 * entry is usually the same message the payload carries as `userMessage`.
 */
export function historyForModel(
  message: string,
  history: { role: "user" | "assistant"; text: string }[],
): { role: "user" | "assistant"; text: string }[] {
  const list = [...history];
  const last = list[list.length - 1];
  if (last && last.role === "user" && last.text.trim() === message.trim()) list.pop();
  return list.slice(-6).map((item) => ({ ...item, text: redactSecrets(item.text) }));
}

/**
 * Perform rich contextual understanding and generation.
 */
export async function understand(
  message: string,
  ctx: SupportContext,
  history: { role: "user" | "assistant"; text: string }[],
): Promise<SupportHint | undefined> {
  // A password or card number never leaves for the model; the engine answers.
  if (looksLikeSecret(message)) return undefined;

  const targetLang = detectLang(message, ctx.lang);
  const sorani = looksSorani(message);
  const products = candidateProducts(message, ctx);

  /*
    What the shop can do TODAY. A feature under maintenance is described as
    paused, so the model never invites a member through a door the server
    will refuse — the same rule the scripted answers in `engine.ts` follow.
  */
  const discTradeLine = isUnderMaintenance("discTrade")
    ? "Disc Trade / Exchange: UNDER MAINTENANCE — new trade-in requests are paused for now. Trades a member already submitted carry on and can be followed on the trade page."
    : "Disc Trade / Exchange: Users can exchange physical discs for new games or store credits.";
  const bananaLine =
    isUnderMaintenance("bananas") || isUnderMaintenance("bananaMarket")
      ? "Banana Wallet (محفظة الموز) & Banana Market: UNDER MAINTENANCE — earning, redeeming and trading bananas are paused for now; every balance is kept in full."
      : "Banana Wallet (محفظة الموز) & Banana Market: Reward points earned from orders; can be redeemed or traded in the live peer-to-peer Banana market.";

  const system = `You are the master customer support AI concierge for "Bananto Store" (بنانا ستور), the premier Nintendo Switch & gaming store in Iraq.

CRITICAL RULES:
1. RESPONSE LANGUAGE: You MUST respond in the EXACT SAME LANGUAGE as the user's message.
   - If the user wrote in English (or sent English chips like "Latest Accessories"), answer completely and professionally in English.
   - If the user wrote in Arabic, answer in polite, clear Arabic (Modern Standard / polite Iraqi context).
   - If the user wrote Kurdish in Arabic script (Soranî), answer in Soranî Kurdish in Arabic script. If they wrote Kurdish in Latin letters (Kurmancî), answer in Kurmancî.
   - If the user wrote in Turkish, answer in Turkish.
   Target language detected: "${sorani ? "ckb (Soranî Kurdish, Arabic script)" : targetLang}".

2. TONE & EXPERTISE:
   - Be extremely polite, professional, knowledgeable, welcoming, and concise.
   - Format answers cleanly with markdown bullet points where appropriate.
   - Never output broken or mixed language text.

3. BANANTO STORE KNOWLEDGE:
   - Specialization: Nintendo Switch consoles, games, digital accounts, physical discs, accessories, and subscriptions.
   - Digital Accounts: Primary accounts (play on your personal user, online/offline) and Secondary accounts (cost-effective, play on provided profile).
   - Facts about payment, delivery fees and store policies are ONLY those in the payload fields "payment", "delivery" and "policies". If something is not there, do not state it — say the team will confirm.
   - Digital items are handed over in the order's chat after payment; physical items are delivered. Never promise delivery times.
   - ${discTradeLine}
   - ${bananaLine}
   - Technical support: Provide step-by-step help for Nintendo Switch error codes, 2-step verification codes, account setup, offline mode, and DNS fixes (8.8.8.8 / 1.1.1.1).

4. SAFETY:
   - NEVER ask for, accept or repeat passwords, card numbers, CVV, PINs or verification codes. If the user offers one, tell them not to send it.
   - NEVER promise a refund, a cancellation, a discount or a coupon; those are decided by staff — set "needsHuman": true instead.
   - Only quote prices exactly as given in "matchedProductsInCatalogue", in IQD. Never estimate or invent a price.

5. ESCALATION:
   - If the user explicitly asks to speak with an admin / human / manager, or expresses strong frustration, set "needsHuman": true.

6. OUTPUT FORMAT (JSON ONLY):
Return a single JSON object with this schema:
{
  "intent": "greeting" | "product_search" | "price_question" | "order_status" | "payment_how" | "delivery_info" | "account_credentials" | "site_login" | "account_login_problem" | "game_not_opening" | "refund_cancel" | "banana_wallet" | "warranty" | "human_agent" | "unknown",
  "response": "Detailed, friendly, highly professional markdown response in the user's language.",
  "matchedProductIds": ["id1", "id2"],
  "articleId": "kb_xxx" or null,
  "orderCode": "BN-xxx" or null,
  "errorCode": "xxxx-xxxx" or null,
  "suggestions": ["Suggestion 1 in user language", "Suggestion 2", "Suggestion 3"],
  "needsHuman": false
}`;

  const payload = {
    userMessage: message,
    detectedLang: targetLang,
    clientSelectedLang: ctx.lang,
    userName: ctx.userName ?? null,
    orders: ctx.orders.slice(0, 5).map((o) => ({
      code: o.code,
      status: o.status,
      payment: o.paymentStatus,
      total: o.total,
      currency: o.currency,
      items: o.items.map((i) => ({ title: i.title, kind: i.kind })),
    })),
    activeOrder: ctx.activeOrder?.code ?? null,
    matchedProductsInCatalogue: products.map((p) => ({
      id: p.id,
      title: p.title,
      titleEn: p.titleEn ?? "",
      price: p.price,
      kind: p.kind,
      genre: p.genre,
    })),
    articles: ctx.articles.slice(0, 15).map((a) => ({
      id: a.id,
      title: a.title,
      steps: a.steps,
      errorCodes: a.errorCodes,
    })),
    payment: {
      checkout:
        "Paid from the on-site wallet balance. Cash on delivery only when every item in the order is a physical item (console/accessory); never for digital items.",
      walletTopUpMethods: topUpMethodsFor(ctx).map((method) => ({
        key: method.key,
        name: method.label,
        how: method.hint,
      })),
    },
    delivery: ctx.delivery ? { feeIqd: ctx.delivery.base, cityFeesIqd: ctx.delivery.cities } : null,
    policies: (ctx.policies ?? []).slice(0, 12).map((policy) => ({
      title: policy.title,
      summary: policy.summary || policy.body.slice(0, 300),
    })),
    conversationHistory: historyForModel(message, history),
  };

  const rawJson = await callGemini(system, JSON.stringify(payload));
  if (!rawJson) return undefined;

  const parsed = parseJson(rawJson);
  if (!parsed) return undefined;

  const intent = INTENTS.includes(parsed["intent"] as SupportIntent)
    ? (parsed["intent"] as SupportIntent)
    : undefined;

  const matchedProductIds = Array.isArray(parsed["matchedProductIds"])
    ? (parsed["matchedProductIds"] as string[]).filter((id) =>
        ctx.products.some((p) => p.id === id),
      )
    : [];

  const singleProductId =
    typeof parsed["productId"] === "string" &&
    ctx.products.some((p) => p.id === parsed["productId"])
      ? (parsed["productId"] as string)
      : matchedProductIds[0];

  const articleId =
    typeof parsed["articleId"] === "string" &&
    ctx.articles.some((a) => a.id === parsed["articleId"])
      ? (parsed["articleId"] as string)
      : undefined;

  const orderCode =
    typeof parsed["orderCode"] === "string" &&
    ctx.orders.some((o) => o.code === parsed["orderCode"])
      ? (parsed["orderCode"] as string)
      : undefined;

  const errorCode =
    typeof parsed["errorCode"] === "string" ? (parsed["errorCode"] as string) : undefined;

  const generatedResponse =
    typeof parsed["response"] === "string" && parsed["response"].trim().length > 0
      ? parsed["response"].trim()
      : undefined;

  const generatedSuggestions = Array.isArray(parsed["suggestions"])
    ? (parsed["suggestions"] as string[]).filter((s) => typeof s === "string" && s.trim())
    : undefined;

  return {
    ...(intent ? { intent } : {}),
    ...(singleProductId ? { productId: singleProductId } : {}),
    ...(matchedProductIds.length ? { matchedProductIds } : {}),
    ...(articleId ? { articleId } : {}),
    ...(orderCode ? { orderCode } : {}),
    ...(errorCode ? { errorCode } : {}),
    needsHuman: parsed["needsHuman"] === true,
    generatedResponse,
    generatedSuggestions,
  };
}
