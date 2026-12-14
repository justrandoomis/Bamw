/**
 * Knowledge-base editor — the articles the automated support engine answers
 * from. Stored in `settings.kbArticles` and merged on top of the built-in set
 * (an admin article with the same error code always wins).
 *
 * Not mounted by any admin screen at the moment: the support page's
 * problems are edited in «صفحة الدعم» (services/editors/SupportEditor).
 */

import { BrainCircuit, FileUp, Plus, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { ServiceParseResult, TroubleshootingItem } from "@/lib/servicesImport";

import { ImageUploadField } from "./ImageUploadField";
import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  SaveBar,
  Sheet,
  StatusBadge,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
} from "./kit";
import { ItemSheetFooter } from "./services/editors/editorParts";
import { firstLine } from "./services/editors/editorText";
import ServiceImportModal from "./services/ServiceImportModal";

type KbRow = {
  id: string;
  title: string;
  match: string;
  ask: string;
  steps: string;
  errorCodes: string;
  imageUrl: string;
  source?: "admin_chat" | "manual" | "imported";
  confidence?: number;
};

const emptyRow = (): KbRow => ({
  id: `kb_admin_${Math.random().toString(36).slice(2, 8)}`,
  title: "",
  match: "",
  ask: "",
  steps: "",
  errorCodes: "",
  imageUrl: "",
  source: "manual",
});

