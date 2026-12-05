/**
 * Text normalisation for Arabic, English and Kurdish (Sorani) search input.
 *
 * People type the same problem a dozen ways: with or without diacritics, with
 * "ا" spelled as "أ", with words run together ("مايشتغل"), in Latin letters, or
 * with a typo. Everything here exists to collapse those variants onto one
 * comparable form before scoring.
 */

/* Tashkeel, Quranic marks and tatweel carry no search meaning. */
const DIACRITICS = /[ً-ٰٟۖ-ۭـ]/g;

/*
  Everything NFKD peeled off a letter.

  `normalize` decomposes, and then turns anything that is not a letter or a
  digit into a space — and a combining accent is neither. So «Pokémon» became
  «poke mon», two tokens, and the fourteen Pokémon titles in the catalogue were
  indexed under a name no customer types. The exact and prefix rungs could not
  reach them at all; they survived only on the run-together rung, and an Arabic
  query could not reach them by any rung, because «بوكيمون» transliterates to
  one word and the index held two.

  Eighteen names in the supplier sheet carry an accent. This is what makes them
  searchable.
*/
const COMBINING_MARKS = /\p{M}/gu;

/* Letters that users interchange freely across Arabic/Kurdish/Farsi keyboards. */
const LETTER_FOLDS: Record<string, string> = {
  أ: "ا", // أ
  إ: "ا", // إ
  آ: "ا", // آ
  ٱ: "ا", // ٱ
  ى: "ي", // ى
  ئ: "ي", // ئ
  ی: "ي", // ی  (Farsi/Kurdish yeh)
  ے: "ي", // ے
  ێ: "ي", // ێ  (Kurdish e)
  ة: "ه", // ة
  ە: "ه", // ە  (Kurdish he)
  ؤ: "و", // ؤ
  ۆ: "و", // ۆ  (Kurdish o)
  ک: "ك", // ک  (Farsi/Kurdish kaf)
  ڵ: "ل", // ڵ  (Kurdish l)
  ڕ: "ر", // ڕ  (Kurdish r)
};

const LETTER_FOLD_RE = new RegExp(`[${Object.keys(LETTER_FOLDS).join("")}]`, "g");

/* Arabic-Indic and extended Arabic-Indic digits. */
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

function foldDigit(char: string): string {
  const code = char.charCodeAt(0);
  const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
  return String((code - base) as number);
}

/** Anything that is not a letter or a number becomes a separator. */
const NON_WORD = /[^\p{L}\p{N}]+/gu;

/*
  Trademark signs go before NFKD, which spells «™» out as "TM": «Super Mario
  Bros.™ Wonder» was indexed with a token "TM" — upper case, since the
  lowercasing had already run — that no customer types.
*/
const TRADEMARKS = /[™®©℠]/g;

