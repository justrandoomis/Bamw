import { Check, EyeOff, Instagram, ShieldCheck, Star, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { isVideoUrl } from "@/lib/uploads";

import {
  AdminPage,
  Button,
  EmptyState,
  formatRelative,
  IconButton,
  LoadingLabel,
  Sheet,
  Skeleton,
  StatusBadge,
  Toolbar,
  useConfirm,
  type Tone,
} from "./kit";
import ReviewPromptSettings from "./ReviewPromptSettings";
import { QueueStages } from "./services/QueueList";

interface AdminReview {
  id: string;
  product_id: string;
  user_id: string;
  order_id: string | null;
  rating: number;
  comment: string;
  screenshot_url?: string | null;
  status: string;
  is_buyer?: number | boolean;
  created_at: string;
  user_name?: string | null;
}

type Filter = "pending" | "approved" | "hidden" | "all";

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "بانتظار الموافقة", tone: "warning" },
  approved: { label: "منشور", tone: "success" },
  hidden: { label: "مخفي", tone: "neutral" },
};

/**
 * Member reviews, moderated in one pass: the waiting ones first, each with
 * «نشر» and «إخفاء» on the card, so a queue of ten is ten taps. Stored in D1;
 * every action is a PATCH to `/api/reviews` and the list reloads after it.
 */
