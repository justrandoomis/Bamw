/**
 * Where a member chooses how the shop reaches them, and about what.
 *
 * Rendered by the account settings screen and by the Telegram Mini App's
 * `/telegram/notifications`, so the two cannot drift apart.
 *
 * Every row says what is true, not what was hoped:
 *
 *   - Browser — on this device, blocked by the browser, not supported here,
 *     or (iPhone) needs the site on the home screen first. Hidden entirely
 *     until the owner sets the VAPID keys.
 *   - Email — the address, masked, with its switch; «غير متاح» when the account
 *     has no real address. Hidden until the owner sets up sending.
 *   - Telegram — linked, with its switch, or a button that links it.
 *
 * The category switches are the ones the Telegram screen always had: moved
 * first, saved, and put back if the save fails — a switch is not off until
 * the server says it is.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  BellRing,
  Check,
  Gift,
  Loader2,
  Mail,
  MessageSquare,
  Send,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { tr, useI18n } from "@/i18n";
import { api } from "@/lib/api";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  readNotificationPreferences,
  type NotificationChannels,
  type NotificationPreferences,
} from "@/lib/notification-preferences";
import { telegramLinkUsable, telegramReachesMember } from "@/lib/telegramNudge";
import {
  browserPushActive,
  detectPushSupport,
  disableBrowserPush,
  enableBrowserPush,
  fetchNotificationStatus,
  notificationPermission,
  NOTIFICATION_STATUS_KEY,
  type PushSupport,
} from "@/lib/web-push-browser";

const TELEGRAM_STATUS = ["telegram-link"] as const;
const WAIT_FOR_LINK_MS = 16 * 60_000;

type SwitchableKey = "orders" | "messages" | "promotions";
type Categories = Pick<NotificationPreferences, SwitchableKey>;

/** What each switch turns off, said accurately rather than aspirationally. */
const ROWS: {
  key: SwitchableKey;
  title: string;
  detail: string;
  icon: typeof ShoppingBag;
  tint: string;
}[] = [
  {
    key: "orders",
    title: "تحديثات الطلبات",
    detail: "إنشاء الطلب، تغيّر الحالة، تسليم الحساب، والموافقة على تعبئة المحفظة",
    icon: ShoppingBag,
    tint: "text-green-600 bg-green-500/10",
  },
  {
    key: "messages",
    title: "ردود الدعم",
    detail: "عند رد خدمة العملاء (تبقى الرسالة في المحادثة دائماً)",
    icon: MessageSquare,
    tint: "text-[#0088cc] bg-[#0088cc]/10",
  },
  {
    key: "promotions",
    title: "تنبيهات انخفاض الأسعار",
    detail: "عند تغيّر سعر منتج في قائمة مفضّلاتك",
    icon: Gift,
    tint: "text-purple-500 bg-purple-500/10",
  },
];

