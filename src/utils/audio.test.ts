// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The site is silent for some members until they reload. Both causes live here:
 * a warm-up that declared itself done even when the context stayed suspended,
 * and a buffer started on a suspended context, which is simply never heard.
 */

class FakeAudioContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 0;
  destination = {};
  resumeCalls = 0;
  /** When false, resume() settles without the context ever running. */
  static allowResume = true;

  async resume() {
    this.resumeCalls += 1;
    if (FakeAudioContext.allowResume) this.state = "running";
  }
  createGain() {
    return {
      gain: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
      connect: () => {},
    };
  }
  createOscillator() {
    return { frequency: { value: 0 }, connect: () => {}, start: cueStarted, stop: stopped };
  }
  createBufferSource() {
    return {
      buffer: null as unknown,
      connect: () => {},
      start: (...args: unknown[]) => started.push(args),
      stop: stopped,
      onended: null,
    };
  }
  decodeAudioData() {
    return Promise.resolve({} as AudioBuffer);
  }
}

let started: unknown[][] = [];
const cueStarted = vi.fn();
const stopped = vi.fn();

async function loadAudioModule() {
  started = [];
  vi.resetModules();
  (window as any).AudioContext = FakeAudioContext;
  (globalThis as any).fetch = vi.fn(async () => {
    throw new Error("offline in tests");
  });
  return import("./audio");
}

describe("audio unlocking", () => {
  beforeEach(() => {
    localStorage.clear();
    cueStarted.mockClear();
    stopped.mockClear();
    FakeAudioContext.allowResume = true;
  });

  it("plays on a cold tap, stops all sounds on mute and respects the switch even for a forced click", async () => {
    const mod = await loadAudioModule();
    const { useSettingsStore } = await import("../store/useSettingsStore");
    const { setSoundEnabled } = useSettingsStore.getState();
    mod.playSound("turn_on");
    await vi.waitFor(() => expect(cueStarted).toHaveBeenCalledTimes(1));
    stopped.mockClear();
    setSoundEnabled(false);
    expect(stopped).toHaveBeenCalledTimes(1);
    mod.playSound("switch_click", 0.8, true);
    expect(cueStarted).toHaveBeenCalledTimes(1);
    setSoundEnabled(true);
    mod.playSound("turn_on");
    expect(cueStarted).toHaveBeenCalledTimes(2);
  });

  it("does not replay an interrupted effect when a pending resume resolves after mute", async () => {
    const mod = await loadAudioModule();
    const { useSettingsStore } = await import("../store/useSettingsStore");
    mod.playSound("turn_on");
    useSettingsStore.getState().setSoundEnabled(false);
    useSettingsStore.getState().setSoundEnabled(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cueStarted).not.toHaveBeenCalled();
  });

  it("plays a decoded sample from data-sfx and stops an unchannelled sample immediately", async () => {
    const mod = await loadAudioModule();
    const { useSettingsStore } = await import("../store/useSettingsStore");
    globalThis.fetch = vi.fn(async () => new Response(new ArrayBuffer(8)));
    await mod.resumeAudioContext();
    window.dispatchEvent(new Event("wheel"));
    await mod.preloadSound("klick");
    const button = document.createElement("button");
    button.dataset.sfx = "klick";
    document.body.append(button);
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    button.remove();
    expect(started.length).toBeGreaterThan(0);
    stopped.mockClear();
    useSettingsStore.getState().setSoundEnabled(false);
    expect(stopped).toHaveBeenCalledOnce();
  });

  it("reports the context running only after resume actually succeeds", async () => {
    const mod = await loadAudioModule();
    const ctx = mod.getAudioContext() as unknown as FakeAudioContext;
    expect(ctx.state).toBe("suspended");

    await mod.resumeAudioContext();
    expect(ctx.state).toBe("running");
  });

  it("keeps trying when the browser refuses to resume", async () => {
    FakeAudioContext.allowResume = false;
    const mod = await loadAudioModule();
    const ctx = mod.getAudioContext() as unknown as FakeAudioContext;

    await mod.resumeAudioContext();
    await mod.resumeAudioContext();

    // Still suspended, and every attempt reached the browser rather than being
    // skipped because an earlier one was assumed to have worked.
    expect(ctx.state).toBe("suspended");
    expect(ctx.resumeCalls).toBe(2);
  });

  it("resolves without throwing when there is no audio context at all", async () => {
    vi.resetModules();
    delete (window as any).AudioContext;
    delete (window as any).webkitAudioContext;
    const mod = await import("./audio");
    await expect(mod.resumeAudioContext()).resolves.toBeUndefined();
  });
});
