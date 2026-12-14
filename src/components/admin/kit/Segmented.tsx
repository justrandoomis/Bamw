import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { tabPanelId } from "./a11y";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Plain-text name when `label` is not text (an icon). */
  ariaLabel?: string;
  count?: number;
}

/*
  Arrow keys move through the options. In Arabic the row reads right to left,
  so ArrowLeft is «next» — the key points the way the eye travels.
*/
function moveFocus<T extends string>(
  event: KeyboardEvent,
  options: SegmentOption<T>[],
  current: T,
  pick: (value: T) => void,
  container: HTMLElement | null,
) {
  const rtl = container ? getComputedStyle(container).direction === "rtl" : true;
  const next = rtl ? "ArrowLeft" : "ArrowRight";
  const prev = rtl ? "ArrowRight" : "ArrowLeft";
  const index = options.findIndex((o) => o.value === current);
  let target = -1;
  if (event.key === next) target = (index + 1) % options.length;
  else if (event.key === prev) target = (index - 1 + options.length) % options.length;
  else if (event.key === "Home") target = 0;
  else if (event.key === "End") target = options.length - 1;
  if (target < 0) return;
  event.preventDefault();
  pick(options[target]!.value);
  container?.querySelectorAll<HTMLElement>("[data-segment]")[target]?.focus();
}

/**
 * Two to five choices that switch a view in place: a period, a mode, list or
 * grid. A pressed track with the chosen option raised — flat here: a plain
 * card face on a muted track.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  block = false,
  className,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers: «المدة». */
  label: string;
  /** Stretch across the row (phones). */
  block?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => moveFocus(event, options, value, onChange, ref.current)}
      className={cn(
        "inline-flex rounded-lg border border-border bg-muted p-0.5",
        /* Full width on a phone; on a desk it keeps its own size. */
        block && "flex w-full lg:inline-flex lg:w-auto",
        className,
      )}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.ariaLabel}
            tabIndex={checked ? 0 : -1}
            data-segment=""
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-10 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[14px] font-bold transition-colors lg:h-8 lg:text-[13px]",
              block && "flex-1",
              checked
                ? "bg-card text-foreground ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className="adm-num text-[12px] font-semibold text-muted-foreground tabular-nums">
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface TabItem<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/**
 * Sections of one record or one screen: «التفاصيل · الطلبات · السجل».
 * An underlined row that scrolls sideways on a phone when it is long. Render
 * the panel yourself with `id={tabPanelId(idPrefix, value)}` and
 * `role="tabpanel"`.
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
  className,
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  idPrefix?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fallback = useId();
  const prefix = idPrefix ?? fallback;
  const options = tabs.map((t) => ({ value: t.value, label: t.label }));
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => moveFocus(event, options, value, onChange, ref.current)}
      className={cn(
        "-mx-4 flex gap-1 overflow-x-auto border-b border-border px-4 no-scrollbar lg:mx-0 lg:px-0",
        className,
      )}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.value}`}
            aria-selected={selected}
            aria-controls={tabPanelId(prefix, tab.value)}
            tabIndex={selected ? 0 : -1}
            data-segment=""
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[14.5px] font-bold transition-colors lg:h-10 lg:text-[14px]",
              selected
                ? "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="adm-num rounded-full bg-muted px-1.5 text-[11.5px] font-bold tabular-nums">
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
