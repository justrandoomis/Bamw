/**
 * Which game of an order an account is for.
 *
 * The supplier writes a Chinese name after the password; the order holds
 * English titles. Getting it wrong hands a member somebody else's game, and
 * asking costs an admin one tap, so everything here leans the same way: a
 * number that disagrees, a sibling game, or two candidates too close to call
 * all end in a question with a best guess attached, never in a match.
 *
 * Evidence, strongest first:
 *  1. the Chinese name staff recorded for that very product, or a name this
 *     shop's admins have already tied to it by hand;
 *  2. the dictionary of games (`game-names-zh.ts`), by game and not by series;
 *  3. the titles themselves;
 *  4. resemblance, which is only ever a suggestion.
 *
 * Deterministic, no AI.
 */
import { GAME_NAME_GROUPS, NAME_SYNONYMS, TRADITIONAL_TO_SIMPLIFIED } from "./game-names-zh";

/** A match below this is left for a person. */
export const ACCOUNT_GAME_MATCH_MIN_CONFIDENCE = 0.7;
/** How far ahead of the runner-up the best candidate must be. */
export const MATCH_MARGIN = 0.08;
/** Weakest resemblance worth showing as a guess. */
const SUGGESTION_MIN = 0.3;
/** «Same series, game not said»: worth one tap, never worth sending by itself. */
const SERIES_ONLY = 0.6;

export interface MatchNames {
  title: string;
  titleEn?: string | null;
  titleAr?: string | null;
  /** The supplier's own name for the product, when staff recorded one. Admin-only. */
  supplierName?: string | null;
}

export interface OrderItemMatchTarget extends MatchNames {
  id: string;
  quantity: number;
  kind?: string;
  /**
   * What was actually sold on this line, for the admin who has to read the
   * match. Two lines of the same game — one offline, one online — are
   * indistinguishable by title alone, which is exactly when a wrong mapping
   * gets confirmed.
   */
  selectionLabel?: string;
  /** Names an admin has already tied to this product by hand. */
  aliases?: string[];
  /** The games inside, when the line is one account holding several. */
  games?: MatchNames[];
}

export type MatchReason = "supplier_name" | "learned" | "known_name" | "title" | "series" | "similar" | "only_slot";

export interface MatchScore {
  score: number;
  reason: MatchReason;
}

export interface MatchSuggestion extends MatchScore {
  itemId: string;
}

/* ------------------------------ normalising ------------------------------ */

const ROMAN: Record<string, string> = {
  ii: "2",
  iii: "3",
  iv: "4",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  xi: "11",
  xii: "12",
  xiii: "13",
  xiv: "14",
  xv: "15",
  xvi: "16",
};
/** «V», «X» and «I» are numbers after these words and letters everywhere else (Xenoblade Chronicles X). */
const LONE_ROMAN = /\b(fantasy|tensei|quest|civilization|auto|legends) (i|v|x)\b/g;
const LONE_ROMAN_VALUE: Record<string, string> = { i: "1", v: "5", x: "10" };

/** Packaging, region and platform words: true of any game, so they say nothing about which one. */
const CJK_NOISE =
  /买[一二三四五六七八九\d]送[一二三四五\d]|国行|港版|港服|日版|日服|美版|美服|欧版|欧服|韩版|全区中文|中文版|中文|中英文|普通版|标准版|豪华版|终极版|数字版|数位版|黄金版|典藏版|完全版|完整版|年度版|加强版|特别版|季票|本体|全dlc|含dlc|独享|共享|主账号|副账号|非认证|认证版|认证|离线版?|在线版?|一手|二手|包售后|质保|带邮箱|不可改密|可改密|账号|游戏|任天堂|下载版|实体版|卡带|现货|秒发|自动发货/g;
const LATIN_NOISE = new Set(
  "nintendo switch ns nsw nso ps4 ps5 xbox steam edition deluxe ultimate standard complete gold premium definitive digital version the a an of and for dlc pass season bundle game games plus hd remastered".split(
    " ",
  ),
);

