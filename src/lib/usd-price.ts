/** Dollar selling prices only. Never apply to deposits, balances or exchange rates. */
export function ceilUsdPrice(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return amount;
  return Math.ceil(amount * 4) / 4;
}
