/**
 * @vitest-environment jsdom
 *
 * The home hero and the category banner hold their first frame until the page
 * has settled: the window's load event and a few seconds more, or the first
 * time the visitor touches, clicks, types or scrolls. A first screen that kept
 * changing while the page loaded cost the home page seconds of Speed Index.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("usePageSettled", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.resetModules();
  });

  async function mountProbe() {
    const { usePageSettled, SETTLE_AFTER_LOAD_MS } = await import("./usePageSettled");
    function Probe() {
      return <span data-testid="probe">{usePageSettled() ? "settled" : "loading"}</span>;
    }
    render(<Probe />);
    return SETTLE_AFTER_LOAD_MS;
  }

  it("settles a while after the page has loaded", async () => {
    vi.useFakeTimers();
    const wait = await mountProbe();
    // jsdom's document is already complete, so the wait starts at once.
    expect(screen.getByTestId("probe").textContent).toBe("loading");
    act(() => {
      vi.advanceTimersByTime(wait - 1);
    });
    expect(screen.getByTestId("probe").textContent).toBe("loading");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("probe").textContent).toBe("settled");
  });

  it("waits while downloads are still arriving after load, up to a cap", async () => {
    // The scripts start after the main picture now, so `load` comes early and
    // the catalogue and the rails' pictures keep landing for seconds after it.
    let downloaded: (() => void) | undefined;
    class FakeObserver {
      static supportedEntryTypes = ["resource"];
      constructor(callback: () => void) {
        downloaded = callback;
      }
      observe() {}
      disconnect() {
        downloaded = undefined;
      }
    }
    vi.stubGlobal("PerformanceObserver", FakeObserver);
    vi.useFakeTimers();
    try {
      const wait = await mountProbe();
      const { SETTLE_CAP_MS } = await import("./usePageSettled");
      // A download lands just before the quiet count would end: it starts again.
      act(() => {
        vi.advanceTimersByTime(wait - 1);
        downloaded?.();
        vi.advanceTimersByTime(wait - 1);
      });
      expect(screen.getByTestId("probe").textContent).toBe("loading");
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByTestId("probe").textContent).toBe("settled");

      // A page whose network never goes quiet still settles at the cap.
      cleanup();
      vi.resetModules();
      await mountProbe();
      act(() => {
        for (let t = 0; t < SETTLE_CAP_MS - 1000; t += 1000) {
          downloaded?.();
          vi.advanceTimersByTime(1000);
        }
      });
      expect(screen.getByTestId("probe").textContent).toBe("loading");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId("probe").textContent).toBe("settled");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not settle when the page scrolls itself as it opens", async () => {
    vi.useFakeTimers();
    await mountProbe();
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    expect(screen.getByTestId("probe").textContent).toBe("loading");
  });

  it("settles at once when the visitor touches the page", async () => {
    vi.useFakeTimers();
    await mountProbe();
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(screen.getByTestId("probe").textContent).toBe("settled");
  });
});