export interface NormalName {
  /** Everything kept, words separated: what the dictionary is looked up in. */
  full: string;
  /** `full` without spaces, for Chinese, where spacing means nothing. */
  compact: string;
  /** Packaging words gone. */
  core: string;
  /** The same, as meaningful Latin words. */
  words: string[];
  /** The same, as one run of Chinese characters. */
  cjk: string;
  numbers: Set<string>;
}

const normalCache = new Map<string, NormalName>();

export function normalizeGameName(input: string | null | undefined): NormalName {
  const key = String(input ?? "").slice(0, 300);
  const cached = normalCache.get(key);
  if (cached) return cached;

  let text = key.normalize("NFKC").toLowerCase();
  // Latin accents only: decomposing the rest would split kana from their marks.
  text = text.replace(/[\u00c0-\u024f]/g, (char) =>
    char.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
  );
  text = [...text].map((char) => TRADITIONAL_TO_SIMPLIFIED.get(char) ?? char).join("");
  text = text
    // «x2», «*3»: how many were bought.
    .replace(/(^|\s)[x×*]\d{1,2}(?=\s|$)/g, " ")
    .replace(/(nintendo\s*)?(switch\s*2|nsw?\s?2)(?!\d)(\s*(edition|版))?/g, " ")
    .replace(/['’‘`´]/g, "")
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\u0600-\u06ff]+/g, " ")
    // «fc26» → «fc 26», «2k25» → «2k 25»; «3d» stays one word.
    .replace(/(\d)k(\d)/g, "$1k $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)(?![dk]\b)([a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([\u3040-\u30ff\u3400-\u9fff])/g, "$1 $2")
    .replace(/([\u3040-\u30ff\u3400-\u9fff])([a-z0-9])/g, "$1 $2")
    .replace(/\bhd 2d\b/g, " ");
  text = text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ROMAN[word] ?? word)
    .join(" ")
    .replace(LONE_ROMAN, (_, word: string, roman: string) => `${word} ${LONE_ROMAN_VALUE[roman]}`);
  for (const [pattern, replacement] of NAME_SYNONYMS) text = text.replace(pattern, replacement);
  const full = text.replace(/\s+/g, " ").trim();

  const stripped = full.replace(CJK_NOISE, " ");
  const tokens = stripped.split(/\s+/).filter(Boolean);
  const coreTokens = tokens.filter((token) => !LATIN_NOISE.has(token));
  const normal: NormalName = {
    full,
    compact: full.replace(/ /g, ""),
    core: coreTokens.join(""),
    words: coreTokens.filter((token) => /^[a-z0-9\u0600-\u06ff]+$/.test(token)),
    cjk: coreTokens.filter((token) => /[\u3040-\u9fff]/.test(token)).join(""),
    numbers: new Set(coreTokens.filter((token) => /^\d+$/.test(token)).map((n) => String(Number(n)))),
  };
  if (normalCache.size > 800) normalCache.clear();
  normalCache.set(key, normal);
  return normal;
}

/* ------------------------------ the dictionary ------------------------------ */

interface AliasEntry {
  id: string;
  isGame: boolean;
  spaced: string;
  compact: string;
  latin: boolean;
  wholeOnly: boolean;
}

let aliasEntries: AliasEntry[] | null = null;

function dictionary(): AliasEntry[] {
  if (aliasEntries) return aliasEntries;
  const entries: AliasEntry[] = [];
  const add = (id: string, isGame: boolean, list: string) => {
    for (const raw of list.split("|").filter(Boolean)) {
      const wholeOnly = raw.startsWith("=");
      const normal = normalizeGameName(wholeOnly ? raw.slice(1) : raw);
      if (!normal.compact) continue;
      entries.push({
        id,
        isGame,
        spaced: normal.full,
        compact: normal.compact,
        latin: !/[\u3040-\u9fff]/.test(normal.compact),
        wholeOnly,
      });
    }
  };
  for (const [series, [seriesNames, games]] of Object.entries(GAME_NAME_GROUPS)) {
    add(`series:${series}`, false, seriesNames);
    for (const [game, names] of Object.entries(games)) add(game, true, names);
  }
  aliasEntries = entries;
  return entries;
}

