import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { isValidUsdIqdRate, resolveUsdIqdRate, usdIqdRateSettings } from "@/lib/exchange-rate";
import {
  TELEGRAM_NOTICE_KINDS,
  TELEGRAM_NOTICE_LABELS,
  deliverySettings,
  type AdminDelivery,
} from "@/lib/telegram-destinations";
import { safeStringify } from "@/utils/safeJson";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  FormSection,
  formatMoney,
  Panel,
  SaveBar,
  Segmented,
  SkeletonText,
  TextInput,
} from "../kit";
import { GuaranteeSettings } from "../orders/GuaranteeSettings";
import ReviewPromptSettings from "../ReviewPromptSettings";

interface SettingsForm {
  aiKey: string;
  aiBaseUrl: string;
  storeName: string;
  /** As typed; read with `parseFloat` on save, exactly as before. */
  usdIqdRate: string;
  exchangeRatesApiKey: string;
  telegramDelivery: ReturnType<typeof deliverySettings>;
}

const DEFAULTS: SettingsForm = {
  aiKey: "",
  aiBaseUrl: "https://gateway.lovable.ai/api/v1",
  storeName: "Banana eShop",
  usdIqdRate: "1320",
  exchangeRatesApiKey: "",
  telegramDelivery: deliverySettings(undefined),
};

function fromSettings(settings: Record<string, any> | undefined): SettingsForm {
  return {
    aiKey: settings?.ai_key || DEFAULTS.aiKey,
    aiBaseUrl: settings?.ai_base_url || DEFAULTS.aiBaseUrl,
    storeName: settings?.storeName || DEFAULTS.storeName,
    // The rate the whole shop uses (cards, game pages, cart, wallet).
    usdIqdRate: String(resolveUsdIqdRate(settings)),
    exchangeRatesApiKey: settings?.exchange_rates_api_key || DEFAULTS.exchangeRatesApiKey,
    telegramDelivery: deliverySettings(settings),
  };
}

const same = (a: SettingsForm, b: SettingsForm) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The shop's general settings: the dollar rate, where Telegram notices go,
 * the AI gateway, the store's name. One form, one save — the SaveBar appears
 * as soon as something differs from what was loaded.
 *
 * The save posts the same `settings` object to `/api/data` as always (the
 * server merges it by key), including the exchange-rates key this screen
 * carries without showing. Saving waits for the load: a form that never
 * loaded would otherwise write its placeholders over the real values.
 */
