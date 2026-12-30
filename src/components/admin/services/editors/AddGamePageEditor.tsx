import { useState } from "react";

import type { AddGameData } from "@/lib/content";
import { DEFAULT_CONTENT } from "@/lib/content";

import { FormSection, Panel } from "../../kit";
import {
  OptionsEditor,
  ServicePageFrame,
  StatusCopyEditor,
  StepsEditor,
  TextField,
  TrustItemsEditor,
  usePageContent,
  VisibilityEditor,
} from "./ServicePageParts";

type SectionId = "hero" | "search" | "options" | "steps" | "statuses" | "submit" | "visibility";

const SECTIONS: { value: SectionId; label: string }[] = [
  { value: "hero", label: "الواجهة" },
  { value: "search", label: "البحث" },
  { value: "options", label: "خيارات الطلب" },
  { value: "steps", label: "الخطوات" },
  { value: "statuses", label: "رسائل الحالات" },
  { value: "submit", label: "الإرسال والسجل" },
  { value: "visibility", label: "الأقسام" },
];

/** The request statuses, in the order a request moves through them. */
const STATUSES = [
  { status: "submitted", label: "تم الإرسال" },
  { status: "under_review", label: "قيد المراجعة" },
  { status: "accepted", label: "تم قبول الطلب" },
  { status: "sourcing", label: "جارٍ البحث عن توفر" },
  { status: "available", label: "أصبحت متوفرة" },
  { status: "added", label: "تمت إضافتها للمتجر" },
  { status: "rejected", label: "تعذّر التوفير" },
  { status: "cancelled", label: "تم الإلغاء" },
];

const VISIBILITY = [
  { key: "hero", label: "الترويسة والترحيب" },
  { key: "search", label: "البحث واستقبال طلبات جديدة" },
  { key: "how_it_works", label: "كيف تعمل الخدمة" },
  { key: "history", label: "طلبات الزبون السابقة" },
];

/**
 * The copy and choices of the shop's «طلب لعبة» page (/add_game).
 *
 * Rendered as the body of a tab on the requests screen. It saves the whole
 * `addGame` block of `/api/content`, as it always has, through the SaveBar.
 */
