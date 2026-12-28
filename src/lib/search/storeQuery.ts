import { queryTokens } from "../games-db";
import { isArabicFillerWord, translateGameWord } from "./names";
import { normalize } from "./normalize";
import type { OfferFilters } from "./offers";

export interface StoreChip {
  /** Half-open UTF-16 offsets into the original input, including diacritics. */
  start: number;
  end: number;
}
export interface StoreQuery extends OfferFilters {
  raw: string;
  title: string;
  chips: StoreChip[];
  around?: number;
  discovery: boolean;
  allowNintendo: boolean;
  conflict: boolean;
}

type Criteria = OfferFilters & { around?: number };
type Word = StoreChip & { text: string };

// Tokenize before folding punctuation. A price can contain both Arabic and
// Western group separators. Keep hyphens in the original title, e.g. 1-2-Switch.
function tokenize(raw: string): Word[] {
  const parts =
    /و(?=[0-9٠-٩۰-۹])|[0-9٠-٩۰-۹]+(?:[,،.٬٫][0-9٠-٩۰-۹]+)*|[\p{L}\p{M}][\p{L}\p{M}\p{N}]*|<=|>=|[<>=≤≥¥$€£]/gu;
  const words: Word[] = [];
  for (const match of raw.matchAll(parts)) {
    const [value] = match;
    const text = /^\p{N}/u.test(value)
      ? value
          .split(/[,،.٬٫]/)
          .map(normalize)
          .join(".")
      : normalize(value) || value;
    words.push({ text, start: match.index, end: match.index + value.length });
  }
  return words;
}

export function removeStoreChip(raw: string, chip: StoreChip): string {
  const left = raw.slice(0, chip.start).trimEnd();
  const right = raw.slice(chip.end).trimStart();
  return [left, right].filter(Boolean).join(" ");
}

const dictionary: Array<[string, Criteria]> = [
  [
    "نسخة سويتش ٢|إصدار سويتش ٢|نسخة سويچ ٢|إصدار سويچ ٢|سويتش ٢ اديشن|switch 2 edition|switch2 edition|nintendo switch 2 edition",
    { platform: "switch2", edition: true },
  ],
  [
    "تشتغل على سويتش ٢|تعمل على سويتش ٢|تشتغل على سويچ ٢|لسويتش ٢|على سويتش ٢|سويتش ٢|سويچ ٢|سويج ٢|سوتش ٢|سويش ٢|سويتش٢|سويچ٢|نينتندو سويتش ٢|nintendo switch 2|for switch 2|switch 2|switch ii|switch2|ns2",
    { platform: "switch2" },
  ],
  [
    "تشتغل على سويتش ١|تعمل على سويتش ١|تشتغل على سويچ ١|لسويتش ١|على سويتش ١|سويتش ١|سويچ ١|سويج ١|سوتش ١|سويتش١|سويچ١|نينتندو سويتش ١|nintendo switch 1|for switch 1|switch 1|switch1|ns1",
    { platform: "switch1" },
  ],
  ["ألعاب|الألعاب|لعبة|games", { gamesOnly: true }],
  [
    "حساب أوفلاين|حساب أوف لاين|أوفلاين|اوف لاين|offline account|account offline|offline",
    { purchase: "offline" },
  ],
  [
    "حساب أونلاين|حساب أون لاين|أونلاين|اون لاين|online account|account online|online",
    { purchase: "online" },
  ],
  ["حساب|حسابات|account", { purchase: "account" }],
  ["مع الإضافات|مع إضافات|ويّا الإضافات|بالإضافات|مع dlc|with dlc", { withDlc: true }],
  ["إضافة|إضافات|dlc|add on", { purchase: "dlc" }],
  [
    "شريط للإعارة|استعارة شريط|إيجار شريط|شريط للإيجار|شريط إعارة|إعارة|استعارة|rental",
    { purchase: "rental" },
  ],
  ["شراء شريط|شريط|شريط شراء|كارتردج|كارتريدج|كارتريج|cartridge", { purchase: "cartridge" }],
  ["مستعمل|مستعملة|used", { used: true }],
  ["كود|كود رقمي|digital code|code", { purchase: "code" }],
  ["كارت شحن|كرت شحن|بطاقة شحن|بطاقات شحن|بطاقة|بطاقات|gift card|eshop card", { purchase: "card" }],
  ["الأرخص|أرخص|cheapest", { cheapest: true }],
  [
    "بنفس الجهاز|على نفس الجهاز|على جهاز واحد|جهاز واحد|محلي|محلية|same console|split screen",
    { mode: "singleConsole" },
  ],
  ["local wireless|اتصال محلي|لاسلكي محلي|محلي لاسلكي|بين جهازين|بين أجهزة", { mode: "wireless" }],
  [
    "لعب أونلاين|لعب أون لاين|لعب عبر الشبكة|عبر الإنترنت|عبر الشبكة|online play|online multiplayer",
    { mode: "online" },
  ],
  ["لاعبين|لاعبان|للاعبين", { players: 2 }],
  ["سباق|سباقات", { genre: "Racing" }],
  [
    "مترجمة عربي|مترجمة للعربي|مترجمة للعربية|مترجم عربي|نص عربي|نصوص عربية|ترجمة عربية|ترجمة عربي|arabic text|arabic subtitles",
    { arabicText: true },
  ],
];
const cardRegions: Array<[string, Criteria]> = [
  ["ياباني|يابانية|اليابان|يابان|japan|jp|japanese", { region: "JP" }],
  ["أمريكي|أمريكية|أمريكا|us|usa|american", { region: "US" }],
  ["أوروبي|أوروبية|أوروبا|eu|europe", { region: "EU" }],
  ["بريطاني|بريطانية|بريطانيا|uk|gb", { region: "GB" }],
];
const currency = new Map<string, NonNullable<OfferFilters["currency"]>>([
  ["ين", "JPY"],
  ["yen", "JPY"],
  ["jpy", "JPY"],
  ["¥", "JPY"],
  ["دولار", "USD"],
  ["usd", "USD"],
  ["$", "USD"],
  ["يورو", "EUR"],
  ["eur", "EUR"],
  ["€", "EUR"],
  ["باوند", "GBP"],
  ["gbp", "GBP"],
  ["£", "GBP"],
]);
const counts = new Map([
  ["اثنين", 2],
  ["اثنان", 2],
  ["ثلاثه", 3],
  ["اربعه", 4],
  ["خمسه", 5],
  ["سته", 6],
  ["سبعه", 7],
  ["ثمانيه", 8],
]);
const phrases = [...dictionary, ...cardRegions]
  .flatMap(([aliases, criteria]) =>
    aliases.split("|").map((alias) => ({
      words: normalize(alias).split(" "),
      criteria,
    })),
  )
  .sort((a, b) => b.words.length - a.words.length);

