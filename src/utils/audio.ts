import { useSettingsStore } from "../store/useSettingsStore";
import { UI_SOUND_MAP } from "../config/publicAssets";

/* ---------------------------------------------------------------------------
 * Share a context and decoded samples. Only fetch sounds on demand. A short
 * local cue covers a cold sample or a browser without a WebM decoder.
 * ------------------------------------------------------------------------- */

export type SoundName =
  | "bumper_end"
  | "confirm"
  | "action"
  | "home"
  | "hover"
  | "hover_s"
  | "klick"
  | "click"
  | "select"
  | "button"
  | "switch_click"
  | "loading"
  | "load"
  | "nock"
  | "back"
  | "close"
  | "hide_modal"
  | "turn_off"
  | "toggle_off"
  | "turn_on"
  | "toggle_on"
  | "complete_task"
  | "user"
  | "profile"
  | "settings"
  | "Settings"
  | "news"
  | "News"
  | "album"
  | "Album"
  | "message_toast"
  | "08. Message Toast"
  | "toast"
  | "message"
  | "receive_message"
  | "typing"
  | "21. Typing"
  | "type"
  | "error"
  | "Error"
  | "fail"
  | "alert"
  | "send_message"
  | (string & {});

/*
  Read through the import every time, never copied when this file runs.

  The browser build splits code into chunks that import one another in
  circles, and which file runs first inside a circle moves with unrelated
  changes. When config/publicAssets ran after this file, a copy taken here
  was `undefined` for good: on the live site (e10f4b8) the first touch threw
  «Cannot convert undefined or null to object» and no UI sound ever loaded.
  An import read at call time is always the finished value.
*/
const soundMap = (): Record<string, string> => UI_SOUND_MAP;

// Singletons & Memory Caches
let audioContext: AudioContext | null = null;
const audioBufferCache = new Map<string, AudioBuffer>();
const rawArrayBufferCache = new Map<string, ArrayBuffer>();
const fetchPromises = new Map<string, Promise<ArrayBuffer | null>>();
const decodePromises = new Map<string, Promise<AudioBuffer | null>>();
const unsupportedSamples = new Set<string>();

const activeSources = new Set<AudioScheduledSourceNode>();
const channels = new Map<string, AudioScheduledSourceNode>();
const lastPlayed = new Map<string, number>();
let globalLastPlayTime = -Infinity;
let muteGeneration = 0;
let watchingMute = false;

function watchMute() {
  if (watchingMute) return;
  watchingMute = true;
  useSettingsStore.subscribe((next, previous) => {
    if (next.soundEnabled || !previous.soundEnabled) return;
    muteGeneration++;
    globalLastPlayTime = -Infinity;
    lastPlayed.clear();
    for (const source of activeSources) {
      try {
        source.stop();
      } catch {
        /* already ended */
      }
    }
    activeSources.clear();
    channels.clear();
  });
}

const HOVER_COOLDOWN_MS = 35;
const GENERAL_DEDUPE_MS = 35;

/**
 * Singleton AudioContext getter with interactive latency hint.
 */
export function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (audioContext && audioContext.state !== "closed") return audioContext;

  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioContext = new Ctor({ latencyHint: "interactive" });
    return audioContext;
  } catch {
    return null;
  }
}

// Backward compatibility export
export const getCtx = getAudioContext;

/**
 * Resume AudioContext if suspended (Safari/iOS policy).
 */
export function resumeAudioContext(): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx || ctx.state === "running") return Promise.resolve();
  return ctx.resume().catch(() => {});
}

/**
 * Start offsets to skip leading silence in audio files.
 */
export const startOffsets: Record<string, number> = {
  bumper_end: 0.055,
  home: 0.05,
  hover: 0,
  hover_s: 0,
  klick: 0,
  loading: 0.18,
  nock: 0,
  hide_modal: 0,
  turn_on: 0,
  turn_off: 0,
  user: 0.015,
  settings: 0,
  Settings: 0,
  news: 0,
  News: 0,
  album: 0,
  Album: 0,
  message_toast: 0,
  "08. Message Toast": 0,
  typing: 0,
  "21. Typing": 0,
  error: 0,
  Error: 0,
};

