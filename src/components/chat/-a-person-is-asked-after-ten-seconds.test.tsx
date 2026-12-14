/**
 * @vitest-environment jsdom
 *
 * «خدمة الدعم البشري» gives the member a moment to change their mind before
 * a person is asked. The owner set it to ten seconds (2026-12-15; it was
 * thirty). These pin the ten, that the request goes once and on time, and
 * that cancelling or leaving the chat before then sends nothing.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HANDOFF_SECONDS, HandoffCountdown } from "./HandoffCountdown";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the hand-over to a person", () => {
  it("waits ten seconds", () => {
    expect(HANDOFF_SECONDS).toBe(10);
  });

  it("counts down from ten and asks once, at ten seconds", () => {
    const onDone = vi.fn();
    render(<HandoffCountdown onDone={onDone} onCancel={() => {}} />);
    expect(screen.getByTestId("handoff-seconds").textContent).toBe("10 ث");

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(screen.getByTestId("handoff-seconds").textContent).toBe("7 ث");

    act(() => {
      vi.advanceTimersByTime(6_700);
    });
    expect(onDone).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onDone).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the member leaves the chat (or the strip goes) first", () => {
    const onDone = vi.fn();
    const { unmount } = render(<HandoffCountdown onDone={onDone} onCancel={() => {}} />);
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it("offers the cancel the member can press", () => {
    const onCancel = vi.fn();
    render(<HandoffCountdown onDone={() => {}} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
