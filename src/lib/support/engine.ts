/**
 * Multilingual Support Engine & Reply Generation.
 *
 * Fully supports Arabic (ar), English (en), Kurdish (ku), and Turkish (tr).
 * When AI response is provided by the Gemini understand layer, it preserves
 * the generated text and renders rich interactive cards.
 * When in offline/deterministic mode, it generates pristine localized templates.
 */

import { detect, findProducts, type Detection } from "./intent";
import { BUILTIN_ARTICLES } from "./kb";
import { INTENT_PHRASES, PROBLEM_HINTS, TOPUP_HINTS } from "./lexicon";
import { detectSensitive, looksLikeSecret, sensitiveReply } from "./sensitive";
import { detectLang, matchAny, norm, surfaces } from "./normalize";
import { cashOnDeliveryAllowed, PAYMENT_METHODS } from "../payment-method";
import { TOPUP_METHODS, type TopUpMethodInfo } from "../../components/wallet/methods";
import {
  emptyMemory,
  type KbArticle,
  type SafeOrder,
  type SafeProduct,
  type SupportCard,
  type SupportContext,
  type SupportIntent,
  type SupportLang,
  type SupportMemory,
  type SupportReply,
} from "./types";
import type { SupportHint } from "./understand.server";
import { isUnderMaintenance } from "../maintenance";

/**
 * `pending` is an order that has not been prepared yet — it says nothing about
 * payment, so the wording has to come from the payment status as well. Calling
 * it "awaiting payment" is what made a wallet purchase report both "بانتظار
 * الدفع" and "مدفوع" in the same line.
 */
export function orderStatusLabel(
  status: string,
  paymentStatus: string | undefined,
  lang: SupportLang,
): string {
  const table = STATUS_I18N[lang] ?? STATUS_I18N.ar;
  if (status === "pending" && paymentStatus === "paid") {
    return table["processing"] ?? status;
  }
  return table[status] ?? status;
}

const STATUS_I18N: Record<SupportLang, Record<string, string>> = {
  ar: {
    pending: "بانتظار الدفع",
    processing: "قيد التجهيز",
    delivering: "قيد التسليم",
    completed: "مكتمل",
    cancelled: "ملغى",
  },
  en: {
    pending: "Pending Payment",
    processing: "Processing",
    delivering: "Out for Delivery",
    completed: "Completed",
    cancelled: "Cancelled",
  },
  ku: {
    pending: "Li benda dravdanê",
    processing: "Tê amadekirin",
    delivering: "Di rê de ye",
    completed: "Temam bû",
    cancelled: "Betal bû",
  },
  tr: {
    pending: "Ödeme Bekleniyor",
    processing: "Hazırlanıyor",
    delivering: "Teslimatta",
    completed: "Tamamlandı",
    cancelled: "İptal Edildi",
  },
};

const PAYMENT_I18N: Record<SupportLang, Record<string, string>> = {
  ar: {
    unpaid: "لم يتم الدفع",
    review: "قيد مراجعة الوصل",
    paid: "مدفوع",
    rejected: "الوصل مرفوض",
  },
  en: {
    unpaid: "Unpaid",
    review: "Receipt under review",
    paid: "Paid",
    rejected: "Receipt rejected",
  },
  ku: {
    unpaid: "Nehatiye dayîn",
    review: "Wergirtin tê kontrolkirin",
    paid: "Hat dayîn",
    rejected: "Wergirtin nehat qebûlkirin",
  },
  tr: {
    unpaid: "Ödenmedi",
    review: "Dekont inceleniyor",
    paid: "Ödendi",
    rejected: "Dekont reddedildi",
  },
};

const SUGGESTIONS_I18N: Record<
  SupportLang,
  { default: string[]; greeting: string[]; support: string; browse: string }
> = {
  ar: {
    default: ["تصفح الألعاب", "أحدث الإكسسوارات", "تحدث مع الدعم"],
    greeting: ["حالة طلبي", "طرق الدفع", "أحدث الإكسسوارات"],
    support: "تحدث مع الدعم",
    browse: "تصفح الألعاب",
  },
  en: {
    default: ["Browse Games", "Latest Accessories", "Talk to Support"],
    greeting: ["Order Status", "Payment Methods", "Latest Accessories"],
    support: "Talk to Support",
    browse: "Browse Games",
  },
  ku: {
    default: ["Li lîstikan bigere", "Aksesorên nû", "Bi piştgiriyê re biaxive"],
    greeting: ["Rewşa siparîşê", "Rêyên dravdanê", "Aksesorên nû"],
    support: "Bi piştgiriyê re biaxive",
    browse: "Li lîstikan bigere",
  },
  tr: {
    default: ["Oyunlara Göz At", "En Yeni Aksesuarlar", "Destekle Görüş"],
    greeting: ["Sipariş Durumu", "Ödeme Yöntemleri", "En Yeni Aksesuarlar"],
    support: "Destekle Görüş",
    browse: "Oyunlara Göz At",
  },
};

const money = (value: number, symbol: string) =>
  `${Math.round(value).toLocaleString("en-US")} ${symbol}`;

function productCard(product: SafeProduct, symbol: string, lang: SupportLang): SupportCard {
  const isEn = lang === "en";
  const isKu = lang === "ku";
  const isTr = lang === "tr";

  const priceText =
    product.price > 0
      ? isEn
        ? `Price: ${money(product.price, symbol)}`
        : isKu
          ? `Biha: ${money(product.price, symbol)}`
          : isTr
            ? `Fiyat: ${money(product.price, symbol)}`
            : `السعر: ${money(product.price, symbol)}`
      : isEn
        ? "Price upon request"
        : isKu
          ? "Bihayê taybet"
          : isTr
            ? "Fiyat sorunuz"
            : "السعر يحدده الدعم";

  const kindText =
    product.kind === "hardware" || product.kind === "accessory"
      ? isEn
        ? "Physical delivery"
        : isKu
          ? "Şandina fizîkî"
          : isTr
            ? "Fiziksel teslimat"
            : "شحن وتوصيل للمنزل"
      : isEn
        ? "Instant digital delivery"
        : isKu
          ? "Radestkirina dîjîtal a zindî"
          : isTr
            ? "Anında dijital teslimat"
            : "تسليم رقمي فوري بالمحادثة";

  const name = lang !== "ar" && product.titleEn ? product.titleEn : product.title;

  return {
    kind: "product",
    id: product.id,
    name,
    text: `${priceText} · ${kindText}`,
    ...(product.image ? { image: product.image } : {}),
  };
}

