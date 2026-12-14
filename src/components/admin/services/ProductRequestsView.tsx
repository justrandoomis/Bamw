import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ExternalLink, Package, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  FormSection,
  formatDate,
  formatRelative,
  KeyValue,
  OverflowMenu,
  SelectInput,
  Sheet,
  StatusBadge,
  tabPanelId,
  Tabs,
  TextArea,
  TextInput,
  Toolbar,
  type MenuAction,
  type Tone,
} from "@/components/admin/kit";
import { gameRequestLabel } from "@/lib/gameDetailRequest";
import type { ProductRequest } from "@/lib/types";

import { AddGamePageEditor } from "./editors/AddGamePageEditor";
import { QueueList, QueueStages } from "./QueueList";

/*
  Every status the list can hold. Three of them — sourcing, available and
  cancelled — once had no filter at all, and the one that named sourcing
  filtered on "accepted", so an admin checking what was in progress got an
  empty list and concluded nothing was.
*/
const STATUS: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: "جديد", tone: "warning" },
  under_review: { label: "قيد المراجعة", tone: "warning" },
  accepted: { label: "مقبول", tone: "info" },
  sourcing: { label: "جارٍ البحث عن مورد", tone: "info" },
  available: { label: "متوفر", tone: "info" },
  added: { label: "تمت الإضافة للمتجر", tone: "success" },
  rejected: { label: "مرفوض", tone: "danger" },
  cancelled: { label: "ملغي", tone: "neutral" },
};

type Stage = "new" | "progress" | "done";
const STAGE_OF: Record<string, Stage> = {
  submitted: "new",
  under_review: "new",
  accepted: "progress",
  sourcing: "progress",
  available: "progress",
  added: "done",
  rejected: "done",
  cancelled: "done",
};
const stageOf = (status: string): Stage => STAGE_OF[status] ?? "new";

/** The one step after this status, offered on the row. */
const NEXT: Record<string, { status: string; label: string }> = {
  accepted: { status: "sourcing", label: "بدأ البحث" },
  sourcing: { status: "available", label: "صار متوفراً" },
  available: { status: "added", label: "أُضيف للمتجر" },
};

const ACCEPT_NOTE = "تم قبول طلب اللعبة وجارٍ تجهيزها وإضافتها للمتجر قريباً.";
const REJECT_REASONS = [
  {
    label: "اللعبة متوفرة مسبقاً في المتجر",
    note: "نعتذر، اللعبة متوفرة مسبقاً في المتجر، يمكنك البحث عنها وطلبها مباشرة.",
  },
  {
    label: "غير متوافقة أو غير متاحة رقمياً",
    note: "نعتذر، اللعبة غير متوفرة حالياً أو غير متوافقة رقمياً.",
  },
  { label: "معلومات غير كافية", note: "نعتذر، معلومات اللعبة غير كافية للتحقق منها." },
];

const statusOf = (status: string) => STATUS[status] ?? { label: status, tone: "neutral" as Tone };

type Update = {
  id: string;
  status?: string;
  adminNote?: string;
  linkedProductId?: string;
  userVisibleNote?: string;
};

/**
 * «طلبات المنتجات»: what members asked the shop to find. A queue in three
 * stages — new, being sourced, done — with the next step on each row
 * (accept or refuse a new one; move a sourced one on). The full record opens
 * in a sheet. The request page's own texts are the second tab.
 */
