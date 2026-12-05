import type { CurrencyCode, Money } from "@/hub/types";

/*
  One formatter per locale and option set, not one per call.

  Building an `Intl` formatter resolves locale data, and a game page formats
  dozens of dates, sizes and counts — dozens of formatters built and thrown
  away. In the browser that hid behind the network; now that the page is drawn
  on the server it is time before the first byte. A formatter is immutable, so
  the cached one formats exactly what a fresh one would.
*/
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  kind: string,
  locale: string,
  options: object,
  make: () => T,
): T {
  const key = `${kind}|${locale}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key) as T | undefined;
  if (!formatter) {
    formatter = make();
    // A bounded set in practice (a few locales × a few shapes); the cap is a backstop.
    if (formatters.size > 200) formatters.clear();
    formatters.set(key, formatter);
  }
  return formatter;
}

function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached("n", locale, options, () => new Intl.NumberFormat(locale, options));
}

/*
  Dates are told in the shop's own time zone, on the server and in every
  browser alike.

  A date was formatted in whatever zone the formatting machine was in. The
  browser in Baghdad and the server (UTC) agree on «28 Apr 2017» for a release
  dated 2017-04-28, but a phone in California read the same string as the
  27th — and now that the page is drawn on the server, that disagreement is a
  hydration failure: React throws the server's page away and draws it again.
  Baghdad is where the shop's customers are, so for them nothing changes.
*/
const SHOP_TIME_ZONE = "Asia/Baghdad";

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const zoned = { timeZone: SHOP_TIME_ZONE, ...options };
  return cached("d", locale, zoned, () => {
    try {
      return new Intl.DateTimeFormat(locale, zoned);
    } catch {
      // A runtime without the zone database: the old behaviour, not an error.
      return new Intl.DateTimeFormat(locale, options);
    }
  });
}

/** Currencies whose smallest unit is the unit itself. */
const ZERO_DECIMAL: CurrencyCode[] = ["JPY", "IQD"];

export function formatMoney(money: Money | undefined, locale = "en-US"): string | null {
  if (!money || !Number.isFinite(money.amount)) return null;
  if (money.currency === "IQD") {
    // The dinar sign in Arabic, its code everywhere else, digits always Latin.
    const sign = locale.startsWith("ar") ? "د.ع" : "IQD";
    return `${Math.round(money.amount).toLocaleString("en-US")} ${sign}`;
  }
  const fractionDigits = ZERO_DECIMAL.includes(money.currency) ? 0 : 2;
  try {
    return numberFormat(locale, {
      style: "currency",
      currency: money.currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(money.amount);
  } catch {
    return `${money.amount.toFixed(fractionDigits)} ${money.currency}`;
  }
}

export function formatAmount(amount: number, currency: CurrencyCode, locale = "en-US"): string {
  return formatMoney({ amount, currency }, locale) ?? `${amount}`;
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;

export function formatBytes(bytes: number | undefined, locale = "en-US"): string | null {
  if (bytes == null || !Number.isFinite(bytes)) return null;
  if (bytes >= GB) {
    const gb = bytes / GB;
    return `${numberFormat(locale, { maximumFractionDigits: gb < 10 ? 1 : 1 }).format(gb)} GB`;
  }
  const mb = bytes / MB;
  return `${numberFormat(locale, { maximumFractionDigits: 0 }).format(mb)} MB`;
}

export const gb = (n: number) => Math.round(n * GB);

export function formatDate(iso: string | undefined, locale = "en-US"): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function formatMonthYear(iso: string | undefined, locale = "en-US"): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateFormat(locale, { year: "numeric", month: "short" }).format(d);
}

/**
 * "Updated 5 minutes ago". Returns null for missing/invalid input so callers can
 * omit the freshness line entirely rather than showing a fake timestamp.
 */
export function formatRelativeTime(iso: string | undefined, locale = "en-US"): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;

  const deltaSeconds = Math.round((then - Date.now()) / 1000);
  const abs = Math.abs(deltaSeconds);
  const rtf = cached(
    "r",
    locale,
    { numeric: "auto" },
    () => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
  );

  /*
    Under a minute is «now». Counting the seconds made the server's page and
    the browser's disagree about a figure stamped while the page was being
    drawn («now» on one, «2 seconds ago» on the other), which React treats as
    a page it must throw away and draw again.
  */
  if (abs < 60) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.trunc(deltaSeconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.trunc(deltaSeconds / 3600), "hour");
  if (abs < 2592000) return rtf.format(Math.trunc(deltaSeconds / 86400), "day");
  if (abs < 31536000) return rtf.format(Math.trunc(deltaSeconds / 2592000), "month");
  return rtf.format(Math.trunc(deltaSeconds / 31536000), "year");
}

export function formatRange(
  range: { min: number; max: number } | undefined,
  unit?: string,
): string | null {
  if (!range) return null;
  const body = range.min === range.max ? `${range.min}` : `${range.min}–${range.max}`;
  return unit ? `${body} ${unit}` : body;
}

export function formatDuration(seconds: number | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatPercent(value: number, locale = "en-US", digits = 0): string {
  return numberFormat(locale, {
    style: "percent",
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatCount(value: number, locale = "en-US"): string {
  return numberFormat(locale, {
    notation: value >= 10000 ? "compact" : "standard",
  }).format(value);
}
