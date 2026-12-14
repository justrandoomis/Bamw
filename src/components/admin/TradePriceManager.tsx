import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Coins,
  FileSpreadsheet,
  Lock,
  Percent,
  RefreshCw,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  Checkbox,
  Count,
  DataList,
  EmptyState,
  Field,
  formatCount,
  KeyValue,
  Money,
  SaveBar,
  SelectInput,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  Switch,
  tabPanelId,
  Tabs,
  TextInput,
  Toolbar,
  useIsTableWidth,
} from "./kit";
import TradeRulesManager from "./services/TradeRulesManager";

interface CatalogRow {
  game_id: string;
  title: string;
  publisher?: string | null;
  switch_version?: string | null;
  trade_value_iqd?: number | null;
  store_offer_bonus_iqd?: number | null;
  trade_value_locked?: number | null;
  trade_enabled?: number | null;
  ai_suggested_trade_iqd?: number | null;
  trade_value_updated_at?: string | null;
  completeness?: number | null;
  needs_review?: number | null;
}

interface ImportReport {
  success: boolean;
  totalProcessed: number;
  matchedExisting: number;
  createdNew: number;
  updatedPrices: number;
  skippedLocked: number;
  errors: string[];
}

type Draft = { base?: string; bonus?: string; locked?: boolean; enabled?: boolean };
type Tab = "catalog" | "rules";

const PLATFORM: Record<string, string> = { switch2: "Switch 2", both: "Switch 1+2" };
const platformOf = (g: CatalogRow) => PLATFORM[String(g.switch_version)] ?? "Switch 1";

const STATUS_FILTERS = [
  { id: "no_price", label: "بدون سعر" },
  { id: "stale", label: "سعر قديم (+90 يوم)" },
  { id: "needs_review", label: "تحتاج مراجعة" },
  { id: "incomplete", label: "بيانات ناقصة" },
];

/**
 * Trade-in prices for Nintendo games: what the shop pays (base) and the store
 * credit bonus on top, per game — plus the calculation rules on a second tab.
 *
 * Prices are edited in place (a table on a desk, a sheet per game on a
 * phone) and saved together with the SaveBar, exactly as one `bulk_price`
 * write, as before.
 */
