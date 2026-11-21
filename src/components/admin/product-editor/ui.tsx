/**
 * Small building blocks for the product editor.
 *
 * One look for every field: a short Arabic label, an optional hint under it,
 * and the control. The English names that used to sit in every label
 * ("(Release Date)", "(Game Size)") are gone — the shop's staff read Arabic,
 * and a label that says the same thing twice is read twice.
 */
import React from "react";
import { cn } from "@/lib/utils";

export const inputCls =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none transition-colors focus:border-foreground/60 placeholder:text-muted-foreground/60 disabled:opacity-50";

export function Section({
  id,
  title,
  description,
  icon: Icon,
  actions,
  children,
  className,
}: {
  id?: string;
  title: string;
  description?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      className={cn("rounded-2xl border border-border bg-card p-4 sm:p-5 scroll-mt-32", className)}
    >
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-foreground">
            {Icon ? <Icon className="h-4 w-4 text-muted-foreground" /> : null}
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  required,
  className,
  children,
  aside,
}: {
  label: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
  /** Something small at the label's far end: a counter, a link. */
  aside?: React.ReactNode;
}) {
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-foreground">
          {label}
          {required ? <span className="ms-1 text-red-500">*</span> : null}
        </label>
        {aside ? <span className="text-[11px] text-muted-foreground">{aside}</span> : null}
      </div>
      {children}
      {hint ? (
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** A real on/off switch, labelled, instead of a bare checkbox. */
export function Toggle({
  checked,
  onChange,
  label,
  description,
  tone = "default",
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: React.ReactNode;
  tone?: "default" | "warn";
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2.5 text-start transition-colors hover:bg-muted/40",
        className,
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors",
          checked ? (tone === "warn" ? "bg-amber-500" : "bg-emerald-500") : "bg-muted",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
            checked ? "start-[22px]" : "start-0.5",
          )}
        />
      </span>
    </button>
  );
}

/**
 * A dinar amount, written the way the shop prints it: «7,000 د.ع».
 *
 * A text field rather than `type="number"`, so the thousands separator can be
 * shown while typing and a mouse wheel over the field cannot nudge a price.
 */
export function MoneyInput({
  value,
  onChange,
  placeholder,
  className,
  emphasis,
  disabled,
}: {
  value: number | string | undefined;
  onChange: (next: number) => void;
  placeholder?: string;
  className?: string;
  emphasis?: "sale" | "muted";
  /** Kept for call sites written for the old number field; typing is free. */
  step?: number;
  disabled?: boolean;
}) {
  const n = Number(value);
  const shown = Number.isFinite(n) && n > 0 ? n.toLocaleString("en-US") : "";
  return (
    <div className="relative" dir="ltr">
      <input
        type="text"
        inputMode="numeric"
        dir="ltr"
        disabled={disabled}
        className={cn(
          inputCls,
          "pr-12 text-left text-base font-bold tabular-nums",
          emphasis === "sale" && "text-emerald-600 dark:text-emerald-400",
          emphasis === "muted" && "text-muted-foreground",
          className,
        )}
        value={shown}
        onChange={(e) => {
          // Arabic-Indic digits typed on an Arabic keyboard count too.
          const digits = e.target.value
            .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
            .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
            .replace(/[^0-9]/g, "");
          onChange(digits === "" ? 0 : Number(digits));
        }}
        placeholder={placeholder}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
        د.ع
      </span>
    </div>
  );
}

/** Pressed track with the chosen segment raised — the shop's segmented control. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <div className={cn("inline-flex flex-wrap gap-1 rounded-xl bg-muted/70 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
            value === o.value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function fmtIqd(n: number): string {
  return `${Math.round(Number(n) || 0).toLocaleString("en-US")} د.ع`;
}
