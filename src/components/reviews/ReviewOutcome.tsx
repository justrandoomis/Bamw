import { CheckCircle2, Clock, RotateCcw } from "lucide-react";
import { tr } from "@/i18n";
import { isUnderMaintenance } from "@/lib/maintenance";
import ReviewRewardCode, { type ReviewRewardData } from "./ReviewRewardCode";

export interface ReviewDecision {
  status: "awaiting_admin" | "approved" | "rejected";
  rejectionReason?: string | null;
  reward?: ReviewRewardData | null;
  weeklyLimitReached?: boolean;
}

export function ReviewTerms() {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {isUnderMaintenance("reviewReward")
        ? tr("كود خصم التقييم متوقف مؤقتاً للصيانة. يُنشر تقييمك بعد موافقة الإدارة.")
        : tr(
            "بعد الموافقة، نهديك كود خصم ١٬٠٠٠ د.ع صالحاً لمرة واحدة لمدة ٧ أيام. هدية واحدة لكل حساب كل ٧ أيام.",
          )}
    </p>
  );
}

/** The same server decision is shown in the conversation and when reopening the sheet. */
export function ReviewOutcome({ decision }: { decision: ReviewDecision }) {
  const approved = decision.status === "approved";
  const rejected = decision.status === "rejected";
  const Icon = approved ? CheckCircle2 : rejected ? RotateCcw : Clock;
  return (
    <div className="space-y-2 text-start" role="status">
      <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Icon
          className={
            approved ? "h-5 w-5 shrink-0 text-emerald-500" : "h-5 w-5 shrink-0 text-amber-500"
          }
          aria-hidden="true"
        />
        {approved
          ? tr("تمت الموافقة على تقييمك")
          : rejected
            ? tr("تقييمك يحتاج إلى تعديل")
            : tr("بانتظار موافقة الإدارة")}
      </h3>
      {approved ? (
        <>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {decision.weeklyLimitReached
              ? tr(
                  "شكراً لتقييمك! استلمت كود الخصم هذا الأسبوع. ارجع الأسبوع القادم لهدية جديدة مع تقييم طلب آخر.",
                )
              : decision.reward && Date.parse(decision.reward.expiresAt) > Date.now()
                ? tr("شكراً لتقييمك! هذه هديتنا لك.")
                : tr("شكراً لك على تقييمك.")}
          </p>
          {decision.reward && !decision.weeklyLimitReached && (
            <ReviewRewardCode reward={decision.reward} />
          )}
        </>
      ) : rejected ? (
        <p
          className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground"
          dir="auto"
        >
          {decision.rejectionReason || tr("عدّل تقييمك وأرسله مجدداً.")}
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {tr("وصل تقييمك لكل منتجات الطلب. سنرسل لك النتيجة هنا في المحادثة.")}
        </p>
      )}
    </div>
  );
}