/**
 * Computes first sample time with audible amplitude.
 */
export function findFirstAudibleTime(buf: AudioBuffer): number {
  const THRESHOLD = 0.005; // ≈ -46 dBFS
  const data = buf.getChannelData(0);
  const limit = Math.min(data.length, Math.floor(buf.sampleRate * 0.5));
  for (let i = 0; i < limit; i += 1) {
    if (Math.abs(data[i]!) > THRESHOLD) {
      return Math.max(0, (i - 2) / buf.sampleRate);
    }
  }
  return 0;
}

/**
 * Fetch raw ArrayBuffer with deduplicating Promise cache.
 */
async function fetchRawAudio(soundName: string): Promise<ArrayBuffer | null> {
  if (rawArrayBufferCache.has(soundMap()[soundName] ?? soundName)) {
    return rawArrayBufferCache.get(soundMap()[soundName] ?? soundName)!;
  }

  if (fetchPromises.has(soundMap()[soundName] ?? soundName)) {
    return fetchPromises.get(soundMap()[soundName] ?? soundName)!;
  }

  const url = soundMap()[soundName];
  if (!url) return null;

  const promise = (async () => {
    try {
      const response = await fetch(url, {
        cache: "force-cache",
        mode: "cors",
      });
      if (!response.ok) return null;
      const arrayBuf = await response.arrayBuffer();
      rawArrayBufferCache.set(soundMap()[soundName] ?? soundName, arrayBuf);
      return arrayBuf;
    } catch {
      return null;
    } finally {
      fetchPromises.delete(soundMap()[soundName] ?? soundName);
    }
  })();

  fetchPromises.set(soundMap()[soundName] ?? soundName, promise);
  return promise;
}

/**
 * Decode ArrayBuffer into AudioBuffer and store in RAM memory cache.
 */
async function decodeAudioBuffer(soundName: string): Promise<AudioBuffer | null> {
  const url = soundMap()[soundName];
  if (!url || unsupportedSamples.has(url)) return null;
  if (audioBufferCache.has(url)) return audioBufferCache.get(url)!;

  if (decodePromises.has(url)) return decodePromises.get(url)!;

  const ctx = getAudioContext();
  if (!ctx) return null;

  const promise = (async () => {
    try {
      let arrayBuf = rawArrayBufferCache.get(url);
      if (!arrayBuf) {
        arrayBuf = (await fetchRawAudio(soundName)) || undefined;
      }
      if (!arrayBuf) return null;

      // Duplicate buffer for decoding as decodeAudioData can detach the underlying ArrayBuffer
      const bufToDecode = arrayBuf.slice(0);

      const decoded = await new Promise<AudioBuffer>((resolve, reject) => {
        try {
          const res = ctx.decodeAudioData(bufToDecode, resolve, reject);
          res?.then(resolve, reject);
        } catch (err) {
          reject(err);
        }
      });

      audioBufferCache.set(url, decoded);
      rawArrayBufferCache.delete(url);

      if (startOffsets[soundName] === undefined) {
        startOffsets[soundName] = findFirstAudibleTime(decoded);
      }

      return decoded;
    } catch (error) {
      // Keep the short local cue on browsers that cannot decode this asset.
      if (error instanceof Error && ["NotSupportedError", "EncodingError"].includes(error.name)) {
        unsupportedSamples.add(url);
        rawArrayBufferCache.delete(url);
      }
      return null;
    } finally {
      decodePromises.delete(url);
    }
  })();

  decodePromises.set(url, promise);
  return promise;
}

