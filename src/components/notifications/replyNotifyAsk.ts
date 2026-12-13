/**
 * When the chat asks «كيف نخبرك عند الرد؟», and when it stops asking.
 *
 * The card itself (`ReplyNotifyCard.tsx`) is loaded lazily; this is the small
 * part the chat carries with it: the decision to mount it.
 *
 * ## After the first message, never on load
 *
 * A permission prompt on page load is the textbook way to be refused — the
 * member has no idea yet why the shop wants to notify them, and browsers now
 * auto-block sites whose prompts are dismissed. The moment the question
 * answers itself is right after the member has asked support something: they
 * are now waiting for a reply. So the card appears only once a message the
 * member was watching go out ("sending") comes back confirmed — history that
 * loaded with the page never counts.
 *
 * ## Asked once
 *
 * «لاحقاً» is remembered on this device for `ASK_AGAIN_AFTER_DAYS`, and a
 * channel that has been turned on hides it for good.
 */
import { useEffect, useRef, useState } from "react";

export const REPLY_NOTIFY_ASK_KEY = "banana:reply-notify-ask";
export const ASK_AGAIN_AFTER_DAYS = 14;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function storage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Whether «لاحقاً» was pressed recently enough that the card stays away. */
export function askSnoozed(store: StorageLike | null = storage(), now = Date.now()): boolean {
  if (!store) return false;
  try {
    const raw = JSON.parse(store.getItem(REPLY_NOTIFY_ASK_KEY) ?? "null") as {
      dismissedAt?: number;
      done?: boolean;
    } | null;
    if (!raw) return false;
    if (raw.done) return true;
    const at = Number(raw.dismissedAt ?? 0);
    return at > 0 && now - at < ASK_AGAIN_AFTER_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/** «لاحقاً»: not again for a while on this device. */
export function snoozeAsk(store: StorageLike | null = storage(), now = Date.now()): void {
  try {
    store?.setItem(REPLY_NOTIFY_ASK_KEY, JSON.stringify({ dismissedAt: now }));
  } catch {
    /* Private mode: the card simply may ask again next visit. */
  }
}

/** A channel was turned on from the card: never ask on this device again. */
export function finishAsk(store: StorageLike | null = storage()): void {
  try {
    store?.setItem(REPLY_NOTIFY_ASK_KEY, JSON.stringify({ done: true }));
  } catch {
    /* As above. */
  }
}

interface SentShape {
  id: string;
  clientMessageId?: string | undefined;
  sender: string;
  status?: string | undefined;
}

/**
 * True once a message the member sent in this view has been confirmed.
 *
 * Tracks the keys it saw as `sending`, and turns true when one of them is no
 * longer sending and did not fail. Messages that arrive already `sent` —
 * the history the thread opened with — are never seen sending, so they never
 * count. Resets when the conversation changes.
 *
 * The live echo often beats the send's own reply and swaps the sending bubble
 * for the stored row under its server id, without the client id. So while a
 * send is being watched, a confirmed member message the view had not seen
 * before also counts: it can only be the one that just went out.
 */
export function useMemberJustSent(
  messages: readonly SentShape[],
  threadId: string | undefined,
): boolean {
  const watching = useRef(new Set<string>());
  const confirmed = useRef(new Set<string>());
  const [sent, setSent] = useState(false);
  const [forThread, setForThread] = useState(threadId);

  if (forThread !== threadId) {
    // Adjusting state during render, React's recommended way to reset on a prop change.
    setForThread(threadId);
    setSent(false);
  }

  useEffect(() => {
    watching.current = new Set();
    confirmed.current = new Set();
  }, [threadId]);

  useEffect(() => {
    if (sent) return;
    const wasWatching = watching.current.size > 0;
    let gone = false;
    for (const message of messages) {
      if (message.sender !== "user") continue;
      const key = message.clientMessageId || message.id;
      if (message.status === "sending") {
        watching.current.add(key);
        continue;
      }
      if (message.status === "failed") continue;
      if (watching.current.has(key) || (wasWatching && !confirmed.current.has(key))) gone = true;
      confirmed.current.add(key);
    }
    if (gone) setSent(true);
  }, [messages, sent]);

  return sent;
}
