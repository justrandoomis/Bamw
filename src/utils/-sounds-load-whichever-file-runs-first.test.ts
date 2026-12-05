// @vitest-environment jsdom
/**
 * The sounds load even when the sound list's file runs after the sound engine.
 *
 * The browser build's chunks import one another in circles, and which file in
 * a circle runs first shifts with unrelated changes. On the live site
 * (e10f4b8) the engine copied the list while it was still undefined, and the
 * first touch threw «Cannot convert undefined or null to object» — no UI sound
 * ever loaded. The engine now reads the list when it needs it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => ({ map: undefined as Record<string, string> | undefined }));
vi.mock("../config/publicAssets", () => ({
  get UI_SOUND_MAP() {
    return list.map;
  },
}));

afterEach(() => {
  vi.useRealTimers();
});

describe("the sound engine", () => {
  it("finds the sound list that arrived after it", async () => {
    vi.resetModules();
    const fetch = vi.fn(async () => new Response(new ArrayBuffer(8)));
    (globalThis as { fetch: unknown }).fetch = fetch;
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = "suspended";
      resume = async () => {};
      decodeAudioData = async () => ({}) as AudioBuffer;
    };
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);

    // The engine runs while the list is not there yet…
    await import("./audio");
    // …and the list's file finishes afterwards.
    list.map = { select: "/Audio/Ui/select.mp3", hover: "/Audio/Ui/hover.mp3" };

    expect(() => window.dispatchEvent(new Event("pointerdown"))).not.toThrow();
    await vi.waitFor(() =>
      expect(fetch.mock.calls.map((call) => String((call as unknown[])[0]))).toContain("/Audio/Ui/select.mp3"),
    );
    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });
});
