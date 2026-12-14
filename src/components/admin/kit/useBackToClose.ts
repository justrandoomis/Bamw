import { useEffect, useRef } from "react";

/*
  The admin's history: what the phone's back button (or Android's back
  gesture) does inside the admin.

  1. Layers — a sheet, a dialog, «المزيد», an open chat on a phone. Opening
     one pushes a history entry with the same address; «back» pops it and
     closes the layer. Closing it any other way (Esc, the X, the dim area)
     takes that entry off again, so history stays as it was. Layers stack:
     back closes only the top one.
  2. Screens — moving from one admin screen to another pushes an entry
     (`pushAdminUrl`), so back returns to the previous screen instead of
     leaving the admin. A screen that is opened from inside a layer takes
     over the layer's entry rather than stacking a second one.

  One `popstate` listener serves both, in that order: a pop this file caused
  itself is ignored, then the top layer closes, and only when no layer was
  open do the screen listeners (`useAdminPopState`) hear it.
*/
type Layer = { id: number; close: () => void };
const stack: Layer[] = [];
/** Pops this file started itself, each with the address to keep. */
const ownPops: string[] = [];
const screenListeners = new Set<() => void>();
let listening = false;
let nextId = 1;

function onPop() {
  if (ownPops.length > 0) {
    /*
      A layer can change the address while it is open (a screen picked from
      «المزيد» with the layer's entry already taken over is the usual case);
      popping its entry would bring the old address back, so the address it
      had is put back on top.
    */
    const keep = ownPops.shift()!;
    if (window.location.href !== keep) {
      window.history.replaceState(window.history.state, "", keep);
    }
    return;
  }
  const top = stack.pop();
  if (top) {
    top.close();
    return;
  }
  screenListeners.forEach((listener) => listener());
}

function listen() {
  if (listening || typeof window === "undefined") return;
  window.addEventListener("popstate", onPop);
  listening = true;
}

/**
 * Back closes this layer while `open`. Use it for any overlay the kit's
 * `Sheet`, `ConfirmDialog` and the shell's «المزيد» do not already cover —
 * e.g. the inbox's open conversation on a phone:
 *
 *   useBackToClose(isPhone && selectedThreadId !== null, () => setSelectedThreadId(null));
 */
export function useBackToClose(open: boolean, onClose: () => void, enabled = true) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open || !enabled || typeof window === "undefined") return;
    listen();
    const layer: Layer = { id: nextId++, close: () => closeRef.current() };
    stack.push(layer);
    try {
      window.history.pushState({ ...(window.history.state ?? {}), adminLayer: layer.id }, "");
    } catch {
      /* history unavailable (sandboxed frame): Esc and the X still close */
    }
    return () => {
      const index = stack.indexOf(layer);
      if (index === -1) return; // closed by «back»: its entry is already gone
      stack.splice(index, 1);
      if (window.history.state?.adminLayer === layer.id) {
        ownPops.push(window.location.href);
        window.history.back();
      }
    };
  }, [open, enabled]);
}

/**
 * Moves the admin to another screen's address as a new history entry, so
 * «back» comes back here. If a layer's entry is on top (the screen was picked
 * from inside «المزيد» or a sheet), it takes that entry over instead.
 */
export function pushAdminUrl(url: URL) {
  if (typeof window === "undefined") return;
  listen();
  const state = (window.history.state ?? {}) as Record<string, unknown>;
  if (state.adminLayer !== undefined) {
    const { adminLayer: _layer, ...rest } = state;
    void _layer;
    window.history.replaceState(rest, "", url);
    return;
  }
  /* Keep the router's own bookkeeping (index and key) moving forward. */
  const key = Math.random().toString(36).slice(2, 10);
  const index = typeof state.__TSR_index === "number" ? state.__TSR_index + 1 : undefined;
  window.history.pushState(
    { ...state, ...(index !== undefined ? { __TSR_index: index } : {}), key, __TSR_key: key },
    "",
    url,
  );
}

/** Runs when «back»/«forward» lands on another admin screen (no layer was open). */
export function useAdminPopState(onPop: () => void) {
  const ref = useRef(onPop);
  useEffect(() => {
    ref.current = onPop;
  });
  useEffect(() => {
    listen();
    const listener = () => ref.current();
    screenListeners.add(listener);
    return () => {
      screenListeners.delete(listener);
    };
  }, []);
}
