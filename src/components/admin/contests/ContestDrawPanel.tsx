import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Copy, Dices, ShieldCheck, UserX } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import type { AdminContestDetail, AdminContestWinner } from "@/lib/contests.admin";

import {
  Button,
  DataList,
  EmptyState,
  formatCount,
  KeyValue,
  Panel,
  Sheet,
  StatusBadge,
  useConfirm,
  type Tone,
} from "../kit";
import { copyText } from "../marketing/copy";
import { ReasonDialog, SheetSection } from "../marketing/parts";
import { formatWhen } from "../marketing/time";

const STATUS: Record<AdminContestWinner["status"], { label: string; tone: Tone }> = {
  confirmed: { label: "فائز", tone: "success" },
  pending: { label: "بانتظار تأكيدك", tone: "warning" },
  standby: { label: "احتياط", tone: "neutral" },
  disqualified: { label: "مستبعد", tone: "danger" },
};

const winnerName = (w: AdminContestWinner) =>
  w.source === "instagram"
    ? // Left-to-right isolate, so «@name» keeps its @ in front inside Arabic text.
      `\u2066@${w.instagramUsername ?? ""}\u2069`
    : (w.name ?? "—");

/**
 * The draw, and what follows it: winners and alternates in the order the
 * system picked them, the proof, and the admin's two hands — confirm, or set
 * aside (which promotes the next alternate; it never draws again).
 *
 * The draw is the server's alone (`contestAction: draw`); this screen only
 * asks for it, once, and shows what came back.
 */
