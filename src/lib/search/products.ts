/**
 * Finding a game in the shop.
 *
 * The header searched `title`, `titleEn` and `description` with a plain
 * substring test, and production says what that was worth: every one of the
 * 150 products has `title` and `titleEn` set to the same English string, so
 * the test ran twice on one value; and the Arabic name lives in `titleAr`,
 * which the storefront's payload did not carry. Nine ordinary Arabic queries
 * — «زيلدا», «ماريو», «سوبر ماريو», «نينتندو سويتش ٢» — returned **nothing**,
 * in a shop whose every screen is in Arabic.
 *
 * The policy here differs from the troubleshooting search (engine.ts) in one
 * way that matters more than all the weights put together:
 *
 * **Every word the customer typed has to match something.** A help page that
 * offers a near-miss is being helpful. A shop that answers «غسالة» with Mario
 * Kart is broken, and a shop that answers «mario kart» with every Mario game
 * is not much better. Words that only name the shelf — «سويتش», «لعبة»,
 * «nintendo» — and the sentence around a name («اريد», «سعر») are not held
 * against a product.
 *
 * ## How it is fast
 *
 * The catalogue is some 2,200 products and the box answers on every
 * keystroke, on phones. Scoring each typed word against every word of every
 * product (the first version) cost ~8 ms a query on a desktop and up to 25 ms
 * for a long one — several times that on a phone. So the words are pooled:
 * every distinct word in the catalogue is held once, with the products it
 * appears on (`Vocabulary`). A typed word is compared with the pool — a few
 * thousand words, not a few tens of thousands — and the match is then spread
 * to the products through their lists. A word's answer is remembered, so
 * typing «smash bros ultimat» re-scores only the word being typed.
 *
 * ## What a typed word can match, best first
 *
 *   1      the word itself
 *   0.95   its stem («luigis» / «luigi»)
 *   0.88   a word it begins («zeld» → zelda)
 *   0.86   the same word in the other alphabet («زيلدا» → zelda)
 *   0.82   one slip away («zelad»), 0.64 two («pokmeon»)
 *   0.8    the start of it in the other alphabet («زيل»)
 *   0.76   buried in a run-together name («craft» in «minecraft»)
 *   0.74   the same consonants («سوبر» / «super»)
 *   0.7    a slip while still typing («pokmo» → pokemon); a slip in the other alphabet
 *
 * On top of that, a typed word can stand for words it does not contain: an
 * Arabic spelling of an English name, an abbreviation (botw, mk8dx), the same
 * number as a numeral (3 / iii), a section word («بطاقة» → gift card). See
 * names.ts.
 */

import { hasListingPicture } from "../listingOrder";
import { filterPurchasable } from "../purchasable";
import {
  expandAbbreviation,
  isArabicFillerWord,
  isArabicWord,
  isConsoleWord,
  isFillerWord,
  numberTwin,
  resolveArabicWord,
} from "./names";
import {
  consonantSkeleton,
  editDistance,
  isWeakToken,
  normalize,
  phoneticKey,
  squash,
  stem,
  SYNONYMS,
  typoBudget,
  type QueryToken,
} from "./normalize";

/**
 * Section words and spellings no title contains.
 *
 * Franchise names and abbreviations live in names.ts, where the Nintendo
 * index can use them too. These are this shop's own shelves.
 */
const PRODUCT_SYNONYMS: Record<string, string[]> = {
  العاب: ["game", "لعبه"],
  لعبه: ["game"],
  بطاقه: ["gift card", "eshop", "بطاقات"],
  بطاقات: ["gift card", "eshop"],
  كارت: ["gift card", "eshop", "بطاقه"],
  كروت: ["gift card", "eshop", "بطاقه"],
  شحن: ["gift card", "eshop", "بطاقه"],
  جهاز: ["hardware", "console", "switch"],
  اجهزه: ["hardware", "console"],
  ملحقات: ["accessory", "accessories"],
  مستعمل: ["used"],
  حزمه: ["bundle"],
  اميبو: ["amiibo"],
};

/** The ceiling one word can earn from each field. */
const WEIGHTS = {
  /*
    Both names lead, and equally. `title` is not listed separately because on
    every product in this catalogue it holds the same string as `titleEn`.
  */
  name: 1,
  subtitle: 0.82,
  franchise: 0.78,
  people: 0.6,
  section: 0.55,
  description: 0.3,
} as const;

export interface IndexedProduct {
  product: Record<string, unknown>;
  /** Every distinct word on the product, beside the heaviest field it is in. */
  terms: string[];
  weights: number[];
  /** Each field run together, for words typed without their spaces. */
  squashed: string[];
  squashedWeights: number[];
  /** The names without their console suffix, squashed — for exact and prefix bonuses. */
  names: string[];
  /** Every name in full, squashed. */
  nameBlob: string;
  /** For the tie-break: what sells, and where the admin put it. */
  sales: number;
  displayOrder: number;
  /**
   * Whether a result card has anything to show. Two results that match the
   * query equally well are not equally useful, and the one with a cover is the
   * one somebody can recognise.
   */
  pictured: boolean;
  /** 0–1: written up by the shop, selling, placed by the admin. Nudges ranking only. */
  popularity: number;
}

