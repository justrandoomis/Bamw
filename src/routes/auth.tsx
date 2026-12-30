import { tr } from "@/i18n";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AtSign, Cake, Mail } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";

import {
  BoyFaceIcon,
  CardWrapper,
  DEFAULT_DIAL,
  ErrorMsg,
  GoogleButton,
  InputField,
  OrDivider,
  PasswordField,
  PhoneField,
  SkipButton,
  SubmitButton,
  calculateProgress,
} from "@/components/auth/AuthPieces";
import { CodeInput, LoginCodeDialog, MethodTabs } from "@/components/auth/LoginCode";
import {
  EmailCodeCard,
  EmailPasswordCard,
  sendEmailResetCode,
  useEmailResetAvailable,
} from "@/components/auth/EmailReset";
import { useUsernameCheck, type UsernameState } from "@/hooks/useUsernameCheck";
import OtpBoxes from "@/components/auth/OtpBoxes";
import TelegramLinkPrompt from "@/components/auth/TelegramLinkPrompt";
import { ASSET_BASE_URL } from "@/config/publicAssets";

import { chatSearch, takeAfterSignIn } from "@/lib/signInReturn";
import { authPageAction } from "@/lib/authRedirect";
import { useAuth } from "@/hooks/useAuth";
import type { OtpChannel } from "@/lib/otp.server";
import { api } from "@/lib/api";
import { AVATAR_GALLERY } from "@/lib/avatars";
import { GAME_GENRES } from "@/lib/genres";
import { isPlaceholderEmail, normalizePhone } from "@/lib/phone";
import {
  LOGIN_CODE_LENGTH,
  normalizeLoginCode,
  usernameProblem,
  usernameProblemText,
} from "@/lib/loginCode";
import { playSound } from "@/utils/audio";
import { pageTitle } from "@/lib/pageTitle";

