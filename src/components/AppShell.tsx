import { Suspense, lazy, useEffect, useRef, useState, useMemo, type ReactNode } from "react";
import { playSound } from "../utils/audio";
import {
  Search,
  ChevronRight,
  Shield,
  Globe,
  Coins,
  User,
  Palette,
  MapPin,
  Loader2,
} from "lucide-react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { m, AnimatePresence } from "motion/react";
import { useI18n } from "../i18n";
import { useCurrency } from "../context/CurrencyContext";
import { useAuth } from "../hooks/useAuth";
import { useStoreData } from "../hooks/useStoreData";
import { availableThemes } from "../lib/themes";
import { THEME_COOKIE, writeCookie } from "../lib/prefs";
import CurrencyModal from "./CurrencyModal";
import FlowerMenu from "./FlowerMenu";
import { cdnImage } from "@/lib/img";
import BottomNav from "./BottomNav";
import Header from "./Header";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { syncBrowsing } from "@/lib/browsing-sync";

const viewToPath: Record<string, string> = {
  home: "/",
  store: "/",
  market: "/banana",
  chat: "/chat",
  orders: "/orders",
  cart: "/cart",
  profile: "/profile",
  wallet: "/wallet",
  admin: "/admin",
};

/*
  The reminder (and the Radix dialog it draws) is fetched only for the few
  accounts it can apply to; everyone else never downloads it. Once due it
  stays mounted, so its own dialog can finish even after the session refreshes.
*/
const LoginCodeReminder = lazy(() =>
  import("./auth/LoginCode").then((m) => ({ default: m.LoginCodeReminder })),
);

function LoginCodeReminderWhenDue({ pathname }: { pathname: string }) {
  const { user } = useAuth();
  const due =
    Boolean(user) &&
    user?.provider === "code" &&
    user.hasLoginCode === true &&
    !user.loginCodeSavedAt;
  const wasDue = useRef(false);
  if (due) wasDue.current = true;
  if (!wasDue.current) return null;
  return (
    <Suspense fallback={null}>
      <LoginCodeReminder pathname={pathname} />
    </Suspense>
  );
}

export default function AppShell({
  children,
  currentView = "home",
  hideNav = false,
  onBack,
}: {
  children: ReactNode;
  currentView?: string;
  hideNav?: boolean;
  onBack?: () => void;
}) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const lang = useI18n((state) => state.lang);
  const { t } = useI18n();
  const { data: store, isPending, isError } = useStoreData();
  const isLoading = useRouterState({ select: (s) => s.status === "pending" });

  // Track browsing history on route change
  useEffect(() => {
    void syncBrowsing({ path: pathname, metadata: { referrer: document.referrer } });
  }, [pathname]);

  const handleNavigate = (view: string) => {
    if (view.startsWith("product/")) {
      const id = view.split("/")[1];
      void navigate({ to: "/product/$productId", params: { productId: id || "" } });
      return;
    }
    const path = viewToPath[view] ?? "/";
    if (path !== pathname) void navigate({ to: path });
  };

  const isTelegramMiniApp =
    typeof window !== "undefined" &&
    (window.location.search.includes("tgWebAppStartParam") ||
      window.location.search.includes("tgWebAppData") ||
      !!(window as any).Telegram?.WebApp?.initData);

  return (
    <div
      className="clay-canvas flex min-h-screen flex-col"
      dir={lang === "en" ? "ltr" : "rtl"}
      suppressHydrationWarning={true}
    >
      {!isTelegramMiniApp && (
        <Header
          currentView={currentView}
          onBack={onBack ?? (() => void navigate({ to: "/" }))}
          onNavigate={handleNavigate}
          products={store?.products ?? []}
          pending={isPending}
          failed={isError}
        />
      )}
      {/*
        The header is fixed, so it takes no room: the page starts exactly its
        height below the top, or the first lines sit behind it. The home page
        alone runs its banner under the bar, which is transparent there.
      */}
      <main
        className={`relative flex-1 ${!hideNav && !isTelegramMiniApp ? "pb-[calc(88px+env(safe-area-inset-bottom))]" : ""} ${
          !isTelegramMiniApp && currentView !== "home" ? "pt-[var(--header-h)]" : ""
        }`}
      >
        {/*
          `initial={false}`: the first page is painted visible straight from the
          server HTML. It used to start at opacity 0 and wait for hydration (and
          now the lazily loaded animation features) before anything showed;
          route changes after that still fade.
        */}
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={pathname}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.1 }}
            className="flex-1"
          >
            {children}
          </m.div>
        </AnimatePresence>
      </main>

      {/* The dock floats, so the page fades out beneath it instead of
          showing through the gap under it (Apple's scroll-edge effect). */}
      {!hideNav && !isTelegramMiniApp && (
        <div
          id="app-bottom-nav"
          className="fixed bottom-0 left-0 right-0 z-50 pointer-events-none [&>*]:pointer-events-auto before:absolute before:inset-x-0 before:bottom-0 before:h-[calc(100%+1.25rem)] before:bg-gradient-to-t before:from-[var(--page)] before:from-30% before:to-transparent"
        >
          <BottomNav currentView={currentView} onNavigate={handleNavigate} />
        </div>
      )}
      {/* A code account that never confirmed keeping its code is asked once, wherever it lands. */}
      <LoginCodeReminderWhenDue pathname={pathname} />
    </div>
  );
}
