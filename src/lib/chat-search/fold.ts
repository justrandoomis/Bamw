/**
 * The one spelling-folding table the chat search uses — in JavaScript for the
 * query and the snippets, and as SQL for the index the database keeps.
 *
 * An admin types «اشتغل», the customer wrote «إشتغل»; the admin types
 * «07701234567» from a WhatsApp screenshot, the customer typed it in Arabic
 * digits «٠٧٧٠١٢٣٤٥٦٧». Both sides are folded with the same table, so the
 * spelling stops mattering. The table is data, not code, because it is
 * written out twice: once as `foldChars` below and once as the nested
 * `REPLACE()` that the index triggers run (`sqlFold`). The test
 * `-chat-search-folds-the-same-in-sql.test.ts` runs both over the same text
 * and fails if they ever disagree.
 *
 * Every entry maps ONE character to zero or one character. That is what lets
 * `foldWithMap` say where in the original text a folded match starts, so a
 * snippet can highlight the word as the customer actually wrote it.
 *
 * Pure and client-safe: the inbox highlights with it too.
 */

/** [from, to] — each `from` is exactly one UTF-16 unit. */
export const FOLDS: ReadonlyArray<readonly [string, string]> = [
  // Diacritics (tashkeel), superscript alef, and tatweel: dropped.
  ...Array.from(
    { length: 0x065f - 0x064b + 1 },
    (_, i) => [String.fromCharCode(0x064b + i), ""] as const,
  ),
  ["ٰ", ""],
  ["ـ", ""],
  // Invisible marks pasted with copied text: ZWNJ, ZWJ, LRM, RLM, ALM, BOM.
  ["‌", ""],
  ["‍", ""],
  ["‎", ""],
  ["‏", ""],
  ["؜", ""],
  ["﻿", ""],
  // Alef with hamza / madda / wasla → bare alef.
  ["أ", "ا"],
  ["إ", "ا"],
  ["آ", "ا"],
  ["ٱ", "ا"],
  // Hamza on waw / yaa → the bare letter.
  ["ؤ", "و"],
  ["ئ", "ي"],
  // Taa marbuta → haa; alef maqsura → yaa.
  ["ة", "ه"],
  ["ى", "ي"],
  // Persian/Kurdish keyboard letters → the Arabic ones (ی ک ە).
  ["ی", "ي"],
  ["ک", "ك"],
  ["ە", "ه"],
  // Arabic-Indic and Persian digits → ASCII.
  ...Array.from({ length: 10 }, (_, i) => [String.fromCharCode(0x0660 + i), String(i)] as const),
  ...Array.from({ length: 10 }, (_, i) => [String.fromCharCode(0x06f0 + i), String(i)] as const),
  // Line breaks, tabs and the no-break space → a plain space.
  ["\n", " "],
  ["\r", " "],
  ["\t", " "],
  [" ", " "],
];

const FOLD_MAP: ReadonlyMap<string, string> = new Map(FOLDS);

/** How many passes of «two spaces → one» the SQL side runs: runs up to 8 collapse. */
const SQL_SPACE_PASSES = 3;

/**
 * Folds spelling only — no case change. This is exactly what the SQL index
 * stores (the trigram tokenizer folds case itself).
 */
export function foldChars(text: string): string {
  let out = "";
  for (const ch of text) {
    const folded = FOLD_MAP.has(ch) ? FOLD_MAP.get(ch)! : ch;
    if (folded === " " && out.endsWith(" ")) continue;
    out += folded;
  }
  return out;
}

/** Spelling and case: what the query is compared in. */
export function foldForSearch(text: string): string {
  return foldChars(text).toLowerCase().trim();
}

/**
 * `foldForSearch`, remembering where each folded character came from:
 * `starts[i]` is the index in `text` of the character that produced folded
 * character `i`. Used to turn a match in folded text back into a highlight on
 * the original.
 */
export function foldWithMap(text: string): { folded: string; starts: number[] } {
  let folded = "";
  const starts: number[] = [];
  let index = 0;
  for (const ch of text) {
    const mapped = FOLD_MAP.has(ch) ? FOLD_MAP.get(ch)! : ch;
    if (!(mapped === " " && (folded.endsWith(" ") || folded === ""))) {
      // `toLowerCase` can lengthen a character (İ → i̇); every unit points back.
      const lower = mapped.toLowerCase();
      for (let k = 0; k < lower.length; k++) starts.push(index);
      folded += lower;
    }
    index += ch.length;
  }
  return { folded, starts };
}

/**
 * The SQL that folds `inner` the way `foldChars` does: one REPLACE per table
 * entry, then the space runs. SQLite's `char()` keeps the statement plain
 * ASCII, so no editor or migration runner can mangle the Arabic.
 */
export function sqlFold(inner: string): string {
  let expr = inner;
  for (const [from, to] of FOLDS) {
    const target = to === "" ? "''" : to === " " ? "' '" : `char(${to.codePointAt(0)})`;
    expr = `replace(${expr}, char(${from.codePointAt(0)}), ${target})`;
  }
  for (let pass = 0; pass < SQL_SPACE_PASSES; pass++) {
    expr = `replace(${expr}, '  ', ' ')`;
  }
  return expr;
}

/** Highlight ranges [start, end) in `text` for every occurrence of each word. */
export function matchRanges(text: string, words: readonly string[]): Array<[number, number]> {
  if (!text || !words.length) return [];
  const { folded, starts } = foldWithMap(text);
  const ranges: Array<[number, number]> = [];
  for (const word of words) {
    if (!word) continue;
    let from = 0;
    while (from <= folded.length - word.length) {
      const at = folded.indexOf(word, from);
      if (at < 0) break;
      const start = starts[at] ?? 0;
      const lastStart = starts[at + word.length - 1] ?? start;
      // End after the whole last character (a surrogate pair is two units).
      const lastCode = text.codePointAt(lastStart) ?? 0;
      const end = lastStart + (lastCode > 0xffff ? 2 : 1);
      ranges.push([start, end]);
      from = at + word.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  // Merge overlaps so the renderer never nests marks.
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

/**
 * The words of a search, folded. A phone number is cut to the part every
 * spelling of it shares: «+964 770…», «00964770…» and «0770…» all contain
 * «770…», so that is what is looked for.
 */
export function searchWords(query: string, max = 6): string[] {
  let folded = foldForSearch(query.slice(0, 120));
  // «0770 123 4567», «+964 770-123-4567»: a number typed in groups is one number.
  if (/^\+?[\d\s-]{7,}$/.test(folded)) folded = folded.replace(/[\s-]/g, "");
  const words: string[] = [];
  for (const raw of folded.split(" ")) {
    let word = raw.trim();
    if (!word) continue;
    if (/^\+?\d{7,}$/.test(word)) {
      word = word.replace(/^\+/, "");
      if (word.startsWith("00")) word = word.slice(2);
      if (word.startsWith("964") && word.length >= 12) word = word.slice(3);
      word = word.replace(/^0+/, "");
    }
    if (word && !words.includes(word)) words.push(word);
    if (words.length >= max) break;
  }
  return words;
}

/** Trigrams need three characters; shorter words are checked, not searched. */
export const MIN_INDEXED_WORD = 3;
