/**
 * The hero: two slides the shop draws itself.
 *
 *   «اضف بانر جديد يعرض اشتري 3 ألعاب واحصل على 1 مجانا ، والبانر 2 هو
 *    استبدال نقاط الموز بلعبة مثل العجلة» — owner, 2026-11-20.
 *   «the hero banner is suck for style and font fix it need motion graphic»
 *   «remove old hero , and improve the motion graphic of the 2 banner
 *    [ make images of games changes , and change the background ]»
 *
 * Motion graphics in markup, not pictures: real game covers from the shop's
 * own catalogue, real text (Cairo at its heaviest), and animation that keeps
 * going while the slide is up —
 *   - 3+1: the four cards flip to a new set of games every couple of seconds,
 *     the fourth always the free one; behind them a slow colour field and the
 *     free game's own cover, blurred, changing with it.
 *   - Wheel: it spins, lands on a game, hands it over, and spins again with
 *     new games on its wedges; behind it a night sky with turning light rays.
 *
 * Each slide disappears by itself when what it advertises is off: the 3+1
 * slide follows the offer's switch, the wheel slide the roulette's
 * maintenance line. Reduced motion shows one still frame.
 */
import { AnimatePresence, m, type Transition } from "motion/react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import { usePageSettled } from "@/hooks/usePageSettled";
import { useClientReady } from "@/lib/hydration";

import { tr } from "../i18n";
import { BananaIcon } from "./Icons";

export type PromoSlideId = "promo-buy3get1" | "promo-banana-wheel";

export interface PromoSlide {
  id: PromoSlideId;
  builtin: true;
  to: string;
  bgColor: string;
}

/** How long a drawn slide stays up: three rounds of cards, two spins. */
export const PROMO_SLIDE_MS = 9000;

export function promoSlides(opts: { buy3get1: boolean; wheel: boolean }): PromoSlide[] {
  const slides: PromoSlide[] = [];
  if (opts.buy3get1) {
    slides.push({ id: "promo-buy3get1", builtin: true, to: "/games", bgColor: "#2a0410" });
  }
  if (opts.wheel) {
    slides.push({ id: "promo-banana-wheel", builtin: true, to: "/wheel", bgColor: "#0b0620" });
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
  enter = true,
}: {
  slide: PromoSlide;
  repeat: boolean;
  /** Cover pictures of real games, already shuffled. May be empty. */
  covers: string[];
  /**
   * Play the slide's entrance. False for the slide that is on screen when the
   * page arrives: it is drawn (on the server, too) in its final pose, so the
   * first screen does not keep changing while the page loads.
   */
  enter?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  /*
    Nothing loops before the page has settled (usePageSettled): the CSS loops
    hold their first frame and the card / wheel tickers wait, then everything
    runs exactly as before.
  */
  const settled = usePageSettled();
  const paused = usePaused(ref) || !settled;
  return (
    /*
      Performance: the looping layers below are CSS animations (transform /
      opacity only), and `data-promo-paused` freezes all of them — plus the
      card / wheel tickers — while the hero is scrolled away or the tab is
      hidden. Nothing animates where nobody can see it.
    */
    <div ref={ref} className="h-full w-full" data-promo-paused={paused ? "" : undefined}>
      {slide.id === "promo-buy3get1" ? (
        <Buy3Get1Slide repeat={repeat} covers={covers} paused={paused} enter={enter} />
      ) : (
        <BananaWheelSlide covers={covers} paused={paused} enter={enter} />
      )}
    </div>
  );
}

/** True while the element is off-screen or the tab is hidden. */
function usePaused(ref: RefObject<HTMLElement | null>): boolean {
  const [offscreen, setOffscreen] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      if (e) setOffscreen(!e.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setHidden(document.visibilityState === "hidden");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  return offscreen || hidden;
}

/** Inline timing for one CSS loop (see `.promo-loop` in styles.css). */
function loop(seconds: number, delay = 0): CSSProperties {
  return { animationDuration: `${seconds}s`, animationDelay: `${delay}s` };
}

/* ───────────────────────────── shared pieces ───────────────────────────── */

const EASE_OUT: Transition["ease"] = [0.16, 1, 0.3, 1];

/**
 * The visitor asked for less motion — answered only once hydration is over.
 *
 * The slide is drawn on the server, which cannot know; reading the preference
 * while hydrating would draw a different slide (no shine, no bursts) from the
 * server's HTML. It is the server's answer for that one render, then theirs.
 */
function useStill(): boolean {
  const reduced = Boolean(useReducedMotion());
  return useClientReady() && reduced;
}

/*
  The header floats over the top of the hero and the page's rounded panel
  (with the slide dots) over the bottom, at every width. The content sits in
  the space between, so neither ever covers it.
*/
const FRAME =
  "relative w-full h-full overflow-hidden select-none flex items-center px-4 sm:px-12 pt-[calc(var(--header-h,56px)+0.25rem)] pb-9 sm:pb-14";

const HEADLINE =
  "font-black leading-[1.08] tracking-tight text-[26px] min-[400px]:text-[30px] sm:text-5xl md:text-6xl";

/** A counter that ticks every `ms` while the slide is up (never under reduced motion). */
function useTicker(ms: number, still: boolean, firstAfter = ms): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (still) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => {
      setTick((t) => t + 1);
      interval = setInterval(() => setTick((t) => t + 1), ms);
    }, firstAfter);
    return () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    };
  }, [ms, still, firstAfter]);
  return tick;
}

