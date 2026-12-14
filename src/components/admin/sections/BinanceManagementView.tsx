import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";

import {
  AdminPage,
  Count,
  DataList,
  EmptyState,
  formatRelative,
  KeyValue,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  tabPanelId,
  Tabs,
  Toolbar,
  type Tone,
} from "@/components/admin/kit";
import { adminApi } from "@/lib/api";

type Tab = "topups" | "intents" | "logs";

/** USDT from the ledger's atomic units (6 decimals), as the old screen printed it. */
const usdt = (atomic: unknown) => `${(Number(atomic || 0) / 1_000_000).toFixed(2)} USDT`;

const INTENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  credited: { label: "أُودع", tone: "success" },
  pending: { label: "قيد الانتظار", tone: "warning" },
  expired: { label: "منتهي", tone: "neutral" },
};
const intentStatus = (status: unknown) =>
  INTENT_STATUS[String(status ?? "")] ?? { label: String(status ?? "—"), tone: "danger" as Tone };

const LOG_RESULT: Record<string, { label: string; tone: Tone }> = {
  credited: { label: "أُودع", tone: "success" },
  rejected: { label: "مرفوض", tone: "danger" },
};
const logResult = (result: unknown) =>
  LOG_RESULT[String(result ?? "")] ?? { label: String(result ?? "—"), tone: "warning" as Tone };

const at = (value: unknown) => (value ? formatRelative(String(value)) || "—" : "—");
const mono = (value: unknown) => (
  <span className="font-mono text-[12.5px]" dir="ltr">
    {value ? String(value) : "—"}
  </span>
);

/**
 * Binance Pay top-ups, verified automatically against the transaction
 * history. Read-only: what was credited, what is still waiting, and the audit
 * of every verification attempt.
 */