export interface ProductSearchResult {
  product: Record<string, unknown>;
  score: number;
  /** Query words that actually hit, for highlighting. */
  matched: string[];
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter(Boolean) : text(value) ? [text(value)] : [];

/*
  «… – Nintendo Switch 2 Edition», «… [Switch 2]», «… switch 1».

  A listing names a console version in the title, and leaving it there let
  the «2» of «Switch 2 Edition» answer «xenoblade 2» exactly as well as the
  game called Xenoblade Chronicles 2. The suffix still counts — as a section
  word, where «switch 2» finds it — but not as the name.
*/
const CONSOLE_EDITIONS = [
  // «… Nintendo Switch 2 Edition», anywhere after the name — «+ Meetup in Bellabel Park» may follow.
  / (?:nintendo )?switch (?:1|2|ii) edition(?= |$)/g,
  // «… — نسخة نينتندو سويتش ٢», «… — إصدار سويتش 2» (folded: ة→ه, إ→ا, ٢→2).
  / (?:نسخه|اصدار) (?:نينتندو )?سويتش(?: (?:1|2))?(?= |$)/g,
  // «… [Switch 2]», «… switch 1», «… Nintendo Switch» at the very end.
  / (?:nintendo )?switch (?:1|2|ii)$/g,
  / nintendo switch(?: edition)?$/g,
  / (?:نينتندو )?سويتش (?:1|2)$/g,
];

function splitName(normalized: string): { core: string; suffix: string } {
  let core = normalized;
  const suffix: string[] = [];
  for (const pattern of CONSOLE_EDITIONS) {
    core = core.replace(pattern, (found) => {
      suffix.push(found.trim());
      return "";
    });
  }
  // A name that was nothing but the console («Nintendo Switch 2 Console» is not) stays whole.
  core = core.trim();
  if (!core) return { core: normalized, suffix: "" };
  return { core, suffix: suffix.join(" ") };
}

/*
  Remembered answers for the pure text functions the index is built from. A
  catalogue repeats itself — the same publisher, genre and section words on
  hundreds of products — and every function cached here is pure.
*/
const MEMO_LIMIT = 50_000;
function memoised(fn: (value: string) => string): (value: string) => string {
  const cache = new Map<string, string>();
  return (value: string) => {
    let out = cache.get(value);
    if (out === undefined) {
      if (cache.size >= MEMO_LIMIT) cache.clear();
      out = fn(value);
      cache.set(value, out);
    }
    return out;
  };
}
const normalizeOf = memoised(normalize);
const stemOf = memoised(stem);
const phoneticOf = memoised(phoneticKey);
const skeletonOf = memoised(consonantSkeleton);

function popularityOf(product: Record<string, unknown>): number {
  let value = 0;
  // The ~170 games the shop wrote up by hand — Arabic name, series — are the ones it sells most.
  if (text(product["titleAr"]) || text(product["seriesName"])) value += 0.5;
  const sales = Number(product["sales"]) || 0;
  if (sales > 0) value += Math.min(0.4, Math.log10(1 + sales) / 5);
  if ((Number(product["displayOrder"]) || 0) > 0) value += 0.1;
  return Math.min(1, value);
}

export function buildProductIndex(products: readonly Record<string, unknown>[]): IndexedProduct[] {
  return products.map(indexProduct);
}

function indexProduct(product: Record<string, unknown>): IndexedProduct {
  const rawNames = [
    text(product["titleEn"]),
    text(product["titleAr"]),
    text(product["english_name"]),
  ].filter(Boolean);
  /*
    `title` only when it says something the English name does not. On this
    catalogue it never does, but a product edited by hand could, and a name
    the customer can see should be a name they can search.
  */
  const title = text(product["title"]);
  if (title && !rawNames.includes(title)) rawNames.push(title);

  const cores: string[] = [];
  const suffixes: string[] = [];
  for (const raw of rawNames) {
    const { core, suffix } = splitName(normalizeOf(raw));
    if (core) cores.push(core);
    if (suffix) suffixes.push(suffix);
  }
  const platform = text(product["platform"]);

  const fields: Array<[string[], number]> = [
    [cores, WEIGHTS.name],
    [[text(product["subtitle"]), text(product["slug"]).replace(/-/g, " ")], WEIGHTS.subtitle],
    [
      [
        ...list(product["seriesName"]),
        ...list(product["seriesNameEn"]),
        ...list(product["series"]),
        ...list(product["franchise"]),
        ...list(product["tags"]),
      ],
      WEIGHTS.franchise,
    ],
    [
      [text(product["developer"]), text(product["publisher"]), text(product["brand"])],
      WEIGHTS.people,
    ],
    [
      [
        ...list(product["genre"]),
        ...list(product["genres"]),
        text(product["categoryTitle"]),
        platform,
        platform === "switch2" ? "switch 2" : "",
        text(product["kind"]),
        ...suffixes,
      ],
      WEIGHTS.section,
    ],
    [[text(product["description"])], WEIGHTS.description],
  ];

  const weightOf = new Map<string, number>();
  const squashed: string[] = [];
  const squashedWeights: number[] = [];
  for (const [values, weight] of fields) {
    let joined = "";
    for (const value of values) {
      if (!value) continue;
      const folded = normalizeOf(value);
      if (!folded) continue;
      for (const term of folded.split(" ")) {
        if ((weightOf.get(term) ?? 0) < weight) weightOf.set(term, weight);
      }
      joined += (joined ? " " : "") + folded.replace(/ /g, "");
    }
    if (joined) {
      squashed.push(joined);
      squashedWeights.push(weight);
    }
  }

  const names = new Set<string>();
  for (const core of cores) {
    const flat = core.replace(/ /g, "");
    names.add(flat);
    // «The Legend of Zelda» is also just «Legend of Zelda» to whoever types it.
    if (core.startsWith("the ")) names.add(core.slice(4).replace(/ /g, ""));
  }

  return {
    product,
    terms: [...weightOf.keys()],
    weights: [...weightOf.values()],
    squashed,
    squashedWeights,
    names: [...names],
    nameBlob: rawNames.map((name) => squash(name)).join("|"),
    sales: Number(product["sales"]) || 0,
    displayOrder: Number(product["displayOrder"]) || 0,
    pictured: hasListingPicture(product),
    popularity: popularityOf(product),
  };
}

/*
  The storefront's index, one per catalogue, shared by every search box.

  Keyed on the catalogue array itself, which React Query keeps identical for
  as long as the catalogue is unchanged, so an index is built once per
  catalogue for the whole visit. `warmCatalogueIndex` builds it in idle slices
  before anyone asks; `catalogueIndex` finishes whatever the slices have not
  reached yet.
*/
interface CatalogueIndexState {
  source: Record<string, unknown>[];
  built: IndexedProduct[];
}

const catalogueIndexes = new WeakMap<object, CatalogueIndexState>();

function catalogueState(products: readonly Record<string, unknown>[]): CatalogueIndexState {
  let state = catalogueIndexes.get(products);
  if (!state) {
    state = { source: filterPurchasable([...products]), built: [] };
    catalogueIndexes.set(products, state);
  }
  return state;
}

/** The purchasable part of the catalogue, indexed — built at most once per array. */
export function catalogueIndex(products: readonly Record<string, unknown>[]): IndexedProduct[] {
  const state = catalogueState(products);
  while (state.built.length < state.source.length) {
    state.built.push(indexProduct(state.source[state.built.length]!));
  }
  return state.built;
}

let warming: readonly Record<string, unknown>[] | null = null;

/**
 * Build the catalogue's index while the browser has nothing else to do, a few
 * milliseconds at a time, so no slice is long enough to delay a tap — and the
 * word pool after it, so the first keystroke pays for neither. Returns a
 * cancel function. Only the newest catalogue is warmed.
 */
export function warmCatalogueIndex(products: readonly Record<string, unknown>[]): () => void {
  if (typeof window === "undefined" || products.length === 0) return () => undefined;
  const state = catalogueState(products);
  if (
    state.built.length >= state.source.length &&
    (vocabularies.get(state.built)?.absorbed ?? -1) >= state.built.length
  ) {
    return () => undefined;
  }
  warming = products;

  const hasIdle = typeof window.requestIdleCallback === "function";
  const idle = (cb: (deadline?: IdleDeadline) => void): number =>
    hasIdle ? window.requestIdleCallback(cb, { timeout: 2000 }) : window.setTimeout(() => cb(), 50);
  const cancelIdle = (id: number) =>
    hasIdle ? window.cancelIdleCallback(id) : window.clearTimeout(id);

  let handle = 0;
  const step = (deadline?: IdleDeadline) => {
    if (warming !== products) return;
    const started = performance.now();
    const budget = () =>
      deadline && !deadline.didTimeout
        ? deadline.timeRemaining() > 1
        : performance.now() - started < 6;
    do {
      if (state.built.length >= state.source.length) {
        // Then the word pool, in the same small slices.
        if (vocabularyFor(state.built, budget).absorbed >= state.built.length) return;
        break;
      }
      state.built.push(indexProduct(state.source[state.built.length]!));
    } while (budget());
    handle = idle(step);
  };
  handle = idle(step);
  return () => {
    cancelIdle(handle);
    if (warming === products) warming = null;
  };
}

/* ------------------------------------------------------------ the word pool */

interface Vocabulary {
  absorbed: number;
  ids: Map<string, number>;
  terms: string[];
  /** Per term: the products it is on, and the field weight it has there. */
  postProducts: number[][];
  postWeights: number[][];
  byStem: Map<string, number[]>;
  /** Phonetic keys, each once, with the terms that share it. */
  phoneticKeys: string[];
  phoneticTerms: number[][];
  phoneticIndex: Map<string, number>;
  skeletonKeys: string[];
  skeletonTerms: number[][];
  skeletonIndex: Map<string, number>;
  /** A typed word's score on every product, remembered between keystrokes. */
  cache: Map<string, Float32Array>;
}

const vocabularies = new WeakMap<readonly IndexedProduct[], Vocabulary>();
const CACHE_LIMIT = 96;

function addTo(
  index: Map<string, number>,
  keys: string[],
  members: number[][],
  key: string,
  id: number,
) {
  let slot = index.get(key);
  if (slot === undefined) {
    slot = keys.length;
    keys.push(key);
    members.push([]);
    index.set(key, slot);
  }
  members[slot]!.push(id);
}

/**
 * The pool for an index, brought up to date. An index from `catalogueIndex`
 * grows while it is warmed, so the pool takes in whatever products it has not
 * seen yet rather than starting over.
 */
function vocabularyFor(
  index: readonly IndexedProduct[],
  keepGoing: () => boolean = () => true,
): Vocabulary {
  let vocabulary = vocabularies.get(index);
  if (!vocabulary) {
    vocabulary = {
      absorbed: 0,
      ids: new Map(),
      terms: [],
      postProducts: [],
      postWeights: [],
      byStem: new Map(),
      phoneticKeys: [],
      phoneticTerms: [],
      phoneticIndex: new Map(),
      skeletonKeys: [],
      skeletonTerms: [],
      skeletonIndex: new Map(),
      cache: new Map(),
    };
    vocabularies.set(index, vocabulary);
  }
  if (vocabulary.absorbed === index.length) return vocabulary;

  let p = vocabulary.absorbed;
  for (; p < index.length; p += 1) {
    /* Checked every 64 products: a slice of idle time is a few milliseconds. */
    if ((p & 63) === 0 && p > vocabulary.absorbed && !keepGoing()) break;
    const entry = index[p]!;
    for (let i = 0; i < entry.terms.length; i += 1) {
      const term = entry.terms[i]!;
      let id = vocabulary.ids.get(term);
      if (id === undefined) {
        id = vocabulary.terms.length;
        vocabulary.ids.set(term, id);
        vocabulary.terms.push(term);
        vocabulary.postProducts.push([]);
        vocabulary.postWeights.push([]);
        const termStem = stemOf(term);
        const stems = vocabulary.byStem.get(termStem);
        if (stems) stems.push(id);
        else vocabulary.byStem.set(termStem, [id]);
        const phonetic = phoneticOf(term);
        if (phonetic) {
          addTo(
            vocabulary.phoneticIndex,
            vocabulary.phoneticKeys,
            vocabulary.phoneticTerms,
            phonetic,
            id,
          );
        }
        const skeleton = skeletonOf(term);
        if (skeleton) {
          addTo(
            vocabulary.skeletonIndex,
            vocabulary.skeletonKeys,
            vocabulary.skeletonTerms,
            skeleton,
            id,
          );
        }
      }
      vocabulary.postProducts[id]!.push(p);
      vocabulary.postWeights[id]!.push(entry.weights[i]!);
    }
  }
  vocabulary.absorbed = p;
  vocabulary.cache.clear();
  return vocabulary;
}

/**
 * A typed word, ready to score. `exactOnly` keeps it to the rungs that say
 * "this is the word" — exact, stem, prefix, the same word transliterated —
 * and is set on a word names.ts has already identified: once «فورتنايت» is
 * known to mean Fortnite, a title that merely sounds like it («For Hire») is
 * noise, not a near miss.
 */
interface SearchToken extends QueryToken {
  exactOnly: boolean;
}

function makeToken(value: string, exactOnly = false): SearchToken {
  return {
    exactOnly,
    value,
    stem: stemOf(value),
    weak: isWeakToken(value),
    derived: false,
    phonetic: phoneticOf(value),
    skeleton: skeletonOf(value),
  };
}

/** The best quality each term in the pool reaches for one typed word. */
function termQualities(vocabulary: Vocabulary, token: SearchToken): Map<number, number> {
  const out = new Map<number, number>();
  const raise = (id: number, quality: number) => {
    if ((out.get(id) ?? 0) < quality) out.set(id, quality);
  };
  const { value, phonetic, skeleton } = token;
  const length = value.length;
  const arabic = isArabicWord(value);

  const exact = vocabulary.ids.get(value);
  /*
    One letter that happens to be a whole word is punctuation, not a word:
    «Worms W.M.D» has an «m» token, and that must not outrank a game that
    starts with the letter. Digits are exempt — «8» is a real word of «Mario
    Kart 8 Deluxe».
  */
  if (exact !== undefined) raise(exact, length === 1 && !/[0-9]/.test(value) ? 0.5 : 1);
  if (length > 1) {
    for (const id of vocabulary.byStem.get(token.stem) ?? []) raise(id, 0.95);
  }

  const terms = vocabulary.terms;
  if (length <= 2) {
    // One or two letters: a word that starts with them, in either alphabet. Deliberately weak.
    const quality = length === 2 ? 0.66 : 0.5;
    for (let id = 0; id < terms.length; id += 1) {
      if (terms[id]!.startsWith(value)) raise(id, quality);
    }
    if (phonetic) {
      const crossQuality = phonetic.length >= 2 ? 0.6 : 0.46;
      for (let k = 0; k < vocabulary.phoneticKeys.length; k += 1) {
        if (vocabulary.phoneticKeys[k]!.startsWith(phonetic)) {
          for (const id of vocabulary.phoneticTerms[k]!) raise(id, crossQuality);
        }
      }
    }
    return out;
  }

  const budget = typoBudget(length);
  const first = value.charCodeAt(0);
  for (let id = 0; id < terms.length; id += 1) {
    const term = terms[id]!;
    /*
      The typed word is the start of an indexed one — «ماري» on its way to
      «ماريو» — or the indexed word is the start of the typed one, which is
      how «switch2» reaches «switch». The second direction needs a floor: a
      title containing «of» would otherwise make every word starting «of» a
      strong match.
    */
    if (
      term.startsWith(value) ||
      (!token.exactOnly && term.length >= 3 && term.length >= length - 2 && value.startsWith(term))
    ) {
      raise(id, 0.88);
      continue;
    }
    if (token.exactOnly) continue;
    const lengthGap = term.length - length;
    if (lengthGap <= budget && lengthGap >= -budget) {
      const distance = editDistance(value, term, budget);
      if (distance <= budget) {
        raise(id, 0.82 - 0.18 * (distance - 1));
        continue;
      }
    }
    /*
      A slip while the word is still being typed: «pokmo» is neither a prefix
      of «pokemon» nor a finished word one edit from it, but it is one edit
      from «pokemo». Same first letter required — a slip in the first letter
      of an unfinished word leaves too little to go on.
    */
    if (length >= 5 && lengthGap > 0 && term.charCodeAt(0) === first) {
      for (let cut = length - 1; cut <= length + 1; cut += 1) {
        if (cut >= term.length) break;
        if (editDistance(value, term.slice(0, cut), 1) <= 1) {
          raise(id, 0.7);
          break;
        }
      }
    }
  }

  /*
    The same word in the other alphabet. Sits just below a same-script prefix:
    «زيلدا» is the word «zelda», not an approximation of it — but a
    transliteration is a lossy round trip.
  */
  if (phonetic) {
    const keys = vocabulary.phoneticKeys;
    const exactPhonetic = vocabulary.phoneticIndex.get(phonetic);
    if (exactPhonetic !== undefined) {
      for (const id of vocabulary.phoneticTerms[exactPhonetic]!) raise(id, 0.86);
    }
    /*
      The same budget the alphabet it was written in would get, and no more:
      one extra edit was measured to answer «غسالة» (a washing machine) with
      Salt and Sacrifice and Sally Face.
    */
    const phoneticBudget = typoBudget(phonetic.length);
    const head = phonetic.charCodeAt(0);
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k]!;
      let quality = 0;
      if (arabic && phonetic.length >= 3 && key.startsWith(phonetic)) {
        // Arabic, typed halfway: «زيل» on the way to «zelda».
        quality = 0.8;
      } else if (token.exactOnly) {
        continue;
      } else if (phoneticBudget > 0 && Math.abs(key.length - phonetic.length) <= phoneticBudget) {
        const distance = editDistance(phonetic, key, phoneticBudget);
        if (distance <= phoneticBudget) quality = 0.7 - 0.15 * (distance - 1);
      }
      if (
        quality === 0 &&
        arabic &&
        phonetic.length >= 5 &&
        key.length > phonetic.length &&
        key.charCodeAt(0) === head &&
        editDistance(phonetic, key.slice(0, phonetic.length), 1) <= 1
      ) {
        quality = 0.62;
      }
      if (quality > 0) for (const id of vocabulary.phoneticTerms[k]!) raise(id, quality);
    }
  }

  /*
    Consonants only — «سوبر» and «super». Arabic writes short vowels as marks
    nobody types, so two spellings of one word can be further apart than any
    safe typo budget; their consonants are identical. Only at three
    consonants or more (see `consonantSkeleton`).
  */
  if (skeleton && !token.exactOnly) {
    const exactSkeleton = vocabulary.skeletonIndex.get(skeleton);
    if (exactSkeleton !== undefined) {
      for (const id of vocabulary.skeletonTerms[exactSkeleton]!) raise(id, 0.74);
    }
    if (arabic && skeleton.length >= 4) {
      for (let k = 0; k < vocabulary.skeletonKeys.length; k += 1) {
        const key = vocabulary.skeletonKeys[k]!;
        if (key.length > skeleton.length && key.startsWith(skeleton)) {
          for (const id of vocabulary.skeletonTerms[k]!) raise(id, 0.68);
        }
      }
    }
  }
  return out;
}

