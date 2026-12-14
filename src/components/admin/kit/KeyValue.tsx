import { Copy } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

export interface KeyValueItem {
  label: string;
  value: ReactNode;
  /** Small grey line under the value. */
  hint?: ReactNode;
  /** Text a copy button puts on the clipboard (a code, a phone number). */
  copy?: string;
  /** Numbers, codes, IDs: left-to-right and tabular. */
  ltr?: boolean;
}

/**
 * Facts about one record — an order, a member, a payment — as label/value
 * rows. On a phone the label sits at the start and the value at the end of
 * the same row; `columns={2}` puts two rows side by side on a desk.
 */
export function KeyValue({
  items,
  columns = 1,
  className,
}: {
  items: KeyValueItem[];
  columns?: 1 | 2;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid divide-y divide-border",
        columns === 2 && "lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0",
        className,
      )}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(
            "flex min-h-11 items-start justify-between gap-4 py-2.5",
            columns === 2 && "lg:border-b lg:border-border",
          )}
        >
          <dt className="shrink-0 pt-0.5 text-[13.5px] text-muted-foreground">{item.label}</dt>
          <dd className="flex min-w-0 items-start gap-1 text-end">
            <span className="min-w-0">
              <span
                dir={item.ltr ? "ltr" : undefined}
                className={cn(
                  "block break-words text-[14.5px] font-semibold text-foreground",
                  item.ltr && "adm-num tabular-nums",
                )}
              >
                {item.value}
              </span>
              {item.hint ? (
                <span className="mt-0.5 block text-[12px] text-muted-foreground">{item.hint}</span>
              ) : null}
            </span>
            {item.copy ? (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(item.copy!).then(
                    () => toast.success("تم النسخ"),
                    () => toast.error("تعذّر النسخ"),
                  );
                }}
                aria-label={`نسخ ${item.label}`}
                className="-my-2 -me-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-[var(--adm-hover)] hover:text-foreground"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
