import { ArrowDownRight, ArrowUpRight, ChevronLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Skeleton } from "./Skeleton";
import { TONE_DOT, type Tone } from "./tones";

export interface StatTrend {
  /** Already formatted: «+12%», «−3 طلبات». */
  label: string;
  direction: "up" | "down" | "flat";
  /** Is this direction good news? Decides green or red. Default: up is good. */
  good?: boolean;
}

/**
 * One number and what it is. Calm by default; `tone` adds a dot that says
 * the number wants attention (warning: something waits). With `onClick` the
 * whole tile is a button to the screen that explains or clears the number.
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  trend,
  onClick,
  loading = false,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  trend?: StatTrend;
  onClick?: () => void;
  loading?: boolean;
  className?: string;
}) {
  const good = trend ? (trend.good ?? trend.direction !== "down") : true;
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
        {tone ? (
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", TONE_DOT[tone])}
            aria-hidden="true"
          />
        ) : Icon ? (
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {onClick ? (
          <ChevronLeft className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
        ) : null}
      </span>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-20" />
      ) : (
        <span className="mt-1 block text-[24px] font-extrabold leading-tight tracking-[-0.01em] text-foreground tabular-nums lg:text-[26px]">
          {value}
        </span>
      )}
      {trend || hint ? (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-bold",
                trend.direction === "flat"
                  ? "text-muted-foreground"
                  : good
                    ? "text-[var(--adm-success-ink)]"
                    : "text-[var(--adm-danger-ink)]",
              )}
            >
              {trend.direction === "up" ? (
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : trend.direction === "down" ? (
                <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : null}
              <span className="adm-num">{trend.label}</span>
            </span>
          ) : null}
          {hint ? <span className="min-w-0">{hint}</span> : null}
        </span>
      ) : null}
    </>
  );
  const classes = cn("flex min-h-[92px] flex-col bg-card p-4 text-start", className);
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(classes, "transition-colors hover:bg-[var(--adm-hover)]")}
      >
        {body}
      </button>
    );
  }
  return <div className={classes}>{body}</div>;
}

/**
 * Tiles side by side, separated by hairlines inside one border: two across on
 * a phone, up to four on a desk.
 */
export function StatRow({
  children,
  columns = 4,
  className,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-clip rounded-xl border border-border bg-border",
        /* An odd tile out on a phone spans the row rather than leaving a hole. */
        "[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1",
        columns === 3 && "lg:grid-cols-3",
        columns === 4 && "lg:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}