export interface KnownNames {
  games: Set<string>;
  series: Set<string>;
  /** Numbers that are part of the recognised game's own name («生化危机8» is Village). */
  aliasNumbers: Set<string>;
  /** Nothing but the series was said: «哈迪斯», «Hades». */
  bareSeries: boolean;
}

const knownCache = new Map<string, KnownNames>();

/** The games and series a piece of text names. Pure dictionary, no guessing. */
export function knownNamesIn(input: string | null | undefined): KnownNames {
  const key = String(input ?? "").slice(0, 300);
  const cached = knownCache.get(key);
  if (cached) return cached;
  const name = normalizeGameName(key);
  const padded = ` ${name.full} `;
  const whole = name.full
    .split(" ")
    .filter((token) => !LATIN_NOISE.has(token))
    .join("");
  const hits = dictionary().filter((entry) => {
    if (entry.wholeOnly) return entry.compact === whole || entry.compact === name.core;
    return entry.latin
      ? padded.includes(` ${entry.spaced} `)
      : name.compact.includes(entry.compact);
  });
  /*
    The longest name wins. «空洞骑士丝之歌» holds «空洞骑士» inside it and is a
    different game; «马里奥赛车» holds «马里奥». A hit that sits inside a longer
    hit of another entry was never what the writer said.
  */
  const longest = hits.filter(
    (entry) =>
      !hits.some(
        (other) =>
          other.id !== entry.id &&
          other.isGame === entry.isGame &&
          other.compact.length > entry.compact.length &&
          other.compact.includes(entry.compact),
      ),
  );
  let rest = name.core;
  for (const entry of [...longest].sort((a, b) => b.compact.length - a.compact.length)) {
    if (!entry.isGame) rest = rest.replace(entry.compact, "");
  }
  const games = new Set(longest.filter((entry) => entry.isGame).map((entry) => entry.id));
  const series = new Set(longest.filter((entry) => !entry.isGame).map((entry) => entry.id));
  const aliasNumbers = new Set(
    longest
      .filter((entry) => entry.isGame)
      .flatMap((entry) => [...normalizeGameName(entry.spaced).numbers]),
  );
  const known = { games, series, aliasNumbers, bareSeries: series.size > 0 && rest === "" };
  if (knownCache.size > 800) knownCache.clear();
  knownCache.set(key, known);
  return known;
}

/* -------------------------------- scoring -------------------------------- */

const isSubset = (a: Set<string>, b: Set<string>) => [...a].every((value) => b.has(value));
const overlaps = (a: Set<string>, b: Set<string>) => [...a].some((value) => b.has(value));
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && isSubset(a, b);

function bigramOverlap(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const grams = (text: string) =>
    new Set(Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2)));
  const left = grams(a);
  const right = grams(b);
  return (2 * [...left].filter((gram) => right.has(gram)).length) / (left.size + right.size);
}

/** How alike two names read, with no knowledge of what they name. */
function textScore(hint: NormalName, name: NormalName): number {
  if (!hint.core || !name.core) return 0;
  if (hint.compact === name.compact) return 1;
  if (hint.core === name.core) return 0.95;

  let best = 0;
  if (hint.cjk.length >= 2 && name.cjk.length >= 2) {
    const [short, long] =
      hint.cjk.length <= name.cjk.length ? [hint.cjk, name.cjk] : [name.cjk, hint.cjk];
    if (long.includes(short)) {
      const enough = short.length >= 4 && short.length / long.length >= 0.5;
      best = Math.max(best, enough ? 0.85 : 0.5);
    }
    // Two names one character apart are as often siblings as typos.
    best = Math.max(best, Math.min(0.65, bigramOverlap(hint.cjk, name.cjk) * 0.8));
  }
  const hintWords = [...new Set(hint.words.filter((word) => !/^\d+$/.test(word)))];
  const nameWords = [...new Set(name.words.filter((word) => !/^\d+$/.test(word)))];
  if (hintWords.length > 0 && nameWords.length > 0) {
    const shared = hintWords.filter((word) => nameWords.includes(word));
    const coverage = shared.length / nameWords.length;
    const allSaid = shared.length === hintWords.length;
    if (allSaid && coverage >= 0.5 && shared.join("").length >= 5) best = Math.max(best, 0.85);
    else {
      const f1 = (2 * shared.length) / (hintWords.length + nameWords.length);
      best = Math.max(best, Math.min(0.65, f1 * 0.8));
    }
  }
  return best;
}

