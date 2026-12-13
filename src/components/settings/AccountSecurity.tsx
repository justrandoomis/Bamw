import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, KeyRound, Loader2, Mail, Send, Smartphone } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";

import { LoginCodeRow } from "@/components/auth/LoginCode";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/i18n";
import { fetchPasswordStatus, type PasswordStatus } from "@/lib/account-password";
import { api } from "@/lib/api";
import { maskPhone } from "@/lib/phone";

import { ActionRow, Badge, InfoRow, RowDivider, RowIcon } from "./SettingsKit";

const PasswordDialog = lazy(() => import("./PasswordDialog"));

export const PASSWORD_STATUS_KEY = ["account-password"] as const;

/** Whether the account has a password, how it signs in, what is verified. */
export function usePasswordStatus(enabled = true) {
  return useQuery({
    queryKey: PASSWORD_STATUS_KEY,
    queryFn: fetchPasswordStatus,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

/** The Telegram link, as the profile has always read it. */
export function useTelegramLink(enabled = true) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["telegram-link"],
    queryFn: () => api.telegramStatus(),
    enabled,
    retry: false,
  });
  const link = useMutation({
    mutationFn: () => api.telegramLink(),
    onSuccess: (data) => {
      window.open(data.deep_link, "_blank", "noopener");
      // The bot confirms the link out of band; look again once the member is back.
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["telegram-link"] }), 8000);
    },
  });
  const unlink = useMutation({
    mutationFn: () => api.telegramUnlink(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["telegram-link"] }),
  });
  return { status, link, unlink };
}

/** a***@gmail.com — enough to recognise, not enough to copy. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return email;
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}${"•".repeat(Math.min(6, Math.max(2, local.length - shown.length)))}@${domain}`;
}

/**
 * Sign out, then sign in again — the fresh proof a password-less account needs
 * before it may create a password. A login-code account is reminded first that
 * its code is the only way back in.
 */
function useSignInAgain() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  return async () => {
    if (
      user?.provider === "code" &&
      !window.confirm(
        t("تأكد أنك حفظت كود الدخول — بدونه لن تستطيع الدخول مرة أخرى. هل تريد الخروج؟"),
      )
    ) {
      return;
    }
    try {
      await logout.mutateAsync();
    } finally {
      void navigate({ to: "/auth" });
    }
  };
}

