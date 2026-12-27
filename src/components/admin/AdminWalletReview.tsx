import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Check, CheckCircle2, ExternalLink, ImageOff, Loader2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { RechargeRequestWithUser } from "@/lib/types";

import { Button, formatMoney, KeyValue } from "./kit";
import { EshopProof, RechargeAmount } from "@/components/wallet/RechargeDetails";
import { requestedAmount } from "@/lib/wallet-money";
import { methodLabel } from "./rechargeMethods";

/**
 * Top-up review inside the Telegram Mini App.
 *
 * It used to call the dashboard's own endpoints, which authenticate with the
 * site session cookie — and an operator reviewing a receipt on their phone has
 * no site session, so every call failed. It now talks to the Mini App endpoint,
 * which authenticates the signed Telegram launch itself and checks the operator
 * id server-side, and the receipt is fetched the same way.
 *
 * One request, one decision: amount and member at the top, the receipt large,
 * and approve / reject under the thumb. Each asks once more in place — no
 * dialog, the Mini App is already a small window.
 */
function launchInitData(): string {
  if (typeof window === "undefined") return "";
  const telegram = (window as any).Telegram?.WebApp;
  return typeof telegram?.initData === "string" ? telegram.initData : "";
}

async function reviewApi<T>(payload: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/public/telegram/wallet-review", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initData: launchInitData(), ...payload }),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error((data as { error?: string }).error || "request_failed");
  return data;
}

function haptic() {
  (window as any).Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("medium");
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div
      className="admin-flat flex min-h-[50vh] flex-col items-center justify-center gap-4 p-6 text-center"
      dir="rtl"
    >
      {children}
    </div>
  );
}

export default function AdminWalletReview({ id }: { id: string }) {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["tg_wallet_review", id],
    queryFn: () =>
      reviewApi<{ request: RechargeRequestWithUser }>({ action: "get", requestId: id }),
    retry: false,
  });

  const [finished, setFinished] = useState(false);
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const [proofFailed, setProofFailed] = useState(false);

  const req = data?.request;
  const proofSrc = `/api/public/telegram/wallet-review?requestId=${encodeURIComponent(id)}&initData=${encodeURIComponent(launchInitData())}`;

  const settle = (action: "approve" | "reject") => ({
    mutationFn: (requestId: string) =>
      reviewApi<{ creditedAmount?: number }>({ action, requestId, expectedIqd: req?.expectedIqd }),
    onSuccess: (result: { creditedAmount?: number }) => {
      toast.success(
        action === "approve"
          ? `تمت الموافقة وإضافة ${Math.round(Number(result?.creditedAmount ?? 0)).toLocaleString("en-US")} د.ع`
          : "تم رفض طلب الشحن",
      );
      setFinished(true);
      haptic();
    },
    onError: (error: Error) => {
      const reason = String(error.message);
      setAsking(null);
      if (reason.includes("already_settled")) {
        toast.error("سبق أن تمت معالجة هذا الطلب");
        setFinished(true);
        return;
      }
      toast.error(
        reason.includes("rate_changed")
          ? "تغيّر سعر الصرف، راجع المبلغ المحدّث قبل الموافقة"
          : "تعذر تنفيذ العملية",
      );
      void refetch();
    },
  });

  const approveRecharge = useMutation(settle("approve"));
  const rejectRecharge = useMutation(settle("reject"));
  const busy = approveRecharge.isPending || rejectRecharge.isPending;

  if (isLoading) {
    return (
      <Centered>
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
        <p role="status" className="font-semibold text-muted-foreground">
          جارٍ تحميل الطلب…
        </p>
      </Centered>
    );
  }

  if (!req && !finished) {
    return (
      <Centered>
        <AlertCircle className="h-10 w-10 text-[var(--adm-danger)]" aria-hidden="true" />
        <p className="text-[16px] font-bold">الطلب غير موجود أو تمت معالجته مسبقاً</p>
      </Centered>
    );
  }

  if (finished || req?.status !== "pending") {
    return (
      <Centered>
        <CheckCircle2 className="h-12 w-12 text-[var(--adm-success)]" aria-hidden="true" />
        <p className="text-[17px] font-bold">تمت معالجة الطلب</p>
        <Button variant="secondary" onClick={() => window.Telegram?.WebApp?.close()}>
          إغلاق النافذة
        </Button>
      </Centered>
    );
  }

  const name = req.user?.name || req.userName || req.userId;
  const amount = req.expectedIqd != null ? formatMoney(req.expectedIqd) : requestedAmount(req);

  return (
    <div className="admin-flat mx-auto max-w-md space-y-4 p-4" dir="rtl">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-muted-foreground">مراجعة طلب تعبئة</p>
          <h1 className="truncate text-[18px] font-bold">{name}</h1>
        </div>
        <div className="shrink-0 text-end">
          <RechargeAmount request={req} />
          <p className="text-[13px] text-muted-foreground">{methodLabel(req.method)}</p>
        </div>
      </header>

      {req.eshopCode && <EshopProof key={req.id} code={req.eshopCode} />}
      {req.proofUrl ? (
        proofFailed ? (
          <a
            href={proofSrc}
            target="_blank"
            rel="noreferrer"
            className="flex h-32 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted text-[14px] font-semibold text-muted-foreground"
          >
            <ImageOff className="h-5 w-5" aria-hidden="true" />
            فتح صورة الإثبات
          </a>
        ) : (
          <a
            href={proofSrc}
            target="_blank"
            rel="noreferrer"
            aria-label="عرض الإثبات بالحجم الكامل"
            className="relative block overflow-clip rounded-xl border border-border bg-muted"
          >
            <img
              src={proofSrc}
              alt="إثبات الدفع"
              onError={() => setProofFailed(true)}
              className="max-h-[55vh] w-full object-contain"
            />
            <span className="absolute bottom-2 start-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[12px] font-semibold text-white">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              الحجم الكامل
            </span>
          </a>
        )
      ) : !req.eshopCode ? (
        <div className="flex h-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted text-[14px] font-semibold text-muted-foreground">
          <ImageOff className="h-5 w-5" aria-hidden="true" />
          بلا إثبات
        </div>
      ) : null}

      <KeyValue items={[{ label: "رقم الطلب", value: req.id, ltr: true }]} />

      {asking ? (
        <div
          role="group"
          aria-label={asking === "approve" ? "تأكيد الموافقة" : "تأكيد الرفض"}
          className="space-y-3 rounded-xl border border-border bg-card p-4"
        >
          <p className="text-[15px] font-bold">
            {asking === "approve"
              ? `إضافة ${amount} إلى محفظة ${name}؟`
              : `رفض طلب ${name}؟ لن يُضاف شيء إلى محفظته.`}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
              رجوع
            </Button>
            <Button
              variant={asking === "approve" ? "primary" : "danger"}
              block
              loading={busy}
              icon={asking === "approve" ? Check : X}
              onClick={() =>
                asking === "approve"
                  ? approveRecharge.mutate(req.id)
                  : rejectRecharge.mutate(req.id)
              }
            >
              {asking === "approve" ? "نعم، أضف الرصيد" : "نعم، ارفض"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button
            variant="dangerQuiet"
            icon={X}
            disabled={busy}
            onClick={() => setAsking("reject")}
          >
            رفض
          </Button>
          <Button
            variant="primary"
            block
            icon={Check}
            disabled={busy}
            onClick={() => setAsking("approve")}
          >
            موافقة
          </Button>
        </div>
      )}
    </div>
  );
}