export default function TradePriceManager() {
  const qc = useQueryClient();
  const wide = useIsTableWidth();
  const [activeTab, setActiveTab] = useState<Tab>("catalog");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("");
  const [version, setVersion] = useState("");
  const [sort, setSort] = useState("updated");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [bulkPercent, setBulkPercent] = useState("");
  const [percentOpen, setPercentOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<CatalogRow | null>(null);

  // Batch Import state
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
    percent: number;
  }>({
    current: 0,
    total: 0,
    percent: 0,
  });
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [overwriteLockedOnImport, setOverwriteLockedOnImport] = useState(false);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["admin-trade-catalog", q, filter, version, sort],
    queryFn: async () => {
      const params = new URLSearchParams({ q, filter, version, sort, limit: "150" });
      const res = await fetch(`/api/game-catalog?${params.toString()}`);
      if (!res.ok) return { items: [] as CatalogRow[], stats: {} as Record<string, number> };
      return (await res.json()) as { items: CatalogRow[]; stats: Record<string, number> };
    },
  });

  const items = data?.items ?? [];
  const stats = data?.stats ?? {};
  const dirty = Object.keys(drafts).length;

  const post = async (payload: Record<string, unknown>) => {
    setSaving(true);
    try {
      await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      await qc.invalidateQueries({ queryKey: ["admin-trade-catalog"] });
      setDrafts({});
    } finally {
      setSaving(false);
    }
  };

  const saveAll = () => {
    const updates = Object.entries(drafts).map(([game_id, d]) => {
      const original = items.find((i) => i.game_id === game_id);
      return {
        game_id,
        trade_value_iqd:
          d.base !== undefined ? Number(d.base || 0) : Number(original?.trade_value_iqd || 0),
        store_offer_bonus_iqd:
          d.bonus !== undefined
            ? Number(d.bonus || 0)
            : Number(original?.store_offer_bonus_iqd || 0),
        trade_value_locked: d.locked !== undefined ? d.locked : original?.trade_value_locked === 1,
        trade_enabled: d.enabled !== undefined ? d.enabled : original?.trade_enabled !== 0,
      };
    });

    return post({
      action: "bulk_price",
      updates,
    });
  };

  // Chunked Batch Import to handle 600+ games safely without request timeout
  const handleImportCatalog = async () => {
    setImporting(true);
    setImportReport(null);
    let offset = 0;
    const limit = 50;
    let hasMore = true;

    const accumulatedReport: ImportReport = {
      success: true,
      totalProcessed: 0,
      matchedExisting: 0,
      createdNew: 0,
      updatedPrices: 0,
      skippedLocked: 0,
      errors: [],
    };

    try {
      while (hasMore) {
        const res = await fetch("/api/game-catalog", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "import_trade_catalog",
            overwrite_locked: overwriteLockedOnImport,
            offset,
            limit,
          }),
        });
        const resJson = await res.json();
        if (!resJson.success || !resJson.result) {
          accumulatedReport.errors.push(`فشل استيراد الدفعة ابتداءً من ${offset}`);
          break;
        }

        const batch = resJson.result;
        accumulatedReport.totalProcessed += batch.totalProcessed;
        accumulatedReport.matchedExisting += batch.matchedExisting;
        accumulatedReport.createdNew += batch.createdNew;
        accumulatedReport.updatedPrices += batch.updatedPrices;
        accumulatedReport.skippedLocked += batch.skippedLocked;
        if (Array.isArray(batch.errors)) {
          accumulatedReport.errors.push(...batch.errors);
        }

        const total = batch.total || 1;
        const currentDone = offset + batch.totalProcessed;
        const percent = Math.min(100, Math.round((currentDone / total) * 100));
        setImportProgress({ current: currentDone, total, percent });

        hasMore = Boolean(batch.hasMore);
        offset = batch.nextOffset;
      }

      setImportReport(accumulatedReport);
      await qc.invalidateQueries({ queryKey: ["admin-trade-catalog"] });
    } catch (err) {
      console.error("Batch import error:", err);
      accumulatedReport.errors.push("حدث خطأ غير متوقع أثناء المعالجة بالدفعات.");
      setImportReport(accumulatedReport);
    } finally {
      setImporting(false);
    }
  };

  /* Games the percentage would touch: the ones on screen that have a price. */
  const pricedOnScreen = items.filter((g) => Number(g.trade_value_iqd || 0) > 0).length;

  const applyPercent = () => {
    const pct = Number(bulkPercent);
    if (!pct) return;
    const updates = items
      .filter((g) => Number(g.trade_value_iqd || 0) > 0)
      .map((g) => ({
        game_id: g.game_id,
        trade_value_iqd: Math.max(0, Math.round(Number(g.trade_value_iqd) * (1 + pct / 100))),
        store_offer_bonus_iqd: Number(g.store_offer_bonus_iqd || 0),
      }));
    if (updates.length) post({ action: "bulk_price", updates });
  };

  const toggleLock = (g: CatalogRow) => {
    const currentDraft = drafts[g.game_id] || {};
    const currentlyLocked =
      currentDraft.locked !== undefined ? currentDraft.locked : g.trade_value_locked === 1;
    setDrafts((prev) => ({
      ...prev,
      [g.game_id]: {
        ...currentDraft,
        locked: !currentlyLocked,
      },
    }));
  };

  const toggleEnabled = (g: CatalogRow) => {
    const currentDraft = drafts[g.game_id] || {};
    const currentlyEnabled =
      currentDraft.enabled !== undefined ? currentDraft.enabled : g.trade_enabled !== 0;
    setDrafts((prev) => ({
      ...prev,
      [g.game_id]: {
        ...currentDraft,
        enabled: !currentlyEnabled,
      },
    }));
  };

  const setDraftField = (g: CatalogRow, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [g.game_id]: { ...(d[g.game_id] || {}), ...patch } }));

  /* One game as the screen shows it: the draft over the saved row. */
  const view = (g: CatalogRow) => {
    const draft = drafts[g.game_id] || {};
    const baseValStr = draft.base ?? String(g.trade_value_iqd ?? 0);
    const bonusValStr = draft.bonus ?? String(g.store_offer_bonus_iqd ?? 0);
    const baseNum = Number(baseValStr) || 0;
    const bonusNum = Number(bonusValStr) || 0;
    return {
      edited: Boolean(drafts[g.game_id]),
      baseValStr,
      bonusValStr,
      bonusNum,
      total: baseNum + bonusNum,
      locked: draft.locked !== undefined ? draft.locked : g.trade_value_locked === 1,
      enabled: draft.enabled !== undefined ? draft.enabled : g.trade_enabled !== 0,
    };
  };

  const openImport = () => {
    setShowImportModal(true);
    setImportReport(null);
  };
  const closeImport = () => {
    if (!importing) {
      setShowImportModal(false);
      setImportReport(null);
    }
  };

  const editingView = editing ? view(editing) : null;

  return (
    <AdminPage
      title="أسعار المقايضة"
      subtitle="كم يدفع المتجر لكل لعبة، ومكافأة رصيد المتجر فوقها."
      secondaryActions={[
        { label: "استيراد تسعيرة العراق", icon: FileSpreadsheet, onSelect: openImport },
        {
          label: "تعديل الأسعار بنسبة",
          icon: Percent,
          onSelect: () => {
            setActiveTab("catalog");
            setPercentOpen(true);
          },
        },
        {
          label: "تحديث",
          icon: RefreshCw,
          onSelect: () => {
            qc.invalidateQueries({ queryKey: ["admin-trade-catalog"] });
            qc.invalidateQueries({ queryKey: ["trade-rules"] });
          },
        },
      ]}
    >
      <Tabs<Tab>
        label="أقسام المقايضة"
        idPrefix="trade"
        value={activeTab}
        onChange={setActiveTab}
        className="mb-6"
        tabs={[
          { value: "catalog", label: "أسعار الألعاب" },
          { value: "rules", label: "قواعد الحساب" },
        ]}
      />

      <div role="tabpanel" id={tabPanelId("trade", activeTab)} aria-labelledby={`trade-tab-${activeTab}`}>
        {activeTab === "catalog" ? (
          <div className="space-y-6">
            <StatRow columns={3}>
              <StatTile label="كل الألعاب" value={<Count value={stats["total"]} />} loading={isLoading} />
              <StatTile
                label="بدون سعر"
                value={<Count value={stats["no_price"]} />}
                tone={Number(stats["no_price"] || 0) > 0 ? "warning" : undefined}
                loading={isLoading}
                onClick={() => setFilter("no_price")}
              />
              <StatTile label="استبدال مفعّل" value={<Count value={stats["trade_enabled_count"]} />} loading={isLoading} />
              <StatTile label="أسعار مقفلة" value={<Count value={stats["locked_count"]} />} loading={isLoading} />
              <StatTile label="فيها مكافأة" value={<Count value={stats["with_bonus"]} />} loading={isLoading} />
              <StatTile label="ألعاب Switch 2" value={<Count value={stats["switch2"]} />} loading={isLoading} />
            </StatRow>

            <div>
              <Toolbar
                search={{ value: q, onChange: setQ, placeholder: "ابحث باسم اللعبة" }}
                filters={{
                  label: "الحالة",
                  single: true,
                  value: filter ? [filter] : [],
                  onChange: (next) => setFilter(next[0] ?? ""),
                  options: STATUS_FILTERS,
                }}
                extra={
                  <label className="flex items-center gap-2">
                    <span className="shrink-0 text-[13px] font-semibold text-muted-foreground">الجهاز</span>
                    <SelectInput value={version} onChange={(e) => setVersion(e.target.value)} className="min-w-[150px]">
                      <option value="">كل الأجهزة</option>
                      <option value="switch1">Nintendo Switch 1</option>
                      <option value="switch2">Nintendo Switch 2</option>
                      <option value="both">كلا الجيلين</option>
                    </SelectInput>
                  </label>
                }
                sort={{
                  value: sort,
                  onChange: setSort,
                  options: [
                    { id: "updated", label: "الأحدث تعديلاً" },
                    { id: "price", label: "الأعلى سعراً" },
                    { id: "title", label: "أبجدياً (A-Z)" },
                  ],
                }}
                summary={items.length >= 150 ? "يُعرض أول 150 لعبة — ضيّق البحث لترى غيرها." : undefined}
              />

              <DataList<CatalogRow>
                label="أسعار المقايضة"
                rows={items}
                rowKey={(g) => g.game_id}
                loading={isLoading || isFetching}
                onRowClick={wide ? undefined : setEditing}
                activeKey={editing?.game_id}
                columns={[
                  {
                    key: "title",
                    header: "اللعبة",
                    cell: (g) => (
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold">
                          {g.needs_review ? (
                            <AlertTriangle
                              className="h-4 w-4 shrink-0 text-[var(--adm-warning)]"
                              aria-label="تحتاج مراجعة"
                            />
                          ) : null}
                          <span className="truncate">{g.title}</span>
                        </div>
                        <div className="text-[12.5px] text-muted-foreground">
                          {platformOf(g)} · {g.publisher || "Nintendo"} · اكتمال{" "}
                          <span className="adm-num">{Number(g.completeness || 0)}%</span>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "base",
                    header: "القيمة الأساسية",
                    width: "w-[132px]",
                    cell: (g) => (
                      <TextInput
                        aria-label={`القيمة الأساسية لـ ${g.title}`}
                        dir="ltr"
                        inputMode="numeric"
                        value={view(g).baseValStr}
                        onChange={(e) => setDraftField(g, { base: e.target.value })}
                        className="h-9 font-bold lg:h-9"
                      />
                    ),
                  },
                  {
                    key: "bonus",
                    header: "مكافأة المتجر",
                    width: "w-[132px]",
                    cell: (g) => (
                      <TextInput
                        aria-label={`مكافأة المتجر لـ ${g.title}`}
                        dir="ltr"
                        inputMode="numeric"
                        value={view(g).bonusValStr}
                        onChange={(e) => setDraftField(g, { bonus: e.target.value })}
                        className={cn("h-9 font-bold lg:h-9", view(g).bonusNum > 0 && "text-[var(--adm-success-ink)]")}
                      />
                    ),
                  },
                  {
                    key: "total",
                    header: "رصيد المتجر",
                    numeric: true,
                    cell: (g) => <Money value={view(g).total} className="font-bold" />,
                  },
                  {
                    key: "lock",
                    header: "القفل",
                    align: "center",
                    width: "w-[64px]",
                    cell: (g) => {
                      const locked = view(g).locked;
                      return (
                        <button
                          type="button"
                          onClick={() => toggleLock(g)}
                          aria-pressed={locked}
                          aria-label={locked ? `فك قفل سعر ${g.title}` : `قفل سعر ${g.title}`}
                          title={locked ? "السعر مقفل ضد التحديث التلقائي" : "السعر قابل للتحديث"}
                          className={cn(
                            "grid h-9 w-9 place-items-center rounded-lg border transition-colors",
                            locked
                              ? "border-[color-mix(in_oklab,var(--adm-warning)_45%,transparent)] bg-[var(--adm-warning-tint)] text-[var(--adm-warning-ink)]"
                              : "border-border text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                        </button>
                      );
                    },
                  },
                  {
                    key: "enabled",
                    header: "مفعّل",
                    align: "center",
                    width: "w-[72px]",
                    cell: (g) => (
                      <Switch
                        checked={view(g).enabled}
                        label={`استبدال ${g.title}`}
                        onChange={() => toggleEnabled(g)}
                      />
                    ),
                  },
                  {
                    key: "updated",
                    header: "آخر تحديث",
                    hideBelow: "xl",
                    cell: (g) => (
                      <span className="adm-num whitespace-nowrap text-muted-foreground">
                        {g.trade_value_updated_at ? g.trade_value_updated_at.slice(0, 10) : "—"}
                      </span>
                    ),
                  },
                ]}
                card={(g) => {
                  const v = view(g);
                  const flags = [
                    g.needs_review ? "تحتاج مراجعة" : "",
                    v.locked ? "مقفل" : "",
                    v.bonusNum > 0 ? `+${formatCount(v.bonusNum)} مكافأة` : "",
                  ].filter(Boolean);
                  return {
                    title: g.title,
                    subtitle: `${platformOf(g)} · ${g.publisher || "Nintendo"}`,
                    meta: flags.join(" · ") || undefined,
                    trailing: <Money value={v.total} />,
                    badge: v.edited ? (
                      <StatusBadge tone="warning">معدّل</StatusBadge>
                    ) : v.enabled ? undefined : (
                      <StatusBadge tone="neutral">معطّل</StatusBadge>
                    ),
                  };
                }}
                empty={
                  <EmptyState
                    icon={Coins}
                    compact
                    title="لا ألعاب مطابقة."
                    description={q || filter || version ? "غيّر البحث أو التصفية." : "استورد تسعيرة نينتندو العراق لتبدأ."}
                    action={
                      q || filter || version ? undefined : (
                        <Button variant="secondary" icon={FileSpreadsheet} onClick={openImport}>
                          استيراد التسعيرة
                        </Button>
                      )
                    }
                  />
                }
              />
            </div>

            <SaveBar
              dirty={dirty > 0}
              saving={saving}
              message={`${formatCount(dirty)} لعبة معدّلة`}
              saveLabel="حفظ الأسعار"
              onSave={() => void saveAll().then(() => toast.success("تم حفظ الأسعار"))}
              onDiscard={() => setDrafts({})}
            />
          </div>
        ) : (
          <TradeRulesManager embedded />
        )}
      </div>

      {/* One game, on a phone: the same draft the desk table edits. */}
      <Sheet
        open={editing !== null}
        onOpenChange={(open) => (open ? null : setEditing(null))}
        title={editing?.title ?? ""}
        description={editing ? `${platformOf(editing)} · ${editing.publisher || "Nintendo"}` : undefined}
        footer={
          <Button variant="secondary" block onClick={() => setEditing(null)}>
            تم
          </Button>
        }
      >
        {editing && editingView ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="القيمة الأساسية">
                <TextInput
                  inputMode="numeric"
                  end="د.ع"
                  value={editingView.baseValStr}
                  onChange={(e) => setDraftField(editing, { base: e.target.value })}
                />
              </Field>
              <Field label="مكافأة المتجر">
                <TextInput
                  inputMode="numeric"
                  end="د.ع"
                  value={editingView.bonusValStr}
                  onChange={(e) => setDraftField(editing, { bonus: e.target.value })}
                />
              </Field>
            </div>
            <KeyValue
              items={[
                { label: "رصيد المتجر للزبون", value: <Money value={editingView.total} className="font-bold" /> },
                { label: "اكتمال البيانات", value: `${Number(editing.completeness || 0)}%`, ltr: true },
                {
                  label: "آخر تحديث",
                  value: editing.trade_value_updated_at ? editing.trade_value_updated_at.slice(0, 10) : "—",
                  ltr: true,
                },
              ]}
            />
            <Field label="قفل السعر" inline hint="لا يغيّره الاستيراد التلقائي.">
              <Switch checked={editingView.locked} onChange={() => toggleLock(editing)} />
            </Field>
            <Field label="الاستبدال مفعّل" inline hint="عند الإيقاف لا تُقبل اللعبة للمقايضة.">
              <Switch checked={editingView.enabled} onChange={() => toggleEnabled(editing)} />
            </Field>
            <p className="text-[13px] text-muted-foreground">التعديلات تُحفظ من شريط الحفظ أسفل الشاشة.</p>
          </div>
        ) : null}
      </Sheet>

      {/* Every priced game on screen, up or down by a percentage. */}
      <Sheet
        open={percentOpen}
        onOpenChange={setPercentOpen}
        title="تعديل الأسعار بنسبة"
        description={`يطبَّق على ${formatCount(pricedOnScreen)} لعبة لها سعر في القائمة الظاهرة.`}
        dismissible={!saving}
        footer={
          <Button
            variant="primary"
            block
            loading={saving}
            disabled={!Number(bulkPercent) || pricedOnScreen === 0}
            onClick={() => {
              applyPercent();
              setPercentOpen(false);
            }}
          >
            تطبيق النسبة
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label="النسبة" hint="موجبة للرفع، سالبة للخفض: 10 أو ‎-5">
            <TextInput
              inputMode="decimal"
              end="%"
              value={bulkPercent}
              onChange={(e) => setBulkPercent(e.target.value)}
              placeholder="±%"
            />
          </Field>
          {dirty > 0 ? (
            <p className="rounded-lg bg-[var(--adm-warning-tint)] px-3 py-2 text-[13px] font-semibold text-[var(--adm-warning-ink)]">
              لديك {formatCount(dirty)} تعديل غير محفوظ سيُلغى عند تطبيق النسبة.
            </p>
          ) : null}
        </div>
      </Sheet>

      {/* Batch import */}
      <Sheet
        open={showImportModal}
        onOpenChange={(open) => (open ? setShowImportModal(true) : closeImport())}
        title="استيراد تسعيرة نينتندو العراق"
        description="بالدفعات، 50 لعبة في كل دفعة."
        dismissible={!importing}
        footer={
          importReport ? (
            <Button variant="secondary" block onClick={closeImport}>
              إغلاق
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={closeImport} disabled={importing}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                block
                icon={FileSpreadsheet}
                loading={importing}
                onClick={() => void handleImportCatalog()}
              >
                بدء الاستيراد
              </Button>
            </>
          )
        }
      >
        {!importReport ? (
          <div className="space-y-5">
            <ul className="list-disc space-y-1.5 ps-5 text-[14px] leading-relaxed text-muted-foreground">
              <li>يحدّث القيمة الأساسية ومكافأة رصيد المتجر لألعاب Switch 1 و Switch 2.</li>
              <li>يضيف الألعاب غير المسجلة في الكتالوج.</li>
              <li>يعمل بالدفعات حتى لا ينقطع الاتصال، مع شريط تقدم.</li>
            </ul>
            <label className="flex items-center gap-1 rounded-lg border border-border pe-3">
              <Checkbox
                checked={overwriteLockedOnImport}
                onChange={setOverwriteLockedOnImport}
                disabled={importing}
              />
              <span className="text-[14px] font-semibold">الكتابة فوق الأسعار المقفلة يدوياً</span>
            </label>

            {importing && (
              <div className="space-y-2" role="status" aria-live="polite">
                <div className="flex justify-between text-[13px] font-semibold">
                  <span>جارٍ المعالجة…</span>
                  <span className="adm-num">
                    {importProgress.current} / {importProgress.total} ({importProgress.percent}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground transition-all duration-300"
                    style={{ width: `${importProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[15px] font-bold">اكتمل الاستيراد.</p>
            <StatRow>
              <StatTile label="عولجت" value={<Count value={importReport.totalProcessed} />} />
              <StatTile label="حُدّث سعرها" value={<Count value={importReport.updatedPrices} />} />
              <StatTile label="ألعاب جديدة" value={<Count value={importReport.createdNew} />} />
              <StatTile label="تخطّاها (مقفلة)" value={<Count value={importReport.skippedLocked} />} />
            </StatRow>
            {importReport.errors.length > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-[var(--adm-danger-tint)] p-3 text-[13px] text-[var(--adm-danger-ink)]">
                <div className="font-bold">تنبيهات:</div>
                {importReport.errors.map((e, idx) => (
                  <div key={idx}>• {e}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </Sheet>
    </AdminPage>
  );
}