export default function ProductRequestsView() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"requests" | "page">("requests");
  const [stage, setStage] = useState<Stage>("new");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin_product_requests"],
    queryFn: async () => {
      const res = await fetch("/api/game-requests");
      const json = await res.json();
      return json.requests as ProductRequest[];
    },
  });

  const updateRequest = useMutation({
    mutationFn: async (vars: Update) => {
      const res = await fetch("/api/game-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(vars),
      });
      if (!res.ok) throw new Error("Failed to update");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin_product_requests"] });
      setEditingId(null);
    },
    onError: () => toast.error("تعذّر حفظ الطلب. حاول مرة أخرى."),
  });

  const requests = useMemo(() => data ?? [], [data]);

  const counts = useMemo(() => {
    const c: Record<Stage, number> = { new: 0, progress: 0, done: 0 };
    for (const r of requests) c[stageOf(r.status)] += 1;
    return c;
  }, [requests]);

  const filtered = useMemo(() => {
    const s = searchTerm.trim().toLowerCase();
    return requests
      .filter((r) => stageOf(r.status) === stage)
      .filter((r) => !filterStatus.length || filterStatus.includes(r.status))
      .filter((r) => {
        if (!s) return true;
        return (
          // Optional-chained: a request that somehow reaches the list without
          // a name must not throw during render — the only boundary above
          // this screen would replace the whole admin with the error page.
          r.productName?.toLowerCase().includes(s) ||
          r.contactMethod?.toLowerCase().includes(s) ||
          r.gameId?.toLowerCase().includes(s) ||
          r.id.toLowerCase().includes(s)
        );
      })
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  }, [requests, stage, filterStatus, searchTerm]);

  const stageStatuses = Object.keys(STATUS).filter((s) => STAGE_OF[s] === stage);
  const editing = requests.find((r) => r.id === editingId) ?? null;
  const save = (vars: Update) => updateRequest.mutate(vars);
  const busy = updateRequest.isPending;

  return (
    <AdminPage
      title="طلبات المنتجات"
      count={isLoading ? undefined : requests.length}
      subtitle="ألعاب ومنتجات طلب الأعضاء توفيرها."
      toolbar={
        <Tabs<"requests" | "page">
          label="أقسام طلبات المنتجات"
          idPrefix="product-requests"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "requests", label: "الطلبات", count: counts.new },
            { value: "page", label: "صفحة الطلب" },
          ]}
        />
      }
    >
      <div role="tabpanel" id={tabPanelId("product-requests", tab)}>
        {tab === "page" ? (
          <AddGamePageEditor />
        ) : (
          <div className="space-y-4">
            <QueueStages<Stage>
              value={stage}
              onChange={(next) => {
                setStage(next);
                setFilterStatus([]);
              }}
              stages={[
                { value: "new", label: "جديدة", count: counts.new },
                { value: "progress", label: "قيد التنفيذ", count: counts.progress },
                { value: "done", label: "منتهية", count: counts.done },
              ]}
            />
            <Toolbar
              search={{
                value: searchTerm,
                onChange: setSearchTerm,
                placeholder: "ابحث بالاسم أو التواصل أو المعرف",
              }}
              filters={{
                label: "الحالة",
                single: true,
                value: filterStatus,
                onChange: setFilterStatus,
                options: stageStatuses.map((s) => ({
                  id: s,
                  label: STATUS[s]!.label,
                  count: requests.filter((r) => r.status === s).length,
                })),
              }}
            />

            {isError ? (
              <EmptyState
                title="تعذّر تحميل الطلبات"
                action={
                  <Button variant="secondary" onClick={() => void refetch()}>
                    إعادة المحاولة
                  </Button>
                }
              />
            ) : (
              <QueueList<ProductRequest>
                label="طلبات المنتجات"
                rows={filtered}
                loading={isLoading}
                rowKey={(r) => r.id}
                activeKey={editingId}
                row={(req) => {
                  const st = statusOf(req.status);
                  const next = NEXT[req.status];
                  return {
                    title: req.productName || "—",
                    badge: <StatusBadge tone={st.tone}>{st.label}</StatusBadge>,
                    subtitle: [
                      gameRequestLabel(req.requestType) || req.requestType,
                      req.platform,
                      req.preferredRegion,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    meta: formatRelative(req.createdAt),
                    onOpen: () => setEditingId(req.id),
                    openLabel: `فتح طلب ${req.productName ?? ""}`,
                    actions:
                      stageOf(req.status) === "new" ? (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={Check}
                            disabled={busy}
                            onClick={() =>
                              save({ id: req.id, status: "accepted", userVisibleNote: ACCEPT_NOTE })
                            }
                          >
                            قبول
                          </Button>
                          <RejectMenu
                            disabled={busy}
                            onReject={(note) =>
                              save({ id: req.id, status: "rejected", userVisibleNote: note })
                            }
                          />
                        </>
                      ) : next ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => save({ id: req.id, status: next.status })}
                        >
                          {next.label}
                        </Button>
                      ) : undefined,
                  };
                }}
                empty={
                  <EmptyState
                    compact
                    icon={Package}
                    title={
                      searchTerm || filterStatus.length
                        ? "لا طلبات تطابق بحثك."
                        : stage === "new"
                          ? "لا طلبات جديدة."
                          : stage === "progress"
                            ? "لا طلبات قيد التنفيذ."
                            : "لا طلبات منتهية بعد."
                    }
                  />
                }
              />
            )}
          </div>
        )}
      </div>

      <RequestSheet
        req={editing}
        saving={busy}
        onClose={() => setEditingId(null)}
        onSave={(updates) => editing && save({ id: editing.id, ...updates })}
      />
    </AdminPage>
  );
}

function RejectMenu({
  onReject,
  disabled,
}: {
  onReject: (note: string) => void;
  disabled?: boolean;
}) {
  const actions: MenuAction[] = REJECT_REASONS.map((reason) => ({
    label: reason.label,
    onSelect: () => onReject(reason.note),
  }));
  return (
    <OverflowMenu
      align="start"
      header="سبب الرفض — يصل للعميل"
      actions={actions}
      trigger={
        <Button size="sm" variant="dangerQuiet" icon={X} disabled={disabled}>
          رفض
          <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden />
        </Button>
      }
    />
  );
}

