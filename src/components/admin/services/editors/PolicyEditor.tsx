import { PublishRow } from "./OrderControls";
import { serviceSearch } from "@/lib/service-search";
import { shippedPolicySections } from "@/lib/sitePolicy";
import { FileUp, Plus, ScrollText } from "lucide-react";
import { useState } from "react";

import type { PolicyData, PolicySection } from "@/lib/content";
import type { PolicyParseResultData, ServiceParseResult } from "@/lib/servicesImport";

import {
  Button,
  DataList,
  EmptyState,
  Field,
  Panel,
  Section,
  Sheet,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
  useConfirm,
} from "../../kit";
import { ImageSlotsEditor } from "../../ImageSlotsEditor";
import ServiceImportModal from "../ServiceImportModal";
import { ItemSheetFooter } from "./editorParts";
import { firstLine } from "./editorText";

interface PolicyEditorProps {
  policy: PolicyData;
  onChange: (policy: PolicyData) => void;
  label: string;
}

/**
 * One policy page: its heading and notice, then its clauses as a list —
 * each clause opens in a sheet with its summary line, anchor, text and
 * pictures.
 */
export function PolicyEditor({ policy, onChange, label }: PolicyEditorProps) {
  const [showImportModal, setShowImportModal] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  const [search, setSearch] = useState("");
  const matches = serviceSearch(search);
  const sections = policy.sections || [];
  const rows = sections.filter((s) => matches(s.title_ar, s.summary_ar, s.body_ar, s.anchor));
  const builtIn = new Set(shippedPolicySections().map((s) => s.id));

  const updateField = (field: keyof PolicyData, value: any) => {
    onChange({ ...policy, [field]: value });
  };

  const addSection = () => {
    const newSection: PolicySection = {
      id: "sec-" + Date.now(),
      title_ar: "",
      body_ar: "",
      sort_order: (policy.sections?.length || 0) + 1,
      highlight: false,
    };
    onChange({ ...policy, sections: [...(policy.sections || []), newSection] });
    setNewId(newSection.id);
    setOpenId(newSection.id);
  };

  const updateSection = (id: string, field: keyof PolicySection, value: any) => {
    const newSections = policy.sections.map((s) => (s.id === id ? { ...s, [field]: value } : s));
    onChange({ ...policy, sections: newSections });
  };

  const removeSection = (id: string) => {
    onChange({ ...policy, sections: policy.sections.filter((s) => s.id !== id) });
  };

  const handleImportResult = (result: ServiceParseResult<PolicyParseResultData>) => {
    if (result.data) {
      onChange({
        ...policy,
        title_ar: result.data.title_ar || policy.title_ar,
        title_en: result.data.title_en || policy.title_en,
        subtitle_ar: result.data.subtitle_ar || policy.subtitle_ar,
        subtitle_en: result.data.subtitle_en || policy.subtitle_en,
        version: result.data.version || policy.version,
        effective_date: result.data.effective_date || policy.effective_date,
        important_notices: result.data.important_notices || policy.important_notices,
        contact_note: result.data.contact_note || policy.contact_note,
        // البنود الجديدة تُضاف فوق الموجودة بدل استبدالها
        sections: [
          ...(policy.sections || []),
          ...((result.data.sections || []) as PolicySection[]).filter(
            (s) => !(policy.sections || []).some((existing) => existing.id === s.id),
          ),
        ].map((s, idx) => ({ ...s, sort_order: idx + 1 })),
      });
    }
  };

  const open = sections.find((s) => s.id === openId) ?? null;
  const openIndex = open ? sections.indexOf(open) : -1;

  const closeSheet = () => {
    if (open && open.id === newId && !open.title_ar?.trim() && !open.body_ar?.trim()) {
      removeSection(open.id);
    }
    setOpenId(null);
    setNewId(null);
  };

  const deleteOpen = async () => {
    if (!open) return;
    const ok = await confirm({
      title: `حذف بند «${open.title_ar || "بلا عنوان"}»؟`,
      description: open.anchor
        ? "الروابط التي تشير إلى هذا البند ستفتح أعلى الصفحة."
        : "يُحذف من الصفحة عند الحفظ.",
      confirmLabel: "حذف البند",
    });
    if (!ok) return;
    removeSection(open.id);
    setOpenId(null);
    setNewId(null);
  };

  return (
    <div className="space-y-5">
      <details>
        <summary className="mb-2 cursor-pointer rounded-xl border border-border bg-card p-4 text-sm font-bold">
          عنوان الصفحة والتنبيهات والإصدار
        </summary>
        <Panel title={label} description="رأس الصفحة وما يقرؤه الزبون أولاً.">
          <div className="space-y-4">
            <Field label="العنوان">
              <TextInput
                value={policy.title_ar || ""}
                onChange={(e) => updateField("title_ar", e.target.value)}
              />
            </Field>
            <Field label="الوصف الفرعي">
              <TextInput
                value={policy.subtitle_ar || ""}
                onChange={(e) => updateField("subtitle_ar", e.target.value)}
              />
            </Field>
            <Field label="ملاحظة مهمة" hint="تظهر في أعلى الصفحة قبل البنود.">
              <TextArea
                rows={3}
                value={policy.important_notices || ""}
                onChange={(e) => updateField("important_notices", e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="الإصدار">
              <TextInput
                value={policy.version || ""}
                onChange={(e) => updateField("version", e.target.value)}
              />
            </Field>
            <Field label="آخر تحديث">
              <TextInput
                value={policy.last_updated || ""}
                onChange={(e) => updateField("last_updated", e.target.value)}
              />
            </Field>
          </div>
          <Field label="ملاحظة ختامية">
            <TextArea
              rows={2}
              value={policy.contact_note || ""}
              onChange={(e) => updateField("contact_note", e.target.value)}
            />
          </Field>
        </Panel>
      </details>
      <Section
        title={"البنود (" + rows.length + ")"}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={FileUp}
              onClick={() => setShowImportModal(true)}
            >
              استيراد
            </Button>
            <Button variant="secondary" size="sm" icon={Plus} onClick={addSection}>
              بند جديد
            </Button>
          </>
        }
      >
        <TextInput
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="ابحث في البنود"
          placeholder="ابحث في العناوين والنصوص والروابط"
        />
        <DataList<PolicySection>
          label={`بنود ${label}`}
          rows={rows}
          rowKey={(s) => s.id}
          onRowClick={(s) => setOpenId(s.id)}
          activeKey={openId}
          columns={[
            {
              key: "n",
              header: "#",
              width: "w-[48px]",
              numeric: true,
              cell: (s) => sections.indexOf(s) + 1,
            },
            {
              key: "title",
              header: "البند",
              cell: (s) => (
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.title_ar || "بند بلا عنوان"}</p>
                  <p className="truncate text-[13px] text-muted-foreground">
                    {s.summary_ar || firstLine(s.body_ar) || "بلا نص"}
                  </p>
                </div>
              ),
            },
            {
              key: "anchor",
              header: "الرابط",
              width: "w-[160px]",
              hideBelow: "lg",
              cell: (s) =>
                s.anchor ? (
                  <span dir="ltr" className="text-[13px] text-muted-foreground">
                    #{s.anchor}
                  </span>
                ) : (
                  "—"
                ),
            },
            {
              key: "flag",
              header: "",
              width: "w-[96px]",
              cell: (s) =>
                s.published === false ? (
                  <StatusBadge>مخفي</StatusBadge>
                ) : s.highlight ? (
                  <StatusBadge tone="brand">مهم</StatusBadge>
                ) : null,
            },
          ]}
          card={(s) => ({
            title: `${sections.indexOf(s) + 1}. ${s.title_ar || "بند بلا عنوان"}`,
            subtitle: s.summary_ar || firstLine(s.body_ar, 70) || "بلا نص",
            badge:
              s.published === false ? (
                <StatusBadge>مخفي</StatusBadge>
              ) : s.highlight ? (
                <StatusBadge tone="brand">مهم</StatusBadge>
              ) : undefined,
          })}
          empty={
            <EmptyState
              icon={ScrollText}
              title={search ? "لا بنود تطابق البحث" : "لا بنود بعد"}
              description="أضف بنداً للبدء."
              action={
                <Button variant="secondary" icon={Plus} onClick={addSection}>
                  بند جديد
                </Button>
              }
              compact
            />
          }
        />
      </Section>

      <Sheet
        open={open !== null}
        onOpenChange={(v) => (!v ? closeSheet() : undefined)}
        title={open && open.id === newId ? "بند جديد" : `البند ${openIndex + 1}`}
        description={label}
        size="lg"
        footer={
          <ItemSheetFooter
            onDone={closeSheet}
            onDelete={open && builtIn.has(open.id) ? undefined : () => void deleteOpen()}
            deleteLabel="حذف البند"
          />
        }
      >
        {open ? (
          <div className="space-y-4">
            <PublishRow
              rows={sections}
              item={open}
              label="البند"
              onChange={(updated) => onChange({ ...policy, sections: updated })}
              onPublish={(value) => updateSection(open.id, "published", value)}
            />
            <Field label="عنوان البند" required>
              <TextInput
                value={open.title_ar || ""}
                onChange={(e) => updateSection(open.id, "title_ar", e.target.value)}
              />
            </Field>
            <Field label="بند مهم" inline hint="يُميَّز في الصفحة.">
              <Switch
                checked={open.highlight || false}
                onChange={(on) => updateSection(open.id, "highlight", on)}
              />
            </Field>
            {/*
              One sentence, shown in the summary at the top of the page.

              The clauses that decide whether somebody keeps their game sat
              nine screens down a wall of prose. A customer who reads only
              the summary must still learn not to delete the account.
            */}
            <Field label="ملخص القسم — سطر واحد يظهر أعلى الصفحة">
              <TextInput
                value={open.summary_ar || ""}
                onChange={(e) => updateSection(open.id, "summary_ar", e.target.value)}
                placeholder="جملة واحدة تلخّص البند"
              />
            </Field>
            <Field label="نص البند">
              <TextArea
                rows={7}
                value={open.body_ar || ""}
                onChange={(e) => updateSection(open.id, "body_ar", e.target.value)}
              />
            </Field>
            {/*
              The fragment an order card, a support reply or the FAQ links
              to. Changing it breaks every link already written, so it is
              edited deliberately rather than derived from the title.
            */}
            <Field
              label="مُعرّف الرابط (Anchor)"
              hint="تغييره يكسر الروابط القديمة. أحرف إنجليزية وأرقام وشرطة فقط."
            >
              <TextInput
                dir="ltr"
                value={open.anchor || ""}
                onChange={(e) =>
                  updateSection(
                    open.id,
                    "anchor",
                    e.target.value.replace(/[^a-z0-9-]/gi, "").toLowerCase(),
                  )
                }
                placeholder="warranty"
              />
            </Field>
            <ImageSlotsEditor
              images={open.images}
              onChange={(images) => updateSection(open.id, "images", images)}
              folder="pages"
              label="صور البند (اختياري)"
            />
          </div>
        ) : null}
      </Sheet>

      {showImportModal && (
        <ServiceImportModal
          type="purchase_policy"
          onClose={() => setShowImportModal(false)}
          onImport={handleImportResult}
        />
      )}
      {dialog}
    </div>
  );
}