export function SettingsView() {
  const [saved, setSaved] = useState<SettingsForm | null>(null);
  const [form, setForm] = useState<SettingsForm>(DEFAULTS);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const load = useCallback(() => {
    setLoadFailed(false);
    fetch("/api/data")
      .then((res) => res.json())
      .then((data) => {
        const next = fromSettings(data?.settings);
        setSaved(next);
        setForm(next);
      })
      .catch((error) => {
        console.error(error);
        setLoadFailed(true);
      });
  }, []);
  useEffect(load, [load]);

  const set = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) => {
    setSaveError("");
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const rate = parseFloat(form.usdIqdRate) || 0;
  const rateError =
    form.usdIqdRate.trim() && !isValidUsdIqdRate(rate)
      ? "اكتب عدد الدنانير مقابل دولار واحد، بين 100 و100,000."
      : undefined;
  const previewRate = rate || 1320;

  const handleSave = async () => {
    if (!isValidUsdIqdRate(rate)) {
      setSaveError("سعر الصرف غير صحيح.");
      return;
    }
    setIsSaving(true);
    setSaveError("");
    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: safeStringify({
          settings: {
            ai_key: form.aiKey,
            ai_base_url: form.aiBaseUrl,
            storeName: form.storeName,
            // Both spellings, one number: this screen and «إعدادات السعر» now
            // edit the same rate (src/lib/exchange-rate.ts).
            ...usdIqdRateSettings(rate),
            exchange_rates_api_key: form.exchangeRatesApiKey,
            telegramDelivery: form.telegramDelivery,
          },
        }),
      });
      if (res.ok) {
        setSaved(form);
        toast.success("حُفظت الإعدادات.");
      } else {
        setSaveError("تعذّر الحفظ. حاول مرة أخرى.");
      }
    } catch (e) {
      console.error(e);
      setSaveError("تعذّر الحفظ. حاول مرة أخرى.");
    } finally {
      setIsSaving(false);
    }
  };

  const dirty = saved !== null && !same(form, saved);

  return (
    <AdminPage title="الإعدادات" subtitle="سعر الدولار والإشعارات واسم المتجر." width="narrow">
      {loadFailed ? (
        <Panel>
          <EmptyState
            title="تعذّر تحميل الإعدادات."
            description="لن يُحفظ شيء قبل أن تُحمَّل القيم الحالية."
            action={
              <Button variant="secondary" icon={RefreshCw} onClick={load}>
                إعادة المحاولة
              </Button>
            }
            compact
          />
        </Panel>
      ) : saved === null ? (
        <Panel>
          <SkeletonText lines={6} />
        </Panel>
      ) : (
        <Panel>
          <FormSection
            title="سعر الدولار"
            description="السعر الوحيد الذي يعتمده المتجر: البطاقات، صفحات الألعاب، السلة، المحفظة وشحن Binance. هو نفسه في «إعدادات السعر»."
          >
            <Field
              label="دولار واحد بالدينار (د.ع)"
              required
              error={rateError}
              hint={
                rateError ? undefined : (
                  <>
                    100 دولار = {formatMoney(100 * previewRate)}، ومنتج بـ {formatMoney(25000)} ={" "}
                    {(25000 / previewRate).toFixed(2)} دولار.
                  </>
                )
              }
            >
              <TextInput
                dir="ltr"
                inputMode="decimal"
                value={form.usdIqdRate}
                onChange={(event) => set("usdIqdRate", event.target.value)}
                placeholder="1320"
              />
            </Field>
          </FormSection>

          <FormSection
            title="إشعارات تيليجرام"
            description="«خاص» تصلك من البوت مباشرة، وتردّ على الزبون بالرد على الرسالة. «المجموعة» تذهب لمجموعة الإدارة. إن فشلت وجهة جُرّبت الأخرى."
          >
            {TELEGRAM_NOTICE_KINDS.map((kind) => (
              <Field key={kind} label={TELEGRAM_NOTICE_LABELS[kind]}>
                <Segmented<AdminDelivery>
                  label={TELEGRAM_NOTICE_LABELS[kind]}
                  value={form.telegramDelivery[kind]}
                  onChange={(choice) =>
                    set("telegramDelivery", { ...form.telegramDelivery, [kind]: choice })
                  }
                  block
                  options={[
                    { value: "private", label: "خاص من البوت" },
                    { value: "group", label: "مجموعة الإدارة" },
                  ]}
                />
              </Field>
            ))}
          </FormSection>

          <FormSection
            title="الذكاء الاصطناعي"
            description="يُستخدم لاستخراج بيانات المنتجات ولمستشار المتجر."
          >
            <Field label="رابط الخدمة">
              <TextInput
                dir="ltr"
                value={form.aiBaseUrl}
                onChange={(event) => set("aiBaseUrl", event.target.value)}
                placeholder="https://gateway.lovable.ai/api/v1"
                autoComplete="off"
              />
            </Field>
            <Field label="المفتاح" hint="يُحفظ باسم ai_key.">
              <TextInput
                type="password"
                dir="ltr"
                value={form.aiKey}
                onChange={(event) => set("aiKey", event.target.value)}
                placeholder="ai_key"
                autoComplete="off"
              />
            </Field>
          </FormSection>

          <FormSection title="المتجر">
            <Field label="اسم المتجر">
              <TextInput
                value={form.storeName}
                onChange={(event) => set("storeName", event.target.value)}
              />
            </Field>
          </FormSection>
        </Panel>
      )}

      <GuaranteeSettings />
      <ReviewPromptSettings />

      <SaveBar
        dirty={dirty}
        saving={isSaving}
        error={saveError || null}
        onSave={() => void handleSave()}
        onDiscard={() => {
          setSaveError("");
          if (saved) setForm(saved);
        }}
      />
    </AdminPage>
  );
}