export default function ContestDrawPanel({
  detail,
  onChanged,
}: {
  detail: AdminContestDetail;
  onChanged: () => void;
}) {
  const { contest, winners, stats } = detail;
  const { confirm: ask, dialog } = useConfirm();
  const [openId, setOpenId] = useState<string | null>(null);
  const [setAside, setSetAside] = useState<AdminContestWinner | null>(null);
  const instagram = contest.settings.drawSource === "instagram";
  const drawn = contest.status === "drawn";
  const open = winners.find((w) => w.id === openId) ?? null;

  const draw = useMutation({
    mutationFn: () =>
      adminApi.contestAction<{ winners: number; alternates: number }>({
        action: "draw",
        contestId: contest.id,
      }),
    onSuccess: (data) => {
      toast.success(`تم السحب: ${data.winners} فائز و${data.alternates} احتياط`);
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const confirm = useMutation({
    mutationFn: (winnerId: string) =>
      adminApi.contestAction({ action: "confirm_winner", winnerId }),
    onSuccess: () => {
      toast.success("تم التأكيد — أُضيفت اللعبة إلى ألعاب الفائز");
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const disqualify = useMutation({
    mutationFn: (input: { winnerId: string; reason: string }) =>
      adminApi.contestAction<{ promoted: string | null }>({
        action: "disqualify_winner",
        ...input,
      }),
    onSuccess: (data) => {
      toast.success(
        data.promoted ? "استُبعد، ورُقّي الاحتياط التالي" : "استُبعد — لا احتياط متبقٍ",
      );
      setSetAside(null);
      setOpenId(null);
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const dm = (winner: AdminContestWinner) =>
    `🎉 مبروك! فزت في مسابقة «${contest.settings.title}» بلعبة ${contest.settings.prizeTitle}.\n` +
    `كود جائزتك: ${winner.claimCode}\n` +
    `ادخل حسابك في بنانتو ثم اكتب الكود في «لديك كود جائزة؟» هنا:\n${origin}/banana`;

  if (!drawn) {
    const canDraw =
      !instagram && stats.tickets > 0 && (contest.status === "open" || contest.status === "closed");
    return (
      <Panel>
        <div className="space-y-4">
          <p className="text-[14.5px] leading-relaxed">
            {instagram
              ? "يُسحب الفائز من تعليقات المنشور: اجلب التعليقات أو الصقها في تبويب «إنستغرام»، راجع الشروط، ثم اسحب من هناك."
              : `يختار السحب ${formatCount(contest.settings.winnersCount)} فائز و${formatCount(
                  contest.settings.alternatesCount,
                )} احتياط عشوائياً من ${formatCount(stats.tickets)} تذكرة. السحب نهائي ولا يُعاد — الاحتياط هو البديل لأي فائز يُستبعد.`}
          </p>
          {contest.settings.autoDraw && contest.settings.endsAt ? (
            <p className="text-[13.5px] text-muted-foreground">
              يُسحب تلقائياً عند الانتهاء: {formatWhen(contest.settings.endsAt)}
            </p>
          ) : null}
          {!instagram ? (
            <Button
              variant="primary"
              icon={Dices}
              loading={draw.isPending}
              disabled={!canDraw}
              onClick={async () => {
                const ok = await ask({
                  title: "اسحب الفائزين الآن؟",
                  description: "السحب نهائي: يُغلق الدخول ويُختار الفائزون الآن، ولا يُعاد.",
                  confirmLabel: "اسحب الآن",
                  tone: "default",
                });
                if (ok) draw.mutate();
              }}
            >
              اسحب الآن
            </Button>
          ) : null}
          {!instagram && !canDraw && contest.status !== "draft" && stats.tickets === 0 ? (
            <p className="text-[13px] text-muted-foreground">لا تذاكر بعد، فلا سحب.</p>
          ) : null}
          {contest.status === "draft" ? (
            <p className="text-[13px] text-muted-foreground">انشر المسابقة أولاً.</p>
          ) : null}
        </div>
        {dialog}
      </Panel>
    );
  }

  return (
    <div className="space-y-6">
      <DataList<AdminContestWinner>
        label="الفائزون والاحتياط"
        rows={winners}
        rowKey={(w) => w.id}
        onRowClick={(w) => setOpenId(w.id)}
        activeKey={openId}
        empty={<EmptyState title="لا فائزين" compact />}
        columns={[
          {
            key: "position",
            header: "الترتيب",
            numeric: true,
            width: "88px",
            cell: (w) => (
              <span className="adm-num font-bold">
                {w.position}
                {w.alternate ? (
                  <span className="ms-1 text-[12px] font-normal text-muted-foreground">احتياط</span>
                ) : null}
              </span>
            ),
          },
          {
            key: "winner",
            header: "الفائز",
            cell: (w) => (
              <span className="block min-w-0">
                <span className="block truncate font-semibold" dir={w.source === "instagram" ? "ltr" : undefined}>
                  {winnerName(w)}
                </span>
                {w.claimCode ? (
                  <span className="block font-mono text-[12px] text-muted-foreground" dir="ltr">
                    {w.claimCode}
                    {w.claimedBy ? " · استُلمت" : ""}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: "entry",
            header: instagram ? "التعليق" : "التذكرة",
            hideBelow: "lg",
            cell: (w) =>
              w.source === "instagram" ? (
                <span className="line-clamp-2 text-muted-foreground" dir="auto">
                  {w.comment}
                </span>
              ) : (
                <span className="adm-num text-muted-foreground" dir="ltr">
                  #{w.entryNo}
                </span>
              ),
          },
          {
            key: "status",
            header: "الحالة",
            cell: (w) => (
              <StatusBadge tone={STATUS[w.status].tone} dot>
                {STATUS[w.status].label}
              </StatusBadge>
            ),
          },
        ]}
        card={(w) => ({
          leading: (
            <span className="adm-num grid h-9 w-9 place-items-center rounded-full bg-muted text-[14px] font-bold">
              {w.position}
            </span>
          ),
          title: <span dir={w.source === "instagram" ? "ltr" : undefined}>{winnerName(w)}</span>,
          subtitle:
            w.source === "instagram"
              ? w.comment ?? ""
              : `تذكرة #${w.entryNo ?? "—"}${w.alternate ? " · احتياط" : ""}`,
          meta: w.claimCode ? `${w.claimCode}${w.claimedBy ? " · استُلمت" : ""}` : undefined,
          badge: <StatusBadge tone={STATUS[w.status].tone}>{STATUS[w.status].label}</StatusBadge>,
        })}
      />

      {contest.proof ? (
        <Panel title="إثبات السحب" description="منشور للأعضاء ليتحققوا من عدالة السحب.">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-2.5 h-5 w-5 shrink-0 text-[var(--adm-success)]" aria-hidden="true" />
            <KeyValue
              className="min-w-0 flex-1"
              items={[
                { label: "التذاكر", value: formatCount(contest.proof.poolSize), ltr: true },
                { label: "seed", value: contest.proof.seed, ltr: true, copy: contest.proof.seed },
                {
                  label: "pool",
                  value: contest.proof.poolDigest,
                  ltr: true,
                  copy: contest.proof.poolDigest,
                },
                { label: "وقت السحب", value: formatWhen(contest.proof.drawnAt) },
              ]}
            />
          </div>
        </Panel>
      ) : null}

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpenId(null))}
        title={open ? `${open.alternate ? "احتياط" : "فائز"} رقم ${open.position}` : ""}
        footer={
          open && open.status === "pending" ? (
            <>
              <Button variant="dangerQuiet" icon={UserX} onClick={() => setSetAside(open)}>
                استبعاد
              </Button>
              <Button
                variant="primary"
                block
                icon={CheckCircle2}
                loading={confirm.isPending}
                onClick={() => confirm.mutate(open.id)}
              >
                تأكيد الفائز
              </Button>
            </>
          ) : open && open.status !== "disqualified" ? (
            <Button variant="dangerQuiet" block icon={UserX} onClick={() => setSetAside(open)}>
              استبعاد
            </Button>
          ) : undefined
        }
      >
        {open ? (
          <SheetSection title="الفائز">
            <StatusBadge tone={STATUS[open.status].tone} dot>
              {STATUS[open.status].label}
            </StatusBadge>
            <KeyValue
              items={[
                open.source === "instagram"
                  ? {
                      label: "الحساب",
                      value: (
                        <a
                          href={`https://instagram.com/${open.instagramUsername}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2"
                          dir="ltr"
                        >
                          @{open.instagramUsername}
                        </a>
                      ),
                    }
                  : { label: "العضو", value: open.name ?? "—" },
                open.source === "instagram"
                  ? { label: "التعليق", value: <span dir="auto">{open.comment}</span> }
                  : { label: "التذكرة", value: `#${open.entryNo ?? "—"}`, ltr: true },
                ...(open.claimCode
                  ? [
                      {
                        label: "كود الجائزة",
                        value: open.claimCode,
                        ltr: true,
                        copy: open.claimCode,
                        hint: open.claimedBy ? `استُلمت ${formatWhen(open.claimedAt)}` : "لم تُستلم بعد",
                      },
                    ]
                  : []),
                ...(open.note ? [{ label: "ملاحظة", value: open.note }] : []),
              ]}
            />
            {open.claimCode && !open.claimedBy && open.status === "confirmed" ? (
              <Button icon={Copy} onClick={() => void copyText(dm(open), "نُسخت رسالة الفائز")}>
                نسخ رسالة للفائز
              </Button>
            ) : null}
          </SheetSection>
        ) : null}
      </Sheet>

      <ReasonDialog
        open={setAside !== null}
        onOpenChange={(next) => (next ? null : setSetAside(null))}
        title={setAside ? `استبعاد ${winnerName(setAside)}؟` : ""}
        description="يُرقّى الاحتياط التالي تلقائياً. لا يُعاد السحب."
        initialReason="لم يطبّق الشروط"
        confirmLabel="استبعاد"
        busy={disqualify.isPending}
        onConfirm={(reason) =>
          setAside && disqualify.mutate({ winnerId: setAside.id, reason })
        }
      />
      {dialog}
    </div>
  );
}
