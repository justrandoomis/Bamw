import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Bot, Headset, User } from "lucide-react";

import { bubbleRow, bubbleTail } from "@/lib/chatSides";

import { animateBubbleIn, bobDot } from "./chatMotion";

/** Three dots that bob. Compositor animations, stopped when they unmount. */
export function TypingDots({ className = "bg-current" }: { className?: string }) {
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  useLayoutEffect(() => {
    const running = dots.current.map((dot, index) => bobDot(dot, index));
    return () => running.forEach((animation) => animation?.cancel());
  }, []);
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          ref={(el) => {
            dots.current[index] = el;
          }}
          className={`h-1.5 w-1.5 rounded-full ${className}`}
        />
      ))}
    </span>
  );
}

/**
 * «الدعم يكتب…», «العميل يكتب…»: the newest thing in the conversation.
 *
 * It stands exactly where the message being written will land — the last row,
 * on that person's side, under their name when the reply will start a new run
 * — so the message takes its place and nothing around it moves. The avatar is
 * inside the bubble for the same reason: the bubble's edge is already the
 * message's edge.
 */
export function TypingIndicator({
  label,
  who = "team",
  name,
  initial,
}: {
  label: string;
  /** Who is writing: a person of the shop, the assistant, or the customer (the admin's view). */
  who?: "team" | "bot" | "customer";
  /** Over the bubble when this starts a new run, as it will be over the message. */
  name?: string;
  /** The customer's first letter, for their avatar. */
  initial?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    animateBubbleIn(rowRef.current, false);
  }, []);

  const Icon = who === "bot" ? Bot : who === "customer" ? User : Headset;
  let avatar: ReactNode = <Icon className="h-3 w-3" strokeWidth={2} />;
  if (who === "customer" && initial) avatar = initial;

  return (
    <div ref={rowRef} role="status" data-typing={who}>
      {name && (
        <div
          className={`mt-3 ${bubbleRow(false)} text-[10.5px] font-semibold text-muted-foreground`}
        >
          <span className="flex w-fit items-center gap-1 px-1">
            {who === "bot" ? (
              <Bot className="h-3 w-3" aria-hidden="true" />
            ) : (
              <User className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="max-w-[12rem] truncate" dir="auto">
              {name}
            </span>
          </span>
        </div>
      )}
      <div className={`${name ? "mt-1" : "mt-0.5"} ${bubbleRow(false)}`}>
        <div
          className={`flex max-w-[85%] items-center gap-2 rounded-2xl ${
            name ? bubbleTail(false) : ""
          } border border-border bg-card py-1.5 pe-3.5 ps-1.5 text-foreground shadow-xs`}
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background"
          >
            {avatar}
          </span>
          <span className="truncate text-[12.5px] font-medium text-muted-foreground">{label}</span>
          <TypingDots className="bg-foreground/60" />
        </div>
      </div>
    </div>
  );
}
