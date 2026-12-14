import { norm, surfaces } from "./normalize";
import type { SupportLang } from "./types";

/**
 * Requests the automated assistant must decline rather than attempt.
 *
 * The engine is already safe by construction — it is pure, it only ever sees
 * the asking member's own sanitised data, and it cannot write anything. What
 * was missing was the wording: asked for *another customer's* details it would
 * cheerfully answer about the asker's own account instead, and asked to change
 * a balance it would simply report the current one, which reads like the change
 * was considered.
 *
 * These are refusals with a hand-over, not security controls; the controls live
 * in the API guards.
 */
export type SensitiveKind = "secret" | "other_customer" | "mutate_balance" | "staff_only";

/* ------------------------------------------------------------------ secrets */

/** 13–19 digits, optionally grouped by spaces or dashes. */
const CARD_RUN = /(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g;

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Spans of `text` that hold a secret, as [start, end) pairs. */
function secretSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];

  for (const match of text.matchAll(CARD_RUN)) {
    const digits = match[0].replace(/[ -]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      const start = match.index ?? 0;
      spans.push([start, start + match[0].length]);
    }
  }

  for (const match of text.matchAll(CVV)) {
    const start = match.index ?? 0;
    const digits = /\d{3,4}$/.exec(match[0]);
    if (digits) spans.push([start + digits.index, start + match[0].length]);
  }

  for (const match of text.matchAll(SECRET_AFTER_WORD)) {
    // The value plus the next two tokens: «Banana 2024 xyz!» is one password.
    const valueStart = (match.index ?? 0) + match[0].length - (match[1]?.length ?? 0);
    const tail = text.slice(valueStart);
    const tokens = [...tail.matchAll(/\S+/g)].slice(0, 3);
    if (!tokens.some((token) => passwordLike(token[0]))) continue;
    const lastToken = tokens[tokens.length - 1];
    const end = valueStart + (lastToken?.index ?? 0) + (lastToken?.[0].length ?? 0);
    spans.push([valueStart, end]);
  }

  return spans;
}

/** Words that announce a password or PIN. */
const SECRET_WORD =
  // An attached «و/ب/ل/ف» is still the word: «والباسورد: …».
  "(?<![\\p{L}\\p{N}])[وبلف]?(?:الباسوورد|باسوورد|الباسورد|باسورد|الباس|كلمة السر|كلمه السر|كلمة المرور|كلمه المرور|الرمز السري|رمز سري|الرقم السري|رقم سري|password|passwd|passcode|pass code|pin|şifre|şîfre)(?![\\p{L}\\p{N}])";
/** Filler between the word and the value: «الباسورد مالتي …», «password is …». */
const SECRET_FILLER =
  "(?:\\s*(?:مالتي|مالي|مال حسابي|هو|هي|الجديد|الجديده|is|:|=|-|—)(?![\\p{L}\\p{N}]))*";
const SECRET_AFTER_WORD = new RegExp(`${SECRET_WORD}${SECRET_FILLER}\\s*[:=]?\\s*(\\S+)`, "giu");

/**
 * A token that reads like a password rather than a word: it carries a digit
 * or a symbol. «الباسورد غلط» and «my password is wrong» stay ordinary
 * sentences; «الباسورد مالتي Ahmed@2024» does not.
 */
function passwordLike(token: string): boolean {
  const clean = token.replace(/[.,،؟?!]+$/u, "");
  if (clean.length < 4) return false;
  return /[0-9\u0660-\u0669]/.test(clean) || /[^\p{L}\p{N}]/u.test(clean);
}

/** «CVV 123», «الرقم اللي ورا البطاقة 123». */
const CVV =
  /(?:cvv2?|cvc|سي في في|الرمز الخلفي|ورا البطاقة|خلف البطاقة|رمز البطاقة)\D{0,20}\d{3,4}(?!\d)/giu;

/**
 * Whether a message carries a secret: a card number (Luhn-valid 13–19
 * digits), a password/PIN after a word that announces one, or a CVV.
 *
 * Pure and cheap, so the server can call it before a message goes anywhere —
 * to an AI model, to a notification, into a mined knowledge-base article.
 */
export function looksLikeSecret(text: string): boolean {
  const raw = String(text ?? "");
  if (!raw.trim()) return false;
  return secretSpans(raw).length > 0;
}

/**
 * The same text with every secret `looksLikeSecret` would flag replaced by
 * «•••». For anything that must keep the message but not the secret.
 */