/**
 * How strongly one supplier hint names one product, and why.
 *
 * Zero means the two contradict each other, not merely that nothing was found:
 * a different number, or a different game of the same shelf.
 */
function scoreNames(hintText: string, names: MatchNames & { aliases?: string[] }): MatchScore {
  const hint = normalizeGameName(hintText);
  if (!hint.core) return { score: 0, reason: "similar" };

  const supplier = normalizeGameName(names.supplierName);
  const learned = (names.aliases ?? []).map((alias) => normalizeGameName(alias));
  const titles = [names.title, names.titleEn, names.titleAr].map((title) =>
    normalizeGameName(title),
  );

  // The recorded name, letter for letter, outranks anything inferred.
  if (supplier.compact && supplier.compact === hint.compact) {
    return { score: 1, reason: "supplier_name" };
  }
  if (learned.some((alias) => alias.core && alias.core === hint.core)) {
    return { score: 0.97, reason: "learned" };
  }

  const said = knownNamesIn(hintText);
  const known = { games: new Set<string>(), series: new Set<string>(), bareSeries: false };
  for (const text of [names.title, names.titleEn, names.supplierName]) {
    const found = knownNamesIn(text);
    found.games.forEach((id) => known.games.add(id));
    found.series.forEach((id) => known.series.add(id));
    known.bareSeries ||= found.bareSeries;
  }

  // Two named games that are not the same game.
  if (said.games.size > 0 && known.games.size > 0 && !overlaps(said.games, known.games)) {
    return { score: 0, reason: "known_name" };
  }
  if (
    said.series.size > 0 &&
    known.series.size > 0 &&
    !overlaps(said.series, known.series) &&
    !overlaps(said.games, known.games)
  ) {
    return { score: 0, reason: "series" };
  }

  /*
    Numbers are the difference between FC 25 and FC 26. They are read off every
    name the product has, because a title may carry the number only in one
    language («Village» is 生化危机8).
  */
  const numbered = [...titles, supplier].filter((name) => name.numbers.size > 0);
  const sharesGame = overlaps(said.games, known.games);
  let cap = 1;
  if (hint.numbers.size > 0) {
    const agrees = numbered.some((name) => same(hint.numbers, name.numbers));
    const partly = numbered.some(
      (name) => isSubset(hint.numbers, name.numbers) || isSubset(name.numbers, hint.numbers),
    );
    const explained = sharesGame && isSubset(hint.numbers, said.aliasNumbers);
    if (!agrees && !explained) {
      if (numbered.length > 0 && !partly) return { score: 0, reason: "similar" };
      cap = numbered.length > 0 ? SERIES_ONLY : 0.4;
    }
  } else if (numbered.length > 0 && !sharesGame) {
    // The supplier did not say which number; the order did.
    cap = SERIES_ONLY;
  }

  let best: MatchScore = { score: 0, reason: "similar" };
  const offer = (score: number, reason: MatchReason) => {
    const capped = Math.min(score, cap);
    if (capped > best.score) best = { score: capped, reason };
  };

  if (sharesGame) {
    offer(same(said.games, known.games) ? 0.93 : 0.65, "known_name");
  } else if (overlaps(said.series, known.series)) {
    const bothUnnamed = said.games.size === 0 && known.games.size === 0;
    const sameNumber =
      hint.numbers.size > 0 && numbered.some((name) => same(hint.numbers, name.numbers));
    if (bothUnnamed && sameNumber) offer(0.9, "known_name");
    else if (bothUnnamed && said.bareSeries && known.bareSeries) offer(0.9, "known_name");
    else offer(said.games.size > 0 ? 0.35 : SERIES_ONLY, "series");
  }

  const supplierText = textScore(hint, supplier);
  const titleText = Math.max(...titles.map((title) => textScore(hint, title)));
  /*
    «马里奥» is inside every Mario title. When the words said are only the
    series, reading them inside a longer name adds nothing to «same series».
  */
  const seriesOnly = said.series.size > 0 && said.games.size === 0 && said.bareSeries;
  const limit = (score: number) => (seriesOnly && score < 0.95 ? Math.min(score, SERIES_ONLY) : score);
  offer(limit(supplierText), supplierText > 0.7 ? "supplier_name" : "similar");
  offer(limit(titleText), titleText > 0.7 ? "title" : "similar");
  return best;
}

