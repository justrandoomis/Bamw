import { useMutation } from "@tanstack/react-query";
import { Ban, Copy, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ENTRY_METHOD_LABELS } from "@/lib/contests";
import type {
  AdminContestDetail,
  AdminContestEntry,
  AdminContestTicket,
} from "@/lib/contests.admin";
import { adminApi } from "@/lib/api";

import {
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  formatCount,
  KeyValue,
  Panel,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  TextInput,
  useConfirm,
  type Tone,
} from "../kit";
import { copyText } from "../marketing/copy";
import { CopyButton, Note, ReasonDialog, SheetSection } from "../marketing/parts";
import { formatWhen } from "../marketing/time";

const entryDetail = (entry: AdminContestEntry) =>
  entry.ticketCode ?? (entry.bananas ? `${formatCount(entry.bananas)} موزة` : "");

/** Who has entered, ticket by ticket, and the admin's hand on it. */
export function EntriesPanel({
  detail,
  onChanged,
}: {
  detail: AdminContestDetail;
  onChanged: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AdminContestEntry | null>(null);
  const remove = useMutation({
    mutationFn: (input: { entryId: string; reason: string }) =>
      adminApi.contestAction({ action: "remove_entry", ...input }),
    onSuccess: () => {
      toast.success("استُبعدت التذكرة");
      setRemoving(null);
      setOpenId(null);
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const { stats, entries } = detail;
  const drawn = detail.contest.status === "drawn";
  const open = entries.find((e) => e.id === openId) ?? null;

  return (
    <div className="space-y-6">
      <StatRow columns={3}>
        <StatTile label="المشاركون" value={<Count value={stats.participants} />} />
        <StatTile label="التذاكر" value={<Count value={stats.tickets} />} />
        <StatTile
          label="حسب الطريقة"
          value={
            <span className="text-[14px] font-semibold leading-relaxed">
              {(["free", "bananas", "ticket", "referral"] as const)
                .filter((m) => stats.byMethod[m])
                .map((m) => `${ENTRY_METHOD_LABELS[m]} ${formatCount(stats.byMethod[m])}`)
                .join(" · ") || "—"}
            </span>
          }
        />
      </StatRow>

      <DataList<AdminContestEntry>
        label="التذاكر"
        rows={entries}
        rowKey={(e) => e.id}
        onRowClick={(e) => setOpenId(e.id)}
        activeKey={openId}
        empty={<EmptyState title="لا مشاركين بعد" compact />}
        columns={[
          {
            key: "no",
            header: "#",
            numeric: true,
            width: "72px",
            cell: (e) => <span className="adm-num font-bold">{e.entryNo}</span>,
          },
          {
            key: "member",
            header: "العضو",
            cell: (e) => (
              <span className={e.removedAt ? "text-muted-foreground line-through" : undefined}>
                <span className="font-semibold">{e.name}</span>
                {e.username ? (
                  <span className="ms-1 text-muted-foreground" dir="ltr">
                    @{e.username}
                  </span>
                ) : null}
              </span>
            ),
          },
          { key: "method", header: "الطريقة", cell: (e) => ENTRY_METHOD_LABELS[e.method] },
          {
            key: "detail",
            header: "التفاصيل",
            hideBelow: "lg",
            cell: (e) => (
              <span className="text-muted-foreground" dir="ltr">
                {entryDetail(e) || "—"}
              </span>
            ),
          },
          {
            key: "at",
            header: "الوقت",
            hideBelow: "lg",
            cell: (e) => <span className="text-muted-foreground">{formatWhen(e.createdAt)}</span>,
          },
          {
            key: "state",
            header: "الحالة",
            cell: (e) =>
              e.removedAt ? (
                <StatusBadge tone="danger">مستبعدة</StatusBadge>
              ) : (
                <StatusBadge tone="success">صالحة</StatusBadge>
              ),
          },
        ]}
        card={(e) => ({
          leading: (
            <span className="adm-num grid h-9 min-w-9 place-items-center rounded-full bg-muted px-1.5 text-[13px] font-bold">
              {e.entryNo}
            </span>
          ),
          title: e.name,
          subtitle: [ENTRY_METHOD_LABELS[e.method], entryDetail(e)].filter(Boolean).join(" · "),
          meta: formatWhen(e.createdAt),
          badge: e.removedAt ? <StatusBadge tone="danger">مستبعدة</StatusBadge> : undefined,
        })}
      />
      {entries.length >= 400 ? (
        <p className="text-[13px] text-muted-foreground">تظهر آخر 400 تذكرة.</p>
      ) : null}

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpenId(null))}
        title={open ? `تذكرة #${open.entryNo}` : ""}
        footer={
          open && !open.removedAt && !drawn ? (
            <Button variant="dangerQuiet" block icon={Trash2} onClick={() => setRemoving(open)}>
              استبعاد التذكرة
            </Button>
          ) : undefined
        }
      >
        {open ? (
          <SheetSection title="التذكرة">
            <KeyValue
              items={[
                {
                  label: "العضو",
                  value: open.name,
                  hint: open.username ? <bdi dir="ltr">@{open.username}</bdi> : undefined,
                },
                { label: "الطريقة", value: ENTRY_METHOD_LABELS[open.method] },
                ...(entryDetail(open)
                  ? [{ label: "التفاصيل", value: entryDetail(open), ltr: true }]
                  : []),
                { label: "الوقت", value: formatWhen(open.createdAt) },
                ...(open.removedAt
                  ? [
                      {
                        label: "استُبعدت",
                        value: formatWhen(open.removedAt),
                        hint: open.removedReason ?? undefined,
                      },
                    ]
                  : []),
              ]}
            />
          </SheetSection>
        ) : null}
      </Sheet>

      <ReasonDialog
        open={removing !== null}
        onOpenChange={(next) => (next ? null : setRemoving(null))}
        title="استبعاد هذه التذكرة؟"
        description={removing ? `تذكرة #${removing.entryNo} لـ${removing.name}.` : undefined}
        initialReason="مخالفة الشروط"
        confirmLabel="استبعاد"
        busy={remove.isPending}
        onConfirm={(reason) => removing && remove.mutate({ entryId: removing.id, reason })}
      />
    </div>
  );
}

function ticketState(ticket: AdminContestTicket): { label: string; tone: Tone } {
  if (ticket.revokedAt) return { label: "ملغى", tone: "danger" };
  if (ticket.redeemedBy) return { label: "مستخدم", tone: "success" };
  return { label: "لم يُستخدم", tone: "neutral" };
}

/** Ticket codes the admin makes and hands to people by hand. */
export function TicketsPanel({
  detail,
  onChanged,
}: {
  detail: AdminContestDetail;
  onChanged: () => void;
}) {
  const { confirm, dialog } = useConfirm();
  const [count, setCount] = useState(5);
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState<string[]>([]);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const contest = detail.contest;
  const enabled = contest.settings.entryMethods.includes("ticket");
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/banana?contest=${contest.id}`;
  const message = (code: string) =>
    `🎟️ تذكرتك لدخول مسابقة «${contest.settings.title}»: ${code}\nادخل من هنا واكتب الرقم في «لديك تذكرة من الإدارة؟»:\n${link}`;
  const open = detail.tickets.find((t) => t.code === openCode) ?? null;

  const create = useMutation({
    mutationFn: () =>
      adminApi.contestAction<{ codes: string[] }>({
        action: "create_tickets",
        contestId: contest.id,
        count,
        note,
      }),
    onSuccess: (data) => {
      setFresh(data.codes);
      toast.success(`أُنشئت ${data.codes.length} تذكرة`);
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const revoke = useMutation({
    mutationFn: (code: string) => adminApi.contestAction({ action: "revoke_ticket", code }),
    onSuccess: () => {
      toast.success("أُلغي الكود");
      setOpenCode(null);
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!enabled) {
    return (
      <EmptyState
        title="التذاكر اليدوية غير مفعّلة"
        description="فعّل «بتذكرة» في طرق الدخول من الإعدادات لتنشئ تذاكر."
        compact
      />
    );
  }

  return (
    <div className="space-y-6">
      <Panel title="إنشاء تذاكر" description="كل كود لشخص واحد. انسخ له رسالة جاهزة.">
        <div className="grid gap-4 sm:grid-cols-[120px_minmax(0,1fr)_auto] sm:items-end">
          <Field label="العدد">
            <TextInput
              type="number"
              inputMode="numeric"
              dir="ltr"
              min={1}
              max={100}
              value={count}
              onChange={(event) => setCount(Number(event.target.value) || 1)}
            />
          </Field>
          <Field label="لمن" hint="ملاحظة لك، مثل حساب إنستغرام.">
            <TextInput
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="@username"
            />
          </Field>
          <Button
            variant="primary"
            icon={Plus}
            loading={create.isPending}
            disabled={contest.status === "drawn"}
            onClick={() => create.mutate()}
            className="sm:mb-[22px]"
          >
            إنشاء
          </Button>
        </div>
      </Panel>

      {fresh.length ? (
        <Panel
          title="التذاكر الجديدة"
          actions={
            <Button size="sm" icon={Copy} onClick={() => void copyText(fresh.join("\n"), "نُسخت كل الأكواد")}>
              نسخ الكل
            </Button>
          }
          flush
        >
          <ul className="divide-y divide-border">
            {fresh.map((code) => (
              <li key={code} className="flex min-h-[52px] items-center gap-2 px-4">
                <span className="min-w-0 flex-1 truncate font-mono text-[15px] font-bold tracking-wider" dir="ltr">
                  {code}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void copyText(message(code), "نُسخت رسالة التذكرة")}
                >
                  نسخ رسالة
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <div className="space-y-2">
        <DataList<AdminContestTicket>
          label="كل التذاكر"
          rows={detail.tickets}
          rowKey={(t) => t.code}
          onRowClick={(t) => setOpenCode(t.code)}
          activeKey={openCode}
          empty={<EmptyState title="لا تذاكر بعد" compact />}
          columns={[
            {
              key: "code",
              header: "الكود",
              cell: (t) => (
                <span className="flex items-center gap-1">
                  <b className="truncate font-mono tracking-wide" dir="ltr">
                    {t.code}
                  </b>
                  <CopyButton text={message(t.code)} label={`نسخ رسالة ${t.code}`} done="نُسخت رسالة التذكرة" />
                </span>
              ),
            },
            {
              key: "note",
              header: "لمن",
              cell: (t) => <bdi className="text-muted-foreground">{t.note || "—"}</bdi>,
            },
            {
              key: "state",
              header: "الحالة",
              cell: (t) => (
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={ticketState(t).tone} dot>
                    {ticketState(t).label}
                  </StatusBadge>
                  {t.redeemedAt ? (
                    <span className="text-[12.5px] text-muted-foreground">
                      {formatWhen(t.redeemedAt)}
                    </span>
                  ) : null}
                </span>
              ),
            },
          ]}
          card={(t) => ({
            title: (
              <span className="font-mono tracking-wide" dir="ltr">
                {t.code}
              </span>
            ),
            subtitle: t.note ? <bdi>{t.note}</bdi> : undefined,
            badge: <StatusBadge tone={ticketState(t).tone}>{ticketState(t).label}</StatusBadge>,
          })}
        />
        <p className="text-[13px] text-muted-foreground">
          مستخدمة {formatCount(detail.stats.ticketsRedeemed)} من{" "}
          {formatCount(detail.stats.ticketsCreated)}.
        </p>
      </div>

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpenCode(null))}
        title={open ? <span dir="ltr">{open.code}</span> : ""}
        footer={
          open ? (
            <>
              {!open.redeemedBy && !open.revokedAt ? (
                <Button
                  variant="dangerQuiet"
                  icon={Ban}
                  loading={revoke.isPending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `إلغاء الكود ${open.code}؟`,
                      description: "لن يُقبل بعد الآن. لا يمكن التراجع.",
                      confirmLabel: "إلغاء الكود",
                    });
                    if (ok) revoke.mutate(open.code);
                  }}
                >
                  إلغاء الكود
                </Button>
              ) : null}
              <Button
                block
                icon={Copy}
                onClick={() => void copyText(message(open.code), "نُسخت رسالة التذكرة")}
              >
                نسخ رسالة
              </Button>
            </>
          ) : undefined
        }
      >
        {open ? (
          <SheetSection title="التذكرة">
            <KeyValue
              items={[
                { label: "الكود", value: open.code, ltr: true, copy: open.code },
                { label: "لمن", value: <bdi>{open.note || "—"}</bdi> },
                {
                  label: "الحالة",
                  value: (
                    <StatusBadge tone={ticketState(open).tone}>{ticketState(open).label}</StatusBadge>
                  ),
                  hint: open.redeemedAt
                    ? formatWhen(open.redeemedAt)
                    : open.revokedAt
                      ? formatWhen(open.revokedAt)
                      : undefined,
                },
                { label: "أُنشئت", value: formatWhen(open.createdAt) },
              ]}
            />
            <Note>الرسالة فيها الكود ورابط المسابقة، جاهزة للصقها في إنستغرام أو تلغرام.</Note>
          </SheetSection>
        ) : null}
      </Sheet>
      {dialog}
    </div>
  );
}
