import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Clipboard, Play, Upload } from "lucide-react";
import { toast } from "sonner";

import { parseGameData } from "@/lib/gameData/parser";
import { validateGameData } from "@/lib/gameData/validator";
import { parseGameImport } from "@/lib/gameImportParser"; // Importing the unified parser
import { getTextValue } from "@/lib/utils";
import { adminApi } from "@/lib/api";

import {
  AdminPage,
  Button,
  Count,
  Field,
  Panel,
  SelectInput,
  StatRow,
  StatTile,
  TextArea,
} from "../kit";
import { FilePick, Notice, Steps } from "../catalog/parts";

/**
 * The standalone game import page (/admin/import): paste or upload a game
 * file, check it, choose how it lands, import. It lives outside the admin
 * shell, so it puts the admin's flat material on <html> itself while it is
 * mounted — the same switch the shell flips.
 */
export default function GameImportPage() {
  useAdminFlat();
  const navigate = useNavigate();
  const [inputText, setInputText] = useState("");

  const [validationResult, setValidationResult] = useState<any>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importMode, setImportMode] = useState<"create" | "update" | "replace">("create");

  const handleValidate = () => {
    if (!inputText.trim()) {
      toast.error("الرجاء إدخال البيانات أولاً.");
      return;
    }
    setIsValidating(true);
    try {
      // Use the new deterministic parser for consistency with AdminImportModal
      const parsedImport = parseGameImport(inputText);

      // Still allow the legacy structured parser if it's in the old [SECTION] format
      // but prefer the field=value standard
      let parsed;
      if (inputText.includes("[GAME]")) {
        const legacyData = parseGameData(inputText);
        parsed = { data: legacyData, errors: [] };
      } else {
        // Map the new flat format to the legacy nested format expected by validateGameData and mapper.ts
        const flat = parsedImport.data;
        const legacyData = {
          IMPORT: { schema_version: 1 },
          GAME: {
            name: flat.title || flat.name,
            platform: flat.platform,
            release_status: flat.release_status || "RELEASED",
            edition: flat.edition,
            region: flat.region,
            publisher: flat.publisher,
            developer: flat.developer,
            release_date: flat.release_date,
            game_is_offline: flat.game_is_offline,
            game_is_online: flat.game_is_online,
            game_language_locked: flat.game_language_locked,
          },
          DESCRIPTION: {
            full: flat.description_en,
            ar: flat.description_ar,
            short: flat.description_short,
          },
          MEDIA: {
            box_front_url: flat.cover_front_url || flat.box_front_url,
            box_back_url: flat.cover_back_url || flat.box_back_url,
            trailer_url: flat.trailer_url,
          },
          TECHNICAL: {
            nsuid: flat.nsuid,
            title_id: flat.title_id,
            product_code: flat.product_code,
          },
        };
        parsed = { data: legacyData, errors: parsedImport.errors.map((e) => e.message) };
      }

      const validated = validateGameData(parsed.data as any);

      // Merge parser errors
      validated.errors = [
        ...parsed.errors.map((e: string | any) => ({
          section: "PARSER",
          message: typeof e === "string" ? e : e.message,
          severity: "error" as const,
        })),
        ...validated.errors,
      ];

      setValidationResult(validated);
      if (validated.valid) {
        toast.success("تم التحقق من البيانات بنجاح.");
      } else {
        toast.error("يوجد أخطاء في البيانات.");
      }
    } catch (e: any) {
      toast.error(`خطأ أثناء التحليل: ${e.message}`);
    } finally {
      setIsValidating(false);
    }
  };

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      setInputText(text);
      toast.success(`تم تحميل ملف: ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!validationResult || !validationResult.valid) return;

    setIsImporting(true);
    try {
      const res = await adminApi.importGame(validationResult.data, importMode);
      if (res.success) {
        toast.success("تم استيراد اللعبة بنجاح!");
        // Clear or redirect
        void navigate({ to: `/admin` });
      } else {
        toast.error("فشل الاستيراد.");
      }
    } catch (e: any) {
      toast.error(`خطأ أثناء الاستيراد: ${e.message}`);
    } finally {
      setIsImporting(false);
    }
  };

  const blocking = validationResult
    ? validationResult.errors.filter((e: any) => e.severity === "error").length
    : 0;
  const step = validationResult?.valid ? 2 : inputText.trim() ? 1 : 0;

  return (
    <div className="admin-flat min-h-screen bg-background text-foreground" dir="rtl">
      {/* The shell's page padding, since this page is not inside the shell. */}
      <div className="mx-auto w-full max-w-[1400px] px-4 pb-28 pt-4 lg:px-8 lg:pb-16 lg:pt-6">
        <AdminPage
          title="استيراد بيانات لعبة"
          subtitle="الصق ملف اللعبة أو ارفعه، تحقّق منه، ثم اختر طريقة الاستيراد."
          back={{ label: "لوحة الإدارة", onClick: () => void navigate({ to: "/admin" }) }}
          width="wide"
          primaryAction={{
            label: "بدء الاستيراد النهائي",
            icon: Upload,
            loading: isImporting,
            disabled: !validationResult?.valid || isImporting,
            onClick: () => void handleImport(),
          }}
        >
          <div className="space-y-5">
            <Steps
              current={step}
              steps={[{ label: "الملف" }, { label: "التحقق" }, { label: "الاستيراد" }]}
            />

            <div className="grid gap-5 lg:grid-cols-2">
              {/* What goes in */}
              <Panel title="نص اللعبة" description="الصق النص هنا أو ارفع ملفاً نصياً.">
                <div className="space-y-3">
                  <FilePick
                    id="file-upload"
                    accept=".txt,.md"
                    prompt="رفع ملف نصي"
                    hint={<span dir="ltr">.txt · .md</span>}
                    onFile={(file) => handleFileUpload(file)}
                  />
                  <TextArea
                    aria-label="نص اللعبة"
                    dir="ltr"
                    className="min-h-[280px] font-mono text-[12.5px] lg:min-h-[420px]"
                    placeholder={
                      "[IMPORT]\nschema_version=1\n\n[GAME]\nname=Splatoon Raiders\nplatform=Nintendo Switch 2\n..."
                    }
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                  />
                  <Button icon={Play} block loading={isValidating} onClick={handleValidate}>
                    تحقق من البيانات
                  </Button>
                </div>
              </Panel>

              {/* What came out */}
              <div className="min-w-0 space-y-4">
                {!validationResult ? (
                  <div className="grid min-h-[220px] place-items-center rounded-xl border border-dashed border-border p-6 text-center lg:h-full">
                    <div>
                      <Clipboard
                        className="mx-auto mb-2 h-8 w-8 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <p className="text-[14px] font-bold">لا نتيجة بعد</p>
                      <p className="mt-1 text-[13px] text-muted-foreground">
                        قم بلصق البيانات والضغط على «تحقق» للعرض.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <StatRow columns={3}>
                      <StatTile
                        label="الحالة"
                        value={validationResult.valid ? "صالح" : "غير صالح"}
                        tone={validationResult.valid ? "success" : "danger"}
                      />
                      <StatTile
                        label="الأقسام"
                        value={<Count value={Object.keys(validationResult.data).length} />}
                      />
                      <StatTile
                        label="الأخطاء"
                        value={<Count value={blocking} />}
                        tone={blocking ? "danger" : undefined}
                      />
                    </StatRow>

                    {validationResult.errors.length > 0 ? (
                      <Notice
                        tone={blocking ? "danger" : "warning"}
                        title={`المشكلات المكتشفة (${validationResult.errors.length})`}
                      >
                        <ul className="max-h-[200px] space-y-1 overflow-y-auto">
                          {validationResult.errors.map((error: any, i: number) => (
                            <li key={i} className="[overflow-wrap:anywhere]">
                              <code className="font-bold" dir="ltr">
                                [{error.section}]
                              </code>{" "}
                              {error.field ? `Field "${error.field}": ` : ""}
                              {error.message}
                            </li>
                          ))}
                        </ul>
                      </Notice>
                    ) : null}

                    <Panel title="معاينة البيانات" flush>
                      <div className="max-h-[420px] divide-y divide-border overflow-y-auto">
                        {Object.entries(validationResult.data).map(
                          ([section, fields]: [string, any]) => (
                            <section key={section} className="px-4 py-3">
                              <h4 className="mb-1.5 text-[12px] font-bold tracking-wide text-muted-foreground">
                                {section}
                              </h4>
                              <dl className="space-y-1">
                                {Object.entries(fields ?? {}).map(([key, val]: [string, any]) => (
                                  <div key={key} className="flex gap-2 text-[13px]">
                                    <dt
                                      className="w-1/3 shrink-0 truncate text-muted-foreground"
                                      dir="ltr"
                                    >
                                      {key}
                                    </dt>
                                    <dd className="min-w-0 flex-1 truncate font-medium" dir="auto">
                                      {displayValue(key, val)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </section>
                          ),
                        )}
                      </div>
                    </Panel>

                    <Panel title="طريقة الاستيراد">
                      <Field label="عند وجود اللعبة">
                        <SelectInput
                          value={importMode}
                          onChange={(e) => setImportMode(e.target.value as any)}
                        >
                          <option value="create">إنشاء لعبة جديدة (Create New)</option>
                          <option value="update">تحديث لعبة موجودة (Update Existing)</option>
                          <option value="replace">استبدال كامل للبيانات (Full Replace)</option>
                        </SelectInput>
                      </Field>
                    </Panel>
                  </>
                )}
              </div>
            </div>
          </div>
        </AdminPage>
      </div>
    </div>
  );
}

/** One previewed value, the way the old page rendered it. */
function displayValue(key: string, val: any): ReactNode {
  if (val == null) return "";
  if (key === "sources" || key === "dataSources") {
    const list = Array.isArray(val) ? val : [val];
    return (
      <span className="flex flex-wrap gap-1">
        {list.map((item: any, idx: number) => {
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
                className="font-bold underline"
              >
                {name || url}
              </a>
            );
          }
          return <span key={idx}>{name}</span>;
        })}
      </span>
    );
  }
  if (key === "dlc" || key === "dlcs") {
    const list = Array.isArray(val) ? val : [val];
    const filtered = list.filter((item: any) => {
      if (!item) return false;
      const title = getTextValue(item.name || item.title);
      return Boolean(title && title.trim());
    });
    return filtered.length > 0
      ? filtered.map((item: any) => getTextValue(item.name || item.title)).join(", ")
      : "-";
  }
  if (Array.isArray(val)) {
    return val
      .map((item: any) => getTextValue(item))
      .filter(Boolean)
      .join(", ");
  }
  if (typeof val === "object") return getTextValue(val);
  return String(val);
}

/** The admin's flat material on <html>, for as long as this page is mounted. */
function useAdminFlat() {
  useEffect(() => {
    const root = document.documentElement;
    const had = root.classList.contains("admin-flat");
    root.classList.add("admin-flat");
    return () => {
      if (!had) root.classList.remove("admin-flat");
    };
  }, []);
}
