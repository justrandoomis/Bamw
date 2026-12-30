import { OrderControls, PublishRow } from "./OrderControls";
import { shippedGuides } from "@/lib/siteGuides";
import { serviceSearch } from "@/lib/service-search";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import type { GuideItem, GuideStep } from "@/lib/content";
import type { ServiceParseResult } from "@/lib/servicesImport";

import {
  Button,
  DataList,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  Sheet,
  Tabs,
  tabPanelId,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
} from "../../kit";
import { ImageSlotsEditor } from "../../ImageSlotsEditor";
import { ImageUploadField } from "../../ImageUploadField";
import ServiceImportModal from "../ServiceImportModal";
import { ItemSheetFooter, ListActions } from "./editorParts";
import { plural } from "./editorText";

interface GuidesEditorProps {
  guides: GuideItem[];
  onChange: (guides: GuideItem[]) => void;
}

const builtIn = new Set(shippedGuides().map((g) => g.id));
const stepsLabel = (n: number) =>
  plural(n, { zero: "بلا خطوات", one: "خطوة واحدة", two: "خطوتان", few: "خطوات", many: "خطوة" });

/**
 * The account guides: a list of guides; one guide opens in a sheet with its
 * details on one tab and its steps — text, pictures, note, warning — on the
 * other. Every step's picture slots are reachable from here.
 */