/** «كلمة المرور» — set or not, and the dialog that changes or creates it. */
export function PasswordRow({
  status,
  failed = false,
  onRetry,
}: {
  status: PasswordStatus | undefined;
  failed?: boolean;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const signInAgain = useSignInAgain();
  const [open, setOpen] = useState(false);
  /** mounted once opened, so closing plays out instead of vanishing */
  const [loaded, setLoaded] = useState(false);

  const has = status?.hasPassword;
  const identity = status?.email || user?.username || user?.phone || "";

  return (
    <>
      <ActionRow
        icon={
          <RowIcon tone={has ? "green" : "amber"}>
            <KeyRound className="size-5" />
          </RowIcon>
        }
        title={t("كلمة المرور")}
        detail={
          failed
            ? t("تعذّر التحقق — اضغط لإعادة المحاولة")
            : !status
              ? t("جارٍ التحقق…")
              : has
                ? t("مضبوطة — تدخل بها مع بريدك أو هاتفك أو اسم المستخدم")
                : t("لا توجد كلمة مرور — أنشئ واحدة لتدخل بالبريد أو الهاتف")
        }
        disabled={!status && !failed}
        onClick={() => {
          if (!status) return onRetry?.();
          setLoaded(true);
          setOpen(true);
        }}
        trailing={
          status ? (
            <span className="shrink-0 rounded-full bg-muted px-3 py-1.5 text-[12px] font-bold text-foreground">
              {has ? t("تغيير") : t("إنشاء")}
            </span>
          ) : undefined
        }
      />
      {loaded && status && (
        <Suspense fallback={null}>
          <PasswordDialog
            open={open}
            onOpenChange={setOpen}
            status={status}
            identity={identity}
            onSignInAgain={() => void signInAgain()}
            onDone={(created) => {
              setOpen(false);
              void queryClient.invalidateQueries({ queryKey: PASSWORD_STATUS_KEY });
              toast.success(
                created
                  ? t("تم إنشاء كلمة المرور. خرجت الأجهزة الأخرى من حسابك.")
                  : t("تم تغيير كلمة المرور. خرجت الأجهزة الأخرى من حسابك."),
              );
            }}
          />
        </Suspense>
      )}
    </>
  );
}

/**
 * Every way into the account and whether it is proven — read from the
 * account, not assumed. Telegram can be linked and unlinked here; email and
 * phone change only through their own verified flows.
 */
export function SignInMethods({ status }: { status: PasswordStatus | undefined }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const telegram = useTelegramLink(Boolean(user));
  const linked = Boolean(telegram.status.data?.linked);

  const email = status?.email ?? null;
  const phone = status?.phone ?? user?.phone ?? null;
  const provider = status?.provider ?? user?.provider;

  return (
    <>
      <InfoRow
        icon={
          <RowIcon tone="blue">
            <Mail className="size-5" />
          </RowIcon>
        }
        title={t("البريد الإلكتروني")}
        detail={email ? <span dir="ltr">{maskEmail(email)}</span> : t("لا يوجد بريد على الحساب")}
        trailing={
          email ? (
            status?.emailVerified ? (
              <Badge tone="ok">
                <CheckCircle2 className="size-3.5" aria-hidden />
                {t("موثّق")}
              </Badge>
            ) : (
              <Badge tone="warn">{t("غير موثّق")}</Badge>
            )
          ) : undefined
        }
      />
      <RowDivider />
      <InfoRow
        icon={
          <RowIcon tone="green">
            <Smartphone className="size-5" />
          </RowIcon>
        }
        title={t("رقم الهاتف")}
        detail={phone ? <span dir="ltr">{maskPhone(phone)}</span> : t("لا يوجد رقم على الحساب")}
        trailing={
          phone ? (
            status?.phoneVerified ? (
              <Badge tone="ok">
                <CheckCircle2 className="size-3.5" aria-hidden />
                {t("موثّق")}
              </Badge>
            ) : (
              <Badge tone="warn">{t("غير موثّق")}</Badge>
            )
          ) : undefined
        }
      />
      {(provider === "google" || provider === "apple") && (
        <>
          <RowDivider />
          <InfoRow
            icon={
              <RowIcon tone="muted">
                <span className="text-[15px] font-black">{provider === "google" ? "G" : "A"}</span>
              </RowIcon>
            }
            title={provider === "google" ? "Google" : "Apple"}
            detail={t("تدخل بحسابك عليه بضغطة واحدة")}
            trailing={
              <Badge tone="ok">
                <CheckCircle2 className="size-3.5" aria-hidden />
                {t("مرتبط")}
              </Badge>
            }
          />
        </>
      )}
      <RowDivider />
      <div className="px-3 py-2.5">
        <div className="flex min-h-10 items-center gap-3">
          <RowIcon tone="sky">
            <Send className="size-5" />
          </RowIcon>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">{t("تلغرام")}</span>
            <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
              {telegram.status.isLoading ? (
                t("جارٍ التحقق…")
              ) : linked ? (
                telegram.status.data?.telegram_username ? (
                  <span dir="ltr">@{telegram.status.data.telegram_username}</span>
                ) : (
                  t("سيصلك رمز التحقق والإشعارات على تلغرام عند اختيار هذه القناة.")
                )
              ) : (
                t("اضغط على الزر ثم أرسل /start للبوت لإكمال الربط خلال ١٥ دقيقة.")
              )}
            </span>
          </span>
          {linked ? (
            <Badge tone="ok">
              <CheckCircle2 className="size-3.5" aria-hidden />
              {t("مرتبط")}
            </Badge>
          ) : (
            <Badge tone="off">{t("غير مرتبط")}</Badge>
          )}
        </div>
        <div className="mt-2">
          {linked ? (
            <button
              type="button"
              disabled={telegram.unlink.isPending}
              onClick={() => {
                if (window.confirm(t("إلغاء ربط تلغرام؟ لن تصلك الرموز والإشعارات عليه بعد الآن.")))
                  telegram.unlink.mutate();
              }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-destructive/10 text-[13px] font-bold text-destructive disabled:opacity-60"
            >
              {telegram.unlink.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {telegram.unlink.isPending ? t("جارٍ الإلغاء...") : t("إلغاء الربط")}
            </button>
          ) : (
            <button
              type="button"
              disabled={telegram.link.isPending || telegram.status.isLoading}
              onClick={() => telegram.link.mutate()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-sky-500 text-[13px] font-bold text-white disabled:opacity-60"
            >
              {telegram.link.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {telegram.link.isPending ? t("جارٍ التحضير...") : t("ربط حساب تلغرام")}
            </button>
          )}
          {(telegram.link.isError || telegram.unlink.isError) && (
            <p role="alert" className="mt-1.5 text-[12px] font-bold text-destructive">
              {telegram.link.isError
                ? t("تعذر إنشاء رابط الربط، حاول مجدداً.")
                : t("تعذّر الحفظ، حاول مرة أخرى")}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

/** The whole «الأمان وتسجيل الدخول» card body: password, login code, methods. */
export function SecurityRows() {
  const { user } = useAuth();
  const status = usePasswordStatus(Boolean(user));
  return (
    <>
      <PasswordRow
        status={status.data}
        failed={status.isError}
        onRetry={() => void status.refetch()}
      />
      <RowDivider />
      <LoginCodeRow />
      <RowDivider />
      <SignInMethods status={status.data} />
    </>
  );
}