/** The whole request, and the full reply: any status, the customer's message, the internal note. */
function RequestSheet({
  req,
  saving,
  onClose,
  onSave,
}: {
  req: ProductRequest | null;
  saving: boolean;
  onClose: () => void;
  onSave: (updates: Omit<Update, "id">) => void;
}) {
  const [status, setStatus] = useState(req?.status ?? "submitted");
  const [adminNote, setAdminNote] = useState(req?.adminNote || "");
  const [userVisibleNote, setUserVisibleNote] = useState(req?.userVisibleNote || "");
  const [linkedProductId, setLinkedProductId] = useState(req?.linkedProductId || "");

  /*
    Re-seeded whenever the stored request changes. After a quick «قبول» —
    which stores a canned message for the customer — a form seeded once at
    page load still held the old values, and saving wrote them back over the
    newer ones.
  */
  useEffect(() => {
    setStatus(req?.status ?? "submitted");
    setAdminNote(req?.adminNote || "");
    setUserVisibleNote(req?.userVisibleNote || "");
    setLinkedProductId(req?.linkedProductId || "");
  }, [
    req?.id,
    req?.updatedAt,
    req?.status,
    req?.adminNote,
    req?.userVisibleNote,
    req?.linkedProductId,
  ]);

  const st = req ? statusOf(req.status) : null;

  return (
    <Sheet
      open={!!req}
      onOpenChange={(open) => (open ? null : onClose())}
      title={req?.productName || "طلب"}
      description={
        req
          ? `${gameRequestLabel(req.requestType) || req.requestType} · ${formatRelative(req.createdAt)}`
          : undefined
      }
      size="lg"
      dismissible={!saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            block
            loading={saving}
            onClick={() => onSave({ status, adminNote, userVisibleNote, linkedProductId })}
          >
            حفظ التحديث
          </Button>
        </>
      }
    >
      {req && st ? (
        <div className="space-y-6">
          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
          <KeyValue
            columns={2}
            items={[
              {
                label: "المنصة / الإصدار",
                value: `${req.platform || "—"} / ${req.preferredVersion || "—"}`,
              },
              /*
                The region decides price and availability, and the customer's
                reference link is often the fastest way to the right edition —
                both were once collected and never shown here.
              */
              { label: "المنطقة المطلوبة", value: req.preferredRegion || "—" },
              {
                label: "وسيلة التواصل",
                value: req.contactMethod || "—",
                ltr: true,
                copy: req.contactMethod || undefined,
              },
              ...(req.gameId ? [{ label: "معرف اللعبة", value: req.gameId, ltr: true }] : []),
              {
                label: "رابط مرجعي",
                value: req.referenceUrl ? (
                  <a
                    href={req.referenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 underline underline-offset-2"
                    dir="ltr"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{req.referenceUrl}</span>
                  </a>
                ) : (
                  "—"
                ),
              },
              { label: "أُرسل", value: formatDate(req.createdAt, { long: true }) },
            ]}
          />
          <div className="rounded-lg bg-muted p-3 text-[14px] leading-relaxed whitespace-pre-wrap">
            <p className="mb-1 text-[12.5px] font-bold text-muted-foreground">ملاحظات العميل</p>
            {req.notes || "—"}
          </div>

          <FormSection title="الرد">
            <Field label="الحالة">
              <SelectInput value={status} onChange={(e) => setStatus(e.target.value)}>
                {Object.entries(STATUS).map(([value, s]) => (
                  <option key={value} value={value}>
                    {s.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="رسالة للعميل" hint="تظهر في سجل طلبه.">
              <TextArea
                rows={3}
                value={userVisibleNote}
                onChange={(e) => setUserVisibleNote(e.target.value)}
              />
            </Field>
            <Field label="ربط بمنتج في المتجر" hint="معرف المنتج بعد إضافته.">
              <TextInput
                dir="ltr"
                value={linkedProductId}
                onChange={(e) => setLinkedProductId(e.target.value)}
                placeholder="product_xxx"
              />
            </Field>
            {req.linkedProductId ? (
              <a
                href={`/product/${req.linkedProductId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13px] underline underline-offset-2"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                فتح المنتج المرتبط
              </a>
            ) : null}
            <Field label="ملاحظة إدارية" hint="داخلية، لا يراها العميل.">
              <TextArea rows={2} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
            </Field>
          </FormSection>
        </div>
      ) : null}
    </Sheet>
  );
}
