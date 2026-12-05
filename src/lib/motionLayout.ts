import { useEffect, useSyncExternalStore } from "react";

/*
  Layout animations, loaded when something first needs them.

  The page starts with the smaller half of motion's engine (motion-features:
  animations, exits, hover, tap, in-view). Google's phone test of the home
  page (2026-12-05) found 21 KiB of the 26 KiB engine chunk unused: the layout
  half — `layoutId`, `layout`, drag — which nothing on a first screen uses,
  and whose measuring of the page on first paint was flagged as forced reflow.

  Every user of a layout prop asks for it here first:
  - the tab bar's sliding piece (`layoutId="nav-pill"`), at the first touch;
  - the notification cards (`layout`), when the first one shows;
  - the cart's lines (`layout`), when the cart opens.
  Once it has arrived, the root LazyMotion (routes/__root) hands motion the
  whole engine, and every `m.*` element from then on can animate its layout.
  An element drawn before that simply moves without the glide, once.
*/
type Features = typeof import("../motion-features-max").default;

let loaded: Features | null = null;
let loading: Promise<Features> | undefined;
const listeners = new Set<() => void>();

/** Starts (once) fetching the layout half of the engine. */
export function loadLayoutMotion(): Promise<Features> {
  return (loading ??= import("../motion-features-max").then((mod) => {
    loaded = mod.default;
    for (const listener of [...listeners]) listener();
    return mod.default;
  }));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The whole engine once it has arrived, else null. For the root LazyMotion. */
export function useLayoutMotionFeatures(): Features | null {
  return useSyncExternalStore(
    subscribe,
    () => loaded,
    () => null,
  );
}

/** For a component that uses `layout` / `layoutId`: asks for the engine when `wanted`. */
export function useLayoutMotion(wanted = true): void {
  useEffect(() => {
    if (wanted) void loadLayoutMotion();
  }, [wanted]);
}

export function resetLayoutMotionForTests(): void {
  loaded = null;
  loading = undefined;
}
