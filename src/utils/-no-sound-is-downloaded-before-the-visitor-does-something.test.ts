// @vitest-environment jsdom
/**
 * The shop's sounds are downloaded at the visitor's first touch, key, scroll or
 * mouse move — not as the page loads.
 *
 * Nothing plays before the visitor does something, yet Google's phone test of
 * the home page (2026-12-05) counted 23 sound downloads, 145 KB, for a visitor
 * who never touched the page: they started once the page had loaded and gone
 * quiet. Waiting for the first sign of the visitor costs nothing they can hear.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadAudio() {
  vi.resetModules();
  const fetch = vi.fn(async () => new Response(new ArrayBuffer(8)));
  (globalThis as { fetch: unknown }).fetch = fetch;
  (window as unknown as { AudioContext: unknown }).AudioContext = class {
    state = "suspended";
    resume = async () => {};
    decodeAudioData = async () => ({}) as AudioBuffer;
  };
  const mod = await import("./audio");
  return { fetch, mod };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the shop's sounds", () => {
  it("are not downloaded while the page loads and sits untouched", async () => {
    vi.useFakeTimers();
    const { fetch } = await loadAudio();
    window.dispatchEvent(new Event("load"));
    // The page scrolls itself as it opens; that is not the visitor.
    window.dispatchEvent(new Event("scroll"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).not.toHaveBeenCalled();
    // Release this isolated module’s gesture listeners before the next module loads.
    window.dispatchEvent(new Event("wheel"));
    await vi.advanceTimersByTimeAsync(1);
  });

  it("are downloaded at the visitor's first touch", async () => {
    const { fetch, mod } = await loadAudio();
    expect(mod.SOUND_FETCH_EVENTS).toContain("pointerdown");
    window.dispatchEvent(new Event("pointerdown"));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("are downloaded at the first turn of the mouse wheel, for a visitor who only reads", async () => {
    const { fetch } = await loadAudio();
    window.dispatchEvent(new Event("wheel"));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  });
});
