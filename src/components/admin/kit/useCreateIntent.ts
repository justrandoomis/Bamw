import { useEffect, useRef } from "react";

/** Fired by the top bar's «إضافة» menu. `detail.tab` is the screen it opened. */
export const CREATE_EVENT = "admin:create";

function clearParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("new")) return;
  url.searchParams.delete("new");
  window.history.replaceState(window.history.state, "", url);
}

/**
 * «إضافة › كود خصم» opens the coupons screen with `new=1` in the address.
 * A screen that has a «new» form calls this with the function that opens it:
 *
 *   useCreateIntent(() => setCreating(true), ["coupons"]);
 *
 * It runs once when the screen opens from the menu (and clears `new=1`, so a
 * refresh does not open the form again), and again if the menu is used while
 * the screen is already open.
 */
export function useCreateIntent(onCreate: () => void, tabs: string[]) {
  const callback = useRef(onCreate);
  useEffect(() => {
    callback.current = onCreate;
  });
  const key = tabs.join(",");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const owns = (tab: string | null) => !!tab && key.split(",").includes(tab);
    const params = new URLSearchParams(window.location.search);
    if (params.get("new") === "1" && owns(params.get("tab"))) {
      clearParam();
      callback.current();
    }
    const onEvent = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: string }>).detail?.tab ?? null;
      if (!owns(tab)) return;
      clearParam();
      callback.current();
    };
    window.addEventListener(CREATE_EVENT, onEvent);
    return () => window.removeEventListener(CREATE_EVENT, onEvent);
  }, [key]);
}
