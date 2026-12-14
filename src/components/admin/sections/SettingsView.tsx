import React, { useState } from "react";
import { Sparkles, CheckCircle, RefreshCw, Send, DollarSign, Check } from "lucide-react";
import { safeStringify } from "@/utils/safeJson";
import { isValidUsdIqdRate, resolveUsdIqdRate, usdIqdRateSettings } from "@/lib/exchange-rate";
import {
  TELEGRAM_NOTICE_KINDS,
  TELEGRAM_NOTICE_LABELS,
  deliverySettings,
} from "@/lib/telegram-destinations";

export function SettingsView() {
  const [aiKey, setAiKey] = useState("");
  const [aiBaseUrl, setAiBaseUrl] = useState("https://gateway.lovable.ai/api/v1");
  const [storeName, setStoreName] = useState("Banana eShop");
  const [usdIqdRate, setUsdIqdRate] = useState<number>(1320);
  const [exchangeRatesApiKey, setExchangeRatesApiKey] = useState("");
  const [telegramDelivery, setTelegramDelivery] = useState(() => deliverySettings(undefined));
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  React.useEffect(() => {
    fetch("/api/data")
      .then((res) => res.json())
      .then((data) => {
        if (data.settings?.ai_key) {
          setAiKey(data.settings.ai_key);
        }
        if (data.settings?.ai_base_url) {
          setAiBaseUrl(data.settings.ai_base_url);
        }
        if (data.settings?.storeName) {
          setStoreName(data.settings.storeName);
        }
        // The rate the whole shop uses (cards, game pages, cart, wallet) —
        // this screen used to show and save a key nothing read.
        setUsdIqdRate(resolveUsdIqdRate(data.settings));
        if (data.settings?.exchange_rates_api_key) {
          setExchangeRatesApiKey(data.settings.exchange_rates_api_key);
        }
        setTelegramDelivery(deliverySettings(data.settings));
      })
      .catch(console.error);
  }, []);

  const [saveError, setSaveError] = useState("");

  const handleSave = async () => {
    if (!isValidUsdIqdRate(usdIqdRate)) {
      setSaveError("سعر الصرف غير صحيح: أدخل عدد الدنانير مقابل دولار واحد (بين 100 و100000)");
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
            ai_key: aiKey,
            ai_base_url: aiBaseUrl,
            storeName,
            // Both spellings, one number: this screen and «إعدادات السعر» now
            // edit the same rate (src/lib/exchange-rate.ts).
            ...usdIqdRateSettings(usdIqdRate),
            exchange_rates_api_key: exchangeRatesApiKey,
            telegramDelivery,
          },
        }),
      });
      if (res.ok) {
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      } else {
        setSaveError("حدث خطأ أثناء حفظ الإعدادات");
      }
    } catch (e) {
      console.error(e);
      setSaveError("حدث خطأ أثناء حفظ الإعدادات");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="w-full animate-in fade-in duration-300" dir="rtl">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">
        الإعدادات العامة وإعدادات العملة
      </h1>

      <div className="bg-card border border-border rounded-xl p-6 shadow-sm mb-6 space-y-6">
        {/* Currency & Exchange Rate Section */}
        <div>
          <h2 className="text-base font-bold text-foreground mb-1 flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-600" />
            إعدادات العملة وسعر الصرف (الدينار العراقي IQD والدولار الأمريكي $)
          </h2>
          <p className="text-xs text-muted-foreground mb-4">
            العملة الأساسية لإدخال أسعار المنتجات في المتجر هي{" "}
            <span className="font-bold text-foreground">الدينار العراقي (IQD)</span>. يتم تحويل
            الدينار إلى الدولار الأمريكي وباقي العملات العالمية تلقائياً بدقة بناءً على سعر الصرف
            المحدد أدناه.
          </p>

          <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-4 space-y-3">
            <div>
              <label className="block text-xs font-bold text-emerald-950 mb-1">
                سعر صرف 1 دولار أمريكي ($1) بالدينار العراقي (IQD):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="1"
                  min="1"
                  dir="ltr"
                  className="w-full bg-card border border-emerald-300 focus:border-emerald-600 rounded-lg px-3.5 py-2.5 text-base font-bold text-foreground outline-none transition-colors"
                  value={usdIqdRate}
                  onChange={(e) => setUsdIqdRate(parseFloat(e.target.value) || 0)}
                  placeholder="1320"
                />
                <span className="text-xs font-bold text-emerald-800 shrink-0 bg-emerald-100 px-3 py-2.5 rounded-lg border border-emerald-300">
                  د.ع / $1
                </span>
              </div>
            </div>

            <div className="text-xs text-emerald-900 bg-card/80 p-3 rounded-lg border border-emerald-100 space-y-1">
              <div className="flex justify-between items-center font-semibold">
                <span>معاينة التحويل الفوري:</span>
                <span className="font-bold font-mono text-foreground">
                  100$ = {(100 * (Number(usdIqdRate) || 1320)).toLocaleString()} د.ع
                </span>
              </div>
              <div className="flex justify-between items-center text-[11px] text-muted-foreground">
                <span>منتج بسعر 25,000 د.ع:</span>
                <span className="font-mono text-foreground font-bold">
                  ${(25000 / (Number(usdIqdRate) || 1320)).toFixed(2)} USD
                </span>
              </div>
            </div>

            <p className="pt-2 border-t border-emerald-200/60 text-[11px] text-emerald-800/80">
              هذا هو السعر الوحيد الذي يعتمده المتجر للدولار: البطاقات، صفحات الألعاب، السلة،
              المحفظة وشحن Binance. نفس الرقم يظهر في «إعدادات السعر».
            </p>
          </div>
        </div>

        <hr className="border-border" />

        {/* Telegram delivery — where each kind of admin notification arrives. */}
        <div>
          <h2 className="text-base font-bold text-foreground mb-1 flex items-center gap-2">
            <Send className="w-5 h-5 text-sky-500" />
            إشعارات تيليجرام
          </h2>
          <p className="text-xs text-muted-foreground mb-4">
            «رسالة خاصة من البوت» تصلك أنت مباشرة: رسالة واحدة لكل طلب، وتردّ على الزبون بالضغط على
            «رد» على الرسالة. «مجموعة الإدارة» ترسلها إلى المجموعة المربوطة. إذا فشل الإرسال إلى
            وجهة، يُجرَّب الإرسال إلى الأخرى تلقائياً.
          </p>
          <div className="space-y-2">
            {TELEGRAM_NOTICE_KINDS.map((kind) => (
              <div
                key={kind}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2"
              >
                <span className="text-sm font-semibold text-foreground">
                  {TELEGRAM_NOTICE_LABELS[kind]}
                </span>
                <div
                  className="flex gap-1"
                  role="radiogroup"
                  aria-label={TELEGRAM_NOTICE_LABELS[kind]}
                >
                  {(["private", "group"] as const).map((choice) => {
                    const active = telegramDelivery[kind] === choice;
                    return (
                      <button
                        key={choice}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setTelegramDelivery((prev) => ({ ...prev, [kind]: choice }))}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? "bg-sky-600 text-white"
                            : "bg-card text-muted-foreground border border-border hover:text-foreground"
                        }`}
                      >
                        {choice === "private" ? "رسالة خاصة من البوت" : "مجموعة الإدارة"}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <hr className="border-border" />

        <div>
          <h2 className="text-base font-bold text-foreground mb-1 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-500" />
            إعدادات الذكاء الاصطناعي (AI Gateway)
          </h2>
          <p className="text-xs text-muted-foreground mb-4">
            يتم استخدام مفتاح{" "}
            <code className="bg-muted px-1 py-0.5 rounded text-amber-700 font-mono">ai_key</code>{" "}
            والرابط المباشر لاستخراج بيانات المنتجات تلقائياً وتفعيل خدمات مستشار المتجر.
          </p>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                رابط الخدمة الأساسي (Base URL):
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="https://gateway.lovable.ai/api/v1"
                className="w-full border border-border focus:border-black rounded-lg px-3.5 py-2.5 text-sm outline-none font-mono transition-colors"
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                مفتاح API الخاص بك (API Key / ai_key):
              </label>
              <input
                type="password"
                dir="ltr"
                placeholder="أدخل مفتاح ai_key هنا..."
                className="w-full border border-border focus:border-black rounded-lg px-3.5 py-2.5 text-sm outline-none font-mono transition-colors"
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
              />
            </div>
          </div>
        </div>

        <hr className="border-border" />

        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">اسم المتجر:</label>
          <input
            type="text"
            className="w-full border border-border focus:border-black rounded-lg px-3.5 py-2.5 text-sm outline-none transition-colors"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="bg-black text-white hover:bg-foreground font-bold text-sm px-5 py-2.5 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> جاري الحفظ...
              </>
            ) : (
              <>
                <Check className="w-4 h-4" /> حفظ الإعدادات
              </>
            )}
          </button>
          {savedSuccess && (
            <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
              <CheckCircle className="w-4 h-4" /> تم الحفظ بنجاح!
            </span>
          )}
          {saveError && (
            <span className="text-xs text-red-600 font-semibold flex items-center gap-1">
              {saveError}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
