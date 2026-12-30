import { describe, expect, it } from "vitest";

import { resolveTelegramLaunch, resolveTelegramVerificationReference } from "./telegram-launch";

describe("Mini App destinations", () => {
  it.each([
    ["main", "/"],
    ["orders", "/orders"],
    ["support", "/support"],
    ["wallet", "/wallet"],
    ["order_ord_42", "/chat?initialOrderId=ord_42"],
    ["chat_thr_7", "/chat?ticket=thr_7"],
    ["thread_thr_7", "/chat?ticket=thr_7"],
    ["trade_abc", "/admin?tab=services_disc_trades"],
    ["used_123", "/admin?tab=used_listings"],
    ["gamereq_req_4", "/admin?tab=game_requests&gameRequest=req_4"],
  ])("opens %s without starting phone verification", (param, path) => {
    for (const input of [
      { search: `?session=${param}` },
      { hash: `#tgWebAppStartParam=${param}` },
      { hash: `#tgWebAppData=${encodeURIComponent("start_param=" + param)}` },
      { initData: `start_param=${param}`, search: "?session=fallback_token_01" },
    ]) {
      expect(resolveTelegramLaunch(input)).toEqual({ kind: "page", path });
      expect(resolveTelegramVerificationReference(input)).toBeNull();
    }
  });

  it("keeps wallet review separate from a member opening the wallet", () => {
    expect(resolveTelegramLaunch({ search: "?startapp=wallet_rrq_123" })).toEqual({
      kind: "wallet",
      id: "rrq_123",
    });
  });

  it.each(["", "https://example.org", "order_x/../../auth", "chat_x?ticket=other"])(
    "does not redirect to an arbitrary location from %s",
    (value) => {
      expect(resolveTelegramLaunch({ search: "?session=" + encodeURIComponent(value) })).toEqual({
        kind: "page",
        path: "/",
      });
    },
  );
});

describe("Telegram verification launch reference", () => {
  it("prefers the signed start_param over browser mirrors", () => {
    expect(
      resolveTelegramVerificationReference({
        initData: "auth_date=1&start_param=signed_reference_123&hash=abc",
        initDataUnsafe: { start_param: "unsafe_reference_456" },
        search: "?session=query_reference_789",
      }),
    ).toBe("signed_reference_123");
  });

  it("accepts the explicit session URL used by the bot Web App button", () => {
    expect(
      resolveTelegramVerificationReference({
        search: "?session=0123456789abcdef0123456789abcdef",
      }),
    ).toBe("0123456789abcdef0123456789abcdef");
  });

  it("supports Telegram's Android tgWebAppStartParam mirror", () => {
    expect(
      resolveTelegramVerificationReference({
        hash: "#tgWebAppStartParam=android_reference_123",
      }),
    ).toBe("android_reference_123");
  });

  it("rejects missing, short, and malformed references", () => {
    expect(resolveTelegramVerificationReference({ search: "?session=short" })).toBeNull();
    expect(
      resolveTelegramVerificationReference({ search: "?session=bad%2Freference%3Fx" }),
    ).toBeNull();
    expect(resolveTelegramVerificationReference({})).toBeNull();
  });
});