const patternAsset = { url: `${ASSET_BASE_URL}/Images/Ui/Auth%20background%20.webp` };
const mascotAsset = { url: `${ASSET_BASE_URL}/Images/Ui/Logo.webp` };

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { error?: string } => {
    const error = search["error"];
    return typeof error === "string" ? { error: error.slice(0, 80) } : {};
  },
  head: () => ({
    meta: [
      { title: pageTitle("تسجيل الدخول — بنانا ستور") },
      {
        name: "description",
        content:
          "سجّل الدخول عبر Google أو بريدك أو بكود الدخول، أو أنشئ حساباً بخطوة واحدة بلا رمز تحقق.",
      },
      { property: "og:title", content: "تسجيل الدخول — بنانا ستور" },
      {
        property: "og:description",
        content: "حسابك يحفظ طلباتك، محادثاتك، مفضلتك وإعداداتك في بنانا ستور.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "تسجيل Google غير مهيأ على الخادم حالياً. راجع إعدادات Google في Cloudflare ثم حاول مجدداً.",
  apple_not_configured: "تسجيل Apple غير مهيأ على الخادم حالياً.",
  auth_runtime_not_configured: "إعداد جلسات الحساب غير مكتمل على الخادم حالياً.",
  invalid_state: "انتهت صلاحية محاولة تسجيل الدخول. ابدأ المحاولة من جديد.",
  access_denied: "أُلغيت محاولة تسجيل الدخول من مزود الحساب.",
  oauth_start_failed: "تعذر بدء تسجيل الدخول الخارجي. حاول مجدداً بعد قليل.",
  oauth_failed: "تعذر إكمال تسجيل الدخول عبر Google. حاول مجدداً بعد قليل.",
};

export function authErrorMessage(code?: string): string | undefined {
  if (!code) return undefined;
  return tr(AUTH_ERROR_MESSAGES[code] ?? "تعذر إكمال تسجيل الدخول الخارجي. حاول مجدداً.");
}

type View =
  | "signin"
  | "signup"
  | "forgot"
  | "otp"
  | "reset_password"
  | "email_code"
  | "email_password"
  | "phone_setup"
  | "profile_setup"
  | "genres_setup";

type Mode = "signup" | "reset" | "verify" | "login";

interface AuthData {
  phone?: string;
  password?: string;
  mode?: Mode;
  name?: string;
  /**
   * Server copy shown above the code boxes. Account recovery answers neutrally
   * so it cannot be used to probe which numbers are registered, which means the
   * OTP screen must not assert that a message was sent.
   */
  notice?: string;
  /** true only when the server actually dispatched a message. */
  delivered?: boolean;
  /** Forgot password by email: the address, and the code once it was accepted. */
  email?: string;
  code?: string;
  /** Back on the email code card because the held code was refused. */
  codeSpent?: boolean;
}

const cardMotion = {
  enter: (direction: number) => ({
    x: direction > 0 ? 1000 : -1000,
    opacity: 0,
    rotateY: direction > 0 ? 45 : -45,
    scale: 0.8,
  }),
  center: { zIndex: 1, x: 0, opacity: 1, rotateY: 0, scale: 1 },
  exit: (direction: number) => ({
    zIndex: 0,
    x: direction < 0 ? 1000 : -1000,
    opacity: 0,
    rotateY: direction < 0 ? 45 : -45,
    scale: 0.8,
  }),
};

const transition = { type: "spring" as const, stiffness: 300, damping: 30 };

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { user, isLoading, isFetching } = useAuth();
  const [view, setView] = useState<View>("signin");
  const [direction, setDirection] = useState(1);
  const [authData, setAuthData] = useState<AuthData>({});
  const [channel, setChannel] = useState<OtpChannel>("telegram");
  const [isNewRegistration, setIsNewRegistration] = useState(false);
  /*
    A login code just issued, on screen until the member says they kept it.
    While it is, the page does not move on — leaving would take the code
    with it, and the server keeps only its hash.
  */
  const [pendingCode, setPendingCode] = useState<{ code: string; username?: string } | null>(null);
  // Safety valve: never keep the visitor on the session gate forever.
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaitedTooLong(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  // A signed-in visitor never has to fill this form again — the session cookie
  // lasts 30 days. Accounts without a verified number finish that step first.
  useEffect(() => {
    const action = authPageAction(
      { user, isLoading, isFetching },
      {
        // A code that signs a member in has nothing left to ask them.
        view:
          view === "otp" && authData.mode === "login"
            ? "signin"
            : // An email reset ends signed in, exactly like the phone one.
              view === "email_code" || view === "email_password"
              ? "reset_password"
              : view,
        isNewRegistration,
        holdRedirect: Boolean(pendingCode),
      },
    );
    if (action.type === "view") setView(action.view);
    /*
      Back to whatever they were trying to reach. `RequireSignIn` puts the path
      aside on the way in; without this, a member who tapped «المحفظة» signs in
      and lands on their profile, having to find the wallet again themselves.
    */
    if (action.type === "redirect") {
      const back = takeAfterSignIn();
      if (back?.startsWith("/add_game?name=")) {
        const name = new URLSearchParams(back.split("?")[1]).get("name")?.slice(0, 160);
        void navigate({ to: "/add_game", search: { name }, replace: true });
      } else if (back?.startsWith("/chat?")) {
        const params = new URLSearchParams(back.slice("/chat?".length));
        void navigate({
          to: "/chat",
          search: chatSearch(Object.fromEntries(params)),
          replace: true,
        });
      } else if (back === "/profile?address=add" || back === "/profile?address=default") {
        const address = back === "/profile?address=add" ? "add" : "default";
        void navigate({ to: "/profile", search: { address }, replace: true });
      } else {
        void navigate({ to: back ?? action.to, replace: true });
      }
    }
  }, [user, isLoading, isFetching, navigate, isNewRegistration, view, authData.mode, pendingCode]);

  const go = (next: View, data?: AuthData) => {
    setDirection((previous) => (previous === 1 ? -1 : 1));
    if (data) setAuthData(data);
    setView(next);
    playSound("klick", 0.4);
  };

  const shared = {
    onNavigate: go,
    authData,
    setIsNewRegistration,
    channel,
    setChannel,
    externalError: authErrorMessage(search.error),
    onCodeIssued: (code: string, username?: string) => setPendingCode({ code, username }),
  };

  const showGate =
    isLoading &&
    !user &&
    !waitedTooLong &&
    (view === "signin" || view === "profile_setup" || view === "genres_setup");

  if (showGate) {
    return (
      <div className="relative min-h-screen w-full grid place-items-center bg-transparent">
        <div
          className="absolute inset-0 z-0 opacity-20"
          style={{
            backgroundImage: `url(${patternAsset.url})`,
            backgroundSize: "600px",
            backgroundPosition: "center",
            backgroundRepeat: "repeat",
          }}
        />
        <div className="relative z-10 flex flex-col items-center gap-6">
          <div className="w-16 h-16 rounded-3xl bg-transparent flex items-center justify-center border-4 border-[var(--brand-red)]">
            <div className="w-8 h-8 rounded-full border-4 border-[var(--brand-red)] border-t-transparent animate-spin" />
          </div>
          <p className="text-sm font-black text-[var(--ink-base)] tracking-widest uppercase">
            {view === "signin" ? tr("جارٍ التحقق من الجلسة…") : tr("جارٍ تحميل الملف الشخصي…")}
          </p>
        </div>
      </div>
    );
  }

  const cards: Record<View, React.ReactNode> = {
    signin: <SignInCard {...shared} />,
    signup: <SignUpCard {...shared} />,
    forgot: <ForgotPasswordCard {...shared} />,
    otp: <OtpCard {...shared} />,
    reset_password: <ResetPasswordCard {...shared} />,
    email_code: (
      <EmailCodeCard
        email={authData.email ?? ""}
        codeSpent={Boolean(authData.codeSpent)}
        onVerified={(code) => go("email_password", { ...authData, code, codeSpent: false })}
        onChangeEmail={() => go("forgot", { email: authData.email ?? "" })}
        onCancel={() => go("signin", {})}
      />
    ),
    email_password: (
      <EmailPasswordCard
        email={authData.email ?? ""}
        code={authData.code ?? ""}
        onStartAgain={() => go("email_code", { email: authData.email ?? "", codeSpent: true })}
      />
    ),
    phone_setup: <PhoneRequiredCard {...shared} />,
    profile_setup: <ProfileSetupCard {...shared} />,
    genres_setup: <GenresSetupCard {...shared} />,
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden">
      <div
        className="absolute inset-0 z-0"
        style={{
          backgroundImage: `url(${patternAsset.url})`,
          backgroundSize: "600px",
          backgroundPosition: "center",
          backgroundRepeat: "repeat",
        }}
      />
      <div className="absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
        <AnimatePresence custom={direction} mode="wait">
          <m.div
            key={view}
            custom={direction}
            variants={cardMotion}
            initial="enter"
            animate="center"
            exit="exit"
            transition={transition}
            className="flex h-full w-full justify-center overflow-x-hidden overflow-y-auto px-4 pt-[clamp(3rem,10vw,4rem)] pb-8 sm:px-8 sm:py-10"
          >
            {cards[view]}
          </m.div>
        </AnimatePresence>
      </div>
      {pendingCode && (
        <LoginCodeDialog
          code={pendingCode.code}
          username={pendingCode.username}
          isNew
          onConfirmed={() => setPendingCode(null)}
        />
      )}
    </div>
  );
}

interface CardProps {
  onNavigate: (view: View, data?: AuthData) => void;
  authData: AuthData;
  setIsNewRegistration: (value: boolean) => void;
  channel: OtpChannel;
  setChannel: (value: OtpChannel) => void;
  externalError: string | undefined;
  /** A new login-code account: put its code on screen and hold the page there. */
  onCodeIssued: (code: string, username?: string) => void;
}

interface TelegramLinking {
  message: string;
  url: string;
  token?: string;
}

/** The server's «prove this Telegram is yours first», or null for any other error. */
function telegramLinking(error: unknown): TelegramLinking | null {
  const err = error as {
    message?: string;
    needsLinking?: boolean;
    botUrl?: string;
    sessionId?: string;
  };
  if (!err?.needsLinking || !err.botUrl) return null;
  return {
    message: err.message ?? "",
    url: err.botUrl,
    ...(err.sessionId ? { token: err.sessionId } : {}),
  };
}

/** WhatsApp or Telegram: where a one-time code is sent. */
function ChannelPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: OtpChannel;
  onChange: (value: OtpChannel) => void;
  disabled?: boolean;
}) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-4">
      {(
        [
          ["whatsapp", "WhatsApp"],
          ["telegram", "Telegram"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          disabled={disabled}
          aria-pressed={value === id}
          className={`flex items-center justify-center border-2 p-4 text-[15px] font-black transition-all duration-300 disabled:cursor-not-allowed ${
            value === id
              ? "scale-[1.02] border-ink-base bg-surface-2 text-ink-base shadow-md"
              : "border-ink-soft/20 bg-surface-2 text-ink-soft opacity-60 hover:border-ink-soft/40 hover:opacity-100"
          }`}
          style={{ borderRadius: "22px" }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------- sign in -------------------------------- */

/*
  «أريد تسهيل عملية تسجيل الدخول وشراء اللعبة»: Google first, one tap; then
  the two ways in that need nothing sent anywhere — a login code alone, or an
  email or phone with its password — and, for a member who has neither to
  hand, a one-time code to their phone. The way a member last came in is the
  tab they find open next time.
*/
type SignInMethod = "password" | "code" | "phone";
const SIGN_IN_METHOD_KEY = "bananto:sign-in-method";

function rememberedSignInMethod(): SignInMethod {
  try {
    const last = localStorage.getItem(SIGN_IN_METHOD_KEY);
    return last === "code" || last === "phone" ? last : "password";
  } catch {
    return "password";
  }
}

function rememberSignInMethod(method: SignInMethod): void {
  try {
    localStorage.setItem(SIGN_IN_METHOD_KEY, method);
  } catch {
    /* Private mode: the default tab opens next time. */
  }
}

const startGoogle = () => {
  window.location.href = "/api/oauth/google?next=/auth";
};

/** Sign in with a one-time code sent to the account's phone number. */
function PhoneCodeForm({
  onNavigate,
  channel,
  setChannel,
  onError,
}: Pick<CardProps, "onNavigate" | "channel" | "setChannel"> & {
  onError: (error?: string, hint?: string) => void;
}) {
  const { sendOtp } = useAuth();
  const [dial, setDial] = useState(DEFAULT_DIAL);
  const [phone, setPhone] = useState("");
  const [linking, setLinking] = useState<TelegramLinking | null>(null);

  const send = (via: OtpChannel) => {
    onError();
    setLinking(null);
    const normalized = normalizePhone(phone, dial);
    if (!normalized) {
      onError(tr("يرجى إدخال رقم هاتف صحيح للمتابعة"));
      return;
    }
    playSound("bumper_end", 0.6);
    sendOtp.mutate(
      { phone: normalized, purpose: "login", channel: via },
      {
        onSuccess: () => onNavigate("otp", { phone: normalized, mode: "login" }),
        onError: (err: Error) => {
          const needed = telegramLinking(err);
          if (needed) setLinking(needed);
          else onError(err.message, (err as { hint?: string }).hint);
        },
      },
    );
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send(channel);
      }}
      className="space-y-3 sm:space-y-6"
    >
      {linking && (
        <TelegramLinkPrompt
          message={linking.message}
          linkUrl={linking.url}
          token={linking.token}
          onVerified={() => send("telegram")}
          onRetry={() => send("telegram")}
        />
      )}
      <PhoneField
        label={tr("رقم الهاتف")}
        dial={dial}
        onDialChange={setDial}
        value={phone}
        onChange={(value) => {
          setPhone(value);
          // The link proves one number; another number needs its own.
          setLinking(null);
        }}
      />
      <ChannelPicker
        value={channel}
        onChange={(next) => {
          setChannel(next);
          setLinking(null);
        }}
      />
      <SubmitButton
        isLoading={sendOtp.isPending}
        text={tr("إرسال الرمز")}
        progress={calculateProgress({ phone, dial })}
      />
    </form>
  );
}

function SignInCard({ onNavigate, externalError, channel, setChannel }: CardProps) {
  const { login, codeLogin } = useAuth();
  const [method, setMethod] = useState<SignInMethod>("password");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>(externalError);
  const [hint, setHint] = useState<string | undefined>(undefined);

  // Read after mount: the server cannot know which tab this browser used last.
  useEffect(() => setMethod(rememberedSignInMethod()), []);

  useEffect(() => {
    setError(externalError);
    setHint(undefined);
  }, [externalError]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (!identifier.trim()) {
      setError(tr("أدخل اسم المستخدم أو رقم الهاتف أو البريد أو رقم العضوية"));
      return;
    }
    if (!password.trim()) {
      setError(tr("يرجى إدخال كلمة المرور"));
      return;
    }
    playSound("bumper_end", 0.6);
    // The shared session query performs the redirect once the cookie is verified.
    login.mutate(
      { identifier: identifier.trim(), password },
      {
        onSuccess: () => rememberSignInMethod("password"),
        onError: (err: Error) => setError(err.message),
      },
    );
  };

  const handleCode = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (!normalizeLoginCode(code)) {
      setError(tr("الكود ١٦ حرفاً ورقماً، مثل A7K2-9QXM-PH3T-6WZB"));
      return;
    }
    playSound("bumper_end", 0.6);
    codeLogin.mutate(code, {
      onSuccess: () => rememberSignInMethod("code"),
      onError: (err: Error) => setError(err.message),
    });
  };

  return (
    <CardWrapper title={tr("تسجيل الدخول")} subtitle="MEMBER LOGIN" logo={mascotAsset.url}>
      <ErrorMsg error={error} hint={hint} />

      <GoogleButton label={tr("الدخول عبر Google")} onClick={startGoogle} />
      <OrDivider text={tr("أو")} />

      <MethodTabs
        value={method}
        onChange={(next) => {
          setMethod(next);
          setError(undefined);
          setHint(undefined);
        }}
        options={[
          { id: "password", label: tr("كلمة المرور") },
          { id: "phone", label: tr("رمز للهاتف") },
          { id: "code", label: tr("كود الدخول") },
        ]}
      />

      {method === "code" ? (
        <form onSubmit={handleCode} className="space-y-3 sm:space-y-6">
          <CodeInput value={code} onChange={setCode} label={tr("كود الدخول")} />
          <SubmitButton
            isLoading={codeLogin.isPending}
            text={tr("دخول")}
            progress={Math.min(1, code.replace(/-/g, "").length / LOGIN_CODE_LENGTH)}
          />
        </form>
      ) : method === "phone" ? (
        <PhoneCodeForm
          onNavigate={onNavigate}
          channel={channel}
          setChannel={setChannel}
          onError={(message, detail) => {
            setError(message);
            setHint(detail);
          }}
        />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-6">
          <InputField
            label={tr("معرّف الحساب")}
            icon={<BoyFaceIcon />}
            type="text"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder={tr("الإيميل أو الهاتف أو اسم المستخدم")}
            autoComplete="username"
          />
          <PasswordField
            label={tr("كلمة المرور")}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={tr("كلمة المرور")}
            autoComplete="current-password"
          />

          <SubmitButton
            isLoading={login.isPending}
            text={tr("دخول")}
            progress={calculateProgress({ text: identifier, password })}
          />
        </form>
      )}

      <div className="mt-6 space-y-3 text-center sm:mt-6 sm:space-y-4">
        {method === "password" && (
          <button
            type="button"
            onClick={() => onNavigate("forgot")}
            className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] transition-opacity hover:opacity-70 sm:text-[18px]"
          >
            {tr("هل نسيت كلمة المرور؟")}
          </button>
        )}
        <p className="pt-2 text-[14px] font-[800] text-[var(--ink-soft)] sm:text-[18px]">
          {tr("ليس لديك حساب؟")}{" "}
          <button
            type="button"
            onClick={() => onNavigate("signup")}
            className="font-[900] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70"
          >
            {tr("إنشاء حساب")}
          </button>
        </p>
      </div>
    </CardWrapper>
  );
}

/* ------------------------------- sign up -------------------------------- */

/*
  «إنشاء الحساب أسهل بدون رمز تحقق أو شيء». It was a phone number, a password
  and a code sent by WhatsApp or Telegram — and when neither delivered, no
  account at all. Now: Google; or a username and nothing else, the shop
  handing back the code that opens the account; or an email and a password.
  Nothing is sent, nothing is waited for.
*/
type SignUpMethod = "code" | "email";

function UsernameStatus({ state }: { state: UsernameState }) {
  if (state.status === "idle") return null;
  return (
    <p
      className={`px-4 text-[13px] font-[800] ${
        state.status === "available"
          ? "text-emerald-700 dark:text-emerald-400"
          : state.status === "checking"
            ? "text-[var(--ink-mute)]"
            : "text-[var(--danger)]"
      }`}
      aria-live="polite"
    >
      {state.status === "available"
        ? `✓ ${tr("الاسم متاح")}`
        : state.status === "checking"
          ? tr("جارٍ التحقق من الاسم…")
          : state.message}
    </p>
  );
}

function SignUpCard({ onNavigate, externalError, onCodeIssued }: CardProps) {
  const { register, codeRegister, acceptSession } = useAuth();
  const [method, setMethod] = useState<SignUpMethod>("code");
  const [username, setUsername] = useState("");
  const usernameState = useUsernameCheck(username);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | undefined>(externalError);

  useEffect(() => setError(externalError), [externalError]);

  const usernameReady =
    Boolean(username.trim()) &&
    !usernameProblem(username) &&
    usernameState.status !== "unavailable" &&
    usernameState.status !== "checking";

  const handleCode = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    const problem = usernameProblem(username);
    if (problem) {
      setError(usernameProblemText(problem, "ar"));
      return;
    }
    playSound("bumper_end", 0.6);
    codeRegister.mutate(username, {
      onSuccess: (data) => {
        // The code goes on screen before the session lands, so no render sees one without the other.
        onCodeIssued(data.code, data.user.username);
        acceptSession({ user: data.user });
        rememberSignInMethod("code");
      },
      onError: (err: Error) => setError(err.message),
    });
  };

  const handleEmail = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError(tr("اكتب بريداً إلكترونياً صحيحاً"));
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError(tr("كلمة المرور يجب أن تكون من ٨ إلى ١٢٨ حرفاً"));
      return;
    }
    playSound("bumper_end", 0.6);
    register.mutate(
      { name: name.trim(), email: email.trim(), password },
      {
        onSuccess: () => rememberSignInMethod("password"),
        onError: (err: Error) => setError(err.message),
      },
    );
  };

  return (
    <CardWrapper title={tr("إنشاء حساب جديد")} subtitle="NEW ACCOUNT" logo={mascotAsset.url}>
      <ErrorMsg error={error} />

      <GoogleButton label={tr("التسجيل عبر Google")} onClick={startGoogle} />
      <OrDivider text={tr("أو")} />

      <MethodTabs
        value={method}
        onChange={(next) => {
          setMethod(next);
          setError(undefined);
        }}
        options={[
          { id: "code", label: tr("بكود — الأسهل") },
          { id: "email", label: tr("بالإيميل") },
        ]}
      />

      {method === "code" ? (
        <form onSubmit={handleCode} className="space-y-3 sm:space-y-5">
          <InputField
            label={tr("اسم المستخدم")}
            icon={<AtSign className="h-5 w-5 text-[var(--ink-soft)]" />}
            type="text"
            dir="ltr"
            value={username}
            onChange={(event) => setUsername(event.target.value.replace(/\s/g, ""))}
            placeholder="ali_gamer"
            autoComplete="username"
          />
          <UsernameStatus state={usernameState} />
          <p className="px-3 text-[13px] font-[700] leading-relaxed text-[var(--ink-mute)]">
            {tr(
              "بدون إيميل ولا رقم هاتف ولا كلمة مرور: بعد الإنشاء نعطيك كوداً تدخل به من أي جهاز.",
            )}
          </p>
          <SubmitButton
            isLoading={codeRegister.isPending}
            text={tr("إنشاء الحساب")}
            progress={usernameReady ? 1 : username.trim() ? 0.5 : 0}
          />
        </form>
      ) : (
        <form onSubmit={handleEmail} className="space-y-3 sm:space-y-5">
          <InputField
            label={tr("الاسم (اختياري)")}
            icon={<BoyFaceIcon />}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={tr("اسمك")}
            autoComplete="name"
          />
          <InputField
            label={tr("البريد الإلكتروني")}
            icon={<Mail className="h-5 w-5 text-[var(--ink-soft)]" />}
            type="email"
            dir="ltr"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@gmail.com"
            autoComplete="email"
          />
          <PasswordField
            label={tr("كلمة المرور")}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={tr("٨ أحرف على الأقل")}
            autoComplete="new-password"
          />
          <SubmitButton
            isLoading={register.isPending}
            text={tr("إنشاء الحساب")}
            progress={calculateProgress({ email, password })}
          />
        </form>
      )}

      <div className="mt-6 text-center sm:mt-6">
        <p className="pt-2 text-[14px] font-[800] text-[var(--ink-soft)] sm:text-[18px]">
          {tr("لديك حساب بالفعل؟")}{" "}
          <button
            type="button"
            onClick={() => onNavigate("signin")}
            className="font-[900] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70"
          >
            {tr("تسجيل الدخول")}
          </button>
        </p>
      </div>
    </CardWrapper>
  );
}

