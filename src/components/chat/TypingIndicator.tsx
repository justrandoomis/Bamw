import { useLayoutEffect, useRef } from "react";

import { bubbleSide, bubbleTail } from "@/lib/chatSides";

import { animateBubbleIn, bobDot } from "./chatMotion";

/**
 * «الدعم يكتب…», «المساعد الآلي يفكر…», «جاري تحويلك للإدارة…» — the shop's
 * side is working, with three dots that bob.
 *
 * The dots were three endless JavaScript animations (`motion`'s `y`), each
 * a main-thread job on every frame for as long as anyone typed; they are
 * compositor animations of `transform` now, and stop when this unmounts.
 */
export function TypingIndicator({ label }: { label: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);

  useLayoutEffect(() => {
    animateBubbleIn(rowRef.current, false);
    const running = dots.current.map((dot, index) => bobDot(dot, index));
    return () => running.forEach((animation) => animation?.cancel());
  }, []);

  return (
    <div ref={rowRef} className="mt-3 flex" role="status">
      {/* The shop is typing, so it stands where the shop's bubbles do. */}
      <div
        className={`flex max-w-[85%] items-center gap-1.5 rounded-2xl ${bubbleTail(false)} ${bubbleSide(
          false,
        )} border border-[var(--line)] bg-card px-4 py-3 text-[var(--ink)] shadow-xs`}
      >
        <span className="text-[12px] font-medium text-[var(--muted-ink)]">{label}</span>
        <span className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              ref={(el) => {
                dots.current[index] = el;
              }}
              className="h-1.5 w-1.5 rounded-full bg-[var(--ink)]/60"
            />
          ))}
        </span>
      </div>
    </div>
  );
}
