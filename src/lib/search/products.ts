/**
 * Finding a game in the shop.
 *
 * The header searched `title`, `titleEn` and `description` with a plain
 * substring test, and production says what that was worth: every one of the
 * 150 products has `title` and `titleEn` set to the same English string, so
 * the test ran twice on one value; and the Arabic name lives in `titleAr`,
 * which the storefront's payload did not carry. Nine ordinary Arabic queries
 * — «زيلدا», «ماريو», «سوبر ماريو», «نينتندو سويتش ٢» — returned **nothing**,
 * in a shop whose every screen is in Arabic and 133 of whose 150 products have
 * an Arabic name.
 *
 * The field matching is shared with the troubleshooting search (relevance.ts);
 * the policy here is this catalogue's own, and it differs in one way that
 * matters more than all the weights put together:
 *
 * **Every word the customer typed has to match something.** A help page that
 * offers a near-miss is being helpful. A shop that answers «غسالة» with Mario
 * Kart is broken, and a shop that answers «mario kart» with every Mario game
 * is not much better. Words the customer did not type — the ones synonym
 * expansion adds — are allowed to miss.
 */

import { hasListingPicture } from "../listingOrder";
import { filterPurchasable } from "../purchasable";
import { normalize, squash, SYNONYMS, tokenizeQuery, type QueryToken } from "./normalize";
import { buildField, matchQuality, type IndexedField } from "./relevance";

/**
 * Names a customer uses that the catalogue does not.
 *
 * Kept small and specific on purpose. The Arabic titles carry most of this
 * already — «أسطورة زيلدا», «سوبر ماريو» — so this is for the two cases they
 * cannot cover: the abbreviations people actually type, and the section words
 * that appear on no product at all.
 */
const PRODUCT_SYNONYMS: Record<string, string[]> = {
  /*
    Abbreviations no title contains.

    Deliberately narrow. «botw» meant «breath of the wild» *and* «زيلدا» at
    first, which made the abbreviation match both Zelda games exactly as well
    as each other — the Arabic titles already make «زيلدا» find the pair, and
    the whole value of an abbreviation is that it names one game.
  */
  botw: ["breath of the wild"],
  totk: ["tears of the kingdom"],
  ac: ["animal crossing"],
  smash: ["super smash bros", "سماش"],
  mk: ["mario kart"],
  mk8: ["mario kart 8"],
  splat: ["splatoon"],
  poke: ["pokemon", "بوكيمون"],
  bde: ["bayonetta"],

  // Section words. A customer types the shelf, not the product.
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

  // Spellings of the console that differ from the catalogue's.
  سويج: ["switch"],
  سويتش: ["switch"],
  نينتيندو: ["nintendo", "نينتندو"],

  /*
    Franchise names, in the Arabic a customer actually types.

    ## Why this is here rather than in the scoring

    Fifteen hundred games came from the supplier's sheet carrying one English
    string and nothing else — no Arabic name on 1,546 of the catalogue's 1,714
    rows. So every Arabic query has to cross scripts, and the only bridge is
    `phoneticKey`, which romanises each side independently: «فاير» becomes
    "fair" while "fire" stays "fire", two edits apart against a budget of one.
    «فاير امبلم» returned nothing while five Fire Emblem games sat in the
    catalogue. Measured, not assumed — along with «ون بيس», «ديزني», «سبونج
    بوب», «ستريت فايتر» and «ماين كرافت», all at zero.

    Three other repairs were tried first and each was measured to be worse:

      - Widening the cross-script typo budget by one brings «غسالة» back —
        Salt and Sacrifice, Sally Face, Gal Guardians — which is the exact
        regression the revert at relevance.ts:135-149 already records.
      - Folding the transliteration table harder (silent «gh», z→s) answers
        «zelda» with METAL GEAR SOLID and «خبز» with two dozen games.
      - Writing Arabic titles onto all 1,546 rows automatically is worse than
        doing nothing for two-word franchises: an automatic pass writes the
        one-word «مينكرافت» while the customer types «ماين كرافت», so
        Minecraft went from no answer to a wrong answer with the real games
        deleted.

    A named alias costs nothing at index time, cannot fire on a word nobody
    typed, and is the one lever measured to take these queries to their real
    games while «غسالة» stays at zero. Each line is one franchise, and both
    halves of a two-word name are listed because the all-words rule requires
    every typed word to score somewhere on the product.
  */
  فاير: ["fire emblem"],
  امبلم: ["fire emblem"],
  ون: ["one piece"],
  بيس: ["one piece"],
  ديزني: ["disney"],
  سبونج: ["spongebob"],
  /*
    «بوب» on its own is ambiguous — it is also how «pop» is written — and it
    was left out at first for that reason. But the all-words rule deletes a
    product when any typed word scores nothing, so «سبونج بوب» found nothing
    at all until both halves were named. The ambiguity is the lesser cost.
  */
  بوب: ["spongebob"],
  ستريت: ["street fighter"],
  فايتر: ["street fighter", "fighter"],
  ماين: ["minecraft"],
  كرافت: ["minecraft"],
  زيلدا: ["zelda"],
  ماريو: ["mario"],
  سونيك: ["sonic"],
  كيربي: ["kirby"],
  ناروتو: ["naruto"],
  سبلاتون: ["splatoon"],
  دراغون: ["dragon"],
  دراجون: ["dragon"],
};

