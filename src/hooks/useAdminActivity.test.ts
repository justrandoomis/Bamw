// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { watchAdminActivity } from "./useAdminActivity";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("reports on phone open and resume, never renews an idle or locked tab", () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const report = vi.fn();
  const stop = watchAdminActivity(report);
  expect(report).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("touchstart"));
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(180_000);
  expect(report).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("pageshow"));
  expect(report).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(180_000);
  expect(report).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new Event("keydown"));
  window.dispatchEvent(new Event("wheel"));
  expect(report).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(30_000);
  expect(report).toHaveBeenCalledTimes(4);
  window.dispatchEvent(new Event("touchstart"));
  stop();
  vi.advanceTimersByTime(60_000);
  window.dispatchEvent(new Event("touchstart"));
  expect(report).toHaveBeenCalledTimes(4);
});
