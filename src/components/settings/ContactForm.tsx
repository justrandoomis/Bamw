import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2, MessageCircle } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";

import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { playSound } from "@/utils/audio";

/**
 * «تواصل معنا» — a subject and a message, delivered to the support team.
 *
 * It used to post to `/api/send-message`, a route that does not exist: the 404
 * did not throw, so the button said «تم الإرسال بنجاح» and the message went
 * nowhere. It now opens a support conversation with the subject and posts the
 * message in it — the same place the team already answers, and where the
 * member will see the reply.
 *
 * The button's words and colour are React state, not `innerText` written
 * into the DOM behind React's back.
 */
type Phase = "idle" | "sending" | "sent" | "failed";

const SUBJECT_MAX = 120;
const BODY_MAX = 2000;

export default function ContactForm() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const ids = useId();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  /** a conversation opened by an attempt whose message then failed — reused, not doubled */
  const openedThread = useRef<string | null>(null);

  const missingSubject = tried && !subject.trim();
  const missingMessage = tried && !message.trim();

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!subject.trim() || !message.trim() || phase === "sending") return;
    setPhase("sending");
    setError("");
    try {
      if (!openedThread.current) {
        const { thread } = await api.createThread(subject.trim(), "GENERAL_SUPPORT");
        openedThread.current = thread.id;
      }
      await api.sendMessage({ threadId: openedThread.current, text: message.trim() });
      openedThread.current = null;
      playSound("bumper_end", 0.6);
      setPhase("sent");
      setSubject("");
      setMessage("");
      setTried(false);
    } catch (caught) {
      playSound("error", 0.6);
      setError((caught as Error)?.message || "");
      setPhase("failed");
    }
  };

  if (phase === "sent") {
    return (
      <div className="flex flex-col items-center gap-3 p-4 text-center" role="status">
        <CheckCircle2 className="size-10 text-emerald-500" aria-hidden />
        <p className="text-[15px] font-bold">{t("تم إرسال رسالتك")}</p>
        <p className="text-[13px] text-muted-foreground">
          {t("سنرد عليك في المحادثة، وتصلك الإشعارات عند الرد.")}
        </p>
        <div className="grid w-full grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/chat" })}
            className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-foreground text-[13px] font-bold text-background"
          >
            <MessageCircle className="size-4" aria-hidden />
            {t("فتح المحادثة")}
          </button>
          <button
            type="button"
            onClick={() => setPhase("idle")}
            className="h-11 rounded-2xl border border-border bg-card text-[13px] font-bold"
          >
            {t("رسالة أخرى")}
          </button>
        </div>
      </div>
    );
  }

  const input =
    "w-full rounded-2xl bg-muted/60 px-4 text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-500/60";

  return (
    <form onSubmit={send} noValidate className="space-y-3 p-2.5">
      <div className="space-y-1.5">
        <label htmlFor={`${ids}-subject`} className="block px-1 text-[13px] font-bold">
          {t("الموضوع")}
        </label>
        <input
          id={`${ids}-subject`}
          type="text"
          value={subject}
          maxLength={SUBJECT_MAX}
          onChange={(e) => setSubject(e.target.value)}
          aria-invalid={missingSubject}
          className={`${input} h-12`}
          placeholder={t("مثلاً: سؤال عن طلبي")}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${ids}-body`} className="block px-1 text-[13px] font-bold">
          {t("رسالتك")}
        </label>
        <textarea
          id={`${ids}-body`}
          value={message}
          maxLength={BODY_MAX}
          onChange={(e) => setMessage(e.target.value)}
          aria-invalid={missingMessage}
          className={`${input} min-h-28 py-3 leading-relaxed`}
          placeholder={t("اكتب ما تحتاجه وسنرد عليك")}
        />
      </div>
      <p role="alert" className="min-h-4 px-1 text-[12px] font-bold text-red-600 dark:text-red-400">
        {missingSubject || missingMessage
          ? t("اكتب الموضوع والرسالة أولاً")
          : phase === "failed"
            ? error
              ? t(error)
              : t("تعذّر إرسال الرسالة، حاول مرة أخرى")
            : ""}
      </p>
      <button
        type="submit"
        disabled={phase === "sending"}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-foreground text-[15px] font-bold text-background disabled:opacity-70"
      >
        {phase === "sending" && <Loader2 className="size-5 animate-spin" aria-hidden />}
        {phase === "sending" ? t("جاري الإرسال...") : t("إرسال الرسالة")}
      </button>
    </form>
  );
}
