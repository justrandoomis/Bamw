import { ExternalLink, FileUp } from "lucide-react";
import { useState } from "react";

import { DEFAULT_CONTENT } from "@/lib/content";
import { contactFor, supportFields } from "@/lib/service-contacts";
import type { ProblemEntry, SupportData } from "@/lib/content";
import type { ContactParseResultData, ServiceParseResult } from "@/lib/servicesImport";

import { Button, Field, FormSection, Panel, Segmented, TextArea, TextInput } from "../../kit";
import ServiceImportModal from "../ServiceImportModal";
import { ProblemsEditor } from "./ProblemsEditor";

interface SupportEditorProps {
  support: SupportData;
  onChange: (support: SupportData) => void;
  kbArticles?: ProblemEntry[];
  onChangeKbArticles?: (articles: ProblemEntry[]) => void;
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

  const updateField = (field: keyof SupportData, value: any) => {
    onChange({ ...support, [field]: value });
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

  return (
    <div className="space-y-4">
      <Segmented<Tab>
        label="جزء الصفحة"
        value={activeTab}
        onChange={setActiveTab}
        block
        className="md:max-w-md"
        options={[
          { value: "problems", label: "المشاكل" },
          { value: "channels", label: "التواصل" },
          { value: "general", label: "النصوص" },
        ]}
      />

      {/* 1. Problems */}
      {activeTab === "problems" && onChangeKbArticles && (
        <ProblemsEditor entries={kbArticles} onChange={onChangeKbArticles} />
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
          <div className="grid gap-5 md:grid-cols-2">
            {supportFields.map((key) => {
              const title = {
                instagram: "إنستغرام",
                telegram: "حساب تيليجرام",
                telegram_group: "مجموعة تيليجرام",
                phone: "الهاتف",
                whatsapp: "واتساب",
                email: "البريد الإلكتروني",
              }[key];
              const value = support[key] ?? "";
              const fallback = DEFAULT_CONTENT.support[key] ?? "";
              const link = contactFor(key, value.trim() || fallback);
              return (
                <div key={key} className="min-w-0 space-y-1.5">
                  <Field label={title}>
                    <TextInput
                      dir="ltr"
                      inputMode={
                        key === "phone" || key === "whatsapp"
                          ? "tel"
                          : key === "email"
                            ? "email"
                            : "text"
                      }
                      value={value}
                      onChange={(e) => updateField(key, e.target.value)}
                      placeholder={fallback || (key === "email" ? "name@example.com" : "+964…")}
                    />
                  </Field>
                  {link ? (
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 text-xs font-bold text-foreground underline underline-offset-4"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />{" "}
                      <bdi dir="ltr" className="truncate">
                        {link.text}
                      </bdi>
                    </a>
                  ) : value.trim() ? (
                    <p className="text-xs text-destructive" role="alert">
                      تحقّق من صيغة {title}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">اختياري</p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-xs leading-6 text-muted-foreground">
            اضغط على الرابط لمعاينته. مسح الحساب أو الهاتف يعيد بيانات المتجر الافتراضية. زر التذكرة
            يفتح محادثة داخل الموقع تلقائياً.
          </p>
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
            <Field label="تنبيه مؤقت" hint="اتركه فارغاً لإخفائه.">
              <TextInput
                value={support.emergency_notice_ar || ""}
                onChange={(e) => updateField("emergency_notice_ar", e.target.value)}
              />
            </Field>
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

      {showImportModal && (
        <ServiceImportModal
          type="contact"
          onClose={() => setShowImportModal(false)}
          onImport={handleContactImport}
        />
      )}
    </div>
  );
}
