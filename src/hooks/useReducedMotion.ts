import { useSyncExternalStore } from "react";
import { useSettingsStore } from "@/store/useSettingsStore";

const query = "(prefers-reduced-motion: reduce)";
let media: MediaQueryList | undefined;
let mediaFactory: typeof window.matchMedia | undefined;
function devicePreference() {
  if (typeof window === "undefined") return;
  if (mediaFactory !== window.matchMedia) {
    mediaFactory = window.matchMedia;
    media = window.matchMedia?.(query);
  }
  return media;
}

/** The in-store switch and the device preference can independently request less motion. */
export function prefersReducedMotion() {
  return useSettingsStore.getState().liteMotion || Boolean(devicePreference()?.matches);
}

function subscribe(notify: () => void) {
  const preference = devicePreference();
  preference?.addEventListener?.("change", notify);
  const unsubscribe = useSettingsStore.subscribe(notify);
  return () => {
    preference?.removeEventListener?.("change", notify);
    unsubscribe();
  };
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
