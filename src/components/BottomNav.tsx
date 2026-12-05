import { CandlestickChart, MessageCircle, ShoppingCart, User } from "lucide-react";
import { useCartStore, cartCount } from "../store/useCartStore";
import { BananaIcon } from "./Icons";
import { m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { preloadSound } from "../utils/audio";
import { loadLayoutMotion } from "../lib/motionLayout";

preloadSound("bumper_end");
preloadSound("home");
preloadSound("hover");
preloadSound("hover_s");
preloadSound("select");
preloadSound("turn_on");

const navItems = [
  { id: "home", icon: BananaIcon, label: "الرئيسية", sound: "select" },
  { id: "market", icon: CandlestickChart, label: "سوق الموز", sound: "select" },
  { id: "chat", icon: MessageCircle, label: "المحادثة", sound: "select" },
  { id: "cart", icon: ShoppingCart, label: "السلة", sound: "select" },
  { id: "profile", icon: User, label: "حسابي", sound: "select" },
];

/** Taps arriving this soon after a view change are leftovers from the previous
 * screen (e.g. the finger that pressed "back" landing on a freshly mounted
 * button), so they are ignored. */
const SETTLE_MS = 350;

/*
  The raised piece slides from tab to tab (`layoutId`), and that slide is what
  makes motion measure the page: on the first paint of every page, with the
  page's scripts still starting up, it forced a layout of the whole document
  (33-42 ms in Google's phone test, flagged as «forced reflow» on the home
  and game pages). The piece only ever slides after a tap, so until the
  visitor first touches or types it is drawn in place, the same piece without
  the sliding; the first touch arms it for this tab and every page after.
  Arming also fetches the layout half of motion's engine (lib/motionLayout),
  which the page no longer loads at startup; the piece slides once it is here.
*/
const ARM_EVENTS = ["pointerdown", "touchstart", "keydown"] as const;
let pillArmed = false;
function usePillArmed(): boolean {
  const [armed, setArmed] = useState(pillArmed);
  useEffect(() => {
    if (armed) return;
    let live = true;
    const arm = () => {
      void loadLayoutMotion().then(() => {
        pillArmed = true;
        if (live) setArmed(true);
      });
    };
    for (const type of ARM_EVENTS) {
      window.addEventListener(type, arm, { capture: true, passive: true, once: true });
    }
    return () => {
      live = false;
      for (const type of ARM_EVENTS) window.removeEventListener(type, arm, { capture: true });
    };
  }, [armed]);
  return armed;
}

export default function BottomNav({
  currentView,
  onNavigate,
}: {
  currentView: string;
  onNavigate: (v: string) => void;
}) {
  const settledAt = useRef(0);
  const { t } = useI18n();
  const count = useCartStore((s) => cartCount(s.lines));
  const pillSlides = usePillArmed();

  useEffect(() => {
    settledAt.current = Date.now() + SETTLE_MS;
  }, [currentView]);

  return (
    /*
      A floating dock of clay: lifted off the page on its own shadow, the
      material translucent so the page reads through it, and the section the
      member is in pressed out of it as a raised piece.
    */
    <div
      dir="rtl"
      className="mx-auto mb-[max(env(safe-area-inset-bottom),0.75rem)] flex w-[calc(100%-1.5rem)] max-w-lg shrink-0 transform-gpu items-center justify-around rounded-[28px] border border-[var(--clay-rim)] bg-[var(--page)]/95 px-2 py-2 md:bg-[var(--page)]/80 md:backdrop-blur-xl clay-3 pointer-events-auto sm:gap-6 z-50"
    >
      {navItems.map((item) => {
        const isActive =
          currentView === item.id || (currentView === "details" && item.id === "home");
        const Icon = item.icon;
        const label = t(item.label);

        return (
          <button
            key={item.id}
            {...(isActive ? {} : { "data-ui-sound": item.sound, "data-ui-channel": "bottom_nav" })}
            onClick={(e) => {
              if (isActive) return;
              if (Date.now() < settledAt.current) return;
              onNavigate(item.id);
            }}
            className="relative flex h-12 w-14 flex-col items-center justify-center rounded-2xl clay-press"
            title={label}
            suppressHydrationWarning
          >
            {isActive &&
              (pillSlides ? (
                <m.div
                  layoutId="nav-pill"
                  className="absolute inset-0 rounded-2xl bg-card clay-1"
                  transition={{ type: "spring", bounce: 0, duration: 0.35 }}
                />
              ) : (
                <div className="absolute inset-0 rounded-2xl bg-card clay-1" />
              ))}
            {item.id === "cart" && count > 0 && (
              <div className="absolute -top-1 right-0 z-20 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--brand-red)] px-1 text-[10px] font-bold text-white clay-btn">
                {count}
              </div>
            )}
            <Icon
              className={`w-6 h-6 relative z-10 transition-colors duration-300 ${isActive ? "text-foreground" : "text-muted-foreground"}`}
              {...(item.id === "home" ? { solid: isActive } : {})}
            />
          </button>
        );
      })}
    </div>
  );
}
