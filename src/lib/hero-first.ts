/**
 * The page's own scripts wait until its main picture is on screen.
 *
 * A server-drawn page names its main picture with `fetchpriority="high"`: the
 * services sign on the home page, the header wash on a game's page, the
 * header picture on a shelf. The app's scripts (about 30 files, 400-500 KB)
 * used to be asked for from the HTML too, all at high priority, so on a
 * phone's line they shared the bandwidth with that picture and then ran on
 * the main thread while it waited to be drawn. Measured on the live game page
 * (Lighthouse, phone): the wash had arrived by 650 ms and was drawn at 866 ms,
 * behind the scripts; Google's phone estimate, which counts every script that
 * lands before the largest paint, put that paint at 3.5-4.5 s.
 *
 * Here the module preloads and the entry script leave the HTML and a small
 * inline loader asks for them as soon as the first of these happens:
 *  - the browser reports the main picture as drawn (largest-contentful-paint);
 *  - the picture fails, or has loaded and half a second has passed without
 *    that report (something larger was drawn);
 *  - the visitor touches, types or scrolls;
 *  - 1.5 s have passed.
 * A page without such a picture asks for its scripts at once, as before. The
 * page is fully drawn by the server either way; what waits is hydration.
 */

const ENTRY = /<script type="module" async="" src="([^"<>]+)"><\/script>/g;
const MODULE_PRELOAD = /<link rel="modulepreload" href="([^"<>]+)"\/>/g;
const HERO = /<img\b[^>]*\bfetchPriority="high"/i;

/** Longest the scripts wait for the picture, in ms. */
export const HERO_FIRST_CAP_MS = 1500;
/** After the picture has loaded, how long to wait for the browser's report. */
export const HERO_FIRST_GRACE_MS = 500;

function loader(preloads: string[], entry: string): string {
  // JSON in a script: `<` is escaped so no URL can close the tag.
  const data = JSON.stringify({ p: preloads, e: entry }).replace(/</g, "\\u003c");
  return (
    "<script>(function(){" +
    `var D=${data},d=0,w=window;` +
    'function s(){if(d)return;d=1;D.p.forEach(function(u){var l=document.createElement("link");l.rel="modulepreload";l.href=u;document.head.appendChild(l)});' +
    'var e=document.createElement("script");e.type="module";e.src=D.e;document.body.appendChild(e)}' +
    'var i=document.querySelector("img[fetchpriority=high]");if(!i)return s();' +
    '["pointerdown","keydown","touchstart","scroll"].forEach(function(t){w.addEventListener(t,s,{once:true,passive:true,capture:true})});' +
    `setTimeout(s,${HERO_FIRST_CAP_MS});` +
    "function drawn(){requestAnimationFrame(function(){setTimeout(s,0)})}" +
    'function loaded(f){if(i.complete)f();else{i.addEventListener("load",f);i.addEventListener("error",s)}}' +
    "var T=(w.PerformanceObserver&&PerformanceObserver.supportedEntryTypes)||[];" +
    'if(T.indexOf("largest-contentful-paint")>-1){' +
    'new PerformanceObserver(function(l){l.getEntries().forEach(function(x){if(x.element===i)drawn()})}).observe({type:"largest-contentful-paint",buffered:true});' +
    `loaded(function(){setTimeout(s,${HERO_FIRST_GRACE_MS})})` +
    "}else loaded(drawn)" +
    "})()</script>"
  );
}

/**
 * The page with its scripts held behind its main picture, or `null` to send
 * it as drawn: no main picture, or not exactly one entry script.
 */
export function holdScriptsForHero(html: string): string | null {
  const entries = [...html.matchAll(ENTRY)];
  if (entries.length !== 1) return null;
  const entry = entries[0];
  // The picture must come before the loader, which looks for it as it runs.
  if (!HERO.test(html.slice(0, entry.index))) return null;
  const preloads = [...html.matchAll(MODULE_PRELOAD)].map((match) => match[1]);
  const before = html.slice(0, entry.index).replace(MODULE_PRELOAD, "");
  const after = html.slice(entry.index + entry[0].length).replace(MODULE_PRELOAD, "");
  return before + loader(preloads, entry[1]) + after;
}
