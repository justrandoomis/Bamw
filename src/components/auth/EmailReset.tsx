/**
 * «نسيت كلمة المرور» by email: the code card and the new-password card.
 *
 * The server never says whether the address has an account (see
 * src/lib/email-reset.server.ts), so these screens never claim an email was
 * sent to an account either — «إذا كان البريد مسجلاً سيصلك رمز» — and every
 * refused code reads the same.
 */
import { tr } from "@/i18n";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  CardWrapper,
  ErrorMsg,
  PasswordField,
  SubmitButton,
  calculateProgress,
} from "@/components/auth/AuthPieces";
import OtpBoxes from "@/components/auth/OtpBoxes";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import type { PublicUser } from "@/lib/types";
import { playSound } from "@/utils/audio";

const RESEND_SECONDS = 60;
const CODE_LIFE_SECONDS = 5 * 60;

/**
 * Whether the server can send email at all. False until it answers, so the
 * option never flashes up and vanishes on a server without the Resend secrets.
 */
export function useEmailResetAvailable(): boolean {
  const { data } = useQuery({
    queryKey: ["otp-capabilities"],
    queryFn: () => api.fetch<{ emailReset?: boolean }>("/api/otp?capabilities=1", undefined, 8000),
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return data?.emailReset === true;
}

export interface EmailResetSent {
  sent: boolean;
  notice?: string;
  retryAfter?: number;
  expiresAt?: string;
}

export function sendEmailResetCode(email: string) {
  return api.fetch<EmailResetSent>(
    "/api/otp",
    {
      method: "POST",
      body: JSON.stringify({ action: "send", purpose: "reset", channel: "email", email }),
    },
    45000,
  );
}

function checkEmailResetCode(input: { email: string; code: string; password?: string }) {
  return api.fetch<{ verified?: boolean; user?: PublicUser }>(
    "/api/otp",
    {
      method: "POST",
      body: JSON.stringify({ action: "verify", purpose: "reset", channel: "email", ...input }),
    },
    60000,
  );
}

/** Server copy is Arabic; the table carries its English and Kurdish. */
function errorText(err: unknown): { error?: string; hint?: string } {
  const e = err as { message?: string; hint?: string };
  return {
    ...(e?.message ? { error: tr(e.message) } : {}),
    ...(e?.hint ? { hint: tr(e.hint) } : {}),
  };
}

function useCountdown(start: number) {
  const [left, setLeft] = useState(start);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, setLeft] as const;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/* -------------------------------- the code -------------------------------- */

export function EmailCodeCard({
  email,
  codeSpent = false,
  onVerified,
  onChangeEmail,
  onCancel,
}: {
  email: string;
  /** Back here after the held code was refused: offer a new one at once. */
  codeSpent?: boolean;
  onVerified: (code: string) => void;
  onChangeEmail: () => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<{ error?: string; hint?: string }>({});
  const [resendIn, setResendIn] = useCountdown(codeSpent ? 0 : RESEND_SECONDS);
  const [expiresIn, setExpiresIn] = useCountdown(codeSpent ? 0 : CODE_LIFE_SECONDS);

  const resend = useMutation({
    mutationFn: () => sendEmailResetCode(email),
    onSuccess: (res) => {
      setCode("");
      setResendIn(res.retryAfter ?? RESEND_SECONDS);
      setExpiresIn(CODE_LIFE_SECONDS);
    },
    onError: (err) => setMessage(errorText(err)),
  });

  // Checked here, not spent: the code is used once, with the new password.
  const check = useMutation({
    mutationFn: () => checkEmailResetCode({ email, code }),
    onSuccess: () => onVerified(code),
    onError: (err) => setMessage(errorText(err)),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setMessage({});
    if (code.length < 6) {
      setMessage({ error: tr("يرجى إدخال رمز التحقق المكون من 6 أرقام بشكل صحيح") });
      return;
    }
    playSound("bumper_end", 0.6);
    check.mutate();
  };

  return (
    <CardWrapper title={tr("رمز التحقق")} subtitle="EMAIL CODE">
      <ErrorMsg error={message.error} hint={message.hint} />
      <div className="mb-4 rounded-2xl border-2 border-[var(--ink-soft)]/30 bg-[var(--ink-soft)]/5 px-4 py-3 text-center text-[13px] font-[700] leading-relaxed text-[var(--ink-soft)] sm:text-[15px]">
        <p className="font-[900]">{tr("أرسلنا رمزاً إلى بريدك")}</p>
        <p className="mt-1 break-all font-[900]" dir="ltr">
          {email}
        </p>
        <p className="mt-2 text-[12px] font-[600] sm:text-[13px]">
          {tr("إذا كان البريد مسجلاً سيصلك رمز")}
          {" — "}
          {tr("إن لم تجده فانظر في مجلد الرسائل غير المرغوب فيها.")}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <OtpBoxes code={code} setCode={setCode} />

        <p className="text-center text-[13px] font-[700] text-[var(--ink-soft)]/80 sm:text-[15px]">
          {expiresIn > 0 ? (
            <>
              {tr("ينتهي الرمز خلال")}{" "}
              <span className="font-[900] text-[var(--ink-soft)]" dir="ltr">
                {clock(expiresIn)}
              </span>
            </>
          ) : (
            tr("انتهت صلاحية الرمز، اطلب رمزاً جديداً")
          )}
        </p>

        <div className="mb-4 text-center">
          {resendIn > 0 ? (
            <p className="text-[14px] font-[700] text-[var(--ink-soft)]/70 sm:text-[16px]">
              {tr("إعادة إرسال الرمز بعد")}{" "}
              <span className="font-[900] text-[var(--ink-soft)]">{resendIn}</span> {tr("ثانية")}
            </p>
          ) : (
            <button
              type="button"
              disabled={resend.isPending}
              onClick={() => {
                setMessage({});
                playSound("bumper_end", 0.6);
                resend.mutate();
              }}
              className="text-[14px] font-[900] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-4 transition-opacity hover:opacity-70 disabled:opacity-50 sm:text-[16px]"
            >
              {tr("إعادة إرسال الرمز")}
            </button>
          )}
        </div>

        <SubmitButton
          isLoading={check.isPending}
          text={tr("تحقق")}
          progress={calculateProgress({ otp: code })}
        />
      </form>

      <div className="mt-6 space-y-4 text-center">
        <button
          type="button"
          onClick={onChangeEmail}
          className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70 sm:text-[16px]"
        >
          {tr("تغيير البريد الإلكتروني")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70 sm:text-[18px]"
        >
          {tr("إلغاء")}
        </button>
      </div>
    </CardWrapper>
  );
}

/* ---------------------------- the new password ---------------------------- */

export function EmailPasswordCard({
  email,
  code,
  onStartAgain,
}: {
  email: string;
  code: string;
  /** Back to the code card for a fresh code — the one held here was refused. */
  onStartAgain: () => void;
}) {
  const { acceptSession } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<{ error?: string; hint?: string }>({});
  const [codeRefused, setCodeRefused] = useState(false);

  const save = useMutation({
    mutationFn: () => checkEmailResetCode({ email, code, password }),
    // Signed in from here; /auth moves on by itself once the session is set.
    onSuccess: (res) => {
      if (res.user) acceptSession({ user: res.user });
    },
    onError: (err) => {
      const status = (err as { status?: number }).status;
      // A 400 that is not about the password is the code: it expired or was used.
      setCodeRefused(status === 400 && !/كلمة المرور/.test(String((err as Error).message)));
      setMessage(errorText(err));
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setMessage({});
    setCodeRefused(false);
    if (password.length < 8 || password.length > 128) {
      setMessage({ error: tr("يرجى إدخال كلمة مرور من 8 إلى 128 حرفاً") });
      return;
    }
    if (password !== confirm) {
      setMessage({ error: tr("كلمتا المرور غير متطابقتين") });
      return;
    }
    playSound("bumper_end", 0.6);
    save.mutate();
  };

  return (
    <CardWrapper title={tr("كلمة مرور جديدة")} subtitle="NEW PASSWORD">
      <ErrorMsg error={message.error} hint={message.hint} />
      {codeRefused && (
        <div className="mb-4 px-2">
          <button
            type="button"
            onClick={onStartAgain}
            className="w-full rounded-xl border-2 border-dashed border-[var(--ink-soft)]/30 py-3 text-[14px] font-[800] text-[var(--ink-soft)] hover:bg-[var(--ink-soft)]/5 sm:text-[16px]"
          >
            {tr("اطلب رمزاً جديداً")}
          </button>
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-6">
        <PasswordField
          label={tr("كلمة المرور الجديدة")}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={tr("إنشاء كلمة المرور")}
          autoComplete="new-password"
        />
        <PasswordField
          label={tr("تأكيد كلمة المرور")}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder={tr("أعد كتابة كلمة المرور")}
          autoComplete="new-password"
        />
        {/* Said as the member types, not only after «save»: still typing is not wrong yet. */}
        <p
          aria-live="polite"
          className={`-mt-1 min-h-4 px-4 text-right text-[12px] font-[800] ${
            confirm.length > 0 && confirm === password ? "text-emerald-700" : "text-red-600"
          }`}
        >
          {confirm.length === 0
            ? ""
            : confirm === password
              ? `✓ ${tr("كلمتا المرور متطابقتان")}`
              : confirm.length >= password.length || !password.startsWith(confirm)
                ? tr("كلمتا المرور غير متطابقتين")
                : ""}
        </p>

        <SubmitButton
          isLoading={save.isPending}
          text={tr("حفظ وتسجيل الدخول")}
          progress={
            (calculateProgress({ password }) +
              Math.min(1, confirm.length / Math.max(8, password.length))) /
            2
          }
        />
      </form>
    </CardWrapper>
  );
}