/** One typed word's best score on every product (quality × field weight). */
function tokenScores(
  index: readonly IndexedProduct[],
  vocabulary: Vocabulary,
  token: SearchToken,
): Float32Array {
  const key = token.exactOnly ? `${token.value}|exact` : token.value;
  const cached = vocabulary.cache.get(key);
  if (cached) return cached;

  const scores = new Float32Array(index.length);
  for (const [id, quality] of termQualities(vocabulary, token)) {
    const products = vocabulary.postProducts[id]!;
    const weights = vocabulary.postWeights[id]!;
    for (let i = 0; i < products.length; i += 1) {
      const value = quality * weights[i]!;
      const p = products[i]!;
      if (value > scores[p]!) scores[p] = value;
    }
  }
  /*
    The word buried in a run-together field: «craft» in «minecraft», «joycon»
    in «joy con». Below a prefix, above the consonant rung.
  */
  /*
    Four letters at least, five for a word names.ts already identified: three
    letters run across word boundaries by accident — «gta» is inside «elden
    rinG TArnished».
  */
  if (token.value.length >= (token.exactOnly ? 5 : 4)) {
    for (let p = 0; p < index.length; p += 1) {
      const entry = index[p]!;
      for (let f = 0; f < entry.squashed.length; f += 1) {
        const value = 0.76 * entry.squashedWeights[f]!;
        if (value > scores[p]! && entry.squashed[f]!.includes(token.value)) scores[p] = value;
      }
    }
  }

  if (vocabulary.cache.size >= CACHE_LIMIT) vocabulary.cache.clear();
  vocabulary.cache.set(key, scores);
  return scores;
}

