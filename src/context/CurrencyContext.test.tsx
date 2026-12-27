/** @vitest-environment jsdom */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CurrencyProvider, useCurrency } from "./CurrencyContext";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("rounds displayed USD prices from either currency without changing money conversions", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ rates: { USD: 1, IQD: 1550 }, usdIqdRate: 1550 })),
  );
  localStorage.setItem("app_currency", "USD");
  const { result } = renderHook(() => useCurrency(), { wrapper: CurrencyProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  const currency = result.current;
  expect(currency.formatIQDPrice(7006)).toBe("$4.75");
  expect(currency.formatUSDPrice(5.16)).toBe("$5.25");
  expect(currency.formatUSDPrice(5.81)).toBe("$6.00");
  expect(currency.formatUSDPrice(500.01)).toBe("$500.25");
  expect(currency.formatGenericPrice("7,006", "IQD")).toBe("7,006 د.ع");
  expect(currency.formatUSDPrice(4.52, "IQD")).toBe("7,006 د.ع");
  expect(currency.convertFromIQD(7006)).toBeCloseTo(4.52);
  expect(currency.convertFromIQD(250, "IQD")).toBe(250);
  expect(currency.formatUSDPrice(2, "KWD")).toBe("0.612 د.ك");
});
