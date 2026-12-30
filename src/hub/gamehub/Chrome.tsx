import { useSearchOffer } from "@/components/product-details/searchOfferContext";
import { tr, trOptionName } from "@/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { Heart, List, ShoppingBag } from "lucide-react";
import { isAwaitingRelease } from "@/lib/release";
import { useHub } from "./hubContext";
import { useActiveSection } from "@/hub/hooks/useActiveSection";
import { useI18n } from "@/hub/i18n";
import { useCurrency } from "@/hub/context/CurrencyContext";
import { useNotifications } from "@/hub/context/NotificationContext";
import { cn } from "@/hub/utils/cn";
import { playSound } from "@/hub/utils/audio";

export interface NavItem {
  id: string;
  label: string;
  group: string;
}

/** The desktop list scrolls independently. A native grouped picker on mobile
 * keeps every section one tap away without a long horizontal strip. */
export function HubNav({ items }: { items: NavItem[] }) {
  const { t } = useI18n();
  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const active = useActiveSection(ids);
  const railRef = useRef<HTMLDivElement | null>(null);
  const groups = [...new Set(items.map((item) => item.group))];

  useEffect(() => {
    const rail = railRef.current;
    const link = rail?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !link || rail.clientHeight === 0) return;
    const item = link.getBoundingClientRect();
    const frame = rail.getBoundingClientRect();
    if (item.top < frame.top + 12 || item.bottom > frame.bottom - 12) {
      rail.scrollTop += item.top - frame.top - frame.height / 2;
    }
  }, [active]);

  return (
    <nav aria-label={t("nav.contents")} className="sticky top-0 z-30 py-2 lg:top-3 lg:pt-4">
      <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-[var(--clay-rim)] bg-card/95 px-4 shadow-md backdrop-blur-lg lg:hidden">
        <List aria-hidden className="size-5 shrink-0 text-primary" />
        <span className="shrink-0 text-xs font-bold text-muted-foreground">
          {t("nav.contents")}
        </span>
        <select
          className="min-w-0 flex-1 cursor-pointer truncate bg-transparent py-3 text-end text-sm font-extrabold"
          value={active ?? ids[0]}
          onChange={(event) => {
            const target = document.getElementById(event.currentTarget.value);
            if (!target) return;
            playSound("select");
            target.scrollIntoView({ block: "start" });
            target.focus({ preventScroll: true });
          }}
        >
          {groups.map((group) => (
            <optgroup key={group} label={group} className="bg-card text-foreground">
              {items
                .filter((item) => item.group === group)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="hidden rounded-3xl border border-[var(--clay-rim)] bg-card shadow-sm lg:block">
        <div className="flex items-center gap-2 border-b border-border/60 px-5 py-4 text-sm font-extrabold">
          <List aria-hidden className="size-5 text-primary" />
          {t("nav.contents")}
        </div>
        <div
          ref={railRef}
          className="max-h-[calc(100dvh-9rem)] overflow-y-auto p-2 [scrollbar-width:thin]"
        >
          {groups.map((group) => (
            <div key={group} className="mb-2 last:mb-0">
              <p className="px-3 pb-1 pt-2 text-xs font-bold text-muted-foreground">{group}</p>
              {items
                .filter((item) => item.group === group)
                .map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    data-nav-id={item.id}
                    aria-current={active === item.id ? "location" : undefined}
                    onClick={() => playSound("select")}
                    className={cn(
                      "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] font-bold transition-colors",
                      active === item.id
                        ? "bg-primary/10 text-foreground"
                        : "text-foreground/80 hover:bg-muted",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        active === item.id ? "bg-primary" : "bg-foreground/20",
                      )}
                    />
                    {item.label}
                  </a>
                ))}
            </div>
          ))}
        </div>
      </div>
    </nav>
  );
}
/* -------------------------------------------------------------------------- */
/* Sticky buy bar                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Mobile purchase bar.
 *
 * Appears once the hero CTA scrolls away and hides again at the page footer, so
 * it never covers the final CTA it duplicates.
 */
export function StickyBuyBar() {
  const searchOffer = useSearchOffer();
  const { t } = useI18n();
  const { formatConverted } = useCurrency();
  const { addNotification } = useNotifications();
  const { game, bestOffer, isWishlisted, toggleWishlist, openBuy } = useHub();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const heroBuyButton = document.getElementById("hero-buy-button");
      let pastHero = window.scrollY > 600;
      if (heroBuyButton) {
        // Trigger only when the hero buy button has completely scrolled above viewport
        pastHero = heroBuyButton.getBoundingClientRect().bottom < 0;
      }
      const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 160;
      const finalOffer = document.querySelector("[data-final-offer]");
      const atOffer = finalOffer && finalOffer.getBoundingClientRect().top <= window.innerHeight;
      setVisible(pastHero && !nearBottom && !atOffer);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!bestOffer && !searchOffer) return null;

  /*
    The floating bar of clay that takes over once the purchase card has
    scrolled away — on every width now, since the card does not follow the
    page down. The price, a heart, and the one button.
  */
  return (
    <AnimatePresence>
      {visible && (
        <m.div
          initial={{ y: "130%" }}
          animate={{ y: 0 }}
          exit={{ y: "130%" }}
          transition={{ type: "spring", bounce: 0, duration: 0.4 }}
          className="fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),0.75rem)] z-40 mx-auto max-w-lg rounded-[24px] border border-[var(--clay-rim)] bg-[var(--page)]/90 p-2.5 shadow-xl backdrop-blur-xl"
        >
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1 ps-1.5">
              <p className="text-[11px] font-bold text-muted-foreground">
                {searchOffer
                  ? trOptionName(searchOffer.label) || tr("العرض المطابق")
                  : t("cta.bestPriceNow")}
              </p>
              <p className="flex items-baseline gap-2">
                <span className="num text-[18px] font-black text-foreground">
                  {searchOffer
                    ? formatConverted({ amount: searchOffer.price, currency: "IQD" })
                    : bestOffer && formatConverted(bestOffer.offer.price)}
                </span>
                {!searchOffer && bestOffer?.offer.discountPercent != null && (
                  <span className="num text-[11px] font-extrabold text-good">
                    −{bestOffer.offer.discountPercent}%
                  </span>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                toggleWishlist();
                addNotification({
                  title: isWishlisted ? t("wishlist.removed") : t("wishlist.added"),
                  ...(isWishlisted
                    ? {}
                    : { message: t("wishlist.addedBody", { title: game.title }) }),
                  type: "success",
                });
              }}
              aria-label={t("hero.addToWishlist")}
              aria-pressed={isWishlisted}
              className={cn(
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] border border-[var(--clay-rim)] bg-card shadow-sm",
                isWishlisted ? "text-nin" : "text-foreground",
              )}
            >
              <Heart className={cn("h-5 w-5", isWishlisted && "fill-current")} />
            </button>
            <button
              type="button"
              onClick={() => openBuy()}
              className="btn btn-primary h-12 shrink-0 rounded-[16px] px-6 text-sm"
            >
              {/* Before launch this opens the release panel, not a purchase. */}
              <ShoppingBag className="h-4 w-4" />
              {isAwaitingRelease(game.rawProduct ?? {}) ? t("hero.preorder") : t("hero.buyNow")}
            </button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
