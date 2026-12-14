/**
 * Schema-driven import dialog for the hardware / amiibo / accessory sections.
 *
 * Deliberately mirrors the Nintendo Switch Games importer's flow — paste or
 * upload, validate, review, import into the form — but takes the schema as a
 * prop instead of hard-coding one, so all three sections (and any future one)
 * share a single implementation. Every string goes through `t()`.
 */

import { downloadTemplateFile } from "@/lib/downloadTemplate";
import { Clipboard, Download, FileUp, Play } from "lucide-react";
import React, { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTranslation } from "@/i18n";
import { countSchemaFields } from "@/lib/productImport/generator";
import { parseProductImport } from "@/lib/productImport/parser";
import { buildQualityReport, type QualityReport } from "@/lib/productImport/quality";
import type { ParseResult, ProductSchema } from "@/lib/productImport/types";

import {
  Button,
  Count,
  Panel,
  Segmented,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  TextArea,
} from "./kit";
import { Notice, ProgressBar, Steps } from "./catalog/parts";

interface Props {
  schema: ProductSchema;
  onClose: () => void;
  onImport: (result: ParseResult) => void;
}

export default function ProductImportModal({ schema, onClose, onImport }: Props) {
  const { t } = useTranslation();
  const [inputText, setInputText] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [view, setView] = useState<"status" | "preview">("status");

  const totalFields = useMemo(() => countSchemaFields(schema), [schema]);
  /*
    "Imported successfully" was never the whole truth: a file with the name
    filled in and nothing else parses exactly as cleanly as a researched one.
    This is what the admin sees before saving, so a thin product is caught here
    rather than on the storefront.
  */
  const quality = useMemo(
    () => (result ? buildQualityReport(result.data, schema) : null),
    [result, schema],
  );
  const errors = result?.errors.filter((e) => e.severity === "error") ?? [];
  const warnings = result?.errors.filter((e) => e.severity === "warning") ?? [];

  const handleValidate = () => {
    if (!inputText.trim()) {
      toast.error(t("admin.import.emptyInput"));
      return;
    }
    setIsValidating(true);
    // Yield a frame so the spinner paints before parsing a large file.
    setTimeout(() => {
      try {
        const parsed = parseProductImport(inputText, schema);
        setResult(parsed);
        const blocking = parsed.errors.filter((e) => e.severity === "error");
        if (blocking.length === 0) {
          toast.success(t("admin.import.allValid"));
          setView("preview");
        } else {
          toast.error(t("admin.import.failed"));
          setView("status");
        }
      } catch (error) {
        toast.error(`${t("admin.import.parseError")}: ${(error as Error).message}`);
      } finally {
        setIsValidating(false);
      }
    }, 50);
  };

  const handleDirectImport = () => {
    if (!inputText.trim()) {
      toast.error(t("admin.import.emptyInput"));
      return;
    }
    try {
      const parsed = result || parseProductImport(inputText, schema);
      setResult(parsed);
      const blocking = parsed.errors.filter((e) => e.severity === "error");
      if (blocking.length > 0) {
        toast.error(t("admin.import.failed"));
        setView("status");
        return;
      }
      onImport(parsed);
    } catch (error) {
      toast.error(`${t("admin.import.parseError")}: ${(error as Error).message}`);
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setInputText(String(e.target?.result ?? ""));
      toast.success(`${t("admin.import.fileLoaded")}: ${file.name}`);
    };
    reader.readAsText(file);
  };

  const stats = result?.stats;
  const statCards: { label: string; value: number }[] = stats
    ? [
        { label: t("admin.import.detectedFields"), value: stats.fields },
        { label: t("admin.import.specGroups"), value: stats.specGroups },
        { label: t("admin.import.specs"), value: stats.specs },
        { label: t("admin.import.mediaCount"), value: stats.media },
        { label: t("admin.import.videosCount"), value: stats.videos },
        { label: t("admin.import.optionsCount"), value: stats.options },
        { label: t("admin.import.variantsCount"), value: stats.variants },
        { label: t("admin.import.compatibilityCount"), value: stats.compatibility },
        { label: t("admin.import.faqCount"), value: stats.faq },
        { label: t("admin.import.sourcesCount"), value: stats.sources },
      ]
    : [];
  const previewGroups = useMemo(() => {
    if (!result) return [];
    const groups = new Map<string, Array<[string, unknown]>>();
    for (const [key, value] of Object.entries(result.data)) {
      const field = schema.fields.find((candidate) => candidate.target === key);
      const group = field?.group || "Basic Info";
      const entries = groups.get(group) || [];
      entries.push([field?.description || key, value]);
      groups.set(group, entries);
    }
    return [...groups.entries()].map(([name, entries]) => ({ name, entries }));
  }, [result, schema.fields]);

  const step = result ? (errors.length > 0 ? 1 : 2) : inputText.trim() ? 1 : 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("admin.import.title")}
      description={`${schema.label} · ${t("admin.import.schema")} v${schema.version} · ${totalFields} ${t("admin.specifications")}`}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button icon={Play} loading={isValidating} onClick={handleValidate}>
            {t("admin.import.validate")}
          </Button>
          <Button
            variant="primary"
            block
            disabled={!inputText.trim() || (errors.length > 0 && result !== null)}
            onClick={handleDirectImport}
          >
            {t("admin.import.importToForm")}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Steps
          current={step}
          steps={[
            { label: t("admin.import.pasteOrUpload") },
            { label: t("admin.import.validate") },
            { label: t("admin.import.importToForm") },
          ]}
        />

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Input */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".txt,.md"
                id={`import-file-${schema.id}`}
                className="sr-only"
                onChange={handleFileUpload}
              />
              <label
                htmlFor={`import-file-${schema.id}`}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[14px] font-bold hover:bg-[var(--adm-hover)] lg:h-8 lg:text-[13px]"
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                {t("common.uploadFile")}
              </label>
              <Button
                size="sm"
                variant="ghost"
                icon={Download}
                onClick={() => void downloadTemplateFile(schema.templateFile, schema)}
              >
                {t("admin.import.downloadTemplate")}
              </Button>
            </div>

            <TextArea
              aria-label={t("admin.import.pasteOrUpload")}
              dir="ltr"
              className="min-h-[260px] text-start font-mono text-[12.5px] lg:min-h-[360px]"
              placeholder={`name=...\n${schema.conditionalOn ? `${schema.conditionalOn}=...\n` : ""}price=...\ndescription_full<<EOF\n...\nEOF`}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
            />

            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              {t("admin.import.updateNotice")}
            </p>
          </div>

          {/* Result */}
          <div className="flex min-w-0 flex-col gap-3">
            {result ? (
              <>
                <Segmented<"status" | "preview">
                  label={t("admin.import.dataStatus")}
                  block
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "status", label: t("admin.import.dataStatus") },
                    { value: "preview", label: t("admin.import.fieldPreview") },
                  ]}
                />

                {view === "status" ? (
                  <div className="space-y-3">
                    {quality ? <QualityPanel report={quality} /> : null}

                    <StatRow columns={3}>
                      {statCards
                        .filter((card, index) => index < 2 || card.value > 0)
                        .map((card) => (
                          <StatTile
                            key={card.label}
                            label={card.label}
                            value={<Count value={card.value} />}
                          />
                        ))}
                    </StatRow>

                    {errors.length > 0 ? (
                      <Notice
                        tone="danger"
                        title={`${t("admin.import.errorsTitle")} (${errors.length})`}
                      >
                        <IssueList issues={errors} />
                      </Notice>
                    ) : null}

                    {warnings.length > 0 ? (
                      <Notice
                        tone="warning"
                        title={`${t("admin.import.warningsTitle")} (${warnings.length})`}
                      >
                        <IssueList issues={warnings} />
                      </Notice>
                    ) : null}

                    {result.unknownFields.length > 0 ? (
                      <Notice tone="info" title={t("admin.import.unknownFieldsHint")}>
                        <span className="flex flex-wrap gap-1.5" dir="ltr">
                          {result.unknownFields.map((field) => (
                            <code
                              key={field}
                              className="rounded border border-border bg-card px-1.5 py-0.5 text-[11.5px]"
                            >
                              {field}
                            </code>
                          ))}
                        </span>
                      </Notice>
                    ) : null}

                    {errors.length === 0 &&
                    warnings.length === 0 &&
                    result.unknownFields.length === 0 ? (
                      <Notice tone="success" title={t("admin.import.allValid")}>
                        {t("admin.import.allValidHint")}
                      </Notice>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {previewGroups.map((group) => (
                      <Panel key={group.name} title={group.name} flush>
                        <dl className="divide-y divide-border">
                          {group.entries.map(([label, value], index) => (
                            <div
                              key={`${label}-${index}`}
                              className="grid min-w-0 gap-1 px-4 py-2.5 sm:grid-cols-[minmax(120px,2fr)_minmax(0,3fr)]"
                            >
                              <dt className="text-[13px] font-bold [overflow-wrap:anywhere]">
                                {label}
                              </dt>
                              <dd className="min-w-0 text-[12.5px] text-muted-foreground [overflow-wrap:anywhere]">
                                <PreviewValue value={value} />
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </Panel>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="grid min-h-[200px] place-items-center rounded-xl border border-dashed border-border p-6 text-center lg:h-full">
                <div>
                  <Clipboard
                    className="mx-auto mb-2 h-8 w-8 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <p className="text-[14px] font-bold">{t("admin.import.ready")}</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {t("admin.import.readyHint")}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * The import quality report (§ "TEMPLATE IMPORT QUALITY REPORT").
 *
 * Deliberately never blocks: recommended gaps are shown as work to do, not as
 * a reason to refuse a file. Required gaps are listed by their template key so
 * the admin can jump straight to the line that needs filling.
 */
function QualityPanel({ report }: { report: QualityReport }) {
  return (
    <Panel
      title="تقرير جودة الاستيراد"
      actions={
        report.complete ? (
          <StatusBadge tone="success">مكتمل</StatusBadge>
        ) : (
          <StatusBadge tone="danger">ينقص المطلوب</StatusBadge>
        )
      }
    >
      <div className="space-y-3">
        <ProgressBar
          value={report.required.present}
          total={report.required.total}
          label={`المطلوب ${report.required.present}/${report.required.total}`}
        />
        <ProgressBar
          value={report.recommended.present}
          total={report.recommended.total}
          label={`الموصى به ${report.recommended.present}/${report.recommended.total}`}
        />
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
          <span>
            الاختياري المملوء: <b className="adm-num">{report.optionalPopulated}</b>
          </span>
          <span>
            الصور: <b className="adm-num">{report.media}</b>
          </span>
          <span>
            المصادر: <b className="adm-num">{report.sources}</b>
          </span>
        </p>

        {report.warnings.length > 0 ? (
          <details className="rounded-lg border border-border">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-bold">
              تنبيهات الجودة ({report.warnings.length}) — لا تمنع الاستيراد
            </summary>
            <ul className="space-y-1 border-t border-border px-3 py-2">
              {report.warnings.map((warning) => (
                <li key={warning} className="text-[12.5px] text-muted-foreground">
                  • {warning}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </Panel>
  );
}

function IssueList({ issues }: { issues: { key: string; message: string }[] }) {
  return (
    <ul className="space-y-1">
      {issues.map((issue, index) => (
        <li key={`${issue.key}-${index}`} className="[overflow-wrap:anywhere]">
          <code className="font-bold" dir="ltr">
            {issue.key}
          </code>
          : {issue.message}
        </li>
      ))}
    </ul>
  );
}

function PreviewValue({ value }: { value: unknown }): React.ReactNode {
  if (Array.isArray(value)) {
    return (
      <div className="space-y-2">
        {value.map((item, index) => (
          <div key={index} className="min-w-0 rounded-lg border border-border p-2">
            <span className="mb-1 block text-[11px] font-bold text-muted-foreground">
              #{index + 1}
            </span>
            <PreviewValue value={item} />
          </div>
        ))}
      </div>
    );
  }
  if (value && typeof value === "object") {
    return (
      <dl className="space-y-1.5">
        {Object.entries(value as Record<string, unknown>).map(([key, nested]) => (
          <div key={key} className="grid min-w-0 grid-cols-[minmax(90px,1fr)_minmax(0,2fr)] gap-2">
            <dt className="font-mono font-bold text-foreground">{key}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">
              <PreviewValue value={nested} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  if (typeof value === "boolean") return value ? "Yes / Supported" : "No / Not Supported";
  return String(value ?? "");
}