/* ------------------------------------------------------------- the query */

/** One way of reading what was typed in a slot: its own words, or a phrase they stand for. */
interface Reading {
  tokens: SearchToken[];
  /** How much a match through this reading is worth against the words themselves. */
  factor: number;
  /** An abbreviation names one game, so a title containing the whole phrase is an exact answer. */
  abbreviation: boolean;
  /** The typed word in the catalogue's own words — an Arabic spelling, an abbreviation spelled out. */
  translation?: boolean;
}

/** One thing the customer typed — usually a word, sometimes a run of words that names one thing. */
interface Slot {
  words: string[];
  readings: Reading[];
  /** Must a product match it to be a strict answer? */
  required: boolean;
  /** Its share of the average. */
  weight: number;
  /** The English the catalogue would use for it, for the name bonus and the Nintendo index. */
  canonical: string[];
}

interface QueryPlan {
  slots: Slot[];
  /** Squashed forms of the whole query, checked against product names. */
  variants: Array<{ text: string; abbreviation: boolean }>;
}

/** «botw» or «زيلدا» — anything names.ts knows about one word. */
function meaningsOf(word: string): { meanings: string[]; abbreviation: boolean } | undefined {
  const abbreviation = expandAbbreviation(word);
  if (abbreviation) return { meanings: abbreviation, abbreviation: true };
  const arabic = resolveArabicWord(word);
  if (arabic) return { meanings: arabic, abbreviation: false };
  return undefined;
}

