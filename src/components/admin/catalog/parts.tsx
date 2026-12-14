/**
 * Small pieces the catalogue screens share (products, bundles, pictures,
 * import). They are built on the kit's tokens and stay here until the kit
 * grows its own versions — see the report that introduced them.
 */
import { AlertTriangle, Check, CheckCircle2, Info, Package, XCircle } from "lucide-react";
import type { ChangeEvent, ReactNode, Ref } from "react";

import { cdnImage } from "@/lib/img";
import { cn } from "@/lib/utils";

import { TONE_CLASS, type Tone } from "../kit";

/** A product's picture at list size, or a quiet placeholder. */
export function ProductThumb({
  src,
  size = 40,
  className,
}: {
  src?: string | null;
  size?: 40 | 48 | 56;
  className?: string;
}) {
  const box = size === 56 ? "h-14 w-14" : size === 48 ? "h-12 w-12" : "h-10 w-10";
  if (!src) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground",
          box,
          className,
        )}
        aria-hidden="true"
      >
        <Package className="h-4 w-4" />
      </span>
    );
  }
  return (
    <img
      src={cdnImage(src, { width: size * 2 })}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn("shrink-0 rounded-lg bg-muted object-cover", box, className)}
    />
  );
}

const NOTICE_ICON: Record<"info" | "success" | "warning" | "danger", typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
};

/** A one-paragraph message inside a screen: what happened, what to do. */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={cn(
        "flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[13.5px] leading-relaxed",
        TONE_CLASS[tone as Tone],
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {title ? <p className="font-bold">{title}</p> : null}
        {children ? <div className={cn(title && "mt-0.5")}>{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** A thin determinate bar with its words above it. */
export function ProgressBar({
  value,
  total,
  label,
}: {
  value: number;
  total: number;
  label?: ReactNode;
}) {
  const percent = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      {label ? (
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
          <span className="min-w-0 truncate">{label}</span>
          <span className="adm-num shrink-0 font-bold tabular-nums text-foreground">
            {percent}%
          </span>
        </div>
      ) : null}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total || 100}
        aria-valuenow={value}
      >
        <div
          className="h-full rounded-full bg-foreground transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export interface StepItem {
  label: string;
}

/**
 * Where an import is: «الملف › الفحص › التأكيد › النتيجة». Numbered dots on
 * a line; done steps get a tick, the current one is solid. Reads right to left.
 */
export function Steps({ steps, current }: { steps: StepItem[]; current: number }) {
  return (
    <ol className="flex items-start gap-1" aria-label="خطوات الاستيراد">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step.label}
            className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
            aria-current={active ? "step" : undefined}
          >
            <span className="flex w-full items-center">
              <span
                className={cn("h-px flex-1", index === 0 ? "opacity-0" : "bg-border")}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "adm-num grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold",
                  done && "bg-foreground text-background",
                  active && "bg-foreground text-background ring-4 ring-[var(--adm-selected)]",
                  !done && !active && "border border-border bg-card text-muted-foreground",
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
              </span>
              <span
                className={cn(
                  "h-px flex-1",
                  index === steps.length - 1 ? "opacity-0" : "bg-border",
                )}
                aria-hidden="true"
              />
            </span>
            <span
              className={cn(
                "max-w-full truncate px-0.5 text-[12px] font-semibold",
                active ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A file picker that looks like a drop area and is a real label/input pair. */
export function FilePick({
  id,
  accept,
  disabled,
  fileName,
  prompt,
  hint,
  onFile,
  inputRef,
}: {
  id: string;
  accept: string;
  disabled?: boolean;
  fileName?: string;
  prompt: string;
  hint?: ReactNode;
  onFile: (file: File, event: ChangeEvent<HTMLInputElement>) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-card px-4 py-5 text-center transition-colors hover:bg-[var(--adm-hover)]",
        disabled && "pointer-events-none opacity-55",
      )}
    >
      <span className="max-w-full truncate text-[15px] font-bold text-foreground" dir="auto">
        {fileName || prompt}
      </span>
      {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file, event);
        }}
      />
    </label>
  );
}
