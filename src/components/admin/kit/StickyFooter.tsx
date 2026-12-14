import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A bar fixed to the bottom of the work area — above the phone's bottom
 * navigation, beside the desk's sidebar. The shell publishes both sizes as
 * `--adm-dock-h` and `--adm-side-w`, so this never covers either.
 *
 * Render a `StickyFooterSpacer` at the end of the page content too, or the
 * last row hides under the bar.
 */
export function StickyFooter({
  children,
  className,
  phoneOnly = false,
  label,
}: {
  children: ReactNode;
  className?: string;
  /** Hidden on a desk (where the action already sits in the page header). */
  phoneOnly?: boolean;
  /** Names the bar for screen readers when it holds more than one button. */
  label?: string;
}) {
  return (
    <div
      role={label ? "region" : undefined}
      aria-label={label}
      className={cn(
        "fixed inset-x-0 bottom-[var(--adm-dock-h,0px)] z-40 border-t border-border bg-card px-4 py-2.5",
        "lg:start-[var(--adm-side-w,0px)] lg:px-6",
        phoneOnly && "lg:hidden",
        className,
      )}
    >
      <div className="mx-auto flex w-full max-w-[1200px] items-center gap-2">{children}</div>
    </div>
  );
}

/** Room at the end of the content for a `StickyFooter`. */
export function StickyFooterSpacer({ phoneOnly = false }: { phoneOnly?: boolean }) {
  return <div aria-hidden="true" className={cn("h-20", phoneOnly && "lg:hidden")} />;
}
