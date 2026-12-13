import { Check, ChevronLeft, ChevronRight, Loader2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "@/i18n";

/**
 * The pieces every settings screen is built from: a titled section holding one
 * piece of clay, rows inside it at least 56px tall (a thumb never misses), a
 * switch that is the whole row, and a small «saved / failed» note that sits in
 * space already reserved for it so nothing below it moves.
 */

export function SettingsSection({
  id,
  title,
  icon,
  aside,
  children,
  bare = false,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  /** something small at the end of the heading — a save note, a count */
  aside?: ReactNode;
  children: ReactNode;
  /** the children draw their own card */
  bare?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-[calc(var(--header-h)+4.5rem)]"
    >
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3 px-2">
        <h2
          id={`${id}-title`}
          className="flex items-center gap-2 text-[13px] font-black text-muted-foreground"
        >
          {icon}
          {title}
        </h2>
        {aside}
      </div>
      {bare ? (
        children
      ) : (
        <div className="overflow-hidden rounded-3xl border border-border bg-card p-1.5">
          {children}
        </div>
      )}
    </section>
  );
}

/** A hairline between rows inside a section card. */
export function RowDivider() {
  return <div aria-hidden className="mx-3 h-px bg-border/70" />;
}

/** The round coloured tile at the start of a row. */
export function RowIcon({ children, tone = "muted" }: { children: ReactNode; tone?: Tone }) {
  return (
    <span
      aria-hidden
      className={`flex size-10 shrink-0 items-center justify-center rounded-2xl ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

type Tone = "muted" | "blue" | "green" | "amber" | "purple" | "red" | "sky";

const TONES: Record<Tone, string> = {
  muted: "bg-muted text-muted-foreground",
  blue: "bg-blue-500/12 text-blue-600 dark:text-blue-300",
  green: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  purple: "bg-purple-500/12 text-purple-600 dark:text-purple-300",
  red: "bg-red-500/12 text-red-600 dark:text-red-300",
  sky: "bg-sky-500/12 text-sky-600 dark:text-sky-300",
};

/** The text block of a row: a title and, under it, what is true now. */
export function RowText({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1 text-start">
      <span className="block truncate text-[15px] font-bold text-foreground">{title}</span>
      {detail !== undefined && detail !== null && detail !== "" && (
        <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
          {detail}
        </span>
      )}
    </span>
  );
}

/** A chevron that points the way the page reads. */
export function RowChevron() {
  const { lang } = useI18n();
  const Icon = lang === "en" ? ChevronRight : ChevronLeft;
  return <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />;
}

/** A row that does something when tapped: opens a page, a dialog. */
export function ActionRow({
  icon,
  title,
  detail,
  trailing,
  onClick,
  disabled,
  danger,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
        danger ? "text-red-600 dark:text-red-400" : ""
      }`}
    >
      {icon}
      <RowText title={title} detail={detail} />
      {trailing ?? <RowChevron />}
    </button>
  );
}

/** A row that only shows a fact, with room at the end for a badge or a button. */
export function InfoRow({
  icon,
  title,
  detail,
  trailing,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5">
      {icon}
      <RowText title={title} detail={detail} />
      {trailing}
    </div>
  );
}

/**
 * An on/off setting. The whole row is the switch — one 56px target instead of
 * a 24px pill at the far edge — and the knob is placed by its logical start,
 * so it moves the right way in Arabic and in English without a mirrored copy.
 */
export function ToggleRow({
  icon,
  title,
  detail,
  checked,
  onChange,
  onPress,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** runs on pointer-down, before the change — for a click sound */
  onPress?: () => void;
  /** anything the setting reveals when on (a track picker) */
  children?: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onPointerDown={onPress}
        onClick={() => onChange(!checked)}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {icon}
        <RowText title={title} detail={detail} />
        <span
          aria-hidden
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
            checked ? "bg-primary" : "bg-muted"
          }`}
        >
          <span
            className="absolute top-0.5 size-6 rounded-full bg-card shadow-sm transition-[inset-inline-start] duration-200 ease-out"
            style={{ insetInlineStart: checked ? "calc(100% - 1.625rem)" : "0.125rem" }}
          />
        </span>
      </button>
      {children}
    </div>
  );
}

/** A short pill: «موثّق», «مرتبط», «غير موثّق». */
export function Badge({ tone, children }: { tone: "ok" | "warn" | "off"; children: ReactNode }) {
  const tones = {
    ok: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    off: "bg-muted text-muted-foreground",
  } as const;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------ save feedback */

export type SaveState = "idle" | "saving" | "saved" | "failed";

/**
 * What happened to the last save of each field, by key. «Saved» fades back to
 * nothing after a moment; «failed» stays until the next try, with its reason.
 */
export function useSaveStates() {
  const [states, setStates] = useState<Record<string, { state: SaveState; error?: string }>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const pending = timers.current;
    return () => Object.values(pending).forEach(clearTimeout);
  }, []);

  const track = useCallback(async (key: string, work: () => Promise<unknown>) => {
    clearTimeout(timers.current[key]);
    setStates((prev) => ({ ...prev, [key]: { state: "saving" } }));
    try {
      await work();
      setStates((prev) => ({ ...prev, [key]: { state: "saved" } }));
      timers.current[key] = setTimeout(
        () => setStates((prev) => ({ ...prev, [key]: { state: "idle" } })),
        2200,
      );
      return true;
    } catch (error) {
      setStates((prev) => ({
        ...prev,
        [key]: { state: "failed", error: (error as Error)?.message || undefined },
      }));
      return false;
    }
  }, []);

  const fail = useCallback((key: string, error: string) => {
    clearTimeout(timers.current[key]);
    setStates((prev) => ({ ...prev, [key]: { state: "failed", error } }));
  }, []);

  const clear = useCallback((key: string) => {
    clearTimeout(timers.current[key]);
    setStates((prev) => ({ ...prev, [key]: { state: "idle" } }));
  }, []);

  return { states, track, fail, clear };
}

/**
 * The note beside a field. It always takes its line, empty or not, so a note
 * appearing never pushes the form down under the member's thumb.
 */
export function SaveNote({ state, error }: { state?: SaveState; error?: string }) {
  const { t } = useI18n();
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex min-h-5 items-center gap-1 text-[11px] font-bold ${
        state === "failed"
          ? "text-red-600 dark:text-red-400"
          : state === "saved"
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-muted-foreground"
      }`}
    >
      {state === "saving" && (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {t("جارٍ الحفظ…")}
        </>
      )}
      {state === "saved" && (
        <>
          <Check className="size-3.5" aria-hidden />
          {t("تم الحفظ")}
        </>
      )}
      {state === "failed" && (
        <>
          <TriangleAlert className="size-3.5" aria-hidden />
          {error ? t(error) : t("تعذّر الحفظ، حاول مرة أخرى")}
        </>
      )}
    </span>
  );
}