export default function ReviewsManager() {
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/reviews?scope=all", { credentials: "include" });
      if (!res.ok) throw new Error("تعذّر تحميل التقييمات");
      const data = (await res.json()) as { reviews?: AdminReview[] };
      setReviews(data.reviews ?? []);
      setFailed(false);
    } catch (error) {
      setReviews([]);
      setFailed(true);
      toast.error(error instanceof Error ? error.message : "تعذّر تحميل التقييمات");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: "approve" | "hide" | "delete") => {
    setBusy(`${id}:${action}`);
    try {
      const res = await fetch("/api/reviews", {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        toast.error(data.message || data.error || "تعذّر تحديث التقييم");
        return;
      }
      await load();
    } finally {
      setBusy(null);
    }
  };

  const remove = async (review: AdminReview) => {
    const ok = await confirm({
      title: "حذف التقييم؟",
      description: "يُحذف نهائياً من المتجر. لا يمكن التراجع.",
      confirmLabel: "حذف",
    });
    if (ok) await act(review.id, "delete");
  };

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, hidden: 0, all: reviews.length };
    for (const r of reviews) {
      if (r.status === "pending") c.pending += 1;
      else if (r.status === "approved") c.approved += 1;
      else if (r.status === "hidden") c.hidden += 1;
    }
    return c;
  }, [reviews]);

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return reviews.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!term) return true;
      return `${r.comment} ${r.user_name ?? ""} ${r.product_id}`.toLowerCase().includes(term);
    });
  }, [reviews, query, filter]);

  const average = reviews.length
    ? Math.round((reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length) * 10) /
      10
    : 0;

  return (
    <AdminPage
      title="التقييمات"
      count={loading && !reviews.length ? undefined : reviews.length}
      subtitle={reviews.length ? `المعدل ${average} من 5` : undefined}
      secondaryActions={[
        { label: "رابط منشور التقييم", icon: Instagram, onSelect: () => setPromptOpen(true) },
      ]}
      toolbar={
        <div className="space-y-3">
          <QueueStages<Filter>
            value={filter}
            onChange={setFilter}
            stages={[
              { value: "pending", label: "تنتظر", count: counts.pending },
              { value: "approved", label: "منشورة", count: counts.approved },
              { value: "hidden", label: "مخفية", count: counts.hidden },
              { value: "all", label: "الكل", count: counts.all },
            ]}
          />
          <Toolbar
            search={{
              value: query,
              onChange: setQuery,
              placeholder: "ابحث في النص أو الاسم أو المنتج",
            }}
          />
        </div>
      }
    >
      {loading && reviews.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-border bg-card p-4" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-12 w-full" />
            </div>
          ))}
          <LoadingLabel />
        </div>
      ) : failed ? (
        <EmptyState
          title="تعذّر تحميل التقييمات"
          description="تحقق من الاتصال ثم أعد المحاولة."
          action={
            <Button variant="secondary" onClick={() => void load()}>
              إعادة المحاولة
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            compact
            icon={Star}
            title={
              query
                ? "لا تقييمات بهذا البحث"
                : filter === "pending"
                  ? "لا تقييمات تنتظر الموافقة."
                  : "لا تقييمات هنا."
            }
          />
        </div>
      ) : (
        <ul
          aria-label="التقييمات"
          className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card"
        >
          {rows.map((r) => {
            const status = STATUS[r.status] ?? { label: r.status, tone: "neutral" as Tone };
            const stars = Math.max(1, Math.min(5, Number(r.rating) || 0));
            const buyer = Boolean(r.is_buyer || r.order_id);
            return (
              <li key={r.id} className="space-y-2.5 px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{r.user_name || r.user_id.slice(0, 8)}</span>
                  {buyer ? (
                    <StatusBadge tone="success">
                      <ShieldCheck className="h-3 w-3" aria-hidden />
                      مشتري موثق
                    </StatusBadge>
                  ) : null}
                  {filter === "all" || r.status !== filter ? (
                    <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                  ) : null}
                  <span className="ms-auto flex items-center gap-1 text-[13px] text-muted-foreground">
                    <span aria-label={`${stars} من 5`} className="text-[var(--adm-warning)]">
                      {"★".repeat(stars)}
                      <span className="text-muted-foreground/40">{"★".repeat(5 - stars)}</span>
                    </span>
                    <span aria-hidden>·</span>
                    {formatRelative(r.created_at)}
                  </span>
                </div>

                <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-foreground">
                  {r.comment || <span className="text-muted-foreground">بلا تعليق نصي.</span>}
                </p>

                <div className="flex flex-wrap items-end gap-3">
                  {r.screenshot_url ? (
                    <a
                      href={r.screenshot_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-lg border border-border"
                      aria-label="فتح المرفق"
                    >
                      {/* A review attachment may be a clip — an <img> would show a broken image. */}
                      {isVideoUrl(r.screenshot_url) ? (
                        <video
                          src={r.screenshot_url}
                          className="h-24 w-auto max-w-[200px] object-cover"
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        <img
                          src={r.screenshot_url}
                          alt="صورة مرفقة بالتقييم"
                          loading="lazy"
                          className="h-24 w-auto max-w-[200px] object-cover"
                        />
                      )}
                    </a>
                  ) : null}
                  <p className="min-w-0 truncate text-[12.5px] text-muted-foreground">
                    المنتج: <span dir="ltr">{r.product_id}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {r.status !== "approved" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Check}
                      loading={busy === `${r.id}:approve`}
                      disabled={busy !== null}
                      onClick={() => void act(r.id, "approve")}
                    >
                      نشر
                    </Button>
                  ) : null}
                  {r.status !== "hidden" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={EyeOff}
                      loading={busy === `${r.id}:hide`}
                      disabled={busy !== null}
                      onClick={() => void act(r.id, "hide")}
                    >
                      إخفاء
                    </Button>
                  ) : null}
                  <IconButton
                    icon={Trash2}
                    label="حذف التقييم"
                    className="ms-auto text-[var(--adm-danger-ink)]"
                    disabled={busy !== null}
                    onClick={() => void remove(r)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet
        open={promptOpen}
        onOpenChange={setPromptOpen}
        title="رابط منشور التقييم"
        description="يفتحه الزبون في الخطوة الثانية من التقييم."
        size="lg"
      >
        {/* Set the post the review's second step opens, before moderating what it produced. */}
        <ReviewPromptSettings />
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
