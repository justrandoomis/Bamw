/**
 * Numbers in the admin: Latin digits with thousands commas (what the shop,
 * the receipts and the staff's calculators all use), in a run of their own so
 * an Arabic sentence around them never reorders them.
 */

const GROUPED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const ONE_DECIMAL = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const TWO_DECIMALS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** A number, or 0 for anything that is not one. */
export const finite = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** 12500 → «12,500». Anything that is not a number counts as 0. */
export function formatCount(value: unknown): string {
  return GROUPED.format(Math.round(finite(value)));
}

/** 1250000 → «1.3 مليون», 12500 → «12.5 ألف», 950 → «950». */
export function formatCompact(value: unknown): string {
  const n = finite(value);
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${ONE_DECIMAL.format(n / 1_000_000_000)} مليار`;
  if (abs >= 1_000_000) return `${ONE_DECIMAL.format(n / 1_000_000)} مليون`;
  if (abs >= 10_000) return `${ONE_DECIMAL.format(n / 1_000)} ألف`;
  return GROUPED.format(Math.round(n));
}

export type Currency = "IQD" | "USD";

/** 12500 → «12,500 د.ع»; USD keeps cents: 4.5 → «$4.5». */
export function formatMoney(
  value: unknown,
  { currency = "IQD", compact = false }: { currency?: Currency; compact?: boolean } = {},
): string {
  const n = finite(value);
  if (currency === "USD") return `$${TWO_DECIMALS.format(n)}`;
  return `${compact ? formatCompact(n) : GROUPED.format(Math.round(n))} د.ع`;
}

/** «الآن», «قبل 5 د», «قبل 3 س», «أمس», «قبل 4 أيام», then the date. */
export function formatRelative(at: number | string | Date | null | undefined): string {
  const time =
    at instanceof Date ? at.getTime() : typeof at === "number" ? at : Date.parse(String(at ?? ""));
  if (!Number.isFinite(time)) return "";
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `قبل ${minutes} د`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `قبل ${hours} س`;
  const days = Math.round(hours / 24);
  if (days === 1) return "أمس";
  if (days < 7) return `قبل ${days} أيام`;
  return formatDate(time);
}

const SHORT_DATE = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "short" });
const LONG_DATE = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** «14 كانون الأول» (short) or «14 كانون الأول 2026» (long), Latin digits. */
export function formatDate(
  at: number | string | Date,
  { long = false }: { long?: boolean } = {},
): string {
  const time = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(time.getTime())) return "";
  return (long ? LONG_DATE : SHORT_DATE).format(time);
}
