/**
 * The stylesheet a server-drawn page needs, written into the page itself.
 *
 * On a phone on a slow network the page could not paint until the whole
 * stylesheet had arrived: 368 KB (54 KB compressed), 320 KB of it Tailwind
 * utilities for every screen in the shop, the dashboard included. PageSpeed
 * counted about 660 ms of render-blocking on every page for it, and another
 * 490 ms for a 0.2 KB stylesheet split off beside it.
 *
 * A page drawn on the server names every class its first screen uses. So the
 * Worker, as the page leaves, keeps only the rules that can match one of those
 * classes, writes them into a `<style>` where the stylesheet link was, and
 * lets the full stylesheet load without holding the paint (see
 * `inlineCriticalCss`). What the page draws later — a menu, a sheet, a toast —
 * is styled by the full stylesheet, which by then has arrived.
 *
 * Which rules are kept, precisely: a style rule is kept when at least one
 * branch of its selector can match, meaning every class that branch requires
 * is in the page. Classes inside `:not(…)` and other functional pseudo-classes
 * are not required (they may match exactly when the class is absent). Inside
 * `:is(…)`, `:where(…)` and `:has(…)` one of the inner branches must hold. A
 * rule that names no class is always kept, as is everything that is not a
 * style rule: `@font-face`, `@keyframes`, `@property`, and every `@layer`
 * block even when empty, because the first appearance of a layer fixes the
 * layer order. Grouping rules (`@media`, `@supports`, `@container`,
 * `@starting-style`) are filtered inside and dropped only when nothing in them
 * is left. Order is never changed.
 *
 * Nothing here touches the network or the Worker runtime; the Worker glue is
 * `critical-css.server.ts`.
 */

/** Every class in `classes` is present, and every group has a branch that holds. */
export interface Requirement {
  classes: string[];
  /** Each group is a list of alternatives (`:is(.a, .b)`); one must hold. */
  groups: Requirement[][];
}

type CssNode =
  | { kind: "raw"; text: string }
  /** `anyOf === null`: the selector can match without any class; always kept. */
  | { kind: "rule"; text: string; anyOf: Requirement[] | null }
  | { kind: "group"; prelude: string; children: CssNode[]; keepEmpty: boolean };

export interface ParsedSheet {
  nodes: CssNode[];
  /** Length of the source, for reporting. */
  size: number;
}

/** At-rules whose block holds rules to filter. Every other at-rule is kept whole. */
const GROUPING_AT_RULES = new Set([
  "media",
  "supports",
  "container",
  "layer",
  "starting-style",
  "document",
  "-moz-document",
]);

/** Pseudo-classes whose argument is a selector list of which one branch must match. */
const MATCHING_PSEUDOS = new Set(["is", "where", "matches", "-webkit-any", "-moz-any", "has"]);

export class CssParseError extends Error {}