/*
  A translation — «زيلدا» → «zelda», «botw» → «breath of the wild» — is spelled
  right by construction, so it is matched exactly (or as the start of a word),
  never fuzzily: «smash» one letter from «slash» is not a reason to offer
  Night Slashers to someone who typed «سماش».
*/
const phrase = (value: string, exactOnly = false): SearchToken[] =>
  value
    .split(" ")
    .filter(Boolean)
    .map((word) => makeToken(word, exactOnly));

function planQuery(rawQuery: string): QueryPlan {
  const words = normalize(rawQuery).split(" ").filter(Boolean);
  const slots: Slot[] = [];

  for (let i = 0; i < words.length;) {
    /*
      A run of words that names one thing: «كول اوف ديوتي», «fc 25», «ماين
      كرافت». Tried longest first.
    */
    let consumed = 0;
    for (let n = Math.min(3, words.length - i); n >= 2 && !consumed; n -= 1) {
      const run = words.slice(i, i + n);
      const key = run.join("");
      const abbreviation = expandAbbreviation(key);
      const known = abbreviation ?? (isArabicWord(key) ? resolveArabicWord(key, false) : undefined);
      if (!known) continue;
      slots.push({
        words: run,
        readings: [
          { tokens: run.map((word) => makeToken(word, true)), factor: 1, abbreviation: false },
          ...known.map((meaning) => ({
            tokens: phrase(meaning, true),
            factor: abbreviation ? 1 : 0.97,
            abbreviation: Boolean(abbreviation),
            translation: true,
          })),
        ],
        required: true,
        weight: 1,
        canonical: [known[0]!],
      });
      consumed = n;
    }
    if (consumed) {
      i += consumed;
      continue;
    }

    const word = words[i]!;
    const known = meaningsOf(word);
    const english =
      known && !known.abbreviation && known.meanings.length === 1 ? known.meanings[0]! : word;

    /*
      «switch 2», «سويتش ٢» — a console and its number are one thing, the
      platform. Read as «switch2», which is how the catalogue stores the
      platform and how a «… Switch 2 Edition» title runs together.
    */
    const next = words[i + 1];
    if (english === "switch" && (next === "2" || next === "1" || next === "ii")) {
      const platform = next === "1" ? "switch1" : "switch2";
      slots.push({
        words: [word, next],
        /*
          Only as the platform. Read as «switch» and «2» separately, «1-2-Switch»
          has both words and outranked every Switch 2 game.
        */
        readings: [{ tokens: [makeToken(platform, true)], factor: 1, abbreviation: false }],
        required: false,
        weight: 0.35,
        canonical: [],
      });
      i += 2;
      continue;
    }

    /*
      The word as typed. When names.ts knows it, only its exact readings
      count: «فورتنايت» is Fortnite, and «MOUSE: P.I. For Hire» is not a near
      miss for it.
    */
    const readings: Reading[] = [
      { tokens: [makeToken(word, Boolean(known))], factor: 1, abbreviation: false },
    ];
    const seen = new Set<string>([word]);
    const addReading = (
      value: string,
      factor: number,
      abbreviation = false,
      translation = false,
    ) => {
      const folded = normalize(value);
      if (!folded || seen.has(folded)) return;
      seen.add(folded);
      readings.push({ tokens: phrase(folded, translation), factor, abbreviation, translation });
    };

    if (known) {
      /*
        An abbreviation is the game's own name, shortened — worth what the
        name is. An Arabic spelling is the word itself in another alphabet,
        a hair below the catalogue's own spelling.
      */
      for (const meaning of known.meanings) {
        addReading(meaning, known.abbreviation ? 1 : 0.97, known.abbreviation, true);
      }
    }
    const twin = numberTwin(word);
    if (twin) addReading(twin, 0.98);
    // «xenoblade3», «fc26»: a name and its number, typed together.
    if (
      !known?.abbreviation &&
      /^(?:[a-z]+\d+|\d+[a-z]+)$/.test(word) &&
      !/^\d+(?:st|nd|rd|th|d|k)$/.test(word)
    ) {
      addReading(word.replace(/(\d+)/, " $1 ").trim(), 0.95);
    }
    for (const seed of new Set([word, stemOf(word)])) {
      for (const synonym of [...(PRODUCT_SYNONYMS[seed] ?? []), ...(SYNONYMS[seed] ?? [])]) {
        addReading(synonym, 0.85);
      }
    }

    const shelf = isConsoleWord(english);
    const filler = isFillerWord(english) || isArabicFillerWord(word);
    const weak = shelf || filler || isWeakToken(word);
    slots.push({
      words: [word],
      readings,
      required: !weak,
      weight: shelf ? 0.35 : weak ? 0.2 : 1,
      canonical: weak ? [] : known ? [known.meanings[0]!] : [word],
    });
    i += 1;
  }

  /*
    What the names are checked against: what was typed, what was typed less
    the shelf words, and the same in the catalogue's own words — so «زيلدا»
    is checked as «zelda» and «botw» as «breathofthewild».
  */
  const variants: QueryPlan["variants"] = [];
  const addVariant = (value: string, abbreviation: boolean) => {
    if (value && !variants.some((variant) => variant.text === value)) {
      variants.push({ text: value, abbreviation });
    }
  };
  const required = slots.filter((slot) => slot.required);
  addVariant(words.join(""), false);
  addVariant(required.flatMap((slot) => slot.words).join(""), false);
  const canonical = required.map((slot) => (slot.canonical[0] ?? "").replace(/ /g, ""));
  const viaAbbreviation = required.some((slot) => slot.readings.some((r) => r.abbreviation));
  addVariant(canonical.join(""), viaAbbreviation);
  // An abbreviation that names two games («sv») is checked as each.
  required.forEach((slot, position) => {
    for (const reading of slot.readings.filter((r) => r.abbreviation).slice(1)) {
      const swapped = [...canonical];
      swapped[position] = reading.tokens.map((token) => token.value).join("");
      addVariant(swapped.join(""), true);
    }
  });

  return { slots, variants };
}

