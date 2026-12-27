// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSettingsStore } from "@/store/useSettingsStore";
import { prefersReducedMotion, useReducedMotion } from "./useReducedMotion";
import ThemeApplier from "@/components/ThemeApplier";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { settings: { liteMotion: true } } }),
}));
vi.mock("@/i18n", () => ({
  useI18n: (selector: (state: unknown) => unknown) => selector({ lang: "ar", setLang: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useSettingsStore.getState().setLiteMotion(false);
  delete document.documentElement.dataset.motion;
});

it("updates running effects immediately and keeps device reduction independent of the switch", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const { result } = renderHook(() => useReducedMotion());
  expect(result.current).toBe(false);
  act(() => useSettingsStore.getState().setLiteMotion(true));
  expect(result.current).toBe(true);
  expect(prefersReducedMotion()).toBe(true);
  act(() => useSettingsStore.getState().setLiteMotion(false));
  expect(result.current).toBe(false);
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(result.current).toBe(true);
});

it("hydrates the profile switch, applies it to the entire document and persists changes immediately", () => {
  render(<ThemeApplier />);
  expect(useSettingsStore.getState().liteMotion).toBe(true);
  expect(document.documentElement.dataset.motion).toBe("lite");
  act(() => useSettingsStore.getState().setLiteMotion(false));
  expect(document.documentElement.dataset.motion).toBe("full");
  expect(document.cookie).toContain("bananto_motion=full");
});
