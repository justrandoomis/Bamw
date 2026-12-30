import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, RefreshCw, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  Button,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  OverflowMenu,
  Panel,
  SaveBar,
  Section,
  Segmented,
  SelectInput,
  Sheet,
  Skeleton,
  Switch,
  TextInput,
  useConfirm,
} from "@/components/admin/kit";
import type { ServiceParseResult, TradeRulesParseResultData } from "@/lib/servicesImport";
import {
  CATEGORY_LABEL_AR,
  computeTradeValue,
  groupRulesByCategory,
  orderedCategories,
  type TradeRule,
} from "@/lib/trade-calc";
import { cn } from "@/lib/utils";

import ServiceImportModal from "./ServiceImportModal";
import { LtrInput } from "./LtrInput";

interface TradeRulesManagerProps {
  /** Rendered inside another screen (the trade prices page); the layout is the same. */
  embedded?: boolean;
}

type RuleForm = {
  id?: string;
  category: string;
  key: string;
  label_ar: string;
  label_en: string;
  percent: number;
  sort_order: number;
  active: boolean;
};

const signed = (n: number) => (n > 0 ? `+${n}%` : `${n}%`);
const isOn = (rule: TradeRule) => rule.active === 1 || rule.active === true;

/**
 * The percentages a disc's condition moves its trade price by, per category
 * (box, cartridge, extras, edition, payout). Each row edits its percent and
 * on/off in place; the changes collect under one SaveBar and are saved
 * together, and the simulator beside the list prices a sample disc with the
 * unsaved numbers so the effect is visible before it is live.
 */