/* ----------------------------------------------------------- the ranking */

interface Scored {
  entry: IndexedProduct;
  score: number;
  rank: number;
  matched: string[];
  missedTyped: boolean;
}

/*
  A phrase with a word missing is worth this much of its mean, and is not an
  answer on its own: «mk8» means «mario kart 8 deluxe», and «New Super Mario
  Bros. U Deluxe» has two of its words without being the game.
*/
const PARTIAL_PHRASE = 0.6;

/**
 * How well a reading's words land on product `p`: their mean, filler left
 * out, numbers kept in. Negative when a word that names the game is missing
 * — the magnitude is still the (discounted) score, the sign says "partial".
 *
 * A number may miss without making the phrase partial: the shop has «EA
 * SPORTS FC 26» and someone typed «fc 25», and that is the right answer to
 * offer — just not a perfect one.
 */
function readingScore(reading: Reading, rows: Float32Array[], p: number): number {
  if (rows.length === 1) return rows[0]![p]!;
  let total = 0;
  let count = 0;
  let complete = true;
  for (let i = 0; i < rows.length; i += 1) {
    const token = reading.tokens[i]!;
    const number = /^\d+$/.test(token.value);
    if (token.weak && !number) continue;
    const value = rows[i]![p]!;
    total += value;
    count += 1;
    if (value === 0 && !number) complete = false;
  }
  if (count === 0) {
    for (const row of rows) total += row[p]!;
    count = rows.length;
  }
  const mean = total / count;
  return complete ? mean : -mean * PARTIAL_PHRASE;
}

/**
 * The whole query against the names: the name itself, the start of it, or
 * somewhere in it. «ماريو كارت» against «ماريو كارت وورلد» is not a fuzzy
 * match — it is the customer halfway through typing the thing they want.
 * Applies from the first letter: without it every game with a word starting
 * «z» scores as well as Zelda.
 */
function nameBonus(entry: IndexedProduct, variants: QueryPlan["variants"]): number {
  let best = 0;
  for (const { text: value, abbreviation } of variants) {
    for (const name of entry.names) {
      if (name === value) return 0.4;
      if (name.startsWith(value)) best = Math.max(best, abbreviation ? 0.35 : 0.3);
    }
    // Somewhere inside the name — from four letters, below which «inside» is an accident.
    if (best < 0.35 && value.length >= 4 && entry.nameBlob.includes(value)) {
      best = Math.max(best, abbreviation ? 0.35 : 0.15);
    }
  }
  return best;
}

