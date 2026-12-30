import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Instagram, Loader2, Star, X } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { isUnderMaintenance } from "@/lib/maintenance";
import type { ReviewGroupSummary as ReviewGroup } from "@/lib/reviews.server";
import { isVideoUrl } from "@/lib/uploads";

interface DecisionResponse {
  group: ReviewGroup;
  reward?: { code: string; amountIqd: number; expiresAt: string } | null;
  cooldown?: { lastIssuedAt: string; nextEligibleAt: string } | null;
}

const shortDate = (iso: string) => {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleDateString("ar-IQ");
};

interface ReviewProps {
  threadId: string;
  orderId: string;
  hasPendingReview: boolean;
  eventId?: string;
}

// Resolve evidence and actions from the order, never from the message payload.
// Older orders can have a submission even if the chat has no review message.
export function ReviewApprovalPanel({ threadId, orderId, hasPendingReview, eventId }: ReviewProps) {
  const { data, isError, refetch } = useQuery({
    queryKey: ["admin-review-submissions", orderId, hasPendingReview, eventId],
    queryFn: ({ signal }) =>
      api.fetch<{ groups: ReviewGroup[] }>(
        `/api/admin/review-submissions?orderId=${encodeURIComponent(orderId)}`,
        { signal },
      ),
    retry: 1,
  });

  if (isError) {
    return (
      <div
        className="flex items-center justify-center gap-2 text-xs text-muted-foreground"
        dir="rtl"
      >
        تعذّر تحميل تقييم الطلب
        <button
          type="button"
          onClick={() => void refetch()}
          className="min-h-11 font-bold underline"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }
  const group = data?.groups.find((entry) => entry.orderId === orderId);
  if (!group) return null;

  return <ReviewCard key={group.groupId} group={group} threadId={threadId} orderId={orderId} />;
}

function ReviewCard({
  group,
  threadId,
  orderId,
}: Pick<ReviewProps, "threadId" | "orderId"> & { group: ReviewGroup }) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const pending = group.status === "awaiting_admin";
  const decide = useMutation({
    mutationFn: (input: { action: "approve" } | { action: "reject"; reason: string }) =>
      api.fetch<DecisionResponse>("/api/admin/review-submissions", {
        method: "POST",
        body: JSON.stringify({ orderId, groupId: group.groupId, ...input }),
      }),
    onSuccess: (result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["reviews"] });
      if (variables.action === "reject") {
        toast.success("تم رفض التقييم. بإمكان العميل تعديله وإرساله مجددًا.");
      } else if (result.reward?.code) {
        toast.success("تم قبول التقييم وإصدار الكود للعميل");
      } else if (result.cooldown?.nextEligibleAt) {
        toast.info(
          `تم قبول التقييم. استلم العميل هديته هذا الأسبوع ويمكنه الحصول على كود آخر في ${shortDate(result.cooldown.nextEligibleAt)}.`,
        );
      } else {
        toast.success("تم قبول التقييم ونشره");
      }
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : "تعذّر حفظ القرار");
    },
    // Refresh even on a conflict: a different admin may have decided first.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-review-submissions", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["thread-messages", threadId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-threads"] }),
      ]),
  });

  const details = (
    <div className="space-y-3">
      <ul aria-label="منتجات الطلب" className="flex flex-wrap gap-1.5">
        {group.products.map((product) => (
          <li
            key={product.productId}
            className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-2 py-1"
          >
            {product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt=""
                loading="lazy"
                className="size-6 shrink-0 rounded object-cover"
              />
            ) : null}
            <bdi className="min-w-0 break-words text-xs font-semibold">
              {product.title || product.productId}
            </bdi>
          </li>
        ))}
      </ul>
      <p
        dir="auto"
        className="whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-2.5 text-sm leading-relaxed"
      >
        {group.comment}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Instagram className="size-4 text-muted-foreground" aria-hidden />
        حساب إنستغرام
        {group.instagramUsername ? (
          <bdi dir="ltr" className="break-all font-semibold" translate="no">
            @{group.instagramUsername.replace(/^@/, "")}
          </bdi>
        ) : (
          <span className="text-muted-foreground">غير مذكور</span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Evidence label="مرفق التقييم" url={group.screenshotUrl} />
        <Evidence label="تعليق إنستغرام" url={group.instagramProofUrl} instagram />
      </div>
      {group.status === "rejected" && group.rejectionReason && (
        <p className="break-words text-xs text-red-700 dark:text-red-300">
          سبب الرفض · {group.rejectionReason}
        </p>
      )}
    </div>
  );

  const busy = decide.isPending;
  return (
    <article
      dir="rtl"
      aria-label="تقييم الطلب"
      data-private
      data-clarity-mask="true"
      data-sentry-block="true"
      className="mx-auto max-w-md space-y-3 rounded-2xl border border-border bg-card p-3.5 text-foreground shadow-xs"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 break-words">
          <h3 className="text-sm font-bold">
            تقييم الطلب <bdi>#{group.orderCode || orderId}</bdi>
          </h3>
          <p className="text-xs text-muted-foreground">
            {group.userName || "عميل"} · {shortDate(group.createdAt)}
          </p>
        </div>
        <div className="flex gap-0.5" role="img" aria-label={`${group.rating} من 5`}>
          {[1, 2, 3, 4, 5].map((star) => (
            <Star
              key={star}
              className={`size-4 ${star <= group.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`}
            />
          ))}
        </div>
      </header>
      {!pending ? (
        <details>
          <summary className="cursor-pointer py-2 text-xs font-bold text-muted-foreground">
            {group.status === "approved"
              ? "تقييم مقبول"
              : group.status === "rejected"
                ? "تقييم مرفوض"
                : "تقييم سابق"}{" "}
            · عرض التفاصيل
          </summary>
          {details}
        </details>
      ) : (
        <>
          {details}
          {rejecting ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold">
                سبب الرفض الذي سيظهر للعميل
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  maxLength={300}
                  disabled={busy}
                  placeholder="وضّح ما يحتاج إلى تعديل"
                  className="mt-1.5 w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-start text-base font-normal leading-relaxed md:text-sm"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRejecting(false);
                    setReason("");
                  }}
                  className="min-h-11 flex-1 rounded-xl border border-border text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={reason.trim().length < 3 || busy}
                  onClick={() => decide.mutate({ action: "reject", reason: reason.trim() })}
                  className="min-h-11 flex-1 rounded-xl bg-red-700 text-xs font-bold text-white disabled:opacity-40"
                >
                  تأكيد الرفض
                </button>
              </div>
            </div>
          ) : (
            <>
              {!isUnderMaintenance("reviewReward") && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  عند الموافقة يحصل العميل على كود خصم ١٬٠٠٠ د.ع صالح لسبعة أيام، أو رسالة شكر إذا
                  استلم كودًا خلال آخر سبعة أيام.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  disabled={busy}
                  className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border text-xs font-bold hover:bg-muted disabled:opacity-40"
                >
                  <X className="size-4" /> رفض
                </button>
                <button
                  type="button"
                  onClick={() => decide.mutate({ action: "approve" })}
                  disabled={busy}
                  className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 text-xs font-bold text-white disabled:opacity-40"
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Check className="size-4" />
                  )}
                  قبول التقييم
                </button>
              </div>
            </>
          )}
        </>
      )}
    </article>
  );
}

/** One attachment, opened full size in a new tab — a card is too small to judge a screenshot. */
function Evidence({
  label,
  url,
  instagram = false,
}: {
  label: string;
  url: string | null;
  instagram?: boolean;
}) {
  if (!url) {
    return (
      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-border text-[10.5px] font-bold text-muted-foreground">
        لا يوجد {label}
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="group relative block h-24 overflow-hidden rounded-xl border border-border"
    >
      {isVideoUrl(url) ? (
        <video src={url} className="h-full w-full object-cover" muted playsInline />
      ) : (
        <img src={url} alt={label} loading="lazy" className="h-full w-full object-cover" />
      )}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/55 px-2 py-1 text-[10px] font-bold text-white">
        {instagram ? <Instagram className="h-3 w-3" /> : null}
        {label}
      </span>
    </a>
  );
}
