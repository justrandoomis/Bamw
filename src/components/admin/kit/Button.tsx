import { Loader2, type LucideIcon } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerQuiet";
export type ButtonSize = "md" | "sm";

const VARIANTS: Record<ButtonVariant, string> = {
  /* Brand red — the one main action on a screen. */
  primary:
    "bg-[var(--adm-accent)] text-[var(--adm-accent-fg)] hover:brightness-[0.94] disabled:hover:brightness-100",
  secondary: "border border-border bg-card text-foreground hover:bg-[var(--adm-hover)]",
  ghost: "text-foreground hover:bg-[var(--adm-hover)]",
  danger: "bg-[var(--adm-danger-fill)] text-white hover:brightness-[0.94]",
  dangerQuiet:
    "border border-border bg-card text-[var(--adm-danger-ink)] hover:bg-[var(--adm-danger-tint)]",
};

/* 44px on a phone (a thumb), a little tighter on a desk (a pointer). */
const SIZES: Record<ButtonSize, string> = {
  md: "h-11 gap-2 px-4 text-[15px] lg:h-10 lg:text-[14px]",
  sm: "h-11 gap-1.5 px-3 text-[14px] lg:h-8 lg:px-2.5 lg:text-[13px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  /** Shows a spinner and blocks the button. */
  loading?: boolean;
  /** Stretch to the row (phone bottom bars). */
  block?: boolean;
  children?: ReactNode;
}

/**
 * The admin's button. `primary` is brand red and there is at most one per
 * screen; everything else is `secondary` (outlined) or `ghost`.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    icon: Icon,
    loading = false,
    block = false,
    disabled,
    className,
    children,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-lg font-bold transition-[background-color,filter,color] disabled:cursor-not-allowed disabled:opacity-55",
        VARIANTS[variant],
        SIZES[size],
        block && "w-full min-w-0 flex-1 shrink",
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : Icon ? (
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Required: an icon alone says nothing to a screen reader. */
  label: string;
  variant?: "ghost" | "secondary";
  /** A count drawn on the corner. */
  badge?: number;
}

/** A square 44px icon button (40px on a desk) with its name for screen readers. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = "ghost", badge, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "relative grid h-11 w-11 shrink-0 place-items-center rounded-lg text-foreground transition-colors disabled:opacity-50 lg:h-10 lg:w-10",
        variant === "secondary"
          ? "border border-border bg-card hover:bg-[var(--adm-hover)]"
          : "hover:bg-[var(--adm-hover)]",
        className,
      )}
      {...rest}
    >
      <Icon className="h-5 w-5 lg:h-[18px] lg:w-[18px]" aria-hidden="true" />
      {badge ? (
        <span
          aria-hidden="true"
          className="adm-num absolute -top-0.5 end-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--adm-accent)] px-1 text-[10.5px] font-bold leading-none text-[var(--adm-accent-fg)]"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </button>
  );
});
