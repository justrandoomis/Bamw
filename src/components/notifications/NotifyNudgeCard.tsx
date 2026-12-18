/**
 * The card behind `<NotifyNudge>`: Telegram first, the browser second, email
 * third — and email only for what email carries.
 *
 *   1. Telegram — one tap opens the bot with a link that ties it to this
 *      account; the card waits and says so when the member comes back. Also
 *      for a member who blocked the bot: the same link opens it again.
 *   2. This browser — only once the owner has set the push keys, and the
 *      permission prompt comes from the tap. An iPhone in a Safari tab is told
 *      about the home screen instead of being given a button that cannot work,
 *      and a browser that refused is told where to undo it.
 *   3. Email — never offered as a way to hear about a message, because it is
 *      not one. It says what it does: deliveries and top-ups.
 *
 * Shows only when the server says nothing instant reaches this member and they
 * did not choose that themselves in the settings.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, CheckCircle2, Loader2, Mail, Send, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { tr, useI18n } from "@/i18n";
import { api } from "@/lib/api";
import {
  browserPushActive,
  detectPushSupport,
  enableBrowserPush,
  fetchNotificationStatus,
  notificationPermission,
  NOTIFICATION_STATUS_KEY,
} from "@/lib/web-push-browser";

import { nudgeDue, nudgeLater, nudgeShown, type NudgePlace } from "./nudgeMemory";
import { useTelegramConnect } from "./useTelegramConnect";

/** Why it is worth it, here. */
const COPY: Record<NudgePlace, { title: string; detail: string }> = {
  order: {
    title: "نخبرك فور وصول طلبك؟",
    detail: "لا تصلك إشعاراتنا الآن. فعّلها ليصلك الخبر حال جاهزية الطلب.",
  },
  chat: {
    title: "نخبرك عندما نرد؟",
    detail: "نرد عادةً خلال دقائق، ولا حاجة للانتظار هنا.",
  },
  topup: {
    title: "نخبرك فور إضافة الرصيد؟",
    detail: "طلب الشحن قيد المراجعة. فعّل الإشعارات ليصلك الخبر حال الموافقة.",
  },
  profile: {
    title: "لا تصلك إشعاراتنا",
    detail: "فعّل طريقة واحدة ليصلك خبر طلباتك ورسائلنا.",
  },
  request: {
    title: "نخبرك عند توفر اللعبة؟",
    detail: "فعّل الإشعارات ليصلك الخبر حال توفرها.",
  },
};

