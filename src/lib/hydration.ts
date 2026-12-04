import { useSyncExternalStore } from "react";

/**
 * False while this component is being hydrated from the server's HTML, true
 * on every other render.
 *
 * A component's first render in the browser must draw what the server drew,
 * or React throws the server's page away and draws it all again — the slowest
 * possible start — or, for an attribute, silently keeps the server's value
 * (a heart drawn empty that is really full). The server cannot read the
 * device's storage, so state kept there starts from the server's defaults
 * while hydrating and is read from storage right after.
 *
 * `useSyncExternalStore` is how React itself tells the two apart: it renders
 * with the server snapshot while hydrating — including a part of the page
 * that hydrates later than the rest — and with the client snapshot otherwise,
 * re-rendering straight away if they differ. A component mounted by a later
 * navigation never sees `false`.
 */
const subscribe = () => () => {};

export function useClientReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
