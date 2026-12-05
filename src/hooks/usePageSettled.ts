import { useSyncExternalStore } from "react";

/**
 * True once the page has finished arriving — and from then on, for the rest
 * of the visit.
 *
 * The home hero and the category banner move on their own: cards flip, colour
 * fields drift, a wheel spins, a photograph slides across every few seconds.
 * Started the moment they were drawn, all of that ran while the page was
 * still loading, so the first screen kept changing for seconds after it had
 * appeared — Google's Speed Index for the home page was 5.4 s against a first
 * paint of 1.1 s, and each flip was more work for a phone already busy with
 * the page's scripts and pictures. They now hold their first frame until the
 * page has settled, and then move exactly as before.
 *
 * Settled means: the window's `load` event, then {@link SETTLE_AFTER_LOAD_MS}
 * in which nothing more has arrived over the network — or straight away, the
 * first time the visitor touches, clicks, types or scrolls, because then they
 * are looking. Once per page load: a screen opened later inside the app finds
 * the page long settled and moves from the start.
 *
 * «Nothing more has arrived» because `load` no longer means much: the page's
 * scripts now start after its main picture is drawn (src/lib/hero-first.ts),
 * so `load` fires before them, and the catalogue, the rails' covers and the
 * shelf's pictures keep landing for seconds after. Counting three seconds from
 * `load` started the hero moving while those were still filling in (Google's
 * Speed Index for the home page went from 3.8 s to 5.3 s). Each finished
 * download now restarts the count, up to {@link SETTLE_CAP_MS} after `load`.
 *
 * False on the server and while hydrating (React renders with the server's
 * answer there), so the server's HTML and the browser's first render agree.
 */
export const SETTLE_AFTER_LOAD_MS = 3000;
/** The latest the page settles after `load`, however busy its network stays. */
export const SETTLE_CAP_MS = 12_000;

/*
  Not `scroll`: the page scrolls itself as it opens (the router putting the
  visitor back where they were), which settled it at once and started the
  hero moving in the middle of Google's test. A visitor's own scrolling starts
  with one of these: a finger (`touchstart`), the wheel, a key, or a press on
  the scroll bar (`pointerdown`).
*/
const INTERACTIONS = ["pointerdown", "touchstart", "keydown", "wheel"] as const;

let settled = false;
let armed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let cap: ReturnType<typeof setTimeout> | undefined;
let downloads: PerformanceObserver | undefined;
const listeners = new Set<() => void>();

function settle(): void {
  if (settled) return;
  settled = true;
  if (timer !== undefined) clearTimeout(timer);
  if (cap !== undefined) clearTimeout(cap);
  downloads?.disconnect();
  window.removeEventListener("load", onLoad);
  for (const type of INTERACTIONS) window.removeEventListener(type, settle, true);
  for (const listener of [...listeners]) listener();
}

/** Starts (or restarts) the quiet count. */
function countQuiet(): void {
  if (settled) return;
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(settle, SETTLE_AFTER_LOAD_MS);
}

function onLoad(): void {
  countQuiet();
  cap = setTimeout(settle, SETTLE_CAP_MS);
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes("resource")) {
      downloads = new PerformanceObserver(countQuiet);
      downloads.observe({ type: "resource" });
    }
  } catch {
    // No observer: the count runs from `load` alone, as before.
  }
}

function arm(): void {
  if (armed || settled || typeof window === "undefined") return;
  armed = true;
  if (document.readyState === "complete") onLoad();
  else window.addEventListener("load", onLoad, { once: true });
  for (const type of INTERACTIONS) {
    window.addEventListener(type, settle, { capture: true, passive: true });
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  arm();
  return () => listeners.delete(listener);
}

export function usePageSettled(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => settled,
    () => false,
  );
}

/** Whether the page had already settled — for a decision taken once, at mount. */
export function pageHasSettled(): boolean {
  return settled;
}