export function BinanceManagementView() {
  const [activeTab, setActiveTab] = useState<Tab>("topups");
  const [searchTerm, setSearchTerm] = useState("");
  const [open, setOpen] = useState<{ kind: Tab; row: any } | null>(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["admin-binance-topups"],
    queryFn: () => adminApi.getBinanceTopups(),
  });

  const topups = data?.topups || [];
  const intents = data?.intents || [];
  const logs = data?.logs || [];

  const totalCreditedUsdt = topups.reduce(
    (acc: number, t: any) => acc + (t.amount_atomic || 0) / 1_000_000,
    0,
  );

  const pendingIntentsCount = intents.filter((i: any) => i.status === "pending").length;

  const q = searchTerm.toLowerCase();
  const filteredTopups = topups.filter(
    (t: any) =>
      t.user_id?.toLowerCase().includes(q) ||
      t.transaction_id_masked?.toLowerCase().includes(q) ||
      t.id?.toLowerCase().includes(q),
  );

  const filteredIntents = intents.filter(
    (i: any) =>
      i.user_id?.toLowerCase().includes(q) ||
      i.id?.toLowerCase().includes(q) ||
      i.status?.toLowerCase().includes(q),
  );

  const filteredLogs = logs.filter(
    (l: any) =>
      l.user_id?.toLowerCase().includes(q) ||
      l.intent_id?.toLowerCase().includes(q) ||
      l.result?.toLowerCase().includes(q) ||
      l.rejection_reason?.toLowerCase().includes(q),
  );

  const empty = (title: string) => (
    <EmptyState compact title={searchTerm ? "لا نتائج لهذا البحث." : title} />
  );

  return (
    <AdminPage
      title="Binance Pay"
      subtitle="التحقق الآلي والإيداع الفوري عبر سجل عمليات Binance."
      secondaryActions={[
        {
          label: isFetching ? "جارٍ التحديث…" : "تحديث السجلات",
          icon: RefreshCw,
          onSelect: () => void refetch(),
        },
      ]}
    >
      <div className="space-y-6">
        <StatRow>
          <StatTile
            label="المودَع"
            value={<span className="adm-num">${totalCreditedUsdt.toFixed(2)}</span>}
            hint="USDT"
            loading={isLoading}
          />
          <StatTile label="عمليات مكتملة" value={<Count value={topups.length} />} loading={isLoading} />
          <StatTile
            label="طلبات جارية"
            value={<Count value={pendingIntentsCount} />}
            tone={pendingIntentsCount ? "warning" : undefined}
            loading={isLoading}
            onClick={() => setActiveTab("intents")}
          />
          <StatTile
            label="سجل التدقيق"
            value={<Count value={logs.length} />}
            loading={isLoading}
            onClick={() => setActiveTab("logs")}
          />
        </StatRow>

        <div>
          <Tabs<Tab>
            label="سجلات Binance"
            idPrefix="binance"
            value={activeTab}
            onChange={setActiveTab}
            className="mb-4"
            tabs={[
              { value: "topups", label: "المودَعة", count: topups.length },
              { value: "intents", label: "الطلبات", count: intents.length },
              { value: "logs", label: "التدقيق", count: logs.length },
            ]}
          />
          <Toolbar
            search={{
              value: searchTerm,
              onChange: setSearchTerm,
              placeholder: "ابحث بالمعرّف أو المستخدم",
            }}
          />

          <div
            role="tabpanel"
            id={tabPanelId("binance", activeTab)}
            aria-labelledby={`binance-tab-${activeTab}`}
          >
            {activeTab === "topups" ? (
              <DataList<any>
                label="العمليات الناجحة"
                rows={filteredTopups}
                rowKey={(t) => String(t.id)}
                loading={isLoading}
                onRowClick={(row) => setOpen({ kind: "topups", row })}
                activeKey={open?.row?.id}
                columns={[
                  { key: "user", header: "المستخدم", cell: (t) => mono(t.user_id) },
                  {
                    key: "amount",
                    header: "المبلغ",
                    numeric: true,
                    cell: (t) => <span className="font-bold">+{usdt(t.amount_atomic)}</span>,
                  },
                  { key: "tx", header: "رقم العملية", hideBelow: "lg", cell: (t) => mono(t.transaction_id_masked) },
                  {
                    key: "type",
                    header: "النوع",
                    hideBelow: "xl",
                    cell: (t) => <span className="text-muted-foreground">{t.order_type || "C2C"}</span>,
                  },
                  {
                    key: "at",
                    header: "الإيداع",
                    cell: (t) => <span className="text-muted-foreground">{at(t.credited_at)}</span>,
                  },
                ]}
                card={(t) => ({
                  title: <span dir="ltr">+{usdt(t.amount_atomic)}</span>,
                  subtitle: <span dir="ltr">{t.user_id}</span>,
                  meta: `${t.order_type || "C2C"} · ${at(t.credited_at)}`,
                  badge: <StatusBadge tone="success">مقيّدة</StatusBadge>,
                })}
                empty={empty("لا عمليات تعبئة بعد.")}
              />
            ) : activeTab === "intents" ? (
              <DataList<any>
                label="طلبات التعبئة"
                rows={filteredIntents}
                rowKey={(i) => String(i.id)}
                loading={isLoading}
                onRowClick={(row) => setOpen({ kind: "intents", row })}
                activeKey={open?.row?.id}
                columns={[
                  { key: "user", header: "المستخدم", cell: (i) => mono(i.user_id) },
                  {
                    key: "amount",
                    header: "المتوقع",
                    numeric: true,
                    cell: (i) => usdt(i.expected_amount_atomic),
                  },
                  {
                    key: "tries",
                    header: "المحاولات",
                    numeric: true,
                    hideBelow: "lg",
                    cell: (i) => `${i.verify_attempts} / 5`,
                  },
                  {
                    key: "created",
                    header: "الإنشاء",
                    hideBelow: "lg",
                    cell: (i) => <span className="text-muted-foreground">{at(i.created_at)}</span>,
                  },
                  {
                    key: "status",
                    header: "الحالة",
                    cell: (i) => {
                      const s = intentStatus(i.status);
                      return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
                    },
                  },
                ]}
                card={(i) => {
                  const s = intentStatus(i.status);
                  return {
                    title: <span dir="ltr">{usdt(i.expected_amount_atomic)}</span>,
                    subtitle: <span dir="ltr">{i.user_id}</span>,
                    meta: `${i.verify_attempts} / 5 محاولات · ${at(i.created_at)}`,
                    badge: <StatusBadge tone={s.tone}>{s.label}</StatusBadge>,
                  };
                }}
                empty={empty("لا طلبات تعبئة.")}
              />
            ) : (
              <DataList<any>
                label="سجل التدقيق"
                rows={filteredLogs}
                rowKey={(l) => String(l.id)}
                loading={isLoading}
                onRowClick={(row) => setOpen({ kind: "logs", row })}
                activeKey={open?.row?.id}
                columns={[
                  { key: "user", header: "المستخدم", cell: (l) => mono(l.user_id) },
                  {
                    key: "result",
                    header: "النتيجة",
                    cell: (l) => {
                      const s = logResult(l.result);
                      return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
                    },
                  },
                  {
                    key: "reason",
                    header: "التفاصيل",
                    cell: (l) => (
                      <span className="line-clamp-1">
                        {l.rejection_reason || "تم التحقق والإيداع بنجاح"}
                      </span>
                    ),
                  },
                  { key: "tx", header: "رقم العملية", hideBelow: "xl", cell: (l) => mono(l.input_transaction_id_masked) },
                  {
                    key: "at",
                    header: "الوقت",
                    hideBelow: "lg",
                    cell: (l) => <span className="text-muted-foreground">{at(l.created_at)}</span>,
                  },
                ]}
                card={(l) => {
                  const s = logResult(l.result);
                  return {
                    title: l.rejection_reason || "تم التحقق والإيداع بنجاح",
                    subtitle: <span dir="ltr">{l.user_id}</span>,
                    meta: at(l.created_at),
                    badge: <StatusBadge tone={s.tone}>{s.label}</StatusBadge>,
                  };
                }}
                empty={
                  searchTerm ? (
                    empty("")
                  ) : (
                    <EmptyState icon={ShieldCheck} compact title="لا سجلات تدقيق بعد." />
                  )
                }
              />
            )}
          </div>
        </div>
      </div>

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpen(null))}
        title={
          open?.kind === "topups"
            ? "عملية تعبئة"
            : open?.kind === "intents"
              ? "طلب تعبئة"
              : "سجل تحقق"
        }
      >
        {open ? <KeyValue items={detailItems(open.kind, open.row)} /> : null}
      </Sheet>
    </AdminPage>
  );
}

