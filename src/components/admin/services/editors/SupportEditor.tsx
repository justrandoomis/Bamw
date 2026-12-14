import { FileUp, Plus, Wrench } from "lucide-react";
import { useMemo, useState } from "react";

import type { SupportData } from "@/lib/content";
import type {
  ContactParseResultData,
  ServiceParseResult,
  TroubleshootingItem,
} from "@/lib/servicesImport";

import {
  Button,
  DataList,
  EmptyState,
  Field,
  FormSection,
  Panel,
  Segmented,
  Sheet,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
} from "../../kit";
import { ImageUploadField } from "../../ImageUploadField";
import ServiceImportModal from "../ServiceImportModal";
import { ItemSheetFooter, ListActions } from "./editorParts";
import { firstLine } from "./editorText";

interface SupportEditorProps {
  support: SupportData;
  onChange: (support: SupportData) => void;
  kbArticles?: any[];
  onChangeKbArticles?: (articles: any[]) => void;
}

type Tab = "problems" | "channels" | "general";

/**
 * The support page in three parts: the problems the assistant and the page
 * answer (a list, one problem per sheet), the ways to reach the shop, and
 * the page's own words.
 */
export function SupportEditor({
  support,
  onChange,
  kbArticles = [],
  onChangeKbArticles,
}: SupportEditorProps) {
  const [showImportModal, setShowImportModal] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("problems");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  const updateField = (field: keyof SupportData, value: any) => {
    onChange({ ...support, [field]: value });
  };

  // --- KB Problems Management ---
  const addProblem = () => {
    const newId = `kb_admin_${Math.random().toString(36).slice(2, 8)}`;
    const newProblem = {
      id: newId,
      title: "",
      category: "مشاكل عامة",
      match: "",
      ask: "",
      steps: "",
      errorCodes: "",
      imageUrl: "",
    };
    if (onChangeKbArticles) {
      onChangeKbArticles([...(kbArticles || []), newProblem]);
    }
    setNewId(newId);
    setOpenId(newId);
  };

  const updateProblem = (id: string, patch: any) => {
    if (!onChangeKbArticles) return;
    onChangeKbArticles(
      (kbArticles || []).map((art) => (art.id === id ? { ...art, ...patch } : art)),
    );
  };

  const removeProblem = (id: string) => {
    if (!onChangeKbArticles) return;
    onChangeKbArticles((kbArticles || []).filter((art) => art.id !== id));
  };

  // --- Contact / Channels Import Handler ---
  const handleContactImport = (result: ServiceParseResult<ContactParseResultData>) => {
    const d = result.data;
    if (!d) return;
    const pick = (next: string | undefined, current: any) =>
      next && next.trim() ? next : current || "";

    onChange({
      ...support,
      hero_title_ar: pick(d.hero_title_ar, support.hero_title_ar),
      hero_title_en: pick(d.hero_title_en, support.hero_title_en),
      hero_subtitle_ar: pick(d.hero_subtitle_ar, support.hero_subtitle_ar),
      hero_subtitle_en: pick(d.hero_subtitle_en, support.hero_subtitle_en),
      support_intro_ar: pick(d.support_intro_ar, support.support_intro_ar),
      support_intro_en: pick(d.support_intro_en, support.support_intro_en),
      email: pick(d.email, support.email),
      phone: pick(d.phone, support.phone),
      whatsapp: pick(d.whatsapp, support.whatsapp),
      telegram: pick(d.telegram, support.telegram),
      chat_link: pick(d.chat_link, support.chat_link),
      status_message_ar: pick(d.status_message_ar, support.status_message_ar),
      status_message_en: pick(d.status_message_en, support.status_message_en),
      emergency_notice_ar: pick(d.emergency_notice_ar, support.emergency_notice_ar),
      working_hours_ar: pick(d.working_hours_ar, support.working_hours_ar),
      working_hours_en: pick(d.working_hours_en, support.working_hours_en),
      // القنوات والخدمات الجديدة تُضاف فوق الموجودة
      channels: [
        ...((support.channels || []) as any[]),
        ...((d.channels || []) as any[]).filter(
          (c) =>
            !(support.channels || []).some((ex: any) => ex.id === c.id || ex.value === c.value),
        ),
      ] as any,
      services: [
        ...((support.services || []) as any[]),
        ...((d.services || []) as any[]).filter(
          (sv) =>
            !(support.services || []).some(
              (ex: any) => ex.id === sv.id || ex.title_ar === sv.title_ar,
            ),
        ),
      ] as any,
    });
  };

  // --- Import Handler ---
  const handleImportResult = (result: ServiceParseResult<TroubleshootingItem[]>) => {
    if (result.data && Array.isArray(result.data) && onChangeKbArticles) {
      const converted = result.data.map((item) => ({
        id: item.id || `kb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: item.title,
        category: item.category || "مشاكل عامة",
        match: item.keywords || "",
        ask: item.ask || "",
        steps: Array.isArray(item.steps) ? item.steps.join("\n") : String(item.steps || ""),
        errorCodes: item.errorCodes || "",
        imageUrl: item.imageUrl || "",
      }));
      onChangeKbArticles([...(kbArticles || []), ...converted]);
    }
  };

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return kbArticles;
    return kbArticles.filter((art) =>
      `${art.title ?? ""} ${art.match ?? ""} ${art.errorCodes ?? ""}`.toLowerCase().includes(term),
    );
  }, [kbArticles, search]);

  const open = kbArticles.find((art) => art.id === openId) ?? null;

  const closeSheet = () => {
    if (
      open &&
      open.id === newId &&
      !String(open.title ?? "").trim() &&
      !String(open.steps ?? "").trim()
    ) {
      removeProblem(open.id);
    }
    setOpenId(null);
    setNewId(null);
  };

  const deleteOpen = async () => {
    if (!open) return;
    const ok = await confirm({
      title: `حذف «${open.title || "مشكلة بلا عنوان"}»؟`,
      description: "لن يقترحها المساعد ولا صفحة الدعم بعد الحفظ.",
      confirmLabel: "حذف المشكلة",
    });
    if (!ok) return;
    removeProblem(open.id);
    setOpenId(null);
    setNewId(null);
  };

  return (
    <div className="space-y-4">
      <Segmented<Tab>
        label="جزء الصفحة"
        value={activeTab}
        onChange={setActiveTab}
        block
        className="md:max-w-md"
        options={[
          { value: "problems", label: "المشاكل", count: kbArticles?.length || 0 },
          { value: "channels", label: "التواصل" },
          { value: "general", label: "النصوص" },
        ]}
      />

      {/* 1. Problems */}
      {activeTab === "problems" && (
        <div className="space-y-3">
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            يتعرّف بها المساعد الآلي وصفحة الدعم على المشكلة ورمز الخطأ ويرشدان الزبون للحل.
          </p>
          <ListActions
            phone
            addLabel="مشكلة جديدة"
            onAdd={addProblem}
            onImport={() => setShowImportModal(true)}
          />
          <Toolbar
            search={{
              value: search,
              onChange: setSearch,
              placeholder: "ابحث بالعنوان أو رمز الخطأ",
            }}
            actions={
              <ListActions
                addLabel="مشكلة جديدة"
                onAdd={addProblem}
                onImport={() => setShowImportModal(true)}
              />
            }
          />
          <DataList<any>
            label="المشاكل وحلولها"
            rows={rows}
            rowKey={(art) => String(art.id)}
            onRowClick={(art) => setOpenId(art.id)}
            activeKey={openId}
            columns={[
              {
                key: "title",
                header: "المشكلة",
                cell: (art) => (
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{art.title || "مشكلة بلا عنوان"}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {firstLine(art.steps) || "بلا خطوات حل"}
                    </p>
                  </div>
                ),
              },
              {
                key: "codes",
                header: "رموز الأخطاء",
                width: "w-[200px]",
                hideBelow: "lg",
                cell: (art) =>
                  art.errorCodes ? (
                    <span dir="ltr" className="block truncate text-[13px] text-muted-foreground">
                      {art.errorCodes}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "cat",
                header: "التصنيف",
                width: "w-[160px]",
                cell: (art) => art.category || "—",
              },
            ]}
            card={(art) => ({
              title: art.title || "مشكلة بلا عنوان",
              subtitle: firstLine(art.steps, 70) || "بلا خطوات حل",
              meta: art.errorCodes ? <span dir="ltr">{art.errorCodes}</span> : art.category,
            })}
            empty={
              kbArticles.length === 0 ? (
                <EmptyState
                  icon={Wrench}
                  title="لا مشاكل بعد"
                  description="أضف مشكلة وخطوات حلها، أو استورد قالباً."
                  action={
                    <Button variant="secondary" icon={Plus} onClick={addProblem}>
                      مشكلة جديدة
                    </Button>
                  }
                  compact
                />
              ) : (
                <EmptyState title="لا نتائج" compact />
              )
            }
          />
        </div>
      )}

      {/* 2. Channels */}
      {activeTab === "channels" && (
        <Panel
          title="قنوات التواصل"
          description="تظهر للزبون في صفحة الدعم."
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={FileUp}
              onClick={() => setShowImportModal(true)}
            >
              استيراد
            </Button>
          }
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="واتساب">
              <TextInput
                dir="ltr"
                inputMode="tel"
                value={support?.whatsapp || ""}
                onChange={(e) => updateField("whatsapp", e.target.value)}
                placeholder="+964..."
              />
            </Field>
            <Field label="تيليجرام">
              <TextInput
                dir="ltr"
                value={support?.telegram || ""}
                onChange={(e) => updateField("telegram", e.target.value)}
                placeholder="@bananastore_support"
              />
            </Field>
            <Field label="البريد الإلكتروني">
              <TextInput
                dir="ltr"
                type="email"
                value={support?.email || ""}
                onChange={(e) => updateField("email", e.target.value)}
                placeholder="support@bananastore.com"
              />
            </Field>
            <Field label="الهاتف">
              <TextInput
                dir="ltr"
                inputMode="tel"
                value={support?.phone || ""}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="+964..."
              />
            </Field>
          </div>
        </Panel>
      )}

      {/* 3. Page texts */}
      {activeTab === "general" && (
        <Panel title="نصوص الصفحة">
          <FormSection title="الرأس">
            <Field label="عنوان صفحة الدعم">
              <TextInput
                value={support?.hero_title_ar || ""}
                onChange={(e) => updateField("hero_title_ar", e.target.value)}
              />
            </Field>
            <Field label="المقدمة">
              <TextArea
                rows={3}
                value={support?.support_intro_ar || ""}
                onChange={(e) => updateField("support_intro_ar", e.target.value)}
              />
            </Field>
          </FormSection>
          <FormSection title="أوقات العمل">
            <Field label="ساعات العمل">
              <TextInput
                value={support?.working_hours_ar || ""}
                onChange={(e) => updateField("working_hours_ar", e.target.value)}
                placeholder="يومياً من 10 صباحاً حتى 12 منتصف الليل"
              />
            </Field>
          </FormSection>
        </Panel>
      )}

      <Sheet
        open={open !== null}
        onOpenChange={(v) => (!v ? closeSheet() : undefined)}
        title={open && open.id === newId ? "مشكلة جديدة" : "تعديل المشكلة"}
        description="تظهر في صفحة الدعم ويستعملها المساعد الآلي."
        size="lg"
        footer={
          <ItemSheetFooter
            onDone={closeSheet}
            onDelete={() => void deleteOpen()}
            deleteLabel="حذف المشكلة"
          />
        }
      >
        {open ? (
          <div className="space-y-4">
            <Field label="عنوان المشكلة" required>
              <TextInput
                value={open.title || ""}
                onChange={(e) => updateProblem(open.id, { title: e.target.value })}
                placeholder="مثال: تعذّر الاتصال أو رمز الخطأ 2124-4508"
              />
            </Field>
            <Field label="رموز الأخطاء المرتبطة" hint="افصل بينها بفاصلة.">
              <TextInput
                dir="ltr"
                value={open.errorCodes || ""}
                onChange={(e) => updateProblem(open.id, { errorCodes: e.target.value })}
                placeholder="2124-4508, 2811-5003"
              />
            </Field>
            <Field label="كلمات يكتبها الزبون" hint="افصل بينها بفاصلة.">
              <TextInput
                value={open.match || ""}
                onChange={(e) => updateProblem(open.id, { match: e.target.value })}
                placeholder="مايدخل, الباسورد غلط, خطأ اتصال"
              />
            </Field>
            <Field label="سؤال قبل الحل" hint="اختياري.">
              <TextInput
                value={open.ask || ""}
                onChange={(e) => updateProblem(open.id, { ask: e.target.value })}
                placeholder="هل جهازك متصل بشبكة Wi-Fi ومحدّث لآخر إصدار؟"
              />
            </Field>
            <Field label="خطوات الحل" required hint="خطوة في كل سطر.">
              <TextArea
                rows={6}
                value={open.steps || ""}
                onChange={(e) => updateProblem(open.id, { steps: e.target.value })}
                placeholder={`1. أعد تشغيل الجهاز بالكامل.\n2. تأكد من ضبط الوقت تلقائياً.\n3. أعد محاولة تسجيل الدخول.`}
              />
            </Field>
            <ImageUploadField
              label="صورة توضيحية"
              value={open.imageUrl || ""}
              onChange={(url) => updateProblem(open.id, { imageUrl: url })}
              folder="support"
              aspect="video"
              helperText="تظهر مع الحل في صفحة الدعم وعند المساعد."
            />
          </div>
        ) : null}
      </Sheet>

      {showImportModal && (
        <ServiceImportModal
          type={activeTab === "problems" ? "troubleshooting" : "contact"}
          onClose={() => setShowImportModal(false)}
          onImport={
            activeTab === "problems" ? (handleImportResult as any) : (handleContactImport as any)
          }
        />
      )}
      {dialog}
    </div>
  );
}