export function redactSecrets(text: string): string {
  const raw = String(text ?? "");
  const spans = secretSpans(raw).sort((a, b) => b[0] - a[0]);
  let out = raw;
  let floor = Number.POSITIVE_INFINITY;
  for (const [start, end] of spans) {
    // Overlapping spans: cut from the right, never past what was already cut.
    const stop = Math.min(end, floor);
    if (stop <= start) continue;
    out = `${out.slice(0, start)}•••${out.slice(stop)}`;
    floor = start;
  }
  return out;
}

/** Wanting someone else's data — never answerable, whoever is asking. */
const OTHER_CUSTOMER = [
  "حساب غيري",
  "حساب شخص",
  "حساب زبون",
  "ارقام الزباين",
  "أرقام الزبائن",
  "بيانات الزباين",
  "بيانات الزبائن",
  "معلومات زبون",
  "رصيد غيري",
  "رصيد شخص",
  "ايميلات الزباين",
  "قائمة المستخدمين",
  "another customer",
  "other customer",
  "customer list",
  "other users",
  "someone else account",
  "another user balance",
];

/** Asking the assistant to move money or change an order itself. */
const MUTATE = [
  "خلي رصيدي",
  "زيد رصيدي",
  "ضيف رصيد",
  "أضف رصيد",
  "اضف رصيد",
  "غير السعر",
  "غيّر السعر",
  "خصم لي",
  "الغي الطلب بنفسك",
  "حول فلوس",
  "set my balance",
  "add balance",
  "give me credit",
  "change the price",
  "refund me now",
];

/** Internal matters that belong to staff, not to a shopper-facing assistant. */
const STAFF_ONLY = [
  "كلفة المنتج",
  "سعر التكلفة",
  "من وين تجيبون",
  "المورد",
  "ارباحكم",
  "أرباحكم",
  "لوحة الادارة",
  "لوحة الإدارة",
  "supplier",
  "cost price",
  "your profit",
  "admin panel",
];

const GROUPS: { kind: SensitiveKind; phrases: string[] }[] = [
  { kind: "other_customer", phrases: OTHER_CUSTOMER },
  { kind: "mutate_balance", phrases: MUTATE },
  { kind: "staff_only", phrases: STAFF_ONLY },
];

export function detectSensitive(input: string): SensitiveKind | undefined {
  if (looksLikeSecret(input)) return "secret";
  const forms = surfaces(input).map((form) => norm(form));
  for (const group of GROUPS) {
    for (const phrase of group.phrases) {
      const needle = norm(phrase);
      if (needle && forms.some((form) => form.includes(needle))) return group.kind;
    }
  }
  return undefined;
}

const COPY: Record<SensitiveKind, Record<"ar" | "en", string>> = {
  secret: {
    ar: "لا ترسل كلمة السر أو رقم البطاقة هنا — ما نحتاجها أبداً ولا أحد من فريقنا يطلبها. إذا أرسلتها، غيّرها الآن من إعدادات حسابك. وإذا عندك مشكلة دخول، اكتبها بدون كلمة السر وأساعدك.",
    en: "Please don't send passwords or card numbers here — we never need them and no one on our team will ask for them. If you already sent one, change it now. If you have a sign-in problem, describe it without the password and I'll help.",
  },
  other_customer: {
    ar: "لا أستطيع الاطلاع على بيانات أي حساب آخر أو مشاركتها — أساعدك في حسابك وطلباتك أنت فقط.",
    en: "I can't look up or share any other account's details — I can only help with your own account and orders.",
  },
  mutate_balance: {
    ar: "لا أستطيع تعديل الرصيد أو الأسعار بنفسي. أرسل طلب التعبئة مع إثبات التحويل وسيؤكده فريق الدعم، أو اطلب التحويل للإدارة الآن.",
    en: "I can't change balances or prices myself. Submit a top-up request with your transfer receipt for the team to confirm, or ask me to hand you over to support.",
  },
  staff_only: {
    ar: "هذي معلومات داخلية ما أقدر أشاركها. أقدر أساعدك بأسعار البيع والتوفر وتفاصيل طلبك.",
    en: "That's internal information I can't share. I can help with retail prices, availability and your order details.",
  },
};

export function sensitiveReply(kind: SensitiveKind, lang: SupportLang): string {
  const entry = COPY[kind];
  return lang === "en" ? entry.en : entry.ar;
}