/*
  The slide on screen when the page arrives is in the server's HTML, so it can
  paint before the Cairo font has arrived — and its headline wraps differently
  in the fallback font (two lines where Cairo takes four on a phone). When the
  font landed, the whole row re-centred: a layout shift of ~0.1 on its own.
  This keeps the row hidden — `visibility`, so nothing around it reflows — until
  the font is in (or 2.5 s have passed), then shows it where it will stay. It
  runs once, from the server's HTML, before the scripts; a slide drawn in the
  browser does not need it (React does not run it) and is never hidden.
*/
const FONT_GATE = `(function(s){var r=s&&s.previousElementSibling,f=document.fonts;if(!r||!f||!f.load)return;var q='900 30px "Cairo Variable"',t=r.textContent||"";try{if(f.check(q,t))return}catch(e){return}r.style.visibility="hidden";var d=0,o=function(){if(!d){d=1;r.style.visibility=""}};f.load(q,t).then(o,o);setTimeout(o,2500)})(document.currentScript)`;

/** Placed right after the row it guards; see FONT_GATE. */
function FontGate() {
  return <script dangerouslySetInnerHTML={{ __html: FONT_GATE }} />;
}

/** Cover `n` of the pool, wrapping; undefined when there is no pool. */
function pick(covers: string[], n: number): string | undefined {
  return covers.length ? covers[((n % covers.length) + covers.length) % covers.length] : undefined;
}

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
      <m.span
        className={`block ${className}`}
        initial={still ? false : { y: "110%" }}
        animate={{ y: 0 }}
        transition={{ duration: 0.7, delay, ease: EASE_OUT }}
      >
        {children}
      </m.span>
    </span>
  );
}

