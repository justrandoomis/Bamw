/**
 * «فعّل الإشعارات» — shown only to a member nothing reaches, at a moment when
 * being reached matters to them.
 *
 *     <NotifyNudge place="order" />
 *
 * Put it at the END of a section, below what the member came for: it appears
 * after the page has settled, so anything under it would move.
 *
 * This file is all a page carries: it reads the device's own memory
 * (`nudgeMemory.ts`) after mount and, when the answer is «not now», loads
 * nothing and asks the server nothing. The card itself is its own chunk.
 */
import { Suspense, useEffect, useState } from "react";

import { lazyWithRetry } from "@/lib/lazyRetry";

import { nudgeDue, type NudgePlace } from "./nudgeMemory";

const NotifyNudgeCard = lazyWithRetry(() => import("./NotifyNudgeCard"));

export function NotifyNudge({ place, className }: { place: NudgePlace; className?: string }) {
  // After mount: the server has no memory of this device, and must render nothing.
  const [due, setDue] = useState(false);
  useEffect(() => setDue(nudgeDue(place)), [place]);
  if (!due) return null;
  return (
    <Suspense fallback={null}>
      <NotifyNudgeCard place={place} {...(className ? { className } : {})} />
    </Suspense>
  );
}
