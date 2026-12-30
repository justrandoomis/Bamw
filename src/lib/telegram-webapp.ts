import { resolveTelegramLaunch, type TelegramLaunch } from "./telegram-launch";

type WebApp = typeof import("@twa-dev/sdk").default;

declare global {
  interface Window {
    Telegram?: { WebApp: WebApp };
    TelegramWebviewProxy?: unknown;
  }
}

export function isTelegramLaunch(): boolean {
  if (typeof window === "undefined") return false;
  const { pathname, hash, search } = window.location;
  return Boolean(
    window.Telegram?.WebApp ||
    window.TelegramWebviewProxy ||
    /^\/telegram(?:\/|$)/.test(pathname) ||
    /[?#&]tgWebApp(?:Data|StartParam|Version|Platform)=/.test(search + hash),
  );
}

let launch: Promise<WebApp | undefined> | undefined;
let initialData = "";

/** The root, proof and review screens share one SDK load and one readiness signal. */
export function prepareTelegram(): Promise<WebApp | undefined> {
  if (!isTelegramLaunch()) return Promise.resolve(undefined);
  return (launch ??= loadTelegram());
}

async function loadTelegram(): Promise<WebApp | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!window.Telegram?.WebApp) {
      // Serve the installed SDK with the app so a blocked telegram.org script
      // cannot prevent the store from opening. This module reads location.hash.
      await Promise.race([
        import("@twa-dev/sdk"),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 12000);
        }),
      ]);
    }
    const tg = window.Telegram?.WebApp;
    if (!tg) return undefined;
    // Client-side routing removes the original launch URL. Keep its signed
    // query fallback in memory only, for the life of this WebView.
    initialData = telegramInitData();
    for (const configure of [
      () => tg.ready(),
      () => tg.expand(),
      () => tg.setHeaderColor?.("#f4f1e8"),
      () => tg.setBackgroundColor?.("#f4f1e8"),
    ]) {
      try {
        configure();
      } catch {
        // Some older clients throw on unsupported methods.
      }
    }
    return tg;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** A few clients supply the original signed payload in the query instead of the hash.
 * Pass it unmodified to the server, which verifies it before binding or authorising.
 */
export function telegramInitData(): string {
  if (typeof window === "undefined") return "";
  return (
    window.Telegram?.WebApp?.initData ||
    initialData ||
    new URLSearchParams(window.location.search).get("tgWebAppData") ||
    new URLSearchParams(window.location.hash.slice(1)).get("tgWebAppData") ||
    ""
  );
}

export function readTelegramLaunch(tg: WebApp | undefined): TelegramLaunch {
  return resolveTelegramLaunch({
    initData: tg?.initData || telegramInitData(),
    initDataUnsafe: tg?.initDataUnsafe,
    search: window.location.search,
    hash: window.location.hash,
  });
}

/** BotFather can point the Main Mini App at either the storefront or /telegram. */
export function telegramHomeTarget(tg: WebApp | undefined): string | null {
  const target = readTelegramLaunch(tg);
  if (target.kind === "page") {
    if (target.path === "/") return null;
    return target.path.startsWith("/admin?") ? "/telegram" : target.path;
  }
  const session = target.kind === "wallet" ? `wallet_${target.id}` : target.reference;
  return `/telegram?session=${encodeURIComponent(session)}`;
}
