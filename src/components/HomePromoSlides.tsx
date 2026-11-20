/**
 * Two hero slides the shop draws itself, ahead of the admin's picture banners.
 *
 *   «اضف بانر جديد يعرض اشتري 3 ألعاب واحصل على 1 مجانا ، والبانر 2 هو
 *    استبدال نقاط الموز بلعبة مثل العجلة» — owner, 2026-11-20.
 *   «the hero banner is suck for style and font fix it need motion graphic»
 *
 * Motion graphics in markup, not pictures: real game covers from the shop's
 * own catalogue, real text (Cairo at its heaviest), and a short animation that
 * plays each time the slide comes round — the 3+1 cards fly in and the fourth
 * flips over free; the wheel spins, slows on a game and hands it over.
 *
 * Each slide disappears by itself when what it advertises is off: the 3+1
 * slide follows the offer's switch, the wheel slide the roulette's
 * maintenance line. Reduced motion shows the final frame, still.
 */
import { motion, useReducedMotion, type Transition } from "motion/react";
import type { ReactNode } from "react";

import { tr } from "../i18n";
import { BananaIcon } from "./Icons";

export type PromoSlideId = "promo-buy3get1" | "promo-banana-wheel";

export interface PromoSlide {
  id: PromoSlideId;
  builtin: true;
  to: string;
  bgColor: string;
}

/** How long a drawn slide stays up: long enough for its animation to land. */
export const PROMO_SLIDE_MS = 8000;

export function promoSlides(opts: { buy3get1: boolean; wheel: boolean }): PromoSlide[] {
  const slides: PromoSlide[] = [];
  if (opts.buy3get1) {
    slides.push({ id: "promo-buy3get1", builtin: true, to: "/games", bgColor: "#7a0009" });
  }
  if (opts.wheel) {
    slides.push({ id: "promo-banana-wheel", builtin: true, to: "/wheel", bgColor: "#120f07" });
  }
  return slides;
}

export function isPromoSlide(banner: unknown): banner is PromoSlide {
  return Boolean(banner && (banner as { builtin?: unknown }).builtin === true);
}

export function PromoSlideView({
  slide,
  repeat,
  covers,
}: {
  slide: PromoSlide;
  repeat: boolean;
  /** Small cover pictures of real games, best first. May be empty. */
  covers: string[];
}) {
  return slide.id === "promo-buy3get1" ? (
    <Buy3Get1Slide repeat={repeat} covers={covers} />
  ) : (
    <BananaWheelSlide covers={covers} />
  );
}

/* ───────────────────────────── shared pieces ───────────────────────────── */

const EASE_OUT: Transition["ease"] = [0.16, 1, 0.3, 1];

/* The mobile header sits over the hero, as on the default slide. */
const FRAME =
  "relative w-full h-full overflow-hidden select-none flex items-center px-4 sm:px-12 pt-[calc(var(--header-h)+0.25rem)] sm:pt-0";

const HEADLINE =
  "font-black leading-[1.08] tracking-tight text-[26px] min-[400px]:text-[30px] sm:text-5xl md:text-6xl";

/** One line of a headline, rising out of a mask. */
function Rise({
  children,
  delay,
  still,
  className = "",
}: {
  children: ReactNode;
  delay: number;
  still: boolean;
  className?: string;
}) {
  return (
    <span className="block overflow-hidden pb-[0.08em]">
      <motion.span
        className={`block ${className}`}
        initial={still ? false : { y: "110%" }}
        animate={{ y: 0 }}
        transition={{ duration: 0.7, delay, ease: EASE_OUT }}
      >
        {children}
      </motion.span>
    </span>
  );
}

