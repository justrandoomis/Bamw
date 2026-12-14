import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, Send } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type AccountBatchEntry, type AccountBatchProgress } from "@/lib/api";
import { parseAccountPaste } from "@/lib/account-paste";

import { Button, StatusBadge, TextArea, type Tone } from "./kit";

/** The server refuses anything larger, so the panel stops there too. */
const MAX_BATCH_ACCOUNTS = 50;

/**
 * Bulk account preparation for a single order line.
 *
 * Staff paste every account they have prepared in one go, and the buyer then
 * receives them one at a time: the next account is only released once the
 * current one has been registered, so the customer is never handed a stack of
 * logins to work through at once.
 *
 * Read top to bottom it is the job's own order: what is already queued and
 * the one button that moves it on, then the box to add more.
 */
export function AccountBatchPanel({
  orderId,
  itemId,
  onOrderChanged,
}: {
  orderId: string;
  itemId: string;
  onOrderChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const [paste, setPaste] = useState("");
  const pasteId = useId();
  const pasteHintId = useId();

  const statusKey = ["account-batch", orderId, itemId] as const;
  const status = useQuery({
    queryKey: statusKey,
    queryFn: () => api.accountBatchStatus({ orderId, itemId }),
    refetchInterval: 20_000,
  });

  const progress: AccountBatchProgress | undefined = status.data?.progress;
  const parsed = useMemo(() => parseAccountPaste(paste), [paste]);
  const overLimit = parsed.accounts.length > MAX_BATCH_ACCOUNTS;

  const applyProgress = (next: AccountBatchProgress) => {
    queryClient.setQueryData(statusKey, { progress: next });
  };

  const stage = useMutation({
    mutationFn: () =>
      api.stageAccountBatch({
        orderId,
        itemId,
        // Only the login and the password ever leave this panel: the game name
        // and any supplier note stay behind.
        accounts: parsed.accounts.slice(0, MAX_BATCH_ACCOUNTS).map((account) => ({
          email: account.username,
          password: account.password,
        })),
      }),
    onSuccess: (result) => {
      applyProgress(result.progress);
      setPaste("");
      toast.success(`تمت إضافة ${result.added} حساب إلى الطابور`);
    },
    onError: (err: Error) => toast.error(err.message || "تعذّر تجهيز الحسابات"),
  });

  const release = useMutation({
    mutationFn: () => api.releaseNextAccount({ orderId, itemId }),
    onSuccess: (result) => {
      applyProgress(result.progress);
      onOrderChanged?.();
      toast.success(`تم إرسال الحساب رقم ${result.released} للعميل`);
    },
    onError: (err: Error) => {
      // The server refuses while an account is still with the buyer; that is a
      // normal state, not a failure, so it reads as guidance rather than red.
      toast.message(err.message || "لا يوجد حساب جاهز للإرسال");
      void status.refetch();
    },
  });

  const busy = stage.isPending || release.isPending;
  const hasQueue = Boolean(progress && progress.total > 0);
  const waitingOnBuyer = Boolean(progress?.current);
  const canRelease = Boolean(progress?.next) && !waitingOnBuyer;

  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      dir="rtl"
      aria-label="تجهيز الحسابات دفعة واحدة"
    >
      <header className="flex items-center justify-between gap-2">
        <h4 className="text-[15px] font-bold text-foreground">تجهيز الحسابات دفعة واحدة</h4>
        {hasQueue && progress ? (
          <span className="adm-num text-[13px] font-semibold text-muted-foreground tabular-nums">
            {progress.registered}/{progress.total} مكتمل
          </span>
        ) : null}
      </header>

      {hasQueue && progress ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="neutral">بالانتظار {progress.staged}</StatusBadge>
            <StatusBadge tone="warning">مع العميل {progress.sent}</StatusBadge>
            <StatusBadge tone="success">مسجّل {progress.registered}</StatusBadge>
          </div>

          <ol className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {progress.entries.map((entry) => (
              <BatchRow key={entry.id} entry={entry} />
            ))}
          </ol>

          <div className="space-y-2">
            <p className="text-[13px] leading-relaxed text-muted-foreground" aria-live="polite">
              {waitingOnBuyer
                ? "الحساب الحالي مع العميل — يُرسل التالي بعد تأكيد تسجيله."
                : progress.next
                  ? "الحساب التالي جاهز للإرسال."
                  : "لا حسابات متبقية في الطابور."}
            </p>
            <Button
              variant="primary"
              block
              icon={Send}
              loading={release.isPending}
              disabled={busy || !canRelease}
              onClick={() => release.mutate()}
            >
              إرسال التالي
            </Button>
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <label htmlFor={pasteId} className="block text-[14px] font-semibold text-foreground">
          {hasQueue ? "إضافة حسابات أخرى" : "الصق الحسابات"}
        </label>
        <TextArea
          id={pasteId}
          aria-describedby={pasteHintId}
          value={paste}
          onChange={(event) => setPaste(event.target.value)}
          rows={4}
          dir="ltr"
          placeholder={
            "account1@mail.com:Pass123\naccount2@mail.com,Pass456\naccount3@mail.com Pass789"
          }
          className="font-mono text-[13px]"
        />
        <p id={pasteHintId} className="text-[12.5px] leading-relaxed text-muted-foreground">
          {parsed.accounts.length > 0 ? (
            <span
              className={
                overLimit
                  ? "font-bold text-[var(--adm-danger-ink)]"
                  : "font-bold text-[var(--adm-success-ink)]"
              }
            >
              {parsed.accounts.length} حساب جاهز للإضافة
              {overLimit ? ` (الحد ${MAX_BATCH_ACCOUNTS})` : ""}
            </span>
          ) : (
            "سطر لكل حساب — يُستخرج اليوزر وكلمة المرور فقط."
          )}
          {parsed.duplicates.length > 0 ? (
            <span className="ms-2 text-[var(--adm-warning-ink)]">
              (تم تجاهل {parsed.duplicates.length} مكرر)
            </span>
          ) : null}
          {parsed.skipped.length > 0 ? (
            <span className="ms-2 text-[var(--adm-danger-ink)]">
              ({parsed.skipped.length} سطر غير مقروء)
            </span>
          ) : null}
        </p>
      </div>

      {parsed.accounts.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[12.5px] font-bold text-muted-foreground">سيُرسل للعميل هذا فقط:</p>
          <ol className="max-h-40 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {parsed.accounts.slice(0, MAX_BATCH_ACCOUNTS).map((account, index) => (
              <li
                key={`${account.username}-${index}`}
                className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="adm-num shrink-0 font-bold text-muted-foreground">
                    {index + 1}.
                  </span>
                  <span className="truncate font-mono text-foreground" dir="ltr">
                    {account.username}
                  </span>
                  <span className="truncate font-mono text-muted-foreground" dir="ltr">
                    {account.password}
                  </span>
                </span>
                {account.label ? (
                  <span className="max-w-[45%] truncate text-[12px] text-muted-foreground">
                    {account.label}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <Button
        variant="secondary"
        block
        icon={ClipboardList}
        loading={stage.isPending}
        disabled={busy || parsed.accounts.length === 0 || overLimit}
        onClick={() => stage.mutate()}
      >
        إضافة للطابور
      </Button>
    </section>
  );
}

const ENTRY: Record<string, { label: string; tone: Tone }> = {
  registered: { label: "مسجّل", tone: "success" },
  sent: { label: "مع العميل", tone: "warning" },
  staged: { label: "بالانتظار", tone: "neutral" },
};

function BatchRow({ entry }: { entry: AccountBatchEntry }) {
  const state = ENTRY[entry.status] ?? ENTRY.staged!;
  return (
    <li className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
      <span className="flex min-w-0 items-center gap-2">
        <span className="adm-num shrink-0 font-bold text-muted-foreground">{entry.seq}.</span>
        <span className="truncate font-mono text-foreground" dir="ltr">
          {entry.email}
        </span>
      </span>
      <StatusBadge tone={state.tone}>
        {entry.status === "registered" ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : null}
        {state.label}
      </StatusBadge>
    </li>
  );
}

export default AccountBatchPanel;
