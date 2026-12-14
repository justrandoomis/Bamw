import { useState, useEffect } from "react";
import { AlertTriangle, Play, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  AdminPage,
  Count,
  Field,
  Panel,
  SelectInput,
  StatRow,
  StatTile,
  Switch,
  formatCount,
  formatRelative,
  useConfirm,
} from "./kit";
import { Notice, ProgressBar } from "./catalog/parts";

interface MigrationState {
  status: "idle" | "running" | "completed" | "error";
  lastRunAt: string;
  totalProducts: number;
  processedProducts: number;
  totalConverted: number;
  totalFailed: number;
  cursor: number;
  errors: string[];
}

/**
 * Moves every product picture to WebP in the shop's own storage, a batch at
 * a time. The admin's question here is «how far is it, and should I press
 * go?» — so the progress and the one button come first, the settings after.
 */
export function ImageMigrationPanel() {
  const { confirm, dialog } = useConfirm();
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [runningBatch, setRunningBatch] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const [batchSize, setBatchSize] = useState<number>(25);
  const [data, setData] = useState<{
    state: MigrationState;
    totalProductsInStore: number;
    productsNeedingMigration: number;
    totalImagesNeedingMigration: number;
  } | null>(null);

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/migrate-images");
      if (!res.ok) throw new Error("فشل استرجاع حالة الترحيل");
      const json = await res.json();
      setData(json);
      setLoadFailed(false);
    } catch (err: any) {
      console.error(err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchStatus();
  }, []);

  const runBatch = async (reset = false) => {
    try {
      setRunningBatch(true);
      const res = await fetch("/api/admin/migrate-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize, reset }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "فشل تنفيذ حزمة الترحيل");
      }

      const result = await res.json();
      toast.success(
        `عولج ${formatCount(result.batchProcessed)} منتج وحُوّلت ${formatCount(result.batchConverted)} صورة.`,
      );
      await fetchStatus();

      if (autoRun && !result.isComplete) {
        setTimeout(() => runBatch(false), 500);
      } else if (result.isComplete) {
        setAutoRun(false);
        toast.success("اكتمل تحويل كل صور المنتجات إلى WebP.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "حدث خطأ أثناء معالجة الصور");
      setAutoRun(false);
    } finally {
      setRunningBatch(false);
    }
  };

  const restart = async () => {
    const ok = await confirm({
      title: "البدء من الصفر؟",
      description: "يعود الفحص إلى أول منتج ويمرّ على الكل من جديد. الصور المحوّلة تبقى كما هي.",
      confirmLabel: "البدء من الصفر",
      tone: "default",
    });
    if (ok) void runBatch(true);
  };

  const state = data?.state;
  const total = data?.totalProductsInStore ?? 0;
  const cursor = state?.cursor ?? 0;
  const firstLoad = loading && !data;

  return (
    <AdminPage
      title="صور المنتجات"
      subtitle="تحويل صور المنتجات إلى WebP وحفظها في تخزين المتجر، دفعة بعد دفعة."
      width="narrow"
      primaryAction={{
        label: runningBatch ? "جارٍ التحويل…" : cursor > 0 ? "متابعة التحويل" : "بدء التحويل",
        icon: Play,
        loading: runningBatch,
        disabled: firstLoad,
        onClick: () => void runBatch(false),
      }}
      secondaryActions={[
        {
          label: "تحديث الحالة",
          icon: RefreshCw,
          disabled: loading || runningBatch,
          onSelect: () => void fetchStatus(),
        },
        {
          label: "البدء من الصفر",
          icon: RotateCcw,
          disabled: runningBatch,
          separated: true,
          onSelect: () => void restart(),
        },
      ]}
    >
      <div className="space-y-6">
        {loadFailed ? (
          <Notice tone="danger" title="تعذّرت قراءة الحالة">
            الأرقام أدناه قد تكون قديمة. اختر «تحديث الحالة» من القائمة ⋯.
          </Notice>
        ) : null}

        <StatRow columns={3}>
          <StatTile
            label="بانتظار التحويل"
            value={<Count value={data?.productsNeedingMigration ?? 0} />}
            hint="منتج"
            tone={(data?.productsNeedingMigration ?? 0) > 0 ? "warning" : undefined}
            loading={firstLoad}
          />
          <StatTile
            label="صور حُوّلت"
            value={<Count value={state?.totalConverted ?? 0} />}
            loading={firstLoad}
          />
          <StatTile label="منتجات المتجر" value={<Count value={total} />} loading={firstLoad} />
        </StatRow>

        <Panel title="التقدم">
          <div className="space-y-3">
            <ProgressBar
              value={cursor}
              total={total}
              label={`فُحص ${formatCount(cursor)} من ${formatCount(total)} منتج`}
            />
            {state?.lastRunAt ? (
              <p className="text-[13px] text-muted-foreground">
                آخر تشغيل {formatRelative(state.lastRunAt)}
                {state.totalFailed ? ` · ${formatCount(state.totalFailed)} صورة تعذّر تحويلها` : ""}
              </p>
            ) : null}
          </div>
        </Panel>

        <Panel title="طريقة التشغيل">
          <div className="space-y-4">
            <Field label="حجم الدفعة" hint="25 منتجاً هو الأنسب لمعظم الأوقات.">
              <SelectInput value={batchSize} onChange={(e) => setBatchSize(Number(e.target.value))}>
                <option value={10}>10 منتجات</option>
                <option value={25}>25 منتجاً</option>
                <option value={50}>50 منتجاً</option>
                <option value={100}>100 منتج</option>
              </SelectInput>
            </Field>
            <Field
              label="متابعة تلقائية حتى النهاية"
              inline
              hint="بعد كل دفعة تبدأ التالية وحدها. أبقِ الصفحة مفتوحة."
            >
              <Switch checked={autoRun} onChange={setAutoRun} />
            </Field>
          </div>
        </Panel>

        {state?.errors && state.errors.length > 0 ? (
          <Panel
            title={`ملاحظات المعالجة (${formatCount(state.errors.length)})`}
            description="لا توقف التحويل."
            flush
          >
            <ul
              className="max-h-56 divide-y divide-border overflow-y-auto text-[12.5px] text-muted-foreground"
              dir="ltr"
            >
              {state.errors.map((err, i) => (
                <li key={i} className="flex items-start gap-2 px-4 py-2 [overflow-wrap:anywhere]">
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--adm-warning-ink)]"
                    aria-hidden="true"
                  />
                  {err}
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <Panel title="كيف يعمل">
          <ul className="list-disc space-y-1.5 ps-5 text-[13.5px] leading-relaxed text-muted-foreground">
            <li>تُحوَّل الصورة وتُرفع ويُتأكد من وجودها قبل تحديث المنتج.</li>
            <li>لا تُحذف صورة قديمة يستعملها منتج آخر.</li>
            <li>الصورة المكررة تُحفظ مرة واحدة فقط.</li>
          </ul>
        </Panel>
      </div>

      {dialog}
    </AdminPage>
  );
}
