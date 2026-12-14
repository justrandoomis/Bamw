import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * What a list says when it has nothing: what is missing, in one line, and the
 * one thing to do about it. «لا طلبات بعد.» — not an apology, not a mascot.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /** Inside a panel or a card list: less air. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "gap-1.5 px-4 py-8" : "gap-2 px-6 py-14",
        className,
      )}
    >
      <span
        className={cn(
          "grid place-items-center rounded-full bg-muted text-muted-foreground",
          compact ? "mb-1 h-10 w-10" : "mb-2 h-12 w-12",
        )}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-[15px] font-bold text-foreground">{title}</p>
      {description ? (
        <p className="max-w-[40ch] text-[13.5px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}
