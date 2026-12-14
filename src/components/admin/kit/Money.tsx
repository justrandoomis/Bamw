import { cn } from "@/lib/utils";

import { finite, formatCompact, formatCount, formatMoney, type Currency } from "./format";

/** A sum of money, tabular and isolated. `signed` adds «+» to a gain. */
export function Money({
  value,
  currency = "IQD",
  compact = false,
  signed = false,
  className,
}: {
  value: unknown;
  currency?: Currency;
  compact?: boolean;
  signed?: boolean;
  className?: string;
}) {
  const n = finite(value);
  const text = formatMoney(n, { currency, compact });
  return (
    <span className={cn("adm-num whitespace-nowrap tabular-nums", className)}>
      {signed && n > 0 ? "+" : ""}
      {text}
    </span>
  );
}

/** A count, tabular and isolated: «1,204». */
export function Count({
  value,
  compact = false,
  className,
}: {
  value: unknown;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("adm-num whitespace-nowrap tabular-nums", className)}>
      {compact ? formatCompact(value) : formatCount(value)}
    </span>
  );
}
