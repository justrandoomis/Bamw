import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { watchTelegramVerification } from "@/lib/telegram-verification";
import { prepareTelegram, readTelegramLaunch, telegramInitData } from "@/lib/telegram-webapp";
import mascot from "@/assets/bananto_logo.webp.asset.json";
import { User, Shield, Bell, Trophy, Users, LogOut, CheckCircle2 } from "lucide-react";
import AdminWalletReview from "@/components/admin/AdminWalletReview";

export const Route = createFileRoute("/telegram/")({
  component: TelegramIndex,
});

function TelegramIndex() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"loading" | "ready" | "verifying" | "verified" | "failed">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [adminLink, setAdminLink] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      const tg = await prepareTelegram();
      if (!active) return;
      const target = readTelegramLaunch(tg);
      if (target.kind === "page") {
        if (target.path.startsWith("/admin?")) {
          setAdminLink(target.path);
        } else {
          void navigate({ href: target.path, replace: true });
        }
        return;
      }
      const initData = telegramInitData();
      if (!tg || (target.kind === "wallet" && !initData)) {
        setError("تعذّر الاتصال بتليجرام. أغلق هذه النافذة وافتح الزر من محادثة البوت مجدداً.");
        setStatus("failed");
        return;
      }
      if (target.kind === "wallet") {
        setReviewId(target.id);
        return;
      }
      const verificationRef = target.reference;
      setSessionId(verificationRef);

      /**
       * Fall back to the server's own view of the session.
       *
       * The webhook binds this chat to the session when the user taps the
       * bot's `/start` link, so an unusable launch payload does not mean the
       * proof is impossible — only that this page cannot re-assert the
       * identity itself. Reply-keyboard Web Apps also receive empty initData
       * by design and have always relied on this path.
       */
      const fallbackToSessionStatus = async (fallbackMessage: string) => {
        const existing = await api.telegramLinkStatus(verificationRef);
        if (!active) return;
        if (existing.status === "verified") {
          setError(null);
          setStatus("verified");
          return;
        }
        if (existing.status === "contact_required") {
          setError(null);
          setStatus("ready");
          return;
        }
        setError(
          existing.status === "expired"
            ? "انتهت صلاحية جلسة التحقق. ارجع إلى الموقع واطلب رابطاً جديداً."
            : fallbackMessage,
        );
        setStatus("failed");
      };

      try {
        if (!initData) {
          await fallbackToSessionStatus(
            "تعذر ربط جلسة تلغرام بهويتك. ارجع إلى الموقع واضغط إثبات الملكية مرة أخرى.",
          );
          return;
        }

        const result = await api.bindTelegramIdentity(verificationRef, initData);
        if (!active) return;
        setError(null);
        setStatus(result.status === "verified" ? "verified" : "ready");
      } catch (err) {
        if (!active) return;
        console.warn("[telegram-app] تعذّر ربط الجلسة، جارٍ التحقق من حالتها");
        const message = err instanceof Error ? err.message : "فشل التحقق من هوية تلغرام";
        try {
          // Rejected launch data is recoverable whenever the bot has already
          // bound this chat, so check before dead-ending the user on an error
          // they cannot act on.
          await fallbackToSessionStatus(message);
        } catch {
          if (!active) return;
          setError(message);
          setStatus("failed");
        }
      }
    };

    void initialize();
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (!sessionId || (status !== "ready" && status !== "verifying")) return;
    return watchTelegramVerification(sessionId, (next) => {
      if (next === "verified") {
        setError(null);
        setStatus("verified");
      } else if (next === "failed") {
        setError("رقم هاتف تلغرام لا يطابق الرقم الذي أدخلته في الموقع.");
        setStatus("failed");
      } else if (next === "expired" || next === "unknown" || next === "used") {
        setError("انتهت صلاحية جلسة التحقق. ارجع إلى الموقع واطلب رابطاً جديداً.");
        setStatus("failed");
      }
    });
  }, [sessionId, status]);

  const handleShareContact = () => {
    const tg = window.Telegram?.WebApp;
    if (!tg) {
      setError("يجب فتح التطبيق داخل تلغرام حصراً");
      return;
    }

    try {
      setError(null);
      setStatus("verifying");

      // Some Android clients omit requestContact in their SDK version.
      // We still try to call it, but fall back to guiding the user if it fails.
      if (typeof tg.requestContact === "function") {
        tg.requestContact((shared: boolean) => {
          if (!shared) {
            setError("يجب السماح بمشاركة رقم الهاتف لإتمام إثبات الملكية.");
            setStatus((current) => (current === "verifying" ? "ready" : current));
          }
          // If shared=true, the polling logic will pick up the server-side verification.
        });
      } else {
        // Fallback for older Telegram clients or platforms where requestContact is missing
        throw new Error("method_missing");
      }
    } catch (err) {
      console.error("[telegram-app] requestContact failed", err);
      setError(
        "تعذر طلب الرقم تلقائياً. يرجى إغلاق هذا التطبيق والضغط على زر «مشاركة رقم هاتفي مباشرة» في محادثة البوت.",
      );
      setStatus("ready");
    }
  };

  if (adminLink) {
    return (
      <main
        dir="rtl"
        className="flex min-h-screen flex-col items-center justify-center gap-5 p-6 text-center"
      >
        <p className="font-bold">لمراجعة الطلب، افتح لوحة الإدارة في المتصفح.</p>
        <a
          href={adminLink}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-2xl bg-[var(--brand-red)] px-6 py-3 font-bold text-white"
        >
          فتح لوحة الإدارة
        </a>
      </main>
    );
  }

  if (reviewId) {
    return (
      <div
        className="min-h-screen bg-[var(--page)] text-[var(--ink-base)] flex flex-col font-sans rtl"
        dir="rtl"
      >
        <AdminWalletReview id={reviewId} />
      </div>
    );
  }

  if (status === "loading") {
    return (
      <main
        dir="rtl"
        role="status"
        className="grid min-h-dvh place-content-center justify-items-center gap-4 bg-[var(--page)] text-[var(--ink-base)]"
      >
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-[var(--brand-red)] border-t-transparent" />
        <p className="font-bold">جارٍ فتح بنانتو…</p>
      </main>
    );
  }

  return (
    <div
      className="min-h-screen bg-[var(--page)] text-[var(--ink-base)] flex flex-col items-center overflow-x-hidden font-sans rtl"
      dir="rtl"
    >
      {/* Header Bar */}
      <header className="w-full px-6 py-8 flex flex-col items-center gap-4 bg-[var(--page)] border-b border-line-2">
        <div className="w-20 h-20 bg-white rounded-[24px] shadow-sm flex items-center justify-center border-4 border-[var(--brand-red)]">
          {logoFailed ? (
            <span aria-label="بنانتو" role="img" className="text-4xl">
              🍌
            </span>
          ) : (
            <img
              src={mascot.url}
              alt="شعار بنانتو"
              className="w-12 h-12 object-contain"
              onError={() => setLogoFailed(true)}
            />
          )}
        </div>
        <div className="text-center">
          <h1 className="text-2xl font-black text-[var(--ink-base)] tracking-tight">بنانتو</h1>
          <p className="text-[10px] font-black tracking-[0.2em] text-[var(--brand-red)] uppercase mt-1 opacity-80">
            {sessionId ? "التحقق من رقم الهاتف" : "تطبيق بنانتو"}
          </p>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-md px-6 py-10 flex-1 flex flex-col">
        <div
          className="relative bg-surface-2 p-8 text-center border border-[var(--clay-rim)] shadow-md"
          style={{ borderRadius: "28px" }}
        >
          {status === "ready" && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="space-y-3">
                <h2 className="text-lg font-black text-[var(--ink-base)]">إثبات ملكية الحساب</h2>
                <p className="text-sm font-bold leading-relaxed text-[var(--ink-soft)] px-2">
                  لإتمام عملية التحقق، نحتاج إلى مطابقة رقم هاتفك المرتبط بحساب تلغرام مع الرقم الذي
                  أدخلته في الموقع.
                </p>
              </div>

              <button
                onClick={handleShareContact}
                className="w-full bg-[#0088cc] text-white py-4 font-black text-[16px] shadow-lg hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-3 cursor-pointer"
                style={{ borderRadius: "22px" }}
              >
                <span>مشاركة رقم الهاتف وإثبات الملكية</span>
              </button>

              {error && <p className="text-sm font-bold text-red-600">{error}</p>}

              <div className="pt-4 border-t border-line-2">
                <p className="text-[11px] text-[var(--ink-mute)] font-bold italic leading-tight">
                  * سيتم استخدام رقم الهاتف المرتبط بحساب تلغرام فقط لمقارنته بالرقم الذي أدخلته في
                  الموقع.
                </p>
              </div>
            </div>
          )}

          {status === "verifying" && (
            <div className="py-12 flex flex-col items-center gap-6">
              <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto border-4 border-blue-500/20">
                <span className="text-3xl">📱</span>
              </div>
              <div className="space-y-2">
                <p className="font-black text-[var(--ink-base)] text-lg">جارٍ التحقق من الرقم</p>
                <p className="text-sm text-[var(--ink-soft)] font-bold">
                  بعد موافقتك على مشاركة الرقم، تتم مطابقته آلياً مع الرقم المسجل في الموقع.
                </p>
              </div>
            </div>
          )}

          {status === "verified" && (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 text-right">
              <div role="status" className="space-y-3 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
                <h2 className="text-lg font-black">تم التحقق من رقمك</h2>
                <p className="text-sm font-bold leading-relaxed text-[var(--ink-soft)]">
                  أغلق هذه النافذة وارجع إلى بنانتو لإكمال العملية.
                </p>
              </div>

              {user && (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => navigate({ to: "/telegram/account" })}
                    className="bg-surface-3 p-4 rounded-2xl border border-line-2 flex flex-col items-center gap-2 hover:bg-surface-4 active:scale-95 transition-all"
                  >
                    <User className="w-6 h-6 text-[#0088cc]" />
                    <span className="font-bold text-[var(--ink-base)] text-sm">حسابي</span>
                  </button>
                  <button
                    onClick={() => navigate({ to: "/telegram/security" })}
                    className="bg-surface-3 p-4 rounded-2xl border border-line-2 flex flex-col items-center gap-2 hover:bg-surface-4 active:scale-95 transition-all"
                  >
                    <Shield className="w-6 h-6 text-green-600" />
                    <span className="font-bold text-[var(--ink-base)] text-sm">الأمان</span>
                  </button>
                  <button
                    onClick={() => navigate({ to: "/telegram/notifications" })}
                    className="bg-surface-3 p-4 rounded-2xl border border-line-2 flex flex-col items-center gap-2 hover:bg-surface-4 active:scale-95 transition-all"
                  >
                    <Bell className="w-6 h-6 text-amber-500" />
                    <span className="font-bold text-[var(--ink-base)] text-sm">الإشعارات</span>
                  </button>
                  <button
                    onClick={() => navigate({ to: "/telegram/contests" })}
                    className="bg-surface-3 p-4 rounded-2xl border border-line-2 flex flex-col items-center gap-2 hover:bg-surface-4 active:scale-95 transition-all"
                  >
                    <Trophy className="w-6 h-6 text-purple-500" />
                    <span className="font-bold text-[var(--ink-base)] text-sm">المسابقات</span>
                  </button>
                  <button
                    onClick={() => navigate({ to: "/telegram/referrals" })}
                    className="bg-surface-3 p-4 rounded-2xl border border-line-2 flex flex-col items-center gap-2 hover:bg-surface-4 active:scale-95 transition-all col-span-2"
                  >
                    <Users className="w-6 h-6 text-indigo-500" />
                    <span className="font-bold text-[var(--ink-base)] text-sm">الإحالات</span>
                  </button>
                </div>
              )}

              <button
                onClick={() => window.Telegram?.WebApp?.close()}
                className="w-full bg-surface-3 text-[var(--ink-base)] py-4 rounded-[20px] font-black border-2 border-line-2 shadow-sm cursor-pointer flex items-center justify-center gap-2 mt-4"
              >
                <LogOut className="w-5 h-5" />
                <span>إغلاق التطبيق</span>
              </button>
            </div>
          )}

          {status === "failed" && (
            <div className="py-8 space-y-6">
              <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto border-4 border-red-500/20">
                <span className="text-3xl">⚠️</span>
              </div>
              <p className="text-red-600 font-black text-lg leading-tight">
                {error === "Phone mismatch"
                  ? "رقم الهاتف المرتبط بحساب تلغرام لا يطابق الرقم الذي أدخلته."
                  : error || "حدث خطأ غير متوقع"}
              </p>
              <button
                onClick={() => window.location.reload()}
                className="text-sm font-bold text-[var(--ink-soft)] underline underline-offset-4"
              >
                إعادة المحاولة
              </button>
            </div>
          )}
        </div>

        {/* Branding Footer */}
        <div className="mt-auto py-10 opacity-40">
          <p className="text-[10px] text-[var(--ink-mute)] font-black text-center uppercase tracking-[0.3em]">
            Bananto Platform
          </p>
        </div>
      </main>
    </div>
  );
}