/**
 * Recovery answers deliberately never say whether the account exists, so the
 * server sends a notice plus generic next steps instead of a delivery claim.
 */
function recoveryNotice(res: { notice?: string; hint?: string }): string {
  return [res.notice, res.hint].filter(Boolean).join(" ");
}

/* ---------------------------- forgot password --------------------------- */

function ForgotPasswordCard({
  onNavigate,
  authData,
  setIsNewRegistration,
  channel,
  setChannel,
  externalError,
}: CardProps) {
  const { sendOtp } = useAuth();
  const [dial, setDial] = useState(DEFAULT_DIAL);
  const [identifier, setIdentifier] = useState("");
  /* Coming back from the email code card to change the address keeps the tab. */
  const [mode, setMode] = useState<"phone" | "member" | "email">(
    authData.email !== undefined ? "email" : "phone",
  );
  const [memberId, setMemberId] = useState("");
  const [email, setEmail] = useState(authData.email ?? "");
  const emailAvailable = useEmailResetAvailable();
  const emailReset = useMutation({ mutationFn: sendEmailResetCode });
  const [error, setError] = useState<string>();
  const [hint, setHint] = useState<string>();
  const [needsLinking, setNeedsLinking] = useState<{
    error: string;
    botUrl: string;
    sessionId?: string;
    isVerification?: boolean;
  } | null>(null);

  const handleSubmit = (event: React.FormEvent | null, forceChannel?: OtpChannel) => {
    event?.preventDefault();
    setError(undefined);
    setHint(undefined);
    setNeedsLinking(null);

    const targetChannel = forceChannel || channel;

    if (mode === "email") {
      const address = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) {
        setError(tr("أدخل بريداً إلكترونياً صحيحاً"));
        return;
      }
      playSound("bumper_end", 0.6);
      emailReset.mutate(address, {
        onSuccess: () => onNavigate("email_code", { email: address, mode: "reset" }),
        onError: (err: any) => {
          setError(tr(err.message));
          setHint(err.hint ? tr(err.hint) : undefined);
        },
      });
      return;
    }

    if (mode === "member") {
      const digits = memberId.replace(/\D/g, "");
      if (digits.length < 4) {
        setError(tr("أدخل رقم العضوية الظاهر في بوت تلغرام"));
        return;
      }
      playSound("bumper_end", 0.6);
      const key = `member:${digits}`;
      sendOtp.mutate(
        { phone: key, purpose: "reset", channel: targetChannel },
        {
          onSuccess: (res) =>
            onNavigate("otp", {
              phone: key,
              mode: "reset",
              delivered: res.delivered !== false,
              ...(recoveryNotice(res) ? { notice: recoveryNotice(res) } : {}),
            }),
          onError: (err: any) => {
            if (err.needsLinking) {
              const botUsername = (window as any).VITE_TELEGRAM_BOT_USERNAME || "Bananto_store_bot";
              const sessionId = err.sessionId || err.linkToken;
              setNeedsLinking({
                error: err.message,
                botUrl:
                  err.botUrl ||
                  `https://t.me/${botUsername}?start=${encodeURIComponent(sessionId || "")}`,
                sessionId: sessionId,
                isVerification: !!err.sessionId,
              });
            } else {
              setError(err.message);
              setHint(err.hint);
            }
          },
        },
      );
      return;
    }

    const normalized = normalizePhone(identifier, dial);
    if (!normalized) {
      setError(tr("أدخل رقم الهاتف الموثّق لاستلام الرمز"));
      return;
    }
    playSound("bumper_end", 0.6);
    sendOtp.mutate(
      { phone: normalized, purpose: "reset", channel: targetChannel },
      {
        onSuccess: (res) =>
          onNavigate("otp", {
            phone: normalized,
            mode: "reset",
            delivered: res.delivered !== false,
            ...(recoveryNotice(res) ? { notice: recoveryNotice(res) } : {}),
          }),
        onError: (err: any) => {
          if (err.needsLinking) {
            const botUsername = (window as any).VITE_TELEGRAM_BOT_USERNAME || "Bananto_store_bot";
            const sessionId = err.sessionId || err.linkToken;
            setNeedsLinking({
              error: err.message,
              botUrl:
                err.botUrl ||
                `https://t.me/${botUsername}?start=${encodeURIComponent(sessionId || "")}`,
              sessionId: sessionId,
              isVerification: !!err.sessionId,
            });
          } else {
            setError(err.message);
            setHint(err.hint);
          }
        },
      },
    );
  };

  return (
    <CardWrapper title={tr("استعادة كلمة المرور")} subtitle="FORGOT PASSWORD">
      <ErrorMsg error={error} hint={hint} />
      <div className="mb-6 text-center text-[14px] font-[600] text-[var(--ink-soft)] sm:text-[16px]">
        {mode === "email"
          ? tr("سنرسل رمز التحقق إلى البريد المسجل في حسابك.")
          : tr("سيتم إرسال رمز التحقق عبر القناة المختارة.")}
      </div>

      {needsLinking ? (
        <div className="space-y-6">
          <TelegramLinkPrompt
            message={needsLinking.error}
            linkUrl={needsLinking.botUrl}
            token={needsLinking.sessionId}
            onVerified={() => {
              setNeedsLinking(null);
              handleSubmit(null, "telegram");
            }}
            onRetry={() => {
              setNeedsLinking(null);
              handleSubmit(null, "telegram");
            }}
          />

          <div className="px-2">
            <button
              type="button"
              onClick={() => {
                setNeedsLinking(null);
                playSound("klick", 0.4);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--ink-soft)]/30 py-3 text-[14px] font-[800] text-[var(--ink-soft)] hover:bg-[var(--ink-soft)]/5 sm:text-[16px]"
            >
              <span>{tr("تراجع لتعديل البيانات")}</span>
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={`space-y-4 ${needsLinking?.isVerification ? "opacity-40 pointer-events-none" : ""}`}
      >
        {/*
          The same tabs as the sign-in screen. These were drawn by hand with a
          `--paper` text colour that no stylesheet defines, so the chosen tab
          read dark on dark.
        */}
        <MethodTabs
          value={mode}
          onChange={(next) => {
            setMode(next);
            setError(undefined);
          }}
          options={[
            { id: "phone" as const, label: tr("رقم الهاتف") },
            { id: "member" as const, label: tr("رقم العضوية") },
            ...(emailAvailable ? [{ id: "email" as const, label: tr("البريد الإلكتروني") }] : []),
          ]}
        />

        <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-6">
          {mode === "email" ? (
            <InputField
              label={tr("البريد الإلكتروني")}
              icon={<Mail className="h-5 w-5 text-[var(--ink-soft)]" />}
              type="email"
              dir="ltr"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@gmail.com"
              autoComplete="email"
            />
          ) : mode === "phone" ? (
            <PhoneField
              label={tr("رقم الهاتف")}
              dial={dial}
              onDialChange={setDial}
              value={identifier}
              onChange={setIdentifier}
            />
          ) : (
            <div className="space-y-2">
              <InputField
                label={tr("رقم العضوية")}
                icon={
                  <div className="flex h-[20px] w-[20px] items-center justify-center rounded-full bg-[var(--ink-base)] text-[10px] font-black text-[var(--paper)] sm:h-[26px] sm:w-[26px] sm:text-[13px]">
                    ID
                  </div>
                }
                type="text"
                inputMode="numeric"
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                placeholder="123456"
              />
              <p className="px-2 text-[12px] font-[600] text-[var(--ink-soft)]">
                {tr("سيصلك الرمز عبر تلغرام المرتبط بحسابك، أو عبر واتساب إن لم يكن مرتبطاً.")}
              </p>
            </div>
          )}

          {mode !== "email" && (
            <ChannelPicker value={channel} onChange={setChannel} disabled={!!needsLinking} />
          )}

          <SubmitButton
            isLoading={sendOtp.isPending || emailReset.isPending}
            text={tr("إرسال الرمز")}
            progress={
              mode === "email"
                ? calculateProgress({ email })
                : mode === "phone"
                  ? calculateProgress({ phone: identifier, dial })
                  : calculateProgress({ memberNo: memberId })
            }
          />
        </form>
      </div>

      <div className="mt-6 text-center sm:mt-6">
        <button
          type="button"
          onClick={() => onNavigate("signin")}
          className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70 sm:text-[18px]"
        >
          {tr("العودة لتسجيل الدخول")}
        </button>
      </div>
    </CardWrapper>
  );
}

/* --------------------------------- otp ---------------------------------- */

function OtpCard({ onNavigate, authData, setIsNewRegistration, channel, setChannel }: CardProps) {
  const { sendOtp, verifyOtp } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [hint, setHint] = useState<string>();
  const [countdown, setCountdown] = useState(60);
  const [linking, setLinking] = useState<TelegramLinking | null>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const resend = (targetChannel?: OtpChannel) => {
    if (countdown > 0 || !authData.phone) return;
    const ch = targetChannel || channel || "whatsapp";
    setLinking(null);
    setError(undefined);
    setHint(undefined);
    playSound("bumper_end", 0.6);
    sendOtp.mutate(
      { phone: authData.phone, purpose: authData.mode ?? "signup", channel: ch },
      {
        onSuccess: () => {
          setChannel(ch);
          setCountdown(60);
        },
        onError: (err: any) => {
          // Saying «link Telegram first» without the link left nowhere to go.
          const needed = telegramLinking(err);
          if (needed) {
            setLinking(needed);
            return;
          }
          setError(err.message);
          setHint(err.hint);
        },
      },
    );
  };

  const resendViaTelegram = () => {
    resend("telegram");
  };

  const resendViaWhatsapp = () => {
    resend("whatsapp");
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    setHint(undefined);
    if (code.length < 6) {
      setError(tr("يرجى إدخال رمز التحقق المكون من 6 أرقام بشكل صحيح"));
      return;
    }
    if (!authData.phone) {
      onNavigate("signin");
      return;
    }
    playSound("bumper_end", 0.6);

    // A reset only unlocks the "new password" card; the code is spent there.
    if (authData.mode === "reset") {
      onNavigate("reset_password", { ...authData, name: code });
      return;
    }

    verifyOtp.mutate(
      {
        phone: authData.phone,
        code,
        purpose: authData.mode ?? "signup",
        ...(authData.password ? { password: authData.password } : {}),
      },
      {
        onSuccess: () => {
          if (authData.mode === "signup") {
            setIsNewRegistration(true);
          }
          if (authData.mode === "login") rememberSignInMethod("phone");
        },
        onError: (err: any) => {
          setError(err.message);
          setHint(err.hint);
        },
      },
    );
  };

  return (
    <CardWrapper title={tr("رمز التحقق")} subtitle="VERIFICATION">
      <ErrorMsg error={error} hint={hint} />
      {linking && (
        <TelegramLinkPrompt
          message={linking.message}
          linkUrl={linking.url}
          token={linking.token}
          onVerified={resendViaTelegram}
          onRetry={resendViaTelegram}
        />
      )}
      {authData.notice ? (
        <div className="mb-4 rounded-2xl border-2 border-[var(--ink-soft)]/30 bg-[var(--ink-soft)]/5 px-4 py-3 text-center text-[13px] font-[700] leading-relaxed text-[var(--ink-soft)] sm:text-[15px]">
          {authData.notice}
        </div>
      ) : null}
      <div className="mb-2 text-center text-[14px] font-[600] text-[var(--ink-soft)] sm:text-[16px]">
        {authData.delivered === false
          ? tr("أدخل رمز التحقق إن وصلك، أو أعد الإرسال إذا لم يصل.")
          : `${channel === "telegram" ? tr("الرجاء إدخال رمز التحقق الذي أُرسل عبر تلغرام إلى") : tr("الرجاء إدخال رمز التحقق الذي أُرسل عبر واتساب إلى")} `}
        {authData.delivered === false ? null : (
          <span className="font-[900]" dir="ltr">
            {authData.phone ?? tr("هاتفك")}
          </span>
        )}
      </div>
      <div className="mb-6 text-center text-[12px] font-[500] text-emerald-600 flex flex-col items-center gap-2">
        <span className="text-[var(--ink-soft)]/70">
          {channel === "telegram"
            ? tr("تم إرسال رمز التحقق عبر تلغرام.")
            : tr("تم إرسال رمز التحقق عبر واتساب.")}
        </span>
        <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
          <button
            type="button"
            disabled={countdown > 0 || sendOtp.isPending}
            onClick={resendViaWhatsapp}
            className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#25D366] text-white rounded-xl text-[13px] font-bold shadow-sm hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100"
          >
            {tr("إعادة الإرسال عبر WhatsApp")}
          </button>
          <button
            type="button"
            disabled={countdown > 0 || sendOtp.isPending}
            onClick={resendViaTelegram}
            className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#229ED9] text-white rounded-xl text-[13px] font-bold shadow-sm hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100"
          >
            {tr("إرسال عبر Telegram")}
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <OtpBoxes code={code} setCode={setCode} />

        <div className="mb-4 text-center">
          {countdown > 0 ? (
            <p className="text-[14px] font-[700] text-[var(--ink-soft)]/70 sm:text-[16px]">
              {tr("إعادة إرسال الرمز بعد")}{" "}
              <span className="font-[900] text-[var(--ink-soft)]">{countdown}</span> {tr("ثانية")}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => resend()}
              className="text-[14px] font-[900] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-4 transition-opacity hover:opacity-70 sm:text-[16px]"
            >
              {tr("إعادة إرسال الرمز")}
            </button>
          )}
        </div>

        <SubmitButton
          isLoading={verifyOtp.isPending}
          text={tr("تحقق")}
          progress={calculateProgress({ otp: code })}
        />
      </form>

      <div className="mt-6 text-center sm:mt-6">
        <button
          type="button"
          onClick={() => onNavigate("signin")}
          className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70 sm:text-[18px]"
        >
          {tr("إلغاء")}
        </button>
      </div>
    </CardWrapper>
  );
}

