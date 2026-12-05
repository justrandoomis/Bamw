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
 * more — or straight away, the first time the visitor touches, clicks, types or
 * scrolls, because then they are looking. Once per page load: a screen opened
 * later inside the app finds the page long settled and moves from the start.
 *
 * False on the server and while hydrating (React renders with the server's
 * answer there), so the server's HTML and the browser's first render agree.
 */
export const SETTLE_AFTER_LOAD_MS = 3000;

const INTERACTIONS = ["pointerdown", "touchstart", "keydown", "wheel", "scroll"] as const;

let settled = false;
let armed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function settle(): void {
  if (settled) return;
  settled = true;
  if (timer !== undefined) clearTimeout(timer);
  window.removeEventListener("load", onLoad);
  for (const type of INTERACTIONS) window.removeEventListener(type, settle, true);
  for (const listener of [...listeners]) listener();
}

function onLoad(): void {
  timer = setTimeout(settle, SETTLE_AFTER_LOAD_MS);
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
