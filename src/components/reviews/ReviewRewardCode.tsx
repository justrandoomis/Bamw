import { useState } from "react";
import { Check, Copy, Gift } from "lucide-react";
import { toast } from "sonner";
import { currentLang, tr } from "@/i18n";

export interface ReviewRewardData {
  code: string;
  amountIqd: number;
  expiresAt: string;
}

export function ReviewRewardCode({ reward }: { reward: ReviewRewardData }) {
  const [copied, setCopied] = useState(false);
  const locale = currentLang() === "ar" ? "ar-IQ" : currentLang();
  const expiry = new Date(reward.expiresAt);
  const expired = expiry.getTime() <= Date.now();
  const expiryText = Number.isNaN(expiry.getTime())
    ? ""
    : expiry.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reward.code);
      setCopied(true);
      toast.success(tr("تم نسخ كود الخصم"));
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(tr("تعذّر النسخ، انسخ الكود يدويًا"));
    }
  };

  return (
    <div
      data-private
      data-clarity-mask="true"
      data-sentry-block="true"
      className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-start"
    >
      <div className="mb-2 flex items-center gap-2 text-xs font-black text-emerald-700 dark:text-emerald-300">
        <Gift className="h-4 w-4" />
        <span>
          {tr("كود خصم")} {Number(reward.amountIqd).toLocaleString(locale)} {tr("د.ع")}
        </span>
      </div>
      {expired ? (
        <p className="text-xs font-bold text-muted-foreground">{tr("انتهت الصلاحية")}</p>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-background/80 px-3 py-2">
          <code className="select-all text-sm font-black tracking-wider text-foreground" dir="ltr">
            {reward.code}
          </code>
          <button
            type="button"
            onClick={() => void copy()}
            className="rounded-lg p-1.5 text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-300"
            aria-label={tr("نسخ كود الخصم")}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
      )}
      {!expired && (
        <p className="mt-2 text-[11px] font-semibold text-muted-foreground">
          {expiryText
            ? `${tr("صالح لحسابك مرة واحدة حتى")} ${expiryText}`
            : tr("صالح لحسابك مرة واحدة")}
          .
        </p>
      )}
    </div>
  );
}

export default ReviewRewardCode;
