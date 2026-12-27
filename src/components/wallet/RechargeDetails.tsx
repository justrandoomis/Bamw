import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { dinarText, requestedAmount } from "@/lib/wallet-money";
import type { RechargeRequestWithUser } from "@/lib/types";
import { tr } from "@/i18n";

export function RechargeAmount({ request }: { request: RechargeRequestWithUser }) {
  const value = requestedAmount(request);
  return (
    <div className="space-y-1 text-end">
      <bdi className="block text-xl font-extrabold tabular-nums">{value}</bdi>
      {request.status === "pending" && request.expectedIqd != null && value.startsWith("$") && (
        <span className="block text-sm font-bold">
          {tr("سيُضاف")} <bdi>{dinarText(request.expectedIqd)}</bdi>
        </span>
      )}
    </div>
  );
}

/** Render the redeemable code only in an authenticated, pending admin review. */
export function EshopProof({ code }: { code: string }) {
  const [result, setResult] = useState<"ok" | "manual" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setResult("ok");
    } catch {
      setResult("manual");
    }
  }
  return (
    <div className="min-w-0 space-y-2 rounded-2xl border border-border bg-muted/40 p-3 text-center">
      <p className="text-sm font-bold">{tr("كود Nintendo eShop")}</p>
      <code
        className="block select-all break-all font-mono text-xl font-extrabold leading-relaxed tracking-wide"
        dir="ltr"
      >
        {code}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-bold text-background"
      >
        {result === "ok" ? <Check className="size-4" /> : <Copy className="size-4" />}
        {result === "ok" ? tr("تم النسخ") : tr("نسخ الكود")}
      </button>
      {result === "manual" && (
        <p role="status" className="text-sm">
          {tr("اضغط مطولاً على الكود لنسخه يدوياً")}
        </p>
      )}
    </div>
  );
}
