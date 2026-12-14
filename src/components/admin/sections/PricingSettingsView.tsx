import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  FormSection,
  formatMoney,
  IconButton,
  Panel,
  SaveBar,
  TextInput,
} from "@/components/admin/kit";
import { adminApi } from "@/lib/api";
import { isValidUsdIqdRate, resolveUsdIqdRate, usdIqdRateSettings } from "@/lib/exchange-rate";

type Exception = { city: string; price: number };
type PricingForm = {
  dinarPerBanana: number;
  usdExchangeRate: number;
  deliveryBase: number;
  deliveryExceptions: Exception[];
};

const NO_SETTINGS: Record<string, unknown> = {};

const formFrom = (settings: Record<string, unknown>): PricingForm => ({
  dinarPerBanana: Number(settings["dinarPerBanana"] || 1000),
  usdExchangeRate: resolveUsdIqdRate(settings),
  deliveryBase: Number(settings["deliveryBase"] || 5000),
  deliveryExceptions: (Array.isArray(settings["deliveryExceptions"])
    ? settings["deliveryExceptions"]
    : []) as Exception[],
});

/**
 * The shop's money constants: bananas per dinar, the dollar rate, and what
 * delivery costs — with a price per province where it differs. One form,
 * saved with the SaveBar.
 */
export function PricingSettingsView() {
  const [isSaving, setIsSaving] = useState(false);
  const { data: store, refetch } = useQuery({
    queryKey: ["store"],
    queryFn: () => adminApi.store(),
  });
  /* A stable empty object while loading, so the seeding effect does not run every render. */
  const settings = (store?.settings as Record<string, unknown> | undefined) ?? NO_SETTINGS;
  const seeded = useMemo(() => formFrom(settings), [settings]);
  const [form, setForm] = useState<PricingForm>(seeded);

  useEffect(() => {
    setForm(seeded);
  }, [seeded]);

  const dirty = JSON.stringify(form) !== JSON.stringify(seeded);
  const rateInvalid = !isValidUsdIqdRate(form.usdExchangeRate);

  const handleSave = async () => {
    if (!isValidUsdIqdRate(form.usdExchangeRate)) {
      toast.error("سعر الصرف غير صحيح: أدخل عدد الدنانير مقابل دولار واحد (بين 100 و100000)");
      return;
    }
    setIsSaving(true);
    try {
      /*
        Only the keys this screen owns.

        `{ ...settings, ...form }` sent a client-side snapshot of the WHOLE
        settings document back, so this screen rewrote every setting in the
        shop on every save — including ones another admin had just changed,
        and including the banana earn rate. Worse, `settings` is
        `store?.settings || {}`: with the query unresolved it is empty, and the
        save replaced the entire settings object with this form's few keys.
      */
      await adminApi.saveStore({
        settings: { ...form, ...usdIqdRateSettings(form.usdExchangeRate) },
      });
      toast.success("تم حفظ إعدادات السعر بنجاح");
      refetch();
    } catch (e) {
      toast.error("فشل الحفظ");
    } finally {
      setIsSaving(false);
    }
  };

  const addException = () => {
    setForm({
      ...form,
      deliveryExceptions: [...form.deliveryExceptions, { city: "", price: 5000 }],
    });
  };

  const removeException = (index: number) => {
    setForm({
      ...form,
      deliveryExceptions: form.deliveryExceptions.filter((_, i) => i !== index),
    });
  };

  const updateException = (index: number, patch: Partial<Exception>) => {
    setForm({
      ...form,
      deliveryExceptions: form.deliveryExceptions.map((ex, i) =>
        i === index ? { ...ex, ...patch } : ex,
      ),
    });
  };

  return (
    <AdminPage title="الأسعار والتوصيل" width="narrow">
      <div className="space-y-6">
        <Panel>
          <FormSection title="الموز والصرف">
            <Field
              label="كل دينار كم موزة يحصل عليها المستخدم؟"
              hint="مكافأة المستخدم بالموز عند الشراء أو الشحن."
            >
              <TextInput
                type="number"
                dir="ltr"
                inputMode="decimal"
                value={form.dinarPerBanana}
                onChange={(e) => setForm({ ...form, dinarPerBanana: Number(e.target.value) })}
              />
            </Field>
            <Field
              label="سعر الصرف"
              hint="دينار مقابل 1 دولار، للمحفظة والمتجر."
              error={
                rateInvalid ? "أدخل عدد الدنانير مقابل دولار واحد (بين 100 و100000)." : undefined
              }
            >
              <TextInput
                type="number"
                inputMode="numeric"
                end="د.ع"
                value={form.usdExchangeRate}
                onChange={(e) => setForm({ ...form, usdExchangeRate: Number(e.target.value) })}
              />
            </Field>
          </FormSection>
        </Panel>

        <Panel>
          <FormSection title="التوصيل">
            <Field label="سعر التوصيل الأساسي" hint="لكل المحافظات إلا المستثناة أدناه.">
              <TextInput
                type="number"
                inputMode="numeric"
                end="د.ع"
                value={form.deliveryBase}
                onChange={(e) => setForm({ ...form, deliveryBase: Number(e.target.value) })}
              />
            </Field>
          </FormSection>
        </Panel>

        <Panel
          title="استثناءات المحافظات"
          description="سعر توصيل خاص لمحافظة أو مدينة."
          actions={
            <Button variant="secondary" size="sm" icon={Plus} onClick={addException}>
              استثناء
            </Button>
          }
          flush
        >
          {form.deliveryExceptions.length === 0 ? (
            <EmptyState
              icon={Truck}
              compact
              title="لا استثناءات."
              description={`كل المحافظات بـ ${formatMoney(form.deliveryBase)}.`}
            />
          ) : (
            <ul className="divide-y divide-border">
              {form.deliveryExceptions.map((ex, idx) => (
                <li key={idx} className="flex items-end gap-2 px-4 py-3">
                  <Field label="المحافظة" className="min-w-0 flex-1">
                    <TextInput
                      value={ex.city}
                      placeholder="البصرة"
                      onChange={(e) => updateException(idx, { city: e.target.value })}
                    />
                  </Field>
                  <Field label="السعر" className="w-32 shrink-0">
                    <TextInput
                      type="number"
                      inputMode="numeric"
                      end="د.ع"
                      value={ex.price}
                      onChange={(e) => updateException(idx, { price: Number(e.target.value) })}
                    />
                  </Field>
                  <IconButton
                    icon={Trash2}
                    label={`حذف استثناء ${ex.city || "المحافظة"}`}
                    onClick={() => removeException(idx)}
                  />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <SaveBar
        dirty={dirty}
        saving={isSaving}
        error={rateInvalid ? "سعر الصرف غير صحيح." : null}
        onSave={() => void handleSave()}
        onDiscard={() => setForm(seeded)}
      />
    </AdminPage>
  );
}
