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
import { RequestProduct } from "@/components/services/RequestProduct";
import { useRequestProducts } from "@/hooks/useRequestProducts";
import { requestProductPath } from "@/lib/request-game-match";
import { safeHttpUrl } from "@/lib/content";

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

const REJECT_REASONS = [
  {
    label: "غير متوافقة أو غير متاحة رقمياً",
    note: "نعتذر، اللعبة غير متوفرة حالياً أو غير متوافقة رقمياً.",
  },
  { label: "معلومات غير كافية", note: "نعتذر، معلومات اللعبة غير كافية للتحقق منها." },
];

const statusOf = (status: string) => STATUS[status] ?? { label: status, tone: "neutral" as Tone };

type Update = {
  id: string;
  expectedUpdatedAt?: string;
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
  const [adding, setAdding] = useState(false);
  const open = (id: string, add = false) => {
    setAdding(add);
    setEditingId(id);
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin_product_requests"],
    refetchInterval: editingId ? false : 45_000,
    refetchOnWindowFocus: !editingId,
    queryFn: async () => {
      const res = await fetch("/api/game-requests");
      const json = await res.json();
      if (!res.ok || !Array.isArray(json.requests)) throw new Error("request list");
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
      const result = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setEditingId(null);
          void refetch();
        }
        throw new Error(result.error || "تعذّر حفظ الطلب. حاول مرة أخرى.");
      }
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin_product_requests"] });
      queryClient.invalidateQueries({ queryKey: ["admin_game_requests_pending"] });
      queryClient.invalidateQueries({ queryKey: ["my-game-requests"] });
      toast.success("حُفظ التحديث");
      setEditingId(null);
    },
    onError: (error) => toast.error(error.message),
  });

  const requests = useMemo(() => data ?? [], [data]);

  useEffect(() => {
    if (!data) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("gameRequest");
    if (!id) return;
    url.searchParams.delete("gameRequest");
    window.history.replaceState(window.history.state, "", url);
    const row = data.find((item) => item.id === id);
    if (row) {
      setStage(stageOf(row.status));
      setEditingId(id);
    }
  }, [data]);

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
  const save = (vars: Update) =>
    updateRequest.mutate({
      ...vars,
      expectedUpdatedAt: requests.find((r) => r.id === vars.id)?.updatedAt,
    });
  const busy = updateRequest.isPending;

  return (
    <AdminPage
      title="طلبات الألعاب"
      subtitle="اختر اللعبة المنشورة لإرسال رابطها إلى الزبون، أو أبلغه بسبب تعذّر توفيرها."
      toolbar={
        <Tabs<"requests" | "page">
          className="mx-0 px-0"
          label="أقسام طلبات الألعاب"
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
                  const kind =
                    req.requestType === "game"
                      ? "طلب توفير لعبة"
                      : gameRequestLabel(req.requestType) || req.requestType;
                  return {
                    title: req.productName || "—",
                    badge: <StatusBadge tone={st.tone}>{st.label}</StatusBadge>,
                    subtitle: [kind, req.platform, req.preferredRegion].filter(Boolean).join(" · "),
                    meta: formatRelative(req.createdAt),
                    onOpen: () => open(req.id),
                    openLabel: `فتح طلب ${req.productName ?? ""}`,
                    actions:
                      stageOf(req.status) !== "done" ? (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            icon={Check}
                            disabled={busy}
                            onClick={() => open(req.id, true)}
                          >
                            إضافة
                          </Button>
                          <RejectMenu
                            disabled={busy}
                            onReject={(note) =>
                              save({ id: req.id, status: "rejected", userVisibleNote: note })
                            }
                          />
                        </>
                      ) : req.status === "added" && req.linkedProductId ? (
                        <a
                          className="inline-flex min-h-10 items-center gap-2 text-sm font-bold"
                          target="_blank"
                          rel="noreferrer"
                          href={requestProductPath(req.linkedProductId)}
                        >
                          <ExternalLink className="size-4" aria-hidden />
                          فتح اللعبة
                        </a>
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
        key={editing ? editing.id + editing.updatedAt : "closed"}
        adding={adding}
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
  adding,
  req,
  saving,
  onClose,
  onSave,
}: {
  adding: boolean;
  req: ProductRequest | null;
  saving: boolean;
  onClose: () => void;
  onSave: (updates: Omit<Update, "id">) => void;
}) {
  const [status, setStatus] = useState(adding ? "added" : (req?.status ?? "submitted"));
  const [adminNote, setAdminNote] = useState(req?.adminNote || "");
  const [userVisibleNote, setUserVisibleNote] = useState(adding ? "" : req?.userVisibleNote || "");
  const [linkedProductId, setLinkedProductId] = useState(req?.linkedProductId || "");
  const needsProduct = status === "added";
  const reference = safeHttpUrl(req?.referenceUrl);
  const st = req ? statusOf(req.status) : null;

  return (
    <Sheet
      open={!!req}
      onOpenChange={(open) => (open ? null : onClose())}
      title={req?.productName || "طلب"}
      description={
        req
          ? `${req.requestType === "game" ? "طلب توفير لعبة" : gameRequestLabel(req.requestType) || req.requestType} · ${formatRelative(req.createdAt)}`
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
            disabled={needsProduct && !linkedProductId}
            loading={saving}
            onClick={() => onSave({ status, adminNote, userVisibleNote, linkedProductId })}
          >
            {needsProduct && (req?.status !== "added" || req.linkedProductId !== linkedProductId)
              ? "تأكيد الإضافة وإرسال الرابط"
              : "حفظ التحديث"}
          </Button>
        </>
      }
    >
      {req && st ? (
        <div className="space-y-6">
          {needsProduct && (
            <ProductPicker req={req} id={linkedProductId} setId={setLinkedProductId} />
          )}
          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
          <KeyValue
            columns={2}
            items={[
              { label: "الجهاز", value: req.platform },
              { label: "الإصدار", value: req.preferredVersion },
              { label: "المنطقة المطلوبة", value: req.preferredRegion },
              {
                label: "وسيلة التواصل",
                value: req.contactMethod,
                ltr: true,
                copy: req.contactMethod || undefined,
              },
              ...(req.gameId ? [{ label: "معرف اللعبة", value: req.gameId, ltr: true }] : []),
              {
                label: "رابط مرجعي",
                value: reference ? (
                  <a
                    href={reference}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 underline underline-offset-2"
                    dir="ltr"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{req.referenceUrl}</span>
                  </a>
                ) : null,
              },
              { label: "أُرسل", value: formatDate(req.createdAt, { long: true }) },
            ].filter((item) => Boolean(item.value))}
          />
          {req.notes && (
            <div className="rounded-lg bg-muted p-3 text-[14px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              <p className="mb-1 text-[12.5px] font-bold text-muted-foreground">ملاحظات العميل</p>
              {req.notes}
            </div>
          )}

          <FormSection title="الرد">
            <Field label="الحالة">
              <SelectInput
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  if (userVisibleNote === req.userVisibleNote) setUserVisibleNote("");
                }}
              >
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
                maxLength={500}
                value={userVisibleNote}
                onChange={(e) => setUserVisibleNote(e.target.value)}
              />
            </Field>
            <Field label="ملاحظة إدارية" hint="داخلية، لا يراها العميل.">
              <TextArea
                rows={2}
                maxLength={500}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
              />
            </Field>
          </FormSection>
        </div>
      ) : null}
    </Sheet>
  );
}

