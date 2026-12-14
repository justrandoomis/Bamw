import { useQuery } from "@tanstack/react-query";
import { ImageIcon, Loader2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import { adminApi, fileToDataUrl } from "@/lib/api";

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
  const [form, setForm] = useState<PaymentForm>(seeded);

  useEffect(() => {
    setForm(seeded);
  }, [seeded]);

  const dirty = JSON.stringify(form) !== JSON.stringify(seeded);
  const requests = (data?.rechargeRequests ?? []) as any[];
  const pendingCount = requests.filter((r) => r?.status === "pending").length;

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      await adminApi.saveStore({ settings: { ...settings, ...form } });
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
          <div className="space-y-6">
            <Panel>
              <FormSection title="زين كاش">
                <Field label="الرقم">
                  <TextInput
                    dir="ltr"
                    inputMode="tel"
                    value={form.zainCashNumber}
                    onChange={(e) => setForm({ ...form, zainCashNumber: e.target.value })}
                  />
                </Field>
                <QrField
                  label="باركود زين كاش"
                  value={form.zainCashQR}
                  onChange={(zainCashQR) => setForm((prev) => ({ ...prev, zainCashQR }))}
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
                    onChange={(e) => setForm({ ...form, rafidainNumber: e.target.value })}
                  />
                </Field>
                <Field label="اسم صاحب البطاقة">
                  <TextInput
                    dir="ltr"
                    value={form.rafidainOwner}
                    onChange={(e) => setForm({ ...form, rafidainOwner: e.target.value })}
                  />
                </Field>
                <QrField
                  label="باركود الرافدين"
                  value={form.rafidainQR}
                  onChange={(rafidainQR) => setForm((prev) => ({ ...prev, rafidainQR }))}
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
                    onChange={(e) => setForm({ ...form, cryptoID: e.target.value })}
                  />
                </Field>
              </FormSection>
            </Panel>
          </div>
        )}
      </div>

      <SaveBar
        dirty={dirty}
        saving={isSaving}
        message="تغييرات على طرق الدفع"
        onSave={() => void handleSaveSettings()}
        onDiscard={() => setForm(seeded)}
      />
    </AdminPage>
  );
}

/** A QR picture: its link, a preview, and an upload that fills the link in. */
function QrField({
  label,
  value,
  onChange,
  uploadedMessage,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  uploadedMessage: string;
}) {
  const [uploading, setUploading] = useState(false);
  return (
    <Field label={label} hint="ارفع صورة أو الصق رابطها.">
      <div className="flex items-start gap-3">
        <div className="grid h-[88px] w-[88px] shrink-0 place-items-center overflow-clip rounded-lg border border-border bg-muted">
          {value ? (
            <img src={value} alt="" className="h-full w-full object-contain" />
          ) : (
            <ImageIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <TextInput
            dir="ltr"
            placeholder="https://"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[14px] font-bold hover:bg-[var(--adm-hover)] lg:h-9 lg:text-[13px]">
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            رفع صورة
            <input
              type="file"
              className="sr-only"
              accept="image/*"
              disabled={uploading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setUploading(true);
                  try {
                    const dataUrl = await fileToDataUrl(file);
                    const { url } = await adminApi.upload(dataUrl, "wallets");
                    onChange(url);
                    toast.success(uploadedMessage);
                  } catch (err) {
                    toast.error("فشل رفع الصورة");
                  } finally {
                    setUploading(false);
                  }
                }
              }}
            />
          </label>
        </div>
      </div>
    </Field>
  );
}
