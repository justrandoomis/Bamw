import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useLocation,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { LazyMotion } from "motion/react";
import { useLayoutMotionFeatures } from "../lib/motionLayout";

import appCss from "../styles.css?url";
import cairoArabicFont from "@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?url";
import cairoLatinFont from "@fontsource-variable/cairo/files/cairo-latin-wght-normal.woff2?url";
import { CurrencyProvider } from "../context/CurrencyContext";
import ThemeApplier from "../components/ThemeApplier";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { readPrefs } from "../lib/prefs";
import { ensureLanguageAssets, useI18n, tr } from "../i18n";
import GlobalMusicPlayer from "../components/GlobalMusicPlayer";
import { Toaster } from "../components/ui/sonner";
import { useTelegramNudge } from "../lib/telegramNudge";
import { isScriptImportError, handleModuleReload } from "../lib/polyfills";
import { useAuth } from "../hooks/useAuth";
import { useStoreData } from "../hooks/useStoreData";
import { pageTitle } from "@/lib/pageTitle";

/*
  Every animated element is an `m.*` component; the engine that drives them
  arrives in its own chunk, so it is not part of the JavaScript every visitor
  waits on. `strict` makes a stray `motion.*` throw.

  The fetch starts the moment this module runs in the browser — alongside
  hydration, not after it — because the page wrapper in AppShell starts at
  opacity 0 and only fades in once the engine is here. A chunk that fails to
  arrive is an unhandled import error, which the stale-chunk recovery in
  lib/polyfills turns into a reload.
*/
let motionFeatures: Promise<typeof import("../motion-features").default> | undefined;
const loadMotionFeatures = () =>
  (motionFeatures ??= import("../motion-features").then((mod) => mod.default));
if (typeof window !== "undefined") void loadMotionFeatures();

/*
  Both only matter after something happens — an order placed, a category
  missing — so neither ships in the entry chunk every visitor downloads. The
  nudge brings the Radix dialog with it; the seeding brings every product
  import schema.
*/
const TelegramOrderNudge = lazy(() => import("../components/TelegramOrderNudge"));

/*
  The referral capture only has work when the address carries `?ref=`, so its
  code (and the toast it may show) loads then, not in the entry chunk every
  visitor downloads.
*/
const ReferralCapture = lazy(() =>
  import("../components/referral/ReferralCapture").then((mod) => ({ default: mod.ReferralCapture })),
);

function ReferralCaptureWhenLinked() {
  const linked = useLocation({ select: (location) => /[?&]ref=/.test(location.searchStr) });
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (linked) setSeen(true);
  }, [linked]);
  // Once mounted it stays, so it can notice the `ref` leaving the address.
  if (!linked && !seen) return null;
  return (
    <Suspense fallback={null}>
      <ReferralCapture />
    </Suspense>
  );
}

