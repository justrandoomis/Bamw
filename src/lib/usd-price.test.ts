import { expect, it } from "vitest";
import { ceilUsdPrice } from "./usd-price";
import { rechargeCredit } from "./exchange-rate";

it.each([
  [4.52, 4.75],
  [5.16, 5.25],
  [5.81, 6],
  [0, 0],
  [5, 5],
  [4.75, 4.75],
  [4.7501, 5],
  [500.01, 500.25],
  [0.01, 0.25],
  [-1.1, -1.1],
])("rounds only positive USD selling prices from %s to %s", (actual, expected) => {
  expect(ceilUsdPrice(actual)).toBe(expected);
});

it("leaves an exact wallet credit independent of the price display", () => {
  expect(rechargeCredit("eshop_card", 4.52, { usdExchangeRate: 1550 }).credited).toBe(7006);
});
