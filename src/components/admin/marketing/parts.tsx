import { Check, Copy } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { Button, Field, IconButton, Sheet, TextInput } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

import { copyText } from "./copy";

/*
  Small pieces the offers screens share. They are built from the kit and live
  here rather than in it; each is a candidate for the kit if another area
  needs the same thing.
*/

/**
 * A titled group of fields inside a Sheet. The kit's FormSection puts its
 * heading beside the fields from `lg` (a viewport breakpoint), which squeezes
 * the fields inside a 440–600px drawer; this one always stacks.
 */
export function SheetSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "space-y-4 border-b border-border py-5 first:pt-1 last:border-b-0 last:pb-1",
        className,
      )}
    >
      <div>
        <h3 id={id} className="text-[15px] font-extrabold text-foreground">
          {title}
        </h3>
        {description ? (
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** One option of a radio group, as a full-width row with a hint (≥ 52px). */
export function ChoiceRow({
  name,
  checked,
  onSelect,
  title,
  hint,
  disabled = false,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        "flex min-h-[52px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
        checked
          ? "border-foreground/40 bg-[var(--adm-selected)]"
          : "border-border hover:bg-[var(--adm-hover)]",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className="mt-1 h-[18px] w-[18px] shrink-0 accent-[var(--foreground)]"
      />
      <span className="min-w-0">
        <span className="block text-[14.5px] font-bold text-foreground lg:text-[14px]">
          {title}
        </span>
        {hint ? (
          <span className="block text-[13px] leading-relaxed text-muted-foreground">{hint}</span>
        ) : null}
      </span>
    </label>
  );
}

/** A pill that toggles one choice of several (percent presets, categories). */
export function Chip({
  on,
  onClick,
  children,
  ltr = false,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  ltr?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      dir={ltr ? "ltr" : undefined}
      className={cn(
        "inline-flex h-11 min-w-11 items-center justify-center rounded-full border px-3.5 text-[14px] font-bold tabular-nums transition-colors lg:h-8 lg:text-[13px]",
        on
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-card text-foreground hover:bg-[var(--adm-hover)]",
      )}
    >
      {children}
    </button>
  );
}

/** Copy a code; the icon turns into a tick for a moment. Stops the row's click. */
export function CopyButton({
  text,
  label = "نسخ",
  done,
}: {
  text: string;
  label?: string;
  done?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      icon={copied ? Check : Copy}
      label={label}
      onClick={(event) => {
        event.stopPropagation();
        void copyText(text, done ?? `نُسخ ${text}`).then((ok) => ok && setCopied(true));
      }}
    />
  );
}

/**
 * Asks why before a ticket or a winner is set aside — the reason is kept on
 * the record. Replaces `window.prompt`, which a phone draws as a bare system
 * box with no way to see what is being removed.
 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  initialReason,
  confirmLabel,
  busy = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  initialReason: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState(initialReason);
  useEffect(() => {
    if (open) setReason(initialReason);
  }, [open, initialReason]);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            تراجع
          </Button>
          <Button variant="danger" block loading={busy} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="py-2">
        <Field label="السبب" hint="يُحفظ مع السجل.">
          <TextInput value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

/** A quiet line of explanation above a list — what the screen does, in one or two sentences. */
export function Note({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "warning";
}) {
  return (
    <p
      className={cn(
        "rounded-lg border px-3 py-2.5 text-[13px] leading-relaxed",
        tone === "warning"
          ? "border-[color-mix(in_oklab,var(--adm-warning)_35%,transparent)] bg-[var(--adm-warning-tint)] text-[var(--adm-warning-ink)]"
          : "border-border bg-card text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
