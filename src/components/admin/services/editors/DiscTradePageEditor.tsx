import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { tradePausedFor } from "@/lib/disc-exchange";
import type { DiscTradeData } from "@/lib/content";
import { DEFAULT_CONTENT } from "@/lib/content";
import { TRADE_STATUS_LABEL_AR, TRADE_STATUSES } from "@/lib/trade-calc";

import { Button, Field, FormSection, Panel, Switch, TextInput } from "../../kit";
import {
  ServicePageFrame,
  StatusCopyEditor,
  StepsEditor,
  TextField,
  TrustItemsEditor,
  usePageContent,
  VisibilityEditor,
} from "./ServicePageParts";

type SectionId = "hero" | "search" | "condition" | "steps" | "statuses" | "offer" | "visibility";

const SECTIONS: { value: SectionId; label: string }[] = [
  { value: "hero", label: "الواجهة" },
  { value: "search", label: "البحث" },
  { value: "condition", label: "الحالة والصور" },
  { value: "steps", label: "الخطوات" },
  { value: "statuses", label: "رسائل الحالات" },
  { value: "offer", label: "العرض والسجل" },
  { value: "visibility", label: "الأقسام" },
];

/*
  The statuses a trade can actually be in. This list used to be written out by
  hand with the previous generation of names (waiting_review, received,
  approved…); the customer's page looks its copy up by the current names, so
  five of the eight titles the admin could edit were never shown to anyone,
  and five real stages could not be worded at all.
*/
const STATUSES = TRADE_STATUSES.map((status) => ({
  status,
  label: TRADE_STATUS_LABEL_AR[status],
}));

const VISIBILITY = [
  { key: "hero", label: "الترويسة والترحيب" },
  { key: "steps", label: "كيف تتم عملية الاستبدال" },
  { key: "history", label: "المقايضات المنتهية عند عدم وجود طلب نشط" },
];

/**
 * The copy of the shop's disc-trade page (/disc_trade).
 *
 * Rendered as the body of a tab on the trades screen. It saves the whole
 * `discTrade` block of `/api/content`, as it always has, through the SaveBar.
 * The condition percentages and rules are not here: they have their own tab
 * on the trades screen (`onOpenRules` jumps there).
 */