function Kicker({ children, still, tone }: { children: ReactNode; still: boolean; tone: string }) {
  return (
    <m.span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black sm:text-xs ${tone}`}
      initial={still ? false : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
    >
      {children}
    </m.span>
  );
}

function Cta({
  children,
  delay,
  still,
  tone,
}: {
  children: ReactNode;
  delay: number;
  still: boolean;
  tone: string;
}) {
  return (
    <m.span
      className={`relative mt-2.5 inline-flex items-center overflow-hidden rounded-full px-4 py-1.5 text-xs font-black shadow-lg sm:mt-5 sm:px-7 sm:py-3 sm:text-base ${tone}`}
      initial={still ? false : { opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.45, delay, ease: EASE_OUT }}
    >
      {children}
      {!still && (
        /* The shine sweeps with transform (compositor only), not `left` (layout every frame). */
        <span
          aria-hidden="true"
          className="promo-loop promo-shine pointer-events-none absolute inset-y-0 -left-[40%] w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent"
          style={loop(3.3, delay + 0.6)}
        />
      )}
    </m.span>
  );
}

/** A burst of small stars from the centre of its parent. */
function Burst({ delay, still, color }: { delay: number; still: boolean; color: string }) {
  if (still) return null;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2;
        return (
          <m.span
            key={i}
            className="absolute left-1/2 top-1/2 size-1.5 rounded-full sm:size-2"
            style={{ background: color, boxShadow: `0 0 8px ${color}` }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
            animate={{
              x: Math.cos(angle) * 52,
              y: Math.sin(angle) * 52,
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

function CoverImg({ src, label }: { src: string | undefined; label: string }) {
  return src ? (
    <img
      src={src}
      alt=""
      className="h-full w-full object-cover"
      decoding="async"
      draggable={false}
    />
  ) : (
    <span className="grid h-full w-full place-items-center text-2xl font-black text-white/90 sm:text-4xl">
      {label}
    </span>
  );
}

/* ─────────────────────────────── 3 + 1 ─────────────────────────────────── */

const CARD_ROUND_MS = 2600;

/**
 * A soft colour blob drifting on its own loop.
 *
 * The softness is a radial gradient, not `filter: blur()`: a 64px blur on a
 * 300–400px layer that moves every frame was re-filtered on the GPU each frame,
 * the costliest thing on the home page on a phone. The drift is a CSS
 * transform loop (`promo-blob-a/b/c` in styles.css), paused off-screen.
 *
 * While the slide is paused (the page still arriving, or the slide off
 * screen) the blob carries no loop at all, not merely a paused one: a layer
 * with a transform animation, even a paused one, is its own composited
 * texture, and three 34–40rem ones made the page's FIRST frame cost about
 * 200 ms more to draw on a phone. Painted flat they cost nothing. The loop's
 * first keyframe is the resting position, so it starts without a jump.
 */
function Blob({
  className,
  color,
  still,
  path,
  seconds,
}: {
  className: string;
  color: string;
  still: boolean;
  path: "a" | "b" | "c";
  seconds: number;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-full ${still ? "" : `promo-loop promo-blob-${path}`} ${className}`}
      style={{
        background: `radial-gradient(circle closest-side, ${color} 0%, ${color} 30%, transparent 100%)`,
        ...(still ? null : loop(seconds)),
      }}
    />
  );
}