export function GuidesEditor({ guides, onChange }: GuidesEditorProps) {
  const [showImportModal, setShowImportModal] = useState(false);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [tab, setTab] = useState<"details" | "steps">("details");
  const { confirm, dialog } = useConfirm();

  const addGuide = () => {
    const newId = "guide_" + Date.now().toString(36);
    const newGuide: GuideItem = {
      id: newId,
      slug: "guide-" + Date.now(),
      title_ar: "",
      category: "الحسابات والألعاب الرقمية",
      description_ar: "",
      estimated_time: "3 دقائق",
      difficulty: "سهل جداً",
      sort_order: (guides?.length || 0) + 1,
      published: true,
      steps: [
        {
          id: "step_1",
          title_ar: "",
          description_ar: "",
          sort_order: 1,
        },
      ],
    };
    onChange([...(guides || []), newGuide]);
    setNewId(newId);
    setTab("details");
    setOpenId(newId);
  };

  const updateGuide = (id: string, patch: Partial<GuideItem>) => {
    onChange(guides.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };

  const removeGuide = (id: string) => {
    onChange(guides.filter((g) => g.id !== id));
  };

  const addStep = (guideId: string) => {
    const guide = guides.find((g) => g.id === guideId);
    if (!guide) return;
    const newStep: GuideStep = {
      id: "step_" + Date.now().toString(36),
      title_ar: "",
      description_ar: "",
      sort_order: Math.max(0, ...(guide.steps ?? []).map((step) => step.sort_order || 0)) + 1,
    };
    updateGuide(guideId, { steps: [...(guide.steps || []), newStep] });
    setActiveStep(newStep.id);
  };

  const updateStep = (guideId: string, stepId: string, patch: Partial<GuideStep>) => {
    const guide = guides.find((g) => g.id === guideId);
    if (!guide) return;
    const updatedSteps = (guide.steps || []).map((s) => (s.id === stepId ? { ...s, ...patch } : s));
    updateGuide(guideId, { steps: updatedSteps });
  };

  const removeStep = (guideId: string, stepId: string) => {
    const guide = guides.find((g) => g.id === guideId);
    if (!guide) return;
    updateGuide(guideId, {
      steps: (guide.steps || [])
        .filter((s) => s.id !== stepId)
        .map((step, index) => ({ ...step, sort_order: index + 1 })),
    });
  };

  const handleImportResult = (result: ServiceParseResult<GuideItem[]>) => {
    if (result.data && Array.isArray(result.data)) {
      onChange(
        [
          ...guides,
          ...result.data.filter((g) => !guides.some((existing) => existing.id === g.id)),
        ].map((g, i) => ({ ...g, sort_order: i + 1 })),
      );
    }
  };

  const rows = useMemo(() => {
    const matches = serviceSearch(search);
    return guides.filter((g) =>
      matches(g.title_ar, g.category, g.slug, ...(g.steps ?? []).map((step) => step.title_ar)),
    );
  }, [guides, search]);

  const guide = guides.find((g) => g.id === openId) ?? null;

  const closeSheet = () => {
    if (guide && guide.id === newId && !guide.title_ar?.trim()) {
      const untouched = (guide.steps || []).every(
        (s) => !s.title_ar?.trim() && !s.description_ar?.trim() && !(s.images ?? []).length,
      );
      if (untouched) removeGuide(guide.id);
    }
    setOpenId(null);
    setNewId(null);
  };

  const deleteGuide = async () => {
    if (!guide) return;
    const ok = await confirm({
      title: `حذف دليل «${guide.title_ar || "بلا عنوان"}»؟`,
      description: `يُحذف مع ${stepsLabel(guide.steps?.length || 0)} وصورها من الصفحة عند الحفظ.`,
      confirmLabel: "حذف الدليل",
    });
    if (!ok) return;
    removeGuide(guide.id);
    setOpenId(null);
    setNewId(null);
  };

  const deleteStep = async (step: GuideStep, index: number) => {
    if (!guide) return;
    const empty =
      !step.title_ar?.trim() && !step.description_ar?.trim() && !(step.images ?? []).length;
    if (!empty) {
      const ok = await confirm({
        title: `حذف الخطوة ${index + 1}؟`,
        description: step.title_ar || undefined,
        confirmLabel: "حذف الخطوة",
      });
      if (!ok) return;
    }
    removeStep(guide.id, step.id);
  };

  const missingPictures = (g: GuideItem) =>
    (g.steps || []).reduce((n, s) => n + (s.images ?? []).filter((img) => !img.url).length, 0);

  return (
    <div className="space-y-3">
      <ListActions
        phone
        addLabel="دليل جديد"
        onAdd={addGuide}
        onImport={() => setShowImportModal(true)}
      />
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: "ابحث في الأدلة" }}
        actions={
          <ListActions
            addLabel="دليل جديد"
            onAdd={addGuide}
            onImport={() => setShowImportModal(true)}
          />
        }
      />

      <DataList<GuideItem>
        label="الأدلة"
        rows={rows}
        rowKey={(g) => g.id}
        onRowClick={(g) => {
          setTab("details");
          setOpenId(g.id);
        }}
        activeKey={openId}
        columns={[
          {
            key: "title",
            header: "الدليل",
            cell: (g) => (
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {g.published === false ? "مخفي · " : ""}
                  {g.title_ar || "دليل بلا عنوان"}
                </p>
                <p className="truncate text-[13px] text-muted-foreground">{g.category || "عام"}</p>
              </div>
            ),
          },
          {
            key: "steps",
            header: "الخطوات",
            width: "w-[120px]",
            cell: (g) => stepsLabel(g.steps?.length || 0),
          },
          {
            key: "missing",
            header: "صور ناقصة",
            width: "w-[110px]",
            numeric: true,
            hideBelow: "lg",
            cell: (g) => missingPictures(g) || "—",
          },
          {
            key: "time",
            header: "المدة",
            width: "w-[110px]",
            hideBelow: "lg",
            cell: (g) => g.estimated_time || "—",
          },
        ]}
        card={(g) => {
          const missing = missingPictures(g);
          return {
            title: g.title_ar || "دليل بلا عنوان",
            subtitle: (g.published === false ? "مخفي · " : "") + (g.category || "عام"),
            meta: [
              stepsLabel(g.steps?.length || 0),
              g.estimated_time,
              missing ? `${missing} صور ناقصة` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        }}
        empty={
          guides.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="لا أدلة بعد"
              description="أنشئ دليلاً مصوراً خطوة بخطوة."
              action={
                <Button variant="secondary" icon={Plus} onClick={addGuide}>
                  دليل جديد
                </Button>
              }
              compact
            />
          ) : (
            <EmptyState title="لا أدلة تطابق البحث" compact />
          )
        }
      />

      <Sheet
        open={guide !== null}
        onOpenChange={(v) => (!v ? closeSheet() : undefined)}
        title={guide && guide.id === newId ? "دليل جديد" : guide?.title_ar || "دليل بلا عنوان"}
        description="يظهر في صفحة إرشادات الحساب."
        size="xl"
        footer={
          <ItemSheetFooter
            onDone={closeSheet}
            onDelete={guide && builtIn.has(guide.id) ? undefined : () => void deleteGuide()}
            deleteLabel="حذف الدليل"
          />
        }
      >
        {guide ? (
          <div className="space-y-4">
            <PublishRow
              rows={guides}
              item={guide}
              label="الدليل"
              onChange={onChange}
              onPublish={(published) => updateGuide(guide.id, { published })}
            />
            <Tabs<"details" | "steps">
              label="أجزاء الدليل"
              idPrefix="guide"
              value={tab}
              onChange={setTab}
              tabs={[
                { value: "details", label: "التفاصيل" },
                { value: "steps", label: "الخطوات", count: guide.steps?.length || 0 },
              ]}
            />

            {tab === "details" ? (
              <div role="tabpanel" id={tabPanelId("guide", "details")}>
                <FormSection title="الأساسيات">
                  <Field label="عنوان الدليل" required>
                    <TextInput
                      value={guide.title_ar || ""}
                      onChange={(e) => updateGuide(guide.id, { title_ar: e.target.value })}
                    />
                  </Field>
                  <Field label="التصنيف">
                    <TextInput
                      value={guide.category || ""}
                      onChange={(e) => updateGuide(guide.id, { category: e.target.value })}
                    />
                  </Field>
                  <Field label="المقدمة">
                    <TextArea
                      rows={3}
                      value={guide.description_ar || ""}
                      onChange={(e) => updateGuide(guide.id, { description_ar: e.target.value })}
                    />
                  </Field>
                </FormSection>
                <FormSection title="تنبيهات قبل البدء">
                  <Field label="ملاحظة">
                    <TextArea
                      rows={2}
                      value={guide.note_ar || ""}
                      onChange={(e) => updateGuide(guide.id, { note_ar: e.target.value })}
                    />
                  </Field>
                  <Field label="تحذير">
                    <TextArea
                      rows={2}
                      value={guide.warning_ar || ""}
                      onChange={(e) => updateGuide(guide.id, { warning_ar: e.target.value })}
                    />
                  </Field>
                </FormSection>
                <FormSection title="التفاصيل">
                  <Field label="الرابط (Slug)" hint="يظهر في آخر رابط الدليل: /account_guides#…">
                    <TextInput
                      dir="ltr"
                      value={guide.slug || ""}
                      onChange={(e) => updateGuide(guide.id, { slug: e.target.value })}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="الوقت المتوقع">
                      <TextInput
                        value={guide.estimated_time || ""}
                        onChange={(e) => updateGuide(guide.id, { estimated_time: e.target.value })}
                        placeholder="3 دقائق"
                      />
                    </Field>
                    <Field label="الصعوبة">
                      <TextInput
                        value={guide.difficulty || ""}
                        onChange={(e) => updateGuide(guide.id, { difficulty: e.target.value })}
                        placeholder="سهل جداً"
                      />
                    </Field>
                  </div>
                </FormSection>
                <FormSection title="صورة الغلاف">
                  <ImageUploadField
                    label="صورة الغلاف"
                    value={guide.cover_image || ""}
                    onChange={(url) => updateGuide(guide.id, { cover_image: url })}
                    folder="guides"
                    aspect="banner"
                    helperText="تظهر في أعلى الدليل."
                  />
                </FormSection>
              </div>
            ) : (
              <div role="tabpanel" id={tabPanelId("guide", "steps")} className="space-y-3">
                {(guide.steps || []).length === 0 ? (
                  <EmptyState title="لا خطوات بعد" compact />
                ) : null}
                {(guide.steps || []).map((step, sIdx) => (
                  <details
                    key={step.id || sIdx}
                    className="rounded-xl border border-border bg-card p-3"
                    open={step.id === activeStep}
                    onToggle={(e) => {
                      if (e.currentTarget.open) setActiveStep(step.id);
                      else setActiveStep((current) => (current === step.id ? null : current));
                    }}
                  >
                    <summary className="cursor-pointer py-2 text-sm font-bold leading-6">
                      {sIdx + 1}. {step.title_ar || "خطوة جديدة"}
                    </summary>
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <OrderControls
                          rows={guide.steps}
                          item={step}
                          label={"الخطوة " + (sIdx + 1)}
                          onChange={(steps) => updateGuide(guide.id, { steps })}
                        />
                        <IconButton
                          icon={Trash2}
                          label={"حذف الخطوة " + (sIdx + 1)}
                          onClick={() => void deleteStep(step, sIdx)}
                        />
                      </div>
                      <Field label="عنوان الخطوة">
                        <TextInput
                          value={step.title_ar || ""}
                          onChange={(e) =>
                            updateStep(guide.id, step.id, { title_ar: e.target.value })
                          }
                          placeholder="مثال: إضافة مستخدم جديد"
                        />
                      </Field>
                      <Field label="الشرح">
                        <TextArea
                          rows={3}
                          value={step.description_ar || ""}
                          onChange={(e) =>
                            updateStep(guide.id, step.id, { description_ar: e.target.value })
                          }
                        />
                      </Field>
                      {/*
                        Slots, not one field.

                        A step often needs two pictures — the button to
                        press and the dialog it opens — and one field
                        could hold neither with a caption nor an alt
                        text. Each slot also carries a note saying
                        which screenshot belongs there, which is what
                        makes fifty-six of them fillable at all.
                      */}
                      <ImageSlotsEditor
                        images={step.images}
                        onChange={(images) => updateStep(guide.id, step.id, { images })}
                        folder="guides"
                        label="صور الخطوة"
                      />
                      <div className="grid gap-3 md:grid-cols-2">
                        <Field label="ملاحظة" hint="اختياري.">
                          <TextInput
                            value={step.note_ar || ""}
                            onChange={(e) =>
                              updateStep(guide.id, step.id, { note_ar: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="تنبيه" hint="اختياري. يظهر بلون التحذير.">
                          <TextInput
                            value={step.warning_ar || ""}
                            onChange={(e) =>
                              updateStep(guide.id, step.id, { warning_ar: e.target.value })
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  </details>
                ))}
                <Button variant="secondary" block icon={Plus} onClick={() => addStep(guide.id)}>
                  خطوة جديدة
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </Sheet>

      {showImportModal && (
        <ServiceImportModal
          type="registration_guides"
          onClose={() => setShowImportModal(false)}
          onImport={handleImportResult}
        />
      )}
      {dialog}
    </div>
  );
}
