import { createContext, useContext } from "react";

/*
  A Field names its control: the label, the hint and the error are wired to
  whatever input sits inside it (id, aria-describedby, aria-invalid,
  required) through context, so a page never writes an id by hand.
*/
export interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}
export const FieldContext = createContext<FieldContextValue | null>(null);

/** For a custom control inside a `Field`: the id and aria wiring it should carry. */
export function useFieldControl() {
  const field = useContext(FieldContext);
  if (!field) return {};
  return {
    id: field.id,
    "aria-describedby": field.describedBy,
    "aria-invalid": field.invalid || undefined,
    "aria-required": field.required || undefined,
  } as const;
}

/** The shared look of every text-like control. */
export const CONTROL =
  "w-full rounded-lg border border-input bg-card text-[15px] text-foreground transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus:border-[var(--ring)] focus:outline-none focus:ring-[3px] focus:ring-[color-mix(in_oklab,var(--ring)_22%,transparent)] disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-[var(--adm-danger)] lg:text-[14px]";
