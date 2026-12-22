/** The parent grid always reserves the same track, even when idle. */
export function TypingIndicator({ label, active = true }: { label: string; active?: boolean }) {
  return (
    <span
      data-typing="header"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`inline-flex min-w-0 items-center justify-center gap-1 whitespace-nowrap text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 motion-safe:transition-opacity motion-safe:duration-150 [grid-area:1/1] ${active ? "opacity-100" : "opacity-0 pointer-events-none"}`}
    >
      <span aria-hidden={!active} className="truncate">
        {label}
      </span>
      <span
        aria-hidden="true"
        className={
          active
            ? "size-1.5 shrink-0 rounded-full bg-current motion-safe:animate-pulse"
            : "size-1.5 shrink-0"
        }
      />
    </span>
  );
}