/* ---------------------------- reset password ---------------------------- */

function ResetPasswordCard({
  onNavigate,
  authData,
  setIsNewRegistration,
  channel,
  setChannel,
  externalError,
}: CardProps) {
  const { verifyOtp } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [hint, setHint] = useState<string>();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    setHint(undefined);
    if (password.length < 8 || password.length > 128) {
      setError(tr("يرجى إدخال كلمة مرور من 8 إلى 128 حرفاً"));
      return;
    }
    if (!authData.phone || !authData.name) {
      onNavigate("signin");
      return;
    }
    playSound("bumper_end", 0.6);
    verifyOtp.mutate(
      { phone: authData.phone, code: authData.name, purpose: "reset", password },
      {
        onError: (err: any) => {
          setError(err.message);
          setHint(err.hint);
        },
      },
    );
  };

  return (
    <CardWrapper title={tr("كلمة مرور جديدة")} subtitle="NEW PASSWORD">
      <ErrorMsg error={error} hint={hint} />
      <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-6">
        <PasswordField
          label={tr("كلمة المرور الجديدة")}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={tr("إنشاء كلمة المرور")}
          autoComplete="new-password"
        />

        <SubmitButton
          isLoading={verifyOtp.isPending}
          text={tr("حفظ وتسجيل الدخول")}
          progress={calculateProgress({ password })}
        />
      </form>
    </CardWrapper>
  );
}