export default function TradeRulesManager(_props: TradeRulesManagerProps) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();

  // Local drafts for inline percentage and active editing
  const [draftPercentages, setDraftPercentages] = useState<Record<string, number>>({});
  const [draftActive, setDraftActive] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [editingRule, setEditingRule] = useState<TradeRule | null>(null);
  const [ruleForm, setRuleForm] = useState<RuleForm>({
    category: "box_presence",
    key: "",
    label_ar: "",
    label_en: "",
    percent: 0,
    sort_order: 10,
    active: true,
  });

  // Simulator
  const [simBasePrice, setSimBasePrice] = useState<number>(50000);
  const [simSelections, setSimSelections] = useState<Record<string, string>>({});
  const [simPayout, setSimPayout] = useState<"offline_game" | "store_credit">("store_credit");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["trade-rules"],
    queryFn: async () => {
      const res = await fetch("/api/game-catalog?mode=rules");
      if (!res.ok) return { rules: [] as TradeRule[] };
      return (await res.json()) as { rules: TradeRule[] };
    },
  });

  const rules = useMemo(() => data?.rules ?? [], [data]);
  const grouped = useMemo(() => groupRulesByCategory(rules), [rules]);
  const categories = useMemo(() => orderedCategories(rules), [rules]);

  const hasChanges =
    Object.keys(draftPercentages).length > 0 || Object.keys(draftActive).length > 0;

  // Initialise the simulator's choices once the rules arrive.
  useEffect(() => {
    if (rules.length > 0 && Object.keys(simSelections).length === 0) {
      const defaults: Record<string, string> = {};
      for (const cat of categories) {
        const first = grouped[cat]?.[0];
        if (first) defaults[cat] = first.key;
      }
      setSimSelections(defaults);
    }
  }, [rules, categories, grouped, simSelections]);

  const percentOf = (rule: TradeRule) =>
    draftPercentages[rule.id] !== undefined ? draftPercentages[rule.id]! : Number(rule.percent);
  const activeOf = (rule: TradeRule) =>
    draftActive[rule.id] !== undefined ? draftActive[rule.id]! : isOn(rule);

  const simulatedQuote = useMemo(() => {
    const activeRules = rules.map((r) => {
      const dp = draftPercentages[r.id];
      const da = draftActive[r.id];
      return {
        ...r,
        percent: dp !== undefined ? dp : Number(r.percent),
        active: da !== undefined ? (da ? 1 : 0) : r.active,
      };
    });
    const calc = computeTradeValue(
      simBasePrice,
      { ...simSelections, payout_method: simPayout },
      activeRules,
    );
    const totalDiff = calc.final_iqd - calc.base_iqd;
    const totalPercent = calc.base_iqd > 0 ? Math.round((totalDiff / calc.base_iqd) * 100) : 0;
    return { lines: calc.lines, finalIqd: calc.final_iqd, totalPercent };
  }, [simBasePrice, simSelections, simPayout, rules, draftPercentages, draftActive]);

  const handlePercentChange = (ruleId: string, value: number) =>
    setDraftPercentages((prev) => ({ ...prev, [ruleId]: value }));
  const handleActiveChange = (ruleId: string, value: boolean) =>
    setDraftActive((prev) => ({ ...prev, [ruleId]: value }));

  const discard = () => {
    setDraftPercentages({});
    setDraftActive({});
    setSaveError(null);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const updatedRules = rules.map((r) => ({
        ...r,
        percent: draftPercentages[r.id] !== undefined ? draftPercentages[r.id] : Number(r.percent),
        active: draftActive[r.id] !== undefined ? (draftActive[r.id] ? 1 : 0) : r.active,
      }));
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk_save_rules", rules: updatedRules }),
      });
      if (!res.ok) throw new Error("Failed to save rules");
      setDraftPercentages({});
      setDraftActive({});
      await queryClient.invalidateQueries({ queryKey: ["trade-rules"] });
      toast.success("تم حفظ نسب المقايضة");
    } catch {
      setSaveError("تعذّر الحفظ. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  // Import rules from a template — always appended on top of existing rules
  const handleImportRules = async (result: ServiceParseResult<TradeRulesParseResultData>) => {
    const incoming = result?.data?.rules ?? [];
    if (incoming.length === 0) {
      toast.error("لا بنود صالحة في القالب");
      return;
    }
    const existingKeys = new Set(rules.map((r) => `${r.category}::${r.key}`));
    const toSave = incoming
      .filter((r) => !existingKeys.has(`${r.category}::${r.key}`))
      .map((r) => ({
        id: r.id,
        category: r.category,
        key: r.key,
        label_ar: r.label_ar,
        label_en: r.label_en || null,
        percent: r.percent,
        sort_order: r.sort_order,
        active: r.active ? 1 : 0,
      }));
    if (toSave.length === 0) {
      toast.info("كل البنود موجودة مسبقاً");
      setShowImportModal(false);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk_save_rules", rules: toSave }),
      });
      if (!res.ok) throw new Error("Import failed");
      await queryClient.invalidateQueries({ queryKey: ["trade-rules"] });
      toast.success(`تمت إضافة ${toSave.length} بند مقايضة جديد`);
      setShowImportModal(false);
    } catch {
      toast.error("تعذّر الاستيراد. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    const ok = await confirm({
      title: "استعادة النسب الافتراضية؟",
      description: "تُستبدل كل نسب وقواعد المقايضة بالقيم الافتراضية، وتضيع تعديلاتك عليها.",
      confirmLabel: "استعادة الافتراضي",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_rules_default" }),
      });
      if (!res.ok) throw new Error("Reset failed");
      setDraftPercentages({});
      setDraftActive({});
      await queryClient.invalidateQueries({ queryKey: ["trade-rules"] });
      toast.success("تمت استعادة النسب الافتراضية");
    } catch {
      toast.error("تعذّرت الاستعادة. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSingleRule = async () => {
    if (!ruleForm.category || !ruleForm.key || !ruleForm.label_ar) {
      toast.error("املأ الحقول المطلوبة");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_rule", ...ruleForm }),
      });
      if (!res.ok) throw new Error("Save rule failed");
      await queryClient.invalidateQueries({ queryKey: ["trade-rules"] });
      setIsModalOpen(false);
      toast.success("تم حفظ الخيار");
    } catch {
      toast.error("تعذّر حفظ الخيار. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (rule: TradeRule) => {
    const ok = await confirm({
      title: "حذف هذا الخيار؟",
      description: `«${rule.label_ar}» يُحذف نهائياً ولا يظهر في نموذج المقايضة.`,
      confirmLabel: "حذف",
    });
    if (!ok) return;
    try {
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_rule", id: rule.id }),
      });
      if (!res.ok) throw new Error("Delete failed");
      await queryClient.invalidateQueries({ queryKey: ["trade-rules"] });
      toast.success("تم حذف الخيار");
    } catch {
      toast.error("تعذّر الحذف. حاول مرة أخرى.");
    }
  };

  const openNewRuleModal = (category = "box_presence") => {
    setEditingRule(null);
    setRuleForm({
      category,
      key: "",
      label_ar: "",
      label_en: "",
      percent: 0,
      sort_order: (grouped[category]?.length || 0) + 1,
      active: true,
    });
    setIsModalOpen(true);
  };

  const openEditRuleModal = (rule: TradeRule) => {
    setEditingRule(rule);
    setRuleForm({
      id: rule.id,
      category: rule.category,
      key: rule.key,
      label_ar: rule.label_ar,
      label_en: rule.label_en || "",
      percent: percentOf(rule),
      sort_order: rule.sort_order,
      active: activeOf(rule),
    });
    setIsModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Section
        title="نسب التقييم"
        description="كم تُنقص أو تُضيف كل حالة (العلبة، الشريط، الملحقات، النسخة، طريقة الدفع) من سعر المقايضة."
        actions={
          <>
            <Button size="sm" variant="secondary" icon={Plus} onClick={() => openNewRuleModal()}>
              خيار جديد
            </Button>
            <OverflowMenu
              actions={[
                {
                  label: "استيراد من قالب",
                  icon: Sparkles,
                  onSelect: () => setShowImportModal(true),
                },
                {
                  label: "تحديث",
                  icon: RefreshCw,
                  onSelect: () => void queryClient.invalidateQueries({ queryKey: ["trade-rules"] }),
                },
                {
                  label: "استعادة الافتراضي",
                  icon: RotateCcw,
                  danger: true,
                  separated: true,
                  disabled: saving,
                  onSelect: () => void handleResetToDefault(),
                },
              ]}
            />
          </>
        }
      >
        {isError ? (
          <EmptyState
            title="تعذّر تحميل النسب"
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                إعادة المحاولة
              </Button>
            }
          />
        ) : rules.length === 0 ? (
          <Panel>
            <EmptyState
              compact
              title="لا خيارات بعد"
              description="أضف خياراً أو استعد النسب الافتراضية."
              action={
                <Button variant="secondary" icon={Plus} onClick={() => openNewRuleModal()}>
                  خيار جديد
                </Button>
              }
            />
          </Panel>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              {categories.map((cat) => {
                const catRules = rules.filter((r) => r.category === cat);
                return (
                  <Panel
                    key={cat}
                    flush
                    title={CATEGORY_LABEL_AR[cat] || cat}
                    actions={
                      <IconButton
                        icon={Plus}
                        label={`إضافة خيار إلى ${CATEGORY_LABEL_AR[cat] || cat}`}
                        onClick={() => openNewRuleModal(cat)}
                      />
                    }
                  >
                    <ul className="divide-y divide-border">
                      {catRules.map((rule) => {
                        const pct = percentOf(rule);
                        const active = activeOf(rule);
                        const drafted =
                          draftPercentages[rule.id] !== undefined ||
                          draftActive[rule.id] !== undefined;
                        return (
                          <li
                            key={rule.id}
                            className={cn(
                              "flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3",
                              drafted && "bg-[var(--adm-selected)]",
                            )}
                          >
                            <div className={cn("min-w-[160px] flex-1", !active && "opacity-55")}>
                              <p className="font-semibold">
                                {rule.label_ar}
                                {rule.label_en ? (
                                  <span className="ms-1.5 text-[13px] font-normal text-muted-foreground">
                                    {rule.label_en}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[12.5px] text-muted-foreground">
                                <span dir="ltr" className="font-mono">
                                  {rule.key}
                                </span>{" "}
                                · الترتيب {rule.sort_order}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <LtrInput
                                wrapperClassName="w-[104px] shrink-0"
                                aria-label={`نسبة ${rule.label_ar}`}
                                type="number"
                                step="1"
                                dir="ltr"
                                inputMode="numeric"
                                end="%"
                                value={pct}
                                onChange={(e) =>
                                  handlePercentChange(rule.id, Number(e.target.value) || 0)
                                }
                                className={cn(
                                  "text-center font-bold",
                                  pct > 0 && "text-[var(--adm-success-ink)]",
                                  pct < 0 && "text-[var(--adm-danger-ink)]",
                                )}
                              />
                              <Switch
                                checked={active}
                                onChange={(value) => handleActiveChange(rule.id, value)}
                                label={`تفعيل ${rule.label_ar}`}
                              />
                              <IconButton
                                icon={Pencil}
                                label="تعديل الخيار"
                                onClick={() => openEditRuleModal(rule)}
                              />
                              <IconButton
                                icon={Trash2}
                                label="حذف الخيار"
                                className="text-[var(--adm-danger-ink)]"
                                onClick={() => void handleDeleteRule(rule)}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                );
              })}
            </div>

            <div className="lg:col-span-4">
              <Panel
                title="محاكي الحساب"
                description="يحسب بالنسب الحالية، المحفوظة وغير المحفوظة."
                className="lg:sticky lg:top-4"
              >
                <div className="space-y-4">
                  <Field label="السعر الأساسي للعبة">
                    <LtrInput
                      type="number"
                      step="1000"
                      dir="ltr"
                      inputMode="numeric"
                      end="د.ع"
                      value={simBasePrice}
                      onChange={(e) => setSimBasePrice(Number(e.target.value) || 0)}
                    />
                  </Field>
                  {categories
                    .filter(
                      (cat) =>
                        cat !== "payout_method" &&
                        (cat !== "box_condition" || simSelections.box_presence !== "no_box"),
                    )
                    .map((cat) => {
                      const catRules = rules.filter((r) => r.category === cat && activeOf(r));
                      if (catRules.length === 0) return null;
                      return (
                        <Field key={cat} label={CATEGORY_LABEL_AR[cat] || cat}>
                          <SelectInput
                            value={simSelections[cat] || catRules[0]?.key}
                            onChange={(e) =>
                              setSimSelections((prev) => ({ ...prev, [cat]: e.target.value }))
                            }
                          >
                            {catRules.map((r) => (
                              <option key={r.key} value={r.key}>
                                {r.label_ar} ({signed(percentOf(r))})
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
                      );
                    })}
                  <Segmented<"store_credit" | "offline_game">
                    label="طريقة استلام المقابل"
                    value={simPayout}
                    onChange={setSimPayout}
                    block
                    options={[
                      { value: "store_credit", label: "رصيد محفظة" },
                      { value: "offline_game", label: "لعبة أوفلاين" },
                    ]}
                  />

                  <dl className="space-y-1.5 rounded-lg bg-muted p-3 text-[13.5px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">السعر الأساسي</dt>
                      <dd className="adm-num font-semibold tabular-nums">
                        {simBasePrice.toLocaleString("en-US")} د.ع
                      </dd>
                    </div>
                    {simulatedQuote.lines.map((ln, idx) => (
                      <div key={idx} className="flex justify-between gap-2 text-[13px]">
                        <dt className="min-w-0 truncate text-muted-foreground">
                          {ln.label} ({signed(ln.percent)})
                        </dt>
                        <dd
                          className={cn(
                            "adm-num shrink-0 font-semibold tabular-nums",
                            ln.amount_iqd > 0 && "text-[var(--adm-success-ink)]",
                            ln.amount_iqd < 0 && "text-[var(--adm-danger-ink)]",
                          )}
                        >
                          {ln.amount_iqd > 0 ? "+" : ""}
                          {ln.amount_iqd.toLocaleString("en-US")} د.ع
                        </dd>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2 border-t border-border pt-1.5">
                      <dt className="text-muted-foreground">إجمالي التعديل</dt>
                      <dd className="adm-num font-bold tabular-nums">
                        {signed(simulatedQuote.totalPercent)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
                      <dt className="font-bold">القيمة النهائية</dt>
                      <dd className="adm-num text-[17px] font-extrabold tabular-nums">
                        {simulatedQuote.finalIqd.toLocaleString("en-US")} د.ع
                      </dd>
                    </div>
                  </dl>
                </div>
              </Panel>
            </div>
          </div>
        )}
      </Section>

      <SaveBar
        dirty={hasChanges}
        saving={saving}
        error={saveError}
        onSave={() => void handleSaveAll()}
        onDiscard={discard}
        message="نسب لم تُحفظ"
      />

      <Sheet
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        title={editingRule ? "تعديل الخيار" : "خيار جديد"}
        description="يظهر للعميل في نموذج المقايضة ويعدّل السعر بنسبته."
        dismissible={!saving}
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsModalOpen(false)}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              block
              loading={saving}
              disabled={!ruleForm.key || !ruleForm.label_ar}
              onClick={() => void handleSaveSingleRule()}
            >
              حفظ الخيار
            </Button>
          </>
        }
      >
        <FormSection title="الخيار">
          <Field label="القسم" required>
            <SelectInput
              value={ruleForm.category}
              onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value })}
            >
              {Object.entries(CATEGORY_LABEL_AR).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="الاسم بالعربية" required>
            <TextInput
              value={ruleForm.label_ar}
              onChange={(e) => setRuleForm({ ...ruleForm, label_ar: e.target.value })}
              placeholder="مثلاً: حالة ممتازة مع الغلاف"
            />
          </Field>
          <Field label="الاسم بالإنجليزية">
            <TextInput
              dir="ltr"
              value={ruleForm.label_en}
              onChange={(e) => setRuleForm({ ...ruleForm, label_en: e.target.value })}
              placeholder="Mint with wrap"
            />
          </Field>
          <Field label="المفتاح" required hint="بالإنجليزية بلا مسافات، لا يتغير بعد الاستعمال.">
            <TextInput
              dir="ltr"
              className="font-mono"
              value={ruleForm.key}
              onChange={(e) => setRuleForm({ ...ruleForm, key: e.target.value })}
              placeholder="mint_condition"
            />
          </Field>
          <Field label="نسبة التعديل" hint="سالب يُنقص السعر، موجب يزيده.">
            <LtrInput
              type="number"
              dir="ltr"
              inputMode="numeric"
              end="%"
              value={ruleForm.percent}
              onChange={(e) => setRuleForm({ ...ruleForm, percent: Number(e.target.value) })}
            />
          </Field>
          <Field label="ترتيب العرض">
            <TextInput
              type="number"
              dir="ltr"
              inputMode="numeric"
              value={ruleForm.sort_order}
              onChange={(e) => setRuleForm({ ...ruleForm, sort_order: Number(e.target.value) })}
            />
          </Field>
          <Field label="مفعّل ويدخل في الحساب" inline>
            <Switch
              checked={ruleForm.active}
              onChange={(value) => setRuleForm({ ...ruleForm, active: value })}
            />
          </Field>
        </FormSection>
      </Sheet>

      {showImportModal ? (
        <ServiceImportModal
          type="trade_rules"
          onClose={() => setShowImportModal(false)}
          onImport={handleImportRules as any}
        />
      ) : null}
      {dialog}
    </div>
  );
}
