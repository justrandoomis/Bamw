import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Ban, Gamepad2, Wallet, X } from "lucide-react";
import { useEffect, useState } from "react";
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
  Money,
  SelectInput,
  Sheet,
  StatusBadge,
  tabPanelId,
  Tabs,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
  type Tone,
} from "@/components/admin/kit";
import { isUnderMaintenance } from "@/lib/maintenance";
import {
  normalizeTradeStatus,
  TRADE_STATUS_LABEL_AR,
  TRADE_STATUSES,
  tradePrimaryAction,
  type TradeStatus,
} from "@/lib/trade-calc";
import { readTradePricing } from "@/lib/trade-pricing";

import { DiscTradePageEditor } from "./editors/DiscTradePageEditor";
import { QueueList } from "./QueueList";
import TradeRulesManager from "./TradeRulesManager";
import { LtrInput } from "./LtrInput";

/** Tone by meaning: waiting on the shop, moving along, done, refused. */
const STATUS_TONE: Record<TradeStatus, Tone> = {
  awaiting_pricing: "warning",
  priced: "warning",
  awaiting_customer_approval: "info",
  customer_approved: "warning",
  awaiting_receipt: "info",
  inspecting: "warning",
  completed: "success",
  rejected: "danger",
  cancelled: "neutral",
};

type View = "trades" | "rules" | "settings";

/** The price the card starts from: what was approved, else what was estimated. */
const startingPrice = (trade: any) =>
  trade.approved_iqd ?? trade.admin_valuation_iqd ?? trade.valuation_iqd ?? "";

