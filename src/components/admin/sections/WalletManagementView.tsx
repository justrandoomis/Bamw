import { useState, useEffect } from "react";
import { Upload, Wallet, CreditCard } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { RechargeReviewPanel } from "@/components/admin/RechargeReviewPanel";
import { adminApi, fileToDataUrl } from "@/lib/api";

export function WalletManagementView() {
  const { data, refetch } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => adminApi.getUsers(),
  });
  const [isSaving, setIsSaving] = useState(false);
  const { data: store } = useQuery({ queryKey: ["store"], queryFn: () => adminApi.store() });
  const settings = store?.settings || {};

  const [form, setForm] = useState({
    zainCashNumber: String(settings["zainCashNumber"] || ""),
    zainCashQR: String(settings["zainCashQR"] || ""),
    rafidainNumber: String(settings["rafidainNumber"] || ""),
    rafidainQR: String(settings["rafidainQR"] || ""),
    rafidainOwner: String(settings["rafidainOwner"] || "ali amer musa"),
    cryptoID: String(settings["cryptoID"] || ""),
  });

  useEffect(() => {
    if (settings) {
      setForm({
        zainCashNumber: String(settings["zainCashNumber"] || ""),
        zainCashQR: String(settings["zainCashQR"] || ""),
        rafidainNumber: String(settings["rafidainNumber"] || ""),
        rafidainQR: String(settings["rafidainQR"] || ""),
        rafidainOwner: String(settings["rafidainOwner"] || "ali amer musa"),
        cryptoID: String(settings["cryptoID"] || ""),
      });
    }
  }, [settings]);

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

  const approveRecharge = useMutation({
    mutationFn: (requestId: string) => adminApi.approveRecharge(requestId),
    onSuccess: () => {
      toast.success("تم القبول");
      refetch();
    },
  });

  const rejectRecharge = useMutation({
    mutationFn: (requestId: string) => adminApi.rejectRecharge(requestId),
    onSuccess: () => {
      toast.success("تم الرفض");
      refetch();
    },
  });

  return (
    <div className="p-6 space-y-8 animate-in fade-in duration-300">
      <h1 className="text-2xl font-black flex items-center gap-2">
        <Wallet className="w-8 h-8 text-emerald-600" />
        إدارة المحفظة
      </h1>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="bg-card p-4 rounded-2xl border border-border shadow-sm space-y-4">
          <h2 className="font-black flex items-center gap-2 mb-2">
            <CreditCard className="w-5 h-5 text-blue-600" /> إعدادات التعبئة
          </h2>
          <div className="space-y-4">
            <div className="space-y-4">
              <label className="text-xs font-bold text-muted-foreground uppercase">زين كاش</label>
              <div className="flex flex-col gap-2">
                <input
                  value={form.zainCashNumber}
                  onChange={(e) => setForm({ ...form, zainCashNumber: e.target.value })}
                  placeholder="الرقم"
                  className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none"
                />
                <div className="flex items-center gap-2">
                  <input
                    value={form.zainCashQR}
                    onChange={(e) => setForm({ ...form, zainCashQR: e.target.value })}
                    placeholder="رابط صورة الباركود"
                    className="flex-1 p-3 rounded-xl bg-muted/50 border border-border outline-none"
                  />
                  <label className="cursor-pointer bg-muted hover:bg-muted/80 p-3 rounded-xl border border-border transition-colors">
                    <Upload className="w-5 h-5 text-muted-foreground" />
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const dataUrl = await fileToDataUrl(file);
                            const { url } = await adminApi.upload(dataUrl, "wallets");
                            setForm({ ...form, zainCashQR: url });
                            toast.success("تم رفع الباركود");
                          } catch (err) {
                            toast.error("فشل رفع الصورة");
                          }
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <label className="text-xs font-bold text-muted-foreground uppercase">
                ماستركارد الرافدين
              </label>
              <div className="flex flex-col gap-2">
                <input
                  value={form.rafidainNumber}
                  onChange={(e) => setForm({ ...form, rafidainNumber: e.target.value })}
                  placeholder="رقم البطاقة"
                  className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none"
                />
                <input
                  value={form.rafidainOwner}
                  onChange={(e) => setForm({ ...form, rafidainOwner: e.target.value })}
                  placeholder="اسم صاحب البطاقة"
                  className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none"
                />
                <div className="flex items-center gap-2">
                  <input
                    value={form.rafidainQR}
                    onChange={(e) => setForm({ ...form, rafidainQR: e.target.value })}
                    placeholder="رابط صورة الباركود"
                    className="flex-1 p-3 rounded-xl bg-muted/50 border border-border outline-none"
                  />
                  <label className="cursor-pointer bg-muted hover:bg-muted/80 p-3 rounded-xl border border-border transition-colors">
                    <Upload className="w-5 h-5 text-muted-foreground" />
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const dataUrl = await fileToDataUrl(file);
                            const { url } = await adminApi.upload(dataUrl, "wallets");
                            setForm({ ...form, rafidainQR: url });
                            toast.success("تم رفع باركود الرافدين");
                          } catch (err) {
                            toast.error("فشل رفع الصورة");
                          }
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold text-muted-foreground uppercase">
                العملات الرقمية - ID الحساب
              </label>
              <input
                value={form.cryptoID}
                onChange={(e) => setForm({ ...form, cryptoID: e.target.value })}
                className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none"
              />
            </div>
            <button
              onClick={handleSaveSettings}
              disabled={isSaving}
              className="w-full bg-blue-600 text-white font-black py-3 rounded-2xl hover:bg-blue-700 transition-all"
            >
              حفظ الإعدادات
            </button>
          </div>
        </div>

        <div className="space-y-6">
          <RechargeReviewPanel
            requests={(data?.rechargeRequests ?? []) as any}
            onSettled={() => refetch()}
          />
        </div>
      </div>
    </div>
  );
}
