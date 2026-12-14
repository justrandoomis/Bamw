/**
 * ServiceImportModal.tsx
 *
 * Universal template import for the store's service pages — paste (or load)
 * a key=value template, check it, look at what it will add, then apply it to
 * the editor that opened it. Nothing is saved here: the editor's own SaveBar
 * does that.
 *
 *   troubleshooting · registration_guides · faq · purchase_policy · contact · trade_rules
 */

import { Clipboard, Download, FileUp, Sparkles } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import {
  getTemplateForSection,
  parseServiceTemplate,
  type ServiceParseResult,
  type ServiceSectionType,
} from "@/lib/servicesImport";

import { Button, Sheet, StatusBadge, Tabs, tabPanelId, TONE_CLASS } from "../kit";

interface ServiceImportModalProps {
  type: ServiceSectionType;
  onClose: () => void;
  onImport: (parsedResult: ServiceParseResult) => void;
}

const SECTION_CONFIG: Record<
  ServiceSectionType,
  { title: string; description: string; fileName: string }
> = {
  troubleshooting: {
    title: "استيراد حلول المشاكل",
    description: "المشاكل ورموز الأخطاء وخطوات الحل، للمساعد الآلي وصفحة الدعم.",
    fileName: "troubleshooting-template.txt",
  },
  registration_guides: {
    title: "استيراد أدلة الحساب",
    description: "أدلة التفعيل والتحميل بخطواتها وملاحظاتها وتنبيهاتها.",
    fileName: "registration-guides-template.txt",
  },
  faq: {
    title: "استيراد الأسئلة الشائعة",
    description: "أقسام الأسئلة، والأسئلة بأجوبتها وكلماتها للبحث.",
    fileName: "faq-template.txt",
  },
  purchase_policy: {
    title: "استيراد سياسة",
    description: "رأس السياسة وبنودها. البنود الجديدة تُضاف بعد الموجودة.",
    fileName: "purchase-policy-template.txt",
  },
  contact: {
    title: "استيراد قنوات التواصل",
    description: "واتساب، تيليجرام، الهاتف، البريد، أوقات العمل وخدمات صفحة الدعم.",
    fileName: "contact-template.txt",
  },
  trade_rules: {
    title: "استيراد قواعد المقايضة",
    description: "أقسام التقييم وبنودها (العلبة، حالة الشريحة، الملحقات، التسليم) ونسبها.",
    fileName: "trade-rules-template.txt",
  },
};

