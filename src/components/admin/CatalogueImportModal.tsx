import { useRef, useState } from "react";
import { Upload } from "lucide-react";

import { Button, Checkbox, Sheet, formatCount } from "./kit";
import { FilePick, Notice, ProgressBar, Steps } from "./catalog/parts";

import {
  duplicateNames,
  parseCatalogueCsv,
  type CatalogueParseResult,
  type CatalogueRow,
} from "@/lib/catalogueImport";

/**
 * Importing the supplier price list.
 *
 * The file is read and parsed **here**, in the browser, by the same function
 * the server uses — so what the owner is shown before pressing the button is
 * what the server will do, not a second implementation that can disagree with
 * it. Then it is posted back a batch at a time, because fifteen hundred rows
 * is more than one Worker request can finish.
 *
 * Two deliberate frictions:
 *
 * The preview runs first and writes nothing. Publishing fifteen hundred
 * products is not an action to discover the shape of by doing it, and «سيتم
 * إنشاء ١٥٣٠ وتحديث ٠» before the fact is the difference between an import and
 * an accident.
 *
 * Every row the parser refused is listed with its line number and its name. A
 * count of 1,527 out of 1,530 with no way to see which three is how a game
 * goes missing from a shop and nobody can say which one.
 */

const BATCH_SIZE = 100;

/** A 5xx is worth trying again; a 400 means the batch itself is wrong. */
const RETRIES = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface BatchResponse {
  created?: number;
  updated?: number;
  skipped?: number;
  results?: Array<{ line: number; name: string; outcome: string; reason?: string }>;
  error?: string;
}

interface RunTotals {
  created: number;
  updated: number;
  skipped: number;
  failures: Array<{ line: number; name: string; reason: string }>;
}

/** What a batch came back as, with the status kept rather than thrown away. */
type BatchAttempt =
  | { ok: true; payload: BatchResponse }
  | { ok: false; status: number; message: string; retryable: boolean };

/**
 * One batch, with the response read as text before anything tries to parse it.
 *
 * This is where the owner's run actually died. The old code called
 * `response.json()` *before* checking `response.ok`, so when Cloudflare
 * answered 503 with its own HTML error page the parser threw first — and what
 * reached the screen was Safari's words for a broken JSON document, «The string
 * did not match the expected pattern», about a server error that had nothing to
 * do with JSON. A status is a fact; it is read first and reported as itself.
 */
