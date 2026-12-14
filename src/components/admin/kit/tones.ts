/**
 * Six tones and what each means — pick by meaning, never by colour:
 *
 *  neutral  nothing to do (draft, hidden, closed)
 *  info     moving along on its own (processing, delivering)
 *  success  done, live, paid
 *  warning  waits for someone (pending, needs review)
 *  danger   failed, refused, a problem
 *  brand    the shop's own highlight (featured, on offer) — rare
 */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "brand";

export const TONE_CLASS: Record<Tone, string> = {
  neutral: "bg-[var(--adm-neutral-tint)] text-[var(--adm-neutral-ink)]",
  info: "bg-[var(--adm-info-tint)] text-[var(--adm-info-ink)]",
  success: "bg-[var(--adm-success-tint)] text-[var(--adm-success-ink)]",
  warning: "bg-[var(--adm-warning-tint)] text-[var(--adm-warning-ink)]",
  danger: "bg-[var(--adm-danger-tint)] text-[var(--adm-danger-ink)]",
  brand: "bg-[var(--adm-brand-tint)] text-[var(--adm-brand-ink)]",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-[var(--adm-neutral)]",
  info: "bg-[var(--adm-info)]",
  success: "bg-[var(--adm-success)]",
  warning: "bg-[var(--adm-warning)]",
  danger: "bg-[var(--adm-danger)]",
  brand: "bg-[var(--adm-brand)]",
};

/** Order states as the shop names them, with their tone. */
export const ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "بانتظار التنفيذ", tone: "warning" },
  processing: { label: "قيد التنفيذ", tone: "info" },
  delivering: { label: "قيد التسليم", tone: "info" },
  awaiting_customer_confirmation: { label: "بانتظار تأكيد الزبون", tone: "info" },
  delivery_issue: { label: "مشكلة تسليم", tone: "danger" },
  completed: { label: "مكتمل", tone: "success" },
  cancelled: { label: "ملغي", tone: "neutral" },
};

export function orderStatus(status: unknown): { label: string; tone: Tone } {
  return ORDER_STATUS[String(status ?? "")] ?? { label: String(status || "—"), tone: "neutral" };
}
