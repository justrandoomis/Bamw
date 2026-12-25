/**
 * The Worker side of `critical-css.ts`: which answers get the inline
 * stylesheet, where the stylesheet text comes from, and what is remembered
 * between requests.
 *
 * Any doubt sends the page out exactly as it was drawn: a response that is
 * not a 200 HTML page, a page too large to read, a stylesheet that cannot be
 * fetched or parsed, or an error anywhere in between.
 */
import {
  collectClasses,
  filterStylesheet,
  findStylesheetLinks,
  inlineCriticalCss,
  parseStylesheet,
  withFontFallback,
  type ParsedSheet,
} from "./critical-css";
import { holdScriptsForHero } from "./hero-first";

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

/** Pages above this are sent as they are: reading them costs more than it saves. */
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_CSS_BYTES = 2 * 1024 * 1024;
const MEMO_SIZE = 48;

/**
 * Parsed stylesheets, per isolate, by href. The href carries the content hash,
 * so an entry never goes stale. A stylesheet that failed to parse is kept as
 * `null` (it would fail again); a failed fetch is forgotten and tried again.
 */
// Vite inserts the exact client assets during SSR compilation. Unknown links use ASSETS.
const builtSheets: Record<string, string> = /* storefront-sheets */ {};
const sheets = new Map<string, Promise<ParsedSheet | null>>();

/** Inline CSS by stylesheet and class set: many pages share one class set. */
const memo = new Map<string, string>();

function loadSheet(
  assets: AssetsBinding,
  href: string,
  pageUrl: string,
): Promise<ParsedSheet | null> {
  let pending = sheets.get(href);
  if (!pending) {
    pending = (async () => {
      let css = builtSheets[href];
      if (css === undefined) {
        const response = await assets.fetch(new Request(new URL(href, pageUrl).toString()));
        if (response.status !== 200) throw new Error(`stylesheet ${href}: ${response.status}`);
        css = await response.text();
      }
      if (css.length > MAX_CSS_BYTES) return null;
      try {
        return parseStylesheet(css);
      } catch (error) {
        console.warn("critical css: stylesheet not parsed", href, error);
        return null;
      }
    })();
    sheets.set(href, pending);
    pending.catch(() => sheets.delete(href));
  }
  return pending;
}

function remember(key: string, css: string): void {
  memo.set(key, css);
  if (memo.size > MEMO_SIZE) memo.delete(memo.keys().next().value as string);
}

function recall(key: string): string | undefined {
  const css = memo.get(key);
  if (css !== undefined) {
    // most recently used goes last
    memo.delete(key);
    memo.set(key, css);
  }
  return css;
}

/** True for answers this may rewrite: a whole, uncompressed, server-drawn page. */
export function isCandidate(request: Request, response: Response): boolean {
  if (request.method !== "GET" || response.status !== 200 || !response.body) return false;
  const type = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("text/html")) return false;
  if (response.headers.has("content-encoding")) return false;
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > MAX_HTML_BYTES) return false;
  const pathname = new URL(request.url).pathname;
  // The dashboard is not measured by anyone on a slow phone; leave it as it is.
  if (pathname.startsWith("/api/") || /^\/admin(?:\/|$)/.test(pathname)) return false;
  return true;
}

/** The page's inline CSS per stylesheet href, or `null` to leave the page alone. */
async function inlineCssFor(
  html: string,
  hrefs: string[],
  assets: AssetsBinding,
  pageUrl: string,
): Promise<Map<string, string> | null> {
  const parsed = await Promise.all(hrefs.map((href) => loadSheet(assets, href, pageUrl)));
  if (parsed.some((sheet) => !sheet)) return null;
  const classes = collectClasses(html);
  const classKey = [...classes].sort().join(" ");
  const out = new Map<string, string>();
  hrefs.forEach((href, index) => {
    const key = `${href}\n${classKey}`;
    let css = recall(key);
    if (css === undefined) {
      css = withFontFallback(filterStylesheet(parsed[index] as ParsedSheet, classes));
      remember(key, css);
    }
    out.set(href, css);
  });
  return out;
}

/**
 * The page with its stylesheet inline and the full sheet non-blocking, or the
 * response as it came when anything is in doubt.
 */
export async function withCriticalCss(
  request: Request,
  response: Response,
  assets: AssetsBinding | undefined,
  options: { holdScriptsForHero?: boolean } = {},
): Promise<Response> {
  if (!assets || typeof assets.fetch !== "function" || !isCandidate(request, response)) {
    return response;
  }
  // From here the body is read; every way out rebuilds the answer from it.
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  const init = { status: response.status, statusText: response.statusText, headers };
  /* The page's scripts wait for its main picture (hero-first.ts), when asked. */
  const finish = (page: string) =>
    new Response((options.holdScriptsForHero && holdScriptsForHero(page)) || page, init);
  try {
    if (html.length > MAX_HTML_BYTES) return new Response(html, init);
    const links = findStylesheetLinks(html);
    if (!links.length) return finish(html);
    const inlineCss = await inlineCssFor(
      html,
      [...new Set(links.map((link) => link.href))],
      assets,
      request.url,
    );
    const rewritten = inlineCss ? inlineCriticalCss(html, links, inlineCss) : null;
    return finish(rewritten ?? html);
  } catch (error) {
    console.warn("critical css: page sent unchanged", error);
    return new Response(html, init);
  }
}

/** For tests: forget what this isolate has parsed and remembered. */
export function resetCriticalCssForTests(): void {
  sheets.clear();
  memo.clear();
}
