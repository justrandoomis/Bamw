import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import type { ProblemEntry } from "@/lib/content";
import { mergeProblems, problemTerms } from "@/lib/problems/merge";
import { CATEGORIES, type Problem, type ProblemImage } from "@/lib/problems/types";
import { ProblemBody } from "@/components/problem-solution/problem-section";
import { ImageLightbox } from "@/components/problem-solution/image-lightbox";
import { ImageSlotsEditor } from "../../ImageSlotsEditor";
import {
  Button,
  Field,
  IconButton,
  Segmented,
  SelectInput,
  Sheet,
  Switch,
  TextArea,
  TextInput,
  useConfirm,
} from "../../kit";

type Step = NonNullable<ProblemEntry["steps"]>[number];
type DraftStep = Step & { key: string };

export function ProblemSheet({
  entry,
  original,
  initialPosition,
  all,
  onClose,
  onApply,
  onRemove,
}: {
  entry: ProblemEntry;
  original?: Problem;
  initialPosition: number;
  all: Problem[];
  onClose: () => void;
  onApply: (problem: ProblemEntry, position: number) => void;
  onRemove: () => void;
}) {
  const [item, setItem] = useState(entry);
  const [steps, setSteps] = useState<DraftStep[]>(() =>
    (entry.steps?.length ? entry.steps : [{ title: "", description: "" }]).map((step, index) => ({
      ...step,
      key: String(index),
    })),
  );
  const [keywords, setKeywords] = useState(entry.keywords?.join("، ") ?? "");
  const [codes, setCodes] = useState(entry.errorCodes?.join(", ") ?? "");
  const [avoid, setAvoid] = useState(entry.avoid?.join("\n") ?? "");
  const [position, setPosition] = useState(Math.max(0, initialPosition));
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [zoom, setZoom] = useState<ProblemImage | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();
  const editor = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const isNew = initialPosition < 0;

  function update(patch: Partial<ProblemEntry>) {
    setDirty(true);
    setItem((current) => ({ ...current, ...patch }));
  }

  function changeStep(key: string, patch: Partial<Step>) {
    setDirty(true);
    setSteps((current) => current.map((step) => (step.key === key ? { ...step, ...patch } : step)));
  }

  function move(index: number, delta: number) {
    const next = [...steps];
    next.splice(index + delta, 0, ...next.splice(index, 1));
    setDirty(true);
    setSteps(next);
  }

  async function removeStep(step: DraftStep) {
    if (
      (step.title || step.description || step.images?.some((image) => image.url)) &&
      !(await confirm({ title: "حذف الخطوة وصورها؟", confirmLabel: "حذف الخطوة" }))
    )
      return;
    setDirty(true);
    setSteps((current) => current.filter((candidate) => candidate.key !== step.key));
  }

  const value: ProblemEntry = {
    ...item,
    title: item.title.trim(),
    description: item.description.trim(),
    keywords: problemTerms(keywords),
    errorCodes: problemTerms(codes),
    avoid: avoid
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    steps: steps.map(({ title, description, note, images }) => ({
      title: title.trim(),
      description: description.trim(),
      note,
      images,
    })),
  };

  function finish() {
    if (editor.current?.querySelector('[aria-busy="true"]'))
      return toast.error("انتظر حتى يكتمل رفع الصور.");
    const missing = steps.findIndex((step) => !step.title.trim());
    const images = [...(item.images ?? []), ...steps.flatMap((step) => step.images ?? [])];
    const issue = !value.title
      ? "أدخل عنوان المشكلة."
      : missing !== -1
        ? `أدخل عنوان الخطوة ${missing + 1} أو احذف الخطوة الفارغة.`
        : images.some((image) => image.url && !/^(?:\/(?!\/)|https?:\/\/)/i.test(image.url.trim()))
          ? "أكمل رابط الصورة أو أزله."
          : images.some((image) => image.url && !image.alt.trim())
            ? "أضف وصفاً لكل صورة مرفوعة."
            : "";
    if (issue) {
      setMode("edit");
      setError(issue);
      requestAnimationFrame(() => {
        const invalid = editor.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        if (invalid?.closest("details")) invalid.closest("details")!.open = true;
        invalid?.focus();
      });
      return;
    }
    onApply(value, position);
  }

  async function close() {
    if (
      !dirty ||
      (await confirm({
        title: "تجاهل التعديلات؟",
        description: "لن تُضاف تعديلاتك إلى قائمة الحلول.",
        confirmLabel: "تجاهل التعديلات",
      }))
    )
      onClose();
  }

  const problem = mode === "preview" ? mergeProblems(original ? [original] : [], [value])[0] : null;

  return (
    <Sheet
      open
      size="lg"
      title={isNew ? "مشكلة جديدة" : "تعديل المشكلة"}
      description="طبّق التعديل هنا، ثم احفظ التغييرات من قائمة الحلول."
      onOpenChange={(open) => {
        if (!open) void close();
      }}
      footer={
        <div className="w-full space-y-2">
          {error && (
            <p role="alert" className="text-sm text-[var(--adm-danger-ink)]">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            {!original && !isNew && (
              <IconButton
                icon={Trash2}
                label="حذف المشكلة"
                onClick={async () => {
                  if (await confirm({ title: "حذف هذه المشكلة؟", confirmLabel: "حذف المشكلة" }))
                    onRemove();
                }}
              />
            )}
            <Button variant="secondary" onClick={() => void close()}>
              إلغاء
            </Button>
            <Button block onClick={finish}>
              {isNew ? "إضافة الحل" : "تطبيق التعديل"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5" ref={first}>
        <Segmented<"edit" | "preview">
          label="عرض الحل"
          block
          value={mode}
          onChange={setMode}
          options={[
            { value: "edit", label: "التحرير" },
            { value: "preview", label: "معاينة الزبون" },
          ]}
        />
        {mode === "preview" && (
          <div className="space-y-4 [overflow-wrap:anywhere]">
            {problem ? (
              <>
                <h2 className="text-lg font-bold">{problem.title}</h2>
                <ProblemBody problem={problem} onOpenImage={setZoom} />
                <ImageLightbox image={zoom} onClose={() => setZoom(null)} />
              </>
            ) : (
              <p>أدخل عنوان المشكلة وخطوات حلّها لعرض المعاينة.</p>
            )}
          </div>
        )}
        <div
          ref={editor}
          hidden={mode === "preview"}
          className="space-y-5"
          onChange={() => {
            setDirty(true);
            setError("");
          }}
        >
          <Field
            label="عنوان المشكلة"
            required
            error={error && !item.title.trim() ? "العنوان مطلوب" : undefined}
          >
            <TextInput
              value={item.title}
              placeholder="مثلاً، لا يصلني رمز التحقق"
              onChange={(event) => update({ title: event.target.value })}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="التصنيف">
              <SelectInput
                value={item.category}
                onChange={(event) => update({ category: event.target.value })}
              >
                {CATEGORIES.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="رموز الخطأ" hint="افصل بينها بفاصلة.">
              <TextInput
                dir="ltr"
                value={codes}
                placeholder="2124-8006, 2810-1006"
                onChange={(event) => setCodes(event.target.value)}
              />
            </Field>
          </div>
          <ImageSlotsEditor
            quick
            folder="guides"
            label="صورة المشكلة"
            images={item.images}
            onChange={(images) => update({ images })}
          />
          <Field label="وصف ما يظهر للزبون">
            <TextArea
              rows={2}
              value={item.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </Field>
          <div className="space-y-3">
            <h3 className="font-extrabold">خطوات الحل</h3>
            {steps.map((step, index) => (
              <div key={step.key} className="space-y-3 rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-1">
                  <h4 className="text-sm font-bold">الخطوة {index + 1}</h4>
                  <div className="flex">
                    <IconButton
                      label="تقديم الخطوة"
                      icon={ArrowUp}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    />
                    <IconButton
                      label="تأخير الخطوة"
                      icon={ArrowDown}
                      disabled={index === steps.length - 1}
                      onClick={() => move(index, 1)}
                    />
                    <IconButton
                      label="حذف الخطوة"
                      icon={Trash2}
                      disabled={steps.length === 1}
                      onClick={() => void removeStep(step)}
                    />
                  </div>
                </div>
                <Field
                  label="عنوان الخطوة"
                  required
                  error={error && !step.title.trim() ? "العنوان مطلوب" : undefined}
                >
                  <TextInput
                    value={step.title}
                    onChange={(event) => changeStep(step.key, { title: event.target.value })}
                  />
                </Field>
                <Field label="التفاصيل">
                  <TextArea
                    rows={2}
                    value={step.description}
                    onChange={(event) => changeStep(step.key, { description: event.target.value })}
                  />
                </Field>
                <details className="space-y-2">
                  <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-bold">
                    صور الخطوة ({step.images?.filter((image) => image.url).length ?? 0}) وملاحظة
                    للزبون
                  </summary>
                  <ImageSlotsEditor
                    quick
                    folder="guides"
                    label="صور الخطوة"
                    images={step.images}
                    onChange={(images) => changeStep(step.key, { images })}
                  />
                  <Field label="ملاحظة تظهر مع الخطوة">
                    <TextInput
                      value={step.note ?? ""}
                      onChange={(event) => changeStep(step.key, { note: event.target.value })}
                    />
                  </Field>
                </details>
              </div>
            ))}
            <Button
              variant="secondary"
              icon={Plus}
              onClick={() => {
                setDirty(true);
                setSteps((current) => [
                  ...current,
                  { key: crypto.randomUUID(), title: "", description: "" },
                ]);
              }}
            >
              إضافة خطوة
            </Button>
          </div>
          <details className="space-y-4 border-y border-border py-2">
            <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-bold">
              سبب المشكلة والتنبيهات وكلمات البحث
            </summary>
            <Field label="سبب المشكلة">
              <TextArea
                rows={2}
                value={item.cause ?? ""}
                onChange={(event) => update({ cause: event.target.value })}
              />
            </Field>
            <Field label="ما لا يجب فعله" hint="كل تنبيه في سطر مستقل.">
              <TextArea rows={3} value={avoid} onChange={(event) => setAvoid(event.target.value)} />
            </Field>
            <Field label="متى يتواصل الزبون مع الفريق؟">
              <TextArea
                rows={2}
                value={item.contactAdminWhen ?? ""}
                onChange={(event) => update({ contactAdminWhen: event.target.value })}
              />
            </Field>
            <Field label="كلمات البحث" hint="افصل بين العبارات بفاصلة.">
              <TextInput value={keywords} onChange={(event) => setKeywords(event.target.value)} />
            </Field>
          </details>
          <Field
            label="الترتيب في القائمة"
            hint="يظهر الحل قبل العناصر ذات الأرقام الأكبر بعد الحفظ."
          >
            <SelectInput
              value={position}
              onChange={(event) => setPosition(Number(event.target.value))}
            >
              {Array.from({ length: all.length + Number(isNew) }, (_, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="ضمن المشاكل الشائعة" inline>
            <Switch checked={!!item.featured} onChange={(featured) => update({ featured })} />
          </Field>
          <Field label="إظهار الحل في صفحة المشاكل" inline>
            <Switch
              checked={item.published !== false}
              onChange={(published) => update({ published })}
            />
          </Field>
        </div>
      </div>
      {dialog}
    </Sheet>
  );
}