type Comparison = "max" | "below" | "min" | "above" | "around" | "equal";
const comparisons: Array<[string, Comparison]> = [
  ["أقل من", "below"],
  ["تحت", "below"],
  ["under", "below"],
  ["<", "below"],
  ["لحد", "max"],
  ["لغاية", "max"],
  ["حتى", "max"],
  ["بحد أقصى", "max"],
  ["up to", "max"],
  ["<=", "max"],
  ["≤", "max"],
  ["أكثر من", "above"],
  ["أعلى من", "above"],
  ["فوق", "above"],
  [">", "above"],
  ["على الأقل", "min"],
  ["من", "min"],
  [">=", "min"],
  ["≥", "min"],
  ["بحدود", "around"],
  ["حوالي", "around"],
  ["around", "around"],
  ["بسعر", "equal"],
  ["سعر", "equal"],
  ["price", "equal"],
  ["=", "equal"],
];
const operators = comparisons.map(([text, op]) => ({
  words: (normalize(text) || text).split(" "),
  op,
}));

function amount(words: string[], at: number) {
  const digits = words[at];
  if (!digits || !/^\d+(?:\.\d+)*$/.test(digits)) return;
  const n = Number(/^\d{1,3}(?:\.\d{3})+$/.test(digits) ? digits.replaceAll(".", "") : digits);
  const unit = words[at + 1];
  const thousands = unit === "الف" || unit === "الاف" || unit === "k";
  let end = at + (thousands ? 2 : 1);
  if (words[end] === "دينار" || words[end] === "iqd") end++;
  else if (words[end] === "د" && words[end + 1] === "ع") end += 2;
  const value = thousands ? n * 1000 : n;
  if (!Number.isSafeInteger(value) || value < 0) return;
  return { value, end, thousands, explicit: end > at + 1 && (unit !== "k" || end > at + 2) };
}

function priceAt(words: string[], start: number): { end: number; criteria: Criteria } | undefined {
  const first = words[start];
  if (first === "بين" || first === "between") {
    const low = amount(words, start + 1);
    if (!low || !["و", "الي", "and"].includes(words[low.end]!)) return;
    const high = amount(words, low.end + 1);
    if (!high) return;
    const minPrice =
      high.thousands && !low.explicit && low.value < 1000 ? low.value * 1000 : low.value;
    return { end: high.end, criteria: { minPrice, maxPrice: high.value } };
  }
  const operator = operators.find(({ words: pattern }) =>
    pattern.every((w, i) => words[start + i] === w),
  );
  const price = amount(words, start + (operator?.words.length ?? 0));
  if (!price || (!operator && !price.explicit)) return;
  const { value, end } = price;
  switch (operator?.op) {
    case "below":
      return { end, criteria: { maxPrice: value, exclusiveMax: true } };
    case "max":
      return { end, criteria: { maxPrice: value } };
    case "above":
      return { end, criteria: { minPrice: value + 1 } };
    case "min":
      return { end, criteria: { minPrice: value } };
    case "around":
      return { end, criteria: { around: value } };
    default:
      return { end, criteria: { minPrice: value, maxPrice: value } };
  }
}

