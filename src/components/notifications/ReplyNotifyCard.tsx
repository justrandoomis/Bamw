/**
 * «نرد عادةً خلال دقائق — كيف نخبرك عند الرد؟»
 *
 * Shown in the thread, on the shop's side, right after the member's first
 * message in a support or order chat (see `replyNotifyAsk.ts` for when). It
 * offers the ways the shop can reach them, best first:
 *
 *   1. this browser — one tap, the permission prompt comes from that tap;
 *   2. Telegram — the same link flow as the after-order nudge;
 *   3. email — when the owner has set up sending and the member has an address.
 *
 * It does not show when a channel that reaches them at once is already on
 * (this device subscribed, or Telegram linked), and so never inside the
 * Telegram Mini App of a linked member. «لاحقاً» puts it away for a while.
 *
 * Lazily loaded: none of this, nor the push code under it, is in the chat's
 * first download.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, CheckCircle2, Loader2, Mail, Send, Smartphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { tr, useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { bubbleRow } from "@/lib/chatSides";
import { telegramLinkUsable, telegramReachesMember } from "@/lib/telegramNudge";
import {
  browserPushActive,
  detectPushSupport,
  enableBrowserPush,
  fetchNotificationStatus,
  notificationPermission,
  NOTIFICATION_STATUS_KEY,
} from "@/lib/web-push-browser";

import { askSnoozed, finishAsk, snoozeAsk } from "./replyNotifyAsk";

const TELEGRAM_STATUS = ["telegram-link"] as const;
const WAIT_FOR_LINK_MS = 16 * 60_000;

type Option = "browser" | "telegram" | "email";
type Step = "ask" | "waiting-telegram" | "done";

function openTelegram(url: string): void {
  const webApp = window.Telegram?.WebApp;
  if (webApp?.initData && webApp.openTelegramLink) webApp.openTelegramLink(url);
  else window.open(url, "_blank", "noopener");
}

export default function ReplyNotifyCard() {
  useI18n((state) => state.lang);
  const queryClient = useQueryClient();
  const [snoozed] = useState(() => askSnoozed());
  const [step, setStep] = useState<Step>("ask");
  const [doneText, setDoneText] = useState("");
  const [busy, setBusy] = useState<Option | null>(null);
  const [denied, setDenied] = useState(() => notificationPermission() === "denied");
  const [pushActive, setPushActive] = useState<boolean | null>(null);
  const [closed, setClosed] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt?: string } | null>(null);
  const waitingSince = useRef(0);
  const [support] = useState(() => detectPushSupport());

  const status = useQuery({
    queryKey: NOTIFICATION_STATUS_KEY,
    queryFn: fetchNotificationStatus,
    enabled: !snoozed,
    staleTime: 60_000,
    retry: false,
  });
  const telegram = useQuery({
    queryKey: TELEGRAM_STATUS,
    queryFn: () => api.telegramStatus(),
    enabled: !snoozed,
    staleTime: step === "waiting-telegram" ? 0 : 60_000,
    retry: false,
    refetchInterval: () =>
      step === "waiting-telegram" && Date.now() - waitingSince.current < WAIT_FOR_LINK_MS
        ? 3000
        : false,
  });

  useEffect(() => {
    if (snoozed) return;
    let alive = true;
    void browserPushActive().then((on) => {
      if (alive) setPushActive(on);
    });
    return () => {
      alive = false;
    };
  }, [snoozed]);

  const telegramReachable = telegram.data ? telegramReachesMember(telegram.data) : null;
  const pushReady = Boolean(status.data?.push?.enabled && status.data.push?.publicKey);

  const options: Option[] = [];
  if (pushReady && support === "supported" && !denied) options.push("browser");
  if (telegramReachable === false) options.push("telegram");
  if (status.data?.email?.enabled) options.push("email");
  const iosHint = pushReady && support === "ios-install";

  /*
    The bot link is fetched while the member reads, so the Telegram button can
    open it inside the same tap — a window opened after a network wait is a
    popup Safari drops.
  */
  useEffect(() => {
    if (step !== "ask" || telegramReachable !== false || link) return;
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
  }, [step, telegramReachable, link]);

  useEffect(() => {
    if (step === "waiting-telegram" && telegramReachable) {
      finishAsk();
      setDoneText(tr("تم ربط تلغرام — سيصلك الرد هناك."));
      setStep("done");
    }
  }, [step, telegramReachable]);

  const later = useCallback(() => {
    snoozeAsk();
    setClosed(true);
  }, []);

  const turnOnBrowser = async () => {
    const key = status.data?.push?.publicKey;
    if (!key || busy) return;
    setBusy("browser");
    // Straight from the tap: `enableBrowserPush` asks for permission before anything else.
    const result = await enableBrowserPush(key);
    setBusy(null);
    if (result === "on") {
      finishAsk();
      setPushActive(true);
      setDoneText(tr("تم — سنخبرك على هذا الجهاز عند الرد."));
      setStep("done");
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    } else if (result === "denied") {
      setDenied(true);
    }
  };

  const linkTelegram = () => {
    waitingSince.current = Date.now();
    setStep("waiting-telegram");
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
      .catch(() => setStep("ask"));
  };

  const chooseEmail = async () => {
    if (busy) return;
    setBusy("email");
    try {
      await api.updateProfile({ settings: { notifications: { channels: { email: true } } } });
      finishAsk();
      setDoneText(tr("تم — سنراسلك على بريدك إن لم تكن في المحادثة."));
      setStep("done");
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    } catch {
      /* The button stays; the member can try again or choose another way. */
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (step !== "done") return;
    const timer = setTimeout(() => setClosed(true), 5000);
    return () => clearTimeout(timer);
  }, [step]);

  /*
    Shown once every answer is in and none of them says the member is already
    reached: this device subscribed, or Telegram linked (which is also what
    keeps it out of the Mini App of a linked member).
  */
  const visible =
    !snoozed &&
    !closed &&
    (step === "done" ||
      (Boolean(status.data) &&
        pushActive === false &&
        !telegram.isLoading &&
        !telegramReachable &&
        (options.length > 0 || iosHint)));

  /*
    The thread scrolled to the member's message before this card existed, so
    the card would open below the fold. Bring it into view once, gently.
  */
  const cardRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!visible || scrolled.current) return;
    scrolled.current = true;
    cardRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [visible]);

  // Decided only on answers: no flash of a card that is about to vanish.
  if (!visible) return null;

  const recommended = options[0];
  const buttonClass = (option: Option) =>
    option === recommended
      ? option === "telegram"
        ? "bg-[#2AABEE] text-white"
        : "bg-primary text-primary-foreground"
      : "border border-[var(--line)] bg-card text-[var(--ink)]";

  return (
    <div ref={cardRef} className={`${bubbleRow(false)} mt-3`} data-reply-notify-card={step}>
      <div
        role="region"
        aria-label={tr("كيف نخبرك عند الرد؟")}
        className="w-[min(20rem,85%)] rounded-2xl border border-[var(--line)] bg-card px-4 py-3 text-[var(--ink)] shadow-xs"
      >
        {step === "done" ? (
          <p role="status" className="flex items-center gap-2 text-[13.5px] font-semibold">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            {doneText}
          </p>
        ) : step === "waiting-telegram" ? (
          <div className="space-y-2">
            <p className="text-[13.5px] font-semibold">
              {tr("اضغط «ابدأ» في بوت بنانتو، ثم ارجع إلى هنا — يتفعّل تلقائياً.")}
            </p>
            <p
              role="status"
              className="flex items-center gap-2 text-[12px] font-medium text-[var(--muted-ink)]"
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {tr("بانتظار التفعيل…")}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={linkTelegram}
                className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#2AABEE] px-3 text-[13px] font-bold text-white active:scale-[0.97]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {tr("فتح تلغرام")}
              </button>
              <button
                type="button"
                onClick={later}
                className="h-9 rounded-full px-3 text-[13px] font-semibold text-[var(--muted-ink)]"
              >
                {tr("لاحقاً")}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="flex items-start gap-2 text-[14px] font-bold leading-snug">
              <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {tr("نرد عادةً خلال دقائق — كيف نخبرك عند الرد؟")}
            </p>

            <div className="grid gap-2">
              {options.map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={busy !== null}
                  onClick={
                    option === "browser"
                      ? () => void turnOnBrowser()
                      : option === "telegram"
                        ? linkTelegram
                        : () => void chooseEmail()
                  }
                  className={`flex min-h-10 items-center justify-center gap-2 rounded-full px-3 text-[13.5px] font-bold transition-transform active:scale-[0.97] disabled:opacity-70 ${buttonClass(option)}`}
                >
                  {busy === option ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : option === "browser" ? (
                    <BellRing className="h-4 w-4" aria-hidden="true" />
                  ) : option === "telegram" ? (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  )}
                  {option === "browser"
                    ? tr("إشعارات المتصفح")
                    : option === "telegram"
                      ? tr("ربط تلغرام")
                      : tr("البريد الإلكتروني")}
                  {option === "email" && status.data?.email?.address ? (
                    <span className="text-[11.5px] font-medium opacity-80" dir="ltr">
                      {status.data.email?.address}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            {iosHint && (
              <p className="flex items-start gap-2 rounded-xl bg-muted/50 px-3 py-2 text-[12px] font-medium text-[var(--muted-ink)]">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {tr(
                  "لتصلك الإشعارات على الآيفون: أضف الموقع إلى الشاشة الرئيسية (زر المشاركة ← «إضافة إلى الشاشة الرئيسية») ثم افتحه من هناك.",
                )}
              </p>
            )}
            {denied && pushReady && support === "supported" && (
              <p className="text-[12px] font-medium text-[var(--muted-ink)]">
                {tr("إشعارات المتصفح محظورة لهذا الموقع — يمكنك السماح بها من إعدادات المتصفح.")}
              </p>
            )}

            <button
              type="button"
              onClick={later}
              className="w-full text-center text-[12.5px] font-semibold text-[var(--muted-ink)]"
            >
              {tr("لاحقاً")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