/** The same, for an order line that may be one account holding several games. */
export function scoreHint(hint: string, target: OrderItemMatchTarget): MatchScore {
  const own = scoreNames(hint, target);
  const inside = target.games ?? [];
  if (inside.length === 0) return own;
  /*
    An account for a bundle holds all of its games, so one game's name is not
    proof — the supplier may be handing over that game alone. Two of them are.
  */
  const found = knownNamesIn(hint).games;
  const named = inside.filter((game) =>
    overlaps(found, knownNamesIn(`${game.title} ${game.titleEn ?? ""}`).games),
  ).length;
  const bestInside = Math.max(0, ...inside.map((game) => scoreNames(hint, game).score));
  const fromGames: MatchScore =
    named >= 2
      ? { score: 0.9, reason: "known_name" }
      : { score: bestInside >= 0.6 ? SERIES_ONLY : 0, reason: "known_name" };
  return own.score >= fromGames.score ? own : fromGames;
}

/* ------------------------------- assignment ------------------------------- */

/** Two lines of the same game with the same choices take either account. */
function groupKey(target: OrderItemMatchTarget): string {
  return `${normalizeGameName(target.title).compact || target.id}|${target.selectionLabel ?? ""}`;
}

export interface AssignedAccount extends MatchScore {
  itemId: string | null;
  /** 1, 2, … within the line. */
  slotNumber?: number;
  /** Ranked guesses for the admin, best first. Never acted on by itself. */
  suggestions: MatchSuggestion[];
}

