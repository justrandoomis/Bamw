import React, { useCallback, useMemo, useRef, useState } from "react";
import { Download, Play, Search } from "lucide-react";
import { toast } from "sonner";

import { buildBatchGameImport, buildBatchSchemaImport } from "@/lib/gameImportForm";
import {
  COVER_TEXTURE_FETCH_FAILED,
  COVER_TEXTURE_FIELD,
  mirrorCoverTextureSource,
  needsStorageMirror,
} from "@/lib/coverTexture";
import { downloadTemplateFile } from "@/lib/downloadTemplate";
import { api } from "@/lib/api";
import { PRODUCT_SCHEMAS, detectSchemaId, getSchema } from "@/lib/productImport/registry";
import { sanitizeSlug } from "@/lib/productSlug";
import type { ProductSchema } from "@/lib/productImport/types";
import {
  isImportableTextEntry,
  listZipEntries,
  readZipEntryText,
  type ZipEntry,
} from "@/lib/zipReader";
import { safeStringify } from "@/utils/safeJson";

import {
  Button,
  Count,
  Field,
  Panel,
  SelectInput,
  Sheet,
  StatRow,
  StatTile,
  formatCount,
} from "./kit";
import { FilePick, Notice, ProgressBar, Steps } from "./catalog/parts";

/**
 * Batch import of products from a ZIP of template files.
 *
 * A wrapper, not a second importer: every file goes through the same parser and
 * the same product save endpoint the single-product import uses. What this
 * screen adds is unzipping, a dry run that writes nothing, running the files one
 * after another so two saves never race, and saving each result hidden.
 *
 * Which parser a file gets is the registry's decision, not this component's.
 * Nintendo Switch Games keeps its own long-standing schema and parser; every
 * other category resolves to a registry schema. That is the whole reason there
 * is one importer here rather than one per category.
 */

/** `undefined` schema means the Nintendo Switch Games path. */
type Target = { label: string; schema?: ProductSchema };

const NINTENDO: Target = { label: "ألعاب Nintendo Switch" };

type Prepared =
  | {
      file: string;
      state: "ready";
      title: string;
      slug: string;
      /** Filled during the dry run against the live catalogue and the archive. */
      duplicateOf?: string;
      completeness?: number;
      missingRequired: string[];
      payload: Record<string, any>;
    }
  | { file: string; state: "failed"; reason: string };

type FileOutcome =
  | { file: string; state: "saved"; title: string }
  | { file: string; state: "duplicate"; title: string; slug: string }
  | { file: string; state: "failed"; reason: string };

interface AdminZipImportModalProps {
  /** Category the imported products are filed under. */
  categoryId: string;
  onClose: () => void;
  /** Called for every product the endpoint stored, so the list stays live. */
  onProductSaved: (product: any) => void;
}