export default function DiscTradesAdminView() {
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState<View>("trades");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [payoutFilter, setPayoutFilter] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  /*
    The search reaches the database now, so it is not sent on every keystroke.

    250ms is long enough that typing "زيلدا" is one request rather than five,
    and short enough that the list feels like it is answering the box.
  */
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  /*
    Pages, not the newest two hundred.

    This screen asked for `scope=admin` and nothing else, took the two hundred
    rows the endpoint capped at, and filtered them in the browser. A shop with
    more than two hundred trades could not reach the older ones at all, and the
    status filter searched only that window — so "بانتظار المراجعة" could come
    back empty while trades sat waiting for a price.

    Both now happen in the database, over every trade, and the cursor walks
    back through the rest.
  */
  const { data, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["admin_disc_trades", filterStatus, debouncedSearch, payoutFilter],
      initialPageParam: "",
      queryFn: async ({ pageParam }) => {
        const params = new URLSearchParams({ scope: "admin", limit: "50" });
        if (filterStatus !== "all") params.set("status", filterStatus);
        if (debouncedSearch) params.set("q", debouncedSearch);
        if (payoutFilter) params.set("payout", payoutFilter);
        if (pageParam) params.set("cursor", String(pageParam));
        const res = await fetch(`/api/disc-trade?${params.toString()}`);
        if (!res.ok) throw new Error("Failed");
        return res.json();
      },
      getNextPageParam: (lastPage: { nextCursor?: string | null; paused?: boolean }) =>
        lastPage?.nextCursor ?? undefined,
    });

  const updateTrade = useMutation({
    mutationFn: async (vars: any) => {
      const res = await fetch("/api/disc-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin_update", trade_id: vars.id, ...vars }),
      });
      const payload = await res.json().catch(() => ({}));
      /*
        The server's own words, not "Failed to update".

        Every refusal this endpoint makes is a sentence written for the person
        clicking — "لا يمكن إرسال العرض قبل إدخال السعر واعتماده", "انتقال غير
        مسموح: …". Throwing a generic message discarded all of it, and with no
        `onError` at all the button simply did nothing.
      */
      if (!res.ok) {
        throw new Error(
          String((payload as { error?: string })?.error || "تعذّر حفظ التعديل، حاول مرة أخرى."),
        );
      }
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin_disc_trades"] });
      queryClient.invalidateQueries({ queryKey: ["my_disc_trades"] });
      toast.success("تم تحديث المقايضة");
      setEditingId(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  /*
    The server answered the filter and the search, so nothing is re-filtered
    here: doing it again over the loaded pages is what hid the older trades in
    the first place, and a second copy of the predicate is a second place for
    it to drift.
  */
  const trades: any[] = (data?.pages ?? []).flatMap((page: any) => page?.items ?? []);
  const editing = trades.find((trade) => trade.id === editingId) ?? null;
  const save = (trade: any, updates: any) =>
    updateTrade.mutate({ id: trade.id, expected_at: trade.updated_at, ...updates });

  return (
    <AdminPage
      title="مقايضة الأقراص"
      count={
        viewMode === "trades" && !isLoading ? (
          <span
            dir="ltr"
            className="inline-block px-1"
          >{`${trades.length}${hasNextPage ? "+" : ""}`}</span>
        ) : undefined
      }
      subtitle={
        /* So a quiet queue is not mistaken for a broken one. */
        (data?.pages?.[0]?.paused ?? isUnderMaintenance("discTrade")) ? (
          <span role="status">
            استقبال الطلبات متوقف. يمكنك متابعة الطلبات القائمة أو تفعيل الخدمة من إعدادات الصفحة.
          </span>
        ) : (
          "تقييم الأقراص ومتابعة الاستلام وإيداع الرصيد أو تسليم لعبة أوفلاين."
        )
      }
      toolbar={
        <Tabs<View>
          label="أقسام المقايضة"
          idPrefix="disc-trades"
          value={viewMode}
          onChange={(view) => {
            setViewMode(view);
            if (view === "trades") void refetch();
          }}
          tabs={[
            { value: "trades", label: "الطلبات" },
            { value: "rules", label: "قواعد التقييم" },
            { value: "settings", label: "إعدادات الصفحة" },
          ]}
        />
      }
    >
      <div role="tabpanel" id={tabPanelId("disc-trades", viewMode)}>
        {viewMode === "rules" ? (
          <TradeRulesManager />
        ) : viewMode === "settings" ? (
          <DiscTradePageEditor onOpenRules={() => setViewMode("rules")} />
        ) : (
          <div className="space-y-4">
            <Toolbar
              search={{
                value: searchTerm,
                onChange: setSearchTerm,
                placeholder: "ابحث باسم اللعبة أو رقم الطلب",
              }}
              extra={
                <div className="flex flex-wrap gap-2">
                  <SelectInput
                    aria-label="نوع التعويض"
                    value={payoutFilter}
                    onChange={(e) => setPayoutFilter(e.target.value)}
                    className="lg:w-44"
                  >
                    <option value="">كل طرق الاستبدال</option>
                    <option value="store_credit">رصيد المحفظة</option>
                    <option value="offline_game">لعبة أوفلاين</option>
                    <option value="cash">نقداً</option>
                  </SelectInput>
                  <SelectInput
                    aria-label="الحالة"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="lg:w-56"
                  >
                    {/*
                    Built from the statuses that exist, rather than typed out.
                    The previous generation of names could never match a row,
                    and there was no option for the two states a request
                    waiting for a price actually sits in.
                  */}
                    <option value="all">كل الحالات</option>
                    {TRADE_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {TRADE_STATUS_LABEL_AR[status]}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              }
              summary={
                filterStatus !== "all"
                  ? `الحالة: ${TRADE_STATUS_LABEL_AR[filterStatus as TradeStatus] ?? filterStatus}`
                  : undefined
              }
            />

            {isError ? (
              <EmptyState
                title="تعذّر تحميل طلبات المقايضة"
                action={
                  <Button variant="secondary" onClick={() => void refetch()}>
                    إعادة المحاولة
                  </Button>
                }
              />
            ) : (
              <QueueList
                label="طلبات المقايضة"
                rows={trades}
                loading={isLoading}
                rowKey={(trade) => String(trade.id)}
                activeKey={editingId}
                row={(trade) => {
                  const normStatus = normalizeTradeStatus(trade.status) as TradeStatus;
                  const pricing = readTradePricing(trade);
                  const action = tradePrimaryAction(normStatus);

                  return {
                    leading: trade.photos?.[0]?.url ? (
                      <img
                        src={trade.photos[0].url}
                        alt=""
                        loading="lazy"
                        className="size-12 rounded-lg border border-border object-cover"
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="grid size-12 place-items-center rounded-lg bg-muted text-muted-foreground"
                      >
                        <ArrowLeftRight className="h-5 w-5" />
                      </span>
                    ),
                    title: trade.game_name || "—",
                    badge: (
                      <StatusBadge tone={STATUS_TONE[normStatus] ?? "neutral"}>
                        {TRADE_STATUS_LABEL_AR[normStatus] || normStatus}
                      </StatusBadge>
                    ),
                    subtitle: [
                      trade.exchangeGame
                        ? `أوفلاين · ${trade.exchangeGame.title}`
                        : (trade.payoutMethod ?? trade.preferred_trade) === "cash"
                          ? "نقداً"
                          : "رصيد متجر",
                      pricing.modeLabel,
                      trade.platform || "Nintendo Switch",
                    ].join(" · "),
                    meta: `#${String(trade.id).slice(-8)} · ${formatRelative(trade.created_at)}`,
                    trailing:
                      pricing.approvedIqd !== null ? (
                        <Money value={pricing.approvedIqd} />
                      ) : pricing.estimateIqd !== null ? (
                        <span className="text-muted-foreground">
                          <Money value={pricing.estimateIqd} />
                        </span>
                      ) : null,
                    onOpen: () => setEditingId(trade.id),
                    openLabel: `فتح طلب ${trade.game_name ?? ""}`,
                    actions: action ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={updateTrade.isPending}
                        onClick={() => setEditingId(trade.id)}
                      >
                        {action.next === "completed" ? "مراجعة التسوية" : action.label}
                      </Button>
                    ) : undefined,
                  };
                }}
                empty={
                  <EmptyState
                    compact
                    icon={ArrowLeftRight}
                    title={
                      searchTerm || filterStatus !== "all" || payoutFilter
                        ? "لا مقايضات تطابق بحثك."
                        : "لا طلبات مقايضة بعد."
                    }
                  />
                }
                footer={
                  hasNextPage ? (
                    <Button
                      variant="secondary"
                      block
                      loading={isFetchingNextPage}
                      onClick={() => void fetchNextPage()}
                    >
                      عرض المزيد
                    </Button>
                  ) : null
                }
              />
            )}
          </div>
        )}
      </div>

      <TradeSheet
        trade={editing}
        isSaving={updateTrade.isPending}
        onCancel={() => setEditingId(null)}
        onSave={(updates: any) => editing && save(editing, updates)}
      />
    </AdminPage>
  );
}

