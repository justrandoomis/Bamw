import { useCallback, useEffect, useRef, useState } from "react";

/** The other side is taken to have stopped after this long without a word of it. */
export const TYPING_EXPIRES_MS = 7_000;
/** While keys are being pressed, «يكتب» is said again this often. */
export const TYPING_REPEAT_MS = 3_000;
/** A pause this long is the end of the typing. */
export const TYPING_STOP_AFTER_MS = 2_500;

/**
 * Telling the other side that this one is typing.
 *
 * It used to be said once, at the first key: the far side forgets a typer
 * after a few seconds (it has to, a lost "stopped" would otherwise leave the
 * dots on for good), so anyone writing for longer than that vanished in the
 * middle of their sentence. It is repeated while keys are pressed, and taken
 * back after a pause, on sending, and on leaving.
 */
export function createTypingBeacon(send: (threadId: string, typing: boolean) => void) {
  let thread: string | null = null;
  let saidAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const was = thread;
    thread = null;
    if (was) send(was, false);
  };

  const key = (threadId: string) => {
    if (thread && thread !== threadId) stop();
    const now = Date.now();
    if (!thread || now - saidAt >= TYPING_REPEAT_MS) {
      thread = threadId;
      saidAt = now;
      send(threadId, true);
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(stop, TYPING_STOP_AFTER_MS);
  };

  return { key, stop };
}

/**
 * Whether the other side is typing, with an expiry of its own: one lost
 * "stopped typing" (a tunnel, a closed tab) must not leave the dots on.
 */
export function usePeerTyping(): [boolean, (typing: boolean) => void] {
  const [typing, setTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const note = useCallback((now: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = now
      ? setTimeout(() => {
          timer.current = null;
          setTyping(false);
        }, TYPING_EXPIRES_MS)
      : null;
    setTyping(now);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return [typing, note];
}