export default function ServiceImportModal({ type, onClose, onImport }: ServiceImportModalProps) {
  const config = SECTION_CONFIG[type];
  const templateSample = useMemo(() => getTemplateForSection(type), [type]);
  const fileRef = useRef<HTMLInputElement>(null);

  const [inputText, setInputText] = useState("");
  const [result, setResult] = useState<ServiceParseResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [activeTab, setActiveTab] = useState<"input" | "preview">("input");

  const errors = result?.issues.filter((i) => i.severity === "error") ?? [];
  const warnings = result?.issues.filter((i) => i.severity === "warning") ?? [];

  const handleLoadSample = () => {
    setInputText(templateSample);
    setResult(null);
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(templateSample);
      toast.success("نُسخ القالب");
    } catch {
      toast.error("تعذّر نسخ القالب");
    }
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([templateSample], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = config.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setInputText(String(e.target?.result ?? ""));
      setResult(null);
      toast.success(`قُرئ الملف: ${file.name}`);
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleValidate = () => {
    if (!inputText.trim()) {
      toast.error("الصق نص القالب أولاً");
      return;
    }
    setIsValidating(true);
    // A short delay so the button shows it is working before a long parse.
    setTimeout(() => {
      try {
        const parsed = parseServiceTemplate(type, inputText);
        setResult(parsed);
        const hasErrors = parsed.issues.some((i) => i.severity === "error");
        if (parsed.success && !hasErrors) {
          setActiveTab("preview");
        } else if (hasErrors) {
          toast.error("في القالب أخطاء، راجعها تحت النص.");
        } else {
          setActiveTab("preview");
        }
      } catch (err: any) {
        toast.error(`تعذّر فحص القالب: ${err.message}`);
      } finally {
        setIsValidating(false);
      }
    }, 50);
  };

  const handleApply = () => {
    if (!result || !result.success) {
      toast.error("افحص القالب وصحّح أخطاءه أولاً");
      return;
    }
    onImport(result);
    toast.success("أُضيفت البيانات. راجعها ثم احفظ.");
    onClose();
  };

  const itemCount = result ? result.stats.totalItems || result.stats.totalSectionsOrSteps : 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => (!open ? onClose() : undefined)}
      title={config.title}
      description={config.description}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            variant="secondary"
            loading={isValidating}
            disabled={!inputText.trim()}
            onClick={handleValidate}
          >
            فحص
          </Button>
          <Button
            variant="primary"
            block
            disabled={!result || errors.length > 0}
            onClick={handleApply}
          >
            استيراد
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {result ? (
          <Tabs<"input" | "preview">
            label="الاستيراد"
            idPrefix="import"
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { value: "input", label: "النص" },
              { value: "preview", label: "المعاينة", count: itemCount },
            ]}
          />
        ) : null}

        {activeTab === "input" || !result ? (
          <div role="tabpanel" id={tabPanelId("import", "input")} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={Sparkles} onClick={handleLoadSample}>
                نموذج جاهز
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={Clipboard}
                onClick={() => void handleCopyTemplate()}
              >
                نسخ القالب
              </Button>
              <Button variant="ghost" size="sm" icon={Download} onClick={handleDownloadTemplate}>
                تنزيل ملف
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={FileUp}
                onClick={() => fileRef.current?.click()}
              >
                رفع ملف
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.json"
                onChange={handleFileUpload}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
              />
            </div>

            <div>
              <textarea
                value={inputText}
                onChange={(e) => {
                  setInputText(e.target.value);
                  if (result) setResult(null);
                }}
                aria-label="نص القالب"
                placeholder="الصق نص القالب (key=value) أو اختر «نموذج جاهز»."
                spellCheck={false}
                dir="auto"
                rows={12}
                className="block w-full resize-y rounded-lg border border-border bg-muted p-3 font-mono text-[13px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                style={{ tabSize: 2 }}
              />
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">
                <span className="adm-num">{inputText.length}</span> حرف ·{" "}
                <span className="adm-num">{inputText ? inputText.split("\n").length : 0}</span> سطر
              </p>
            </div>

            {result ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                  {errors.length === 0 ? (
                    <StatusBadge tone="success">سليم وجاهز</StatusBadge>
                  ) : (
                    <StatusBadge tone="danger">{errors.length} أخطاء</StatusBadge>
                  )}
                  <span className="text-muted-foreground">
                    العناصر <b className="adm-num text-foreground">{result.stats.totalItems}</b> ·
                    الحقول{" "}
                    <b className="adm-num text-foreground">{result.stats.totalFieldsDetected}</b> ·
                    الخطوات والبنود{" "}
                    <b className="adm-num text-foreground">{result.stats.totalSectionsOrSteps}</b>
                  </span>
                </div>
                <IssueList
                  tone="danger"
                  title="أخطاء تمنع الاستيراد"
                  issues={errors as { field: string; messageAr: string }[]}
                />
                <IssueList
                  tone="warning"
                  title="تنبيهات لا تمنع الاستيراد"
                  issues={warnings as { field: string; messageAr: string }[]}
                />
              </div>
            ) : null}
          </div>
        ) : (
          <div role="tabpanel" id={tabPanelId("import", "preview")} className="space-y-3">
            <ImportPreview type={type} data={result.data} />
          </div>
        )}
      </div>
    </Sheet>
  );
}

