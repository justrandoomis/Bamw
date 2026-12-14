import { useCallback, useEffect, useRef, useState } from "react";
import type { Thread } from "@/lib/types";
import { waitsForAdmin } from "./inboxModel";

const SOUND_KEY = "bn-admin-inbox-sound";
const FRESH_FOR_MS = 90_000;
const BEEP_GAP_MS = 8_000;
const TITLE_PREFIX = /^\(\d+\)\s/;

const readSound = () => {
  try {
    return window.localStorage.getItem(SOUND_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * New-message awareness while the inbox is open, without spamming.
 *
 * - A conversation the customer wrote in since the last poll is "fresh" for a
 *   minute and a half (the list tints it), or until the admin opens it.
 * - A short two-note chime, only if the admin switched it on, at most once
 *   every eight seconds, and never for the conversation already on screen.
 * - While the tab is in the background its title starts with the number of
 *   conversations waiting, «(3) …», and goes back the moment it is visible.
 */
export function useInboxAlerts(
  threads: readonly Thread[],
  openThreadId: string | null,
  /** False while the first list is loading: an empty list then is not "nobody". */
  ready = true,
) {
  const [soundOn, setSoundOnState] = useState(false);
  const [fresh, setFresh] = useState<ReadonlyMap<string, number>>(() => new Map());
  const seen = useRef<Map<string, string> | null>(null);
  const lastBeep = useRef(0);
  const audio = useRef<AudioContext | null>(null);
  const openRef = useRef(openThreadId);
  openRef.current = openThreadId;

  useEffect(() => setSoundOnState(readSound()), []);

  const ensureAudio = useCallback(() => {
    if (typeof window === "undefined") return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audio.current) audio.current = new Ctor();
    if (audio.current.state === "suspended") void audio.current.resume();
    return audio.current;
  }, []);

  const chime = useCallback(() => {
    const ctx = ensureAudio();
    if (!ctx) return;
    const start = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = start + i * 0.12;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }, [ensureAudio]);

  const setSoundOn = useCallback(
    (on: boolean) => {
      setSoundOnState(on);
      try {
        window.localStorage.setItem(SOUND_KEY, on ? "1" : "0");
      } catch {
        /* private mode: the switch still works for this visit */
      }
      // The click is the user gesture a browser wants before it plays anything.
      if (on) chime();
    },
    [chime],
  );

  // Who wrote since the last poll?
  useEffect(() => {
    if (!ready) return;
    const previous = seen.current;
    const next = new Map<string, string>();
    for (const t of threads) next.set(t.id, t.lastUserMessageAt || "");
    seen.current = next;
    if (!previous) return; // the first load is not news

    const now = Date.now();
    const arrived: string[] = [];
    for (const t of threads) {
      const before = previous.get(t.id);
      const after = t.lastUserMessageAt || "";
      const isNew = before === undefined ? waitsForAdmin(t) : Boolean(after) && after > before;
      if (isNew) arrived.push(t.id);
    }
    if (!arrived.length) return;

    setFresh((current) => {
      const copy = new Map(current);
      for (const id of arrived) copy.set(id, now);
      return copy;
    });

    const visible = typeof document !== "undefined" && document.visibilityState === "visible";
    const onlyTheOpenOne = arrived.every((id) => id === openRef.current) && visible;
    if (soundOn && !onlyTheOpenOne && now - lastBeep.current > BEEP_GAP_MS) {
      lastBeep.current = now;
      chime();
    }
  }, [threads, soundOn, chime, ready]);

  // Opening a conversation is reading it.
  useEffect(() => {
    if (!openThreadId) return;
    setFresh((current) => {
      if (!current.has(openThreadId)) return current;
      const copy = new Map(current);
      copy.delete(openThreadId);
      return copy;
    });
  }, [openThreadId]);

  // Forget old highlights.
  useEffect(() => {
    if (!fresh.size) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setFresh((current) => {
        const copy = new Map([...current].filter(([, at]) => now - at < FRESH_FOR_MS));
        return copy.size === current.size ? current : copy;
      });
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  // The tab title counts what is waiting while the admin is elsewhere.
  const waitingCount = threads.reduce((n, t) => n + (waitsForAdmin(t) ? 1 : 0), 0);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const apply = () => {
      const base = document.title.replace(TITLE_PREFIX, "");
      document.title =
        document.visibilityState === "hidden" && waitingCount > 0
          ? `(${waitingCount}) ${base}`
          : base;
    };
    apply();
    document.addEventListener("visibilitychange", apply);
    return () => {
      document.removeEventListener("visibilitychange", apply);
      document.title = document.title.replace(TITLE_PREFIX, "");
    };
  }, [waitingCount]);

  useEffect(
    () => () => {
      void audio.current?.close().catch(() => undefined);
    },
    [],
  );

  return { fresh, soundOn, setSoundOn };
}