function isHex(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

/** Index just past the string that opens at `i` (`s[i]` is the quote). */
function skipString(s: string, i: number, end: number): number {
  const quote = s[i];
  i++;
  while (i < end) {
    const c = s[i];
    if (c === "\\") i += 2;
    else if (c === quote) return i + 1;
    else if (c === "\n")
      return i; // an unclosed string ends at the line, as in CSS
    else i++;
  }
  throw new CssParseError("unclosed string");
}

/** Index just past the comment that opens at `i`. */
function skipComment(s: string, i: number): number {
  const close = s.indexOf("*/", i + 2);
  if (close < 0) throw new CssParseError("unclosed comment");
  return close + 2;
}

/** `url(` without a quote: its body may hold braces and runs to the first `)`. */
function skipUnquotedUrl(s: string, i: number, end: number): number {
  // `i` points just past `url(`.
  let j = i;
  while (j < end && (s[j] === " " || s[j] === "\t" || s[j] === "\n")) j++;
  if (s[j] === '"' || s[j] === "'") return i; // a quoted url is an ordinary function
  while (j < end) {
    const c = s[j];
    if (c === "\\") j += 2;
    else if (c === ")") return j + 1;
    else j++;
  }
  throw new CssParseError("unclosed url(");
}

function isUrlOpen(s: string, i: number): boolean {
  // s[i] === "(" and the four characters before it spell url, not as part of a longer name
  if (i < 3 || s.slice(i - 3, i).toLowerCase() !== "url") return false;
  const before = s.charCodeAt(i - 4);
  return !(i >= 4 && (isIdentCode(before) || before === 92));
}

function isIdentCode(code: number): boolean {
  return (
    (code >= 97 && code <= 122) ||
    (code >= 65 && code <= 90) ||
    (code >= 48 && code <= 57) ||
    code === 45 ||
    code === 95 ||
    code >= 0x80
  );
}

/**
 * The first `{`, `;` or `}` at bracket depth 0 from `i`, skipping strings,
 * comments, escapes, `url(…)` and anything in parentheses or brackets.
 */
function findPreludeEnd(s: string, i: number, end: number): number {
  let depth = 0;
  while (i < end) {
    const c = s[i];
    if (c === "\\") i += 2;
    else if (c === '"' || c === "'") i = skipString(s, i, end);
    else if (c === "/" && s[i + 1] === "*") i = skipComment(s, i);
    else if (c === "(") {
      if (isUrlOpen(s, i)) i = skipUnquotedUrl(s, i + 1, end);
      else {
        depth++;
        i++;
      }
    } else if (c === "[") {
      depth++;
      i++;
    } else if (c === ")" || c === "]") {
      depth--;
      i++;
    } else if (depth <= 0 && (c === "{" || c === ";" || c === "}")) return i;
    else i++;
  }
  return end;
}

/** Index of the `}` that closes the block whose `{` is at `open`. */
function findBlockEnd(s: string, open: number, end: number): number {
  let depth = 0;
  let i = open;
  while (i < end) {
    const c = s[i];
    if (c === "\\") i += 2;
    else if (c === '"' || c === "'") i = skipString(s, i, end);
    else if (c === "/" && s[i + 1] === "*") i = skipComment(s, i);
    else if (c === "(" && isUrlOpen(s, i)) i = skipUnquotedUrl(s, i + 1, end);
    else if (c === "{") {
      depth++;
      i++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) return i;
      i++;
    } else i++;
  }
  throw new CssParseError("unclosed block");
}

