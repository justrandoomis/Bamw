/**
 * @vitest-environment jsdom
 *
 * The tab bar's raised piece slides between tabs only once the visitor has
 * touched or typed; until then it is drawn in place.
 *
 * A sliding piece (motion's `layoutId`) makes motion measure the whole page on
 * the first paint, while the page's scripts are still starting: a forced
 * layout of 33-42 ms in Google's phone test of the home and game pages. The
 * piece only slides after a tap, so before one it needs no measuring.
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("motion/react", () => ({
  m: {
    div: ({ layoutId, className }: { layoutId?: string; className?: string; children?: ReactNode }) => (
      <div data-layout-id={layoutId} className={className} />
    ),
  },
}));
vi.mock("../utils/audio", () => ({ preloadSound: () => Promise.resolve(null) }));
const layoutEngine = vi.hoisted(() => ({ asked: 0 }));
vi.mock("../lib/motionLayout", () => ({
  loadLayoutMotion: () => {
    layoutEngine.asked += 1;
    return Promise.resolve({});
  },
}));

afterEach(() => {
  cleanup();
  vi.resetModules();
});

async function renderBar() {
  const { default: BottomNav } = await import("./BottomNav");
  return render(<BottomNav currentView="home" onNavigate={() => {}} />);
}

describe("the tab bar's raised piece", () => {
  it("is drawn in place, unmeasured, before the visitor does anything", async () => {
    const { container } = await renderBar();
    expect(container.querySelector("[data-layout-id]")).toBeNull();
    // Nor is the layout half of the engine asked for.
    expect(layoutEngine.asked).toBe(0);
    // The same piece is there, looking the same.
    expect(container.querySelectorAll(".bg-card.clay-1")).toHaveLength(1);
  });

  it("slides from the first touch on, for this page and the next", async () => {
    const first = await renderBar();
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    // It slides once the layout half of the engine has arrived.
    expect(layoutEngine.asked).toBe(1);
    await waitFor(() =>
      expect(first.container.querySelector('[data-layout-id="nav-pill"]')).not.toBeNull(),
    );

    // A page opened later in the app finds it armed from the start.
    first.unmount();
    const { default: BottomNav } = await import("./BottomNav");
    const next = render(<BottomNav currentView="cart" onNavigate={() => {}} />);
    expect(next.container.querySelector('[data-layout-id="nav-pill"]')).not.toBeNull();
  });
});
