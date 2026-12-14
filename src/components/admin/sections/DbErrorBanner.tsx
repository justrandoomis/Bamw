import { AlertTriangle, RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils";

import { Button } from "../kit";

/**
 * The read-only notice, with the reason and a way out.
 *
 * A banner that only says "something failed" leaves an admin with nothing to
 * do and nothing to report, so this carries the status, the server's error
 * reference and which binding the diagnostics endpoint says is down — and a
 * button, because an outage that ends should not need a page reload.
 */
export function DbErrorBanner({
  message,
  detail,
  isRetrying,
  onRetry,
  className,
}: {
  message: string;
  detail: string;
  isRetrying: boolean;
  onRetry: () => void;
  className: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-3 rounded-xl border border-[color-mix(in_oklab,var(--adm-danger)_35%,transparent)] bg-[var(--adm-danger-tint)] p-3 text-[var(--adm-danger-ink)]",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-bold leading-snug">{message}</p>
        {detail ? (
          <p dir="ltr" className="mt-1 break-all text-end font-mono text-[11.5px] opacity-80">
            {detail}
          </p>
        ) : null}
      </div>
      <Button
        variant="secondary"
        size="sm"
        icon={RefreshCw}
        loading={isRetrying}
        onClick={onRetry}
        className="shrink-0"
      >
        {isRetrying ? "جارٍ…" : "إعادة المحاولة"}
      </Button>
    </div>
  );
}
