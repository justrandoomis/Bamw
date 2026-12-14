/**
 * Small building blocks of the product editor, on top of the admin kit.
 *
 * The kit has the fields, panels and buttons; what lives here is what only
 * the editor needs: a dinar field that writes a number (the product's own
 * price) or a digit string (an option's price, where empty means «use the
 * product's price»), the editor's own tab row (which marks a tab that needs
 * attention), a row of small facts, a chip and an inline notice.
 */
import { AlertTriangle, Info } from "lucide-react";
import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { CONTROL, formatMoney, tabPanelId, useFieldControl } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export function fmtIqd(n: number): string {
  return formatMoney(Number(n) || 0);
}

/** Arabic-Indic digits typed on an Arabic keyboard count too; anything else is dropped. */
export function digitsOnly(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, "");
}

const MONEY_CONTROL = cn(
  CONTROL,
  "h-11 pl-3 pr-12 text-left text-[16px] font-bold tabular-nums lg:h-10 lg:text-[15px]",
);

function MoneyShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative" dir="ltr">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-0 grid min-w-11 place-items-center px-2 text-[13px] font-semibold text-muted-foreground">
        د.ع
      </span>
    </div>
  );
}

/**
 * The product's own dinar amount: «7,000 د.ع» while typing, a number in the
 * form (0 when empty). A text field, so the separator shows and a mouse wheel
 * over the field cannot nudge a price.
 */
export function MoneyInput({
  value,
  onChange,
  placeholder,
  disabled,
  className,
}: {
  value: number | string | undefined;
  onChange: (next: number) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Kept for call sites written for the old number field; typing is free. */
  step?: number;
}) {
  const field = useFieldControl();
  const n = Number(value);
  const shown = Number.isFinite(n) && n > 0 ? n.toLocaleString("en-US") : "";
  return (
    <MoneyShell>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        {...field}
        disabled={disabled}
        className={cn(MONEY_CONTROL, className)}
        value={shown}
        onChange={(e) => {
          const digits = digitsOnly(e.target.value);
          onChange(digits === "" ? 0 : Number(digits));
        }}
        placeholder={placeholder}
      />
    </MoneyShell>
  );
}

/**
 * An option's dinar amount. Stored as the digit string the old number field
 * wrote («25000»), and empty stays empty — empty means «use the product's
 * price», which a 0 would not.
 */
export function AmountInput({
  value,
  onChange,
  placeholder,
  className,
  "aria-label": ariaLabel,
}: {
  value: number | string | undefined | null;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const field = useFieldControl();
  const raw = value === undefined || value === null ? "" : String(value).trim();
  const n = Number(raw);
  const shown =
    raw === "" ? "" : Number.isFinite(n) ? n.toLocaleString("en-US") : digitsOnly(raw);
  return (
    <MoneyShell>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        aria-label={ariaLabel}
        {...field}
        className={cn(MONEY_CONTROL, "text-[15px] lg:text-[14px]", className)}
        value={shown}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
        placeholder={placeholder}
      />
    </MoneyShell>
  );
}

export interface EditorTab {
  id: string;
  label: string;
  /** A dot after the label: this tab holds something to look at. */
  attention?: boolean;
}

/*
  The editor's parts. The kit's Tabs, plus a dot for a tab that needs a look
  (the performance table not filled in yet), which the kit has no slot for.
  Arrow keys move like the kit's: ArrowLeft is «next» in Arabic.
*/
export function EditorTabs({
  tabs,
  value,
  onChange,
  idPrefix,
  className,
}: {
  tabs: EditorTab[];
  value: string;
  onChange: (id: string) => void;
  idPrefix: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const index = tabs.findIndex((t) => t.id === value);
    let target = -1;
    if (event.key === "ArrowLeft") target = (index + 1) % tabs.length;
    else if (event.key === "ArrowRight") target = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = tabs.length - 1;
    if (target < 0) return;
    event.preventDefault();
    onChange(tabs[target]!.id);
    ref.current?.querySelectorAll<HTMLElement>("[role=tab]")[target]?.focus();
  };
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label="أقسام المنتج"
      onKeyDown={onKeyDown}
      className={cn("flex gap-1 overflow-x-auto no-scrollbar", className)}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={tabPanelId(idPrefix, tab.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              "relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[14.5px] font-bold transition-colors lg:h-10 lg:text-[14px]",
              selected
                ? "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.attention ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--adm-warning)]"
                />
                <span className="sr-only"> (ناقص)</span>
              </>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The panel of one tab: mounted always, shown when selected. */
export function TabPanel({
  idPrefix,
  id,
  active,
  children,
}: {
  idPrefix: string;
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  /*
    Hidden, not unmounted: the options and performance editors tidy the stored
    record when they mount, and that settling is taken as the starting point
    of «unsaved changes». Mounting them later would count as an edit.
  */
  return (
    <div
      role="tabpanel"
      id={tabPanelId(idPrefix, id)}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      hidden={!active}
      className="space-y-4"
    >
      {children}
    </div>
  );
}

/** Two or three small facts in a row: الربح · الهامش · الخصم. */
export function Facts({
  items,
}: {
  items: { label: string; value: ReactNode; tone?: "good" | "bad" | "warn" }[];
}) {
  return (
    <dl
      className="grid gap-px overflow-hidden rounded-lg border border-border bg-border"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 bg-card px-3 py-2">
          <dt className="truncate text-[12.5px] text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              "adm-num truncate text-[15px] font-bold tabular-nums text-foreground lg:text-[14px]",
              item.tone === "good" && "text-[var(--adm-success-ink)]",
              item.tone === "bad" && "text-[var(--adm-danger-ink)]",
              item.tone === "warn" && "text-[var(--adm-warning-ink)]",
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A pressed/unpressed chip: a genre, a quick description. 44px tall on a phone. */
export function Chip({
  pressed,
  onClick,
  children,
  className,
}: {
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors lg:h-8 lg:px-3 lg:text-[13px]",
        pressed
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-card text-foreground hover:bg-[var(--adm-hover)]",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** One line that needs reading, inside a panel. Not a toast, not a banner. */
export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "warning" | "danger";
  children: ReactNode;
  className?: string;
}) {
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2.5 text-[13.5px] font-semibold leading-relaxed",
        tone === "info" && "bg-[var(--adm-info-tint)] text-[var(--adm-info-ink)]",
        tone === "warning" && "bg-[var(--adm-warning-tint)] text-[var(--adm-warning-ink)]",
        tone === "danger" && "bg-[var(--adm-danger-tint)] text-[var(--adm-danger-ink)]",
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