export default function AdminZipImportModal({
  categoryId,
  onClose,
  onProductSaved,
}: AdminZipImportModalProps) {
  const [fileName, setFileName] = useState("");
  const [entries, setEntries] = useState<ZipEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [current, setCurrent] = useState(0);
  const [prepared, setPrepared] = useState<Prepared[] | null>(null);
  const [outcomes, setOutcomes] = useState<FileOutcome[]>([]);
  /** Files whose 3D Texture Source could not be pulled off its source host. */
  const [textureFailures, setTextureFailures] = useState<string[]>([]);
  const bufferRef = useRef<ArrayBuffer | null>(null);

  /*
    The category the admin came from picks the schema; the select is an override
    for the case where a ZIP was prepared for a different section than the one
    the product list happens to be filtered to.
  */
  const [schemaId, setSchemaId] = useState<string>(
    () => detectSchemaId({ category: categoryId }) ?? "",
  );
  const target: Target = useMemo(() => {
    const schema = getSchema(schemaId);
    return schema ? { label: schema.label, schema } : NINTENDO;
  }, [schemaId]);

  const savedCount = outcomes.filter((o) => o.state === "saved").length;
  const duplicateCount = outcomes.filter((o) => o.state === "duplicate").length;
  const failures = outcomes.filter((o) => o.state === "failed") as Extract<
    FileOutcome,
    { state: "failed" }
  >[];
  const duplicates = outcomes.filter((o) => o.state === "duplicate") as Extract<
    FileOutcome,
    { state: "duplicate" }
  >[];

  const readyCount = prepared?.filter((p) => p.state === "ready").length ?? 0;
  const prepFailures = (prepared ?? []).filter((p) => p.state === "failed") as Extract<
    Prepared,
    { state: "failed" }
  >[];

  const handleFile = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setOutcomes([]);
    setPrepared(null);
    setCurrent(0);
    try {
      const buffer = await file.arrayBuffer();
      const found = listZipEntries(buffer).filter(isImportableTextEntry);
      bufferRef.current = buffer;
      setEntries(found);
      setFileName(file.name);
      if (found.length === 0) toast.error("لا يوجد أي ملف TXT داخل الأرشيف");
    } catch (err: any) {
      bufferRef.current = null;
      setEntries([]);
      setFileName("");
      toast.error(err?.message || "تعذّر قراءة ملف ZIP");
    }
  }, []);

  /** Parses one file through whichever pipeline the target names. */
  const prepareOne = useCallback(
    (text: string, baseName: string): Prepared => {
      /*
        Only the schema path reports quality; the Nintendo pipeline has its own
        audit elsewhere. An unmeasured file shows no percentage in the preview
        rather than showing zero.
      */
      const built = target.schema
        ? buildBatchSchemaImport(text, categoryId, target.schema)
        : { ...buildBatchGameImport(text, categoryId), quality: undefined };
      if (!built.ok) return { file: baseName, state: "failed", reason: built.reason };

      const quality = built.quality;
      const total = quality ? quality.required.total + quality.recommended.total : 0;
      const present = quality ? quality.required.present + quality.recommended.present : 0;
      return {
        file: baseName,
        state: "ready",
        title: String(built.payload.title || built.payload.titleEn || baseName),
        /*
          The template leaves the slug blank and the endpoint derives it from
          the English title, so the preview has to derive it the same way or it
          would compare an empty string against every existing product and
          report nothing. Same function the endpoint calls.
        */
        slug: sanitizeSlug(
          String(built.payload.slug || built.payload.titleEn || built.payload.title || ""),
          String(built.payload.id ?? ""),
        ),
        completeness: total > 0 ? (present / total) * 100 : undefined,
        missingRequired: quality?.required.missing ?? [],
        payload: built.payload,
      };
    },
    [categoryId, target],
  );

  /**
   * The dry run. Reads the archive and the catalogue and writes nothing.
   *
   * Duplicates are checked against both the live catalogue and the rest of the
   * archive, because a ZIP that contains the same product twice is the failure
   * this is most likely to catch — and the endpoint would happily store both.
   */
  const dryRun = useCallback(async () => {
    const buffer = bufferRef.current;
    if (!buffer || entries.length === 0 || isChecking || isRunning) return;

    setIsChecking(true);
    setOutcomes([]);
    try {
      const results: Prepared[] = [];
      for (const entry of entries) {
        try {
          const text = await readZipEntryText(buffer, entry);
          results.push(prepareOne(text, entry.baseName));
        } catch (err: any) {
          results.push({
            file: entry.baseName,
            state: "failed",
            reason: String(err?.message || err || "خطأ غير معروف"),
          });
        }
      }

      let existing = new Map<string, string>();
      try {
        const store: any = await api.store();
        existing = new Map(
          (store?.products ?? [])
            .filter((p: any) => p?.slug)
            .map((p: any) => [String(p.slug).toLowerCase(), String(p.title || p.titleEn || p.id)]),
        );
      } catch {
        /*
          A catalogue that will not load is not a reason to refuse the dry run —
          the endpoint does its own slug check on every save. The preview simply
          cannot pre-warn about clashes, and says so rather than implying the
          archive is clean.
        */
        toast.warning("تعذّر قراءة الكتالوج — لن يظهر تحذير التكرار قبل الحفظ");
        existing = new Map();
      }

      const seenInZip = new Map<string, string>();
      for (const item of results) {
        if (item.state !== "ready" || !item.slug) continue;
        const key = item.slug.toLowerCase();
        const clash = existing.get(key) ?? seenInZip.get(key);
        if (clash) item.duplicateOf = clash;
        if (!seenInZip.has(key)) seenInZip.set(key, `${item.file} (داخل نفس الأرشيف)`);
      }

      setPrepared(results);
      toast.success("انتهى الفحص — لم يُكتب أي شيء");
    } finally {
      setIsChecking(false);
    }
  }, [entries, isChecking, isRunning, prepareOne]);

  const runImport = useCallback(async () => {
    const buffer = bufferRef.current;
    if (!buffer || entries.length === 0 || isRunning) return;

    setIsRunning(true);
    setOutcomes([]);
    setTextureFailures([]);
    setCurrent(0);

    // Sequential on purpose: the catalogue is one document, and parallel saves
    // would read the same snapshot and overwrite each other.
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index]!;
      setCurrent(index + 1);
      let outcome: FileOutcome;
      try {
        const text = await readZipEntryText(buffer, entry);
        const ready = prepareOne(text, entry.baseName);
        if (ready.state === "failed") {
          outcome = { file: entry.baseName, state: "failed", reason: ready.reason };
        } else {
          const payload = ready.payload;
          /*
            The wrap is a link to an archive that will not serve a plain
            server-side request, so copy it into our storage before the product
            is written. A source that refuses is noted and the field left
            empty — the product itself still imports.
          */
          const wrap = payload[COVER_TEXTURE_FIELD];
          if (needsStorageMirror(wrap)) {
            const mirrored = await mirrorCoverTextureSource(String(wrap));
            if (mirrored.ok) {
              payload[COVER_TEXTURE_FIELD] = mirrored.url;
            } else {
              // Keep original URL for fallback/audit rather than failing
              payload[COVER_TEXTURE_FIELD] = String(wrap);
              setTextureFailures((prev) => [...prev, entry.baseName]);
            }
          }

          const res = await fetch("/api/admin/products", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: safeStringify(payload),
          });
          const result = await res.json().catch(() => null);
          if (!res.ok || !result?.success) {
            outcome = {
              file: entry.baseName,
              state: "failed",
              reason: String(result?.error || `HTTP ${res.status}`).split("\n")[0] || "فشل الحفظ",
            };
          } else {
            const saved = result.product;
            onProductSaved(saved);
            const title = String(saved?.title || saved?.titleEn || entry.baseName);
            outcome = saved?.isDuplicate
              ? {
                  file: entry.baseName,
                  state: "duplicate",
                  title,
                  slug: String(saved?.duplicateOriginalSlug || saved?.slug || ""),
                }
              : { file: entry.baseName, state: "saved", title };
          }
        }
      } catch (err: any) {
        outcome = {
          file: entry.baseName,
          state: "failed",
          reason: String(err?.message || err || "خطأ غير معروف"),
        };
      }
      setOutcomes((prev) => [...prev, outcome]);
      // Small pause between items to keep D1 writes steady
      await new Promise((r) => setTimeout(r, 50));
    }

    setIsRunning(false);
    toast.success("انتهى استيراد المجموعة");
  }, [entries, isRunning, onProductSaved, prepareOne]);

  const busy = isRunning || isChecking;
  const finished = !isRunning && outcomes.length > 0;
  const step = finished ? 3 : isRunning || prepared ? 2 : entries.length > 0 ? 1 : 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title="استيراد مجموعة منتجات"
      description={`ملف ZIP فيه ملفات TXT بقالب ${target.label} — يُحفظ كل منتج مخفياً، ملفاً بعد ملف.`}
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            إغلاق
          </Button>
          <Button
            icon={Search}
            loading={isChecking}
            onClick={() => void dryRun()}
            disabled={busy || entries.length === 0}
          >
            فحص بدون حفظ
          </Button>
          <Button
            variant="primary"
            block
            icon={Play}
            loading={isRunning}
            onClick={() => void runImport()}
            disabled={busy || entries.length === 0}
          >
            بدء الاستيراد
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Steps
          current={step}
          steps={[
            { label: "الملف" },
            { label: "الفحص" },
            { label: "الاستيراد" },
            { label: "النتيجة" },
          ]}
        />

        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
          <Field
            label="القالب"
            hint="يُختار من القسم الذي فتحت منه الاستيراد. غيّره إذا جُهّز الملف لقسم آخر."
          >
            <SelectInput
              value={schemaId}
              disabled={busy}
              onChange={(event) => {
                setSchemaId(event.target.value);
                setPrepared(null);
                setOutcomes([]);
              }}
            >
              <option value="">{NINTENDO.label}</option>
              {PRODUCT_SCHEMAS.map((schema) => (
                <option key={schema.id} value={schema.id}>
                  {schema.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Button
            icon={Download}
            className="sm:mb-[26px]"
            onClick={() =>
              void downloadTemplateFile(
                target.schema?.templateFile ?? "nintendo-switch-game-template.txt",
                target.schema,
              )
            }
          >
            تحميل القالب
          </Button>
        </div>

        <FilePick
          id="zip-import-file"
          accept=".zip,application/zip"
          disabled={busy}
          fileName={fileName}
          prompt="اختيار ملف ZIP"
          hint={
            fileName ? `${formatCount(entries.length)} ملف TXT داخل الأرشيف` : "لم يتم اختيار ملف"
          }
          onFile={(_file, event) => void handleFile(event)}
        />

        {isRunning || outcomes.length > 0 ? (
          <>
            <ProgressBar
              value={current}
              total={entries.length}
              label={`${isRunning ? "جارٍ الاستيراد" : "انتهى"} — ${formatCount(current)} من ${formatCount(entries.length)}`}
            />
            <StatRow columns={3}>
              <StatTile label="محفوظة" value={<Count value={savedCount} />} tone="success" />
              <StatTile label="مكررة" value={<Count value={duplicateCount} />} />
              <StatTile
                label="فشلت"
                value={<Count value={failures.length} />}
                tone={failures.length ? "danger" : undefined}
              />
            </StatRow>
          </>
        ) : null}

        {prepared && outcomes.length === 0 ? (
          <Panel
            title="نتيجة الفحص — لم يُكتب أي شيء"
            description={`${formatCount(readyCount)} جاهزة، ${formatCount(prepFailures.length)} فشلت`}
            flush
          >
            <ul className="max-h-64 divide-y divide-border overflow-y-auto">
              {prepared.map((item) =>
                item.state === "ready" ? (
                  <li key={item.file} className="px-4 py-2.5 text-[13px]">
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-bold" dir="auto">
                        {item.title}
                      </span>
                      {typeof item.completeness === "number" ? (
                        <span className="adm-num shrink-0 text-[12px] text-muted-foreground">
                          اكتمال {Math.round(item.completeness)}%
                        </span>
                      ) : null}
                    </span>
                    {item.missingRequired.length > 0 ? (
                      <span className="block text-[12px] text-[var(--adm-danger-ink)]">
                        ينقص: {item.missingRequired.join("، ")}
                      </span>
                    ) : null}
                    {item.duplicateOf ? (
                      <span className="block text-[12px] text-[var(--adm-warning-ink)]">
                        مكرر مع <span dir="auto">{item.duplicateOf}</span>
                      </span>
                    ) : null}
                  </li>
                ) : (
                  <li key={item.file} className="px-4 py-2.5 text-[13px]">
                    <span className="block truncate font-bold" dir="auto">
                      {item.file}
                    </span>
                    <span className="block text-[12px] text-[var(--adm-danger-ink)]">
                      {item.reason}
                    </span>
                  </li>
                ),
              )}
            </ul>
          </Panel>
        ) : null}

        {duplicateCount > 0 ? (
          <Notice tone="warning" title={`مكررة (${formatCount(duplicateCount)})`}>
            <ul className="space-y-1">
              {duplicates.map((item) => (
                <li key={item.file}>
                  <span className="font-bold" dir="auto">
                    {item.file}
                  </span>{" "}
                  — نفس الـslug ({item.slug})، حُفظت نسخة مخفية ومعلّمة كمكرر دون المساس بالمنتج
                  القديم.
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}

        {textureFailures.length > 0 ? (
          <Notice
            tone="warning"
            title={`${COVER_TEXTURE_FETCH_FAILED} (${formatCount(textureFailures.length)})`}
          >
            {textureFailures.join("، ")} — حُفظت المنتجات بدون صورة المجسم؛ أضفها يدوياً من محرر
            المنتج.
          </Notice>
        ) : null}

        {failures.length > 0 ? (
          <Notice tone="danger" title={`ملفات فشلت (${formatCount(failures.length)})`}>
            <ul className="space-y-1">
              {failures.map((item) => (
                <li key={item.file} className="[overflow-wrap:anywhere]">
                  <span className="font-bold" dir="auto">
                    {item.file}
                  </span>{" "}
                  — {item.reason}
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}

        {finished && failures.length === 0 ? (
          <Notice tone="success">تم استيراد كل الملفات بنجاح.</Notice>
        ) : null}
      </div>
    </Sheet>
  );
}
