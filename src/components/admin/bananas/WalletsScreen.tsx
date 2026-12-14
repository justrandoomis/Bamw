import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Coins, Ticket } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  formatCount,
  KeyValue,
  Segmented,
  Sheet,
  TextInput,
  Toolbar,
  useConfirm,
} from "../kit";
import { BANANA_KEY, Bananas, showFailure, useBananaData } from "./shared";

type Mode = "adjust" | "tickets";

/** A value per opening of the ticket form — see `ticketPress` below. */
const newPress = () =>
  `press_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

/**
 * Members' banana balances. Tap a member: one sheet, two jobs — change the
 * balance (with a confirmation that says the new figure) or hand over wheel
 * tickets.
 */
export function WalletsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useBananaData();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState("");

  const [member, setMember] = useState<any | null>(null);
  const [mode, setMode] = useState<Mode>("adjust");

  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  const [ticketCount, setTicketCount] = useState("1");
  const [ticketReason, setTicketReason] = useState("");
  /*
    One value per opening of the ticket form, so the reference identifies THIS
    press and not "a grant that looks like this one".

    It was built from the member, the count and the reason, which makes a
    double-click harmless and also makes the second deliberate grant
    impossible: one ticket with no reason typed produces the same reference
    for the rest of that member's life, and the ledger refuses it forever
    with "already granted". A count and a note are not an identity.
  */
  const [ticketPress, setTicketPress] = useState("");

  const all = useMemo(() => (data?.topUsers || []) as any[], [data?.topUsers]);
  const rows = useMemo(() => {
    return all.filter((u: any) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        u.name?.toLowerCase().includes(q) || u.phone?.includes(q) || u.userId?.toLowerCase().includes(q)
      );
    });
  }, [all, search]);

  const adjustBalanceMutation = useMutation({
    mutationFn: ({ userId, amount, reason }: any) => adminApi.adjustUserBanana(userId, amount, reason),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      setMember(null);
      setAdjustAmount("");
      setAdjustReason("");
      toast.success("تم تعديل رصيد الموز");
    },
  });

  /*
    «أو تعطى عن طريق الأدمن للمستخدمين». The reply says whether anything
    actually moved: a repeat with the same reference is refused by the
    ledger's unique index, and saying "done" to that would be a lie.
  */
  const grantTicketsMutation = useMutation({
    mutationFn: ({ userId, quantity, reason, referenceId }: any) =>
      adminApi.grantWheelTickets({ userId, quantity, reason, referenceId }),
    onError: showFailure,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      setMember(null);
      setTicketCount("1");
      setTicketReason("");
      setTicketPress("");
      toast.success(
        result?.note
          ? result.note
          : `تم منح التذاكر — الرصيد الآن ${Number(result?.tickets ?? 0)} تذكرة`,
      );
    },
  });

  const openMember = (user: any, nextMode: Mode = "adjust") => {
    setMember(user);
    setAdjustAmount("");
    setAdjustReason("");
    setTicketCount("1");
    setTicketReason("");
    switchMode(nextMode);
  };

  /* Entering the ticket form is a new intention, so it gets a new reference. */
  const switchMode = (next: Mode) => {
    setMode(next);
    if (next === "tickets") setTicketPress(newPress());
  };

  const submitAdjust = async () => {
    if (!member) return;
    const amount = Number(adjustAmount);
    const balance = Number(member.balance) || 0;
    const ok = await confirm({
      title: amount >= 0 ? "إضافة موز إلى الرصيد؟" : "خصم موز من الرصيد؟",
      description: (
        <>
          {member.name || "مستخدم"}: <Bananas value={balance} /> ← <Bananas value={balance + (Number.isFinite(amount) ? amount : 0)} />
        </>
      ),
      confirmLabel: amount >= 0 ? `إضافة ${formatCount(Math.abs(amount))}` : `خصم ${formatCount(Math.abs(amount))}`,
      tone: amount >= 0 ? "default" : "danger",
    });
    if (!ok) return;
    adjustBalanceMutation.mutate({
      userId: member.userId,
      amount: Number(adjustAmount),
      reason: adjustReason || "Admin adjustment",
    });
  };

  const ticketsValid = Number(ticketCount) >= 1 && Number(ticketCount) <= 100;
  const busy = adjustBalanceMutation.isPending || grantTicketsMutation.isPending;

  return (
    <AdminPage
      title="أرصدة الأعضاء"
      count={all.length}
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      subtitle="الأعلى رصيداً أولاً."
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث بالاسم أو الهاتف" }}
        />
      }
    >
      <DataList<any>
        label="أرصدة الأعضاء"
        rows={rows}
        rowKey={(u) => String(u.userId)}
        loading={isLoading}
        onRowClick={(u) => openMember(u)}
        activeKey={member?.userId}
        columns={[
          { key: "name", header: "العضو", cell: (u) => <span className="font-semibold">{u.name || "مستخدم"}</span> },
          {
            key: "phone",
            header: "الهاتف",
            cell: (u) => (
              <span className="text-muted-foreground" dir="ltr">
                {u.phone || "—"}
              </span>
            ),
          },
          {
            key: "id",
            header: "المعرّف",
            hideBelow: "lg",
            cell: (u) => (
              <span className="font-mono text-[12.5px] text-muted-foreground" dir="ltr">
                {u.userId}
              </span>
            ),
          },
          { key: "balance", header: "الرصيد", numeric: true, cell: (u) => <Bananas value={u.balance} className="font-bold" /> },
        ]}
        card={(u) => ({
          title: u.name || "مستخدم",
          subtitle: u.phone ? <span dir="ltr">{u.phone}</span> : undefined,
          trailing: <Bananas value={u.balance} />,
        })}
        empty={
          <EmptyState
            icon={Coins}
            compact
            title={all.length ? "لا عضو مطابق" : "لا محافظ بعد"}
            description={all.length ? "جرّب اسماً أو رقماً آخر." : undefined}
          />
        }
      />

      <Sheet
        open={member !== null}
        onOpenChange={(open) => (open ? null : setMember(null))}
        title={member?.name || "مستخدم"}
        description={member ? <>الرصيد الحالي: <Bananas value={member.balance} /></> : undefined}
        dismissible={!busy}
        footer={
          mode === "adjust" ? (
            <Button
              variant="primary"
              block
              loading={adjustBalanceMutation.isPending}
              disabled={!adjustAmount}
              onClick={() => void submitAdjust()}
            >
              تعديل الرصيد
            </Button>
          ) : (
            <Button
              variant="primary"
              block
              icon={Ticket}
              loading={grantTicketsMutation.isPending}
              disabled={!ticketsValid}
              onClick={() =>
                member &&
                grantTicketsMutation.mutate({
                  userId: member.userId,
                  quantity: Math.floor(Number(ticketCount) || 0),
                  reason: ticketReason || "منح إداري",
                  /*
                    This opening of the form. Two presses of the button share
                    it and grant once; leaving the form and coming back is a
                    new intention and grants again.
                  */
                  referenceId: `admin:${member.userId}:${ticketPress}`,
                })
              }
            >
              منح التذاكر
            </Button>
          )
        }
      >
        {member ? (
          <div className="space-y-5">
            <KeyValue
              items={[
                { label: "الهاتف", value: member.phone || "—", ltr: true, copy: member.phone || undefined },
                { label: "المعرّف", value: member.userId, ltr: true, copy: member.userId },
              ]}
            />
            <Segmented<Mode>
              label="الإجراء"
              block
              value={mode}
              onChange={switchMode}
              options={[
                { value: "adjust", label: "رصيد الموز" },
                { value: "tickets", label: "تذاكر العجلة" },
              ]}
            />
            {mode === "adjust" ? (
              <div className="space-y-4">
                <Field label="الكمية" hint="موجب للإضافة، سالب للخصم: 500 أو ‎-500">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    end="موزة"
                    placeholder="500"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                  />
                </Field>
                <Field label="السبب">
                  <TextInput
                    placeholder="مكافأة مسابقة، تعويض…"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                  />
                </Field>
              </div>
            ) : (
              <div className="space-y-4">
                <Field label="عدد التذاكر" hint="من 1 إلى 100." error={ticketCount && !ticketsValid ? "بين 1 و 100." : undefined}>
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    step="1"
                    end="تذكرة"
                    value={ticketCount}
                    onChange={(e) => setTicketCount(e.target.value)}
                  />
                </Field>
                <Field label="السبب">
                  <TextInput
                    placeholder="مكافأة مسابقة، تعويض…"
                    value={ticketReason}
                    onChange={(e) => setTicketReason(e.target.value)}
                  />
                </Field>
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  تُمنح التذاكر مرة واحدة لكل فتح لهذا النموذج: الضغطة الثانية بالخطأ لا تضيف شيئاً
                  وسيظهر لك ذلك.
                </p>
              </div>
            )}
          </div>
        ) : null}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
