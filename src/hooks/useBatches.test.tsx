/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBatches } from "./useBatches";

const items = Array.from({ length: 19 }, (_, i) => i);

function Shelf({ vertical = false, length = 19 }: { vertical?: boolean; length?: number }) {
  const { visible, sentinelRef, hasMore } = useBatches(
    items.slice(0, length), 8, vertical ? "vertical" : "horizontal",
  );
  return (
    <div data-testid="scrollport" dir="rtl">
      <span data-testid="count">{visible.length}</span>
      {hasMore && <div ref={sentinelRef} data-testid="end" />}
    </div>
  );
}

function observeBatches() {
  const observers: { options: IntersectionObserverInit; reach: () => void; stop: () => void }[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    disconnect = vi.fn();
    observe() {}
    constructor(report: IntersectionObserverCallback, options: IntersectionObserverInit) {
      observers.push({
        options,
        reach: () => report([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver),
        stop: this.disconnect,
      });
    }
  });
  return observers;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("swiping the game shelves", () => {
  it("starts one batch early in either direction and ignores duplicate or stale callbacks", () => {
    const observers = observeBatches();
    render(<Shelf />);
    const first = observers.at(-1)!;
    expect(first.options.root).toBe(screen.getByTestId("scrollport"));
    expect(first.options.rootMargin).toBe("0px 420px");
    expect(screen.getByTestId("count").textContent).toBe("8");
    act(() => { first.reach(); first.reach(); });
    expect(screen.getByTestId("count").textContent).toBe("16");
    expect(first.stop).toHaveBeenCalled();
    act(() => first.reach());
    expect(screen.getByTestId("count").textContent).toBe("16");
    act(() => observers.at(-1)!.reach());
    expect(screen.getByTestId("count").textContent).toBe("19");
    expect(screen.queryByTestId("end")).toBeNull();
  });

  it("uses the viewport on the games page and cleans up after filtering", () => {
    const observers = observeBatches();
    const view = render(<Shelf vertical />);
    const first = observers.at(-1)!;
    expect(first.options.root).toBeNull();
    expect(first.options.rootMargin).toBe("720px 0px");
    view.rerender(<Shelf vertical length={2} />);
    expect(first.stop).toHaveBeenCalled();
    act(() => first.reach());
    expect(screen.getByTestId("count").textContent).toBe("2");
    view.rerender(<Shelf vertical />);
    expect(screen.getByTestId("count").textContent).toBe("8");
  });

  it("still reaches the last batch without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<Shelf />);
    expect(screen.getByTestId("count").textContent).toBe("19");
  });
});