/*
  An apostrophe joins rather than splits. «Luigi's Mansion» was «luigi s
  mansion», a stray one-letter token; as «luigis» it stems to «luigi», and
  «don't» becomes the «dont» the filler list already expects.
*/
const APOSTROPHES = /['’ʼ‘`´]/g;

/**
 * Canonical comparable form: lowercase, undiacritised, letter-folded,
 * punctuation-free, single-spaced.
 */
export function normalize(input: string): string {
  if (!input) return "";
  return input
    .replace(TRADEMARKS, " ")
    .replace(APOSTROPHES, "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(DIACRITICS, "")
    .replace(COMBINING_MARKS, "")
    .replace(LETTER_FOLD_RE, (char) => LETTER_FOLDS[char] ?? char)
    .replace(ARABIC_DIGITS, foldDigit)
    .replace(NON_WORD, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Space-free form. This is what makes "ما يشتغل" and "مايشتغل" — and
 * "joy con" / "joycon" / "joy-con" — the same string.
 */
export function squash(input: string): string {
  return normalize(input).replace(/\s+/g, "");
}

/* Definite article and common single-letter proclitics. Stripping "ال" is what
   lets the query "الحساب" reach the keyword "حساب". */
const AL_PREFIX = /^(?:وال|بال|كال|فال|ال)(?=.{3,})/;
const CONJ_PREFIX = /^(?:و|ف)(?=.{4,})/;

/** Conservative Arabic stem: only strips affixes that never change meaning. */
export function stem(token: string): string {
  let out = token.replace(AL_PREFIX, "").replace(CONJ_PREFIX, "");
  if (out.length > 4) {
    out = out.replace(/(?:ات|ين|ون|ها|هم)$/, "");
  }
  if (out.length > 4 && /(?:ing|ies|es|s)$/.test(out)) {
    out = out.replace(/ies$/, "y").replace(/(?:ing|es|s)$/, "");
  }
  return out || token;
}

/* Words that carry no discriminating signal on their own. They are not dropped
   — a query can be nothing but these — just scored far lower. */
const WEAK = new Set([
  "ما",
  "لا",
  "مو",
  "مب",
  "في",
  "من",
  "على",
  "الى",
  "عن",
  "هذا",
  "هذه",
  "هاي",
  "اني",
  "انا",
  "عندي",
  "صار",
  "ليش",
  "شنو",
  "شلون",
  "كيف",
  "ليه",
  "مشكله",
  "مساعده",
  "ساعدوني",
  "the",
  "a",
  "an",
  "is",
  "are",
  "my",
  "i",
  "to",
  "of",
  "in",
  "on",
  "it",
  "for",
  "and",
  "why",
  "how",
  "what",
  // Filler that shows up in almost every complaint — "account not working" and
  // "code not working" differ only in their first word, so the rest must not
  // outvote it.
  "not",
  "no",
  "wont",
  "dont",
  "doesnt",
  "cant",
  "cannot",
  "working",
  "works",
  "work",
  "problem",
  "issue",
  "help",
  "please",
  "with",
  "when",
  "still",
]);

export function isWeakToken(token: string): boolean {
  return WEAK.has(token) || token.length < 2;
}

/**
 * Colloquial and cross-language bridges, applied to the query only.
 *
 * The catalogue already stores Arabic/English/Kurdish keywords per problem, so
 * expanding the query in both directions is enough to connect "login problem"
 * and "الحساب ما يدخل" to the same entry.
 */
export const SYNONYMS: Record<string, string[]> = {
  // — colloquial Arabic → standard
  يشتغل: ["يعمل", "working", "work"],
  تشتغل: ["يعمل", "working", "work"],
  اشتغل: ["يعمل", "working"],
  مايشتغل: ["لا يعمل", "not working", "خلل"],
  ماكو: ["لا يوجد", "not found", "مفقود"],
  خربان: ["عطل", "broken", "لا يعمل"],
  خربانه: ["عطل", "broken"],
  يطلع: ["يظهر", "shows"],
  طلع: ["يظهر", "shows"],
  ايرور: ["error", "خطا", "خطأ"],
  خطا: ["error"],
  باسورد: ["password", "كلمه المرور", "كلمه السر"],
  بسورد: ["password", "كلمه المرور"],
  ايميل: ["email", "بريد"],
  حسابي: ["حساب", "account"],
  يعلق: ["تعليق", "freeze", "crash"],
  معلق: ["تعليق", "freeze"],
  علق: ["تعليق", "freeze"],
  طلبيه: ["طلب", "order"],
  طلبي: ["طلب", "order"],
  شحنه: ["شحن", "shipment", "tracking"],
  فيزا: ["visa", "بطاقه", "card"],
  نت: ["انترنت", "internet", "wifi"],
  واي: ["wifi"],
  سويج: ["switch", "نينتندو"],
  سويتش: ["switch", "نينتندو"],
  جويكون: ["joycon", "joy con", "عصا"],
  الجويكون: ["joycon", "عصا"],
  درفت: ["drift", "انحراف"],
  دريفت: ["drift", "انحراف"],
  انالوك: ["joycon", "عصا", "stick"],
  بن: ["pin", "رمز"],
  كود: ["code", "رمز"],
  دوك: ["dock"],
  ريجن: ["region", "منطقه"],
  لعبه: ["لعبة", "game"],
  الالعاب: ["لعبة", "game"],

  // — English → Arabic
  login: ["تسجيل الدخول", "دخول", "حساب"],
  signin: ["تسجيل الدخول", "دخول", "حساب"],
  sign: ["تسجيل الدخول", "دخول"],
  password: ["كلمه المرور", "كلمه السر", "رمز"],
  account: ["حساب"],
  error: ["خطا", "رمز خطا"],
  game: ["لعبة", "لعبه"],
  order: ["طلب", "طلبيه"],
  shipping: ["شحن", "توصيل"],
  shipment: ["شحن", "شحنه"],
  tracking: ["تتبع", "شحن"],
  track: ["تتبع"],
  payment: ["دفع", "بطاقه"],
  pay: ["دفع"],
  card: ["بطاقه", "كارت"],
  declined: ["مرفوضه", "رفض"],
  download: ["تحميل", "تنزيل"],
  slow: ["بطيء", "بطي"],
  broken: ["خربان", "عطل"],
  crash: ["تعليق", "توقف"],
  freeze: ["تعليق", "تجمد"],
  frozen: ["تعليق", "تجمد"],
  working: ["يعمل", "يشتغل"],
  work: ["يعمل", "يشتغل"],
  dock: ["دوك", "تلفزيون"],
  signal: ["اشاره", "صوره"],
  parental: ["رقابه ابويه", "قفل"],
  pin: ["رمز", "بن"],
  code: ["كود", "رمز"],
  redeem: ["استرداد", "كود"],
  region: ["منطقه", "ريجن"],
  controller: ["عصا", "تحكم", "joycon"],
  drift: ["انحراف", "عصا"],
  screen: ["شاشه"],
  black: ["سوداء", "سوده"],
  charging: ["شحن", "بطاريه"],
  battery: ["بطاريه"],
  eshop: ["متجر", "shop"],
  store: ["متجر"],

  // — Kurdish (Sorani) → Arabic/English, after letter folding
  هژمار: ["حساب", "account"],
  وشهي: ["كلمه المرور", "password"],
  نهيني: ["كلمه المرور", "password", "رمز"],
  ياري: ["لعبة", "game"],
  هڵه: ["خطا", "error"],
  هله: ["خطا", "error"],
  داواكاري: ["طلب", "order"],
  گهياندن: ["شحن", "shipping"],
  پارهدان: ["دفع", "payment"],
  داگرتن: ["تحميل", "download"],
  شاشهي: ["شاشه", "screen"],
  ريش: ["سوداء", "black"],
  كار: ["يعمل", "working"],
  ناكات: ["لا يعمل", "not working"],
  قوفڵ: ["قفل", "lock"],
  كۆد: ["كود", "code"],
};

export interface QueryToken {
  /** Normalised surface form the user actually typed. */
  value: string;
  /** Stemmed form used for matching. */
  stem: string;
  /** Down-weights filler words like "ما" or "the". */
  weak: boolean;
  /** True for tokens introduced by synonym expansion, not typed by the user. */
  derived: boolean;
  /** The word in one alphabet, for matching a catalogue written in the other. */
  phonetic: string;
  /** Its consonants, for the short vowels Arabic does not write. Empty if too short. */
  skeleton: string;
}

/**
 * Splits a raw query into scored, expanded tokens.
 *
 * `extraSynonyms` lets a second catalogue bring its own vocabulary without
 * putting it in everyone's way. The map above is the troubleshooting one —
 * «باسورد», «درفت», «ايرور» — and a shop searching for games has no use for
 * it, while «زيلدا» and «كارت» would be noise in a help search. Each catalogue
 * passes what it knows; neither pollutes the other.
 */
export function tokenizeQuery(
  raw: string,
  extraSynonyms?: Record<string, string[]>,
): QueryToken[] {
  const base = normalize(raw);
  if (!base) return [];

  const seen = new Set<string>();
  const tokens: QueryToken[] = [];

  const push = (value: string, derived: boolean) => {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    tokens.push({
      value: trimmed,
      stem: stem(trimmed),
      weak: isWeakToken(trimmed),
      derived,
      phonetic: phoneticKey(trimmed),
      skeleton: consonantSkeleton(trimmed),
    });
  };

  const words = base.split(" ");
  for (const word of words) {
    push(word, false);
  }

  // Expand from both the raw word and its stem, plus the whole squashed query
  // so a run-together phrase like "مايشتغل" still finds its synonyms.
  const expansionSeeds = [...words, ...words.map(stem), base.replace(/ /g, "")];
  for (const seed of expansionSeeds) {
    for (const synonym of [...(SYNONYMS[seed] ?? []), ...(extraSynonyms?.[seed] ?? [])]) {
      for (const part of normalize(synonym).split(" ")) {
        push(part, true);
      }
    }
  }

  return tokens;
}

/**
 * Bounded Damerau-Levenshtein distance. Returns `limit + 1` as soon as the
 * distance is known to exceed `limit`, which keeps the common "not even close"
 * case cheap.
 */
/*
  Three reusable rows, grown on demand.

  The search box runs this for every token of every product on every keystroke
  — measured at about 70% of a query over the 2,183-product catalogue — and it
  used to allocate three fresh arrays per row, per call: tens of thousands of
  short-lived arrays a keystroke and the garbage collection that follows them,
  on a phone. The algorithm and its answers are unchanged; only the rows are
  kept between calls. Safe because the function never calls itself or yields.
*/
let rowA = new Int32Array(64);
let rowB = new Int32Array(64);
let rowC = new Int32Array(64);

export function editDistance(a: string, b: string, limit: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const width = b.length + 1;
  if (rowA.length < width) {
    rowA = new Int32Array(width * 2);
    rowB = new Int32Array(width * 2);
    rowC = new Int32Array(width * 2);
  }

  let prev2 = rowA;
  let prev = rowB;
  let curr = rowC;
  for (let j = 0; j < width; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    let rowMin = i;
    const ai = a.charCodeAt(i - 1);
    const aBefore = i > 1 ? a.charCodeAt(i - 2) : -1;

    for (let j = 1; j <= b.length; j += 1) {
      const bj = b.charCodeAt(j - 1);
      let value = curr[j - 1]! + 1; // insertion
      const deletion = prev[j]! + 1;
      if (deletion < value) value = deletion;
      const substitution = prev[j - 1]! + (ai === bj ? 0 : 1);
      if (substitution < value) value = substitution;

      // transposition — catches "teh" vs "the", "الحسبا" vs "الحساب"
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aBefore === bj) {
        const transposition = prev2[j - 2]! + 1;
        if (transposition < value) value = transposition;
      }

      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }

    if (rowMin > limit) return limit + 1;

    const spare = prev2;
    prev2 = prev;
    prev = curr;
    curr = spare;
  }

  return prev[b.length]!;
}

/**
 * How many edits we forgive for a token of this length.
 *
 * Three-letter words used to get nothing, and the consequence was larger than
 * it sounds because the product search removes a listing when any typed word
 * matches nothing at all: «ماريو كرت» — one slip in a four-letter word — did
 * not rank Mario Kart lower, it dropped it, and the fallback pass then
 * returned every Mario game instead of the one asked for. A word of three
 * letters now gets one edit; two still gets none, because at two letters one
 * edit is the whole word.
 */
export function typoBudget(length: number): number {
  if (length <= 2) return 0;
  if (length <= 5) return 1;
  if (length <= 9) return 2;
  return 3;
}

/* ------------------------------ across scripts ----------------------------- */

/**
 * Arabic letters, written in Latin ones.
 *
 * The shop's catalogue is in English and its customers type Arabic. That was
 * survivable while every product carried an Arabic title beside the English
 * one — «زيلدا» found Zelda because the *product* held both spellings. It
 * stopped being survivable when fifteen hundred supplier titles arrived with
 * an English name and nothing else: an Arabic query cannot reach any of them
 * through a stored translation that does not exist.
 *
 * So the two alphabets are brought into one comparison space instead. The
 * mapping is the one Iraqi customers actually use when they write a game's
 * name in Arabic letters — ي as «i» and و as «o», which is what turns «ماريو»
 * into exactly «mario» — rather than a scholarly romanisation, which would
 * turn it into «maryw» and match nothing.
 */
const ARABIC_TO_LATIN: Record<string, string> = {
  ا: "a",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "j",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "th",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  و: "o",
  ي: "i",
  ء: "",
  // Letters Arabic lacks, as the keyboards that have them write them.
  پ: "b",
  چ: "ch",
  ژ: "zh",
  گ: "g",
  ڤ: "f",
};

/**
 * One comparison key for a word in either alphabet.
 *
 * Arabic is transliterated, then both sides are folded through the sound
 * substitutions that separate how Arabic speakers spell an English name from
 * how it is spelled: «p» is written ب and «v» is written ف, so both fold the
 * same way from either direction. Doubled letters collapse, because Arabic
 * does not double them.
 */
export function phoneticKey(input: string): string {
  const folded = normalize(input);
  if (!folded) return "";
  let out = "";
  for (const char of folded) {
    out += ARABIC_TO_LATIN[char] ?? char;
  }
  /*
    Order matters. The digraphs go first, because the single-letter rules below
    would otherwise cut through them — «gh» is one sound, and turning its «g»
    into a «j» leaves «jh», which is nothing.

    `y` and `w` fold to `i` and `o` because that is what they are in Arabic:
    ي and و are the same letters doing both jobs. Without it «kirby» and
    «كيربي» stay one edit apart for no reason, and «switch» and «سويتش» two.
  */
  return out
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/gh/g, "g")
    .replace(/kh/g, "k")
    .replace(/ch/g, "sh")
    .replace(/th/g, "t")
    .replace(/[cq]/g, "k")
    .replace(/x/g, "ks")
    .replace(/p/g, "b")
    .replace(/v/g, "f")
    .replace(/g/g, "j")
    .replace(/y/g, "i")
    .replace(/w/g, "o")
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const VOWELS = /[aeiou]/g;

/**
 * The consonants of a phonetic key.
 *
 * Arabic writes short vowels only as marks, and nobody types the marks — so
 * «سوبر» romanises to «sobr» while «super» stays «super», and no edit budget
 * short enough to be safe will bridge that. Their consonants, though, are
 * «sbr» both ways.
 *
 * Only used when at least three consonants survive: below that the skeleton
 * stops identifying anything — «mario» reduces to «mr», which would match
 * «Amir», «Mera» and «Mr. Driller» equally well.
 */
export const SKELETON_FLOOR = 3;

export function consonantSkeleton(input: string): string {
  const key = phoneticKey(input).replace(/\s+/g, "");
  if (!key) return "";
  const skeleton = key.replace(VOWELS, "");
  return skeleton.length >= SKELETON_FLOOR ? skeleton : "";
}
