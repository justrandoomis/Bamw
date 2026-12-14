import { ChevronLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface LinkListItem {
  key?: string;
  icon?: LucideIcon;
  label: string;
  /** Grey line under the label. */
  hint?: ReactNode;
  /** A number or short text at the end. */
  value?: ReactNode;
  /** Paints `value` as needing attention. */
  warn?: boolean;
  /** A StatusBadge at the end. */
  badge?: ReactNode;
  onClick?: () => void;
  href?: string;
}

/**
 * Rows that each open somewhere — a settings list, the catalogue's health,
 * «المزيد». 48px+ rows, icon at the start, the value and a chevron at the end.
 * Put it inside a `Panel flush` or use `framed`.
 */
export function LinkList({
  items,
  framed = false,
  className,
  label,
}: {
  items: LinkListItem[];
  /** Draw its own card edge (when not inside a Panel). */
  framed?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "divide-y divide-border",
        framed && "overflow-clip rounded-xl border border-border bg-card",
        className,
      )}
    >
      {items.map((item) => {
        const body = (
          <>
            {item.icon ? (
              <item.icon
                className="h-[18px] w-[18px] shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-foreground lg:text-[14px]">
                {item.label}
              </span>
              {item.hint ? (
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {item.hint}
                </span>
              ) : null}
            </span>
            {item.badge}
            {item.value !== undefined ? (
              <span
                className={cn(
                  "adm-num shrink-0 text-[15px] font-bold tabular-nums lg:text-[14px]",
                  item.warn ? "text-[var(--adm-warning-ink)]" : "text-foreground",
                )}
              >
                {item.value}
              </span>
            ) : null}
            {item.onClick || item.href ? (
              <ChevronLeft
                className="h-4 w-4 shrink-0 text-muted-foreground/70"
                aria-hidden="true"
              />
            ) : null}
          </>
        );
        const classes =
          "flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-[var(--adm-hover)] lg:min-h-12";
        return (
          <li key={item.key ?? item.label}>
            {item.href ? (
              <a href={item.href} className={classes}>
                {body}
              </a>
            ) : item.onClick ? (
              <button type="button" onClick={item.onClick} className={classes}>
                {body}
              </button>
            ) : (
              <div className={cn(classes, "hover:bg-transparent")}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
