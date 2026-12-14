import { ChevronDown } from "lucide-react";
import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

import { cn } from "@/lib/utils";

import { CONTROL, FieldContext, useFieldControl, type FieldContextValue } from "./fieldControl";

/**
 * A group of fields with a heading — «الأساسيات», «السعر», «الظهور». On a
 * desk the heading and its one-line explanation sit beside the fields.
 */
export function FormSection({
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
        "grid gap-4 border-b border-border py-5 first:pt-0 last:border-b-0 last:pb-0 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8",
        className,
      )}
    >
      <div>
        <h3 id={id} className="text-[15px] font-extrabold text-foreground">
          {title}
        </h3>
        {description ? (
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/**
 * Label, control, hint, error — in that order. `inline` puts the label at the
 * start and the control at the end of one row (switches, checkboxes).
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  inline = false,
  children,
  className,
  id: idProp,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  inline?: boolean;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const auto = useId();
  const id = idProp ?? auto;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  const value: FieldContextValue = { id, describedBy, invalid: Boolean(error), required };

  const labelNode = (
    <label htmlFor={id} className="text-[14px] font-bold text-foreground">
      {label}
      {required ? (
        <>
          <span className="ms-1 text-[var(--adm-danger-ink)]" aria-hidden="true">
            *
          </span>
          <span className="sr-only"> (مطلوب)</span>
        </>
      ) : null}
    </label>
  );

  return (
    <FieldContext.Provider value={value}>
      <div
        className={cn(
          inline ? "flex min-h-11 items-start justify-between gap-4" : "space-y-1.5",
          className,
        )}
      >
        {inline ? (
          <div className="min-w-0 pt-2.5">
            {labelNode}
            {hint ? (
              <p id={hintId} className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
                {hint}
              </p>
            ) : null}
            {error ? (
              <p
                id={errorId}
                className="mt-0.5 text-[12.5px] font-semibold text-[var(--adm-danger-ink)]"
              >
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          labelNode
        )}
        {inline ? <div className="shrink-0 pt-1.5">{children}</div> : children}
        {!inline && error ? (
          <p id={errorId} className="text-[12.5px] font-semibold text-[var(--adm-danger-ink)]">
            {error}
          </p>
        ) : null}
        {!inline && hint ? (
          <p id={hintId} className="text-[12.5px] leading-relaxed text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Text or an icon inside the field at the start: a search glass. */
  start?: ReactNode;
  /** Text inside the field at the end: «د.ع», «%». */
  end?: ReactNode;
}

/** A one-line field. Numbers, codes and phones: pass `dir="ltr"` and `inputMode`. */
export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { start, end, className, ...rest },
  ref,
) {
  const field = useFieldControl();
  const input = (
    <input
      ref={ref}
      {...field}
      {...rest}
      className={cn(
        CONTROL,
        "h-11 px-3 lg:h-10",
        start ? "ps-10" : null,
        end ? "pe-12" : null,
        className,
      )}
    />
  );
  if (!start && !end) return input;
  /*
    The wrapper takes the field's own direction: the padding (ps/pe) follows
    the input's `dir`, so the start/end pieces must be placed by the same one,
    or a `dir="ltr"` price field puts «د.ع» on top of the number.
  */
  return (
    <div className="relative" dir={rest.dir}>
      {start ? (
        <span className="pointer-events-none absolute inset-y-0 start-0 grid w-10 place-items-center text-muted-foreground">
          {start}
        </span>
      ) : null}
      {input}
      {end ? (
        <span className="pointer-events-none absolute inset-y-0 end-0 grid min-w-11 place-items-center px-2 text-[13px] font-semibold text-muted-foreground">
          {end}
        </span>
      ) : null}
    </div>
  );
});

/** Several lines. Grows with `rows`; resizes vertically only. */
export const TextArea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function TextArea({ className, rows = 4, ...rest }, ref) {
  const field = useFieldControl();
  return (
    <textarea
      ref={ref}
      rows={rows}
      {...field}
      {...rest}
      className={cn(CONTROL, "min-h-[88px] resize-y px-3 py-2.5 leading-relaxed", className)}
    />
  );
});

/**
 * A native select — on a phone it opens the system picker, which is the
 * easiest list a thumb can use. Pass `<option>`s as children.
 */
export const SelectInput = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function SelectInput({ className, children, ...rest }, ref) {
    const field = useFieldControl();
    return (
      <div className="relative">
        <select
          ref={ref}
          {...field}
          {...rest}
          className={cn(CONTROL, "h-11 appearance-none pe-10 ps-3 lg:h-10", className)}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
    );
  },
);

/** On/off that takes effect as part of the form (saved with the SaveBar). */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Only when not inside a `Field` (which names it already). */
  label?: string;
}) {
  const field = useFieldControl();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      {...field}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-transparent transition-colors disabled:opacity-50",
        checked
          ? "bg-[var(--adm-success)]"
          : "bg-[color-mix(in_oklab,var(--foreground)_18%,transparent)]",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0.5 h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-[inset-inline-start] duration-200",
          checked ? "start-[calc(100%-24px)]" : "start-0.5",
        )}
      />
    </button>
  );
}

/** A checkbox with a 44px hit area; the label is the Field's or `label`. */
export function Checkbox({
  checked,
  onChange,
  disabled,
  label,
  indeterminate = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  indeterminate?: boolean;
}) {
  const field = useFieldControl();
  return (
    <span className="relative grid h-11 w-11 shrink-0 place-items-center lg:h-8 lg:w-8">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        ref={(node) => {
          if (node) node.indeterminate = indeterminate;
        }}
        onChange={(event) => onChange(event.target.checked)}
        onClick={(event) => event.stopPropagation()}
        {...field}
        className="h-[18px] w-[18px] cursor-pointer accent-[var(--foreground)] before:absolute before:inset-0 before:content-['']"
      />
    </span>
  );
}
