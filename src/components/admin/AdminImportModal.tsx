import React, { useState } from "react";
import { Clipboard, Download, FileUp, Play } from "lucide-react";
import { parseGameImport } from "../../lib/gameImportParser";
import { downloadTemplateFile } from "@/lib/downloadTemplate";
import { GAME_IMPORT_SCHEMA } from "../../lib/gameImportSchema";
import { getTextValue } from "../../lib/utils";
import { toast } from "sonner";
import { useTranslation } from "../../i18n";
import { normalizeDevicePerformance, performanceSummary } from "@/lib/devicePerformance";
import { Button, Count, Segmented, Sheet, StatRow, StatTile, TextArea } from "./kit";
import { Notice, Steps } from "./catalog/parts";

interface AdminImportModalProps {
  onClose: () => void;
  onImport: (data: any) => void;
}

export default function AdminImportModal({ onClose, onImport }: AdminImportModalProps) {
  const { t } = useTranslation();
  const [inputText, setInputText] = useState("");
  const [parseResult, setParseResult] = useState<any>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [viewMode, setViewMode] = useState<"status" | "preview">("status");

  const handleValidate = () => {
    if (!inputText.trim()) {
      toast.error(t("admin.import.emptyInput"));
      return;
    }
    setIsValidating(true);
    // Use setTimeout to allow UI to show loader
    setTimeout(() => {
      try {
        const result = parseGameImport(inputText);
        setParseResult(result);
        if (result.errors.filter((e: any) => e.severity === "error").length === 0) {
          toast.success(t("admin.import.allValid"));
          setViewMode("preview");
        } else {
          toast.error(t("admin.import.failed"));
          setViewMode("status");
        }
      } catch (e: any) {
        toast.error(`${t("admin.import.parseError")}: ${e.message}`);
      } finally {
        setIsValidating(false);
      }
    }, 100);
  };

  const handleDirectImport = () => {
    if (!inputText.trim()) {
      toast.error(t("admin.import.emptyInput"));
      return;
    }
    try {
      const result = parseResult || parseGameImport(inputText);
      setParseResult(result);
      const blockingErrors = result.errors.filter((e: any) => e.severity === "error");
      if (blockingErrors.length > 0) {
        toast.error(t("admin.import.failed"));
        setViewMode("status");
        return;
      }
      onImport(result.data);
    } catch (e: any) {
      toast.error(`${t("admin.import.parseError")}: ${e.message}`);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      setInputText(text);
      toast.success(`${t("admin.import.fileLoaded")}: ${file.name}`);
    };
    reader.readAsText(file);
  };

  const renderImportFieldValue = (key: string, value: any): React.ReactNode => {
    if (value == null) return "";
    if (key === "devicePerformance" || key === "device_performance") {
      const records = (Array.isArray(value) ? value : [value])
        .map(normalizeDevicePerformance)
        .filter(Boolean);
      return (
        <div className="space-y-2">
          {records.map((record: any, index: number) => (
            <div
              key={`${record.deviceSlug}-${index}`}
              className="rounded-lg border border-border p-2"
            >
              <strong className="block">{record.device || record.deviceSlug}</strong>
              <span className="block text-[12px] text-muted-foreground">
                {performanceSummary(record) ||
                  (record.informationStatus === "not_published"
                    ? "Performance information not officially published"
                    : "Performance fields are incomplete")}
              </span>
            </div>
          ))}
        </div>
      );
    }
    if (key === "sources" || key === "dataSources") {
      const list = Array.isArray(value) ? value : [value];
      return (
        <div className="flex flex-wrap gap-1">
          {list.map((item, idx) => {
            if (!item) return null;
            const name = getTextValue(item.name || item.source || item.title || item.label || item);
            const url = typeof item === "object" && item.url ? String(item.url) : "";
            if (url) {
              return (
                <a
                  key={idx}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-bold text-foreground underline"
                >
                  {name || url}
                </a>
              );
            }
            return <span key={idx}>{name}</span>;
          })}
        </div>
      );
    }

    if (key === "dlc" || key === "dlcs") {
      const list = Array.isArray(value) ? value : [value];
      const filtered = list.filter((item) => {
        if (!item) return false;
        const title = getTextValue(item.name || item.title);
        return Boolean(title && title.trim());
      });
      if (filtered.length === 0) return <span className="text-muted-foreground">-</span>;
      return filtered.map((item) => getTextValue(item.name || item.title)).join(", ");
    }

    if (Array.isArray(value)) {
      const texts = value.map((item) => getTextValue(item)).filter(Boolean);
      return texts.join(", ");
    }

    if (typeof value === "object") {
      return getTextValue(value);
    }

    return String(value);
  };

  const totalFields = GAME_IMPORT_SCHEMA.length;
  const detectedFields = parseResult
    ? Object.keys(parseResult.data).length + parseResult.unknownFields.length
    : 0;
  const errors = parseResult?.errors.filter((e: any) => e.severity === "error") || [];
  const warnings = parseResult?.errors.filter((e: any) => e.severity === "warning") || [];

  const step = parseResult ? (errors.length > 0 ? 1 : 2) : inputText.trim() ? 1 : 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("admin.import.title")}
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
            disabled={!inputText.trim() || (errors.length > 0 && parseResult !== null)}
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
          {/* What goes in */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".txt,.md"
                id="modal-file-upload"
                className="sr-only"
                onChange={handleFileUpload}
              />
              <label
                htmlFor="modal-file-upload"
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[14px] font-bold hover:bg-[var(--adm-hover)] lg:h-8 lg:text-[13px]"
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                {t("common.uploadFile")}
              </label>
              <Button
                size="sm"
                variant="ghost"
                icon={Download}
                onClick={() => void downloadTemplateFile("nintendo-switch-game-template.txt")}
              >
                {t("admin.import.downloadTemplate")}
              </Button>
            </div>
            <TextArea
              aria-label={t("admin.import.pasteOrUpload")}
              dir="ltr"
              className="min-h-[260px] font-mono text-[12.5px] lg:min-h-[380px]"
              placeholder={
                "name=Splatoon Raiders\nplatform=switch2\ndescription_full<<EOF\n...\nEOF"
              }
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
            />
          </div>

          {/* What came out */}
          <div className="flex min-w-0 flex-col gap-3">
            {parseResult ? (
              <>
                <Segmented<"status" | "preview">
                  label={t("admin.import.dataStatus")}
                  block
                  value={viewMode}
                  onChange={setViewMode}
                  options={[
                    { value: "status", label: t("admin.import.dataStatus") },
                    { value: "preview", label: t("admin.import.fieldPreview") },
                  ]}
                />

                {viewMode === "status" ? (
                  <div className="space-y-3">
                    <StatRow columns={2}>
                      <StatTile
                        label={t("admin.import.detectedFields")}
                        value={<Count value={detectedFields} />}
                        hint={`/ ${totalFields}`}
                      />
                      <StatTile
                        label={t("admin.import.unknownFields")}
                        value={<Count value={parseResult.unknownFields.length} />}
                        tone={parseResult.unknownFields.length > 0 ? "warning" : "success"}
                      />
                    </StatRow>

                    {errors.length > 0 ? (
                      <Notice
                        tone="danger"
                        title={`${t("admin.import.errorsTitle")} (${errors.length})`}
                      >
                        <IssueList items={errors} />
                      </Notice>
                    ) : null}

                    {warnings.length > 0 ? (
                      <Notice
                        tone="warning"
                        title={`${t("admin.import.warningsTitle")} (${warnings.length})`}
                      >
                        <IssueList items={warnings} />
                      </Notice>
                    ) : null}

                    {parseResult.unknownFields.length > 0 ? (
                      <Notice tone="info" title={t("admin.import.unknownFieldsHint")}>
                        <span className="flex flex-wrap gap-1.5" dir="ltr">
                          {parseResult.unknownFields.map((f: string, idx: number) => (
                            <code
                              key={idx}
                              className="rounded border border-border bg-card px-1.5 py-0.5 text-[11.5px]"
                            >
                              {f}
                            </code>
                          ))}
                        </span>
                      </Notice>
                    ) : null}

                    {errors.length === 0 &&
                    warnings.length === 0 &&
                    parseResult.unknownFields.length === 0 ? (
                      <Notice tone="success" title={t("admin.import.allValid")}>
                        {t("admin.import.allValidHint")}
                      </Notice>
                    ) : null}
                  </div>
                ) : (
                  <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
                    {Object.entries(parseResult.data).map(([key, value]: [string, any]) => {
                      const fieldDef = GAME_IMPORT_SCHEMA.find((f) => f.target === key);
                      return (
                        <li key={key} className="px-4 py-2.5">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="text-[13.5px] font-bold">{fieldDef?.key || key}</span>
                            <code
                              className="shrink-0 text-[11.5px] text-muted-foreground"
                              dir="ltr"
                            >
                              {key}
                            </code>
                          </span>
                          <span className="mt-0.5 line-clamp-3 block text-[12.5px] text-muted-foreground [overflow-wrap:anywhere]">
                            {renderImportFieldValue(key, value)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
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

function IssueList({ items }: { items: Array<{ key: string; message: string }> }) {
  return (
    <ul className="space-y-1">
      {items.map((err, idx) => (
        <li key={idx} className="[overflow-wrap:anywhere]">
          <code className="font-bold" dir="ltr">
            {err.key}
          </code>
          : {err.message}
        </li>
      ))}
    </ul>
  );
}
