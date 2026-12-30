import { useState } from "react";
import { Gift, RotateCcw, Star } from "lucide-react";

import { currentLang, tr } from "@/i18n";
import { dirOf } from "@/lib/prefs";
import OrderReviewSheet from "@/components/reviews/OrderReviewSheet";
import {
  ReviewOutcome,
  ReviewTerms,
  type ReviewDecision,
} from "@/components/reviews/ReviewOutcome";
import type { ReviewRewardData } from "@/components/reviews/ReviewRewardCode";

export interface RatingCardProps {
  orderId?: string;
  orderCode?: string;
  items?: Array<{ id?: string; title?: string; image?: string; productId?: string | number }>;
  event?: Record<string, unknown>;
  previousReview?: boolean;
}

function decisionOf(event: Record<string, unknown>): ReviewDecision {
  const status = event["status"];
  const reward = event["reward"] as Partial<ReviewRewardData> | null;
  return {
    status: status === "approved" || status === "rejected" ? status : "awaiting_admin",
    rejectionReason: typeof event["rejectionReason"] === "string" ? event["rejectionReason"] : null,
    weeklyLimitReached: event["weeklyLimitReached"] === true,
    reward:
      typeof reward?.code === "string" &&
      typeof reward?.amountIqd === "number" &&
      typeof reward?.expiresAt === "string"
        ? { code: reward.code, amountIqd: reward.amountIqd, expiresAt: reward.expiresAt }
        : null,
  };
}

export function RatingCard({
  orderId,
  orderCode,
  items = [],
  event,
  previousReview,
}: RatingCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const decision: ReviewDecision | null = submitted
    ? { status: "awaiting_admin" }
    : event
      ? decisionOf(event)
      : null;
  const retry = decision?.status === "rejected";
  const dir = dirOf(currentLang());

  if (previousReview) {
    return (
      <p
        dir={dir}
        className="max-w-[85%] rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground"
      >
        {!event
          ? tr("تقييم الطلب")
          : event["status"] === "rejected"
            ? tr("تقييمك يحتاج إلى تعديل")
            : tr("وصل تقييمك")}
      </p>
    );
  }

  return (
    <>
      <section
        dir={dir}
        className="my-2 min-w-0 w-full max-w-md space-y-3 rounded-2xl border border-amber-500/30 bg-gradient-to-b from-card via-card to-amber-500/5 p-4 text-foreground shadow-sm"
      >
        {decision ? (
          <ReviewOutcome decision={decision} />
        ) : (
          <>
            <header className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Gift className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                {tr("تقييم الطلب")}
              </h3>
              {orderCode && (
                <bdi dir="ltr" className="text-xs text-muted-foreground">
                  #{orderCode}
                </bdi>
              )}
            </header>
            {items.length > 0 && (
              <ul className="space-y-1.5">
                {items.map((item, index) => (
                  <li
                    key={item.id || index}
                    className="flex items-center gap-2 rounded-xl bg-muted/60 p-2"
                  >
                    {item.image && (
                      <img
                        src={item.image}
                        alt=""
                        loading="lazy"
                        className="h-8 w-8 shrink-0 rounded-lg object-cover"
                      />
                    )}
                    <span dir="auto" className="min-w-0 break-words text-xs font-bold">
                      {item.title || item.productId}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs leading-relaxed">
              {tr(
                "تقييم واحد لكل المنتجات. أرفق صورة أو مقطعاً للتسليم، ثم اكتب اسمك على إنستغرام وأرفق لقطة لتعليقك على منشورنا.",
              )}
            </p>
            <ReviewTerms />
          </>
        )}

        {decision?.status !== "approved" && (
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            disabled={!orderId}
            className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold transition-transform active:scale-[0.98] disabled:opacity-50 ${
              decision && !retry ? "border border-border bg-muted" : "bg-amber-500 text-amber-950"
            }`}
          >
            {retry ? (
              <RotateCcw className="h-4 w-4" />
            ) : (
              !decision && <Star className="h-4 w-4 fill-current" />
            )}
            {retry ? tr("تعديل التقييم") : decision ? tr("متابعة التقييم") : tr("قيّم تسليم طلبك")}
          </button>
        )}
      </section>
      {orderId && (
        <OrderReviewSheet
          orderId={orderId}
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          onSubmitted={() => setSubmitted(true)}
        />
      )}
    </>
  );
}

export default RatingCard;