/*
  Background sound downloads wait until the visitor does something.

  Twenty UI sounds (~170 KB) used to be requested at DOMContentLoaded, at the
  same priority as the page's own pictures and its catalogue — on a slow phone
  they were part of what the first screen waited for. Then they waited for the
  page to load and go quiet, and still arrived on every visit: 23 requests,
  145 KB, in Google's phone test of the home page (2026-12-05), for a visitor
  who had not touched anything. Nothing plays before a touch, a key, a turn
  of the mouse wheel or (on a computer) a move of the mouse, so they are asked
  for on demand. Ignore `scroll`: the page scrolls
  itself as it opens (the router restoring the position), which fetched them
  all two seconds into the same test.
*/
export const SOUND_FETCH_EVENTS = [
  "pointerdown",
  "pointermove",
  "touchstart",
  "keydown",
  "wheel",
] as const;
let visitorActed: Promise<void> | undefined;
function afterPageSettles(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return (visitorActed ??= new Promise<void>((resolve) => {
    const go = () => {
      for (const type of SOUND_FETCH_EVENTS) {
        window.removeEventListener(type, go, { capture: true });
      }
      resolve();
    };
    for (const type of SOUND_FETCH_EVENTS) {
      window.addEventListener(type, go, { capture: true, passive: true });
    }
  }));
}

/**
 * Preload a single sound (fetch + decode), once the page has settled.
 */
export async function preloadSound(soundName: string): Promise<AudioBuffer | null> {
  if (typeof window === "undefined") return null;
  await afterPageSettles();
  if (!useSettingsStore.getState().soundEnabled) return null;
  return loadSound(soundName);
}

/** Fetch + decode now: a sound somebody just asked to hear. */
async function loadSound(soundName: string): Promise<AudioBuffer | null> {
  if (typeof window === "undefined") return null;
  if (audioBufferCache.has(soundMap()[soundName] ?? soundName))
    return audioBufferCache.get(soundMap()[soundName] ?? soundName)!;

  // Decode if AudioContext is ready or can be instantiated
  const ctx = getAudioContext();
  if (ctx && ctx.state !== "closed") {
    return decodeAudioBuffer(soundName);
  }
  return null;
}

let isWarmupComplete = false;
function performUserGestureWarmup(): void {
  if (isWarmupComplete || typeof window === "undefined") return;
  if (!useSettingsStore.getState().soundEnabled) return;

  // `resume()` is asynchronous and can be refused — a tab restored from
  // bfcache or opened in the background comes back suspended. Only treat the
  // warm-up as done once the context is genuinely running, so the gesture
  // listeners stay armed for another try instead of leaving the site silent
  // until the member reloads.
  void resumeAudioContext().then(() => {
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== "running") return;
    isWarmupComplete = true;
    detachFirstGestureListeners();
  });
}

let detachFirstGestureListeners: () => void = () => {};

// Bootstrap lifecycle: Kick off background fetch immediately upon script evaluation
if (typeof window !== "undefined") {
  // Start preloading once the visitor does something (see afterPageSettles).
  void preloadSound("select");
  void preloadSound("hover");

  // Warm up on first user gesture across all modern input types
  const gestureEvents = ["pointerdown", "touchstart", "keydown", "click", "mousedown"];
  const handleFirstGesture = () => {
    performUserGestureWarmup();
  };

  detachFirstGestureListeners = () => {
    for (const evt of gestureEvents) {
      window.removeEventListener(evt, handleFirstGesture, { capture: true });
    }
  };

  for (const evt of gestureEvents) {
    window.addEventListener(evt, handleFirstGesture, { passive: true, capture: true });
  }

  // Global delegation for data-ui-sound elements
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target as Element | null;
      const el = target?.closest?.("[data-ui-sound],[data-sfx]") as HTMLElement | null;
      if (!el || el.matches(":disabled, [aria-disabled=true]")) return;
      const name = el.dataset["uiSound"] || el.dataset["sfx"];
      if (!name) return;

      const volume = Number(el.dataset["uiVolume"] ?? "0.8");
      const channel = el.dataset["uiChannel"];
      playSound(name as SoundName, Number.isFinite(volume) ? volume : 0.8, false, channel);
    },
    { capture: true, passive: true },
  );

  // Global delegation for data-ui-sound-hover elements
  document.addEventListener(
    "pointerenter",
    (event) => {
      const target = event.target as Element | null;
      const el = target?.closest?.("[data-ui-sound-hover],[data-sfx-hover]") as HTMLElement | null;
      if (!el || el !== target || event.pointerType === "touch") return;
      const name = el.dataset["uiSoundHover"] || el.dataset["sfxHover"] || "hover_s";
      const volume = Number(el.dataset["uiVolume"] ?? "0.5");
      playSound(name, Number.isFinite(volume) ? volume : 0.5, false);
    },
    { capture: true, passive: true },
  );

  // Global delegation for typing in inputs and textareas
  document.addEventListener(
    "keydown",
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const isTextInput =
        target.tagName === "TEXTAREA" ||
        (target.tagName === "INPUT" &&
          ["text", "search", "password", "email", "tel", "url", "number"].includes(
            (target as HTMLInputElement).type || "text",
          ));
      if (
        isTextInput &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key &&
        event.key.length === 1
      ) {
        playSound("typing", 0.35);
      }
    },
    { capture: true, passive: true },
  );
}

