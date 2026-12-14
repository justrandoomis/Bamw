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
      className={`${className} rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-[13px] text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">{message}</span>
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="rounded-md border border-red-400 px-3 py-1 text-[12px] font-bold transition-colors hover:bg-red-100 disabled:opacity-50 dark:hover:bg-red-500/20"
        >
          {isRetrying ? "جارٍ إعادة المحاولة..." : "إعادة المحاولة"}
        </button>
      </div>
      {detail && (
        <p className="mt-1 font-mono text-[11px] opacity-80" dir="ltr">
          {detail}
        </p>
      )}
    </div>
  );
}