function scoreAll(index: readonly IndexedProduct[], plan: QueryPlan, storefront = false): Scored[] {
  const vocabulary = vocabularyFor(index);
  const slotRows = plan.slots.map((slot) =>
    slot.readings.map((reading) =>
      reading.tokens.map((token) => tokenScores(index, vocabulary, token)),
    ),
  );
  /*
    What sells nudges the order — a fifth of a prefix bonus at most — so that
    of two equally good answers the one the shop actually sells comes first.
  */
  const popularityWeight = storefront ? 0 : 0.05;

  const out: Scored[] = [];
  for (let p = 0; p < index.length; p += 1) {
    let weighted = 0;
    let totalWeight = 0;
    let missedTyped = false;
    let matched: string[] | null = null;
    for (let s = 0; s < plan.slots.length; s += 1) {
      const slot = plan.slots[s]!;
      const rows = slotRows[s]!;
      let best = 0;
      let answered = false;
      for (let r = 0; r < slot.readings.length; r += 1) {
        const reading = slot.readings[r]!;
        const raw = readingScore(reading, rows[r]!, p);
        if (raw > 0) answered = true;
        const value = Math.abs(raw) * reading.factor;
        if (value > best) best = value;
      }
      if (!answered && slot.required) missedTyped = true;
      weighted += best * slot.weight;
      totalWeight += slot.weight;
      if (best >= 0.5) (matched ??= []).push(...slot.words);
    }
    if (weighted === 0 || totalWeight === 0) continue;
    const entry = index[p]!;
    const base = weighted / totalWeight;
    const bonus = nameBonus(entry, plan.variants);
    /*
      `rank` is what the list is ordered by; `score` is what anybody is shown.
      They differ because the bonus routinely pushes a good match past 1, and
      clamping before the sort would throw away the distinction it exists to
      make.
    */
    out.push({
      entry,
      score: Math.min(base + bonus, 1),
      rank: base + bonus + popularityWeight * entry.popularity,
      matched: matched ?? [],
      missedTyped,
    });
  }
  /*
    Rank decides. A picture only breaks a tie, ahead of what sells, so a shelf
    of equally plausible matches leads with the ones a member can recognise.
  */
  out.sort(
    (a, b) =>
      b.rank - a.rank ||
      (storefront ? 0 : Number(b.entry.pictured) - Number(a.entry.pictured)) ||
      b.entry.sales - a.entry.sales ||
      a.entry.displayOrder - b.entry.displayOrder,
  );
  return out;
}

export interface ProductSearchOptions {
  threshold?: number;
  limit?: number;
  /**
   * Raise the bar for the relaxed pass, or set it to 1 to switch it off.
   *
   * Left alone, a query no product satisfies in full falls back to its best
   * partial matches — see `searchProducts`.
   */
  relaxedThreshold?: number;
}

/**
 * Above this, a strict match is an answer rather than a guess: above the
 * run-together and cross-script typo rungs, below a prefix.
 */
const CONFIDENT_MATCH = 0.8;

/** Under a confident answer, what ranks below this share of it is left out. */
const RELATIVE_FLOOR = 0.6;

/**
 * Rank the catalogue against what somebody typed.
 *
 * Ties are broken by what sells, then by the order the admin arranged the shelf
 * in — so two equally good matches come back in the order the shop would have
 * shown them anyway.
 */
export function searchProducts(
  index: readonly IndexedProduct[],
  rawQuery: string,
  { threshold = 0.32, limit = 24, relaxedThreshold = 0.45 }: ProductSearchOptions = {},
): ProductSearchResult[] {
  const plan = planQuery(rawQuery);
  if (plan.slots.length === 0 || index.length === 0) return [];
  const scored = scoreAll(index, plan);

  const take = (rows: Scored[]) =>
    rows.slice(0, limit).map(({ entry, score, matched }) => ({
      product: entry.product,
      score,
      matched,
    }));

  const strict = scored.filter((item) => !item.missedTyped && item.score >= threshold);

  /*
    The partial matches, at a distinctly higher bar — because this is the pass
    that can say something silly. «mario kart 9» does not exist, and answering
    it with Mario Kart 8 is the point; answering «غسالة» with anything is not.
  */
  const relaxed = scored.filter((item) => item.score >= relaxedThreshold);

  /*
    A confident strict hit answers alone; a shaky one gets company. «mario
    kart» matches on every word, exactly — adding partial matches would turn
    one right answer into every Mario game. «hollow knight» in a shop without
    it matches nothing exactly, and the customer should see the Hollow games.
  */
  const bestStrict = strict.length > 0 ? strict[0]!.rank : 0;
  if (bestStrict >= CONFIDENT_MATCH) {
    /*
      And a confident answer does not drag a tail of lookalikes behind it.
      «سماش» is Super Smash Bros.; «Night Slashers» sounding a little like it
      is not a second answer, it is noise under the first.
    */
    const floor = bestStrict * RELATIVE_FLOOR;
    return take(strict.filter((item) => item.rank >= floor));
  }

  const seen = new Set(strict.map((item) => item.entry));
  return take([...strict, ...relaxed.filter((item) => !seen.has(item.entry))]);
}

/**
 * The shop needs every answer, but only among eligible offers. Score on the
 * original shared vocabulary, then apply the relative floor to the survivors.
 * The legacy partial pass remains available to support and bundle searches.
 */
export function searchStoreTitles(
  index: readonly IndexedProduct[],
  rawTitle: string,
  eligible: (entry: IndexedProduct) => boolean,
): IndexedProduct[] {
  const plan = planQuery(rawTitle);
  if (!plan.slots.length || !index.length) return [];
  const strict = scoreAll(index, plan, true).filter(
    (row) => !row.missedTyped && row.score >= 0.32 && eligible(row.entry),
  );
  const best = strict[0]?.rank ?? 0;
  const floor = best >= CONFIDENT_MATCH ? best * RELATIVE_FLOOR : 0;
  return strict.filter((row) => row.rank >= floor).map((row) => row.entry);
}

/** Index and search in one call, for a caller that has no index to keep. */
export function searchCatalogue(
  products: readonly Record<string, unknown>[],
  rawQuery: string,
  options?: ProductSearchOptions,
): ProductSearchResult[] {
  return searchProducts(buildProductIndex(products), rawQuery, options);
}

/* ------------------------------------------------------- «هل تقصد…» */

export interface SearchSuggestion {
  /** The query, respelled with words the shop has. */
  query: string;
  results: ProductSearchResult[];
}

