import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { TONE_CLASS, TONE_DOT, type Tone } from "./tones";

/** A short state label: «مكتمل», «بانتظار الدفع». One or two words. */
export function StatusBadge({
  tone = "neutral",
  dot = false,
  children,
  className,
}: {
  tone?: Tone;
  /** A dot before the words — for lists where several badges sit in a column. */
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-bold leading-none",
        TONE_CLASS[tone],
        className,
      )}
    >
      {dot ? (
        <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[tone])} aria-hidden="true" />
      ) : null}
      {children}
    </span>
  );
}