export default function KbEditor() {
  const [rows, setRows] = useState<KbRow[]>([]);
  const [baseline, setBaseline] = useState("[]");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isMining, setIsMining] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    fetch("/api/data")
      .then((res) => res.json())
      .then((data) => {
        const list = (data?.settings?.kbArticles ?? []) as Partial<KbRow>[];
        const loaded = list.map((row) => ({ ...emptyRow(), ...row }));
        setRows(loaded);
        setBaseline(JSON.stringify(loaded));
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const dirty = JSON.stringify(rows) !== baseline;

  const update = (id: string, patch: Partial<KbRow>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const handleImportResult = (result: ServiceParseResult<TroubleshootingItem[]>) => {
    if (result.data && Array.isArray(result.data)) {
      const converted: KbRow[] = result.data.map((item) => ({
        id: item.id || `kb_admin_${Math.random().toString(36).slice(2, 8)}`,
        title: item.title || "",
        match: item.keywords || "",
        ask: item.ask || "",
        steps: Array.isArray(item.steps) ? item.steps.join("\n") : String(item.steps || ""),
        errorCodes: item.errorCodes || "",
        imageUrl: item.imageUrl || "",
        source: "imported",
      }));
      setRows((current) => [...current, ...converted]);
    }
  };

  const mineFromResolvedChats = async () => {
    setIsMining(true);
    try {
      const res = await fetch("/api/admin/knowledge-base?action=mine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.articles) {
        // The server stored them already: this is the saved state now.
        setRows(data.articles);
        setBaseline(JSON.stringify(data.articles));
        toast.success(`أُضيف ${data.minedCount || 0} حل من ردود المشرفين`);
      } else {
        toast.error(data.error || "تعذّر التعلم من المحادثات الآن");
      }
    } catch {
      toast.error("تعذّر التعلم من المحادثات. حاول مرة أخرى.");
    } finally {
      setIsMining(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: { kbArticles: rows.filter((row) => row.title.trim()) },
        }),
      });
      if (res.ok) {
        const kept = rows.filter((row) => row.title.trim());
        setRows(kept);
        setBaseline(JSON.stringify(kept));
        toast.success("تم الحفظ");
      } else {
        setSaveError("تعذّر الحفظ. حاول مرة أخرى.");
      }
    } catch {
      setSaveError("تعذّر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const addRow = () => {
    const row = emptyRow();
    setRows((current) => [...current, row]);
    setOpenId(row.id);
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      `${row.title} ${row.match} ${row.errorCodes}`.toLowerCase().includes(term),
    );
  }, [rows, search]);

  const open = rows.find((row) => row.id === openId) ?? null;

  const deleteOpen = async () => {
    if (!open) return;
    const ok = await confirm({
      title: `حذف «${open.title || "مشكلة بلا عنوان"}»؟`,
      description: "لن يقترحها المساعد بعد الحفظ.",
      confirmLabel: "حذف المشكلة",
    });
    if (!ok) return;
    setRows((current) => current.filter((row) => row.id !== open.id));
    setOpenId(null);
  };

  return (
    <AdminPage
      title="قاعدة الحلول"
      count={rows.length}
      subtitle="ما يجيب منه المساعد الآلي. يتعلم فقط من ردود المشرفين بعد إغلاق المحادثة، بلا بيانات حساسة."
      primaryAction={dirty ? undefined : { label: "مشكلة جديدة", icon: Plus, onClick: addRow }}
      secondaryActions={[
        {
          label: isMining ? "جارٍ التعلم من المحادثات…" : "تعلّم من ردود المشرفين",
          icon: BrainCircuit,
          disabled: isMining || dirty,
          onSelect: () => void mineFromResolvedChats(),
        },
        { label: "استيراد قالب", icon: FileUp, onSelect: () => setShowImportModal(true) },
      ]}
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث بالعنوان أو رمز الخطأ" }}
        />
      }
    >
      <DataList<KbRow>
        label="قاعدة الحلول"
        rows={visible}
        loading={loading}
        rowKey={(row) => row.id}
        onRowClick={(row) => setOpenId(row.id)}
        activeKey={openId}
        columns={[
          {
            key: "title",
            header: "المشكلة",
            cell: (row) => (
              <div className="min-w-0">
                <p className="truncate font-semibold">{row.title || "مشكلة بلا عنوان"}</p>
                <p className="truncate text-[13px] text-muted-foreground">
                  {firstLine(row.steps) || "بلا خطوات حل"}
                </p>
              </div>
            ),
          },
          {
            key: "codes",
            header: "رموز الأخطاء",
            width: "w-[200px]",
            hideBelow: "lg",
            cell: (row) =>
              row.errorCodes ? (
                <span dir="ltr" className="text-[13px] text-muted-foreground">
                  {row.errorCodes}
                </span>
              ) : (
                "—"
              ),
          },
          {
            key: "source",
            header: "المصدر",
            width: "w-[150px]",
            cell: (row) =>
              row.source === "admin_chat" ? (
                <StatusBadge tone="info">من رد مشرف</StatusBadge>
              ) : row.source === "imported" ? (
                <StatusBadge tone="neutral">مستورد</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">يدوي</StatusBadge>
              ),
          },
        ]}
        card={(row) => ({
          title: row.title || "مشكلة بلا عنوان",
          subtitle: firstLine(row.steps, 70) || "بلا خطوات حل",
          meta: row.errorCodes ? <span dir="ltr">{row.errorCodes}</span> : undefined,
          badge:
            row.source === "admin_chat" ? (
              <StatusBadge tone="info">من رد مشرف</StatusBadge>
            ) : undefined,
        })}
        empty={
          rows.length === 0 ? (
            <EmptyState
              icon={Wrench}
              title="لا حلول بعد"
              description="أضف مشكلة وحلها، أو تعلّم من ردود المشرفين."
            />
          ) : (
            <EmptyState title="لا نتائج" compact />
          )
        }
      />

      <Sheet
        open={open !== null}
        onOpenChange={(v) => (!v ? setOpenId(null) : undefined)}
        title={open?.title || "مشكلة جديدة"}
        size="lg"
        footer={
          <ItemSheetFooter
            onDone={() => setOpenId(null)}
            onDelete={() => void deleteOpen()}
            deleteLabel="حذف المشكلة"
          />
        }
      >
        {open ? (
          <div className="space-y-4">
            <Field label="عنوان المشكلة" required hint="مشكلة بلا عنوان لا تُحفظ.">
              <TextInput
                value={open.title}
                onChange={(e) => update(open.id, { title: e.target.value })}
                placeholder="مثال: الحساب لا يقبل تسجيل الدخول"
              />
            </Field>
            <Field label="كلمات يكتبها الزبون" hint="افصل بينها بفاصلة.">
              <TextInput
                value={open.match}
                onChange={(e) => update(open.id, { match: e.target.value })}
                placeholder="مايدخل، الباس غلط، cant login"
              />
            </Field>
            <Field label="سؤال قبل الحل" hint="اختياري.">
              <TextInput
                value={open.ask}
                onChange={(e) => update(open.id, { ask: e.target.value })}
              />
            </Field>
            <Field label="خطوات الحل" hint="خطوة في كل سطر.">
              <TextArea
                rows={6}
                value={open.steps}
                onChange={(e) => update(open.id, { steps: e.target.value })}
              />
            </Field>
            <Field label="رموز الأخطاء" hint="افصل بينها بفاصلة.">
              <TextInput
                dir="ltr"
                value={open.errorCodes}
                onChange={(e) => update(open.id, { errorCodes: e.target.value })}
                placeholder="2124-4508, 2137-8056"
              />
            </Field>
            <ImageUploadField
              label="صورة توضيحية (اختياري)"
              value={open.imageUrl}
              onChange={(url) => update(open.id, { imageUrl: url })}
              folder="support"
              aspect="video"
            />
          </div>
        ) : null}
      </Sheet>

      {showImportModal && (
        <ServiceImportModal
          type="troubleshooting"
          onClose={() => setShowImportModal(false)}
          onImport={(res) => {
            handleImportResult(res as any);
            setShowImportModal(false);
          }}
        />
      )}

      <SaveBar
        dirty={dirty}
        saving={saving}
        error={saveError}
        onSave={() => void save()}
        onDiscard={() => {
          setSaveError(null);
          setRows(JSON.parse(baseline) as KbRow[]);
        }}
      />
      {dialog}
    </AdminPage>
  );
}
