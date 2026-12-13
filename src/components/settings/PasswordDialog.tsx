import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Eye, EyeOff, KeyRound, Loader2, LogIn, TriangleAlert, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { useI18n } from "@/i18n";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  PasswordChangeError,
  passwordProblem,
  passwordStrength,
  submitPasswordChange,
  type PasswordStatus,
} from "@/lib/account-password";

/**
 * Change the password, or create the first one.
 *
 * Loaded only when the member opens it (`React.lazy` in the security section),
 * so the settings page does not carry a form most visits never open.
 *
 * Which proof it asks for follows the server's rule
 * (`/api/account-password`): the current password when there is one; for an
 * account without one, nothing while its sign-in is fresh, else its login code
 * if it has one, else a fresh sign-in.
 */
export default function PasswordDialog({
  open,
  onOpenChange,
  status,
  identity,
  onDone,
  onSignInAgain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: PasswordStatus;
  /** the account's sign-in name, for password managers to file the new password under */
  identity: string;
  onDone: (created: boolean) => void;
  onSignInAgain: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const creating = !status.hasPassword;
  const freshEnough = Boolean(
    status.createOpenUntil && Date.parse(status.createOpenUntil) > Date.now(),
  );

  const [current, setCurrent] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  /** the server said this session is too old to create a password from */
  const [reauth, setReauth] = useState(false);

  const needsCode = creating && !freshEnough && status.hasLoginCode;
  const mustSignIn = reauth || (creating && !freshEnough && !status.hasLoginCode);

  const strength = passwordStrength(next);
  const lengthProblem = passwordProblem(next);
  const mismatch = confirm.length > 0 && confirm !== next;
  const canSubmit =
    !busy &&
    !lengthProblem &&
    confirm === next &&
    (!status.hasPassword || current.length > 0) &&
    (!needsCode || loginCode.trim().length > 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await submitPasswordChange({
        next,
        ...(status.hasPassword ? { current } : {}),
        ...(needsCode ? { loginCode } : {}),
      });
      onDone(answer.created);
    } catch (caught) {
      const failure =
        caught instanceof PasswordChangeError
          ? caught
          : new PasswordChangeError("حدث خطأ، حاول مرة أخرى", 0);
      if (failure.reauth) {
        setReauth(true);
      } else if (failure.status === 429) {
        const minutes = Math.max(1, Math.ceil((failure.retryAfter ?? 60) / 60));
        setError({
          text: `${t("محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً")} (${minutes} ${t("دقيقة")})`,
        });
      } else {
        setError({ text: t(failure.message), field: failure.field });
      }
    } finally {
      setBusy(false);
    }
  };

  const strengthLabel = ["", t("ضعيفة"), t("مقبولة"), t("جيدة"), t("قوية")][strength];
  const strengthColour = [
    "bg-muted",
    "bg-red-500",
    "bg-amber-500",
    "bg-lime-500",
    "bg-emerald-500",
  ][strength];

  const field =
    "h-12 w-full rounded-2xl bg-muted/60 px-4 text-[15px] text-foreground outline-none transition-shadow placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-500/60";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(value) => !busy && onOpenChange(value)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-black/55 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={`${ids}-about`}
          className="fixed inset-x-0 bottom-0 z-[90] max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-8 sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[26rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:pb-5"
        >
          <div aria-hidden className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-muted sm:hidden" />
          <div className="mb-1 flex items-start justify-between gap-3">
            <DialogPrimitive.Title className="flex items-center gap-2 text-[18px] font-black">
              <KeyRound className="size-5 text-primary" aria-hidden />
              {creating ? t("إنشاء كلمة مرور") : t("تغيير كلمة المرور")}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              disabled={busy}
              className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
              aria-label={t("إغلاق")}
            >
              <X className="size-5" />
            </DialogPrimitive.Close>
          </div>
          <p id={`${ids}-about`} className="mb-4 text-[13px] leading-relaxed text-muted-foreground">
            {creating
              ? t("بعدها تستطيع الدخول ببريدك أو رقم هاتفك أو اسم المستخدم مع كلمة المرور.")
              : t("ستخرج الأجهزة الأخرى من حسابك، ويبقى هذا الجهاز مسجلاً.")}
          </p>

          {mustSignIn ? (
            <div className="space-y-3">
              <div className="flex gap-3 rounded-2xl bg-amber-500/12 p-4 text-[13px] leading-relaxed text-amber-800 dark:text-amber-200">
                <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
                <p>{t("لحماية حسابك، سجّل الدخول من جديد ثم أنشئ كلمة المرور خلال ١٥ دقيقة")}</p>
              </div>
              <button
                type="button"
                onClick={onSignInAgain}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[15px] font-bold text-primary-foreground"
              >
                <LogIn className="size-5" aria-hidden />
                {t("تسجيل الدخول من جديد")}
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-3.5">
              {/* Lets a password manager file the new password under the right account. */}
              <input
                type="text"
                name="username"
                autoComplete="username"
                value={identity}
                readOnly
                hidden
              />

              {status.hasPassword && (
                <div className="space-y-1.5">
                  <label htmlFor={`${ids}-current`} className="block px-1 text-[13px] font-bold">
                    {t("كلمة المرور الحالية")}
                  </label>
                  <input
                    id={`${ids}-current`}
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    value={current}
                    onChange={(e) => {
                      setCurrent(e.target.value);
                      if (error?.field === "current") setError(null);
                    }}
                    aria-invalid={error?.field === "current" || undefined}
                    aria-describedby={error?.field === "current" ? `${ids}-error` : undefined}
                    className={field}
                    dir="ltr"
                    autoFocus
                  />
                </div>
              )}

              {needsCode && (
                <div className="space-y-1.5">
                  <label htmlFor={`${ids}-code`} className="block px-1 text-[13px] font-bold">
                    {t("كود الدخول")}
                  </label>
                  <input
                    id={`${ids}-code`}
                    type="text"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={loginCode}
                    onChange={(e) => {
                      setLoginCode(e.target.value);
                      if (error?.field === "loginCode") setError(null);
                    }}
                    aria-invalid={error?.field === "loginCode" || undefined}
                    className={`${field} font-mono tracking-wider`}
                    dir="ltr"
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    autoFocus
                  />
                  <p className="px-1 text-[12px] text-muted-foreground">
                    {t("للتأكد أنه حسابك: اكتب كود الدخول الذي حفظته.")}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <label htmlFor={`${ids}-next`} className="text-[13px] font-bold">
                    {t("كلمة المرور الجديدة")}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShow((value) => !value)}
                    aria-pressed={show}
                    className="-my-2 flex min-h-11 items-center gap-1.5 px-2 text-[12px] font-bold text-muted-foreground hover:text-foreground"
                  >
                    {show ? (
                      <EyeOff className="size-4" aria-hidden />
                    ) : (
                      <Eye className="size-4" aria-hidden />
                    )}
                    {show ? t("إخفاء") : t("إظهار")}
                  </button>
                </div>
                <input
                  id={`${ids}-next`}
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={next}
                  maxLength={PASSWORD_MAX + 1}
                  onChange={(e) => setNext(e.target.value)}
                  aria-invalid={
                    (touched && Boolean(lengthProblem)) || error?.field === "next" || undefined
                  }
                  aria-describedby={`${ids}-strength`}
                  className={field}
                  dir="ltr"
                  autoFocus={!status.hasPassword && !needsCode}
                />
                <div id={`${ids}-strength`} className="px-1">
                  <div aria-hidden className="mt-1 grid grid-cols-4 gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <span
                        key={step}
                        className={`h-1.5 rounded-full transition-colors ${
                          strength >= step ? strengthColour : "bg-muted"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 min-h-4 text-[12px] text-muted-foreground">
                    {next.length === 0
                      ? t("٨ أحرف على الأقل. الأطول أقوى — جرّب جملة قصيرة تتذكرها.")
                      : lengthProblem === "short"
                        ? `${t("قصيرة")} — ${next.length}/${PASSWORD_MIN}`
                        : lengthProblem === "long"
                          ? t("كلمة المرور يجب أن تكون من ٨ إلى ١٢٨ حرفاً")
                          : `${t("القوة")}: ${strengthLabel}${
                              strength <= 2 ? ` — ${t("أضف أرقاماً ورموزاً أو اجعلها أطول")}` : ""
                            }`}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${ids}-confirm`} className="block px-1 text-[13px] font-bold">
                  {t("تأكيد كلمة المرور")}
                </label>
                <input
                  id={`${ids}-confirm`}
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  aria-invalid={mismatch || undefined}
                  aria-describedby={`${ids}-confirm-note`}
                  className={field}
                  dir="ltr"
                />
                <p
                  id={`${ids}-confirm-note`}
                  className="min-h-4 px-1 text-[12px] font-bold text-red-600 dark:text-red-400"
                >
                  {mismatch || (touched && confirm !== next) ? t("كلمتا المرور غير متطابقتين") : ""}
                </p>
              </div>

              <p
                id={`${ids}-error`}
                role="alert"
                className={`rounded-2xl text-[13px] font-bold text-red-700 dark:text-red-300 ${
                  error ? "bg-red-500/10 p-3" : "hidden"
                }`}
              >
                {error?.text}
              </p>

              <button
                type="submit"
                disabled={busy}
                aria-disabled={!canSubmit}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[15px] font-bold text-primary-foreground transition-opacity ${
                  canSubmit ? "" : "opacity-60"
                }`}
              >
                {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
                {busy
                  ? t("جارٍ الحفظ…")
                  : creating
                    ? t("إنشاء كلمة المرور")
                    : t("حفظ كلمة المرور الجديدة")}
              </button>
            </form>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