function orderLines(order: SafeOrder, symbol: string, lang: SupportLang): string {
  const items = order.items.map((item) => `${item.title} ×${item.quantity}`).join(", ");
  const paymentMap = PAYMENT_I18N[lang] || PAYMENT_I18N.ar;
  const statusStr = orderStatusLabel(order.status, order.paymentStatus, lang);
  const paymentStr = paymentMap[order.paymentStatus] ?? order.paymentStatus;

  if (lang === "en") {
    const lines = [
      `Order ${order.code}: ${statusStr} · Payment: ${paymentStr}`,
      `Items: ${items}`,
      `Total: ${money(order.total, order.currency || symbol)}`,
    ];
    if (order.needsAddress) {
      lines.push(
        order.hasAddress
          ? `Delivery Address: ${order.addressSummary || "Registered"} - Shipping in progress.`
          : "Delivery address needed — please reply with your city, area, and phone number.",
      );
    } else {
      const delivered = order.items.filter((item) => item.credsSentAt);
      lines.push(
        delivered.length
          ? `Credentials for ${delivered.length} of ${order.items.length} items delivered in this chat.`
          : "Instant digital delivery will appear directly in this chat upon payment verification.",
      );
    }
    return lines.join("\n");
  }

  if (lang === "ku") {
    const lines = [
      `Siparîş ${order.code}: ${statusStr} · Dravdan: ${paymentStr}`,
      `Berhem: ${items}`,
      `Tevahî: ${money(order.total, order.currency || symbol)}`,
    ];
    if (order.needsAddress) {
      lines.push(
        order.hasAddress
          ? `Navnîşana radestkirinê: ${order.addressSummary || "Qeydkirî"} - Tê şandin.`
          : "Pêdivî bi navnîşanê heye — ji kerema xwe parêzgeh û jimara telefonê bişîne.",
      );
    } else {
      lines.push("Radestkirina dîjîtal piştî pejirandina dravdanê di vê axaftinê de tê şandin.");
    }
    return lines.join("\n");
  }

  if (lang === "tr") {
    const lines = [
      `Sipariş ${order.code}: ${statusStr} · Ödeme: ${paymentStr}`,
      `Ürünler: ${items}`,
      `Toplam: ${money(order.total, order.currency || symbol)}`,
    ];
    if (order.needsAddress) {
      lines.push(
        order.hasAddress
          ? `Teslimat Adresi: ${order.addressSummary || "Kayıtlı"} - Kargo hazırlanıyor.`
          : "Teslimat adresi gerekli — lütfen il, ilçe ve telefon bilginizi yazın.",
      );
    } else {
      lines.push("Dijital ürün bilgileri ödeme onayından sonra anında bu sohbette teslim edilir.");
    }
    return lines.join("\n");
  }

  // Arabic default
  const lines = [
    `طلبك ${order.code}: ${statusStr} · الدفع: ${paymentStr}`,
    `المنتجات: ${items}`,
    `الإجمالي: ${money(order.total, order.currency || symbol)}`,
  ];
  if (order.needsAddress) {
    lines.push(
      order.hasAddress
        ? `عنوان التوصيل مسجّل${order.addressSummary ? `: ${order.addressSummary}` : ""} ويجري تجهيز الشحن.`
        : "ينقصنا عنوان التوصيل — أرسله هنا (المحافظة، المنطقة، أقرب نقطة دالة، رقم الهاتف).",
    );
  } else {
    const delivered = order.items.filter((item) => item.credsSentAt);
    lines.push(
      delivered.length
        ? `تم تسليم بيانات ${delivered.length} من ${order.items.length} داخل هذه المحادثة.`
        : "التسليم رقمي داخل محادثة الطلب مباشرة بعد تأكيد الدفع.",
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------ shop facts */

/**
 * English names for the wallet top-up methods. The Arabic name, the order and
 * which methods exist all come from `components/wallet/methods.ts`; a method
 * added there without an English name here is shown by its Arabic label.
 */
const TOPUP_NAME_EN: Record<string, string> = {
  rafidain: "Rafidain Mastercard",
  zain_cash: "Zain Cash",
  eshop_card: "Nintendo eShop card",
  binance: "Binance Pay",
  banan_code: "Bananto code",
  crypto: "Crypto",
};

/** The top-up methods this shop takes now, in the owner's order. */
export function topUpMethodsFor(ctx: Pick<SupportContext, "topUpMethods">): TopUpMethodInfo[] {
  const allowed = ctx.topUpMethods;
  return TOPUP_METHODS.filter((method) =>
    allowed ? allowed.includes(method.key) : method.key !== "crypto",
  );
}

/** «•» list of top-up methods with the one-line hint the wallet sheet shows. */
function topUpLines(ctx: SupportContext, lang: SupportLang): string[] {
  return topUpMethodsFor(ctx).map((method) =>
    lang === "ar"
      ? `• ${method.label} — ${method.hint}`
      : `• ${TOPUP_NAME_EN[method.key] ?? method.label}`,
  );
}

/**
 * How a purchase is paid, from the checkout's own rule: the wallet always,
 * cash on delivery only when every line is a physical item.
 */
export function paymentAnswer(
  ctx: SupportContext,
  lang: SupportLang,
  product?: SafeProduct,
): string {
  const codExists = PAYMENT_METHODS.includes("cash_on_delivery");
  const codForProduct = product ? cashOnDeliveryAllowed([{ kind: product.kind }]) : undefined;
  const methods = topUpLines(ctx, lang);
  const name = product ? (lang !== "ar" && product.titleEn ? product.titleEn : product.title) : "";

  if (lang === "ar") {
    const lines = [
      "الدفع في المتجر يكون من رصيد محفظتك في الموقع. تعبّئ المحفظة أولاً بإحدى هذه الطرق:",
      ...methods,
      "التعبئة من صفحة المحفظة (/wallet)، وبعد ما يُضاف الرصيد تكمل الطلب من السلة.",
    ];
    if (codExists) {
      lines.push(
        codForProduct === undefined
          ? "الدفع عند الاستلام متاح فقط للطلبات التي كل منتجاتها أجهزة أو إكسسوارات تُوصَّل؛ الألعاب والحسابات الرقمية تُدفع من المحفظة."
          : codForProduct
            ? `«${name}» يمكن دفعه عند الاستلام أيضاً، بشرط ألا يكون في نفس الطلب منتج رقمي.`
            : `«${name}» منتج رقمي، فيُدفع من المحفظة فقط (لا يوجد دفع عند الاستلام للمنتجات الرقمية).`,
      );
    }
    return lines.join("\n");
  }

  const header =
    lang === "ku"
      ? "Dravdan ji cizdana te ya li malperê ye. Pêşî cizdanê bi yek ji van rêyan dagire:"
      : lang === "tr"
        ? "Ödeme sitedeki cüzdan bakiyenizden yapılır. Önce cüzdanı şu yollardan biriyle doldurun:"
        : "Purchases are paid from your on-site wallet balance. Top it up first with one of these:";
  const footer =
    lang === "ku"
      ? "Ji rûpela cizdanê (/wallet) dagire, paşê siparîşê ji selikê temam bike."
      : lang === "tr"
        ? "Cüzdan sayfasından (/wallet) yükleyin, sonra siparişi sepetten tamamlayın."
        : "Top up from the wallet page (/wallet), then complete the order from your cart.";
  const cod =
    lang === "ku"
      ? "Dravdana dema radestkirinê tenê ji bo siparîşên ku hemû berhem amûr an aksesuar in."
      : lang === "tr"
        ? "Kapıda ödeme yalnızca tüm ürünleri cihaz veya aksesuar olan siparişlerde geçerlidir."
        : codForProduct === undefined
          ? "Cash on delivery is available only when every item in the order is a console or accessory; digital games and accounts are paid from the wallet."
          : codForProduct
            ? `"${name}" can also be paid cash on delivery, as long as the order has no digital item.`
            : `"${name}" is digital, so it is paid from the wallet only.`;
  return [header, ...methods, footer, ...(codExists ? [cod] : [])].join("\n");
}

/** A published policy clause by id, as its one-line summary. */
function policyLine(ctx: SupportContext, key: string): string | undefined {
  const clause = (ctx.policies ?? []).find((policy) => policy.key === key);
  if (!clause) return undefined;
  return (clause.summary || clause.body || "").trim() || undefined;
}

/** Arabic-Indic digits to ASCII so «٤٥٠٠٠» is checked like «45000». */
function asciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * Whether a model-written reply may be shown as it is.
 *
 * The model's text used to go to the customer untouched. It is refused when
 * it promises a refund or a discount, asks for a password, card number or
 * code, or names a price that is not a catalogue price, an order total, the
 * member's own balance or a delivery fee from the settings. A refused reply
 * falls back to the scripted answer for the same message.
 */
export function generatedReplyIsSafe(text: string, ctx: SupportContext): boolean {
  const body = asciiDigits(String(text ?? ""));
  const flat = norm(body);

  const promisesRefund =
    /(نرجعلك|نرجع لك|راح نرجع|سنعيد لك|سيتم استرداد|سنسترد|نسترجع لك|راح نسترجع|استرداد كامل|نعوضك|سنعوضك|we will refund|we ll refund|will be refunded|full refund|refund you|money back)/i.test(
      flat,
    );
  const promisesDiscount =
    /(خصم خاص|خصم لك|نعطيك خصم|اعطيك خصم|راح تحصل خصم|كوبون|كود خصم|special discount|discount for you|coupon|promo code)/i.test(
      flat,
    ) || /\d+\s*(%|٪)/.test(body);
  const asksSecret =
    /(ارسل|ارسلي|ابعث|ابعثلي|اكتب|اكتبلي|زودني|شاركني|عطيني|اعطني|send|share|give me|type|provide|tell me)\s.{0,40}(كلمه السر|كلمه المرور|الباسورد|باسورد|الرمز السري|رقم البطاقه|رمز التحقق|كود التحقق|password|card number|cvv|pin|otp|verification code|security code)/i.test(
      flat,
    );
  if (promisesRefund || promisesDiscount || asksSecret) return false;

  const allowed = new Set<number>();
  for (const product of ctx.products) if (product.price > 0) allowed.add(Math.round(product.price));
  for (const order of [...ctx.orders, ...(ctx.activeOrder ? [ctx.activeOrder] : [])])
    allowed.add(Math.round(order.total));
  if (ctx.wallet) {
    allowed.add(Math.round(ctx.wallet.balance));
    allowed.add(Math.round(ctx.wallet.bananaBalance));
    for (const entry of ctx.wallet.pendingTopUps) allowed.add(Math.round(entry.amount));
  }
  if (ctx.delivery) {
    allowed.add(Math.round(ctx.delivery.base));
    for (const row of ctx.delivery.cities) allowed.add(Math.round(row.price));
  }

  const PRICE =
    /(\d[\d,٬.]*)\s*(الف|ألف|k\b)?\s*(?=د\.?\s?ع|دينار|iqd|IQD)|(?:IQD|iqd|د\.ع)\s*(\d[\d,٬.]*)|(\d[\d,٬.]*)\s*(الف|ألف)/g;
  for (const match of body.matchAll(PRICE)) {
    const digits = match[1] ?? match[3] ?? match[4] ?? "";
    const thousand = match[2] ?? match[5];
    const cleaned = /^\d{1,3}(\.\d{3})+\.?$/.test(digits)
      ? digits.replace(/\./g, "")
      : digits.replace(/[,٬]/g, "").replace(/\.$/, "");
    let value = Number(cleaned);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (thousand) value *= 1000;
    if (!allowed.has(Math.round(value))) return false;
  }
  return true;
}

/** Pick the best knowledge-base article */
function pickArticle(
  input: string,
  detection: Detection,
  articles: KbArticle[],
  memory: SupportMemory,
  forcedId?: string,
): { article?: KbArticle; strong: boolean } {
  if (forcedId) {
    const forced = articles.find((article) => article.id === forcedId);
    if (forced) return { article: forced, strong: true };
  }
  const forms = surfaces(input);
  const scored = articles
    .map((article) => {
      let score = 0;
      if (detection.errorCode && (article.errorCodes ?? []).includes(detection.errorCode))
        score += 10;
      if (matchAny(forms, article.match)) score += 4;
      if (matchAny(forms, [article.title])) score += 3;
      if (memory.offeredArticles.includes(article.id)) score -= 5;
      return { article, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best) return { strong: false };
  return { article: best.article, strong: best.score >= 7 };
}

export function supportAnswer(
  input: string,
  context: SupportContext,
  hint?: SupportHint,
): SupportReply {
  const ctx: SupportContext = {
    ...context,
    memory: context.memory ?? emptyMemory(),
    articles: context.articles?.length ? context.articles : BUILTIN_ARTICLES,
  };
  const symbol = ctx.currencySymbol || "د.ع";
  const lang: SupportLang = detectLang(input, ctx.lang ?? "ar");

  // Decline before interpreting: asked for another customer's data the intent
  // detector would otherwise answer about the asker's own account, which reads
  // as if the request had been honoured.
  const sensitive = detectSensitive(input);
  if (sensitive) {
    return {
      text: sensitiveReply(sensitive, lang),
      cards: [],
      suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
      // A refusal should not dead-end: staff can still take it from here.
      // A typed secret is a warning, not a case for staff.
      escalate: sensitive !== "other_customer" && sensitive !== "secret",
      memory: ctx.memory,
      trace: {
        intent: "unknown",
        candidates: [],
        confidence: "high",
        reason: `sensitive_${sensitive}`,
      },
    };
  }

  const base = detect(input, ctx);

  const hintedProduct = hint?.productId
    ? ctx.products.find((product) => product.id === hint.productId)
    : undefined;
  const hintedOrder = hint?.orderCode
    ? ctx.orders.find((order) => order.code === hint.orderCode)
    : undefined;

  const matchedProductList: SafeProduct[] = hint?.matchedProductIds?.length
    ? ctx.products.filter((p) => hint.matchedProductIds!.includes(p.id))
    : hintedProduct
      ? [hintedProduct]
      : [];

  const detection: Detection = {
    ...base,
    ...(hint?.needsHuman ? { intent: "human_agent", confidence: "high" } : {}),
    ...(!hint?.needsHuman && hint?.intent && hint.intent !== "unknown"
      ? { intent: hint.intent, confidence: "high" }
      : {}),
    ...(matchedProductList.length ? { products: matchedProductList } : {}),
    ...(hintedOrder ? { order: hintedOrder, orderCode: hintedOrder.code } : {}),
    ...(hint?.errorCode ? { errorCode: hint.errorCode } : {}),
  };

  const memory: SupportMemory = {
    ...ctx.memory,
    ...(detection.order ? { focusOrderCode: detection.order.code } : {}),
    ...(detection.products[0] ? { focusProductId: detection.products[0].id } : {}),
  };

  const build = (
    text: string,
    options: {
      cards?: SupportCard[];
      suggestions?: string[];
      escalate?: boolean;
      articleId?: string;
      reason: string;
      asked?: string;
      memory?: Partial<SupportMemory>;
    },
  ): SupportReply => {
    const nextMemory: SupportMemory = {
      ...memory,
      ...(options.memory ?? {}),
      offeredArticles: options.articleId
        ? [...new Set([...memory.offeredArticles, options.articleId])]
        : memory.offeredArticles,
      askedQuestions: options.asked
        ? [...new Set([...memory.askedQuestions, options.asked])]
        : memory.askedQuestions,
      // Any answer the engine could place ends a run of «I didn't get that».
      unknownStreak: options.memory?.unknownStreak ?? 0,
    };
    return {
      text,
      cards: options.cards ?? [],
      suggestions: options.suggestions ?? SUGGESTIONS_I18N[lang]?.default ?? [],
      escalate: Boolean(options.escalate),
      memory: nextMemory,
      trace: {
        intent: detection.intent,
        candidates: detection.candidates,
        confidence: detection.confidence,
        reason: options.reason,
        ...(options.articleId ? { articleId: options.articleId } : {}),
        ...(detection.orderCode ? { orderCode: detection.orderCode } : {}),
        ...(detection.products[0] ? { productId: detection.products[0].id } : {}),
        ...(detection.errorCode ? { errorCode: detection.errorCode } : {}),
      },
    };
  };

  /*
    1. A model-written answer is used only when it passes the guard: no refund
    or discount promises, no request for a secret, no price the catalogue does
    not have. Otherwise the scripted answer below is given instead.
  */
  if (
    hint?.generatedResponse &&
    !looksLikeSecret(input) &&
    generatedReplyIsSafe(hint.generatedResponse, ctx)
  ) {
    const cards: SupportCard[] = [];
    if (detection.products.length) {
      cards.push(...detection.products.slice(0, 3).map((p) => productCard(p, symbol, lang)));
    }
    if (detection.order && detection.intent === "order_status") {
      cards.push({
        kind: "order",
        code: detection.order.code,
        text: detection.order.items.map((i) => i.title).join(", "),
      });
    }

    const suggestions = hint.generatedSuggestions?.length
      ? hint.generatedSuggestions
      : (SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default);

    return build(hint.generatedResponse, {
      cards,
      suggestions,
      escalate: Boolean(hint.needsHuman),
      reason: "gemini_ai_generated_response",
    });
  }

  // 2. Deterministic Multilingual Fallback Engine
  const escalateNote =
    lang === "en"
      ? "I will transfer you to the live support team now — please tap 'Talk to Support' to continue with an agent in this chat."
      : lang === "ku"
        ? "Ez ê te derbasî tîma piştgiriyê bikim — ji kerema xwe bitikîne 'Bi piştgiriyê re biaxive' da ku bi rêvebirekî re berdewam bikî."
        : lang === "tr"
          ? "Sizi şimdi canlı destek ekibimize aktarıyorum — bu sohbette yetkiliyle görüşmek için lütfen 'Destekle Görüş' butonuna tıklayın."
          : "سأحوّلك إلى فريق الدعم والإدارة الآن — اضغط «تحدث مع الدعم» وسيصلك الرد في نفس المحادثة.";

  const escalate = (reason: string, note = escalateNote) =>
    build(note, {
      escalate: true,
      suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
      reason,
    });

  /** Arabic, or English for an English/Turkish reader (no Turkish copy yet). */
  const say = (ar: string, en: string) => (lang === "en" || lang === "tr" ? en : ar);

  if (!norm(input)) {
    const emptyMsg =
      lang === "en"
        ? "How can I help you today? 👋"
        : lang === "ku"
          ? "Çawa dikarim alîkariya te bikim? 👋"
          : lang === "tr"
            ? "Bugün size nasıl yardımcı olabilirim? 👋"
            : "اكتب استفسارك وسأساعدك فوراً 👋";
    return build(emptyMsg, {
      suggestions: SUGGESTIONS_I18N[lang]?.greeting ?? SUGGESTIONS_I18N.ar.greeting,
      reason: "empty_input",
    });
  }

  switch (detection.intent) {
    case "human_agent":
      return escalate("user_requested_human");

    case "greeting": {
      const name = ctx.userName ? ctx.userName.split(" ")[0] : "";
      const text =
        lang === "en"
          ? `Hello ${name || "there"}! 👋 Welcome to Bananto Store. I can help you track orders, browse games & accessories, solve technical problems, or explain payment methods.`
          : lang === "ku"
            ? `Silav ${name || "heval"}! 👋 Bi xêr hatî Bananto Store. Ez dikarim alîkariya te bikim bo şopandina siparîşan, lîstik û aksesoran, çareserkirina pirsgirêkan, an rêyên dravdanê.`
            : lang === "tr"
              ? `Merhaba ${name || ""}! 👋 Bananto Store'a hoş geldiniz. Sipariş takibi, oyun ve aksesuar arama, teknik destek ve ödeme yöntemleri konusunda yardımcı olabilirim.`
              : `أهلاً ${name || "بك"}! 👋 أنا المساعد الآلي لمتجر بنانا ستور. أستطيع مساعدتك في متابعة طلباتك، تصفح الألعاب والإكسسوارات، حل المشاكل التقنية، وشرح طرق الدفع.`;
      return build(text, {
        suggestions: SUGGESTIONS_I18N[lang]?.greeting ?? SUGGESTIONS_I18N.ar.greeting,
        reason: "greeting",
      });
    }

    case "thanks": {
      const text =
        lang === "en"
          ? "You're very welcome! 🌟 Let me know if you need any other assistance."
          : lang === "ku"
            ? "Ser çavan! 🌟 Heke pêdiviya te bi tiştekî din hebe ez li vir im."
            : lang === "tr"
              ? "Rica ederim! 🌟 Başka bir konuda yardıma ihtiyacınız olursa buradayım."
              : "على الرحب والسعة دائماً! 🌟 إذا احتجت أي مساعدة أخرى أنا هنا في خدمتك.";
      return build(text, {
        suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
        reason: "thanks",
      });
    }

    case "tried_already": {
      const nextMemory = { failedAttempts: memory.failedAttempts + 1 };
      if (memory.failedAttempts + 1 >= 2) {
        return escalate("repeated_failure");
      }
      const { article } = pickArticle(input, detection, ctx.articles, memory);
      if (article) {
        return build(
          [`${article.title}:`, ...article.steps.map((step, i) => `${i + 1}. ${step}`)].join("\n"),
          {
            articleId: article.id,
            suggestions: [
              lang === "en" ? "Still not working" : "ما زالت المشكلة",
              SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم",
            ],
            reason: "alternate_article",
            memory: nextMemory,
          },
        );
      }
      const text =
        lang === "en"
          ? "Please tell me the exact error message or code on your screen, or send a screenshot."
          : lang === "ku"
            ? "Ji kerema xwe koda xeletiyê an peyama li ser ekranê binivîse."
            : lang === "tr"
              ? "Lütfen ekrandaki hata kodunu veya mesajını belirtin, ya da ekran görüntüsü gönderin."
              : "أخبرني بالضبط ما يظهر لك على الشاشة (نص الرسالة أو رمز الخطأ) وسأعطيك الحل.";
      return build(text, {
        suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
        reason: "need_more_signal",
        memory: nextMemory,
      });
    }

    case "order_status":
    case "order_where":
    case "payment_receipt":
    case "delivery_address": {
      if (detection.unknownOrderCode) {
        return build(
          say(
            `ما لقيت طلباً برقم ${detection.unknownOrderCode} ضمن طلبات حسابك. تأكد من الرقم، أو افتح «طلباتي» (/orders) لترى كل طلباتك.`,
            `I can't find an order ${detection.unknownOrderCode} on your account. Please check the code, or open "My orders" (/orders) to see all of yours.`,
          ),
          { reason: "order_code_not_found" },
        );
      }
      if (!ctx.orders.length && !ctx.activeOrder) {
        const noOrdersText =
          lang === "en"
            ? "I don't see any orders on your account yet. Once you place an order, you can track it here live!"
            : lang === "ku"
              ? "Hîn tu siparîş li ser hesabê te xuya nake. Piştî kirîna yekem dê rewşa wê li vir bê nîşandan."
              : lang === "tr"
                ? "Hesabınızda henüz bir sipariş görünmüyor. İlk siparişinizi verdiğinizde durumunu buradan anlık takip edebilirsiniz."
                : "لا توجد طلبات على حسابك حتى الآن. بعد إتمام أول طلب، ستتمكن من متابعته لحظة بلحظة هنا!";
        return build(noOrdersText, {
          suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
          reason: "no_orders",
        });
      }

      const order = detection.order || ctx.orders[0];
      if (!order) return escalate("order_not_resolved");

      return build(orderLines(order, symbol, lang), {
        cards: [
          { kind: "order", code: order.code, text: order.items.map((i) => i.title).join(", ") },
        ],
        suggestions:
          order.paymentStatus === "unpaid"
            ? lang === "en"
              ? ["Payment Methods", "Upload Receipt"]
              : ["طرق الدفع", "رفع الوصل"]
            : (SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default),
        reason: "order_status_from_order_data",
      });
    }

    case "payment_how": {
      const product = detection.products.length === 1 ? detection.products[0] : undefined;
      return build(paymentAnswer(ctx, lang, product), {
        suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
        reason: "faq_payment",
      });
    }

    case "delivery_info": {
      const fees = ctx.delivery;
      const flat = norm(input);
      const city = fees?.cities.find((row) => {
        const core = norm(row.city).replace(/^ال/, "");
        return core.length >= 3 && flat.includes(core);
      });
      const fee = (value: number) => `${Math.round(value).toLocaleString("en-US")} ${symbol}`;
      const feeAr = fees
        ? city
          ? `رسوم التوصيل إلى ${city.city}: ${fee(city.price)}.`
          : `رسوم التوصيل ${fee(fees.base)}${fees.cities.length ? "، وتختلف لبعض المحافظات" : ""}.`
        : "";
      const feeEn = fees
        ? city
          ? `Delivery to ${city.city} costs ${fee(city.price)}.`
          : `Delivery costs ${fee(fees.base)}${fees.cities.length ? ", with a different fee for some cities" : ""}.`
        : "";
      return build(
        say(
          [
            "التوصيل يخص الأجهزة والإكسسوارات؛ الألعاب والحسابات الرقمية تُسلَّم داخل محادثة الطلب بلا توصيل.",
            feeAr,
            "اكتب مدينتك عند إتمام الطلب في السلة وتظهر لك رسوم التوصيل قبل التأكيد.",
          ]
            .filter(Boolean)
            .join(" "),
          [
            "Delivery applies to consoles and accessories; digital games and accounts are handed over in the order chat.",
            feeEn,
            "Enter your city at checkout and the delivery fee is shown before you confirm.",
          ]
            .filter(Boolean)
            .join(" "),
        ),
        { reason: city ? "delivery_fee_city" : fees ? "delivery_fee" : "delivery_general" },
      );
    }

    case "site_login": {
      return build(
        say(
          "لاسترجاع كلمة مرور حسابك في الموقع: افتح صفحة الدخول (/auth) واضغط «هل نسيت كلمة المرور؟»، ثم اختر الاسترجاع برقم الهاتف أو برقم العضوية أو بالبريد الإلكتروني إن كان مربوطاً بحسابك، ويصلك رمز تعيّن به كلمة مرور جديدة. لا ترسل كلمة المرور هنا. وإذا كنت تقصد حساب نينتندو الذي استلمته من طلب، فبياناته في محادثة ذلك الطلب.",
          "To reset your website password: open the sign-in page (/auth), tap \"Forgot password?\", then reset by phone number, member number, or email if one is linked — you'll get a code to set a new password. Please don't send your password here. If you mean a Nintendo account you received in an order, its details are in that order's chat.",
        ),
        {
          suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
          reason: "site_password_reset",
        },
      );
    }

    case "account_credentials": {
      const order = detection.order;
      if (!order) {
        return build(
          say(
            "لا توجد طلبات على حسابك حتى الآن، لذلك لا توجد بيانات حساب لعبة لإرسالها. إذا كانت مشكلتك في الدخول إلى حسابك بالموقع فاكتب «نسيت كلمة المرور» وأشرح لك الخطوات.",
            "There are no orders on your account yet, so there are no game account details to send. If you can't sign in to the website, type \"forgot password\" and I'll walk you through it.",
          ),
          { reason: "credentials_no_order" },
        );
      }
      const delivered = order.items.filter((item) => item.credsSentAt);
      const card: SupportCard = {
        kind: "order",
        code: order.code,
        text: order.items.map((i) => i.title).join(", "),
      };
      if (delivered.length) {
        return build(
          say(
            `بيانات الحساب مرسلة في محادثة الطلب ${order.code}. افتحها واضغط «إظهار» لعرض كلمة المرور.`,
            `Your account details were delivered in the chat of order ${order.code}. Open it and tap "Show" to reveal the password.`,
          ),
          { cards: [card], reason: "credentials_already_delivered" },
        );
      }
      if (order.status === "cancelled") {
        return build(
          say(
            `طلبك ${order.code} ملغى، لذلك لن تُرسل بيانات له.`,
            `Order ${order.code} is cancelled, so no account details will be sent for it.`,
          ),
          { cards: [card], reason: "credentials_order_cancelled" },
        );
      }
      if (order.paymentStatus !== "paid") {
        return build(
          say(
            `طلبك ${order.code} لم يُدفع بعد (${PAYMENT_I18N.ar[order.paymentStatus] ?? order.paymentStatus})، وتُرسل بيانات الحساب في محادثة الطلب بعد تأكيد الدفع.`,
            `Order ${order.code} is not paid yet (${PAYMENT_I18N.en[order.paymentStatus] ?? order.paymentStatus}); the account details are sent in the order chat once payment is confirmed.`,
          ),
          { cards: [card], reason: "credentials_order_unpaid" },
        );
      }
      return build(
        say(
          `طلبك ${order.code} مدفوع وقيد التجهيز، وتصلك بيانات الحساب في محادثة الطلب فور تجهيزها.`,
          `Order ${order.code} is paid and being prepared; the account details arrive in the order chat as soon as they're ready.`,
        ),
        { cards: [card], reason: "credentials_in_preparation" },
      );
    }

    case "verification_code": {
      const text =
        lang === "en"
          ? "Keep the verification code screen open on your Nintendo Switch. Please reply with your Order Code, and our team will fetch your code immediately!"
          : "لا تُغلق شاشة الرمز على جهازك. أرسل رقم الطلب وسنجلب رمز التحقق من بريد الحساب ونرسله لك فوراً.";
      return build(text, {
        suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
        escalate: true,
        reason: "verification_code_flow",
      });
    }

    case "account_login_problem":
    case "game_not_opening":
    case "primary_device": {
      const { article } = pickArticle(input, detection, ctx.articles, memory, hint?.articleId);
      if (article) {
        const steps = article.steps.map((step, i) => `${i + 1}. ${step}`);
        // An article the admin marked «escalate» hands over, after its steps if it has any.
        if (article.escalate) {
          return build(
            [...(steps.length ? [`${article.title}:`, ...steps] : []), escalateNote].join("\n"),
            {
              articleId: article.id,
              escalate: true,
              suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
              reason: "article_escalate",
            },
          );
        }
        // Its clarifying question closes the answer once, so the next message can narrow it.
        const ask =
          article.ask && !memory.askedQuestions.includes(article.id) ? article.ask : undefined;
        return build([`${article.title}:`, ...steps, ...(ask ? [ask] : [])].join("\n"), {
          articleId: article.id,
          ...(ask ? { asked: article.id } : {}),
          suggestions: [
            lang === "en" ? "Still not working" : "جربت وما نفع",
            SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم",
          ],
          reason: "article_match",
        });
      }
      const text =
        lang === "en"
          ? "Please tell me the error code or message appearing on your screen, or send a screenshot."
          : "أخبرني ما يظهر بالضبط على الشاشة (نص الرسالة أو رمز الخطأ) وسأساعدك بخطوات حلها فوراً.";
      return build(text, {
        suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
        reason: "problem_needs_detail",
      });
    }

    case "refund_cancel": {
      /*
        Never a promise: a cancellation or refund is decided by staff against
        the order's delivery record. The bot says what the policy says and
        hands over.
      */
      const clauses = [
        policyLine(ctx, "policy_no_refund"),
        policyLine(ctx, "policy_wallet"),
      ].filter((line): line is string => Boolean(line));
      const order = detection.order;
      const text = say(
        [
          `طلبات الإلغاء والاسترجاع يراجعها فريق الدعم، ولا أستطيع تنفيذها أو تأكيدها بنفسي.${order ? ` (طلبك ${order.code})` : ""}`,
          ...clauses,
          "سأحوّلك لموظف الآن — اكتب سبب الطلب وسيردّ عليك في نفس المحادثة.",
        ].join("\n"),
        [
          `Cancellations and refunds are reviewed by our support team; I can't carry them out or confirm them myself.${order ? ` (order ${order.code})` : ""}`,
          "I'm handing you to a team member now — write the reason and they'll reply in this chat.",
        ].join("\n"),
      );
      return build(text, {
        ...(order
          ? {
              cards: [
                {
                  kind: "order" as const,
                  code: order.code,
                  text: order.items.map((i) => i.title).join(", "),
                },
              ],
            }
          : {}),
        escalate: true,
        suggestions: [SUGGESTIONS_I18N[lang]?.support ?? "تحدث مع الدعم"],
        reason: "refund_to_staff",
      });
    }

    case "warranty": {
      const clause = policyLine(ctx, "policy_warranty");
      const text = say(
        clause
          ? `${clause} الشروط كاملة في صفحة السياسة (/policy). إذا واجهت مشكلة، اكتبها هنا مع رقم الطلب.`
          : "إذا واجهت مشكلة في حساب أو لعبة استلمتها منا، اكتبها هنا مع رقم الطلب ويراجعها الفريق. شروط الضمان كاملة في صفحة السياسة (/policy).",
        "If something you received from us stops working, describe it here with your order code and the team will review it. The full warranty terms are on the policy page (/policy).",
      );
      return build(text, {
        suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
        reason: clause ? "policy_warranty" : "policy_warranty_general",
      });
    }

    case "banana_wallet": {
      // «شلون اشحن المحفظة» asks how to top up, not what the balance is.
      if (matchAny(surfaces(input), TOPUP_HINTS)) {
        const lines = [
          say(
            "تعبئة المحفظة من صفحة المحفظة (/wallet) بإحدى هذه الطرق:",
            "Top up your wallet from the wallet page (/wallet) with one of these:",
          ),
          ...topUpLines(ctx, lang === "en" || lang === "tr" ? "en" : "ar"),
        ];
        if (ctx.wallet) {
          lines.push(
            say(
              `رصيدك الحالي ${Math.round(ctx.wallet.balance).toLocaleString("en-US")} د.ع.`,
              `Your current balance is ${Math.round(ctx.wallet.balance).toLocaleString("en-US")} IQD.`,
            ),
          );
          if (ctx.wallet.pendingTopUps.length) {
            lines.push(
              say(
                `لديك ${ctx.wallet.pendingTopUps.length} طلب تعبئة قيد المراجعة.`,
                `You have ${ctx.wallet.pendingTopUps.length} top-up request(s) under review.`,
              ),
            );
          }
        }
        return build(lines.join("\n"), { reason: "wallet_topup_methods" });
      }

      // Answer with the member's own figures when they are available — a
      // generic explainer is useless to someone asking where their top-up went.
      const wallet = ctx.wallet;
      if (wallet) {
        const money = `${Math.round(wallet.balance).toLocaleString("en-US")} ${
          lang === "en" ? "IQD" : "د.ع"
        }`;
        const lines: string[] =
          lang === "en"
            ? [
                `Your wallet balance is ${money}, and you have ${wallet.bananaBalance.toLocaleString("en-US")} Bananas.`,
              ]
            : [
                `رصيد محفظتك الحالي ${money}، ولديك ${wallet.bananaBalance.toLocaleString("en-US")} موزة.`,
              ];

        if (wallet.pendingTopUps.length) {
          const total = wallet.pendingTopUps.reduce((sum, entry) => sum + entry.amount, 0);
          lines.push(
            lang === "en"
              ? `You have ${wallet.pendingTopUps.length} top-up request(s) worth ${Math.round(total).toLocaleString("en-US")} IQD still under review — they are credited as soon as the team confirms the transfer.`
              : `لديك ${wallet.pendingTopUps.length} طلب تعبئة بقيمة ${Math.round(total).toLocaleString("en-US")} د.ع قيد المراجعة، وتُضاف فور تأكيد الفريق للتحويل.`,
          );
        }

        /*
          Under maintenance the bot must not advertise what the shop has
          paused: it says the balance is kept and the feature is coming back.
        */
        const bananasPaused = isUnderMaintenance("bananas") || isUnderMaintenance("bananaMarket");
        lines.push(
          bananasPaused
            ? lang === "en"
              ? "Bananas and the Banana Market are under maintenance for now; your balance is kept in full and will be usable again soon."
              : "الموز وسوق الموز تحت الصيانة حالياً؛ رصيدك محفوظ بالكامل وسيعود استخدامه قريباً."
            : lang === "en"
              ? "Bananas are earned on every order and can be redeemed for discounts or traded in the Banana Market."
              : "تُجمع الموز من كل طلب، ويمكن استبدالها بخصومات أو تداولها في سوق الموز.",
        );

        return build(lines.join(" "), {
          suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
          reason: wallet.pendingTopUps.length ? "wallet_balance_pending" : "wallet_balance",
        });
      }

      const text =
        isUnderMaintenance("bananas") || isUnderMaintenance("bananaMarket")
          ? lang === "en"
            ? "Banana Wallet is our reward points system. Bananas and the Banana Market are under maintenance for now; every balance is kept in full."
            : "محفظة الموز هي نظام المكافآت في المتجر. الموز وسوق الموز تحت الصيانة حالياً، وكل الأرصدة محفوظة بالكامل."
          : lang === "en"
            ? "Banana Wallet is our reward points system: earn Bananas on every order, redeem them for discounts and perks, or trade them in the live peer-to-peer Banana Market!"
            : "محفظة الموز (Banana Wallet) هي نظام المكافآت الحصري: تجمع الموز من مشترياتك وتستبدله بخصومات ومكافآت، أو تتداول به في «سوق الموز» الحي وفق أسعار العرض والطلب.";
      return build(text, {
        suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
        reason: "faq_banana",
      });
    }

    case "price_question":
    case "product_search": {
      const found = detection.products.length
        ? detection.products
        : findProducts(input, ctx.products, 3);

      if (found.length) {
        const text =
          lang === "en"
            ? "Here are the matching products in our store:"
            : lang === "ku"
              ? "Berhemên dîtî yên li dikanê:"
              : lang === "tr"
                ? "Mağazamızdaki eşleşen ürünler:"
                : "إليك أبرز المنتجات المتوفرة في المتجر:";

        return build(text, {
          cards: found.map((p) => productCard(p, symbol, lang)),
          suggestions: found
            .slice(0, 3)
            .map((p) => (lang !== "ar" && p.titleEn ? p.titleEn : p.title)),
          reason: "catalogue_match",
        });
      }

      const noMatchText =
        lang === "en"
          ? "Please tell me the name of the game or accessory you're looking for, and I'll find its availability and price for you!"
          : lang === "ku"
            ? "Navê lîstik an aksesorê binivîse da ku biha û rewşa wê bibînim!"
            : lang === "tr"
              ? "Aradığınız oyun veya aksesuarın adını yazın, fiyat ve stok bilgisini getireyim!"
              : "أخبرني باسم اللعبة أو الإكسسوار وسأعطيك سعره وتفاصيله فوراً!";

      return build(noMatchText, {
        suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
        reason: "catalogue_no_match",
      });
    }

    default:
      break;
  }

  // Fallback for general queries
  const streak = (memory.unknownStreak ?? 0) + 1;

  // Twice in a row the engine could not place the message: a person takes it.
  if (streak >= 2) {
    return escalate(
      "unknown_twice",
      say(
        "يبدو أني ما فهمت طلبك بدقة، فأحوّلك لموظف يكمل معك هنا — اكتب سؤالك وسيردّ عليك في نفس المحادثة.",
        "I don't seem to understand what you need, so I'm handing you to a team member — write your question and they'll reply in this chat.",
      ),
    );
  }

  // «عندي مشكلة» with nothing else: ask which kind rather than guess.
  if (matchAny(surfaces(input), PROBLEM_HINTS)) {
    return build(
      say(
        "خليني أساعدك — شنو نوع المشكلة؟ طلب أو توصيل، دفع أو محفظة، حساب لعبة أو لعبة ما تشتغل، أو الدخول لحسابك بالموقع؟",
        "Let me help — what kind of problem is it? An order or delivery, payment or wallet, a game account or a game that won't start, or signing in to the website?",
      ),
      {
        suggestions:
          lang === "en" || lang === "tr"
            ? ["Order Status", "Payment Methods", "Game not working", "Talk to Support"]
            : ["حالة طلبي", "طرق الدفع", "اللعبة ما تشتغل", "تحدث مع الدعم"],
        reason: "problem_needs_kind",
        memory: { unknownStreak: streak },
      },
    );
  }

  const defaultText =
    lang === "en"
      ? "Welcome to Bananto Store! 🎮 I'm your AI gaming assistant. I can help you with: browsing games & accessories, checking prices, tracking orders, explaining payment methods, or transferring you to an admin."
      : lang === "ku"
        ? "Bi xêr hatî Bananto Store! 🎮 Ez alîkarê te yê zîrek im. Ez dikarim alîkariyê bidim bo: dîtina lîstikan, biha, şopandina siparîşan, rêyên dravdanê, an peywendî bi rêvebir re."
        : lang === "tr"
          ? "Bananto Store'a hoş geldiniz! 🎮 Akıllı asistanınız olarak size oyun/aksesuar arama, fiyat bilgisi, sipariş takibi ve ödeme yöntemleri konularında yardımcı olabilirim."
          : "أهلاً بك في متجر بنانا ستور! 🎮 أستطيع مساعدتك في: تصفح الألعاب والإكسسوارات، معرفة الأسعار، متابعة الطلبات، شرح طرق الدفع، أو تحويلك للإدارة مباشرة.";

  return build(defaultText, {
    suggestions: SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default,
    reason: "unknown_intent",
    memory: { unknownStreak: streak },
  });
}

/** Suggestion chips shown before the user types anything. */
export function openingSuggestions(ctx: SupportContext): string[] {
  const lang = ctx.lang ?? "ar";
  return SUGGESTIONS_I18N[lang]?.default ?? SUGGESTIONS_I18N.ar.default;
}

export const INTENT_IDS = Object.keys(INTENT_PHRASES);
