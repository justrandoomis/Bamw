import { useSyncExternalStore } from "react";

/** The kit's two breakpoints, matching Tailwind's `md` and `lg`. */
export const MEDIA_TABLE = "(min-width: 768px)";
export const MEDIA_DESK = "(min-width: 1024px)";

const canMatch = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

/**
 * Whether a media query matches, kept live. Reads synchronously on the first
 * client render (the admin renders on the client only), so a phone never
 * paints the desktop table first. On the server — and in a test without
 * `matchMedia` — it answers `fallback`.
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (!canMatch()) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => (canMatch() ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}

/** md and up: tables, side drawers. */
export const useIsTableWidth = () => useMediaQuery(MEDIA_TABLE);
/** lg and up: the sidebar instead of the bottom bar. */
export const useIsDesk = () => useMediaQuery(MEDIA_DESK);
