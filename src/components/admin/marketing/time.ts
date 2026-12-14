import type { Tone } from "@/components/admin/kit";

/**
 * Dates on the offers screens are the shop's clock: Baghdad.
 *
 * Iraq has kept UTC+3 all year since 2008, so a `datetime-local` wall clock
 * becomes an instant by appending `+03:00`, and back again through
 * `Intl` with the Baghdad zone — the same answer on a phone in Baghdad and on
 * a laptop abroad. (For an admin in Iraq this is exactly what the browser's
 * own clock gave before.)
 */
export const SHOP_ZONE = "Asia/Baghdad";
const OFFSET = "+03:00";

const INPUT_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: SHOP_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** An instant (ISO) → the `datetime-local` value, on Baghdad's clock. */
export function toShopInput(value?: string | null): string {
  if (!value) return "";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";
  const part = (type: string) => INPUT_PARTS.formatToParts(at).find((p) => p.type === type)?.value;
  const hour = part("hour") === "24" ? "00" : part("hour");
  return `${part("year")}-${part("month")}-${part("day")}T${hour}:${part("minute")}`;
}

/** A `datetime-local` value read on Baghdad's clock → ISO, or "" when empty. */
export function fromShopInput(value: string): string {
  if (!value) return "";
  const at = Date.parse(`${value.length === 16 ? `${value}:00` : value}${OFFSET}`);
  return Number.isFinite(at) ? new Date(at).toISOString() : "";
}

/** A wall clock stored as typed («2026-12-20T18:00», no zone) → epoch ms, or NaN. */
export function wallClockTime(value?: string | null): number {
  if (!value) return NaN;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(value)) return Date.parse(value);
  return Date.parse(fromShopInput(value) || "");
}

const WHEN = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
  timeZone: SHOP_ZONE,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const WHEN_YEAR = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
  timeZone: SHOP_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const YEAR = new Intl.DateTimeFormat("en", { timeZone: SHOP_ZONE, year: "numeric" });

/** «20 كانون الأول، 6:00 م» on Baghdad's clock (the year only when it is not this one). */
export function formatWhen(at?: string | number | null): string {
  if (at === null || at === undefined || at === "") return "";
  const time = typeof at === "number" ? at : Date.parse(String(at));
  if (!Number.isFinite(time)) return "";
  const sameYear = YEAR.format(time) === YEAR.format(Date.now());
  return (sameYear ? WHEN : WHEN_YEAR).format(time);
}

/** «من … إلى …», «حتى …», «من …», or `open` when neither end is set. */
export function formatWindow(startMs: number, endMs: number, open = "بلا موعد"): string {
  const start = Number.isFinite(startMs) ? formatWhen(startMs) : "";
  const end = Number.isFinite(endMs) ? formatWhen(endMs) : "";
  if (start && end) return `${start} ← ${end}`;
  if (end) return `حتى ${end}`;
  if (start) return `من ${start}`;
  return open;
}

export type WindowState = "running" | "scheduled" | "ended" | "off";

export const WINDOW_LABEL: Record<WindowState, { label: string; tone: Tone }> = {
  running: { label: "يعمل الآن", tone: "success" },
  scheduled: { label: "مجدول", tone: "info" },
  ended: { label: "انتهى", tone: "neutral" },
  off: { label: "متوقف", tone: "neutral" },
};

/** Where a dated, switchable thing stands right now. */
export function windowState(
  { active = true, startMs, endMs }: { active?: boolean; startMs: number; endMs: number },
  now = Date.now(),
): WindowState {
  if (!active) return "off";
  if (Number.isFinite(endMs) && now >= endMs) return "ended";
  if (Number.isFinite(startMs) && now < startMs) return "scheduled";
  return "running";
}

/** «باقي 3 أيام», «باقي 5 س», «باقي 20 د» — or "" once past. */
export function timeLeft(endMs: number, now = Date.now()): string {
  if (!Number.isFinite(endMs) || endMs <= now) return "";
  const minutes = Math.ceil((endMs - now) / 60_000);
  if (minutes < 60) return `باقي ${minutes} د`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `باقي ${hours} س`;
  return `باقي ${Math.round(hours / 24)} يوماً`;
}

const DAY = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
  timeZone: SHOP_ZONE,
  day: "numeric",
  month: "long",
});

/**
 * One short phrase for a phone card, the date that matters for the state:
 * when it ends if running, when it starts if scheduled, when it ended if over.
 */
export function windowShort(
  state: WindowState,
  startMs: number,
  endMs: number,
  open = "بلا موعد",
  now = Date.now(),
): string {
  const day = (ms: number) => DAY.format(ms);
  const hasStart = Number.isFinite(startMs);
  const hasEnd = Number.isFinite(endMs);
  if (state === "scheduled" && hasStart) return `يبدأ ${formatWhen(startMs)}`;
  if (state === "ended" && hasEnd) return `انتهى ${day(endMs)}`;
  if (state === "running" && hasEnd)
    return [`حتى ${day(endMs)}`, timeLeft(endMs, now)].filter(Boolean).join(" · ");
  if (hasStart && hasEnd) return `${day(startMs)} ← ${day(endMs)}`;
  if (hasEnd) return `حتى ${day(endMs)}`;
  if (hasStart) return `من ${day(startMs)}`;
  return open;
}
