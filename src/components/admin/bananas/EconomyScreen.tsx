import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";

import { AdminPage, Field, FormSection, Panel, SaveBar, TextInput } from "../kit";
import { BANANA_KEY, Bananas, showFailure, useBananaData } from "./shared";

const DEFAULT_SETTINGS = {
  rewardRatePerIqd: 6.8,
  dinarPerBanana: 1000,
  openingPrice: 0.24,
  promoRatePerMinute: 2,
  signupGrant: 500,
};

/**
 * How fast members earn bananas, what a new member gets, and the market's
 * reference price. One form, saved with the SaveBar.
 *
 * `dinarPerBanana` is not drawn here (the pricing screen owns it) but it is
 * still carried in the payload exactly as before.
 */
export function EconomyScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data } = useBananaData();
  const [settingsForm, setSettingsForm] = useState(DEFAULT_SETTINGS);

  const seeded = useMemo(
    () =>
      data?.settings
        ? {
            rewardRatePerIqd: data.settings.rewardRatePerIqd ?? 6.8,
            dinarPerBanana: data.settings.dinarPerBanana ?? 1000,
            openingPrice: data.settings.openingPrice ?? 0.24,
            promoRatePerMinute: data.settings.promoRatePerMinute ?? 2,
            signupGrant: data.settings.signupGrant ?? 500,
          }
        : DEFAULT_SETTINGS,
    [data?.settings],
  );

  // Sync settings when loaded
  useEffect(() => {
    if (data?.settings) setSettingsForm(seeded);
  }, [data?.settings, seeded]);

  const dirty = JSON.stringify(settingsForm) !== JSON.stringify(seeded);

  const saveSettingsMutation = useMutation({
    mutationFn: (settings: typeof settingsForm) => adminApi.saveBananaSettings(settings),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم حفظ إعدادات الاقتصاد");
    },
  });

  return (
    <AdminPage
      title="الكسب والمنحة"
      width="narrow"
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      subtitle="قواعد الاقتصاد وسعر الافتتاح."
    >
      <div className="space-y-6">
        <Panel>
          <FormSection title="الكسب من المشتريات">
            <Field
              label="موز لكل 1 دينار مشتريات"
              hint={
                <>
                  مثال: لعبة بـ 50,000 د.ع تعطي الزبون{" "}
                  <Bananas
                    value={Math.round(50000 * settingsForm.rewardRatePerIqd)}
                    className="font-bold text-foreground"
                  />
                  .
                </>
              }
            >
              <TextInput
                type="number"
                step="0.1"
                dir="ltr"
                inputMode="decimal"
                value={settingsForm.rewardRatePerIqd}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, rewardRatePerIqd: parseFloat(e.target.value) || 0 })
                }
              />
            </Field>
            <Field label="منحة التسجيل للعضو الجديد">
              <TextInput
                type="number"
                inputMode="numeric"
                end="موزة"
                value={settingsForm.signupGrant}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, signupGrant: parseInt(e.target.value) || 0 })
                }
              />
            </Field>
          </FormSection>
        </Panel>

        <Panel>
          <FormSection title="السوق">
            <Field label="سعر الافتتاح المرجعي للموزة">
              <TextInput
                type="number"
                step="0.01"
                inputMode="decimal"
                end="د.ع"
                value={settingsForm.openingPrice}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, openingPrice: parseFloat(e.target.value) || 0 })
                }
              />
            </Field>
            <Field label="تكلفة تمييز عرض في السوق" hint="موزة لكل دقيقة.">
              <TextInput
                type="number"
                inputMode="numeric"
                end="موزة"
                value={settingsForm.promoRatePerMinute}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, promoRatePerMinute: parseInt(e.target.value) || 0 })
                }
              />
            </Field>
          </FormSection>
        </Panel>
      </div>

      <SaveBar
        dirty={dirty}
        saving={saveSettingsMutation.isPending}
        onSave={() => saveSettingsMutation.mutate(settingsForm)}
        onDiscard={() => setSettingsForm(seeded)}
      />
    </AdminPage>
  );
}
