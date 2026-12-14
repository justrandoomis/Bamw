/**
 * The chat's small animations, run by the browser's own animation engine.
 *
 * A bubble that arrives, the assistant's reply appearing, the typing dots:
 * each is one Web Animation on `transform` and `opacity` only, which a phone
 * runs on its compositor — off the main thread that React and the network
 * share. They used to be `motion` components: one JavaScript-driven animation
 * per bubble (every bubble of a thread animated in on every open), one per
 * word of the assistant's reply with a `blur()` filter each, and three
 * endless JavaScript loops for the typing dots.
 *
 * Every helper does nothing when the visitor asks for reduced motion, or when
 * the browser has no Web Animations (the element simply appears).
 */

/** A soft spring (about 0.5 s, a 3 % overshoot), as a CSS `linear()` curve. */
const SPRING_CURVE =
  "linear(0, 0.042, 0.144, 0.274, 0.413, 0.547, 0.666, 0.767, 0.849, 0.912, 0.958, 0.991, 1.012, 1.024, 1.03, 1.032, 1.03, 1.027, 1.022, 1.018, 1.014, 1.01, 1.007, 1.004, 1.003, 1)";
/** For browsers without `linear()`: quick out, gentle in. */
const SPRING_FALLBACK = "cubic-bezier(0.2, 0.9, 0.25, 1)";

let springEasing: string | null = null;
export function spring(): string {
  if (springEasing) return springEasing;
  springEasing =
    typeof CSS !== "undefined" && CSS.supports?.("animation-timing-function", "linear(0, 1)")
      ? SPRING_CURVE
      : SPRING_FALLBACK;
  return springEasing;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function canAnimate(el: Element | null): el is HTMLElement {
  return Boolean(el && typeof (el as HTMLElement).animate === "function");
}

/**
 * A message that has just arrived: up from below and in, growing from the
 * corner of its own side. Reduced motion: a short fade.
 */
export function animateBubbleIn(el: HTMLElement | null, mine: boolean): void {
  if (!canAnimate(el)) return;
  if (prefersReducedMotion()) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "linear" });
    return;
  }
  el.style.transformOrigin = mine ? "bottom right" : "bottom left";
  el.animate(
    [
      { transform: "translate3d(0, 10px, 0) scale(0.96)" },
      { transform: "translate3d(0, 0, 0) scale(1)" },
    ],
    { duration: 480, easing: spring() },
  );
  // Opacity on a straight curve of its own, so the overshoot never shows as a flicker.
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
}

/**
 * The assistant's reply, revealed. One fade for the whole text, after the
 * bubble has started to move — no per-word animations and no blur filter.
 */
export function revealText(el: HTMLElement | null): void {
  if (!canAnimate(el) || prefersReducedMotion()) return;
  el.animate(
    [
      { opacity: 0, transform: "translate3d(0, 3px, 0)" },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
    { duration: 360, delay: 90, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "backwards" },
  );
}

/** One of the three typing dots: an endless bob, a third of a beat after the last. */
export function bobDot(el: HTMLElement | null, index: number): Animation | null {
  if (!canAnimate(el)) return null;
  if (prefersReducedMotion()) {
    return el.animate([{ opacity: 0.35 }, { opacity: 1 }, { opacity: 0.35 }], {
      duration: 1200,
      delay: index * 200,
      iterations: Infinity,
    });
  }
  return el.animate(
    [
      { transform: "translate3d(0, 0, 0)", opacity: 0.45 },
      { transform: "translate3d(0, -4px, 0)", opacity: 1, offset: 0.3 },
      { transform: "translate3d(0, 0, 0)", opacity: 0.45, offset: 0.6 },
      { transform: "translate3d(0, 0, 0)", opacity: 0.45 },
    ],
    { duration: 1050, delay: index * 150, iterations: Infinity, easing: "ease-in-out" },
  );
}

/**
 * Springs for the sheets and modals, shared so they all move alike:
 * quick, settled, no wobble on a slow phone.
 */
export const SHEET_SPRING = { type: "spring", stiffness: 420, damping: 40, mass: 0.9 } as const;
export const POP_SPRING = { type: "spring", stiffness: 520, damping: 34, mass: 0.7 } as const;
export const FADE = { duration: 0.16, ease: "easeOut" } as const;