function parseList(s: string, start: number, end: number): CssNode[] {
  const nodes: CssNode[] = [];
  let i = start;
  while (i < end) {
    const c = s[i];
    if (c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f") {
      i++;
      continue;
    }
    if (c === "/" && s[i + 1] === "*") {
      const next = skipComment(s, i);
      nodes.push({ kind: "raw", text: s.slice(i, next) });
      i = next;
      continue;
    }
    const stop = findPreludeEnd(s, i, end);
    if (stop >= end || s[stop] === "}") {
      // Trailing text with no block or `;` (a last declaration, or junk): keep it.
      const text = s.slice(i, stop).trim();
      if (stop < end) throw new CssParseError("unexpected }");
      if (text) nodes.push({ kind: "raw", text });
      break;
    }
    if (s[stop] === ";") {
      nodes.push({ kind: "raw", text: s.slice(i, stop + 1) });
      i = stop + 1;
      continue;
    }
    const close = findBlockEnd(s, stop, end);
    const prelude = s.slice(i, stop);
    if (c === "@") {
      const name = /^@([-\w]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
      if (GROUPING_AT_RULES.has(name)) {
        nodes.push({
          kind: "group",
          prelude,
          children: parseList(s, stop + 1, close),
          keepEmpty: name === "layer",
        });
      } else {
        nodes.push({ kind: "raw", text: s.slice(i, close + 1) });
      }
    } else {
      nodes.push({
        kind: "rule",
        text: s.slice(i, close + 1),
        anyOf: selectorRequirements(prelude),
      });
    }
    i = close + 1;
  }
  return nodes;
}

/** Parse a stylesheet once; throws `CssParseError` on unbalanced input. */
export function parseStylesheet(css: string): ParsedSheet {
  return { nodes: parseList(css, 0, css.length), size: css.length };
}

/** Read a CSS identifier at `i`, resolving escapes. Returns the name and the index after it. */
function readIdent(s: string, i: number, end: number): [string, number] {
  let out = "";
  while (i < end) {
    const code = s.charCodeAt(i);
    if (code === 92) {
      // backslash escape
      if (i + 1 >= end) break;
      let j = i + 1;
      if (isHex(s.charCodeAt(j))) {
        let hex = "";
        while (j < end && hex.length < 6 && isHex(s.charCodeAt(j))) hex += s[j++];
        if (s[j] === " " || s[j] === "\t" || s[j] === "\n") j++;
        const point = parseInt(hex, 16);
        out += point === 0 || point > 0x10ffff ? "�" : String.fromCodePoint(point);
        i = j;
      } else {
        out += s[j];
        i = j + 1;
      }
    } else if (isIdentCode(code)) {
      out += s[i];
      i++;
    } else break;
  }
  return [out, i];
}

/** Index of the `)` matching the `(` at `open`. */
function findParenEnd(s: string, open: number, end: number): number {
  let depth = 0;
  let i = open;
  while (i < end) {
    const c = s[i];
    if (c === "\\") i += 2;
    else if (c === '"' || c === "'") i = skipString(s, i, end);
    else if (c === "(") {
      depth++;
      i++;
    } else if (c === ")") {
      depth--;
      if (depth === 0) return i;
      i++;
    } else i++;
  }
  throw new CssParseError("unclosed (");
}

/** Split a selector list at its top-level commas. */
function splitSelectorList(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") i += 2;
    else if (c === '"' || c === "'") i = skipString(s, i, s.length);
    else if (c === "(" || c === "[") {
      depth++;
      i++;
    } else if (c === ")" || c === "]") {
      depth--;
      i++;
    } else if (c === "," && depth === 0) {
      parts.push(s.slice(start, i));
      start = ++i;
    } else i++;
  }
  parts.push(s.slice(start));
  return parts;
}

function branchRequirement(s: string): Requirement {
  const req: Requirement = { classes: [], groups: [] };
  let i = 0;
  const end = s.length;
  while (i < end) {
    const c = s[i];
    if (c === "\\") {
      i += 2;
    } else if (c === '"' || c === "'") {
      i = skipString(s, i, end);
    } else if (c === "[") {
      // attribute selector: skip to its `]`
      let j = i + 1;
      while (j < end && s[j] !== "]") {
        if (s[j] === "\\") j += 2;
        else if (s[j] === '"' || s[j] === "'") j = skipString(s, j, end);
        else j++;
      }
      i = j + 1;
    } else if (c === ".") {
      const [name, next] = readIdent(s, i + 1, end);
      if (name) req.classes.push(name);
      i = Math.max(next, i + 1);
    } else if (c === ":") {
      let j = i + 1;
      if (s[j] === ":") j++;
      const [rawName, next] = readIdent(s, j, end);
      const name = rawName.toLowerCase();
      if (s[next] === "(") {
        const close = findParenEnd(s, next, end);
        if (MATCHING_PSEUDOS.has(name) && j === i + 1) {
          const inner = selectorRequirements(s.slice(next + 1, close));
          if (inner) req.groups.push(inner);
        }
        // :not(), :nth-child(… of …), ::slotted(), :host() … require nothing.
        i = close + 1;
      } else {
        i = Math.max(next, j);
      }
    } else {
      i++;
    }
  }
  return req;
}

/**
 * What a selector list needs from the page: the requirement of each branch, or
 * `null` when some branch needs no class at all (the rule is always kept).
 */
export function selectorRequirements(selectorList: string): Requirement[] | null {
  const branches = splitSelectorList(selectorList);
  const out: Requirement[] = [];
  for (const branch of branches) {
    if (!branch.trim()) continue;
    const req = branchRequirement(branch);
    if (req.classes.length === 0 && req.groups.length === 0) return null;
    out.push(req);
  }
  return out.length ? out : null;
}

