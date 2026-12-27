import { isValidUsdIqdRate, rechargeCredit, usdToIqd } from "./exchange-rate";

export type WalletUnit = "IQD" | "USD";

export interface StaffAdjustment {
  userId: string;
  amount: number;
  currency: WalletUnit;
  expectedIqd: number;
  operationId: string;
  threadId?: string;
  description?: string;
}

/** Accept the printed groups, keep the redeemable value out of queue payloads. */
export function eshopCardCode(input: unknown): string {
  const raw = typeof input === "string" ? input.trim().replace(/[\s-]+/g, "") : "";
  return /^[A-Za-z0-9]{16}$/.test(raw) ? raw.toUpperCase() : "";
}

/** The ledger is always whole dinars. Do not apply shop price rounding to money. */
export function walletAmountIqd(value: number, unit: WalletUnit, rate: number): number | null {
  if (!Number.isFinite(value) || !value || Math.abs(value) > 1_000_000_000) return null;
  if (unit === "IQD") return Number.isSafeInteger(value) ? value : null;
  if (unit !== "USD" || !isValidUsdIqdRate(rate)) return null;
  const cents = Math.round(Math.abs(value) * 100);
  if (cents / 100 !== Math.abs(value)) return null;
  const dinars = usdToIqd(Math.abs(value), rate);
  return dinars > 0 && dinars <= 1_000_000_000 ? Math.sign(value) * dinars : null;
}

export function dinarText(value: number) {
  return `${Math.round(value).toLocaleString("en-US")} د.ع`;
}

export function walletAmountText(value: number, unit: WalletUnit, iqd: number) {
  return unit === "USD" ? `$${value.toFixed(2)} (${dinarText(iqd)})` : dinarText(iqd);
}

export function requestedAmount(request: { method: string; amount: number }) {
  const { dollars } = rechargeCredit(request.method, request.amount, undefined);
  return dollars ? `$${Number(request.amount).toFixed(2)}` : dinarText(request.amount);
}
