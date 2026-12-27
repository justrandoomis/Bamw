import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, ExternalLink, ImageOff, Wallet, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import type { RechargeRequestWithUser } from "@/lib/types";
import { cn } from "@/lib/utils";

import {
  Button,
  DataList,
  EmptyState,
  formatMoney,
  formatRelative,
  KeyValue,
  Money,
  Panel,
  Section,
  Sheet,
  StatusBadge,
  TextInput,
  useConfirm,
} from "./kit";
import { methodLabel } from "./rechargeMethods";
import { EshopProof, RechargeAmount } from "@/components/wallet/RechargeDetails";
import { requestedAmount } from "@/lib/wallet-money";

const memberName = (request: RechargeRequestWithUser) =>
  request.user?.name || request.userName || "عضو غير معروف";

/**
 * Proof of payment, shown rather than linked: the receipt is the whole basis
 * for the decision. Served from the private files route, which only an
 * administrator can read. A picture that does not load becomes a link.
 */
function ProofImage({
  url,
  onOpen,
  className,
}: {
  url: string;
  onOpen: () => void;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className={cn(
          "flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-muted text-[13px] font-semibold text-muted-foreground",
          className,
        )}
      >
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        فتح الإثبات
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="تكبير صورة الإثبات"
      className={cn("overflow-clip rounded-lg border border-border bg-muted", className)}
    >
      <img
        src={url}
        alt="إثبات الدفع"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </button>
  );
}

function NoProof({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-muted text-[13px] font-semibold text-muted-foreground",
        className,
      )}
    >
      <ImageOff className="h-5 w-5" aria-hidden="true" />
      بلا إثبات
    </div>
  );
}

/**
 * Review queue for wallet top-ups, plus the log of everything already settled.
 *
 * Approving moves real money, so the decision is made with the receipt and the
 * member's identity both in view, and it is confirmed with the amount and the
 * name spelled out. The queue shows one request at a time — its proof large,
 * reject and approve under the thumb — and the rest wait in a short list
 * underneath; tap one to bring it up. Every settled request keeps who decided
 * it, when, and how much actually reached the wallet.
 */
