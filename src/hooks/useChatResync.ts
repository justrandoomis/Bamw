import { useEffect, useRef, useState } from "react";

/** How long the stream may be down before the member is told. */
export const RECONNECTING_HINT_AFTER_MS = 5_000;
/** The slow re-read while the stream is down. Not faster: the shop's D1 reads are metered. */
export const DOWN_POLL_MS = 20_000;
/** A tab hidden for less than this has missed nothing worth a request. */
const HIDDEN_LONG_ENOUGH_MS = 2_000;

/**
 * Keeps an open conversation whole when the live stream cannot.
 *
 * The stream has no replay, so anything sent while it was down — the phone
 * locked, the tab in the background, a train through a tunnel — was simply
 * never shown. This re-reads the newest page:
 *
 * - when the member comes back to the tab (or the page is restored from the
 *   back-forward cache),
 * - every {@link DOWN_POLL_MS} while the stream is down, and only while the tab
 *   is visible — a hidden tab never polls,
 *
 * and says «جاري إعادة الاتصال…» once the stream has been down for
 * {@link RECONNECTING_HINT_AFTER_MS}. The reconnection itself also re-reads,
 * through `useChatRealtime`'s `onReconnected`.
 */
export function useChatResync({
  threadId,
  isConnected,
  resync,
}: {
  threadId: string | null | undefined;
  isConnected: boolean;
  resync: () => void | Promise<void>;
}): { showReconnecting: boolean } {
  const resyncRef = useRef(resync);
  useEffect(() => {
    resyncRef.current = resync;
  });

  const [downLong, setDownLong] = useState(false);
  useEffect(() => {
    if (!threadId || isConnected) {
      setDownLong(false);
      return;
    }
    const timer = window.setTimeout(() => setDownLong(true), RECONNECTING_HINT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [threadId, isConnected]);

  useEffect(() => {
    if (!threadId) return;
    let hiddenAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt && Date.now() - hiddenAt >= HIDDEN_LONG_ENOUGH_MS) void resyncRef.current();
      hiddenAt = 0;
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void resyncRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [threadId]);

  useEffect(() => {
    if (!threadId || isConnected) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void resyncRef.current();
    }, DOWN_POLL_MS);
    return () => window.clearInterval(timer);
  }, [threadId, isConnected]);

  return { showReconnecting: Boolean(threadId) && downLong };
}