/** Letter trigrams of a word, padded so the first and last letters count. */
function trigrams(word: string): Set<string> {
  const padded = ` ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i += 1) out.add(padded.slice(i, i + 3));
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return (2 * shared) / (a.size + b.size || 1);
}

/**
 * The shop's word closest to one the shop does not have — further than the
 * search itself forgives, because this is offered, not imposed.
 *
 * Latin only, and on purpose: an Arabic word nothing matched has already been
 * looked up in names.ts and compared through its transliteration, and every
 * looser comparison measured was the one that answers «غسالة» with «Salt and
 * Sacrifice».
 */
function closestTerm(vocabulary: Vocabulary, word: string): string | undefined {
  if (word.length < 3 || isArabicWord(word) || /^\d+$/.test(word)) return undefined;
  const budget = typoBudget(word.length) + 1;
  const grams = trigrams(word);
  let best: string | undefined;
  let bestSimilarity = 0;
  let bestReach = 0;
  for (let id = 0; id < vocabulary.terms.length; id += 1) {
    const term = vocabulary.terms[id]!;
    if (term.length < 3 || Math.abs(term.length - word.length) > budget) continue;
    if (isArabicWord(term)) continue;
    const distance = editDistance(word, term, budget);
    let similarity = distance <= budget ? 1 - distance / Math.max(word.length, term.length) : 0;
    if (similarity < 0.6) similarity = Math.max(similarity, dice(grams, trigrams(term)) - 0.1);
    if (similarity < 0.55) continue;
    const reach = vocabulary.postProducts[id]!.length;
    if (similarity > bestSimilarity || (similarity === bestSimilarity && reach > bestReach)) {
      best = term;
      bestSimilarity = similarity;
      bestReach = reach;
    }
  }
  return best;
}

/** The word the shop uses most that begins with `prefix`. */
function commonestCompletion(vocabulary: Vocabulary, prefix: string): string | undefined {
  let best: string | undefined;
  let reach = 0;
  for (let id = 0; id < vocabulary.terms.length; id += 1) {
    const term = vocabulary.terms[id]!;
    if (term.length <= prefix.length || !term.startsWith(prefix)) continue;
    const count = vocabulary.postProducts[id]!.length;
    if (count > reach) {
      best = term;
      reach = count;
    }
  }
  return best;
}

/**
 * When a search finds nothing: the nearest query that does find something,
 * and what it finds. `null` when there is nothing close enough to offer — a
 * washing machine gets no «did you mean».
 */
export function suggestSearch(
  index: readonly IndexedProduct[],
  rawQuery: string,
  { limit = 6 }: { limit?: number } = {},
): SearchSuggestion | null {
  const plan = planQuery(rawQuery);
  if (plan.slots.length === 0 || index.length === 0) return null;
  const vocabulary = vocabularyFor(index);

  const words: string[] = [];
  let changed = false;
  for (const slot of plan.slots) {
    const alive = slot.readings.some((reading) =>
      reading.tokens.every(
        (token) => token.weak || tokenScores(index, vocabulary, token).some((v) => v > 0),
      ),
    );
    if (!slot.required) continue;
    if (alive) {
      if (slot.readings.some((reading) => reading.translation)) {
        words.push(...slot.canonical);
        continue;
      }
      // Offered as a whole word: «zeld» as «zelda», «zelad» as «zelda».
      for (const word of slot.words) {
        const whole =
          vocabulary.ids.has(word) || isArabicWord(word) || /\d/.test(word)
            ? word
            : (commonestCompletion(vocabulary, word) ?? closestTerm(vocabulary, word) ?? word);
        if (whole !== word) changed = true;
        words.push(whole);
      }
      continue;
    }
    changed = true;
    const replaced = slot.words.map((word) => closestTerm(vocabulary, word));
    // A word with nothing near it is dropped, not guessed at.
    if (replaced.every(Boolean)) words.push(...(replaced as string[]));
  }
  const query = words.join(" ").trim();
  if (changed && query && normalize(query) !== normalize(rawQuery)) {
    const results = searchProducts(index, query, { limit });
    if (results.length > 0) return { query, results };
  }

  /*
    Nothing to respell, but something came close: «hollo nite» has «hollow»
    nearly right and «knight» too far off to forgive, and Hollow Knight scores
    just under the bar for a partial answer. Offered here — by its own name,
    so the suggestion is something a tap can search for — rather than an
    empty box. A product must have earned it from a word that was nearly
    right; a washing machine still matches nothing and is offered nothing.
  */
  const near = scoreAll(index, plan).filter((item) => item.score >= NEAR_MISS);
  if (near.length === 0) return null;
  const best = near[0]!.entry.product;
  const name = text(best["titleEn"]) || text(best["title"]) || text(best["titleAr"]);
  return name
    ? {
        query: name,
        results: near
          .slice(0, limit)
          .map(({ entry, score, matched }) => ({ product: entry.product, score, matched })),
      }
    : null;
}

/** The least a product must score to be offered as «did you mean». */
const NEAR_MISS = 0.38;

/**
 * The query for the Nintendo games index, with typos corrected against the
 * shop's own words: «zelad» → «zelda». That index matches every word exactly
 * (a database `LIKE`), so a misspelling finds nothing there; the shop's
 * catalogue knows the franchises' spellings and can fix it first.
 *
 * Only corrections: Arabic names and abbreviations are translated by the
 * index's own API (`translateGameWord`), and a query with nothing to correct
 * is returned exactly as typed, so the cached answer for it is shared.
 */
export function catalogueQuery(index: readonly IndexedProduct[], rawQuery: string): string {
  if (index.length === 0) return rawQuery;
  const vocabulary = vocabularyFor(index);
  const plan = planQuery(rawQuery);
  let changed = false;
  const out: string[] = [];
  for (const slot of plan.slots) {
    for (const word of slot.words) {
      const identified = slot.readings.some((reading) => reading.translation);
      if (
        identified ||
        !slot.required ||
        isArabicWord(word) ||
        /\d/.test(word) ||
        vocabulary.ids.has(word) ||
        // A word the shop has that begins with it is a word being typed, not a typo.
        vocabulary.terms.some((term) => term.startsWith(word))
      ) {
        out.push(word);
        continue;
      }
      const corrected = closestTerm(vocabulary, word);
      if (corrected && corrected !== word) {
        out.push(corrected);
        changed = true;
      } else {
        out.push(word);
      }
    }
  }
  return changed ? out.join(" ") : rawQuery;
}
