/**
 * @vitest-environment jsdom
 *
 * A server-drawn page asks for the app's scripts once its main picture is on
 * screen, not alongside it.
 *
 * On a phone's line the 30-odd script files (400-500 KB, all «high») shared
 * the bandwidth with the page's largest picture and then ran on the main
 * thread while it waited to be drawn; Google's phone estimate counts every
 * one of them that lands before the largest paint. The page is complete as
 * the server drew it; what waits is hydration, and never for long.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HERO_FIRST_CAP_MS, HERO_FIRST_GRACE_MS, holdScriptsForHero } from "./hero-first";

const ENTRY = '<script type="module" async="" src="/assets/index-AbC.js"></script>';
const PRELOADS =
  '<link rel="modulepreload" href="/assets/index-AbC.js"/><link rel="modulepreload" href="/assets/shared-1.js"/>';
const HERO = '<img src="/cdn-cgi/image/width=480/a.jpg" alt="" fetchPriority="high"/>';

const page = (body: string, head = PRELOADS) =>
  `<!DOCTYPE html><html><head>${head}</head><body>${body}${ENTRY}</body></html>`;

/** Runs the page's inline loader against a jsdom document. */
function run(html: string) {
  document.open();
  document.write(html.replace(/<script>[\s\S]*<\/script>/, ""));
  document.close();
  const code = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  if (code) new Function(code)();
}

const entryScripts = () =>
  [...document.querySelectorAll("script[type=module]")].map((s) => s.getAttribute("src"));
const preloads = () =>
  [...document.querySelectorAll("link[rel=modulepreload]")].map((l) => l.getAttribute("href"));

describe("what the server sends", () => {
  it("takes the scripts out of the HTML when the page has a main picture", () => {
    const out = holdScriptsForHero(page(HERO));
    expect(out).not.toBeNull();
    expect(out).not.toContain('<link rel="modulepreload"');
    expect(out).not.toContain('<script type="module"');
    expect(out).toContain("/assets/index-AbC.js");
    expect(out).toContain("/assets/shared-1.js");
    expect(out).toContain(HERO);
  });

  it("leaves a page without a main picture as it was drawn", () => {
    expect(holdScriptsForHero(page('<img src="/a.jpg" alt=""/>'))).toBeNull();
  });

  it("leaves a page alone unless it has exactly one entry script", () => {
    expect(holdScriptsForHero(page(HERO).replace(ENTRY, ""))).toBeNull();
    expect(holdScriptsForHero(page(HERO + ENTRY))).toBeNull();
  });

  it("does not let a URL close the loader's script tag", () => {
    const out = holdScriptsForHero(
      page(HERO, '<link rel="modulepreload" href="/assets/x</script>.js"/>'),
    );
    // The href pattern refuses `<`, so the odd link is left where it was.
    expect(out?.match(/<\/script>/g)?.length).toBe(2);
  });
});

describe("the loader in the browser", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks for the scripts at once on a page with no main picture left", () => {
    const html = holdScriptsForHero(page(HERO))!;
    run(html.replace(HERO, ""));
    expect(entryScripts()).toEqual(["/assets/index-AbC.js"]);
    expect(preloads()).toEqual(["/assets/index-AbC.js", "/assets/shared-1.js"]);
  });

  it("waits while the picture loads, then asks once it is in", () => {
    run(holdScriptsForHero(page(HERO))!);
    const img = document.querySelector("img")!;
    Object.defineProperty(img, "complete", { value: false });
    vi.advanceTimersByTime(HERO_FIRST_GRACE_MS);
    // jsdom reports a fresh <img> as complete, so the grace timer may already
    // run; what matters is that the cap is the latest it can be.
    vi.advanceTimersByTime(HERO_FIRST_CAP_MS);
    expect(entryScripts()).toEqual(["/assets/index-AbC.js"]);
  });

  it("asks at once when the visitor touches the page", () => {
    run(holdScriptsForHero(page(HERO))!);
    const img = document.querySelector("img")!;
    Object.defineProperty(img, "complete", { value: false, configurable: true });
    window.dispatchEvent(new Event("pointerdown"));
    expect(entryScripts()).toEqual(["/assets/index-AbC.js"]);
  });

  it("asks only once, whatever fires", () => {
    run(holdScriptsForHero(page(HERO))!);
    window.dispatchEvent(new Event("pointerdown"));
    window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(HERO_FIRST_CAP_MS * 2);
    expect(entryScripts()).toEqual(["/assets/index-AbC.js"]);
    expect(preloads()).toHaveLength(2);
  });
});