function Kicker({ children, still, tone }: { children: ReactNode; still: boolean; tone: string }) {
  return (
    <motion.span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black sm:text-xs ${tone}`}
      initial={still ? false : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
    >
      {children}
    </motion.span>
  );
}

function Cta({ children, delay, still, tone }: { children: ReactNode; delay: number; still: boolean; tone: string }) {
  return (
    <motion.span
      className={`relative mt-2.5 inline-flex items-center overflow-hidden rounded-full px-4 py-1.5 text-xs font-black shadow-lg sm:mt-5 sm:px-7 sm:py-3 sm:text-base ${tone}`}
      initial={still ? false : { opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.45, delay, ease: EASE_OUT }}
    >
      {children}
      {!still && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-1/3 -skew-x-12 bg-white/50 blur-[2px]"
          initial={{ left: "-40%" }}
          animate={{ left: "140%" }}
          transition={{ duration: 0.9, delay: delay + 0.6, repeat: Infinity, repeatDelay: 2.4 }}
        />
      )}
    </motion.span>
  );
}

/** A burst of small stars from the centre of its parent. */
function Burst({ delay, still, color }: { delay: number; still: boolean; color: string }) {
  if (still) return null;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        return (
          <motion.span
            key={i}
            className="absolute left-1/2 top-1/2 size-1.5 rounded-full sm:size-2"
            style={{ background: color, boxShadow: `0 0 8px ${color}` }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
            animate={{
              x: Math.cos(angle) * 46,
              y: Math.sin(angle) * 46,
              opacity: [0, 1, 0],
              scale: [0.4, 1.2, 0.6],
            }}
            transition={{ duration: 0.8, delay, ease: "easeOut" }}
          />
        );
      })}
    </span>
  );
}

function Cover({ src, label }: { src: string | undefined; label: string }) {
  return src ? (
    <img src={src} alt="" className="h-full w-full object-cover" decoding="async" draggable={false} />
  ) : (
    <span className="grid h-full w-full place-items-center text-2xl font-black text-white/90 sm:text-4xl">
      {label}
    </span>
  );
}

/* ─────────────────────────────── 3 + 1 ─────────────────────────────────── */

function Buy3Get1Slide({ repeat, covers }: { repeat: boolean; covers: string[] }) {
  const still = Boolean(useReducedMotion());
  const cards = [0, 1, 2, 3];

  return (
    <div
      className={`${FRAME} bg-[radial-gradient(130%_150%_at_90%_0%,#ff3344_0%,#E60012_38%,#7a0009_100%)] text-white`}
    >
      {/* Halftone texture and a slow light sweep. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(#fff_1px,transparent_1.4px)] [background-size:14px_14px] [mask-image:linear-gradient(to_left,black,transparent_70%)]"
      />
      {!still && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-y-10 w-40 -skew-x-12 bg-gradient-to-r from-transparent via-white/15 to-transparent"
          initial={{ left: "-30%" }}
          animate={{ left: "130%" }}
          transition={{ duration: 2.6, delay: 0.4, repeat: Infinity, repeatDelay: 2.2, ease: "easeInOut" }}
        />
      )}

      <div className="relative z-10 flex w-full items-center justify-between gap-3 sm:gap-10">
        <div className="min-w-0 max-w-[54%] sm:max-w-lg">
          <Kicker still={still} tone="bg-white/20 text-white backdrop-blur">
            <span className="size-1.5 rounded-full bg-[#FFE135]" />
            {tr("عرض الألعاب")}
          </Kicker>
          <h2 className={`mt-1.5 sm:mt-3 ${HEADLINE}`}>
            <Rise delay={0.15} still={still}>
              {tr("اشترِ")} <span className="text-[1.15em]">3</span> {tr("ألعاب")}
            </Rise>
            <Rise delay={0.3} still={still} className="text-[#FFE135] drop-shadow-[0_3px_0_rgba(90,0,6,0.55)]">
              {tr("والرابعة مجاناً")}
            </Rise>
          </h2>
          <motion.p
            className="mt-1 text-[11px] font-semibold text-white/85 sm:mt-3 sm:text-lg"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.6 }}
          >
            {repeat ? tr("أرخص لعبة مجاناً · مع كل 4 ألعاب") : tr("أرخص لعبة في السلة مجاناً")}
          </motion.p>
          <Cta delay={0.8} still={still} tone="bg-white text-[#C40010]">
            {tr("تسوّق الألعاب")}
          </Cta>
        </div>

        {/* Four covers in a fan; the fourth flips over, free. */}
        <div
          aria-hidden="true"
          className="relative flex shrink-0 items-end [perspective:700px]"
          dir="ltr"
        >
          {cards.map((i) => {
            const free = i === 3;
            const rot = (i - 1.5) * 6;
            return (
              <motion.div
                key={i}
                className={`relative -ml-3 h-[86px] w-[60px] overflow-hidden rounded-lg first:ml-0 sm:-ml-5 sm:h-[168px] sm:w-[116px] sm:rounded-xl md:h-[196px] md:w-[136px] ${
                  free
                    ? "z-10 bg-[#FFE135] ring-[3px] ring-[#FFE135]"
                    : "bg-white/15 ring-2 ring-white/70"
                }`}
                style={{ rotate: rot, y: Math.abs(i - 1.5) * 6 }}
                initial={
                  still
                    ? false
                    : free
                      ? { rotateY: 90, opacity: 0, scale: 0.8 }
                      : { y: -120, opacity: 0, rotate: rot - 25 }
                }
                animate={
                  free
                    ? {
                        rotateY: 0,
                        opacity: 1,
                        scale: 1.06,
                        boxShadow: still
                          ? "0 0 28px rgba(255,225,53,0.7)"
                          : [
                              "0 0 0px rgba(255,225,53,0)",
                              "0 0 34px rgba(255,225,53,0.9)",
                              "0 0 16px rgba(255,225,53,0.5)",
                            ],
                      }
                    : { y: Math.abs(i - 1.5) * 6, opacity: 1, rotate: rot }
                }
                transition={
                  free
                    ? {
                        rotateY: { duration: 0.7, delay: 1.25, ease: EASE_OUT },
                        opacity: { duration: 0.2, delay: 1.25 },
                        scale: { type: "spring", stiffness: 260, damping: 14, delay: 1.25 },
                        boxShadow: { duration: 1.6, delay: 1.6, repeat: Infinity, repeatType: "reverse" },
                      }
                    : { type: "spring", stiffness: 220, damping: 18, delay: 0.35 + i * 0.18 }
                }
              >
                <Cover src={covers[i]} label={String(i + 1)} />
                {!free && (
                  <span className="absolute bottom-1 left-1 grid size-4 place-items-center rounded-full bg-black/70 text-[9px] font-black sm:size-6 sm:text-xs">
                    {i + 1}
                  </span>
                )}
                {free && <span className="absolute inset-0 bg-[#FFE135]/20" />}
              </motion.div>
            );
          })}

          {/* The stamp lands on the fourth card. */}
          <motion.span
            className="absolute -bottom-2 right-[-6px] z-20 rounded-md border-2 border-white bg-[#FFE135] px-1.5 py-0.5 text-[11px] font-black text-[#9a000c] shadow-[0_6px_14px_rgba(0,0,0,0.35)] sm:-bottom-3 sm:right-[-10px] sm:px-3 sm:py-1 sm:text-xl"
            initial={still ? false : { scale: 2.6, rotate: -28, opacity: 0 }}
            animate={{ scale: 1, rotate: -10, opacity: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 16, delay: 1.85 }}
          >
            {tr("مجاناً")}
            <Burst delay={1.9} still={still} color="#FFE135" />
          </motion.span>
        </div>
      </div>
    </div>
  );
}

/* ──────────────────────────── banana wheel ─────────────────────────────── */

const WEDGES = 8;
const WEDGE_COLORS = ["#FFE135", "#2b2410", "#FFB800", "#E60012"];
const WHEEL_GRADIENT = `conic-gradient(${Array.from({ length: WEDGES }, (_, i) => {
  const c = WEDGE_COLORS[i % WEDGE_COLORS.length];
  return `${c} ${(i * 360) / WEDGES}deg ${((i + 1) * 360) / WEDGES}deg`;
}).join(",")})`;

/* The wheel lands with wedge 0 under the pointer: whole turns plus the
   half-wedge that centres it. */
const LANDING = 360 * 4 + 360 / WEDGES / 2;
const SPIN_DELAY = 0.55;
const SPIN_SECONDS = 3.4;
const WIN_AT = SPIN_DELAY + SPIN_SECONDS;

function BananaWheelSlide({ covers }: { covers: string[] }) {
  const still = Boolean(useReducedMotion());
  const prize = covers[0];

  return (
    <div
      className={`${FRAME} bg-[radial-gradient(120%_150%_at_20%_0%,#5a4700_0%,#241d06_42%,#0d0b05_100%)] text-white`}
    >
      {/* Bananas drifting up, behind everything. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {[8, 26, 47, 63, 81, 92].map((left, i) => (
          <motion.span
            key={left}
            className="absolute bottom-[-30px] text-[#FFE135] opacity-30"
            style={{ left: `${left}%` }}
            initial={still ? false : { y: 0, rotate: i * 30 }}
            animate={still ? undefined : { y: -420, rotate: i * 30 + 180 }}
            transition={{ duration: 7 + (i % 3), delay: i * 0.7, repeat: Infinity, ease: "linear" }}
          >
            <BananaIcon className="size-5 sm:size-8" />
          </motion.span>
        ))}
      </div>

      <div className="relative z-10 flex w-full items-center justify-between gap-3 sm:gap-10">
        <div className="min-w-0 max-w-[54%] sm:max-w-lg">
          <Kicker still={still} tone="bg-[#FFE135] text-[#241d06]">
            <BananaIcon className="size-3 sm:size-3.5" />
            {tr("نقاط الموز")}
          </Kicker>
          <h2 className={`mt-1.5 sm:mt-3 ${HEADLINE}`}>
            <Rise delay={0.15} still={still}>
              {tr("حوّل موزك")}
            </Rise>
            <Rise
              delay={0.3}
              still={still}
              className="bg-gradient-to-l from-[#FFE135] via-[#FFD000] to-[#FFB800] bg-clip-text text-transparent"
            >
              {tr("إلى لعبة")}
            </Rise>
          </h2>
          <motion.p
            className="mt-1 text-[11px] font-semibold text-white/80 sm:mt-3 sm:text-lg"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.6 }}
          >
            {tr("تذاكر العجلة بالموز · كل دورة فرصة للعبة")}
          </motion.p>
          <Cta delay={0.8} still={still} tone="bg-[#FFE135] text-[#241d06]">
            {tr("دوّر العجلة")}
          </Cta>
        </div>

        <div aria-hidden="true" className="relative shrink-0">
          {/* Glow under the wheel. */}
          <div className="absolute inset-[-14%] rounded-full bg-[#FFE135]/25 blur-2xl" />

          {/* The pointer ticks while the wheel turns. */}
          <motion.div
            className="absolute -top-2 left-1/2 z-20 -translate-x-1/2 origin-top sm:-top-3"
            initial={false}
            animate={still ? undefined : { rotate: [0, -14, 0, -10, 0, -6, 0] }}
            transition={{ duration: SPIN_SECONDS, delay: SPIN_DELAY, ease: "easeOut" }}
          >
            <div className="h-0 w-0 border-x-[9px] border-t-[16px] border-x-transparent border-t-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)] sm:border-x-[13px] sm:border-t-[24px]" />
          </motion.div>

          <motion.div
            className="relative size-[118px] rounded-full border-[3px] border-white shadow-[0_10px_40px_rgba(0,0,0,0.5)] sm:size-[210px] sm:border-[6px] md:size-[240px]"
            style={{ background: WHEEL_GRADIENT }}
            initial={still ? false : { rotate: 0 }}
            animate={{ rotate: -LANDING }}
            transition={{ duration: SPIN_SECONDS, delay: SPIN_DELAY, ease: [0.12, 0.75, 0.2, 1] }}
          >
            {/* A game cover on every wedge. */}
            {Array.from({ length: WEDGES }, (_, i) => {
              const angle = (i + 0.5) * (360 / WEDGES);
              return (
                <span
                  key={i}
                  className="absolute left-1/2 top-1/2 size-[22px] overflow-hidden rounded-md ring-2 ring-white/80 sm:size-[40px] sm:rounded-lg"
                  style={{
                    transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-140%) rotate(${-angle}deg)`,
                  }}
                >
                  {covers[i] ? (
                    <img src={covers[i]} alt="" className="h-full w-full object-cover" draggable={false} />
                  ) : (
                    <span className="grid h-full w-full place-items-center bg-white/20">
                      <BananaIcon className="size-3 sm:size-5" />
                    </span>
                  )}
                </span>
              );
            })}
            <span className="absolute inset-0 m-auto grid size-8 place-items-center rounded-full bg-white text-[#E0A800] shadow-md sm:size-14">
              <BananaIcon className="size-5 sm:size-8" />
            </span>
          </motion.div>

          {/* The win: the landed game pops out with its tag. */}
          <motion.div
            className="absolute -left-1 top-[58%] z-30 -translate-y-1/2 sm:-left-6"
            initial={still ? false : { scale: 0, opacity: 0, rotate: -20 }}
            animate={{ scale: 1, opacity: 1, rotate: -8 }}
            transition={{ type: "spring", stiffness: 300, damping: 14, delay: still ? 0 : WIN_AT }}
          >
            <div className="relative h-[62px] w-[44px] overflow-hidden rounded-lg bg-white/20 ring-[3px] ring-[#FFE135] shadow-[0_0_30px_rgba(255,225,53,0.8)] sm:h-[110px] sm:w-[78px] sm:rounded-xl">
              <Cover src={prize} label="🎮" />
            </div>
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#E60012] px-1.5 py-0.5 text-[9px] font-black text-white shadow sm:-bottom-3 sm:px-3 sm:text-sm">
              {tr("ربحت!")}
            </span>
            <Burst delay={WIN_AT + 0.05} still={still} color="#FFE135" />
          </motion.div>
        </div>
      </div>
    </div>
  );
}