export default function NotifyNudgeCard({
  place,
  className = "",
}: {
  place: NudgePlace;
  className?: string;
}) {
  useI18n((state) => state.lang);
  const queryClient = useQueryClient();
  const [due] = useState(() => nudgeDue(place));
  const [closed, setClosed] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<"browser" | "email" | null>(null);
  const [problem, setProblem] = useState("");
  const [denied, setDenied] = useState(() => notificationPermission() === "denied");
  const [support] = useState(() => detectPushSupport());

  const status = useQuery({
    queryKey: NOTIFICATION_STATUS_KEY,
    queryFn: fetchNotificationStatus,
    enabled: due,
    staleTime: 60_000,
    retry: false,
  });
  const reach = status.data?.reach;
  /*
    «muted» is a channel that works and that the member switched off. They have
    answered this question already, in the settings; asking again is nagging.
  */
  const wanted =
    due &&
    reach !== undefined &&
    reach.level !== "instant" &&
    reach.telegram !== "muted" &&
    reach.browser !== "muted";

  const pushReady = Boolean(status.data?.push.enabled && status.data.push.publicKey);
  /*
    A device the shop has dropped but the browser still holds is put back by
    this, without a question — so it is asked before the card is shown.
  */
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!wanted) return;
    if (!pushReady) {
      setDeviceOn(false);
      return;
    }
    let alive = true;
    void browserPushActive().then((on) => {
      if (alive) setDeviceOn(on);
    });
    return () => {
      alive = false;
    };
  }, [wanted, pushReady]);

  const telegram = useTelegramConnect(wanted && deviceOn === false);

  useEffect(() => {
    if (telegram.reachable && wanted && !done) {
      setDone(tr("تم ربط تلغرام. سيصلك الخبر هناك."));
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    }
    // Only the link taking matters; what it changes must not run this again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telegram.reachable]);

  const open = !closed && (done !== null || (wanted && deviceOn === false && telegram.settled));

  useEffect(() => {
    if (open) nudgeShown(place);
  }, [open, place]);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setClosed(true), 6000);
    return () => clearTimeout(timer);
  }, [done]);

  // In a conversation the thread has scrolled to the last message already.
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open && (place === "chat" || place === "order")) {
      card.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [open, place]);

  if (!open) return null;

  const turnOnBrowser = async () => {
    const key = status.data?.push.publicKey;
    if (!key || busy) return;
    setBusy("browser");
    setProblem("");
    // Straight from the tap: `enableBrowserPush` asks for permission before anything else.
    const result = await enableBrowserPush(key);
    setBusy(null);
    if (result === "on") {
      setDone(tr("تم. سيصلك الخبر على هذا الجهاز."));
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    } else if (result === "denied") setDenied(true);
    else if (result === "failed") setProblem(tr("تعذّر التفعيل. أعد المحاولة."));
  };

  const turnOnEmail = async () => {
    if (busy) return;
    setBusy("email");
    setProblem("");
    try {
      await api.updateProfile({ settings: { notifications: { channels: { email: true } } } });
      await queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATUS_KEY });
    } catch {
      setProblem(tr("تعذّر التفعيل. أعد المحاولة."));
    } finally {
      setBusy(null);
    }
  };

  const email = status.data?.email;
  const address = (
    <bdi dir="ltr" className="font-bold">
      {email?.address}
    </bdi>
  );
  const note =
    "flex items-start gap-2 text-[12.5px] font-medium leading-relaxed text-[var(--muted-ink)]";

  return (
    <section
      ref={card}
      aria-label={tr("الإشعارات")}
      data-notify-nudge={place}
      className={`rounded-2xl border border-border bg-card p-4 text-start text-[var(--ink)] animate-in fade-in duration-300 motion-reduce:animate-none ${className}`}
    >
      {done ? (
        <p role="status" className="flex items-center gap-2 text-[14px] font-bold">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden="true" />
          {done}
        </p>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <BellRing className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-black leading-snug">{tr(COPY[place].title)}</p>
              <p className="mt-0.5 text-[13px] font-medium leading-relaxed text-[var(--muted-ink)]">
                {telegram.waiting
                  ? tr("اضغط «ابدأ» في البوت ثم ارجع — يتفعّل تلقائياً.")
                  : telegram.blocked
                    ? tr("حسابك مربوط بتلغرام لكن البوت محظور. افتحه واضغط «ابدأ» ليعود.")
                    : tr(COPY[place].detail)}
              </p>
            </div>
          </div>

          <div className="mt-3 grid gap-2">
            {telegram.reachable === false && (
              <button
                type="button"
                onClick={telegram.connect}
                className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#1577a8] px-4 text-[14px] font-bold text-white transition-transform active:scale-[0.98]"
              >
                {telegram.waiting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                {telegram.waiting ? tr("فتح تلغرام") : tr("تفعيل عبر تلغرام")}
              </button>
            )}
            {pushReady && support === "supported" && !denied && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void turnOnBrowser()}
                className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-[14px] font-bold text-[var(--ink)] transition-transform active:scale-[0.98] disabled:opacity-70"
              >
                {busy === "browser" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <BellRing className="size-4" aria-hidden="true" />
                )}
                {tr("إشعارات على هذا الجهاز")}
              </button>
            )}
          </div>

          <div className="mt-2 space-y-2 empty:hidden">
            {pushReady && support === "ios-install" && (
              <p className={note}>
                <Smartphone className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {tr(
                    "لتصلك الإشعارات على الآيفون: أضف الموقع إلى الشاشة الرئيسية (زر المشاركة ← «إضافة إلى الشاشة الرئيسية») ثم افتحه من هناك.",
                  )}
                </span>
              </p>
            )}
            {pushReady && support === "supported" && denied && (
              <p className={note}>
                <BellRing className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {tr(
                    "إشعارات المتصفح محظورة لهذا الموقع — يمكنك السماح بها من إعدادات المتصفح.",
                  )}
                </span>
              </p>
            )}
            {email?.enabled && reach?.email === "on" && (
              <p className={note}>
                <Mail className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {address} {tr("يصله تسليم الطلبات وشحن المحفظة فقط.")}
                </span>
              </p>
            )}
            {email?.enabled && reach?.email === "muted" && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void turnOnEmail()}
                className="flex min-h-11 w-full items-center gap-2 rounded-xl text-start text-[12.5px] font-semibold text-[var(--ink)] disabled:opacity-70"
              >
                {busy === "email" ? (
                  <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Mail className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="underline underline-offset-4">
                  {tr("تفعيل البريد لتسليم الطلبات وشحن المحفظة فقط")}
                </span>
              </button>
            )}
          </div>

          {(problem || telegram.failed) && (
            <p role="alert" className="mt-2 text-[12.5px] font-bold text-[var(--brand-red)]">
              {problem || tr("تعذّر فتح تلغرام. أعد المحاولة.")}
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              nudgeLater(place);
              setClosed(true);
            }}
            className="-mb-2 mt-1 flex min-h-11 w-full items-center justify-center rounded-full text-[13.5px] font-semibold text-[var(--muted-ink)]"
          >
            {tr("لاحقاً")}
          </button>
        </>
      )}
    </section>
  );
}
