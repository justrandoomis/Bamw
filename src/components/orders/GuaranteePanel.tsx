/**
 * The 24-hour promise on one order: a small clock while it runs, and the
 * customer's two choices once it is broken.
 *
 * The time left comes from the server as a duration, so a phone with the wrong
 * date still counts correctly. The choice sends only which of the two was
 * pressed; what it is worth is the server's to say.
 */
import { BadgeCheck, Gift, Loader2, RotateCcw, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { tr } from "@/i18n";
import { api } from "@/lib/api";
import type { GuaranteeChoice, GuaranteeView } from "@/lib/delivery-guarantee";
import { cn } from "@/lib/utils";

const pad = (value: number) => String(value).padStart(2, "0");

function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

/** Counts down from what the server said was left, by elapsed time only. */
function useRemaining(view: GuaranteeView, onZero?: () => void): number {
  const running = view.state === "running";
  const [remaining, setRemaining] = useState(view.remainingMs);
  const zero = useRef(onZero);
  zero.current = onZero;
  useEffect(() => {
    setRemaining(view.remainingMs);
    if (!running) return;
    const startedAt = performance.now();
    const receivedAt = view.receivedAt ?? Date.now();
    const age = Math.max(0, Date.now() - receivedAt);
    let fired = false;
    const tick = () => {
      const elapsed = Math.max(age + performance.now() - startedAt, Date.now() - receivedAt);
      const left = Math.max(0, view.remainingMs - elapsed);
      setRemaining(left);
      if (left > 0 || fired) return;
      fired = true;
      clearInterval(timer);
      zero.current?.();
    };
    const timer = setInterval(tick, 1000);
    tick();
    /* A phone that slept comes back to the right number at once. */
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [view, running]);
  return remaining;
}

function ClockLine({ view, onZero }: { view: GuaranteeView; onZero?: () => void }) {
  const remaining = useRemaining(view, onZero);
  const Icon = Timer;
  return (
    <div
      data-guarantee={view.state}
      className="flex min-h-10 items-center gap-2 rounded-2xl bg-amber-400/15 border border-amber-500/40 px-3 py-2 text-xs font-bold text-foreground"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 leading-snug">{tr("نسلّمك الطلب خلال")}</span>
      <span
        dir="ltr"
        role="timer"
        className={cn("shrink-0 text-base font-black tabular-nums text-foreground")}
      >
        {formatCountdown(remaining)}
      </span>
    </div>
  );
}

const CHOICES: Record<
  GuaranteeChoice,
  { label: string; detail: string; confirm: string; Icon: typeof Gift }
> = {
  keep: {
    label: "أكمل الطلب مجانًا",
    detail: "نرجع {amount} إلى محفظتك، ويبقى طلبك قائمًا.",
    confirm: "نعم، أكمله مجانًا",
    Icon: Gift,
  },
  cancel: {
    label: "ألغِ الطلب واسترجع المبلغ",
    detail: "نلغي الطلب ونرجع {amount} كاملة إلى محفظتك.",
    confirm: "نعم، ألغِ الطلب",
    Icon: RotateCcw,
  },
};

function LateChoices({
  orderId,
  view,
  onChanged,
}: {
  orderId: string;
  view: GuaranteeView;
  onChanged: (view: GuaranteeView | null) => void;
}) {
  const [picked, setPicked] = useState<GuaranteeChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const amount = `${view.amountIqd.toLocaleString("en-US")} ${tr("د.ع")}`;

  const send = async (choice: GuaranteeChoice) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      onChanged((await api.chooseGuarantee(orderId, choice)).guarantee);
    } catch {
      /* Delivered, or answered on another phone, a moment ago: read it again. */
      const latest = await api.guarantee(orderId).catch(() => undefined);
      if (latest && latest.guarantee?.state !== "late") onChanged(latest.guarantee);
      else {
        setFailed(true);
        setPicked(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const chosen = picked ? CHOICES[picked] : null;
  return (
    <section
      data-guarantee="late"
      aria-label={tr("ضمان التسليم خلال 24 ساعة")}
      className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5"
    >
      <h3 className="text-sm font-black text-foreground">{tr("تأخرنا عليك، والخيار لك")}</h3>
      <p className="mt-1 text-xs font-bold leading-relaxed text-muted-foreground">
        {view.choices.includes("cancel")
          ? tr("لم نكمل طلبك خلال 24 ساعة كما وعدناك. اختر ما يناسبك:")
          : tr("وصلك طلبك بعد أكثر من 24 ساعة، لذلك يمكنك أخذه مجانًا.")}
      </p>

      {chosen && picked ? (
        <div className="mt-3" aria-live="polite">
          <p className="text-xs font-bold leading-relaxed text-foreground">
            {tr(chosen.detail).replace("{amount}", amount)}{" "}
            {tr("لا يمكن تغيير الاختيار بعد التأكيد، ويُسحب الموز الذي كسبته من هذا الطلب.")}
          </p>
          <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void send(picked)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-red)] px-4 text-sm font-black text-white transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {tr(chosen.confirm)}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPicked(null)}
              className="min-h-11 rounded-xl px-4 text-sm font-black text-muted-foreground disabled:opacity-60"
            >
              {tr("رجوع")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(["keep", "cancel"] as const)
            .filter((choice) => view.choices.includes(choice))
            .map((choice) => {
              const { label, Icon } = CHOICES[choice];
              return (
                <button
                  key={choice}
                  type="button"
                  onClick={() => {
                    setFailed(false);
                    setPicked(choice);
                  }}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-black text-foreground transition-transform active:scale-[0.98]"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden />
                  {tr(label)}
                </button>
              );
            })}
        </div>
      )}
      {failed ? (
        <p role="alert" className="mt-2 text-xs font-bold text-rose-600 dark:text-rose-400">
          {tr("لم يصلنا اختيارك، ولم يتغير شيء. حاول مرة أخرى.")}
        </p>
      ) : null}
    </section>
  );
}

export function GuaranteePanel({
  orderId,
  view,
  onChanged,
  onZero,
}: {
  orderId: string;
  view: GuaranteeView;
  onChanged: (view: GuaranteeView | null) => void;
  onZero?: () => void;
}) {
  if (view.state === "waiting") return <div data-guarantee="waiting" className="flex items-center gap-2 rounded-xl bg-muted p-3 text-xs font-bold"><Timer className="size-4"/>{tr("يبدأ ضمان 24 ساعة عند بدء التجهيز")}</div>;
  if (view.state === "running") {
    return <ClockLine view={view} onZero={onZero} />;
  }
  if (view.state === "late") {
    return <LateChoices orderId={orderId} view={view} onChanged={onChanged} />;
  }
  const amount = `${view.amountIqd.toLocaleString("en-US")} ${tr("د.ع")}`;
  return (
    <div
      data-guarantee={view.state}
      className="flex min-h-10 items-center gap-2 rounded-2xl bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300"
    >
      <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden />
      {(view.state === "refunded_kept"
        ? tr("طلبك مجاني: عاد {amount} إلى محفظتك")
        : tr("أُلغي الطلب وعاد {amount} إلى محفظتك")
      ).replace("{amount}", amount)}
    </div>
  );
}