function playersAt(words: string[], start: number) {
  const word = words[start]!;
  const n = word.replace(/^ل/, "");
  const count = counts.get(n) ?? Number(n);
  if (!Number.isInteger(count) || count < 1 || count > 16) return;
  const explicit = ["لاعبين", "لاعب", "لاعبون", "players"].includes(words[start + 1]!);
  // In “Splatoon 3 على سويتش ٢” the numeral is part of the name, even
  // when the next words explicitly describe how the customer wants to play.
  const previous = words[start - 1];
  const generic = !previous || ["العاب", "لعبه", "سباق", "games"].includes(previous);
  const followedByMode =
    ["بنفس", "محلي", "local", "لاسلكي", "عبر"].includes(words[start + 1]!) ||
    (words[start + 1] === "علي" && ["نفس", "جهاز"].includes(words[start + 2]!));
  const contextual =
    (followedByMode && (generic || counts.has(n))) ||
    ["محلي", "محليه", "لاسلكي", "الجهاز", "wireless", "console"].includes(previous!);
  if (explicit || contextual) return { count, end: start + (explicit ? 2 : 1) };
}

export function parseStoreQuery(raw: string): StoreQuery {
  const tokens = tokenize(raw);
  const words = tokens.map((t) => t.text);
  const chips: StoreChip[] = [];
  const filters: Criteria = {};
  let conflict = false;
  // Record each consumed span. Conflicting filters never overwrite each other.
  let i = 0;
  function consume(end: number, criteria: Criteria) {
    chips.push({ start: tokens[i]!.start, end: tokens[end - 1]!.end });
    for (const key of Object.keys(criteria) as Array<keyof Criteria>) {
      if (filters[key] !== undefined && filters[key] !== criteria[key]) conflict = true;
    }
    Object.assign(filters, criteria);
    i = end;
  }
  const card = words.some((w) => ["بطاقه", "بطاقات", "شحن", "card"].includes(w));
  while (i < words.length) {
    const word = words[i]!;
    if (card) {
      const denomination = amount(words, i);
      const unit = denomination && currency.get(words[denomination.end]!);
      if (denomination && unit) {
        consume(denomination.end + 1, { currency: unit, value: denomination.value });
        continue;
      }
      const symbol = currency.get(word);
      const face = symbol && amount(words, i + 1);
      if (symbol && face) {
        consume(face.end, { currency: symbol, value: face.value });
        continue;
      }
    }
    const price = priceAt(words, i);
    if (price) {
      consume(price.end, price.criteria);
      continue;
    }
    const players = playersAt(words, i);
    if (players) {
      consume(players.end, { players: players.count });
      continue;
    }
    const phrase = phrases.find(
      (p) => (!p.criteria.region || card) && p.words.every((w, j) => words[i + j] === w),
    );
    if (phrase) {
      consume(i + phrase.words.length, phrase.criteria);
      continue;
    }
    i++;
  }
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined) {
    if (
      filters.minPrice > filters.maxPrice ||
      (filters.exclusiveMax && filters.minPrice === filters.maxPrice)
    )
      conflict = true;
  }
  const remaining = chips
    .reduceRight((text, chip) => text.slice(0, chip.start) + " " + text.slice(chip.end), raw)
    .replace(/\s+/g, " ");
  const normalized = normalize(remaining);
  const title =
    !normalized || (chips.length > 0 && normalized.split(" ").every(isArabicFillerWord))
      ? ""
      : remaining.trim();
  const discovery = Boolean(filters.players || filters.mode || filters.genre || filters.arabicText);
  const nonGame =
    /(?:^| )(?:ال)?(?:اكسسوار|اكسسوارات|ملحق|ملحقات|يد|اجهزه|جهاز|شاحن|جراب|كفر|كنترولر|بطاقه|بطاقات|accessories|accessory|case|controller|joy con|joycon|console|hardware|charger|gift card)(?: |$)/.test(
      normalized,
    );
  const unsupported =
    filters.purchase ||
    filters.edition ||
    filters.used ||
    filters.withDlc ||
    filters.cheapest ||
    filters.minPrice !== undefined ||
    filters.maxPrice !== undefined ||
    filters.around !== undefined ||
    filters.mode ||
    filters.players ||
    filters.arabicText;
  return {
    raw,
    title,
    chips,
    ...filters,
    conflict,
    discovery,
    // The Nintendo endpoint lists recent games when all title tokens are
    // stop words. Use the same translator before enabling that request.
    allowNintendo: Boolean(
      title && !unsupported && !conflict && !nonGame && queryTokens(title, translateGameWord).length,
    ),
  };
}