function playEffect(
  soundName: string,
  buffer: AudioBuffer | undefined,
  volume: number,
  channel?: string,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  // A node started on a suspended context is simply lost — which is why the
  // first click after arriving on the page used to make no sound. Resume
  // first, then play, and drop the sound only if the context never comes back.
  if (ctx.state !== "running") {
    const generation = muteGeneration;
    void resumeAudioContext().then(() => {
      if (ctx.state === "running" && generation === muteGeneration) {
        playEffect(soundName, buffer, volume, channel);
      }
    });
    return;
  }

  try {
    if (channel) channels.get(channel)?.stop();
    const gainNode = ctx.createGain();
    const clampedVolume = Math.max(0, Math.min(1, volume));
    gainNode.connect(ctx.destination);

    let source: AudioScheduledSourceNode;
    if (buffer) {
      const sample = ctx.createBufferSource();
      sample.buffer = buffer;
      gainNode.gain.setValueAtTime(clampedVolume, ctx.currentTime);
      sample.connect(gainNode);
      sample.start(0, startOffsets[soundName] ?? 0);
      source = sample;
    } else {
      const cue = ctx.createOscillator();
      cue.frequency.value = soundName === "error" ? 280 : soundName === "turn_on" ? 880 : 620;
      gainNode.gain.setValueAtTime(0.08 * clampedVolume, ctx.currentTime);
      gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.055);
      cue.connect(gainNode);
      cue.start();
      cue.stop(ctx.currentTime + 0.06);
      source = cue;
    }
    activeSources.add(source);
    if (channel) channels.set(channel, source);
    source.onended = () => {
      activeSources.delete(source);
      if (channel && channels.get(channel) === source) channels.delete(channel);
    };
  } catch {
    // Decorative UI sound — never throw
  }
}

/**
 * Main UI sound trigger function.
 *
 * Guarantees:
 * - Immediate RAM playback when cached.
 * - Non-blocking: if not ready, queues background load and exits immediately (never awaits network).
 * - Rate limiting / deduplication on rapid hover & clicks.
 */
export function playSound(
  soundName: SoundName,
  volume: number = 0.8,
  forcePlay: boolean = false,
  channel?: string,
): void {
  if (typeof window === "undefined") return;

  // Check user settings
  const { soundEnabled } = useSettingsStore.getState();
  if (!soundEnabled || !soundMap()[soundName]) return;
  watchMute();

  const now = performance.now();

  // Deduplication / Cooldown
  // Global cooldown: prevent any two sounds from playing within 40ms of each other
  // to avoid double-playing on identical events
  if (!forcePlay && now - globalLastPlayTime < 40) {
    return;
  }

  const isHover = soundName === "hover" || soundName === "hover_s";
  const cooldown = isHover ? HOVER_COOLDOWN_MS : GENERAL_DEDUPE_MS;
  const lastSoundTime = lastPlayed.get(soundName);

  if (!forcePlay && lastSoundTime !== undefined && now - lastSoundTime < cooldown) {
    return;
  }
  lastPlayed.set(soundName, now);
  globalLastPlayTime = now;

  // Check if buffer is ready in RAM
  const cachedBuffer = audioBufferCache.get(soundMap()[soundName] ?? soundName);
  // Start inside the gesture, before a fetch can consume user activation.
  // A late download only warms the cache. It cannot undo a mute.
  if (cachedBuffer || !isHover) playEffect(soundName, cachedBuffer, volume, channel);
  if (!cachedBuffer) void loadSound(soundName);
}

// Named alias
export const playUiSound = playSound;