/** Every field of one record, for the sheet: nothing the old tables showed is lost. */
function detailItems(kind: Tab, row: any) {
  const id = { label: "المعرّف", value: row.id, ltr: true, copy: String(row.id ?? "") };
  const user = { label: "المستخدم", value: row.user_id, ltr: true, copy: String(row.user_id ?? "") };
  if (kind === "topups") {
    return [
      { label: "المبلغ", value: `+${usdt(row.amount_atomic)}`, ltr: true },
      user,
      { label: "رقم العملية", value: row.transaction_id_masked || "—", ltr: true },
      { label: "النوع", value: row.order_type || "C2C" },
      {
        label: "الإيداع",
        value: row.credited_at ? new Date(row.credited_at).toLocaleString("ar-IQ-u-nu-latn") : "—",
      },
      id,
    ];
  }
  if (kind === "intents") {
    const s = intentStatus(row.status);
    return [
      { label: "الحالة", value: <StatusBadge tone={s.tone}>{s.label}</StatusBadge> },
      { label: "المبلغ المتوقع", value: usdt(row.expected_amount_atomic), ltr: true },
      user,
      { label: "المحاولات", value: `${row.verify_attempts} / 5`, ltr: true },
      { label: "الإنشاء", value: new Date(row.created_at).toLocaleString("ar-IQ-u-nu-latn") },
      { label: "انتهاء الصلاحية", value: new Date(row.expires_at).toLocaleString("ar-IQ-u-nu-latn") },
      id,
    ];
  }
  const s = logResult(row.result);
  return [
    { label: "النتيجة", value: <StatusBadge tone={s.tone}>{s.label}</StatusBadge> },
    { label: "التفاصيل", value: row.rejection_reason || "تم التحقق والإيداع بنجاح" },
    user,
    { label: "رقم العملية المدخل", value: row.input_transaction_id_masked || "—", ltr: true },
    { label: "الطلب", value: row.intent_id || "—", ltr: true },
    { label: "عنوان IP", value: row.client_ip || "—", ltr: true },
    { label: "الوقت", value: new Date(row.created_at).toLocaleString("ar-IQ-u-nu-latn") },
    id,
  ];
}