function holds(req: Requirement, classes: ReadonlySet<string>): boolean {
  for (const name of req.classes) if (!classes.has(name)) return false;
  for (const group of req.groups) {
    let any = false;
    for (const alternative of group) {
      if (holds(alternative, classes)) {
        any = true;
        break;
      }
    }
    if (!any) return false;
  }
  return true;
}

function emit(nodes: CssNode[], classes: ReadonlySet<string>, out: string[]): boolean {
  let kept = false;
  for (const node of nodes) {
    if (node.kind === "raw") {
      out.push(node.text);
      kept = true;
    } else if (node.kind === "rule") {
      if (node.anyOf === null || node.anyOf.some((req) => holds(req, classes))) {
        out.push(node.text);
        kept = true;
      }
    } else {
      const mark = out.length;
      out.push(node.prelude, "{");
      const inner = emit(node.children, classes, out);
      if (inner || node.keepEmpty) {
        out.push("}");
        kept = true;
      } else {
        out.length = mark;
      }
    }
  }
  return kept;
}

/** The stylesheet with only the rules that can match a page using `classes`. */
export function filterStylesheet(sheet: ParsedSheet, classes: ReadonlySet<string>): string {
  const out: string[] = [];
  emit(sheet.nodes, classes, out);
  return out.join("");
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const point =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/**
 * Every class named by a `class` attribute in the document, `<html>`'s
 * included. Matching loosely is deliberate: a class picked up from somewhere
 * that is not really an attribute only keeps an extra rule; a class missed
 * would drop one the page needs.
 */
export function collectClasses(html: string): Set<string> {
  const classes = new Set<string>();
  const pattern = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const value = decodeEntities(match[1] ?? match[2] ?? match[3] ?? "");
    for (const token of value.split(/[\s]+/)) if (token) classes.add(token);
  }
  return classes;
}

export interface StylesheetLink {
  /** Offsets of the whole `<link …>` tag in the document. */
  start: number;
  end: number;
  tag: string;
  href: string;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(
    tag,
  );
  if (!match) return null;
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

/**
 * The blocking stylesheets in the document's head that this module may
 * inline: same-origin build output (`/assets/….css`) with no `media` of its own.
 */
export function findStylesheetLinks(html: string): StylesheetLink[] {
  const headEnd = html.indexOf("</head>");
  if (headEnd < 0) return [];
  const links: StylesheetLink[] = [];
  const pattern = /<link\b[^>]*>/gi;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) && match.index < headEnd) {
    const tag = match[0];
    if ((attribute(tag, "rel") ?? "").toLowerCase() !== "stylesheet") continue;
    if (attribute(tag, "media") !== null || attribute(tag, "onload") !== null) continue;
    const href = attribute(tag, "href") ?? "";
    if (!/^\/assets\/[\w.-]+\.css$/.test(href)) continue;
    links.push({ start: match.index, end: match.index + tag.length, tag, href });
  }
  return links;
}

/**
 * The page with each listed stylesheet replaced by its inline part followed by
 * the same link made non-blocking.
 *
 * The link stays a `<link rel="stylesheet" href=… data-precedence=…>`: React
 * 19 finds its stylesheet resources by `link[rel="stylesheet"][href=…]` and
 * adopts the one already in the document, so hydration neither inserts a
 * second, blocking copy nor rewrites its attributes. `media="print"` makes the
 * browser fetch it without waiting on it for the paint, and `onload` switches
 * it on. `<noscript>` keeps the plain link for a reader without scripts.
 *
 * `fetchpriority="high"`: a stylesheet for another medium is otherwise asked
 * for at the lowest priority, behind every picture on the page. PageSpeed's
 * simulation then ends the page's last layout only once all the pictures and
 * then the stylesheet are in, and on /games (dozens of covers) it put the
 * largest paint at 11.4 s instead of 6.3 s. At high priority the stylesheet
 * comes in with the scripts, as it did when it was blocking.
 *
 * Returns `null` when the page must go out unchanged.
 */