function TelegramOrderNudgeWhenAsked() {
  const pendingFor = useTelegramNudge((state) => state.pendingFor);
  if (!pendingFor) return null;
  return (
    <Suspense fallback={null}>
      <TelegramOrderNudge />
    </Suspense>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error: rootError, reset }: { error: any; reset: () => void }) {
  const error = rootError?.error || rootError;
  const message =
    error instanceof Response
      ? `Response ${error.status}${error.url ? ` at ${error.url}` : ""}`
      : error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null
          ? (error as any).message || JSON.stringify(error)
          : String(error);

  const is404 = (error as any)?.status === 404 || message.includes("404");
  const isChunkError = isScriptImportError(error) || isScriptImportError(message);

  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  const handleRetry = () => {
    if (isChunkError) {
      handleModuleReload(true);
      return;
    }
    router.invalidate();
    reset();
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-6 text-center select-none overflow-hidden">
      {/* Dynamic Empty State Illustration inspired by user-uploads://file-6 pattern */}
      <div className="relative w-64 h-64 sm:w-72 sm:h-72 mb-8 opacity-20">
        <svg
          viewBox="0 0 240 240"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full drop-shadow-sm"
        >
          <ellipse
            cx="120"
            cy="190"
            rx="95"
            ry="12"
            fill="#fde8e9"
            transform="rotate(-4 120 190)"
          />
          <path
            d="M95 90 L95 70 L150 70 L150 90"
            stroke="#d68a29"
            strokeWidth="12"
            strokeLinejoin="round"
            fill="none"
          />
          <polygon points="80,105 165,105 165,90 90,90" fill="#d07e1c" />
          <path d="M95 105 C95 80, 142 80, 142 105 Z" fill="#fb8e49" />
          <polygon points="170,105 190,110 170,185 150,180" fill="#d57b28" />
          <polygon points="65,105 170,105 150,180 50,170" fill="#f8c347" />
          <path
            d="M85 105 L85 82 L135 82 L135 105"
            stroke="#f8c347"
            strokeWidth="12"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      </div>

      <h1 className="text-2xl font-black text-slate-900 mb-3">
        {is404 ? tr("الصفحة غير موجودة") : tr("تعذّر تحميل هذه الصفحة")}
      </h1>
      <p className="text-slate-500 text-sm max-w-xs mb-8 leading-relaxed">
        {is404
          ? tr("الصفحة التي تبحث عنها غير موجودة أو تم نقلها.")
          : tr("حدث خطأ من جهتنا. يمكنك تحديث الصفحة أو العودة إلى الرئيسية.")}
        {message && (
          <span className="block mt-4 text-[10px] font-mono text-slate-400 opacity-50 overflow-hidden text-ellipsis whitespace-nowrap">
            Error: {message}
          </span>
        )}
      </p>

      <div className="flex flex-col gap-3 w-full max-w-[200px]">
        <button
          onClick={handleRetry}
          className="w-full bg-[var(--brand-red)] text-white font-black py-4 px-6 rounded-2xl shadow-lg shadow-rose-500/20 active:scale-[0.98] transition-all text-sm"
        >
          {tr("حاول مرة أخرى")}
        </button>
        <a
          href="/"
          className="w-full bg-slate-100 text-slate-900 font-bold py-3.5 px-6 rounded-2xl active:scale-[0.98] transition-all text-sm"
        >
          {tr("العودة للرئيسية")}
        </a>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  /**
   * Fetch the visitor's language pack before anything renders.
   *
   * English, Kurdish and Turkish copy is split out of the critical path, and
   * this loader is awaited on the server and on the client, so a non-Arabic
   * visitor has it in hand for the very first paint. Arabic resolves
   * immediately — its keys are its copy, so there is nothing to fetch.
   */
  loader: async () => {
    await ensureLanguageAssets(readPrefs().lang);
  },
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        // interactive-widget shrinks the layout when the on-screen keyboard
        // opens, so a full-height chat keeps its composer and bottom bar in
        // view instead of pushing them behind it. Left at the default
        // viewport-fit so every other page keeps rendering inside the safe area.
        content: "width=device-width, initial-scale=1, interactive-widget=resizes-content",
      },
      { name: "format-detection", content: "telephone=no" },
      { title: pageTitle("بنانا ستور — ألعاب وحسابات ننتندو سويتش") },
      {
        name: "description",
        content:
          "متجر بنانا لألعاب وحسابات ننتندو سويتش والأجهزة والملحقات، مع تسليم فوري للحسابات ودعم مباشر عبر المحادثة.",
      },
      { name: "author", content: "Lovable" },
      { property: "og:title", content: "بنانا ستور — ألعاب وحسابات ننتندو سويتش" },
      {
        property: "og:description",
        content:
          "متجر بنانا لألعاب وحسابات ننتندو سويتش والأجهزة والملحقات، مع تسليم فوري للحسابات ودعم مباشر عبر المحادثة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
      { name: "twitter:title", content: "بنانا ستور — ألعاب وحسابات ننتندو سويتش" },
      {
        name: "twitter:description",
        content:
          "متجر بنانا لألعاب وحسابات ننتندو سويتش والأجهزة والملحقات، مع تسليم فوري للحسابات ودعم مباشر عبر المحادثة.",
      },
      {
        property: "og:image",
        content: "https://banan.to/og-image.png",
      },
      {
        name: "twitter:image",
        content: "https://banan.to/og-image.png",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      /*
        The shop's typeface, asked for with the stylesheet rather than after it.

        Product and category pages are drawn on the server now, so their
        headings paint before the browser has read the stylesheet's
        @font-face rules and found Cairo. They painted in the fallback face and
        jumped when Cairo landed (`font-display: swap`): Google PageSpeed
        measured a 0.19 layout shift on the category heading alone. Arabic
        and Latin (prices, counts, titles in English) are both on every page;
        together about 64 KB, cached a year.
      */
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: cairoArabicFont,
        crossOrigin: "anonymous" as const,
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: cairoLatinFont,
        crossOrigin: "anonymous" as const,
      },
      /*
        Warm the TLS handshake for the picture host before the first <img>
        renders. Without `crossorigin`: an <img> is a no-CORS request, and the
        browser keeps those on a different connection from CORS ones, so the
        `anonymous` preconnect this used to be warmed a connection no picture
        ever used. Nintendo's hosts are only DNS-warmed — their pictures come
        through /api/img on this origin, so a full preconnect sat idle.
      */
      { rel: "preconnect", href: "https://assets.banan.to" },
      { rel: "dns-prefetch", href: "https://assets.banan.to" },
      { rel: "dns-prefetch", href: "https://assets.nintendo.com" },
      { rel: "dns-prefetch", href: "https://img-eshop.cdn.nintendo.net" },
      { rel: "icon", href: "/favicon.webp", type: "image/webp" },
      /*
        The store-services sign is preloaded by the home route (routes/index.tsx),
        the only page that draws it. From here it was downloaded on every page —
        on a product page, 40 KB fighting the product's own picture.
      */
      /*
        THE LOGO IS NOT PRELOADED FROM `assets.banan.to`, and there used to be a
        line here that did.

        It asked for `Images/Brand/bananto_logo.webp` as an image on every page.
        A browser audit of banan.to on 2026-09-23 found it was the ONLY failing
        image request on the site:

          net::ERR_BLOCKED_BY_ORB — https://assets.banan.to/Images/Brand/bananto_logo.webp

        Chrome's Opaque Response Blocking refuses a cross-origin subresource
        whose body is not the kind that was asked for — an HTML error page
        served where a WebP was requested. `Images/Services/Hang_Banner.webp`
        from the same host answers 200, so the host is fine and that one object
        is not there.

        And the request was pointless even had it worked: every screen that
        draws the mascot imports the BUNDLED copy — `AuthPieces`,
        `TelegramLayout`, `AdminDashboard`, `telegram/index` all import
        `@/assets/bananto_logo.webp.asset.json`, which is same-origin and
        content-hashed. Nothing anywhere renders the `assets.banan.to` URL. So
        this preload warmed nothing, could not have been used if it had loaded,
        and printed a console error on every page view.
      */
      /*
        Start the catalogue request while the HTML is still parsing — except on
        a product page, which draws from its own small /api/product answer
        (preloaded by that route) and reads the 3–4 MB catalogue only for the
        "more like this" rows further down. There the early catalogue was
        300 KB of transfer racing the product's picture for a slow line.

        Nor on a category page the server already drew (its loader carries
        the first screen of the shelf): there, too, the catalogue is for what
        comes after the first screen, and the header's picture goes first.
      */
      ...(matches.some(
        (match) =>
          (match.routeId as string) === "/product/$productId" ||
          ((match.routeId as string) === "/category/$categoryId" &&
            Boolean((match.loaderData as { seed?: unknown } | undefined)?.seed)),
      )
        ? []
        : [
            {
              rel: "preload",
              as: "fetch",
              href: "/api/data?slim=1",
              crossOrigin: "use-credentials" as const,
              /*
                On the home page the catalogue is for the rails below the
                fold and the covers inside the hero, not for anything the
                first paint needs — and at «high» it was 250 KB racing the
                store-services sign, the page's largest paint, and the
                scripts. «low» lets the browser hold it until those are on
                their way; it still starts long before the scripts that read
                it have run.
              */
              ...(matches.some((match) => (match.routeId as string) === "/")
                ? { fetchPriority: "low" as const }
                : {}),
            },
          ]),
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // Read from cookies on the server too, so the first painted HTML already
  // carries the member's background pack and language (no theme flash).
  const prefs = readPrefs();

  return (
    <html
      lang={prefs.lang}
      dir={prefs.dir}
      data-theme={prefs.theme}
      data-motion={prefs.motion}
      className={prefs.dark ? "dark" : undefined}
      style={{ colorScheme: prefs.dark ? "dark" : "light" }}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootInner() {
  // Seed the dictionary from the cookie before any child renders, so the server
  // HTML is already in the member's language and hydration matches.
  const cookieLang = readPrefs().lang;
  if (useI18n.getState().lang !== cookieLang) useI18n.setState({ lang: cookieLang });
  const lang = useI18n((state) => state.lang);
  // Re-key the tree when a language pack lands so a runtime switch re-reads it.
  const assetsVersion = useI18n((state) => state.assetsVersion);

  // Catalogue response: fetched with SWR and shared across the application.
  const { data: store } = useStoreData();

  // Any image that fails through the edge proxy (rate limit, upstream 4xx/5xx)
  // is retried once against its original URL, so a proxy hiccup never leaves a
  // product card with a broken thumbnail.
  useEffect(() => {
    const onImgError = (event: Event) => {
      const img = event.target as HTMLImageElement | null;
      if (!img || img.tagName !== "IMG" || img.dataset["imgFallback"] === "1") return;
      const src = img.getAttribute("src") || "";
      /*
        An edge-resized picture (`/cdn-cgi/image/<options>/<path>`) that the
        resizer refused — over the month's allowance, say — falls back to the
        stored original at the same path.
      */
      const resized = /^(https:\/\/assets\.banan\.to)?\/cdn-cgi\/image\/[^/]+(\/.+)$/.exec(src);
      if (resized) {
        img.dataset["imgFallback"] = "1";
        img.removeAttribute("srcset");
        // Attributes only: the <source> nodes belong to React.
        img.parentElement
          ?.querySelectorAll("source")
          .forEach((source) => source.removeAttribute("srcset"));
        img.src = `${resized[1] ?? ""}${resized[2]}`;
        return;
      }
      const match = /\/api\/img\?u=([^&]+)/.exec(src);
      if (!match) return;
      img.dataset["imgFallback"] = "1";
      try {
        img.src = decodeURIComponent(match[1]!);
      } catch {
        /* leave as-is */
      }
    };
    document.addEventListener("error", onImgError, true);
    return () => document.removeEventListener("error", onImgError, true);
  }, []);

  // Only staff can seed missing sections. A shopper must never POST catalogue changes.
  const canSeed = useAuth().user?.isAdmin === true;
  useEffect(() => {
    if (!canSeed || !Array.isArray(store?.categories)) return;
    const categories = store.categories;
    void import("../lib/nintendo-setup")
      .then(({ ensureNintendoCategory }) => ensureNintendoCategory(categories))
      .catch((err) => console.error("Failed to ensure store categories", err));
  }, [canSeed, store?.categories]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ((window as any).Telegram?.WebApp) return;
    const isTg =
      window.location.pathname.startsWith("/telegram") ||
      window.location.search.includes("tgWebAppData") ||
      window.location.hash.includes("tgWebAppData") ||
      (window as any).TelegramWebviewProxy !== undefined;

    if (isTg) {
      const script = document.createElement("script");
      script.src = "https://telegram.org/js/telegram-web-app.js?63";
      script.async = true;
      script.onerror = () => {
        console.warn("[Telegram] Failed to load Telegram WebApp SDK");
      };
      document.head.appendChild(script);
    }
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    const isDevOrPreview =
      import.meta.env.DEV ||
      (typeof window !== "undefined" &&
        (window.self !== window.top ||
          window.location.hostname.includes("run.app") ||
          window.location.hostname.includes("localhost") ||
          window.location.hostname === "127.0.0.1" ||
          window.location.hostname.includes("ais-") ||
          window.location.hostname.includes("googleusercontent.com") ||
          window.location.hostname.includes("webcontainer") ||
          window.location.port !== ""));

    if (isDevOrPreview) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) void reg.unregister();
        })
        .catch(() => {});
      return;
    }

    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return (
    <CurrencyProvider>
      <GlobalMusicPlayer musicList={store?.musicList} />
      <ThemeApplier />
      <Toaster />
      {/*
        A referral link can land on any page, so the code in `?ref=` is picked
        up here rather than on the product route — and it is picked up by the
        *server*, which answers with the signed cookie that actually carries
        the attribution.
      */}
      <ReferralCaptureWhenLinked />
      {/* key={lang} remounts the tree so every tr() call re-reads the dictionary. */}
      <div key={`${lang}:${assetsVersion}`} className="contents">
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        {/*
          After an order, a member Telegram cannot reach is asked whether to
          set it up. Here rather than in a page: the cart that asks unmounts as
          the order chat opens, and the chat has no AppShell of its own.
        */}
        <TelegramOrderNudgeWhenAsked />
      </div>
    </CurrencyProvider>
  );
}

/*
  The small engine at startup; the whole one (layout animations) once
  something has asked for it — see lib/motionLayout. LazyMotion loads a
  features object on every render, so handing it the whole engine later
  upgrades every `m.*` element in place.
*/
function MotionEngine({ children }: { children: ReactNode }) {
  const whole = useLayoutMotionFeatures();
  return (
    <LazyMotion features={whole ?? loadMotionFeatures} strict>
      {children}
    </LazyMotion>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <MotionEngine>
        <RootInner />
      </MotionEngine>
    </QueryClientProvider>
  );
}
