import { m } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { currentLang, tr } from "@/i18n";

import { POP_SPRING } from "./chatMotion";

/**
 * How long the member has to change their mind before a person is asked.
 * Owner, 2026-12-15: ten seconds (it was thirty).
 */
export const HANDOFF_SECONDS = 10;

/**
 * «طلب التحدث مع المشرف قيد التجهيز…» — the hand-over to a person, counting down.
 *
 * Mounted while the countdown runs; it keeps the seconds itself, so its tick
 * re-renders this strip and nothing else (it used to re-render the whole
 * conversation every second). When it reaches zero it calls `onDone` once.
 * Unmounting it — the member cancels, opens another conversation or leaves
 * the chat — stops it, and nothing is sent.
 */
export function HandoffCountdown({
  seconds = HANDOFF_SECONDS,
  onDone,
  onCancel,
}: {
  seconds?: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [remaining, setRemaining] = useState(seconds);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const startedAt = Date.now();
    let fired = false;
    const timer = setInterval(() => {
      /* From the clock, not a count of ticks: a phone that throttles timers still asks on time. */
      const left = Math.max(0, seconds - Math.floor((Date.now() - startedAt) / 1000));
      setRemaining(left);
      if (left <= 0 && !fired) {
        fired = true;
        clearInterval(timer);
        onDoneRef.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [seconds]);

  return (
    <m.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.15 } }}
      transition={POP_SPRING}
      role="status"
      className="relative z-20 flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 shadow-sm"
      dir={currentLang() === "en" || currentLang() === "tr" ? "ltr" : "rtl"}
    >
      <div className="flex items-center gap-3">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white font-mono font-black text-xs shadow-xs tabular-nums"
          data-testid="handoff-seconds"
        >
          {/* Owner (2026-12-15): Arabic and English for now — «10 ث» or "10s". */}
          {currentLang() === "ar" ? `${remaining} ث` : `${remaining}s`}
        </div>
        <div>
          <p className="text-xs font-black text-amber-950 dark:text-amber-200">
            {tr("طلب التحدث مع المشرف قيد التجهيز...")}
          </p>
          <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
            {tr("سيتم فتح تذكرة مع الإدارة خلال")} {remaining}{" "}
            {tr("ثانية، يمكنك الإلغاء إذا كنت تريد المتابعة هنا.")}
          </p>
        </div>
      </div>
      <button
        onClick={onCancel}
        className="min-h-11 shrink-0 rounded-xl bg-card border border-amber-500/30 px-3 py-1.5 text-xs font-black text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-[background-color,transform] duration-150 active:scale-95 shadow-xs cursor-pointer"
      >
        {tr("إلغاء الطلب")}
      </button>
    </m.div>
  );
}
