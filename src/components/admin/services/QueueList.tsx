import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState, LoadingLabel, Segmented, Skeleton } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

/**
 * A work queue: each row says what it is and carries its next action as a
 * button you can reach without opening anything. Tapping the row itself opens
 * the full record (a sheet). Used by the request, trade, review, used-market
 * and game-request screens.
 *
 * Local to these screens for now — a candidate for the kit: DataList's phone
 * card is one big button, so it cannot hold the action buttons a queue needs.
 */
export interface QueueRow {
  leading?: ReactNode;
  title: ReactNode;
  /** A StatusBadge beside the title. */
  badge?: ReactNode;
  subtitle?: ReactNode;
  /** Small grey facts: «قبل 5 د · علي حسن». */
  meta?: ReactNode;
  /** A number that matters (a price) at the end. */
  trailing?: ReactNode;
  /** One or two buttons: the next step. */
  actions?: ReactNode;
  /** Opens the full record. */
  onOpen?: () => void;
  /** Accessible name for the open button. */
  openLabel?: string;
}

export function QueueList<Row>({
  label,
  rows,
  rowKey,
  row,
  loading = false,
  empty,
  activeKey,
  footer,
}: {
  label: string;
  rows: Row[];
  rowKey: (row: Row) => string;
  row: (row: Row) => QueueRow;
  loading?: boolean;
  empty?: ReactNode;
  activeKey?: string | null;
  footer?: ReactNode;
}) {
  if (loading && rows.length === 0) {
    return (
      <div className="overflow-clip rounded-xl border border-border bg-card" aria-busy="true">
        <ul aria-label={label} className="divide-y divide-border">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="space-y-2 px-4 py-4">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </li>
          ))}
        </ul>
        <LoadingLabel />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card">
        {empty ?? <EmptyState compact title="لا شيء هنا" />}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        className={cn(
          "relative overflow-clip rounded-xl border border-border bg-card",
          loading && "opacity-70",
        )}
      >
        <ul aria-label={label} className="divide-y divide-border">
          {rows.map((item) => {
            const key = rowKey(item);
            const spec = row(item);
            const body = (
              <>
                {spec.leading ? <span className="shrink-0">{spec.leading}</span> : null}
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span dir="auto" className="min-w-0 truncate font-semibold text-foreground">
                      {spec.title}
                    </span>
                    {spec.badge}
                  </span>
                  {spec.subtitle ? (
                    <span className="block truncate text-[13.5px] text-foreground/80">
                      {spec.subtitle}
                    </span>
                  ) : null}
                  {spec.meta ? (
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {spec.meta}
                    </span>
                  ) : null}
                </span>
                {spec.trailing ? (
                  <span className="shrink-0 text-end font-bold">{spec.trailing}</span>
                ) : null}
                {spec.onOpen ? (
                  <ChevronLeft
                    className="h-4 w-4 shrink-0 self-center text-muted-foreground/70"
                    aria-hidden="true"
                  />
                ) : null}
              </>
            );
            return (
              <li
                key={key}
                className={cn(
                  "flex flex-col md:flex-row md:items-center",
                  activeKey === key && "bg-[var(--adm-selected)]",
                )}
              >
                {spec.onOpen ? (
                  <button
                    type="button"
                    onClick={spec.onOpen}
                    aria-label={spec.openLabel}
                    className="flex min-h-[60px] min-w-0 flex-1 items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-[var(--adm-hover)] active:bg-[var(--adm-hover)]"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex min-h-[60px] min-w-0 flex-1 items-start gap-3 px-4 py-3">
                    {body}
                  </div>
                )}
                {spec.actions ? (
                  <div className="flex flex-wrap items-center gap-2 px-4 pb-3 md:shrink-0 md:py-3 md:ps-0">
                    {spec.actions}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
      {footer}
    </div>
  );
}

/** The stages of a queue, as a switch with counts: new → in progress → done. */
export function QueueStages<T extends string>({
  value,
  onChange,
  stages,
  label = "المرحلة",
}: {
  value: T;
  onChange: (value: T) => void;
  stages: { value: T; label: string; count?: number }[];
  label?: string;
}) {
  return (
    <Segmented<T>
      label={label}
      value={value}
      onChange={onChange}
      block
      className="md:inline-flex md:w-auto md:min-w-[420px]"
      options={stages.map((s) => ({ value: s.value, label: s.label, count: s.count }))}
    />
  );
}