function ProductPicker({
  req,
  id,
  setId,
}: {
  req: ProductRequest;
  id: string;
  setId: (id: string) => void;
}) {
  const [query, setQuery] = useState(req.productName);
  const { store, products, results } = useRequestProducts(query.trim());
  const selected = products.find((row) => String(row.id) === id);
  const matches = results.slice(0, 6);

  return (
    <FormSection
      title="اللعبة التي سيصل رابطها إلى الزبون"
      description="اختر النسخة الصحيحة من المنتجات المنشورة."
    >
      {selected ? (
        <div className="flex items-center gap-3 rounded-xl border border-border p-3">
          <RequestProduct product={selected} />
          <Button size="sm" variant="ghost" onClick={() => setId("")}>
            تغيير
          </Button>
        </div>
      ) : (
        <>
          <Field label="البحث في المتجر">
            <TextInput
              value={query}
              maxLength={120}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="اكتب اسم اللعبة"
            />
          </Field>
          {store.isPending ? (
            <p role="status">جارٍ تحميل الألعاب…</p>
          ) : store.isError ? (
            <p role="alert">تعذّر تحميل المتجر.</p>
          ) : matches.length ? (
            <div className="divide-y divide-border">
              {matches.map((product) => (
                <button
                  key={String(product.id)}
                  type="button"
                  className="flex w-full items-center gap-3 rounded-lg p-2 hover:bg-muted"
                  onClick={() => setId(String(product.id))}
                >
                  <RequestProduct product={product} />
                  <span className="text-sm font-bold">اختيار</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              لم نجد لعبة بهذا الاسم. جرّب اسماً آخر، أو أضف اللعبة ثم حدّث النتائج.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={
                "/admin?tab=listings_all&new=1&requestTitle=" + encodeURIComponent(req.productName)
              }
              className="inline-flex min-h-10 items-center gap-1 text-sm font-bold underline underline-offset-4"
              target="_blank"
              rel="noopener noreferrer"
            >
              إضافة لعبة جديدة <ExternalLink aria-hidden className="size-4" />
            </a>
            <Button
              variant="secondary"
              size="sm"
              loading={store.isFetching}
              onClick={() => void store.refetch()}
            >
              تحديث النتائج
            </Button>
          </div>
        </>
      )}
      {selected && (
        <a
          href={requestProductPath(id)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1 text-sm font-bold underline underline-offset-4"
        >
          <ExternalLink className="size-4" aria-hidden /> معاينة رابط اللعبة
        </a>
      )}
    </FormSection>
  );
}