function Toggle({
  on,
  label,
  busy,
  disabled,
  onClick,
}: {
  on: boolean;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={`relative h-6 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
        on ? "bg-green-500" : "bg-muted"
      }`}
    >
      {busy ? (
        <Loader2 className="absolute left-4 top-1 h-4 w-4 animate-spin text-white" />
      ) : (
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
            on ? "left-0.5" : "left-[26px]"
          }`}
        />
      )}
    </button>
  );
}

function Row({
  icon,
  tint,
  title,
  detail,
  children,
}: {
  icon: ReactNode;
  tint: string;
  title: string;
  detail: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 p-4 last:border-b-0">
      <div className="flex min-w-0 items-center gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}>
          {icon}
        </div>
        <div className="min-w-0 text-start">
          <p className="text-sm font-bold text-[var(--ink)]">{title}</p>
          <div className="text-xs font-semibold text-[var(--muted-ink)]">{detail}</div>
        </div>
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

function openTelegram(url: string): void {
  const webApp = window.Telegram?.WebApp;
  if (webApp?.initData && webApp.openTelegramLink) webApp.openTelegramLink(url);
  else window.open(url, "_blank", "noopener");
}

export function NotificationSettingsPanel() {
  const lang = useI18n((state) => state.lang);
  const queryClient = useQueryClient();

  /* ------------------------------------------------------------ categories */

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Categories>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [saving, setSaving] = useState<SwitchableKey | keyof NotificationChannels | null>(null);
  const [savedAt, setSavedAt] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (cancelled) return;
        setSettings(readNotificationPreferences(res.user?.settings));
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        // The defaults are what the shop does anyway, so a failed read shows
        // the truth rather than an empty screen.
        setLoading(false);
        setError(tr("تعذّر تحميل تفضيلاتك. أعد المحاولة لاحقاً."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleSetting = async (key: SwitchableKey) => {
    if (saving) return;
    const next = { ...settings, [key]: !settings[key] };
    /*
      Moved first, then saved. A switch that waits for the network before it
      moves reads as broken on a slow connection — and if the save fails the
      switch moves back, which is the honest outcome.
    */
    setSettings(next);
    setSaving(key);
    setError("");
    try {
      const res = await api.updateProfile({ settings: { notifications: next } });
      // Read back from what the server stored: the switch shows the shop's answer.
      setSettings(readNotificationPreferences(res.user?.settings));
      setSavedAt(Date.now());
    } catch {
      setSettings(settings);
      setError(tr("لم يتم حفظ التغيير. تحقّق من اتصالك وأعد المحاولة."));
    } finally {
      setSaving(null);
    }
  };

  /* -------------------------------------------------------------- channels */

  const status = useQuery({
    queryKey: NOTIFICATION_STATUS_KEY,
    queryFn: fetchNotificationStatus,
    staleTime: 30_000,
    retry: false,
  });
  const channels = status.data?.channels;

  const toggleChannel = async (key: keyof NotificationChannels) => {
    if (saving || !channels || !status.data) return;
    const flipped = !channels[key];
    setSaving(key);
    setError("");
    queryClient.setQueryData(NOTIFICATION_STATUS_KEY, {
      ...status.data,
      channels: { ...channels, [key]: flipped },
    });
    try {
      await api.updateProfile({ settings: { notifications: { channels: { [key]: flipped } } } });
      setSavedAt(Date.now());
    } catch {
      setError(tr("لم يتم حفظ التغيير. تحقّق من اتصالك وأعد المحاولة."));
    } finally {
      setSaving(null);
      // Either way, show what the server holds now — the moved switch or the old one.
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    }
  };

  /* --------------------------------------------------------------- browser */

  const [support, setSupport] = useState<PushSupport>("unsupported");
  const [permission, setPermission] = useState<string>("default");
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);

  useEffect(() => {
    // Read after mount: the server render has no browser to ask.
    setSupport(detectPushSupport());
    setPermission(notificationPermission());
    let alive = true;
    void browserPushActive().then((on) => {
      if (alive) setDeviceOn(on);
    });
    return () => {
      alive = false;
    };
  }, []);

  const turnDeviceOn = async () => {
    const key = status.data?.push.publicKey;
    if (!key || deviceBusy) return;
    setDeviceBusy(true);
    // Straight from the tap: the permission prompt is the first thing it does.
    const result = await enableBrowserPush(key);
    setDeviceBusy(false);
    setPermission(notificationPermission());
    if (result === "on") {
      setDeviceOn(true);
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    }
  };

  const turnDeviceOff = async () => {
    if (deviceBusy) return;
    setDeviceBusy(true);
    await disableBrowserPush();
    setDeviceBusy(false);
    setDeviceOn(false);
    void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
  };

  /* -------------------------------------------------------------- telegram */

  const [waitingForTelegram, setWaitingForTelegram] = useState(false);
  const waitingSince = useRef(0);
  const [link, setLink] = useState<{ url: string; expiresAt?: string } | null>(null);
  const telegram = useQuery({
    queryKey: TELEGRAM_STATUS,
    queryFn: () => api.telegramStatus(),
    staleTime: waitingForTelegram ? 0 : 30_000,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: () =>
      waitingForTelegram && Date.now() - waitingSince.current < WAIT_FOR_LINK_MS ? 3000 : false,
  });
  const telegramLinked = telegram.data ? telegramReachesMember(telegram.data) : null;

  // Fetched ahead, so the button opens the bot inside the tap (Safari drops a late popup).
  useEffect(() => {
    if (telegramLinked !== false || link) return;
    let alive = true;
    api
      .telegramLink()
      .then((res) => {
        if (alive) setLink({ url: res.deep_link, expiresAt: res.expires_at });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [telegramLinked, link]);

  useEffect(() => {
    if (waitingForTelegram && telegramLinked) setWaitingForTelegram(false);
  }, [waitingForTelegram, telegramLinked]);

  const linkTelegram = useCallback(() => {
    waitingSince.current = Date.now();
    setWaitingForTelegram(true);
    if (telegramLinkUsable(link)) {
      openTelegram(link!.url);
      return;
    }
    void api
      .telegramLink()
      .then((res) => {
        setLink({ url: res.deep_link, expiresAt: res.expires_at });
        openTelegram(res.deep_link);
      })
      .catch(() => setWaitingForTelegram(false));
  }, [link]);

  /* ------------------------------------------------------------------ test */

  const [testState, setTestState] = useState<"idle" | "sending" | "sent" | "none" | "failed">(
    "idle",
  );
  const sendTest = async () => {
    if (testState === "sending") return;
    setTestState("sending");
    try {
      const res = await api.fetch<{
        reached?: { browser: number; telegram: boolean; email: boolean };
      }>("/api/notifications", { method: "POST", body: JSON.stringify({ action: "test" }) });
      const reached = res.reached;
      setTestState(
        reached && (reached.browser > 0 || reached.telegram || reached.email) ? "sent" : "none",
      );
    } catch {
      setTestState("failed");
    }
  };

  /* ---------------------------------------------------------------- render */

  if (loading) {
    return (
      <div className="flex justify-center py-12" aria-busy="true">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--muted-ink)]" />
      </div>
    );
  }

  const pushEnabled = Boolean(status.data?.push.enabled && status.data.push.publicKey);
  const browserDetail =
    deviceOn === null && support === "supported"
      ? tr("جارٍ التحقق…")
      : deviceOn
        ? tr("مفعّلة على هذا الجهاز")
        : support === "ios-install"
          ? tr("على الآيفون: أضف الموقع إلى الشاشة الرئيسية ثم افتحه من هناك لتفعيلها.")
          : support === "unsupported"
            ? tr("هذا المتصفح لا يدعم الإشعارات.")
            : permission === "denied"
              ? tr("محظورة من المتصفح — اسمح بها من إعدادات الموقع في المتصفح.")
              : tr("غير مفعّلة على هذا الجهاز");

  return (
    <div className="space-y-4" dir={lang === "en" ? "ltr" : "rtl"}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/15">
          <Bell className="h-5 w-5 text-amber-500" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-black text-[var(--ink)]">{tr("الإشعارات")}</h2>
          <p className="text-xs font-semibold text-[var(--muted-ink)]">
            {tr("كيف نخبرك عند رد الدعم وتحديث طلباتك")}
          </p>
        </div>
      </div>

      {error && (
        <p className="rounded-2xl border border-[var(--brand-red)]/20 bg-[var(--brand-red)]/5 p-3 text-center text-xs font-bold text-[var(--brand-red)]">
          {error}
        </p>
      )}
      {!error && savedAt > 0 && (
        <p className="flex items-center justify-center gap-1 text-center text-xs font-bold text-green-600">
          <Check className="h-4 w-4" /> {tr("تم الحفظ")}
        </p>
      )}

      <section
        aria-label={tr("طرق الإشعار")}
        className="overflow-hidden rounded-2xl border border-border bg-card"
      >
        {pushEnabled && (
          <Row
            icon={<BellRing className="h-5 w-5" />}
            tint="text-amber-600 bg-amber-500/10"
            title={tr("إشعارات المتصفح")}
            detail={
              support === "ios-install" ? (
                <span className="flex items-start gap-1">
                  <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {browserDetail}
                </span>
              ) : (
                browserDetail
              )
            }
          >
            {support === "supported" && permission !== "denied" && deviceOn !== null && (
              <button
                type="button"
                disabled={deviceBusy}
                onClick={() => void (deviceOn ? turnDeviceOff() : turnDeviceOn())}
                className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold disabled:opacity-60 ${
                  deviceOn
                    ? "border border-border bg-card text-[var(--ink)]"
                    : "bg-primary text-primary-foreground"
                }`}
              >
                {deviceBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {deviceOn ? tr("إيقاف") : tr("تفعيل")}
              </button>
            )}
          </Row>
        )}

        {status.data?.email.configured && (
          <Row
            icon={<Mail className="h-5 w-5" />}
            tint="text-rose-600 bg-rose-500/10"
            title={tr("البريد الإلكتروني")}
            detail={
              status.data.email.enabled && status.data.email.address ? (
                <span dir="ltr">{status.data.email.address}</span>
              ) : (
                tr("غير متاح — لا يوجد بريد في حسابك")
              )
            }
          >
            {status.data.email.enabled && channels && (
              <Toggle
                on={channels.email}
                label={tr("البريد الإلكتروني")}
                busy={saving === "email"}
                disabled={saving !== null}
                onClick={() => void toggleChannel("email")}
              />
            )}
          </Row>
        )}

        <Row
          icon={<Send className="h-5 w-5" />}
          tint="text-[#229ED9] bg-[#2AABEE]/10"
          title={tr("تلغرام")}
          detail={
            telegramLinked
              ? telegram.data?.telegram_username
                ? `${tr("مربوط")} · @${telegram.data.telegram_username}`
                : tr("مربوط")
              : waitingForTelegram
                ? tr("اضغط «ابدأ» في البوت ثم ارجع — يتفعّل تلقائياً.")
                : telegramLinked === false
                  ? tr("غير مربوط")
                  : tr("جارٍ التحقق…")
          }
        >
          {telegramLinked && channels ? (
            <Toggle
              on={channels.telegram}
              label={tr("تلغرام")}
              busy={saving === "telegram"}
              disabled={saving !== null}
              onClick={() => void toggleChannel("telegram")}
            />
          ) : telegramLinked === false ? (
            <button
              type="button"
              onClick={linkTelegram}
              className="flex h-9 items-center gap-1.5 rounded-full bg-[#2AABEE] px-3 text-xs font-bold text-white"
            >
              {waitingForTelegram ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {waitingForTelegram ? tr("فتح تلغرام") : tr("ربط تلغرام")}
            </button>
          ) : null}
        </Row>
      </section>

      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          disabled={testState === "sending"}
          onClick={() => void sendTest()}
          className="flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
        >
          {testState === "sending" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <BellRing className="h-4 w-4" />
          )}
          {tr("إرسال إشعار تجريبي")}
        </button>
        {testState !== "idle" && testState !== "sending" && (
          <p role="status" className="text-xs font-semibold text-[var(--muted-ink)]">
            {testState === "sent"
              ? tr("أُرسل — تحقّق من جهازك.")
              : testState === "none"
                ? tr("لا توجد طريقة إشعار مفعّلة بعد.")
                : tr("تعذّر الإرسال — انتظر دقيقة وأعد المحاولة.")}
          </p>
        )}
      </div>

      <section
        aria-label={tr("ما الذي نخبرك به")}
        className="overflow-hidden rounded-2xl border border-border bg-card"
      >
        {ROWS.map((row) => {
          const Icon = row.icon;
          return (
            <Row
              key={row.key}
              icon={<Icon className="h-5 w-5" />}
              tint={row.tint}
              title={tr(row.title)}
              detail={tr(row.detail)}
            >
              <Toggle
                on={settings[row.key]}
                label={tr(row.title)}
                busy={saving === row.key}
                disabled={saving !== null}
                onClick={() => void toggleSetting(row.key)}
              />
            </Row>
          );
        })}
        <Row
          icon={<ShieldAlert className="h-5 w-5" />}
          tint="text-[var(--brand-red)] bg-[var(--brand-red)]/10"
          title={tr("تنبيهات الأمان")}
          detail={tr("رمز تسجيل الدخول والتحقق — دائماً مفعّلة")}
        >
          <span className="rounded-full border border-[var(--brand-red)]/20 bg-[var(--brand-red)]/10 px-3 py-1 text-[11px] font-black text-[var(--brand-red)]">
            {tr("إلزامي")}
          </span>
        </Row>
      </section>

      <p className="pt-1 text-center text-xs font-semibold text-[var(--muted-ink)]">
        {/*
          The reason, not just the rule. The sign-in code arrives over
          Telegram: a member who could switch it off would be a member who
          cannot sign in, and would never connect the two.
        */}
        {tr(
          "رمز تسجيل الدخول يصلك عبر تلغرام، لذلك لا يمكن إيقاف تنبيهات الأمان — إيقافها يعني تعذّر دخولك إلى حسابك.",
        )}
      </p>
    </div>
  );
}