/* --------------------------- phone verification ------------------------- */

function PhoneRequiredCard({
  onNavigate,
  authData,
  setIsNewRegistration,
  channel,
  setChannel,
}: CardProps) {
  const { sendOtp, user, logout } = useAuth();
  const [dial, setDial] = useState(DEFAULT_DIAL);
  const [phone, setPhone] = useState(user?.phone ?? "");

  const [error, setError] = useState<string>();
  const [hint, setHint] = useState<string>();
  const [needsLinking, setNeedsLinking] = useState<{
    error: string;
    linkUrl: string;
    linkToken?: string;
  } | null>(null);

  const handleSubmit = (event: React.FormEvent | null, forceChannel?: OtpChannel) => {
    event?.preventDefault();
    setError(undefined);
    setHint(undefined);
    setNeedsLinking(null);

    const targetChannel = forceChannel || channel;
    const normalized = normalizePhone(phone, dial);
    if (!normalized) {
      setError(tr("يرجى إدخال رقم هاتف صحيح للمتابعة"));
      return;
    }
    playSound("bumper_end", 0.6);
    sendOtp.mutate(
      { phone: normalized, purpose: "verify", channel: targetChannel },
      {
        onSuccess: () => onNavigate("otp", { phone: normalized, mode: "verify" }),
        onError: (err: any) => {
          if (err.needsLinking) {
            setNeedsLinking({
              error: err.message,
              linkUrl:
                err.botUrl ||
                err.linkUrl ||
                `https://t.me/Bananto_store_bot?start=${encodeURIComponent(err.linkToken || err.sessionId || "")}`,
              linkToken: err.linkToken || err.sessionId,
            });
          } else {
            setError(err.message);
            setHint(err.hint);
          }
        },
      },
    );
  };

  return (
    <CardWrapper title={tr("توثيق الحساب")} subtitle="SECURE YOUR ACCOUNT">
      <ErrorMsg error={error} hint={hint} />

      {needsLinking && (
        <TelegramLinkPrompt
          message={needsLinking.error}
          linkUrl={needsLinking.linkUrl}
          {...(needsLinking.linkToken ? { token: needsLinking.linkToken } : {})}
          onVerified={() => {
            setNeedsLinking(null);
            handleSubmit(null, "telegram");
          }}
          onRetry={() => {
            setNeedsLinking(null);
            handleSubmit(null, "telegram");
          }}
        />
      )}

      <div className="mb-6 text-center text-[14px] font-[600] text-[var(--ink-soft)] sm:text-[16px]">
        {tr("لإتمام التسجيل، يرجى إدخال رقم هاتفك للتحقق عبر القناة المختارة")}
      </div>
      <form onSubmit={(e) => handleSubmit(e)} className="space-y-3 sm:space-y-6">
        <PhoneField
          label={tr("رقم الهاتف")}
          dial={dial}
          onDialChange={setDial}
          value={phone}
          onChange={setPhone}
        />

        <ChannelPicker value={channel} onChange={setChannel} disabled={!!needsLinking} />

        <SubmitButton
          isLoading={sendOtp.isPending}
          text={tr("إرسال الرمز")}
          progress={calculateProgress({ phone, dial })}
        />
      </form>
      <div className="mt-6 text-center sm:mt-6">
        <button
          type="button"
          onClick={() => {
            logout.mutate();
            onNavigate("signin");
          }}
          className="block w-full text-[14px] font-[800] text-[var(--ink-soft)] underline decoration-[2px] underline-offset-8 transition-opacity hover:opacity-70 sm:text-[18px]"
        >
          {tr("العودة")}
        </button>
      </div>
    </CardWrapper>
  );
}