function IssueList({
  tone,
  title,
  issues,
}: {
  tone: "danger" | "warning";
  title: string;
  issues: { field: string; messageAr: string }[];
}) {
  if (issues.length === 0) return null;
  return (
    <div className={cn("rounded-lg p-3", TONE_CLASS[tone])}>
      <p className="text-[13.5px] font-bold">{title}</p>
      <ul className="mt-1.5 list-disc space-y-1 ps-5 text-[13px]">
        {issues.map((issue, idx) => (
          <li key={idx}>
            <span dir="ltr" className="font-mono font-bold">
              {issue.field}
            </span>
            : {issue.messageAr}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the template will add, drawn plainly — one card per item. */
function ImportPreview({ type, data }: { type: ServiceSectionType; data: any }) {
  const card = "rounded-xl border border-border bg-card p-3.5 space-y-2";
  const meta = "text-[13px] leading-relaxed text-muted-foreground";

  if (type === "troubleshooting" && Array.isArray(data)) {
    return (
      <>
        {data.map((prob: any, idx: number) => (
          <div key={prob.id || idx} className={card}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] text-muted-foreground">
                  {prob.category || "مشاكل عامة"}
                </p>
                <p className="font-bold">{prob.title}</p>
              </div>
              {prob.errorCodes ? (
                <span dir="ltr" className="shrink-0 font-mono text-[12.5px] text-muted-foreground">
                  {prob.errorCodes}
                </span>
              ) : null}
            </div>
            {prob.description ? <p className={meta}>{prob.description}</p> : null}
            {prob.steps?.length ? (
              <ol className="list-decimal space-y-0.5 ps-5 text-[13px] text-muted-foreground">
                {prob.steps.map((st: string, sIdx: number) => (
                  <li key={sIdx}>{st}</li>
                ))}
              </ol>
            ) : null}
          </div>
        ))}
      </>
    );
  }

  if (type === "registration_guides" && Array.isArray(data)) {
    return (
      <>
        {data.map((guide: any, idx: number) => (
          <div key={guide.id || idx} className={card}>
            <p className="text-[12.5px] text-muted-foreground">
              {[guide.category, guide.estimated_time, guide.difficulty].filter(Boolean).join(" · ")}
            </p>
            <p className="font-bold">{guide.title_ar}</p>
            {guide.description_ar ? <p className={meta}>{guide.description_ar}</p> : null}
            {guide.steps?.length ? (
              <ol className="list-decimal space-y-1 ps-5 text-[13px]">
                {guide.steps.map((st: any, sIdx: number) => (
                  <li key={st.id || sIdx}>
                    <span className="font-semibold">{st.title_ar}</span>
                    {st.description_ar ? (
                      <span className="text-muted-foreground"> — {st.description_ar}</span>
                    ) : null}
                    {st.warning_ar ? (
                      <span className="mt-0.5 block text-[var(--adm-warning-ink)]">
                        تنبيه: {st.warning_ar}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ))}
      </>
    );
  }

  if (type === "faq") {
    return (
      <>
        {data?.categories?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {data.categories.map((cat: any) => (
              <StatusBadge key={cat.id} tone="neutral">
                {cat.name_ar}
              </StatusBadge>
            ))}
          </div>
        ) : null}
        {data?.faqs?.map((f: any, idx: number) => (
          <div key={f.id || idx} className={card}>
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold">{f.question_ar}</p>
              {f.featured ? <StatusBadge tone="brand">مميز</StatusBadge> : null}
            </div>
            <p className={meta}>{f.answer_ar}</p>
          </div>
        ))}
      </>
    );
  }

  if (type === "purchase_policy") {
    return (
      <>
        <div className={card}>
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold">{data?.title_ar}</p>
            {data?.version ? (
              <span dir="ltr" className="shrink-0 font-mono text-[12.5px] text-muted-foreground">
                {data.version} {data.effective_date ? `(${data.effective_date})` : ""}
              </span>
            ) : null}
          </div>
          {data?.subtitle_ar ? <p className={meta}>{data.subtitle_ar}</p> : null}
          {data?.important_notices ? (
            <p className={cn("rounded-lg p-2.5 text-[13px]", TONE_CLASS.warning)}>
              {data.important_notices}
            </p>
          ) : null}
        </div>
        {data?.sections?.map((sec: any, idx: number) => (
          <div key={sec.id || idx} className={card}>
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold">{sec.title_ar}</p>
              {sec.highlight ? <StatusBadge tone="brand">مهم</StatusBadge> : null}
            </div>
            <p className={cn(meta, "whitespace-pre-line")}>{sec.body_ar}</p>
          </div>
        ))}
      </>
    );
  }

  if (type === "contact") {
    return (
      <>
        <div className={card}>
          <p className="font-bold">{data?.hero_title_ar}</p>
          {data?.hero_subtitle_ar ? <p className={meta}>{data.hero_subtitle_ar}</p> : null}
          <p className={meta}>
            {[data?.working_hours_ar, data?.status_message_ar].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {data?.channels?.map((ch: any, idx: number) => (
            <div key={ch.id || idx} className={card}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold">{ch.label_ar}</p>
                <StatusBadge tone="neutral">{ch.type}</StatusBadge>
              </div>
              <p
                dir="ltr"
                className="break-all text-end font-mono text-[13px] text-muted-foreground"
              >
                {ch.value}
              </p>
              {ch.availability ? <p className={meta}>{ch.availability}</p> : null}
            </div>
          ))}
        </div>
        {data?.services?.length ? (
          <div className="space-y-2">
            <p className="text-[13.5px] font-bold">خدمات الدعم ({data.services.length})</p>
            {data.services.map((sv: any, idx: number) => (
              <div key={sv.id || idx} className={card}>
                <p className="font-semibold">{sv.title_ar}</p>
                <p className={meta}>{sv.description_ar}</p>
              </div>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <p className="text-[13.5px] text-muted-foreground">
      القالب سليم. اضغط «استيراد» لإضافته إلى المحرر.
    </p>
  );
}