export function AddGamePageEditor() {
  const state = usePageContent<AddGameData>("addGame", DEFAULT_CONTENT.addGame);
  const { config, update } = state;
  const [section, setSection] = useState<SectionId>("hero");

  return (
    <ServicePageFrame<SectionId>
      page="طلب لعبة"
      path="/add_game"
      enabled={config.enabled !== false}
      onEnabledChange={(on) => update("enabled", on)}
      defaults="تعود كل نصوص وخيارات صفحة طلب اللعبة إلى الأصل."
      onRestoreDefaults={() => state.setConfig(DEFAULT_CONTENT.addGame)}
      sections={SECTIONS}
      section={section}
      onSectionChange={setSection}
      state={state}
    >
      {section === "hero" && (
        <Panel>
          <FormSection title="الترويسة" description="أول ما يراه الزبون أعلى الصفحة.">
            <TextField
              label="العنوان"
              value={config.hero_title_ar}
              onChange={(v) => update("hero_title_ar", v)}
            />
            <TextField
              label="الوصف"
              multiline
              value={config.hero_subtitle_ar}
              onChange={(v) => update("hero_subtitle_ar", v)}
            />
          </FormSection>
          <FormSection title="نقاط الثقة" description="تظهر أسفل شرح خطوات الخدمة.">
            <TrustItemsEditor
              items={config.trust_items || []}
              onChange={(items) => update("trust_items", items)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "search" && (
        <Panel>
          <FormSection title="حقل البحث">
            <TextField
              label="العنوان"
              value={config.search_title_ar}
              onChange={(v) => update("search_title_ar", v)}
            />
            <TextField
              label="النص داخل الحقل"
              value={config.search_placeholder_ar}
              onChange={(v) => update("search_placeholder_ar", v)}
            />
          </FormSection>
          <FormSection title="اللعبة متوفرة" description="اللعبة معروضة للبيع الآن.">
            <TextField
              label="العنوان"
              value={config.available_title_ar}
              onChange={(v) => update("available_title_ar", v)}
            />
            <TextField
              label="الوصف"
              value={config.available_description_ar}
              onChange={(v) => update("available_description_ar", v)}
            />
          </FormSection>
          <FormSection title="في الكتالوج فقط" description="نعرفها لكنها غير معروضة للبيع.">
            <TextField
              label="العنوان"
              value={config.catalog_match_title_ar}
              onChange={(v) => update("catalog_match_title_ar", v)}
            />
            <TextField
              label="الوصف"
              value={config.catalog_match_description_ar}
              onChange={(v) => update("catalog_match_description_ar", v)}
            />
          </FormSection>
          <FormSection
            title="غير موجودة"
            description="يظهر زر الطلب بعد التحقق من الاسم في المتجر."
          >
            <TextField
              label="العنوان"
              value={config.not_found_title_ar}
              onChange={(v) => update("not_found_title_ar", v)}
            />
            <TextField
              label="الوصف"
              multiline
              value={config.not_found_description_ar}
              onChange={(v) => update("not_found_description_ar", v)}
            />
            <TextField
              label="زر طلب اللعبة"
              value={config.manual_request_cta_ar}
              onChange={(v) => update("manual_request_cta_ar", v)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "options" && (
        <Panel>
          <FormSection title="الأجهزة" description="ما يختاره الزبون في الطلب.">
            <OptionsEditor
              options={config.platforms || []}
              onChange={(o) => update("platforms", o)}
            />
          </FormSection>
          <FormSection title="النسخ" description="فيزيائية، رقمية، ديلوكس…">
            <OptionsEditor
              options={config.versions || []}
              onChange={(o) => update("versions", o)}
            />
          </FormSection>
          <FormSection title="المناطق" description="أمريكي، أوروبي، ياباني، أي منطقة.">
            <OptionsEditor options={config.regions || []} onChange={(o) => update("regions", o)} />
          </FormSection>
          <FormSection title="طرق التواصل" description="كيف نخبر الزبون بالجديد.">
            <OptionsEditor
              options={config.contact_methods || []}
              onChange={(o) => update("contact_methods", o)}
            />
          </FormSection>
          <FormSection title="أنواع الطلب" description="لعبة، إكسسوار، جهاز، كود…">
            <OptionsEditor
              options={config.allowed_request_types || []}
              onChange={(o) => update("allowed_request_types", o)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "steps" && (
        <Panel>
          <FormSection title="كيف تعمل الخدمة" description="خطوات مرقّمة يقرؤها الزبون.">
            <TextField
              label="عنوان القسم"
              value={config.how_it_works_title_ar}
              onChange={(v) => update("how_it_works_title_ar", v)}
            />
            <StepsEditor
              steps={config.how_it_works || []}
              onChange={(steps) => update("how_it_works", steps)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "statuses" && (
        <Panel>
          <StatusCopyEditor
            statuses={STATUSES}
            list={config.status_content || []}
            onChange={(list) => update("status_content", list)}
          />
        </Panel>
      )}

      {section === "submit" && (
        <Panel>
          <FormSection title="تفاصيل الطلب والإرسال">
            <TextField
              label="عنوان النموذج"
              value={config.form_title_ar}
              onChange={(v) => update("form_title_ar", v)}
            />
            <TextField
              label="تعليمات النموذج"
              value={config.form_helper_ar}
              onChange={(v) => update("form_helper_ar", v)}
            />
            <TextField
              label="زر الإرسال"
              value={config.submit_button_ar}
              onChange={(v) => update("submit_button_ar", v)}
            />
            <TextField
              label="ملاحظة تحت الزر"
              value={config.footer_note_ar}
              onChange={(v) => update("footer_note_ar", v)}
            />
          </FormSection>
          <FormSection title="بعد الإرسال">
            <TextField
              label="العنوان"
              value={config.success_title_ar}
              onChange={(v) => update("success_title_ar", v)}
            />
            <TextField
              label="الوصف"
              value={config.success_description_ar}
              onChange={(v) => update("success_description_ar", v)}
            />
          </FormSection>
          <FormSection title="سجل الطلبات" description="طلبات الزبون السابقة.">
            <TextField
              label="العنوان"
              value={config.history_title_ar}
              onChange={(v) => update("history_title_ar", v)}
            />
            <TextField
              label="عنوان السجل الفارغ"
              value={config.history_empty_title_ar}
              onChange={(v) => update("history_empty_title_ar", v)}
            />
            <TextField
              label="وصف السجل الفارغ"
              value={config.history_empty_description_ar}
              onChange={(v) => update("history_empty_description_ar", v)}
            />
          </FormSection>
          <FormSection
            title="الزائر غير المسجّل"
            description="يمكن للزائر البحث أولاً. يظهر التنبيه عند طلب لعبة."
          >
            <TextField
              label="العنوان"
              value={config.login_gate_title_ar}
              onChange={(v) => update("login_gate_title_ar", v)}
            />
            <TextField
              label="الوصف"
              value={config.login_gate_description_ar}
              onChange={(v) => update("login_gate_description_ar", v)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "visibility" && (
        <Panel>
          <VisibilityEditor
            sections={VISIBILITY}
            value={config.section_visibility}
            onChange={(v) => update("section_visibility", v)}
          />
        </Panel>
      )}
    </ServicePageFrame>
  );
}