function Buy3Get1Slide({
  repeat,
  covers,
  paused,
  enter,
}: {
  repeat: boolean;
  covers: string[];
  paused: boolean;
  enter: boolean;
}) {
  const reduced = useStill();
  // The first set lands with the entrance; later sets flip in every round.
  const round = useTicker(CARD_ROUND_MS, reduced || paused, 2400);
  /*
    `still` is for what plays once, on arrival. With no entrance the headline,
    the fan and the stamp are drawn where they land, and the first covers
    appear in place when the catalogue brings them, without a flip or a fade.
    The loops follow only the visitor's preference (they are held by `paused`).
  */
  const quiet = !enter && round === 0;
  const still = reduced || quiet;
  const setOf = (i: number) => pick(covers, round * 4 + i);
  const featured = setOf(3);

  return (
    <div className={`${FRAME} bg-[#2a0410] text-white`}>
      {/* Background: the free game's cover, huge and blurred, under a moving colour field. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <AnimatePresence initial={false}>
          {featured && (
            /*
              The fade runs on a plain wrapper and the blur sits on the picture
              inside it. With the blur on the animated element itself the
              compositor re-filtered a full-slide layer every frame of every
              cross-fade; this way the blur is painted once into the wrapper's
              layer and only that layer's opacity animates.
            */
            <m.div
              key={featured}
              className="absolute inset-0"
              initial={quiet ? false : { opacity: 0 }}
              animate={{ opacity: 0.45 }}
              exit={quiet ? undefined : { opacity: 0 }}
              transition={{ duration: 1.2 }}
            >
              <img
                src={featured}
                alt=""
                decoding="async"
                draggable={false}
                className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl"
              />
            </m.div>
          )}
        </AnimatePresence>
        {/* Each gradient blob is 16rem wider than the old 64px-blurred disc (same centre), so the soft edge reaches where the blur's did. */}
        <Blob
          still={reduced || paused}
          seconds={11}
          color="rgb(230 0 18 / 0.7)"
          className="-start-[13rem] -top-[14rem] size-[36rem]"
          path="a"
        />
        <Blob
          still={reduced || paused}
          seconds={13}
          color="rgb(255 45 111 / 0.55)"
          className="-bottom-[16rem] end-[calc(25%-8rem)] size-[40rem]"
          path="b"
        />
        <Blob
          still={reduced || paused}
          seconds={9}
          color="rgb(255 138 0 / 0.45)"
          className="end-[-14rem] top-[calc(25%-8rem)] size-[34rem]"
          path="c"
        />
        {/* Darken toward the text so it always reads. */}
        <div className="absolute inset-0 bg-gradient-to-l from-[#2a0410]/85 via-[#2a0410]/40 to-transparent" />
        {/* Fine diagonal lines for texture. */}
        <div className="absolute inset-0 opacity-[0.07] [background-image:repeating-linear-gradient(135deg,#fff_0_1px,transparent_1px_10px)]" />
      </div>

      <div className="relative z-10 flex w-full items-center justify-between gap-3 sm:gap-10">
        <div className="min-w-0 max-w-[54%] sm:max-w-lg">
          <Kicker still={still} tone="bg-white/20 text-white ring-1 ring-white/25">
            <span className="size-1.5 rounded-full bg-[#FFE135]" />
            {tr("عرض الألعاب")}
          </Kicker>
          <h2 className={`mt-1.5 sm:mt-3 ${HEADLINE}`}>
            <Rise delay={0.15} still={still}>
              {tr("اشترِ")} <span className="text-[1.15em]">3</span> {tr("ألعاب")}
            </Rise>
            <Rise
              delay={0.3}
              still={still}
              className="text-[#FFE135] drop-shadow-[0_3px_0_rgba(90,0,6,0.55)]"
            >
              {tr("والرابعة مجاناً")}
            </Rise>
          </h2>
          <m.p
            className="mt-1 text-[11px] font-semibold text-white/85 sm:mt-3 sm:text-lg"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.6 }}
          >
            {repeat ? tr("أرخص لعبة مجاناً · مع كل 4 ألعاب") : tr("أرخص لعبة في السلة مجاناً")}
          </m.p>
          <Cta delay={0.8} still={still} tone="bg-white text-[#C40010]">
            {tr("تسوّق الألعاب")}
          </Cta>
        </div>

        {/* Four covers in a fan; every round they flip to new games, the fourth free. */}
        <div aria-hidden="true" className="relative flex shrink-0 items-end [perspective:700px]" dir="ltr">
          {[0, 1, 2, 3].map((i) => {
            const free = i === 3;
            const rot = (i - 1.5) * 6;
            const src = setOf(i);
            return (
              <m.div
                key={i}
                className={`relative -ml-3 h-[86px] w-[60px] first:ml-0 sm:-ml-5 sm:h-[168px] sm:w-[116px] md:h-[180px] md:w-[124px] ${
                  free ? "z-10" : ""
                }`}
                style={{ rotate: rot, y: Math.abs(i - 1.5) * 6 }}
                initial={still ? false : { y: -120, opacity: 0, rotate: rot - 25 }}
                animate={{ y: Math.abs(i - 1.5) * 6, opacity: 1, rotate: rot, scale: free ? 1.06 : 1 }}
                transition={{ type: "spring", stiffness: 220, damping: 18, delay: 0.35 + i * 0.18 }}
              >
                <div
                  className={`relative h-full w-full overflow-hidden rounded-lg sm:rounded-xl [transform-style:preserve-3d] ${
                    free
                      ? "bg-[#FFE135] ring-[3px] ring-[#FFE135] shadow-[0_0_30px_rgba(255,225,53,0.75)]"
                      : "bg-white/10 ring-2 ring-white/70 shadow-[0_8px_20px_rgba(0,0,0,0.35)]"
                  }`}
                >
                  <AnimatePresence initial={false} mode="popLayout">
                    <m.div
                      key={`${round}-${src ?? i}`}
                      className="absolute inset-0 [backface-visibility:hidden]"
                      initial={quiet ? false : { rotateY: -90, opacity: 0.4 }}
                      animate={{ rotateY: 0, opacity: 1 }}
                      exit={quiet ? undefined : { rotateY: 90, opacity: 0.4 }}
                      transition={{ duration: 0.45, delay: i * 0.09, ease: EASE_OUT }}
                    >
                      <CoverImg src={src} label={String(i + 1)} />
                    </m.div>
                  </AnimatePresence>
                  {!free && (
                    <span className="absolute bottom-1 left-1 z-10 grid size-4 place-items-center rounded-full bg-black/70 text-[9px] font-black sm:size-6 sm:text-xs">
                      {i + 1}
                    </span>
                  )}
                </div>
              </m.div>
            );
          })}

          {/* The stamp lands on the fourth card, and lands again on every new free game. */}
          <m.span
            key={still ? "stamp" : `stamp-${round}`}
            className="absolute -bottom-2 right-[-6px] z-20 rounded-md border-2 border-white bg-[#FFE135] px-1.5 py-0.5 text-[11px] font-black text-[#9a000c] shadow-[0_6px_14px_rgba(0,0,0,0.35)] sm:-bottom-3 sm:right-[-10px] sm:px-3 sm:py-1 sm:text-xl"
            initial={still ? false : { scale: 2.6, rotate: -28, opacity: 0 }}
            animate={{ scale: 1, rotate: -10, opacity: 1 }}
            transition={{
              type: "spring",
              stiffness: 420,
              damping: 16,
              delay: round === 0 ? 1.85 : 0.5,
            }}
          >
            {tr("مجاناً")}
            <Burst delay={round === 0 ? 1.9 : 0.55} still={still} color="#FFE135" />
          </m.span>
        </div>
      </div>
      {enter ? null : <FontGate />}
    </div>
  );
}

