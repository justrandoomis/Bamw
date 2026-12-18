/**
 * Text normalisation for Arabic (incl. Iraqi dialect), English and Kurdish
 * input, plus arabizi (Arabic typed in latin letters).
 *
 * Everything the engine matches on goes through `norm()` first, so a user can
 * write "ماكو حساب", "makoo hsab" or "MAKU HISAB" and still land on the same
 * intent.
 */

const DIACRITICS = /[\u064b-\u0652\u0670\u0640]/g;

/** latin -> arabic transliteration for arabizi input */
const ARABIZI: [RegExp, string][] = [
  [/kh/g, "خ"],
  [/sh/g, "ش"],
  [/ch/g, "ج"],
  [/th/g, "ث"],
  [/gh/g, "غ"],
  [/aa|ee|oo|ou/g, "ا"],
  [/3/g, "ع"],
  [/7/g, "ح"],
  [/9/g, "ق"],
  [/5/g, "خ"],
  [/2/g, "ا"],
];

/** Normalise a string for matching. Keeps words, drops noise. */
export function norm(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(DIACRITICS, "")
    .replace(/[\u0623\u0625\u0622]/g, "ا")
    .replace(/\u0649/g, "ي")
    .replace(/\u0629/g, "ه")
    .replace(/\u0624/g, "و")
    .replace(/\u0626/g, "ي")
    .replace(/\u06a9/g, "ك")
    .replace(/\u06af/g, "غ")
    .replace(/\u06cc/g, "ي")
    // «ظمان» for «ضمان»: one sound in Iraqi, two letters on the keyboard.
    .replace(/\u0638/g, "ض")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/(\p{L})\1{2,}/gu, "$1$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Second pass: convert a latin-only message into arabic letters. */
export function arabize(value: string): string {
  const text = norm(value);
  if (/[\u0600-\u06ff]/.test(text)) return text;
  let out = text;
  for (const [pattern, replacement] of ARABIZI) out = out.replace(pattern, replacement);
  return out
    .replace(/a/g, "ا")
    .replace(/b/g, "ب")
    .replace(/t/g, "ت")
    .replace(/j/g, "ج")
    .replace(/d/g, "د")
    .replace(/r/g, "ر")
    .replace(/z/g, "ز")
    .replace(/s/g, "س")
    .replace(/f/g, "ف")
    .replace(/q/g, "ق")
    .replace(/k/g, "ك")
    .replace(/l/g, "ل")
    .replace(/m/g, "م")
    .replace(/n/g, "ن")
    .replace(/h/g, "ه")
    .replace(/w|v/g, "و")
    .replace(/y|i|e|o|u/g, "ي")
    .replace(/[a-z]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** arabic -> latin transliteration (game titles written in Arabic). */
const LATIN: Record<string, string> = {
  ا: "a",
  أ: "a",
  إ: "a",
  آ: "a",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "j",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "d",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "g",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  و: "w",
  ي: "y",
  ى: "a",
  ة: "h",
  ء: "",
  ؤ: "w",
  ئ: "y",
  پ: "p",
  چ: "ch",
  ژ: "j",
  گ: "g",
  ڤ: "v",
};

/** Convert arabic script into latin letters so "زيلدا" can match "Zelda". */
export function latinize(value: string): string {
  const text = norm(value);
  let out = "";
  for (const char of text) out += LATIN[char] ?? char;
  return out.replace(/\s+/g, " ").trim();
}

/** Consonant skeleton: vowel-insensitive key ("zylda"/"zelda" -> "zld"). */
export function skeleton(value: string): string {
  return latinize(value)
    .replace(/[aeiouwy]/g, "")
    .replace(/(.)\1+/g, "$1");
}

/** Words that carry no entity meaning and must not drive a catalogue match. */
export const STOPWORDS = new Set([
  "لعبه",
  "لعبة",
  "العبه",
  "اللعبه",
  "اللعبة",
  "العاب",
  "الالعاب",
  "حساب",
  "الحساب",
  "سعر",
  "السعر",
  "بكم",
  "كم",
  "عندكم",
  "عندك",
  "متوفر",
  "موجود",
  "ابحث",
  "اريد",
  "اشتري",
  "شراء",
  "الى",
  "على",
  "من",
  "في",
  "هل",
  "او",
  "مع",
  "شنو",
  "شكد",
  "game",
  "games",
  "the",
  "of",
  "for",
  "and",
  "price",
  "how",
  "much",
  "want",
  "buy",
  "account",
  // Category words: «اكسسوارات» is one letter from «Kart» on the skeleton.
  "اكسسوارات",
  "اكسسوار",
  "الاكسسوارات",
  "ملحقات",
  "احدث",
  "accessories",
  "accessory",
  // Question words: «is it supported» used to fuzzy-match «EA Sports».
  "is",
  "it",
  "this",
  "that",
  "do",
  "does",
  "can",
  "you",
  "have",
  "any",
  "available",
  "supported",
  "support",
  "work",
  "works",
  "working",
  "please",
  "switch",
  "nintendo",
  "نينتندو",
  "سويتش",
]);

/** Meaningful words only (entity candidates). */
export function contentTokens(value: string): string[] {
  return tokens(value).filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** Both matching surfaces for one message. */
export function surfaces(input: string): string[] {
  const base = norm(input);
  const latin = arabize(input);
  const romanised = latinize(input);
  const all = [base, latin, romanised].filter(
    (item, index, list) => item && list.indexOf(item) === index,
  );
  return all.length ? all : [base];
}

export function tokens(value: string): string[] {
  return norm(value).split(" ").filter(Boolean);
}

/** Levenshtein distance, capped for speed. */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length || !b.length) return Math.max(a.length, b.length);
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}

/** Options for `fuzzyHas` / `matchAny`. */
export interface MatchOptions {
  /**
   * No typo tolerance. Greetings and thanks are short and look like other
   * words: «شلون» is one letter from «شلونك», so «شلون اشحن المحفظة» used to
   * be answered as a greeting.
   */
  exact?: boolean;
}

const LATIN_ONLY = /^[a-z0-9\s]+$/;

/**
 * Whether `phrase` (already normalised) appears in `haystack` as whole words.
 *
 * Latin phrases must sit on word boundaries (a trailing plural «s» is fine):
 * «hi» is inside «this» and «support» inside «supported», and both used to
 * score. Arabic phrases of three letters or fewer must be a whole word too,
 * allowing one attached conjunction/preposition (و ب ل ف ك): «هلا» should not
 * fire inside «هلاك», «احد» not inside «واحد». Longer Arabic phrases keep
 * substring matching, because Arabic glues articles and pronouns onto words.
 */
function wholeWordHit(haystack: string, phrase: string): boolean {
  const words = haystack.split(" ");
  const parts = phrase.split(" ");
  const latin = LATIN_ONLY.test(phrase);
  const short = !phrase.includes(" ") && phrase.length <= 3;
  if (!latin && !short) return haystack.includes(phrase);
  for (let i = 0; i + parts.length <= words.length; i += 1) {
    let ok = true;
    for (let j = 0; j < parts.length; j += 1) {
      const word = words[i + j] ?? "";
      const part = parts[j] ?? "";
      const last = j === parts.length - 1;
      if (word === part) continue;
      if (latin && last && word === `${part}s`) continue;
      if (
        !latin &&
        j === 0 &&
        word.length === part.length + 1 &&
        /^[وبلفك]/.test(word) &&
        word.slice(1) === part
      )
        continue;
      ok = false;
      break;
    }
    if (ok) return true;
  }
  return false;
}

/** Fuzzy word containment: tolerates one or two typos in longer words. */
export function fuzzyHas(haystack: string, needle: string, options: MatchOptions = {}): boolean {
  const target = norm(needle);
  if (!target) return false;
  if (wholeWordHit(haystack, target)) return true;
  if (options.exact) return false;
  if (target.includes(" ")) return false;
  const tolerance = target.length >= 7 ? 2 : target.length >= 5 ? 1 : 0;
  if (!tolerance) return false;
  return haystack.split(" ").some(
    (word) =>
      // One containing the other is a different word («supported», «يشتغل» vs
      // «مايشتغل»), already judged by the whole-word rule above — not a typo.
      !word.includes(target) &&
      !target.includes(word) &&
      Math.abs(word.length - target.length) <= tolerance &&
      distance(word, target) <= tolerance,
  );
}

/** True when any of the phrases appears (fuzzily) in any surface of the input. */
export function matchAny(
  inputSurfaces: string[],
  phrases: string[],
  options: MatchOptions = {},
): string | undefined {
  for (const phrase of phrases) {
    for (const surface of inputSurfaces) {
      if (fuzzyHas(surface, phrase, options)) return phrase;
    }
  }
  return undefined;
}

/**
 * Codes and numbers carry no language: «BN-482913» or «2137-8056» alone used to
 * be counted as English letters and switched an Arabic conversation to an
 * English answer.
 */
function withoutCodes(raw: string): string {
  return raw
    .replace(/\bBN-?(?:G-?)?[A-Za-z0-9]{4,}\b/gi, " ")
    .replace(/\b[A-Za-z]{1,4}[-_]?\d{3,}\b/g, " ")
    .replace(/0x[0-9a-f]{4,8}/gi, " ")
    .replace(/[0-9\u0660-\u0669]+/g, " ");
}

/**
 * Detect the language the answer should be written in.
 *
 * Use Arabic for Arabic-script messages until all replies support Sorani.
 */
export function detectLang(
  input: string,
  fallback: "ar" | "en" | "ku" | "tr" = "ar",
): "ar" | "en" | "ku" | "tr" {
  const raw = withoutCodes(String(input ?? "")).trim();
  if (!raw) return fallback;

  const arabicChars = (raw.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latinChars = (raw.match(/[a-zA-Z\u00c0-\u024f]/g) ?? []).length;

  if (arabicChars > 0) return "ar";
  if (latinChars === 0) return fallback;

  const turkishSpecific = /[ğüşıöçĞÜŞİÖÇ]/.test(raw) && !/[êîû]/i.test(raw);
  const kurmanji =
    /[êîû]/i.test(raw) ||
    /\b(ez|tu|em|hûn|dixwazim|bipirse|spas|silav|heye|nîne|chawa|bashi|çawa|erê|na|slaw|supas)\b/i.test(
      raw,
    );

  if (kurmanji) return "ku";
  if (turkishSpecific) return "tr";
  if (
    /\b(merhaba|nasılsın|fiyat|fiyatı|sipariş|oyun|odeme|destek|nasil|alabilirim|evet|hayir)\b/i.test(
      raw,
    )
  ) {
    return "tr";
  }
  return "en";
}

/**
 * Sorani (Central Kurdish): the vowels and letters only Kurdish writes (ێ ۆ ە
 * ڕ ڵ ڤ), or one of its everyday words. «گ چ پ ک ی» do not count: an Iraqi
 * types «شگد» and «چان», and some keyboards give the Persian ک and ی for
 * every ك and ي.
 */
export function looksSorani(input: string): boolean {
  const text = String(input ?? "");
  return (
    /[\u06ce\u06c6\u06d5\u0695\u06b5\u06a4]/.test(text) ||
    /(?:^|\s)(?:سلاو|سوپاس|نرخ[یي]?|پاره|چون[یي]|باشه|کوا|دەتوانم)(?=\s|$|[؟?!.،])/.test(text)
  );
}

/** Extract a device/store error code such as 2137-8056 or 0x80070057. */
export function findErrorCode(input: string): string | undefined {
  const hex = input.match(/0x[0-9a-f]{4,8}/i);
  if (hex) return hex[0];
  // Not a slice of a longer digit run: «4111-1111-1111-1111» is a card number.
  const nintendo = input.match(/(?<![\d-])\d{4}\s?[-–]\s?\d{4}(?![\d]|\s?[-–]\s?\d)/);
  if (nintendo) return nintendo[0].replace(/\s/g, "");
  return undefined;
}

/**
 * Extract an order code such as BN-123456 / BN-G-AB12CD, or a bare 5+ digit
 * reference. `explicit` is true only for the lettered form — a bare number may
 * just as well be a phone number, so it only counts when it matches an order.
 */
export function findOrderCode(input: string): string | undefined {
  return findOrderReference(input)?.code;
}

export function findOrderReference(input: string): { code: string; explicit: boolean } | undefined {
  const shop = input.match(/\bBN[-_]?(?:G[-_]?)?[A-Za-z0-9]{4,}\b/i);
  if (shop) return { code: shop[0].toUpperCase().replace(/_/g, "-"), explicit: true };
  const coded = input.match(/\b[A-Za-z]{2,4}[-_]?\d{4,}\b/);
  if (coded) return { code: coded[0].toUpperCase().replace(/_/g, "-"), explicit: true };
  const bare = input.match(/(?<![\d-])\d{5,}(?![\d-])/);
  return bare ? { code: bare[0], explicit: false } : undefined;
}
