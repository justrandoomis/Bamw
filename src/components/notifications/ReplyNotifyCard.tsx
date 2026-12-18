/**
 * `NotifyNudge` inside a conversation: on the shop's side of the thread, after
 * the member's message — or straight after an order, whose chat opens by
 * itself (`replyNotifyAsk.ts` decides when).
 */
import { useEffect, useState } from "react";

import { bubbleRow } from "@/lib/chatSides";
import { useTelegramNudge } from "@/lib/telegramNudge";

import { nudgeDue } from "./nudgeMemory";
import NotifyNudgeCard from "./NotifyNudgeCard";

export default function ReplyNotifyCard() {
  // Read once: answering the order's ask must not turn the card into another one.
  const [place] = useState(() =>
    useTelegramNudge.getState().pendingFor ? ("order" as const) : ("chat" as const),
  );
  const [due] = useState(() => nudgeDue(place));
  const answered = useTelegramNudge((state) => state.done);
  useEffect(() => answered(), [answered]);

  if (!due) return null;
  return (
    <div className={`${bubbleRow(false)} mt-3 empty:hidden`}>
      <NotifyNudgeCard place={place} className="w-[min(21rem,88%)]" />
    </div>
  );
}