/* ──────────────────────────── banana wheel ─────────────────────────────── */

const WEDGES = 8;
const WEDGE_COLORS = ["#FFE135", "#3b1d7a", "#FFB800", "#E60012"];
const WHEEL_GRADIENT = `conic-gradient(${Array.from({ length: WEDGES }, (_, i) => {
  const c = WEDGE_COLORS[i % WEDGE_COLORS.length];
  return `${c} ${(i * 360) / WEDGES}deg ${((i + 1) * 360) / WEDGES}deg`;
}).join(",")})`;

const SPIN_SECONDS = 2.8;
const HOLD_SECONDS = 1.5;
const FIRST_SPIN_DELAY = 0.55;
/* Landing wedges, one per spin, so each spin stops somewhere new. */
const LANDINGS = [0, 3, 6, 1, 4, 7, 2, 5];

/** The wheel's angle after spin `n`: three more turns, centring that spin's wedge under the pointer. */
function wheelAngle(n: number): number {
  const wedge = LANDINGS[n % LANDINGS.length]!;
  const centre = (wedge + 0.5) * (360 / WEDGES);
  return -(1080 * (n + 1) + centre);
}

function BananaWheelSlide({
  covers,
  paused,
  enter,
}: {
  covers: string[];
  paused: boolean;
  enter: boolean;
}) {
  const reduced = useStill();
  // Spin 0 starts with the slide; each later spin follows the last one's win.
  const spin = useTicker(
    (SPIN_SECONDS + HOLD_SECONDS) * 1000,
    reduced || paused,
    /* With no entrance there is no first spin to wait for: the next follows the hold. */
    (enter ? FIRST_SPIN_DELAY + SPIN_SECONDS + HOLD_SECONDS : HOLD_SECONDS) * 1000,
  );
  /* As on the 3+1 slide: with no entrance, the first spin is drawn landed, its prize out. */
  const quiet = !enter && spin === 0;
  const still = reduced || quiet;
  // New games on the wedges for every spin.
  const wedgeCover = (i: number) => pick(covers, spin * WEDGES + i);
  const prize = wedgeCover(LANDINGS[spin % LANDINGS.length]!);
  const spinDelay = spin === 0 ? FIRST_SPIN_DELAY : 0;

  return (
    <div className={`${FRAME} bg-[#0b0620] text-white`}>
      {/* Background: a night sky, turning light rays behind the wheel, and twinkling lights. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(90%_120%_at_18%_50%,#3b1d7a_0%,#1a0b3d_45%,#0b0620_100%)]" />
        {/* CSS loops (transform / opacity), paused with the slide — see `.promo-loop`. */}
        <div
          className={`absolute left-[18%] top-1/2 size-[900px] -translate-x-1/2 -translate-y-1/2 opacity-30 [background:repeating-conic-gradient(from_0deg,rgba(255,225,53,0.55)_0deg_6deg,transparent_6deg_22deg)] [mask-image:radial-gradient(closest-side,black,transparent)] ${reduced ? "" : "promo-loop promo-rays"}`}
          style={reduced ? undefined : loop(40)}
        />
        {Array.from({ length: 18 }, (_, i) => (
          <span
            key={i}
            className={`absolute size-1 rounded-full bg-[#FFE9A0] shadow-[0_0_6px_#FFE135] ${reduced ? "" : "promo-loop promo-twinkle"}`}
            style={{
              left: `${(i * 53) % 100}%`,
              top: `${(i * 37 + 11) % 100}%`,
              ...(reduced ? null : loop(2 + (i % 4) * 0.6, (i % 6) * 0.4)),
            }}
          />
        ))}
        {/* Darken toward the text so it always reads. */}
        <div className="absolute inset-0 bg-gradient-to-l from-[#0b0620]/80 via-transparent to-transparent" />
      </div>

      <div className="relative z-10 flex w-full items-center justify-between gap-3 sm:gap-10">
        <div className="min-w-0 max-w-[54%] sm:max-w-lg">
          <Kicker still={still} tone="bg-[#FFE135] text-[#1a0b3d]">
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
          <m.p
            className="mt-1 text-[11px] font-semibold text-white/80 sm:mt-3 sm:text-lg"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.6 }}
          >
            {tr("تذاكر العجلة بالموز · كل دورة فرصة للعبة")}
          </m.p>
          <Cta delay={0.8} still={still} tone="bg-[#FFE135] text-[#1a0b3d]">
            {tr("دوّر العجلة")}
          </Cta>
        </div>

        <div aria-hidden="true" className="relative shrink-0">
          {/* Lights around the rim, chasing. */}
          <div className="absolute inset-[-10px] rounded-full sm:inset-[-16px]">
            {Array.from({ length: 16 }, (_, i) => {
              const a = (i / 16) * 360;
              return (
                <span
                  key={i}
                  className={`absolute size-1.5 rounded-full bg-[#FFE135] shadow-[0_0_8px_#FFE135] sm:size-2.5 ${reduced ? "" : "promo-loop promo-blink"}`}
                  style={{
                    left: `${50 + 50 * Math.sin((a * Math.PI) / 180)}%`,
                    top: `${50 - 50 * Math.cos((a * Math.PI) / 180)}%`,
                    transform: "translate(-50%, -50%)",
                    ...(reduced ? null : loop(0.9, (i % 4) * 0.22)),
                  }}
                />
              );
            })}
          </div>

          {/* The pointer ticks while the wheel turns. */}
          <m.div
            key={still ? "pointer" : `pointer-${spin}`}
            className="absolute -top-2 left-1/2 z-20 -translate-x-1/2 origin-top sm:-top-3"
            initial={false}
            animate={still ? undefined : { rotate: [0, -14, 0, -10, 0, -6, 0] }}
            transition={{ duration: SPIN_SECONDS, delay: spinDelay, ease: "easeOut" }}
          >
            <div className="h-0 w-0 border-x-[9px] border-t-[16px] border-x-transparent border-t-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)] sm:border-x-[13px] sm:border-t-[24px]" />
          </m.div>

          <m.div
            className="relative size-[118px] rounded-full border-[3px] border-white shadow-[0_10px_40px_rgba(0,0,0,0.6),0_0_60px_rgba(255,225,53,0.25)] sm:size-[200px] sm:border-[6px] md:size-[220px]"
            style={{ background: WHEEL_GRADIENT }}
            initial={still ? false : { rotate: 0 }}
            animate={{ rotate: wheelAngle(spin) }}
            transition={{ duration: SPIN_SECONDS, delay: spinDelay, ease: [0.12, 0.75, 0.2, 1] }}
          >
            {/* A game cover on every wedge; a new set each spin. */}
            {Array.from({ length: WEDGES }, (_, i) => {
              const angle = (i + 0.5) * (360 / WEDGES);
              const src = wedgeCover(i);
              return (
                <span
                  key={i}
                  className="absolute left-1/2 top-1/2 size-[22px] overflow-hidden rounded-md bg-white/20 ring-2 ring-white/80 sm:size-[40px] sm:rounded-lg"
                  style={{
                    transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-140%) rotate(${-angle}deg)`,
                  }}
                >
                  <AnimatePresence initial={false}>
                    {src ? (
                      <m.img
                        key={src}
                        src={src}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                        draggable={false}
                        initial={quiet ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={quiet ? undefined : { opacity: 0 }}
                        transition={{ duration: 0.35 }}
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-[#FFE135]">
                        <BananaIcon className="size-3 sm:size-5" />
                      </span>
                    )}
                  </AnimatePresence>
                </span>
              );
            })}
            <span className="absolute inset-0 m-auto grid size-8 place-items-center rounded-full bg-white text-[#E0A800] shadow-md sm:size-14">
              <BananaIcon className="size-5 sm:size-8" />
            </span>
          </m.div>

          {/* The win: this spin's game pops out with its tag. */}
          <AnimatePresence>
            <m.div
              key={still ? "win" : `win-${spin}`}
              className="absolute -left-1 top-[58%] z-30 -translate-y-1/2 sm:-left-6"
              initial={still ? false : { scale: 0, opacity: 0, rotate: -20 }}
              animate={{ scale: 1, opacity: 1, rotate: -8 }}
              exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.25 } }}
              transition={{
                type: "spring",
                stiffness: 300,
                damping: 14,
                delay: still ? 0 : spinDelay + SPIN_SECONDS,
              }}
            >
              <div className="relative h-[62px] w-[44px] overflow-hidden rounded-lg bg-white/20 ring-[3px] ring-[#FFE135] shadow-[0_0_30px_rgba(255,225,53,0.8)] sm:h-[110px] sm:w-[78px] sm:rounded-xl">
                <CoverImg src={prize} label="🎮" />
              </div>
              <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#E60012] px-1.5 py-0.5 text-[9px] font-black text-white shadow sm:-bottom-3 sm:px-3 sm:text-sm">
                {tr("ربحت!")}
              </span>
              <Burst delay={spinDelay + SPIN_SECONDS + 0.05} still={still} color="#FFE135" />
            </m.div>
          </AnimatePresence>
        </div>
      </div>
      {enter ? null : <FontGate />}
    </div>
  );
}