/* ----------------------- optional profile completion --------------------- */

function ProfileSetupCard({ onNavigate }: CardProps) {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [avatar, setAvatar] = useState(user?.avatar ?? "");
  const [gender, setGender] = useState<"male" | "female" | "unspecified">(
    user?.gender ?? "unspecified",
  );
  const [birthDate, setBirthDate] = useState(user?.birthDate ?? "");
  const [error, setError] = useState<string>();

  /** Empty fields stay empty on purpose — the server fills random defaults. */
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    playSound("bumper_end", 0.6);
    updateProfile.mutate(
      {
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(avatar ? { avatar } : {}),
        ...(gender !== "unspecified" ? { gender } : {}),
        ...(birthDate ? { birthDate } : {}),
      },
      {
        onSuccess: () => onNavigate("genres_setup"),
        onError: (err: Error) => setError(err.message),
      },
    );
  };

  const pickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error(tr("تعذّر قراءة الصورة")));
      reader.readAsDataURL(file);
    });
    try {
      const { url } = await api.upload(dataUrl, "avatars");
      setAvatar(url);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <CardWrapper title={tr("أكمل ملفك (اختياري)")} subtitle="YOUR PROFILE">
      <ErrorMsg error={error} />
      <div className="mb-5 text-center text-[13px] font-[600] text-[var(--ink-soft)] sm:text-[15px]">
        {tr("كل الحقول اختيارية — ما تتركه فارغاً نملؤه لك تلقائياً (اسم ومعرّف وصورة عشوائية).")}
      </div>
      <form onSubmit={submit} className="space-y-3 sm:space-y-5">
        <InputField
          label={tr("الاسم")}
          icon={<BoyFaceIcon />}
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={tr("اسمك الظاهر")}
        />
        <InputField
          label={tr("معرّف الحساب")}
          icon={
            <AtSign className="h-[20px] w-[20px] text-[var(--gold-deep)] sm:h-[26px] sm:w-[26px]" />
          }
          type="text"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="banan…"
          dir="ltr"
        />

        <div className="space-y-3 px-2 text-right">
          <label className="block pr-2 text-[15px] font-[900] text-[var(--ink-soft)] sm:text-[17px]">
            {tr("الصورة")}
          </label>
          <div className="flex flex-row-reverse flex-wrap gap-2">
            {AVATAR_GALLERY.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setAvatar(src)}
                className={`h-12 w-12 overflow-hidden rounded-full border-[2px] transition-transform hover:scale-105 sm:h-14 sm:w-14 ${
                  avatar === src
                    ? "border-[var(--gold-deep)] ring-[3px] ring-[var(--gold)]"
                    : "border-[var(--ink-soft)]"
                }`}
              >
                <img
                  src={src}
                  alt={tr("أفتار")}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
          <label className="inline-block cursor-pointer rounded-xl border-[2px] border-[var(--ink-soft)] bg-[var(--gold)]/60 px-3 py-1.5 text-[13px] font-[800] text-[var(--ink-soft)] sm:text-[15px]">
            {tr("رفع صورة من جهازي")}
            <input type="file" accept="image/*" className="hidden" onChange={pickFile} />
          </label>
        </div>

        <div className="space-y-3 px-2 text-right">
          <label className="block pr-2 text-[15px] font-[900] text-[var(--ink-soft)] sm:text-[17px]">
            {tr("الجنس")}
          </label>
          <div className="flex flex-row-reverse gap-2">
            {(
              [
                ["male", "ذكر"],
                ["female", "أنثى"],
                ["unspecified", "لم يحدد"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setGender(value)}
                className={`rounded-xl border-[2px] border-[var(--ink-soft)] px-3 py-1.5 text-[13px] font-[800] text-[var(--ink-soft)] sm:text-[15px] ${
                  gender === value ? "bg-[var(--gold)]" : "bg-[var(--page-3)]"
                }`}
              >
                {tr(label)}
              </button>
            ))}
          </div>
        </div>

        <InputField
          label={tr("تاريخ الميلاد")}
          icon={
            <Cake className="h-[20px] w-[20px] text-[var(--gold-deep)] sm:h-[26px] sm:w-[26px]" />
          }
          type="date"
          value={birthDate}
          onChange={(event) => setBirthDate(event.target.value)}
          placeholder=""
          dir="ltr"
        />

        <SubmitButton isLoading={updateProfile.isPending} text={tr("متابعة")} />
      </form>
      <SkipButton onClick={() => onNavigate("genres_setup")} />
    </CardWrapper>
  );
}

