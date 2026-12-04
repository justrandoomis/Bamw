/**
 * A server-drawn page carries, inline, the rules its own classes can match —
 * and every one of them, in the stylesheet's order — while the full
 * stylesheet loads without holding the paint.
 *
 * What must hold: a rule is dropped only when no branch of its selector can
 * match the page's classes; Tailwind's escaped names, `:is`/`:where`/`:not`,
 * grouping rules and layer order are read correctly; nothing that is not a
 * style rule is dropped; and any doubt sends the page out byte for byte as it
 * was drawn.
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  collectClasses,
  filterStylesheet,
  findStylesheetLinks,
  inlineCriticalCss,
  parseStylesheet,
  selectorRequirements,
  withFontFallback,
  CssParseError,
  FALLBACK_FAMILY,
} from "./critical-css";
import { resetCriticalCssForTests, withCriticalCss } from "./critical-css.server";

const keep = (css: string, classes: string[]) =>
  filterStylesheet(parseStylesheet(css), new Set(classes));

describe("which rules a page keeps", () => {
  it("reads escaped class names the way the browser does", () => {
    const css = String.raw`.md\:flex{display:flex}.w-\[42px\]{width:42px}.p-0\.5{padding:2px}.\31 0{x:1}.\@container{y:1}`;
    expect(keep(css, ["md:flex"])).toBe(String.raw`.md\:flex{display:flex}`);
    expect(keep(css, ["w-[42px]"])).toBe(String.raw`.w-\[42px\]{width:42px}`);
    expect(keep(css, ["p-0.5"])).toBe(String.raw`.p-0\.5{padding:2px}`);
    expect(keep(css, ["10"])).toBe(String.raw`.\31 0{x:1}`);
    expect(keep(css, ["@container"])).toBe(String.raw`.\@container{y:1}`);
    expect(keep(css, [])).toBe("");
  });

  it("keeps a rule when any one branch of a comma list can match", () => {
    const css = ".a,.b .c{color:red}";
    expect(keep(css, ["a"])).toBe(css);
    expect(keep(css, ["b", "c"])).toBe(css);
    expect(keep(css, ["c"])).toBe("");
  });

  it("needs every class a branch names, ancestors included", () => {
    const css = String.raw`.group:hover .group-hover\:block{display:block}`;
    expect(keep(css, ["group-hover:block"])).toBe("");
    expect(keep(css, ["group", "group-hover:block"])).toBe(css);
  });

  it("reads :is and :where as one-of, and never requires what :not excludes", () => {
    const dark = String.raw`.dark\:bg-x:is(.dark *){background:black}`;
    expect(keep(dark, ["dark:bg-x"])).toBe("");
    expect(keep(dark, ["dark:bg-x", "dark"])).toBe(dark);

    const themed = String.raw`:is(.dark,[data-theme=midnight]) .clay{x:1}`;
    // the attribute branch needs no class, so the rule only needs .clay
    expect(keep(themed, ["clay"])).toBe(themed);

    const either = String.raw`:where(.a,.b) .x{x:1}`;
    expect(keep(either, ["x"])).toBe("");
    expect(keep(either, ["x", "b"])).toBe(either);

    const not = String.raw`.space-y-2>:not(:last-child,.hidden){margin:0}`;
    expect(keep(not, ["space-y-2"])).toBe(not);

    const where = String.raw`:where(.divide-y>:not(:last-child)){border:0}`;
    expect(keep(where, ["divide-y"])).toBe(where);
    expect(keep(where, [])).toBe("");
  });

  it("does not take a dot inside an attribute value or a string for a class", () => {
    const css = `[data-x="a.b"]{x:1}a[href$=".pdf"]{y:1}`;
    expect(keep(css, [])).toBe(css);
    expect(selectorRequirements(`[data-x="a.b"]`)).toBeNull();
  });

  it("keeps rules that name no class", () => {
    const css = "*,:before{box-sizing:border-box}html{color:red}[dir=rtl] p{x:1}#id{y:1}";
    expect(keep(css, [])).toBe(css);
  });

  it("filters inside @media and @supports, and drops one left empty", () => {
    const css = String.raw`@media (width>=48rem){.md\:flex{display:flex}.md\:gridx{display:grid}}@supports (color:color-mix(in lab,red,red)){.x{color:red}}`;
    expect(keep(css, ["md:gridx"])).toBe(
      String.raw`@media (width>=48rem){.md\:gridx{display:grid}}`,
    );
    expect(keep(css, ["x"])).toBe("@supports (color:color-mix(in lab,red,red)){.x{color:red}}");
  });

  it("keeps a rule with nested @media whole, by its own selector", () => {
    const css = String.raw`.md\:flex{@media (width>=48rem){display:flex}}.y{x:1}`;
    expect(keep(css, ["md:flex"])).toBe(String.raw`.md\:flex{@media (width>=48rem){display:flex}}`);
  });

  it("keeps the layer order, @keyframes, @font-face and @property", () => {
    const css =
      "@layer theme,base,components,utilities;" +
      "@layer properties{@supports (x:y){*{--tw-a:0}}}" +
      "@layer theme{:root{--c:red}}" +
      "@layer components{.btn{x:1}}" +
      "@layer utilities{.p-1{padding:1px}.p-2{padding:2px}}" +
      "@keyframes spin{to{transform:rotate(360deg)}}" +
      "@font-face{font-family:Cairo;src:url(/assets/cairo.woff2)}" +
      '@property --tw-x{syntax:"*";inherits:false}';
    expect(keep(css, ["p-2"])).toBe(
      "@layer theme,base,components,utilities;" +
        "@layer properties{@supports (x:y){*{--tw-a:0}}}" +
        "@layer theme{:root{--c:red}}" +
        "@layer components{}" +
        "@layer utilities{.p-2{padding:2px}}" +
        "@keyframes spin{to{transform:rotate(360deg)}}" +
        "@font-face{font-family:Cairo;src:url(/assets/cairo.woff2)}" +
        '@property --tw-x{syntax:"*";inherits:false}',
    );
  });

  it("is not thrown by braces in strings, urls or escapes", () => {
    const css =
      String.raw`.a:after{content:"}{"}` +
      ".b{background:url(data:image/svg+xml;x{y})}" +
      String.raw`.c\{d{x:1}` +
      ".e{x:1}";
    expect(keep(css, ["e"])).toBe(".e{x:1}");
    expect(keep(css, ["a", "b", "c{d"])).toBe(css.slice(0, -".e{x:1}".length));
  });

  it("refuses unbalanced input instead of guessing", () => {
    expect(() => parseStylesheet(".a{color:red")).toThrow(CssParseError);
    expect(() => parseStylesheet('.a{content:"x}')).toThrow(CssParseError);
  });
});

describe("the stand-in face while Cairo downloads", () => {
  it("is listed after Cairo in the inline theme and utilities, never in @font-face", () => {
    const css =
      '@layer theme{:root,:host{--font-sans:"Cairo Variable", "Cairo", ui-sans-serif}}' +
      "@layer utilities{.font-sans{font-family:Cairo Variable,Cairo,ui-sans-serif}}" +
      "@font-face{font-family:Cairo Variable;src:url(/assets/c.woff2)}";
    const out = withFontFallback(css);
    expect(out).toContain(`--font-sans:"Cairo Variable","${FALLBACK_FAMILY}", "Cairo"`);
    expect(out).toContain(`.font-sans{font-family:Cairo Variable,"${FALLBACK_FAMILY}",Cairo`);
    expect(out).toContain("@font-face{font-family:Cairo Variable;src:url(/assets/c.woff2)}");
    expect(out.match(/@font-face\{font-family:"Cairo Fallback"/g)).toHaveLength(2);
    expect(out).toMatch(/ascent-override:134\.33%;descent-override:58\.87%/);
  });

  it("leaves a theme that does not start with Cairo alone", () => {
    const css = ':root{--font-sans:"Inter", sans-serif}.font-sans{font-family:Cairo Variable,x}';
    expect(withFontFallback(css)).toBe(css);
  });
});

describe("the classes a page uses", () => {
  it("reads every class attribute, the <html> element's included, and decodes entities", () => {
    const html =
      `<html class="dark" lang="ar"><body><div class="flex  md:flex\n p-2">` +
      `<svg class='icon'></svg><a class="[&amp;_svg]:size-4 after:qq-[&#x27;x&#x27;]"></a></body></html>`;
    expect([...collectClasses(html)].sort()).toEqual(
      ["[&_svg]:size-4", "after:qq-['x']", "dark", "flex", "icon", "md:flex", "p-2"].sort(),
    );
  });
});

const HEAD =
  '<!DOCTYPE html><html lang="ar" class="dark"><head><meta charSet="utf-8"/>' +
  '<link rel="stylesheet" href="/assets/styles-abc.css" data-precedence="default"/>' +
  '<link rel="stylesheet" href="/assets/shared-def.css" data-precedence="default"/>' +
  '<link rel="preload" as="font" href="/assets/cairo.woff2" crossorigin="anonymous"/></head>';
const PAGE = `${HEAD}<body><div class="p-1 card">hi</div></body></html>`;

describe("the page that leaves", () => {
  it("puts the inline rules where each link was and keeps the same link, non-blocking", () => {
    const links = findStylesheetLinks(PAGE);
    expect(links.map((link) => link.href)).toEqual([
      "/assets/styles-abc.css",
      "/assets/shared-def.css",
    ]);
    const out = inlineCriticalCss(
      PAGE,
      links,
      new Map([
        ["/assets/styles-abc.css", ".p-1{padding:1px}"],
        ["/assets/shared-def.css", ".card{x:1}"],
      ]),
    );
    expect(out).toBe(
      '<!DOCTYPE html><html lang="ar" class="dark"><head><meta charSet="utf-8"/>' +
        '<style data-critical="/assets/styles-abc.css">.p-1{padding:1px}</style>' +
        `<link rel="stylesheet" href="/assets/styles-abc.css" data-precedence="default" fetchpriority="high" media="print" onload="this.media='all'"/>` +
        '<noscript><link rel="stylesheet" href="/assets/styles-abc.css"/></noscript>' +
        '<style data-critical="/assets/shared-def.css">.card{x:1}</style>' +
        `<link rel="stylesheet" href="/assets/shared-def.css" data-precedence="default" fetchpriority="high" media="print" onload="this.media='all'"/>` +
        '<noscript><link rel="stylesheet" href="/assets/shared-def.css"/></noscript>' +
        '<link rel="preload" as="font" href="/assets/cairo.woff2" crossorigin="anonymous"/></head>' +
        '<body><div class="p-1 card">hi</div></body></html>',
    );
  });

  it("leaves alone stylesheets that already have a media, are not build output, or sit in the body", () => {
    const html =
      '<html><head><link rel="stylesheet" href="/assets/a.css" media="print"/>' +
      '<link rel="stylesheet" href="https://cdn.example/x.css"/></head>' +
      '<body><link rel="stylesheet" href="/assets/b.css"/></body></html>';
    expect(findStylesheetLinks(html)).toEqual([]);
  });

  it("refuses CSS that would close the <style> element early", () => {
    const links = findStylesheetLinks(PAGE);
    const css = new Map([
      ["/assets/styles-abc.css", '.a:after{content:"</style>"}'],
      ["/assets/shared-def.css", ""],
    ]);
    expect(inlineCriticalCss(PAGE, links, css)).toBeNull();
  });
});

describe("in the Worker", () => {
  const STYLES =
    "@layer theme{:root{--c:red}}@layer utilities{.p-1{padding:1px}.q-9{padding:9px}}.dark{--bg:black}";
  const assets = (files: Record<string, string | null>) => ({
    calls: 0,
    async fetch(request: Request) {
      this.calls++;
      const body = files[new URL(request.url).pathname];
      return body == null
        ? new Response("missing", { status: 404 })
        : new Response(body, { status: 200 });
    },
  });
  const page = (body = PAGE, headers: Record<string, string> = {}) =>
    new Response(body, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "x-keep": "1", ...headers },
    });
  const get = (path = "/") => new Request(`https://banan.to${path}`);

  beforeEach(() => resetCriticalCssForTests());

  it("inlines the rules the page uses and reads each stylesheet once per isolate", async () => {
    const binding = assets({
      "/assets/styles-abc.css": STYLES,
      "/assets/shared-def.css": ".card{x:1}.other{y:1}",
    });
    const first = await withCriticalCss(get(), page(), binding);
    const html = await first.text();
    expect(first.headers.get("x-keep")).toBe("1");
    expect(html).toContain(
      '<style data-critical="/assets/styles-abc.css">@layer theme{:root{--c:red}}@layer utilities{.p-1{padding:1px}}.dark{--bg:black}</style>',
    );
    expect(html).toContain('<style data-critical="/assets/shared-def.css">.card{x:1}</style>');
    expect(html).not.toContain(".q-9");
    await withCriticalCss(get("/games"), page(), binding);
    expect(binding.calls).toBe(2);
  });

  it("sends the page unchanged when a stylesheet cannot be read or parsed", async () => {
    for (const files of [
      { "/assets/styles-abc.css": null, "/assets/shared-def.css": ".card{x:1}" },
      { "/assets/styles-abc.css": ".a{x:1", "/assets/shared-def.css": ".card{x:1}" },
    ]) {
      resetCriticalCssForTests();
      const out = await withCriticalCss(get(), page(), assets(files));
      expect(out.status).toBe(200);
      expect(out.headers.get("x-keep")).toBe("1");
      expect(await out.text()).toBe(PAGE);
    }
  });

  it("never touches what is not a 200 HTML page outside the API and the dashboard", async () => {
    const binding = assets({ "/assets/styles-abc.css": STYLES, "/assets/shared-def.css": "" });
    const json = new Response(PAGE, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    expect(await withCriticalCss(get(), json, binding)).toBe(json);
    const missing = new Response(PAGE, { status: 404, headers: { "content-type": "text/html" } });
    expect(await withCriticalCss(get(), missing, binding)).toBe(missing);
    const packed = page(PAGE, { "content-encoding": "gzip" });
    expect(await withCriticalCss(get(), packed, binding)).toBe(packed);
    const admin = page();
    expect(await withCriticalCss(get("/admin/orders"), admin, binding)).toBe(admin);
    const api = page();
    expect(await withCriticalCss(get("/api/data"), api, binding)).toBe(api);
    const post = page();
    expect(
      await withCriticalCss(new Request("https://banan.to/", { method: "POST" }), post, binding),
    ).toBe(post);
    expect(binding.calls).toBe(0);
  });

  it("sends a page with no stylesheet link as it was", async () => {
    const bare = "<html><head></head><body>x</body></html>";
    const out = await withCriticalCss(get(), page(bare), assets({}));
    expect(await out.text()).toBe(bare);
  });
});
