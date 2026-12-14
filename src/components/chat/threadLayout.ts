import { tr } from "@/i18n";

import { CHAT_COPY, say } from "./chatCopy";
import type { DisplayMessage } from "./chatMessages";

/**
 * The name over a run of shop-side bubbles.
 *
 * The assistant is «الدعم الآلي»; anyone on the staff is the team —
 * «فريق بنانا ستور» — never the staff member's own name (owner, 2026-12-15:
 * the customer talks to the shop, not to a person; admins still see who
 * answered). The system's notes have no speaker.
 */
export function speakerFor(
  msg: Pick<DisplayMessage, "senderRole" | "sender">,
  isHumanChat: boolean,
): { name: string; bot: boolean } | null {
  const role = msg.senderRole ?? (msg.sender === "ai" && !isHumanChat ? "assistant" : undefined);
  if (role === "assistant") return { name: say(CHAT_COPY.bot), bot: true };
  if (role === "admin") return { name: say(CHAT_COPY.team), bot: false };
  return null;
}

/** The key a bubble keeps for its whole life: the id the member's device gave it, else its id. */
export function bubbleKey(msg: DisplayMessage): string {
  return msg.clientMessageId || msg.id;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/**
 * The label over the first message of a day: «اليوم», «أمس», or the date.
 *
 * An order thread can run for days, and the times under the bubbles say only
 * the hour, so «07:32 م» could be this evening or last Tuesday's.
 */
export function dayLabel(iso: string, lang: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((midnight(today) - midnight(date)) / 86_400_000);
  if (daysAgo === 0) return tr("اليوم");
  if (daysAgo === 1) return tr("أمس");
  const locale = lang === "en" || lang === "tr" ? "en" : "ar";
  const withYear = date.getFullYear() !== today.getFullYear();
  const formatKey = `${locale}:${withYear}`;
  let format = dayFormats.get(formatKey);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      ...(withYear ? { year: "numeric" as const } : {}),
    });
    dayFormats.set(formatKey, format);
  }
  return format.format(date);
}

/** The calendar day a message belongs to, or null. */
export const dayKey = (m?: DisplayMessage) => {
  if (!m?.createdAt) return null;
  const d = new Date(m.createdAt);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
