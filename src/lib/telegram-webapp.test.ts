// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  history.replaceState({}, "", "/");
});
afterEach(() => {
  delete window.Telegram;
  delete window.TelegramWebviewProxy;
  vi.restoreAllMocks();
});

function mockWebApp(initData = "") {
  const sdk = {
    initData,
    ready: vi.fn(),
    expand: vi.fn(),
    setHeaderColor: vi.fn(() => {
      throw new Error("Unsupported on old clients");
    }),
    setBackgroundColor: vi.fn(),
  };
  window.Telegram = { WebApp: sdk as unknown as NonNullable<Window["Telegram"]>["WebApp"] };
  return sdk;
}

describe("Telegram WebView startup", () => {
  it("does not activate on a normal visit", async () => {
    const { prepareTelegram, isTelegramLaunch } = await import("./telegram-webapp");
    expect(isTelegramLaunch()).toBe(false);
    expect(await prepareTelegram()).toBeUndefined();
    expect(window.Telegram).toBeUndefined();
  });

  it("initializes once even if the root and a route both ask, ignoring unsupported methods", async () => {
    const sdk = mockWebApp("start_param=order_ord_122");
    const { prepareTelegram, telegramHomeTarget } = await import("./telegram-webapp");
    const [first, second] = await Promise.all([prepareTelegram(), prepareTelegram()]);
    expect(first).toBe(second);
    expect(sdk.ready).toHaveBeenCalledOnce();
    expect(sdk.expand).toHaveBeenCalledOnce();
    expect(sdk.setBackgroundColor).toHaveBeenCalledOnce();
    expect(telegramHomeTarget(first)).toBe("/chat?initialOrderId=ord_122");
  });

  it("retains raw query data without putting it in the destination URL", async () => {
    const raw = "start_param=wallet_rrq_42&user=%7B%22id%22%3A12%7D&hash=sample";
    history.replaceState({}, "", "/?tgWebAppData=" + encodeURIComponent(raw));
    const { prepareTelegram, telegramHomeTarget, telegramInitData, isTelegramLaunch } =
      await import("./telegram-webapp");
    expect(isTelegramLaunch()).toBe(true);
    mockWebApp();
    const target = telegramHomeTarget(await prepareTelegram());
    expect(target).toBe("/telegram?session=wallet_rrq_42");
    history.replaceState({}, "", target);
    expect(telegramInitData()).toBe(raw);
  });

  it("detects hash-only launches on the storefront and preserves the phone proof", async () => {
    const { isTelegramLaunch, telegramHomeTarget } = await import("./telegram-webapp");
    const ref = "a".repeat(48);
    history.replaceState({}, "", "/#tgWebAppStartParam=" + ref);
    expect(isTelegramLaunch()).toBe(true);
    expect(telegramHomeTarget(undefined)).toBe("/telegram?session=" + ref);
  });
});
