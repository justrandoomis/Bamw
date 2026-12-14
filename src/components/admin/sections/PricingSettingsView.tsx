import { useState, useEffect } from "react";
import { Settings, Plus, Trash2, RefreshCw, Check } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { adminApi } from "@/lib/api";
import { isValidUsdIqdRate, resolveUsdIqdRate, usdIqdRateSettings } from "@/lib/exchange-rate";

export function PricingSettingsView() {
  const [isSaving, setIsSaving] = useState(false);
  const { data: store, refetch } = useQuery({
    queryKey: ["store"],
    queryFn: () => adminApi.store(),
  });
  const settings = store?.settings || {};

  const [form, setForm] = useState({
    dinarPerBanana: Number(settings["dinarPerBanana"] || 1000),
    usdExchangeRate: resolveUsdIqdRate(settings),
    deliveryBase: Number(settings["deliveryBase"] || 5000),
    deliveryExceptions: (Array.isArray(settings["deliveryExceptions"])
      ? settings["deliveryExceptions"]
      : []) as { city: string; price: number }[],
  });

  useEffect(() => {
    if (settings) {
      setForm({
        dinarPerBanana: Number(settings["dinarPerBanana"] || 1000),
        usdExchangeRate: resolveUsdIqdRate(settings),
        deliveryBase: Number(settings["deliveryBase"] || 5000),
        deliveryExceptions: (Array.isArray(settings["deliveryExceptions"])
          ? settings["deliveryExceptions"]
          : []) as { city: string; price: number }[],
      });
    }
  }, [settings]);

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

  const updateException = (index: number, patch: Partial<{ city: string; price: number }>) => {
    setForm({
      ...form,
      deliveryExceptions: form.deliveryExceptions.map((ex, i) =>
        i === index ? { ...ex, ...patch } : ex,
      ),
    });
  };

  return (
    <div className="w-full p-6 space-y-8 animate-in fade-in duration-300">
      <h1 className="text-2xl font-black flex items-center gap-2">
        <Settings className="w-8 h-8 text-blue-600" />
        إعدادات السعر
      </h1>

      <div className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
        <div className="grid md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-sm font-black">كل دينار كم موزة يحصل عليها المستخدم؟</label>
            <div className="text-[10px] text-muted-foreground leading-tight mb-1">
              تستخدم لمكافأة المستخدم بموزات عند الشراء أو الشحن
            </div>
            <input
              type="number"
              value={form.dinarPerBanana}
              onChange={(e) => setForm({ ...form, dinarPerBanana: Number(e.target.value) })}
              className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none focus:border-black"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-black">سعر الصرف (دينار مقابل 1 دولار)</label>
            <div className="text-[10px] text-muted-foreground leading-tight mb-1">
              السعر المعتمد لتحويل الدولار إلى دينار عراقي في المحفظة والمتجر
            </div>
            <input
              type="number"
              value={form.usdExchangeRate}
              onChange={(e) => setForm({ ...form, usdExchangeRate: Number(e.target.value) })}
              className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none focus:border-black"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-black">تكلفة التوصيل الأساسية (للمحافظات)</label>
            <div className="text-[10px] text-muted-foreground leading-tight mb-1">
              سعر التوصيل القياسي لجميع المحافظات (د.ع)
            </div>
            <input
              type="number"
              value={form.deliveryBase}
              onChange={(e) => setForm({ ...form, deliveryBase: Number(e.target.value) })}
              className="w-full p-3 rounded-xl bg-muted/50 border border-border outline-none focus:border-black"
            />
          </div>
        </div>

        <div className="pt-6 border-t border-border">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-black">استثناءات المحافظات</h3>
            <button
              onClick={addException}
              className="p-2 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-3">
            {form.deliveryExceptions.map((ex, idx) => (
              <div key={idx} className="flex gap-3">
                <input
                  placeholder="المحافظة"
                  value={ex.city}
                  onChange={(e) => {
                    const next = [...form.deliveryExceptions];
                    const current = next[idx] || { city: "", price: 5000 };
                    next[idx] = { city: e.target.value, price: current.price };
                    setForm({ ...form, deliveryExceptions: next });
                  }}
                  className="flex-1 p-3 rounded-xl bg-muted/50 border border-border outline-none"
                />
                <input
                  type="number"
                  placeholder="السعر"
                  value={ex.price}
                  onChange={(e) => {
                    const next = [...form.deliveryExceptions];
                    const current = next[idx] || { city: "", price: 5000 };
                    next[idx] = { city: current.city, price: Number(e.target.value) };
                    setForm({ ...form, deliveryExceptions: next });
                  }}
                  className="w-32 p-3 rounded-xl bg-muted/50 border border-border outline-none"
                />
                <button
                  onClick={() => {
                    const next = form.deliveryExceptions.filter((_, i) => i !== idx);
                    setForm({ ...form, deliveryExceptions: next });
                  }}
                  className="p-3 text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving}
          className="w-full bg-black text-white font-black py-4 rounded-2xl hover:bg-zinc-800 transition-all flex items-center justify-center gap-2"
        >
          {isSaving ? (
            <RefreshCw className="w-5 h-5 animate-spin" />
          ) : (
            <Check className="w-5 h-5" />
          )}
          حفظ جميع الإعدادات
        </button>
        <div className="space-y-4 pt-4 border-t border-border">
          <div className="flex justify-between items-center">
            <label className="text-sm font-black">استثناءات التوصيل (حسب المدينة)</label>
            <button
              onClick={addException}
              className="text-xs bg-blue-50 text-blue-600 px-3 py-1.5 rounded-lg font-bold hover:bg-blue-100 transition-colors flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              إضافة استثناء
            </button>
          </div>

          <div className="space-y-3">
            {form.deliveryExceptions.length === 0 ? (
              <p className="text-xs text-muted-foreground italic text-center py-4 bg-muted/20 rounded-xl">
                لا توجد استثناءات محددة حالياً
              </p>
            ) : (
              form.deliveryExceptions.map((ex, idx) => (
                <div key={idx} className="flex gap-2 items-center animate-in slide-in-from-right-2">
                  <input
                    placeholder="اسم المدينة"
                    value={ex.city}
                    onChange={(e) => updateException(idx, { city: e.target.value })}
                    className="flex-1 p-3 rounded-xl bg-muted/50 border border-border outline-none focus:border-black text-sm"
                  />
                  <input
                    type="number"
                    placeholder="السعر (د.ع)"
                    value={ex.price}
                    onChange={(e) => updateException(idx, { price: Number(e.target.value) })}
                    className="w-32 p-3 rounded-xl bg-muted/50 border border-border outline-none focus:border-black text-sm"
                  />
                  <button
                    onClick={() => removeException(idx)}
                    className="p-3 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving}
          className="w-full bg-blue-600 text-white font-black py-4 rounded-2xl shadow-lg active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2 mt-4"
        >
          {isSaving ? (
            <RefreshCw className="w-5 h-5 animate-spin" />
          ) : (
            <Check className="w-5 h-5" />
          )}
          حفظ جميع إعدادات الأسعار
        </button>
      </div>
    </div>
  );
}