/** Ranked guesses for one hint. Contradictions are never offered. */
export function suggestTargets(
  hint: string,
  targets: OrderItemMatchTarget[],
  limit = 3,
): MatchSuggestion[] {
  return targets
    .map((target) => ({ itemId: target.id, ...scoreHint(hint, target) }))
    .filter((entry) => entry.score >= SUGGESTION_MIN)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Share a whole paste out over a whole order.
 *
 * Not line by line: the first line used to take whatever it resembled and
 * leave the line that named that game exactly with nothing. Here the surest
 * pairing anywhere goes first, and each one that is settled narrows the rest.
 */
export function assignAccounts(
  hints: string[],
  targets: OrderItemMatchTarget[],
): AssignedAccount[] {
  const groups = new Map<string, { targets: OrderItemMatchTarget[]; left: number[] }>();
  for (const target of targets) {
    const key = groupKey(target);
    const group = groups.get(key) ?? { targets: [], left: [] };
    group.targets.push(target);
    group.left.push(Math.max(1, target.quantity || 1));
    groups.set(key, group);
  }
  const keys = [...groups.keys()];
  const open = (key: string) => groups.get(key)!.left.reduce((sum, n) => sum + n, 0);
  const scores = hints.map((hint) =>
    keys.map((key) => scoreHint(hint, groups.get(key)!.targets[0]!)),
  );
  const results: AssignedAccount[] = hints.map((hint) => ({
    itemId: null,
    score: 0,
    reason: "similar",
    suggestions: suggestTargets(hint, targets),
  }));

  const settle = (account: number, group: number, score: MatchScore) => {
    const entry = groups.get(keys[group]!)!;
    const line = entry.left.findIndex((left) => left > 0);
    const target = entry.targets[line]!;
    entry.left[line]! -= 1;
    results[account] = {
      ...results[account]!,
      itemId: target.id,
      slotNumber: Math.max(1, target.quantity || 1) - entry.left[line]!,
      ...score,
    };
  };

  const pending = new Set(hints.map((_, index) => index));
  for (;;) {
    let pick: { account: number; group: number; score: MatchScore } | null = null;
    for (const account of pending) {
      const row = scores[account]!;
      const overall = Math.max(0, ...row.map((entry) => entry.score));
      const ranked = keys
        .map((key, group) => ({ group, open: open(key), score: row[group]! }))
        .filter((entry) => entry.open > 0)
        .sort((a, b) => b.score.score - a.score.score);
      const first = ranked[0];
      if (!first || first.score.score < ACCOUNT_GAME_MATCH_MIN_CONFIDENCE) continue;
      // It named another game of this order better, and that one is already full.
      if (overall - first.score.score >= MATCH_MARGIN) continue;
      const second = ranked[1]?.score.score ?? 0;
      if (first.score.score - second < MATCH_MARGIN && first.score.score < 1) continue;
      if (second >= 1) continue;
      if (!pick || first.score.score > pick.score.score) {
        pick = { account, group: first.group, score: first.score };
      }
    }
    if (!pick) break;
    settle(pick.account, pick.group, pick.score);
    pending.delete(pick.account);
  }

  /*
    One account left and one place left for it. Enough when the supplier wrote
    no name at all, or wrote one that points the same way without proving it;
    not when the name is simply unknown, because then it may be another game.
  */
  if (pending.size === 1 && keys.reduce((sum, key) => sum + open(key), 0) === 1) {
    const account = [...pending][0]!;
    const group = keys.findIndex((key) => open(key) === 1);
    const score = scores[account]![group]!;
    const overall = Math.max(0, ...scores[account]!.map((entry) => entry.score));
    const unnamed = !normalizeGameName(hints[account]).core;
    if (unnamed || (score.score >= SERIES_ONLY && overall - score.score < MATCH_MARGIN)) {
      settle(account, group, { score: ACCOUNT_GAME_MATCH_MIN_CONFIDENCE, reason: "only_slot" });
    }
  }
  return results;
}

/**
 * A name worth remembering after an admin maps it by hand, or null.
 *
 * Refused when it says nothing specific, when it carries a login, or when the
 * dictionary is certain it names a different game: an admin sending account B
 * to slot A in an emergency must not teach the shop that B means A.
 */
export function aliasWorthLearning(hint: string, names: MatchNames): string | null {
  if (!hint || hint.includes("@") || hint.length > 120) return null;
  const normal = normalizeGameName(hint);
  if (normal.core.length < 3 || /^\d+$/.test(normal.core)) return null;
  const said = knownNamesIn(hint);
  if (said.bareSeries && said.games.size === 0) return null;
  const known = knownNamesIn(`${names.title} ${names.titleEn ?? ""}`);
  if (said.games.size > 0 && known.games.size > 0 && !overlaps(said.games, known.games)) return null;
  const title = normalizeGameName(names.title);
  const recorded = normalizeGameName(names.supplierName);
  const numbers = new Set([...title.numbers, ...recorded.numbers]);
  if (normal.numbers.size > 0 && !isSubset(normal.numbers, numbers)) {
    if (!(overlaps(said.games, known.games) && isSubset(normal.numbers, said.aliasNumbers))) {
      return null;
    }
  }
  return normal.core;
}