export function DiscTradePageEditor({ onOpenRules }: { onOpenRules?: () => void } = {}) {
  const state = usePageContent<DiscTradeData>("discTrade", DEFAULT_CONTENT.discTrade);
  const { config, update } = state;
  const [section, setSection] = useState<SectionId>("hero");

  return (
    <ServicePageFrame<SectionId>
      page="استبدال الأقراص"
      path="/disc_trade"
      enabled={!tradePausedFor(config)}
      onEnabledChange={(on) =>
        state.setConfig((prev) => ({ ...prev, enabled: on, accepting_requests: on }))
      }
      defaults="تعود كل نصوص صفحة الاستبدال إلى الأصل."
      onRestoreDefaults={() =>
        state.setConfig({
          ...DEFAULT_CONTENT.discTrade,
          enabled: config.enabled,
          accepting_requests: config.accepting_requests,
        })
      }
      sections={SECTIONS}
      section={section}
      onSectionChange={setSection}
      state={state}
    >
      {section === "hero" && (
        <Panel>
          <FormSection
            title="استقبال الطلبات"
            description={
              tradePausedFor(config)
                ? "أوقفنا الطلبات الجديدة. فعّل الخدمة من المفتاح أعلاه ثم احفظ. تبقى الطلبات السابقة متاحة للمتابعة."
                : "يختار العميل رصيد المحفظة أو لعبة أوفلاين. تأكد من تسليم اللعبة قبل إكمال المقايضة. لا يُضاف رصيد في هذه الحالة."
            }
          >
            <p className="text-sm text-muted-foreground">
              الطلبات النقدية السابقة تحتفظ بطريقة تسويتها.
            </p>
          </FormSection>
          <FormSection title="الترويسة" description="أول ما يراه الزبون أعلى الصفحة.">
            <TextField
              label="الشارة"
              value={config.hero_badge_ar}
              placeholder="خدمة المقايضة"
              onChange={(v) => update("hero_badge_ar", v)}
            />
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
          <FormSection title="نقاط الثقة" description="شارات قصيرة تحت الترويسة.">
            <TrustItemsEditor
              items={config.trust_items || []}
              onChange={(items) => update("trust_items", items)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "search" && (
        <Panel>
          <FormSection title="اختيار اللعبة">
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
          <FormSection title="غير موجودة" description="اللعبة ليست في الكتالوج، فيكتبها الزبون.">
            <TextField
              label="العنوان"
              value={config.no_game_title_ar}
              onChange={(v) => update("no_game_title_ar", v)}
            />
            <TextField
              label="الوصف"
              multiline
              value={config.no_game_description_ar}
              onChange={(v) => update("no_game_description_ar", v)}
            />
            <TextField
              label="زر الإدخال اليدوي"
              value={config.manual_entry_title_ar}
              onChange={(v) => update("manual_entry_title_ar", v)}
            />
          </FormSection>
        </Panel>
      )}

      {section === "condition" && (
        <Panel>
          <FormSection title="حالة القرص" description="الخطوة التي يصف فيها الزبون حالة لعبته.">
            <TextField
              label="العنوان"
              value={config.condition_title_ar}
              onChange={(v) => update("condition_title_ar", v)}
            />
            <TextField
              label="الوصف"
              value={config.condition_description_ar}
              onChange={(v) => update("condition_description_ar", v)}
            />
            {onOpenRules ? (
              <Button variant="secondary" size="sm" icon={SlidersHorizontal} onClick={onOpenRules}>
                نسب التقييم وقواعده
              </Button>
            ) : null}
          </FormSection>
          <FormSection title="الصور" description="ما يرفعه الزبون ليُقيَّم قرصه.">
            <TextField
              label="العنوان"
              value={config.photos_title_ar}
              onChange={(v) => update("photos_title_ar", v)}
            />
            <TextField
              label="توجيهات التصوير"
              multiline
              value={config.photos_description_ar}
              onChange={(v) => update("photos_description_ar", v)}
            />
            <Field label="أقصى عدد للصور" hint="من 1 إلى 10.">
              <div className="max-w-32">
                <TextInput
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={1}
                  max={10}
                  value={config.photos_max || 5}
                  onChange={(e) =>
                    update(
                      "photos_max",
                      Math.min(10, Math.max(1, Math.trunc(Number(e.target.value)) || 1)),
                    )
                  }
                />
              </div>
            </Field>
            <Field
              label="الصور إلزامية"
              inline
              hint="لا يُرسل الطلب بلا صور. اتركها مفعّلة ليكون التقييم دقيقاً."
            >
              <Switch
                checked={config.photos_required !== false}
                onChange={(on) => update("photos_required", on)}
              />
            </Field>
          </FormSection>
        </Panel>
      )}

      {section === "steps" && (
        <Panel>
          <FormSection title="كيف تتم العملية" description="خطوات مرقّمة يقرؤها الزبون.">
            <StepsEditor steps={config.steps || []} onChange={(steps) => update("steps", steps)} />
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

      {section === "offer" && (
        <Panel>
          <FormSection title="العرض والإرسال">
            <TextField
              label="عنوان خطوة العرض"
              value={config.offer_title_ar}
              onChange={(v) => update("offer_title_ar", v)}
            />
            <TextField
              label="تنبيه التقييم المبدئي"
              value={config.valuation_notice_ar}
              onChange={(v) => update("valuation_notice_ar", v)}
            />
            <TextField
              label="نص الموافقة على الشروط"
              value={config.policy_checkbox_ar}
              onChange={(v) => update("policy_checkbox_ar", v)}
            />
            <TextField
              label="زر الإرسال"
              value={config.submit_button_ar}
              onChange={(v) => update("submit_button_ar", v)}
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
          <FormSection title="سجل المقايضات" description="المقايضات المنتهية عند عدم وجود طلب نشط.">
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