function TradeSheet({
  trade,
  isSaving,
  onCancel,
  onSave,
}: {
  trade: any | null;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (updates: any) => void;
}) {
  return (
    <Sheet
      open={!!trade}
      onOpenChange={(open) => (open ? null : onCancel())}
      title={trade?.game_name || "طلب مقايضة"}
      description={
        trade ? `#${String(trade.id).slice(-8)} · ${formatRelative(trade.created_at)}` : undefined
      }
      size="lg"
      dismissible={!isSaving}
    >
      {trade ? (
        <TradeCard
          key={trade.id}
          trade={trade}
          isSaving={isSaving}
          onCancel={onCancel}
          onSave={onSave}
        />
      ) : null}
    </Sheet>
  );
}

function TradeCard({ trade, isSaving, onCancel, onSave }: any) {
  const normStatus = normalizeTradeStatus(trade.status) as TradeStatus;
  const pricing = readTradePricing(trade);
  const primaryAction = tradePrimaryAction(normStatus);
  const [adminValuation, setAdminValuation] = useState(startingPrice(trade));
  const [adminNotes, setAdminNotes] = useState(trade.publicReply || "");
  const editable = normStatus === "awaiting_pricing" || normStatus === "priced";
  const offline = trade.payoutMethod === "offline_game";
  const payoutCash = (trade.payoutMethod ?? trade.preferred_trade) === "cash";
  const primaryLabel =
    primaryAction?.next === "completed"
      ? offline
        ? "تأكيد تسليم اللعبة"
        : payoutCash
          ? "تأكيد التسوية النقدية"
          : "إيداع الرصيد"
      : primaryAction?.label;
  const isCustom = !trade.game_id || trade.game_id === "custom";
  const { confirm, dialog } = useConfirm();

  /*
    The current status is the default, not a remembered one.

    This used to default to a `useState` initialised from the prop when the
    card first mounted. The list refetches, so a request the customer accepted
    two minutes ago still carried its old status in that state — and "حفظ فقط",
    which is meant to save a price and a note, sent it back and rewound the
    request to a stage it had already passed.
  */
  const handleSave = (nextStatus: string = normStatus) => {
    onSave({
      status: nextStatus,
      approved_iqd:
        editable && adminValuation !== "" && adminValuation !== null
          ? Number(adminValuation)
          : undefined,
      public_reply: adminNotes,
      delivery_confirmed: offline && nextStatus === "completed",
    });
  };

  /*
    One button, and it says what happens next.

    The status is a consequence of the action, so it cannot be set to
    something the work has not reached.
  */
  const runPrimaryAction = async () => {
    if (!primaryAction || !primaryLabel) return;
    if (
      primaryAction.next === "completed" &&
      !(await confirm({
        title: primaryLabel,
        description: offline
          ? `هل سلّمت العميل لعبة ${trade.exchangeGame?.title}؟ تُغلق المقايضة دون إضافة رصيد.`
          : payoutCash
            ? `تسوية نقدية بمبلغ ${pricing.approvedLabel} دون إيداع رصيد.`
            : `سيُضاف مبلغ ${pricing.approvedLabel} إلى محفظة العميل وتُغلق المقايضة.`,
        confirmLabel: primaryLabel,
      }))
    )
      return;
    handleSave(primaryAction.next);
  };

  /*
    Abandoning a request, which the server has always allowed: a disc that
    turned out to be unsellable, or a customer who changed their mind. The
    note is required for a refusal because it is the only thing they are shown.
  */
  const reject = async () => {
    if (!adminNotes.trim()) {
      toast.error("اكتب سبب الرفض في ملاحظات الإدارة أولاً — العميل سيقرأه.");
      return;
    }
    if (
      await confirm({
        title: "رفض هذا الطلب نهائياً؟",
        description: "يصل للعميل مع ملاحظتك.",
        confirmLabel: "رفض الطلب",
      })
    )
      handleSave("rejected");
  };
  const cancel = async () => {
    if (
      await confirm({
        title: "إلغاء هذا الطلب؟",
        description: "يتوقف الطلب ولا يُستكمل.",
        confirmLabel: "إلغاء الطلب",
      })
    )
      handleSave("cancelled");
  };

  const open =
    normStatus !== "completed" && normStatus !== "rejected" && normStatus !== "cancelled";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={STATUS_TONE[normStatus] ?? "neutral"}>
          {TRADE_STATUS_LABEL_AR[normStatus] || normStatus}
        </StatusBadge>
        {/* Which of the two pricing flows this request is on. */}
        <StatusBadge tone={pricing.mode === "manual" ? "warning" : "info"}>
          {pricing.modeLabel}
        </StatusBadge>
        {isCustom ? <StatusBadge tone="neutral">إضافة يدوية</StatusBadge> : null}
        {trade.payout_credited === 1 ? (
          <StatusBadge tone="success">
            {offline ? "تم تسليم اللعبة" : payoutCash ? "تسوية نقدية" : "تم إيداع الرصيد بالمحفظة"}
          </StatusBadge>
        ) : null}
      </div>

      {/*
        Two numbers, never conflated: what the site estimated, and what the
        business actually committed to. A manual request with no estimate says
        so explicitly rather than showing a bare "غير مسعر".
      */}
      <div className="flex gap-3 items-center rounded-xl border border-border p-3">
        {offline ? (
          <Gamepad2 className="size-5 shrink-0" />
        ) : (
          <Wallet className="size-5 shrink-0" />
        )}
        <div className="min-w-0">
          <h3 className="font-bold">
            {offline ? "لعبة أوفلاين" : payoutCash ? "تسوية نقدية" : "رصيد المحفظة"}
          </h3>
          {trade.exchangeGame && (
            <a
              href={`/product/${encodeURIComponent(trade.exchangeGame.id)}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-semibold underline [overflow-wrap:anywhere]"
            >
              <bdi>{trade.exchangeGame.title}</bdi>
            </a>
          )}
          {offline && open && (
            <p className="text-xs leading-relaxed text-muted-foreground mt-1">
              تأكد من توفر اللعبة قبل إرسال العرض. بعد فحص القرص سلّم اللعبة ثم أكّد التسليم هنا. لا
              يضاف رصيد.
            </p>
          )}
        </div>
      </div>
      <KeyValue
        columns={2}
        items={[
          { label: "السعر التقريبي", value: pricing.estimateLabel },
          { label: "السعر النهائي المعتمد", value: pricing.approvedLabel },
          /*
            What the catalogue says the disc is worth, beside what the customer
            is being offered: a manual price is a judgement, and it was once
            asked for with no reference number on the screen.
          */
          ...(trade.catalogValuationIqd !== null && trade.catalogValuationIqd !== undefined
            ? [
                {
                  label: "قيمة الكتالوج المرجعية",
                  value: <Money value={trade.catalogValuationIqd} />,
                  hint:
                    Number(trade.catalogBonusIqd) > 0 ? (
                      <>
                        +<Money value={trade.catalogBonusIqd} /> بونص رصيد المتجر
                      </>
                    ) : undefined,
                },
              ]
            : []),
          { label: "المنصة", value: trade.platform || "Nintendo Switch" },
          { label: "أُرسل", value: formatDate(trade.created_at, { long: true }) },
          ...(trade.user_id
            ? [{ label: "العضو", value: String(trade.user_id).slice(0, 10), ltr: true }]
            : []),
        ]}
      />

      {/*
        The disc's condition, which is the whole reason this screen exists.
        `selections` arrives from D1 as a JSON string of rule keys; the server
        resolves it and sends finished labels with the percentage each answer
        moves the price.
      */}
      {Array.isArray(trade.conditionAnswers) && trade.conditionAnswers.length > 0 ? (
        <section className="space-y-2" aria-label="حالة القرص">
          <h3 className="text-[15px] font-bold">حالة القرص</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {trade.conditionAnswers.map((answer: any) => (
              <li
                key={answer.category}
                className="flex items-center justify-between gap-3 px-3 py-2 text-[14px]"
              >
                <span className="text-muted-foreground">{answer.categoryLabel}</span>
                <span className="flex items-center gap-2 font-semibold">
                  {answer.valueLabel}
                  {Number(answer.percent) !== 0 ? (
                    <span
                      className={
                        Number(answer.percent) > 0
                          ? "adm-num text-[12.5px] text-[var(--adm-success-ink)]"
                          : "adm-num text-[12.5px] text-[var(--adm-danger-ink)]"
                      }
                    >
                      {Number(answer.percent) > 0 ? "+" : ""}
                      {Number(answer.percent)}%
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/*
        Every photo the customer sent, not just the first — the close-up of the
        scratch is usually the one shot that decides the price.
      */}
      {Array.isArray(trade.photos) && trade.photos.length > 0 ? (
        <section className="space-y-2" aria-label="الصور">
          <h3 className="text-[15px] font-bold">
            {trade.photos.length > 1 ? `${trade.photos.length} صور` : "صورة"}
          </h3>
          <div className="flex flex-wrap gap-2">
            {trade.photos.map((photo: any, index: number) => (
              <a
                key={`${photo.url}-${index}`}
                href={photo.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`فتح الصورة ${index + 1}`}
                className="block size-20 overflow-hidden rounded-lg border border-border"
              >
                <img src={photo.url} className="h-full w-full object-cover" alt="" />
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {trade.notes ? (
        <div className="rounded-lg bg-muted p-3 text-[14px] leading-relaxed">
          <p className="mb-1 text-[12.5px] font-bold text-muted-foreground">ملاحظات العميل</p>
          {trade.notes}
        </div>
      ) : null}

      {trade.admin_notes && (
        <p className="rounded-lg p-3 bg-muted text-sm [overflow-wrap:anywhere]">
          <strong>ملاحظات داخلية سابقة</strong>
          <br />
          {trade.admin_notes}
        </p>
      )}
      {open ? (
        <FormSection
          title={editable ? "التسعير والرد" : "متابعة المقايضة"}
          description={
            primaryAction ? `الخطوة التالية · ${primaryLabel}` : "ننتظر موافقة العميل على العرض."
          }
        >
          {editable && (
            <Field
              label={pricing.mode === "manual" ? "أدخل السعر يدوياً" : "راجع أو عدّل السعر المعتمد"}
              hint={
                pricing.needsManualPricing
                  ? "هذا الطلب بانتظار التسعير اليدوي قبل إرساله للعميل."
                  : undefined
              }
            >
              <LtrInput
                type="number"
                dir="ltr"
                inputMode="numeric"
                end="د.ع"
                placeholder={pricing.mode === "manual" ? "لا يوجد سعر تلقائي" : undefined}
                value={adminValuation}
                onChange={(e) => setAdminValuation(e.target.value)}
              />
            </Field>
          )}
          <Field label="ملاحظات للعميل" hint="توضيح عن التقييم أو الاستلام أو حالة القرص.">
            <TextArea
              rows={3}
              maxLength={1000}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
            />
          </Field>
        </FormSection>
      ) : adminNotes ? (
        <p className="text-sm [overflow-wrap:anywhere]">{adminNotes}</p>
      ) : null}

      <div className="space-y-2">
        {/*
          The single primary action. Its label is the next step of the
          workflow, and taking it is what moves the status.
        */}
        {primaryAction ? (
          <Button
            variant="primary"
            block
            loading={isSaving}
            disabled={isSaving || (editable && Number(adminValuation) <= 0)}
            onClick={runPrimaryAction}
          >
            {primaryLabel}
          </Button>
        ) : null}
        {open && (
          <Button variant="secondary" block disabled={isSaving} onClick={() => handleSave()}>
            حفظ فقط
          </Button>
        )}
        {open ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              variant="dangerQuiet"
              size="sm"
              icon={X}
              disabled={isSaving}
              onClick={() => void reject()}
            >
              رفض الطلب
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={Ban}
              disabled={isSaving}
              onClick={() => void cancel()}
            >
              إلغاء الطلب
            </Button>
            <Button variant="ghost" size="sm" className="ms-auto" onClick={onCancel}>
              إغلاق
            </Button>
          </div>
        ) : null}
      </div>
      {dialog}
    </div>
  );
}