/* ------------------------- favourite genres step ------------------------- */

function GenresSetupCard(_props: CardProps) {
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  const [selected, setSelected] = useState<string[]>(user?.preferredGenres ?? []);
  const [error, setError] = useState<string>();

  const finish = (genres: string[]) => {
    playSound("bumper_end", 0.6);
    updateProfile.mutate(
      { preferredGenres: genres, profileCompleted: true },
      {
        onSuccess: () => void navigate({ to: "/", replace: true }),
        onError: (err: Error) => setError(err.message),
      },
    );
  };

  const toggle = (id: string) => {
    playSound("klick", 0.35);
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  return (
    <CardWrapper title={tr("تصنيفاتك المفضلة")} subtitle="YOUR TASTE">
      <ErrorMsg error={error} />
      <div className="mb-5 text-center text-[13px] font-[600] text-[var(--ink-soft)] sm:text-[15px]">
        {tr("اختر ما تحب ونقترح لك ألعاباً مشابهة في الواجهة — يمكنك تعديلها لاحقاً من التفضيلات.")}
      </div>
      <div className="mb-6 flex flex-row-reverse flex-wrap justify-center gap-2">
        {GAME_GENRES.map((genre) => (
          <button
            key={genre.id}
            type="button"
            onClick={() => toggle(genre.id)}
            className={`rounded-full border-[2px] border-[var(--ink-soft)] px-3 py-1.5 text-[13px] font-[800] text-[var(--ink-soft)] transition-transform hover:scale-105 sm:text-[15px] ${
              selected.includes(genre.id) ? "bg-[var(--gold)]" : "bg-[var(--page-3)]"
            }`}
          >
            {genre.label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          finish(selected);
        }}
      >
        <SubmitButton isLoading={updateProfile.isPending} text={tr("حفظ والبدء")} />
      </form>
      <SkipButton onClick={() => finish([])} text={tr("تخطي والإعداد لاحقاً")} />
    </CardWrapper>
  );
}
