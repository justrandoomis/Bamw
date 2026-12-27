import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useCurrency } from "@/context/CurrencyContext";
import { adminApi } from "@/lib/api";
import { dinarText, walletAmountIqd, walletAmountText, type WalletUnit } from "@/lib/wallet-money";
import { Button, Field, FormSection, Sheet, TextInput, useConfirm } from "./kit";
import { LtrInput } from "./services/LtrInput";

export function WalletAdjustment({
  userId,
  name,
  threadId,
  onChanged,
  onBusy,
}: {
  userId: string;
  name: string;
  threadId?: string;
  onChanged: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { usdIqdRate } = useCurrency();
  const [unit, setUnit] = useState<WalletUnit>("IQD");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const { confirm, dialog } = useConfirm();
  const queryClient = useQueryClient();
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const amount = Number(value);
  const iqd = walletAmountIqd(amount, unit, usdIqdRate);
  const valid = iqd != null && (!threadId || iqd > 0);
  const label = iqd ? walletAmountText(Math.abs(amount), unit, Math.abs(iqd)) : "";

  const adjust = useMutation({
    mutationFn: adminApi.adjustBalance,
    onSuccess: (result) => {
      attempt.current = null;
      setValue("");
      setNote("");
      toast.success(
        `${result.adjustedIqd > 0 ? "تمت إضافة" : "تم خصم"} ${dinarText(Math.abs(result.adjustedIqd))}`,
      );
      if (threadId && !result.noticeSent)
        toast.warning("تمت التعبئة، لكن تعذّر إرسال إشعار المحادثة. لا تكرر العملية.");
      if (threadId) {
        void queryClient.invalidateQueries({ queryKey: ["thread-messages", threadId] });
        void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      }
      void queryClient.invalidateQueries({ queryKey: ["user-logs", userId] });
      onChanged();
    },
    onError: (error: Error) => {
      const reason = error.message;
      toast.error(
        reason.includes("insufficient_balance")
          ? "الرصيد غير كافٍ للخصم"
          : reason.includes("rate_changed")
            ? "تغيّر سعر الصرف. حدّث الصفحة وراجع المبلغ مرة أخرى."
            : reason.includes("wrong_thread")
              ? "تعذّر التحقق من صاحب المحادثة"
              : "تعذّر تأكيد العملية. راجع سجل المحفظة قبل المحاولة مجدداً.",
      );
    },
    onSettled: () => onBusy(false),
  });

  async function submit() {
    if (!valid || !iqd || adjust.isPending) return;
    const ok = await confirm({
      title: iqd > 0 ? `إضافة ${label} إلى محفظة ${name}؟` : `خصم ${label} من محفظة ${name}؟`,
      description: threadId
        ? "سيُضاف الرصيد فعلياً ويصل إشعار إلى العميل في هذه المحادثة."
        : "ستظهر العملية في سجل المحفظة.",
      confirmLabel: iqd > 0 ? "تأكيد الإضافة" : "تأكيد الخصم",
    });
    if (!ok) return;
    const key = JSON.stringify([userId, threadId, amount, unit, iqd, note]);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    onBusy(true);
    adjust.mutate({
      userId,
      amount,
      currency: unit,
      expectedIqd: iqd,
      description: note,
      threadId,
      operationId: attempt.current.id,
    });
  }

  return (
    <FormSection
      title={threadId ? "إضافة رصيد للعميل" : "تعديل الرصيد يدوياً"}
      description={
        threadId
          ? "يُحفظ الرصيد بالدينار العراقي."
          : "المبلغ الموجب يضيف والسالب يخصم. الرصيد بالدينار العراقي."
      }
    >
      <div className="flex gap-2" role="group" aria-label="عملة المبلغ">
        {(["IQD", "USD"] as const).map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={unit === code}
            disabled={adjust.isPending}
            className="min-h-11 flex-1 rounded-xl border border-border text-sm font-bold aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => {
              if (unit !== code) {
                setUnit(code);
                setValue("");
              }
            }}
          >
            {code === "USD" ? "دولار أمريكي $" : "دينار عراقي د.ع"}
          </button>
        ))}
      </div>
      <Field
        label="المبلغ"
        hint={unit === "USD" ? `كل دولار = ${dinarText(usdIqdRate)}` : "أدخل عدداً صحيحاً بالدينار"}
      >
        <LtrInput
          type="number"
          inputMode="decimal"
          step={unit === "USD" ? 0.01 : 1}
          start={unit === "USD" ? "$" : "د.ع"}
          value={value}
          disabled={adjust.isPending}
          onChange={(event) => setValue(event.target.value)}
        />
      </Field>
      {valid && (
        <p className="text-sm font-bold" role="status">
          {amount > 0 ? "سيُضاف" : "سيُخصم"} {label}
        </p>
      )}
      {!threadId && (
        <Field label="السبب" hint="يظهر في سجل الحركات.">
          <TextInput
            value={note}
            disabled={adjust.isPending}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
      )}
      <Button
        variant="primary"
        block
        loading={adjust.isPending}
        disabled={!valid}
        onClick={() => void submit()}
      >
        {threadId ? "مراجعة المبلغ" : "تحديث الرصيد"}
      </Button>
      {dialog}
    </FormSection>
  );
}

export function ChatWalletCredit({
  userId,
  name,
  threadId,
}: {
  userId: string;
  name: string;
  threadId: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-300"
      >
        <Wallet className="size-4" /> إرسال رصيد
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={name} dismissible={!busy}>
        {open && (
          <WalletAdjustment
            userId={userId}
            name={name}
            threadId={threadId}
            onBusy={setBusy}
            onChanged={() => setOpen(false)}
          />
        )}
      </Sheet>
    </>
  );
}
