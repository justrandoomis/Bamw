import { useEffect, useMemo } from "react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useAuth } from "../hooks/useAuth";
import { getRadioTracks, type RadioTrack } from "../config/publicAssets";

const TARGET_VOLUME = 0.35;
const CROSSFADE_DURATION_MS = 1500;
const TIMEUPDATE_FADE_THRESHOLD_SEC = 2.0;

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

export default function GlobalMusicPlayer({ musicList }: { musicList?: RadioTrack[] }) {
  const { user } = useAuth();
  const tracks = useMemo(() => getRadioTracks(musicList), [musicList]);
  const preferredTrack = user?.settings?.musicTrack;

  useEffect(() => {
    if (preferredTrack && preferredTrack !== useSettingsStore.getState().musicTrack) {
      useSettingsStore.getState().setMusicTrack(preferredTrack);
    }
  }, [preferredTrack]);

  useEffect(() => {
    if (!tracks.length || typeof Audio === "undefined") return;

    let current: HTMLAudioElement | undefined;
    let outgoing: HTMLAudioElement | undefined;
    let currentId: string | undefined;
    let started = false;
    let frame = 0;
    let bag: RadioTrack[] = [];
    const failed = new Set<string>();

    function nextTrack() {
      if (!bag.length) {
        bag = shuffleArray(tracks.filter((track) => !failed.has(track.fileUrl)));
        if (bag.length > 1 && bag[0]!.id === currentId) {
          [bag[0], bag[1]] = [bag[1]!, bag[0]!];
        }
      }
      return bag.shift();
    }

    function release(audio: HTMLAudioElement | undefined) {
      if (!audio) return;
      audio.pause();
      audio.removeAttribute?.("src");
      audio.load?.();
    }

    function finishFade() {
      cancelAnimationFrame(frame);
      frame = 0;
      release(outgoing);
      outgoing = undefined;
      if (current) current.volume = TARGET_VOLUME;
    }

    function stop() {
      const audio = current;
      current = undefined;
      currentId = undefined;
      finishFade();
      release(audio);
    }

    // Safari can refuse play() until a tap. Keep the retry on the new
    // element, and disarm it only once this particular track really plays.
    function attemptPlay() {
      const audio = current;
      if (!audio || started || !audio.paused) return;
      void audio.play()?.catch(() => {
        if (audio === current && !started) finishFade();
      });
    }

    function play(track: RadioTrack | undefined) {
      if (!track) return stop();
      finishFade();
      outgoing = current;
      const audio = new Audio();
      current = audio;
      currentId = track.id;
      started = false;
      audio.volume = outgoing && !outgoing.paused ? 0 : TARGET_VOLUME;
      audio.addEventListener("playing", () => {
        if (audio !== current || started) return;
        started = true;
        failed.clear();
        if (!outgoing || outgoing.paused || audio.volume !== 0) return finishFade();
        const start = performance.now();
        const fade = () => {
          if (audio !== current || !outgoing) return;
          const progress = Math.min(1, (performance.now() - start) / CROSSFADE_DURATION_MS);
          audio.volume = TARGET_VOLUME * progress;
          outgoing.volume = TARGET_VOLUME * (1 - progress);
          if (progress < 1) frame = requestAnimationFrame(fade);
          else finishFade();
        };
        frame = requestAnimationFrame(fade);
      });
      audio.addEventListener("timeupdate", () => {
        if (current !== audio || frame || !started || audio.paused) return;
        if (
          audio.duration > TIMEUPDATE_FADE_THRESHOLD_SEC &&
          audio.duration - audio.currentTime <= TIMEUPDATE_FADE_THRESHOLD_SEC
        ) {
          play(nextTrack());
        }
      });
      audio.addEventListener("ended", () => {
        if (audio === current) play(nextTrack());
      });
      audio.addEventListener("error", () => {
        if (audio !== current) return;
        failed.add(track.fileUrl);
        bag = bag.filter((item) => !failed.has(item.fileUrl));
        // A missing file should not silence the radio. Bound retries if the
        // network or the codec is unavailable across the entire playlist.
        if (failed.size >= 3) return stop();
        play(nextTrack());
      });
      audio.src = track.fileUrl;
      attemptPlay();
    }

    // A synchronous store subscription keeps play() in the activating tap
    // even when React defers rendering. Mute also cancels any pending fade.
    function sync() {
      const { musicEnabled, musicTrack } = useSettingsStore.getState();
      if (!musicEnabled) return stop();
      failed.clear();
      bag = [];
      const choice = tracks.find((track) => track.id === musicTrack) ?? nextTrack();
      if (choice && currentId === choice.id) attemptPlay();
      else play(choice);
    }
    const unsubscribe = useSettingsStore.subscribe((next, previous) => {
      if (next.musicEnabled !== previous.musicEnabled || next.musicTrack !== previous.musicTrack) {
        sync();
      }
    });

    const gestures = ["pointerdown", "touchend", "keydown", "click"];
    for (const event of gestures) window.addEventListener(event, attemptPlay, { passive: true });
    sync();
    return () => {
      unsubscribe();
      for (const event of gestures) window.removeEventListener(event, attemptPlay);
      stop();
    };
  }, [tracks]);

  return null;
}