export function inlineCriticalCss(
  html: string,
  links: StylesheetLink[],
  inlineCss: ReadonlyMap<string, string>,
): string | null {
  if (!links.length) return null;
  const parts: string[] = [];
  let at = 0;
  for (const link of links) {
    const css = inlineCss.get(link.href);
    if (css === undefined) return null;
    // A `</style` inside the rules would end the element early.
    if (/<\/style/i.test(css)) return null;
    const closeAt = link.tag.endsWith("/>") ? link.tag.length - 2 : link.tag.length - 1;
    const deferred = `${link.tag.slice(0, closeAt)} fetchpriority="high" media="print" onload="this.media='all'"${link.tag.slice(closeAt)}`;
    parts.push(
      html.slice(at, link.start),
      `<style data-critical="${link.href}">`,
      css,
      "</style>",
      deferred,
      `<noscript><link rel="stylesheet" href="${link.href}"/></noscript>`,
    );
    at = link.end;
  }
  parts.push(html.slice(at));
  return parts.join("");
}

/**
 * A stand-in for the shop's typeface while it downloads, for the inline CSS
 * only.
 *
 * With the stylesheet inline the page paints before Cairo has arrived (on a
 * slow phone, 0.4 s against 2-4.5 s), in the system face, and redraws in
 * Cairo when it lands. Cairo's lines are much taller than a system face's
 * (ascent 1.303 em, descent 0.571 em: a `normal` line is 1.87 em, against
 * about 1.33 em in Segoe UI or Roboto), so every line without a set height
 * grew at the swap and moved what was below it; the category grid moved by
 * 0.05-0.07 of the screen. The stand-in is the system face with Cairo's line
 * metrics and its average letter width (97 % for both Arabic and Latin in
 * Segoe UI), so the swap changes the letters and not the layout.
 *
 * It is put in the font list only in the inline copy of the theme. The full
 * stylesheet, once loaded, redefines the list without it; by then Cairo has
 * arrived (it is preloaded, and in every measured load it came in before the
 * stylesheet), so nothing on screen changes then.
 */
export const FALLBACK_FAMILY = "Cairo Fallback";
const FALLBACK_METRICS =
  "size-adjust:97%;ascent-override:134.33%;descent-override:58.87%;line-gap-override:0%";
const FALLBACK_FACES =
  `@font-face{font-family:"${FALLBACK_FAMILY}";` +
  `src:local("Segoe UI"),local("SegoeUI"),local("Noto Sans Arabic"),local("NotoSansArabic-Regular"),` +
  `local("Noto Naskh Arabic"),local("NotoNaskhArabic-Regular"),local("Geeza Pro"),local("Tahoma"),local("Arial");` +
  `unicode-range:U+0600-06FF,U+0750-077F,U+0870-08FF,U+FB50-FDFF,U+FE70-FEFF;${FALLBACK_METRICS}}` +
  `@font-face{font-family:"${FALLBACK_FAMILY}";` +
  `src:local("Segoe UI"),local("SegoeUI"),local("Roboto"),local("Roboto-Regular"),local("Helvetica Neue"),local("Arial");` +
  `${FALLBACK_METRICS}}`;

/**
 * The inline CSS with the stand-in face listed after Cairo, or unchanged when
 * the theme does not name Cairo first (a change of typeface must not pick up
 * metrics measured for another one).
 */
export function withFontFallback(css: string): string {
  // A font list that starts with Cairo: the theme's `--font-sans` and the
  // `font-sans`/`font-serif` utilities. `@font-face` names Cairo alone and is
  // never matched.
  const pattern =
    /(--font-sans:|font-family:)\s*("Cairo Variable"|'Cairo Variable'|Cairo Variable)\s*,/g;
  if (!/--font-sans:\s*("Cairo Variable"|'Cairo Variable'|Cairo Variable)\s*,/.test(css))
    return css;
  return css.replace(pattern, (whole) => `${whole}"${FALLBACK_FAMILY}",`) + FALLBACK_FACES;
}