async function postBatch(payload: unknown): Promise<BatchAttempt> {
  let response: Response;
  try {
    response = await fetch("/api/admin/catalogue-import", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // The request never completed: no status to report, and worth retrying.
    return { ok: false, status: 0, message: "تعذّر الوصول إلى الخادم", retryable: true };
  }

  const raw = await response.text().catch(() => "");
  let parsed: BatchResponse | null = null;
  try {
    parsed = raw ? (JSON.parse(raw) as BatchResponse) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    /*
      A 503 from Cloudflare is the Worker being cut off mid-request — usually
      because it ran out of CPU — and the next attempt very often succeeds. A
      400 is this batch being wrong and will be wrong again.
    */
    const retryable = response.status === 0 || response.status >= 500 || response.status === 429;
    /*
      Keep the number on Cloudflare's own error page.

      The browser had it and threw it away for a generic sentence, which is why
      the owner's screenshot of a failed batch could not say *why* the batch
      failed. `1102` is "exceeded resource limits" — CPU or memory — and `1101`
      is an exception the Worker threw; they call for opposite fixes, and the
      page carries whichever it is. `cf-ray` identifies the exact request in
      Cloudflare's own logs.

      An error page has no product and no customer on it, so showing it here
      keeps nothing it should not.
    */
    const cfCode = (raw.match(/Error\s*(\d{4})/) || [])[1] || "";
    const ray = response.headers.get("cf-ray") || "";
    const edge = [cfCode && `Cloudflare ${cfCode}`, ray && `ray ${ray}`]
      .filter(Boolean)
      .join(" · ");
    const detail =
      parsed?.error ||
      (raw.trimStart().startsWith("<")
        ? `ردّ الخادم صفحة خطأ بدل البيانات${edge ? ` (${edge})` : ""}`
        : raw.slice(0, 120).trim());
    return {
      ok: false,
      status: response.status,
      message: `HTTP ${response.status}${detail ? ` — ${detail}` : ""}`,
      retryable,
    };
  }
  if (!parsed) {
    return {
      ok: false,
      status: response.status,
      message: "ردّ غير مفهوم من الخادم",
      retryable: true,
    };
  }
  return { ok: true, payload: parsed };
}

export default function CatalogueImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}) {
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<CatalogueParseResult | null>(null);
  const [phase, setPhase] = useState<"idle" | "previewing" | "applying" | "done">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [preview, setPreview] = useState<RunTotals | null>(null);
  const [applied, setApplied] = useState<RunTotals | null>(null);
  const [error, setError] = useState("");
  /*
    Where to pick up after a run that stopped.

    Every batch is an upsert and the import only ever adds, so resuming is the
    same action as starting — but starting again re-posts a thousand rows the
    server will only answer «موجود مسبقاً» to, and the owner watching the bar
    cannot tell that from no progress at all. Remembering the batch that failed
    makes the retry cost what is left rather than the whole file.
  */
  const [resumeAt, setResumeAt] = useState(0);
  /*
    Off by default, and a separate decision from importing.

    The import only ever adds games; a game already in the shop is left exactly
    as it is, because the shop is where somebody decided it should be hidden,
    out of stock, or priced differently. Ticking this lets the sheet move the
    price and the cost of listings this importer created — and nothing else, on
    nothing else.
  */
  const [refreshPrices, setRefreshPrices] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const readFile = async (file: File) => {
    setError("");
    setPreview(null);
    setApplied(null);
    setResumeAt(0);
    setPhase("idle");
    try {
      const text = await file.text();
      const result = parseCatalogueCsv(text);
      setFileName(file.name);
      setParsed(result);
      if (result.rows.length === 0 && result.issues.length > 0) {
        setError(result.issues[0]!.message);
      }
    } catch {
      setError("تعذّرت قراءة الملف");
    }
  };

  /**
   * Posts the rows in batches and adds up what came back.
   *
   * A batch that fails is retried before the run gives up: a 503 is the Worker
   * being cut off, not the file being wrong, and the previous version turned
   * one of those into a dead run with fourteen batches left. When it does give
   * up it says which batch and with what status, remembers where to resume, and
   * still runs the compaction — what was written stays written, and leaving the
   * granular rows behind is what makes the *next* load of the shop slower.
   */
  const run = async (rows: CatalogueRow[], apply: boolean, from = 0): Promise<RunTotals | null> => {
    const totals: RunTotals = { created: 0, updated: 0, skipped: 0, failures: [] };
    const batches = Math.ceil(rows.length / BATCH_SIZE);
    setProgress({ done: from, total: batches });

    for (let i = from; i < batches; i++) {
      const slice = rows.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
      let attempt: BatchAttempt | null = null;
      for (let tries = 0; tries < RETRIES; tries++) {
        attempt = await postBatch({
          rows: slice,
          apply,
          mode: refreshPrices ? "refresh-prices" : "create-only",
        });
        if (attempt.ok || !attempt.retryable) break;
        /*
          Long enough for an overloaded Worker to have finished whatever was
          holding it. Two seconds, then four.
        */
        if (tries < RETRIES - 1) await sleep(2000 * 2 ** tries);
      }

      if (!attempt || !attempt.ok) {
        setResumeAt(i);
        setError(
          `توقف عند الدفعة ${i + 1} من ${batches}: ${attempt?.message ?? "خطأ غير معروف"}` +
            (apply ? ` — ما حُفظ محفوظ، واضغط «إكمال من حيث توقف» للمتابعة.` : ""),
        );
        if (apply) await compact();
        return null;
      }

      const payload = attempt.payload;
      totals.created += Number(payload.created ?? 0);
      totals.updated += Number(payload.updated ?? 0);
      totals.skipped += Number(payload.skipped ?? 0);
      for (const row of payload.results ?? []) {
        if (row.outcome === "skipped") {
          totals.failures.push({
            line: row.line,
            name: row.name,
            reason: row.reason || "غير معروف",
          });
        }
      }
      setProgress({ done: i + 1, total: batches });
    }

    if (apply) {
      setResumeAt(0);
      await compact();
    }
    return totals;
  };

  /*
    The sweep that follows a run, successful or not.

    Earlier versions of this importer saved each product as its own granular
    row, and those are read and re-parsed on every cold load of the shop until
    a full write folds them in. The endpoint no longer writes them, but the
    rows an interrupted run left are still there — and the run that leaves them
    is exactly the run that used to skip this step.

    A failure here is reported and nothing else: the games are saved and
    correct either way.
  */
  const compact = async () => {
    const attempt = await postBatch({ finalize: true });
    if (!attempt.ok) {
      setError(
        (previous) =>
          `${previous ? `${previous} ` : ""}حُفظت الألعاب، لكن فشلت خطوة الدمج النهائية (${
            attempt.message
          }). أعد تشغيل الاستيراد لإتمامها — لن يُنشئ نسخاً مكررة.`,
      );
    }
  };

  const startPreview = async () => {
    if (!parsed?.rows.length) return;
    setPhase("previewing");
    setError("");
    const totals = await run(parsed.rows, false);
    setPreview(totals);
    setPhase("idle");
  };

  const startApply = async (from = 0) => {
    if (!parsed?.rows.length) return;
    setPhase("applying");
    setError("");
    const totals = await run(parsed.rows, true, from);
    if (totals) {
      setApplied(totals);
      setPhase("done");
      onImported();
    } else {
      /*
        The rows that did land are in the shop whatever happens next, so the
        table behind the modal is already out of date.
      */
      onImported();
      setPhase("idle");
    }
  };

  const busy = phase === "previewing" || phase === "applying";
  const dupes = parsed ? duplicateNames(parsed.rows) : [];

  const step = applied ? 3 : phase === "applying" || preview ? 2 : parsed?.rows.length ? 1 : 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title="استيراد قائمة الألعاب من ملف CSV"
      description="الاستيراد يضيف ولا يعدّل: أي لعبة موجودة تُترك كما هي."
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {applied ? "إغلاق" : "إلغاء"}
          </Button>
          {applied ? null : resumeAt > 0 ? (
            /*
              Offered only after a run stopped, and it continues rather than
              starting over: the batches already written would all come back
              «موجود مسبقاً», which costs the owner the whole file again to
              learn nothing.
            */
            <Button
              variant="primary"
              block
              loading={phase === "applying"}
              onClick={() => void startApply(resumeAt)}
              disabled={busy}
            >
              إكمال من حيث توقف (الدفعة {resumeAt + 1})
            </Button>
          ) : preview ? (
            <>
              <Button onClick={() => void startPreview()} disabled={busy || !parsed?.rows.length}>
                فحص بدون كتابة
              </Button>
              {/*
                The apply button waits for the preview. Publishing fifteen
                hundred products to a live shop is not something to be one
                mis-click away from, and the preview costs nothing but the
                time it takes.
              */}
              <Button
                variant="primary"
                block
                icon={Upload}
                loading={phase === "applying"}
                onClick={() => void startApply()}
                disabled={busy}
              >
                استيراد ونشر
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              block
              loading={phase === "previewing"}
              onClick={() => void startPreview()}
              disabled={busy || !parsed?.rows.length}
            >
              فحص بدون كتابة
            </Button>
          )}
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

        <FilePick
          id="catalogue-import-file"
          accept=".csv,text/csv"
          inputRef={fileRef}
          disabled={busy}
          fileName={fileName}
          prompt="اختر ملف CSV"
          hint="تُنشر كل لعبة باسمها وسعر حساب الأوفلاين فقط. التكلفة وبيانات المورّد للأدمن وحده."
          onFile={(file) => void readFile(file)}
        />

        {parsed ? (
          <>
            <Notice
              tone={parsed.issues.length > 0 || dupes.length > 0 ? "warning" : "info"}
              title={
                `قُرئ ${formatCount(parsed.rows.length)} صف صالح` +
                (parsed.issues.length > 0
                  ? ` — و${formatCount(parsed.issues.length)} صف مرفوض`
                  : "")
              }
            >
              <span className="block [overflow-wrap:anywhere]">
                الأعمدة: {parsed.headers.join(" · ")}
              </span>
              {dupes.length > 0 ? (
                <span className="mt-1 block">
                  اسم مكرر في الملف ({dupes.length}): {dupes.slice(0, 5).join("، ")} — سيُحفظ آخر صف
                  فقط لكل اسم.
                </span>
              ) : null}
            </Notice>

            {parsed.issues.length > 0 ? (
              <details className="rounded-xl border border-border bg-card">
                <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[13.5px] font-bold text-[var(--adm-danger-ink)]">
                  الصفوف المرفوضة ({formatCount(parsed.issues.length)}) — اضغط لعرضها
                </summary>
                <ul className="max-h-48 divide-y divide-border overflow-y-auto border-t border-border text-[12.5px]">
                  {parsed.issues.map((issue, i) => (
                    <li key={`${issue.line}-${i}`} className="px-4 py-2">
                      سطر {issue.line}: <span dir="auto">{issue.name || "—"}</span> —{" "}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <label className="flex cursor-pointer items-start gap-1 rounded-xl border border-border bg-card p-3 text-[13px] leading-relaxed">
              <Checkbox
                checked={refreshPrices}
                disabled={busy || Boolean(applied)}
                label="حدِّث أسعار الألعاب الموجودة أيضاً"
                onChange={(checked) => {
                  setRefreshPrices(checked);
                  // The preview described the other mode; it is no longer true.
                  setPreview(null);
                }}
              />
              <span className="pt-2.5">
                <strong className="block text-[14px]">حدِّث أسعار الألعاب الموجودة أيضاً</strong>
                <span className="text-muted-foreground">
                  بدون هذا الخيار تُضاف الألعاب الجديدة فقط ولا يُمسّ أي منتج موجود. مع تفعيله
                  يُحدَّث سعر البيع والتكلفة للألعاب التي أنشأها هذا الاستيراد فقط — ولا يتغيّر
                  الإخفاء ولا المخزون ولا الخيارات ولا أي منتج أضفته يدوياً.
                </span>
              </span>
            </label>
          </>
        ) : null}

        {busy ? (
          <ProgressBar
            value={progress.done}
            total={progress.total}
            label={`${phase === "previewing" ? "جارٍ الفحص" : "جارٍ الاستيراد"} — دفعة ${progress.done} من ${progress.total}`}
          />
        ) : null}

        {preview && !applied ? (
          <Notice tone="info" title="نتيجة الفحص — لم يُكتب شيء بعد">
            ستُنشأ {formatCount(preview.created)} لعبة جديدة، وسيُحدَّث{" "}
            {formatCount(preview.updated)} موجودة، وسيُترك {formatCount(preview.skipped)} كما هو.
          </Notice>
        ) : null}

        {applied ? (
          <Notice tone="success" title="تم الاستيراد">
            أُنشئت {formatCount(applied.created)} لعبة، وحُدّثت {formatCount(applied.updated)}،
            وتُركت {formatCount(applied.skipped)} كما هي.
            {applied.failures.length > 0 ? (
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-[12.5px]">
                {applied.failures.map((f, i) => (
                  <li key={`${f.line}-${i}`}>
                    سطر {f.line}: <span dir="auto">{f.name}</span> — {f.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </Notice>
        ) : null}

        {error ? (
          <Notice tone="danger">
            <span className="[overflow-wrap:anywhere]">{error}</span>
          </Notice>
        ) : null}
      </div>
    </Sheet>
  );
}