/** The ceiling one word can earn from each field. */
const WEIGHTS = {
  /*
    Both names lead, and equally. `title` is not listed separately because on
    every product in this catalogue it holds the same string as `titleEn`;
    indexing it again would let a product outscore another for having the same
    word twice.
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
  fields: IndexedField[];
  /** Both names, squashed — for whole-phrase and prefix matching. */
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

const field = (values: string[], weight: number) => buildField(values, weight, normalize, squash);

export function buildProductIndex(products: readonly Record<string, unknown>[]): IndexedProduct[] {
  return products.map(indexProduct);
}

function indexProduct(product: Record<string, unknown>): IndexedProduct {
  const names = [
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
  if (title && !names.includes(title)) names.push(title);

  return {
    product,
    fields: [
      field(names, WEIGHTS.name),
      field(
        [text(product["subtitle"]), text(product["slug"]).replace(/-/g, " ")],
        WEIGHTS.subtitle,
      ),
      field(
        [
          ...list(product["seriesName"]),
          ...list(product["seriesNameEn"]),
          ...list(product["series"]),
          ...list(product["franchise"]),
          ...list(product["tags"]),
        ],
        WEIGHTS.franchise,
      ),
      field(
        [text(product["developer"]), text(product["publisher"]), text(product["brand"])],
        WEIGHTS.people,
      ),
      field(
        [
          ...list(product["genre"]),
          ...list(product["genres"]),
          text(product["categoryTitle"]),
          text(product["platform"]),
          text(product["kind"]),
        ],
        WEIGHTS.section,
      ),
      field([text(product["description"])], WEIGHTS.description),
    ],
    nameBlob: names.map(squash).join("|"),
    sales: Number(product["sales"]) || 0,
    displayOrder: Number(product["displayOrder"]) || 0,
    pictured: hasListingPicture(product),
  };
}

/*
  The storefront's index, one per catalogue, shared by every search box.

  The header's box and the results page each built their own index in a
  `useMemo` — and the header is mounted inside every page's shell, so a new
  page meant a new header and a new index the first time the member touched
  the box: about 150 ms on a desktop and several times that on a phone, paid
  again on every page. Keyed on the catalogue array itself, which React Query
  keeps identical for as long as the catalogue is unchanged, so an index is
  built once per catalogue for the whole visit.

  `warmCatalogueIndex` builds it in idle slices before anyone asks, so the
  first tap on the box does not pay for it either; `catalogueIndex` finishes
  whatever the slices have not reached yet.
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
 * milliseconds at a time, so no slice is long enough to delay a tap. Returns a
 * cancel function. Only the newest catalogue is warmed.
 */
export function warmCatalogueIndex(products: readonly Record<string, unknown>[]): () => void {
  if (typeof window === "undefined" || products.length === 0) return () => undefined;
  const state = catalogueState(products);
  if (state.built.length >= state.source.length) return () => undefined;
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
      if (state.built.length >= state.source.length) return;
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

/**
 * One word the customer typed, with the words it also means.
 *
 * The distinction matters because «سويتش» and «switch» are not two things the
 * customer asked for — they are one thing, spelled two ways, and only one of
 * them is in the catalogue. Scoring them as separate words halves the score of
 * a product that has the only spelling it could have; requiring both to land
 * finds nothing at all.
 */
interface QueryWord {
  token: QueryToken;
  /**
   * What else this word means, one entry per synonym — and a synonym is a
   * phrase, not a bag of words. «botw» means «breath of the wild», which a
   * product either is or is not; scoring its four words independently let a
   * different Zelda game claim the abbreviation on the strength of «of» and
   * «the».
   */
  alternatives: QueryToken[][];
}

/**
 * Group the expansion back under the words it came from.
 *
 * `tokenizeQuery` returns one flat list and marks what it invented, which is
 * all the troubleshooting search needs. Here it is not enough: a shop has to
 * know *which* typed word a synonym stands in for, so that word can be counted
 * as answered when its synonym is the spelling the catalogue happens to use.
 */
function planQuery(rawQuery: string): QueryWord[] {
  const tokens = tokenizeQuery(rawQuery, PRODUCT_SYNONYMS);
  const byValue = new Map(tokens.map((token) => [token.value, token]));

  return tokens
    .filter((token) => !token.derived)
    .map((token) => {
      const alternatives: QueryToken[][] = [];
      const seen = new Set<string>();
      for (const seed of [token.value, token.stem]) {
        /*
          Both tables, because `tokenizeQuery` expands from both.

          Reading only the product table here left the words the shared table
          knows — «جويكون» for a Joy-Con, «دوك» for a dock — generating tokens
          that nothing then scored: the typed word matched no product, its
          synonyms were not counted as standing in for it, and the query came
          back empty. A synonym the tokenizer invents and the scorer ignores is
          worse than no synonym at all.
        */
        for (const synonym of [...(SYNONYMS[seed] ?? []), ...(PRODUCT_SYNONYMS[seed] ?? [])]) {
          const normalized = normalize(synonym);
          if (!normalized || seen.has(normalized)) continue;
          seen.add(normalized);
          const parts = normalized
            .split(" ")
            .map((part) => byValue.get(part))
            .filter((part): part is QueryToken => Boolean(part) && part !== token);
          if (parts.length > 0) alternatives.push(parts);
        }
      }
      return { token, alternatives };
    });
}

function scoreProduct(
  entry: IndexedProduct,
  words: QueryWord[],
  squashedQuery: string,
): { score: number; rank: number; matched: string[]; missedTyped: boolean } {
  let weighted = 0;
  let totalWeight = 0;
  let missedTyped = false;
  const matched: string[] = [];

  const bestFor = (token: QueryToken) => {
    let best = 0;
    for (const indexed of entry.fields) {
      const quality = matchQuality(token, indexed);
      if (quality === 0) continue;
      const value = quality * indexed.weight;
      if (value > best) best = value;
    }
    return best;
  };

  for (const { token, alternatives } of words) {
    let best = bestFor(token);
    /*
      A synonym is worth a shade less than the word itself: «كارت» reaching a
      gift card through «card» is a good answer, and the product actually
      titled «كارت» is a better one.

      A multi-word synonym is scored across its own words, and the filler in it
      is left out of that average — «breath of the wild» is answered by
      «breath» and «wild», and a game that has only «of» and «the» has not
      answered it at all.
    */
    for (const phrase of alternatives) {
      const carrying = phrase.filter((part) => !part.weak);
      const parts = carrying.length > 0 ? carrying : phrase;
      const mean = parts.reduce((total, part) => total + bestFor(part), 0) / parts.length;
      const value = mean * 0.85;
      if (value > best) best = value;
    }

    /*
      A word the customer typed that this product has nowhere, under any of its
      spellings. The product is out — not merely ranked lower — which is what
      keeps «mario kart» from returning every Mario game. Filler like «the» is
      not held against it.
    */
    if (best === 0 && !token.weak) missedTyped = true;

    const weight = token.weak ? 0.2 : 1;
    weighted += best * weight;
    totalWeight += weight;
    if (best >= 0.5) matched.push(token.value);
  }

  if (totalWeight === 0) return { score: 0, rank: 0, matched, missedTyped };
  let score = weighted / totalWeight;

  /*
    The whole query is the start of a name. «ماريو كارت» against «ماريو كارت
    وورلد» is not a fuzzy match — it is the customer halfway through typing the
    thing they want, and it should sit above a product that merely contains
    both words apart.
  */
  /*
    Applies from the first letter now, not the third.

    It used to be fenced off below three characters, which removed the one
    thing that makes a one-letter query useful: without it every game whose
    name merely *contains* a word starting with «z» scored exactly as well as
    Zelda, and the six shown were six arbitrary ones. The bonus is what turns
    a broad match into a ranked answer.
  */
  if (squashedQuery.length >= 1) {
    for (const name of entry.nameBlob.split("|")) {
      if (name.startsWith(squashedQuery)) {
        score += 0.3;
        break;
      }
      if (name.includes(squashedQuery)) {
        score += 0.15;
        break;
      }
    }
  }

  /*
    `rank` is the number this product is *ordered* by; `score` is the number
    anybody is shown. They differ because the prefix bonus routinely pushes a
    good match past 1, and clamping before the sort threw away exactly the
    distinction the bonus exists to make: «m» gave «Metroid Prime 4» 0.80 + 0.30
    and «Worms W.M.D» 1.00 + 0.15 — one is the game somebody wants and the
    other has an «M» in an initialism — and after the clamp both were 1.00 and
    the order fell to whatever sold more.
  */
  return { score: Math.min(score, 1), rank: score, matched, missedTyped };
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
 * Above this, a strict match is an answer rather than a guess.
 *
 * 0.8 sits above the run-together rung (0.76) and the cross-script typo rung
 * (0.70) and below a prefix (0.88): a result built only from approximations of
 * what was typed does not get to be the only thing shown.
 */
const CONFIDENT_MATCH = 0.8;

/**
 * Rank the catalogue against what somebody typed.
 *
 * Ties are broken by what sells, then by the order the admin arranged the shelf
 * in — so two equally good matches come back in the order the shop would have
 * shown them anyway, rather than in whatever order the array happened to be in.
 */
export function searchProducts(
  index: readonly IndexedProduct[],
  rawQuery: string,
  { threshold = 0.32, limit = 24, relaxedThreshold = 0.45 }: ProductSearchOptions = {},
): ProductSearchResult[] {
  const words = planQuery(rawQuery);
  if (words.length === 0) return [];
  const squashedQuery = squash(rawQuery);

  const scored = index
    .map((entry) => ({ entry, ...scoreProduct(entry, words, squashedQuery) }))
    /*
      Rank still decides. Somebody typing an exact title must be given that
      game whether or not the shop has artwork for it — a search is where a
      member has said precisely what they want, and answering with something
      else because the right answer has no picture would be the worse failure.

      The picture only breaks a tie, ahead of what sells, so a shelf of equally
      plausible matches leads with the ones a member can recognise.
    */
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        Number(b.entry.pictured) - Number(a.entry.pictured) ||
        b.entry.sales - a.entry.sales ||
        a.entry.displayOrder - b.entry.displayOrder,
    );

  const take = (rows: typeof scored) =>
    rows.slice(0, limit).map(({ entry, score, matched }) => ({
      product: entry.product,
      score,
      matched,
    }));

  const strict = scored.filter((item) => !item.missedTyped && item.score >= threshold);

  /*
    The partial matches, at a distinctly higher bar — because this is the pass
    that can say something silly. «mario kart 9» does not exist, and answering
    it with Mario Kart 8 is the whole point; answering «غسالة» with anything is
    not, and a score of 0.5 earned from one weak field is not reachable by a
    word the catalogue has never seen.
  */
  const relaxed = scored.filter((item) => item.score >= relaxedThreshold);

  /*
    A confident strict hit answers alone. A shaky one gets company.

    Two cases pull in opposite directions and the difference between them is
    how *well* the strict pass matched, not how many rows it found.

    «mario kart» matches Mario Kart 8 Deluxe on every word, exactly. Adding the
    partial matches underneath turns one right answer into "every Mario game",
    which is the thing the all-words rule exists to prevent.

    «hollow knight» matches nothing exactly — the shop has four Hollow games
    and no Hollow Knight. Every one of them misses «knight» and is struck out,
    and since the two alphabets began sharing a comparison space, «Witch on the
    Holy Night» clears the strict pass by itself: «holy»/«hollow» and
    «night»/«knight» are each one edit apart once transliterated. One arguable
    answer was suppressing four obvious ones.

    So the bar is on the best strict score. Above it, the strict pass is an
    answer and stands alone; below it, every word was matched only
    approximately, which is exactly when the customer should also see what
    matched the words they actually typed.
  */
  const bestStrict = strict.length > 0 ? strict[0]!.rank : 0;
  if (bestStrict >= CONFIDENT_MATCH) return take(strict);

  const seen = new Set(strict.map((item) => item.entry));
  return take([...strict, ...relaxed.filter((item) => !seen.has(item.entry))]);
}

/** Index and search in one call, for a caller that has no index to keep. */
export function searchCatalogue(
  products: readonly Record<string, unknown>[],
  rawQuery: string,
  options?: ProductSearchOptions,
): ProductSearchResult[] {
  return searchProducts(buildProductIndex(products), rawQuery, options);
}
