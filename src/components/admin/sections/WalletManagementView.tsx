import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { RechargeReviewPanel } from "@/components/admin/RechargeReviewPanel";
import {
  AdminPage,
  Field,
  FormSection,
  Panel,
  SaveBar,
  Tabs,
  tabPanelId,
  TextInput,
} from "@/components/admin/kit";
import { adminApi } from "@/lib/api";
import { QrField } from "../PaymentQrField";

type Tab = "requests" | "methods";
type PaymentForm = {
  zainCashNumber: string;
  zainCashQR: string;
  rafidainNumber: string;
  rafidainQR: string;
  rafidainOwner: string;
  cryptoID: string;
};

const NO_SETTINGS: Record<string, unknown> = {};

const formFrom = (settings: Record<string, unknown>): PaymentForm => ({
  zainCashNumber: String(settings["zainCashNumber"] || ""),
  zainCashQR: String(settings["zainCashQR"] || ""),
  rafidainNumber: String(settings["rafidainNumber"] || ""),
  rafidainQR: String(settings["rafidainQR"] || ""),
  rafidainOwner: String(settings["rafidainOwner"] || "ali amer musa"),
  cryptoID: String(settings["cryptoID"] || ""),
});

/**
 * Wallet top-ups: the review queue first (that is what the admin opens this
 * screen for), and the payment details members pay into on a second tab,
 * saved with the SaveBar.
 */
export function WalletManagementView() {
  const queryClient = useQueryClient();
  const { data, refetch } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => adminApi.getUsers(),
  });
  const { data: store } = useQuery({ queryKey: ["store"], queryFn: () => adminApi.store() });
  /* A stable empty object while loading, so the seeding effect does not run every render. */
  const settings = (store?.settings as Record<string, unknown> | undefined) ?? NO_SETTINGS;

  const [tab, setTab] = useState<Tab>("requests");
  const [isSaving, setIsSaving] = useState(false);
  const seeded = useMemo(() => formFrom(settings), [settings]);
  // Keep only changes locally so a background refetch cannot discard an upload
  // or save stale payment details over another administrator's changes.
  const [changes, setChanges] = useState<Partial<PaymentForm>>({});
  const form = { ...seeded, ...changes };
  const [uploadCount, setUploadCount] = useState(0);
  const uploading = (active: boolean) => setUploadCount((n) => n + (active ? 1 : -1));
  const dirty = Object.keys(changes).length > 0;
  const requests = (data?.rechargeRequests ?? []) as any[];
  const pendingCount = requests.filter((r) => r?.status === "pending").length;

  const handleSaveSettings = async () => {
    if (uploadCount || isSaving || !dirty) return;
    setIsSaving(true);
    try {
      await adminApi.saveStore({ settings: changes });
      queryClient.setQueryData<Awaited<ReturnType<typeof adminApi.store>>>(["store"], (prev) =>
        prev ? { ...prev, settings: { ...prev.settings, ...changes } } : prev,
      );
      setChanges({});
      void queryClient.invalidateQueries({ queryKey: ["store"] });
      toast.success("تم تحديث إعدادات الدفع");
    } catch (e) {
      toast.error("فشل التحديث");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AdminPage
      title="المحافظ والشحن"
      count={pendingCount ? `${pendingCount} تنتظر` : undefined}
      width={tab === "methods" ? "narrow" : "default"}
    >
      <Tabs<Tab>
        label="أقسام المحفظة"
        idPrefix="wallet"
        value={tab}
        onChange={setTab}
        className="mb-6"
        tabs={[
          { value: "requests", label: "طلبات الشحن", count: pendingCount || undefined },
          { value: "methods", label: "طرق الدفع" },
        ]}
      />

      <div role="tabpanel" id={tabPanelId("wallet", tab)} aria-labelledby={`wallet-tab-${tab}`}>
        {tab === "requests" ? (
          <RechargeReviewPanel requests={requests as any} onSettled={() => refetch()} />
        ) : (
          <fieldset className="min-w-0 space-y-6" disabled={isSaving || !store}>
            <Panel>
              <FormSection title="زين كاش">
                <Field label="الرقم">
                  <TextInput
                    dir="ltr"
                    inputMode="tel"
                    value={form.zainCashNumber}
                    onChange={(e) => setChanges({ ...changes, zainCashNumber: e.target.value })}
                  />
                </Field>
                <QrField
                  label="باركود زين كاش"
                  value={form.zainCashQR}
                  onChange={(zainCashQR) => setChanges((prev) => ({ ...prev, zainCashQR }))}
                  onUploading={uploading}
                  uploadedMessage="تم رفع الباركود"
                />
              </FormSection>
            </Panel>

            <Panel>
              <FormSection title="ماستركارد الرافدين">
                <Field label="رقم البطاقة">
                  <TextInput
                    dir="ltr"
                    inputMode="numeric"
                    value={form.rafidainNumber}
                    onChange={(e) => setChanges({ ...changes, rafidainNumber: e.target.value })}
                  />
                </Field>
                <Field label="اسم صاحب البطاقة">
                  <TextInput
                    dir="ltr"
                    value={form.rafidainOwner}
                    onChange={(e) => setChanges({ ...changes, rafidainOwner: e.target.value })}
                  />
                </Field>
                <QrField
                  label="باركود الرافدين"
                  value={form.rafidainQR}
                  onChange={(rafidainQR) => setChanges((prev) => ({ ...prev, rafidainQR }))}
                  onUploading={uploading}
                  uploadedMessage="تم رفع باركود الرافدين"
                />
              </FormSection>
            </Panel>

            <Panel>
              <FormSection title="العملات الرقمية">
                <Field label="معرّف الحساب (ID)">
                  <TextInput
                    dir="ltr"
                    value={form.cryptoID}
                    onChange={(e) => setChanges({ ...changes, cryptoID: e.target.value })}
                  />
                </Field>
              </FormSection>
            </Panel>
          </fieldset>
        )}
      </div>

      <SaveBar
        dirty={dirty}
        saving={isSaving || uploadCount > 0}
        message="تغييرات على طرق الدفع"
        onSave={() => void handleSaveSettings()}
        onDiscard={() => setChanges({})}
      />
    </AdminPage>
  );
}