export function RechargeReviewPanel({
  requests,
  onSettled,
  compact = false,
}: {
  requests: RechargeRequestWithUser[];
  onSettled?: () => void;
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [openSettled, setOpenSettled] = useState<RechargeRequestWithUser | null>(null);

  /* The queue is fair: the request that has waited longest comes up first. */
  const waitedSince = (r: RechargeRequestWithUser) => Date.parse(String(r.createdAt ?? "")) || 0;
  const pending = requests
    .filter((r) => r.status === "pending")
    .sort((a, b) => waitedSince(a) - waitedSince(b));
  const settled = requests.filter((r) => r.status !== "pending");

  const current = pending.find((r) => r.id === focusedId) ?? pending[0] ?? null;
  const others = pending.filter((r) => r !== current);

  const afterSettle = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    void queryClient.invalidateQueries({ queryKey: ["me"] });
    onSettled?.();
  };

  const review = useMutation({
    mutationFn: ({
      id,
      approve,
      expectedIqd,
    }: {
      id: string;
      approve: boolean;
      expectedIqd?: number;
    }) =>
      approve
        ? adminApi.approveRecharge(id, notes[id]?.trim() || undefined, expectedIqd)
        : adminApi.rejectRecharge(id, notes[id]?.trim() || undefined),
    onMutate: ({ id }) => setBusyId(id),
    onSuccess: (result: any, variables) => {
      if (variables.approve) {
        toast.success(
          `تمت الموافقة وإضافة ${formatMoney(result?.creditedAmount)} — الرصيد الآن ${formatMoney(result?.balance)}`,
        );
      } else {
        toast.success("تم رفض الطلب");
      }
      setNotes((prev) => ({ ...prev, [variables.id]: "" }));
      setFocusedId(null);
      afterSettle();
    },
    onError: (error: any) => {
      // A request settled a moment ago by someone else, or a credit that did
      // not go through, must never look like it worked.
      const code = String(error?.message || "");
      if (code.includes("rate_changed")) {
        toast.error("تغيّر سعر الصرف، راجع المبلغ المحدّث قبل الموافقة");
      } else if (code.includes("already_settled")) {
        toast.error("تمت معالجة هذا الطلب بالفعل — تم تحديث القائمة");
      } else if (code.includes("credit_failed")) {
        toast.error("تعذر إضافة الرصيد، أُعيد الطلب إلى قائمة الانتظار");
      } else if (code.includes("not_found")) {
        toast.error("الطلب غير موجود");
      } else {
        toast.error(code || "تعذر تنفيذ العملية");
      }
      afterSettle();
    },
    onSettled: () => setBusyId(null),
  });

  const decide = async (request: RechargeRequestWithUser, approve: boolean) => {
    const ok = await confirm(
      approve
        ? {
            title: `إضافة ${request.expectedIqd != null ? formatMoney(request.expectedIqd) : requestedAmount(request)} إلى محفظة ${memberName(request)}؟`,
            description: `${methodLabel(request.method)} · الرصيد الآن ${formatMoney(request.user?.walletBalance)}. تأكد من الإثبات قبل الموافقة.`,
            confirmLabel: "موافقة وإضافة الرصيد",
            tone: "default",
          }
        : {
            title: "رفض طلب الشحن؟",
            description: `لن يُضاف شيء إلى محفظة ${memberName(request)}.`,
            confirmLabel: "رفض الطلب",
          },
    );
    if (ok) review.mutate({ id: request.id, approve, expectedIqd: request.expectedIqd });
  };

  return (
    <div className="space-y-8">
      <Section
        title="بانتظار المراجعة"
        description={
          pending.length > 1 ? `${pending.length} طلبات تنتظر — تبدأ بالأقدم.` : undefined
        }
      >
        {!current ? (
          <Panel flush>
            <EmptyState icon={CheckCircle2} compact title="لا طلبات تنتظر المراجعة." />
          </Panel>
        ) : (
          <>
            <Panel flush>
              <article aria-label={`طلب شحن من ${memberName(current)}`}>
                <div className="grid gap-4 p-4 md:grid-cols-[11rem_1fr]">
                  <div className="flex items-start justify-between gap-3 md:col-start-2 md:row-start-1">
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-bold">{memberName(current)}</p>
                      <p className="truncate text-[13px] text-muted-foreground" dir="ltr">
                        {current.user?.phone ||
                          (current.user?.username ? `@${current.user.username}` : current.userId)}
                      </p>
                    </div>
                    <div className="shrink-0 text-end">
                      <RechargeAmount request={current} />
                      <p className="text-[13px] text-muted-foreground">
                        {methodLabel(current.method)}
                      </p>
                    </div>
                  </div>
                  {current.proofUrl ? (
                    <ProofImage
                      key={current.id}
                      url={current.proofUrl}
                      onOpen={() => setProofUrl(current.proofUrl!)}
                      className="h-64 w-full md:col-start-1 md:row-span-2 md:row-start-1 md:h-56"
                    />
                  ) : !current.eshopCode ? (
                    <NoProof className="h-16 w-full md:col-start-1 md:row-span-2 md:row-start-1 md:h-44" />
                  ) : null}
                  <div className="min-w-0 space-y-3 md:col-start-2 md:row-start-2">
                    {current.eshopCode && <EshopProof key={current.id} code={current.eshopCode} />}
                    <KeyValue
                      items={[
                        {
                          label: "الرصيد الحالي",
                          value: <Money value={current.user?.walletBalance} />,
                        },
                        { label: "وقت الطلب", value: formatRelative(current.createdAt) || "—" },
                        ...(current.user?.email
                          ? [{ label: "البريد", value: current.user.email, ltr: true }]
                          : []),
                        ...(current.user?.isAdmin
                          ? [
                              {
                                label: "الحساب",
                                value: <StatusBadge tone="info">مشرف</StatusBadge>,
                              },
                            ]
                          : []),
                      ]}
                    />
                    <TextInput
                      aria-label="ملاحظة مع القرار"
                      placeholder="ملاحظة تُحفظ مع القرار (اختياري)"
                      value={notes[current.id] ?? ""}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [current.id]: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <div className="flex gap-2 border-t border-border p-3 md:justify-end">
                  <Button
                    variant="dangerQuiet"
                    icon={X}
                    disabled={busyId === current.id}
                    onClick={() => void decide(current, false)}
                  >
                    رفض
                  </Button>
                  <Button
                    variant="primary"
                    block
                    className="md:w-auto md:max-w-[280px] md:px-8"
                    icon={Check}
                    loading={busyId === current.id}
                    onClick={() => void decide(current, true)}
                  >
                    موافقة وإضافة الرصيد
                  </Button>
                </div>
              </article>
            </Panel>

            {others.length ? (
              <Panel title="تنتظر بعده" flush>
                <ul className="divide-y divide-border">
                  {others.map((request) => (
                    <li key={request.id}>
                      <button
                        type="button"
                        onClick={() => setFocusedId(request.id)}
                        className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-[var(--adm-hover)]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {memberName(request)}
                          </span>
                          <span className="block truncate text-[12.5px] text-muted-foreground">
                            {methodLabel(request.method)} · {formatRelative(request.createdAt)}
                            {request.proofUrl ? "" : " · بلا إثبات"}
                          </span>
                        </span>
                        <bdi className="font-bold">{requestedAmount(request)}</bdi>
                      </button>
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </>
        )}
      </Section>

      <Section title="سجل العمليات">
        <DataList<RechargeRequestWithUser>
          label="سجل الشحن"
          rows={settled.slice(0, compact ? 10 : 100)}
          rowKey={(r) => r.id}
          onRowClick={setOpenSettled}
          activeKey={openSettled?.id}
          columns={[
            {
              key: "member",
              header: "العضو",
              cell: (r) => (
                <div className="min-w-0">
                  <div className="truncate font-semibold">{r.user?.name || r.userId}</div>
                  {r.adminNotes ? (
                    <div className="truncate text-[12.5px] text-muted-foreground">
                      {r.adminNotes}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: "amount",
              header: "المبلغ",
              numeric: true,
              cell: (r) => <CreditedAmount request={r} />,
            },
            {
              key: "method",
              header: "الطريقة",
              hideBelow: "lg",
              cell: (r) => <span className="text-muted-foreground">{methodLabel(r.method)}</span>,
            },
            { key: "decision", header: "القرار", cell: (r) => <Decision request={r} /> },
            {
              key: "by",
              header: "بواسطة",
              hideBelow: "lg",
              cell: (r) => <span className="text-muted-foreground">{reviewer(r)}</span>,
            },
            {
              key: "at",
              header: "التاريخ",
              hideBelow: "xl",
              cell: (r) => (
                <span className="text-muted-foreground">
                  {formatRelative(r.reviewedAt || r.updatedAt)}
                </span>
              ),
            },
          ]}
          card={(r) => ({
            title: r.user?.name || r.userId,
            subtitle: `${methodLabel(r.method)} · ${reviewer(r)}`,
            meta: formatRelative(r.reviewedAt || r.updatedAt),
            trailing: <CreditedAmount request={r} />,
            badge: <Decision request={r} />,
          })}
          empty={<EmptyState icon={Wallet} compact title="لا عمليات سابقة بعد." />}
        />
      </Section>

      <Sheet
        open={proofUrl !== null}
        onOpenChange={(open) => (open ? null : setProofUrl(null))}
        title="إثبات الدفع"
        size="xl"
        footer={
          proofUrl ? (
            <a
              href={proofUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card font-bold hover:bg-[var(--adm-hover)] lg:h-10"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              فتح في تبويب جديد
            </a>
          ) : undefined
        }
      >
        {proofUrl ? (
          <img src={proofUrl} alt="إثبات الدفع" className="mx-auto w-full max-w-3xl rounded-lg" />
        ) : null}
      </Sheet>

      <Sheet
        open={openSettled !== null}
        onOpenChange={(open) => (open ? null : setOpenSettled(null))}
        title={openSettled ? `شحن ${memberName(openSettled)}` : ""}
        description={openSettled ? methodLabel(openSettled.method) : undefined}
      >
        {openSettled ? (
          <div className="space-y-4">
            <KeyValue
              items={[
                { label: "القرار", value: <Decision request={openSettled} /> },
                { label: "المطلوب", value: <bdi>{requestedAmount(openSettled)}</bdi> },
                { label: "وصل إلى المحفظة", value: <CreditedAmount request={openSettled} /> },
                { label: "بواسطة", value: reviewer(openSettled) },
                {
                  label: "التاريخ",
                  value: formatRelative(openSettled.reviewedAt || openSettled.updatedAt) || "—",
                },
                ...(openSettled.adminNotes
                  ? [{ label: "ملاحظة", value: openSettled.adminNotes }]
                  : []),
                {
                  label: "العضو",
                  value: openSettled.user?.name || "—",
                  hint: <span dir="ltr">{openSettled.userId}</span>,
                },
              ]}
            />
            {openSettled.proofUrl ? (
              <ProofImage
                key={openSettled.id}
                url={openSettled.proofUrl}
                onOpen={() => setProofUrl(openSettled.proofUrl!)}
                className="h-64 w-full"
              />
            ) : (
              <NoProof className="h-20 w-full" />
            )}
          </div>
        ) : null}
      </Sheet>
      {dialog}
    </div>
  );
}

function reviewer(request: RechargeRequestWithUser) {
  const name = request.reviewedByName || request.reviewedBy || "—";
  return request.reviewSource === "telegram" ? `${name} (تليجرام)` : name;
}

function Decision({ request }: { request: RechargeRequestWithUser }) {
  return request.status === "approved" ? (
    <StatusBadge tone="success">مقبول</StatusBadge>
  ) : (
    <StatusBadge tone="danger">مرفوض</StatusBadge>
  );
}

function CreditedAmount({ request }: { request: RechargeRequestWithUser }) {
  return request.creditedAmount != null ? (
    <Money value={request.creditedAmount} />
  ) : (
    <bdi>{requestedAmount(request)}</bdi>
  );
}

export default RechargeReviewPanel;
