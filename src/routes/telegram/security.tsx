import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";

import { TelegramLayout } from "@/components/telegram/TelegramLayout";
import {
  PasswordRow,
  SignInMethods,
  usePasswordStatus,
  useTelegramLink,
} from "@/components/settings/AccountSecurity";
import { LoginCodeRow } from "@/components/auth/LoginCode";
import { RowDivider } from "@/components/settings/SettingsKit";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/i18n";

export const Route = createFileRoute("/telegram/security")({
  component: SecurityCenter,
});

/**
 * The mini app's security centre.
 *
 * It used to open on a green shield saying «حالة الأمان جيدة» for every
 * account, a password button that did nothing and a «connected devices» list
 * that did not exist. It now shows only what is true of this account — is
 * there a password, is Telegram linked, are the email and the phone proven —
 * and the password button is the same one the settings page uses.
 */
function SecurityCenter() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();
  const status = usePasswordStatus(Boolean(user));
  const telegram = useTelegramLink(Boolean(user));

  if (isLoading || (user && status.isLoading)) {
    return (
      <TelegramLayout title={t("مركز الأمان")}>
        <div className="flex justify-center py-12">
          <div className="size-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </TelegramLayout>
    );
  }

  if (!user) {
    return (
      <TelegramLayout title={t("مركز الأمان")}>
        <div className="rounded-[24px] border border-border bg-card p-6 text-center">
          <p className="mb-4 text-sm font-bold">{t("سجّل الدخول لترى إعدادات أمان حسابك.")}</p>
          <button
            type="button"
            onClick={() => void navigate({ to: "/auth" })}
            className="h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-primary-foreground"
          >
            {t("تسجيل الدخول")}
          </button>
        </div>
      </TelegramLayout>
    );
  }

  const facts = [
    {
      on: Boolean(status.data?.hasPassword),
      label: t("كلمة مرور مضبوطة"),
      off: t("لا توجد كلمة مرور"),
    },
    {
      on: Boolean(telegram.status.data?.linked),
      label: t("تلغرام مرتبط — تصلك عليه تنبيهات الحساب"),
      off: t("تلغرام غير مرتبط"),
    },
    ...(status.data?.email
      ? [
          {
            on: status.data.emailVerified,
            label: t("البريد الإلكتروني موثّق"),
            off: t("البريد الإلكتروني غير موثّق"),
          },
        ]
      : []),
    ...(status.data?.phone
      ? [
          {
            on: status.data.phoneVerified,
            label: t("رقم الهاتف موثّق"),
            off: t("رقم الهاتف غير موثّق"),
          },
        ]
      : []),
  ];

  return (
    <TelegramLayout title={t("مركز الأمان")}>
      <div className="space-y-4">
        <section
          aria-labelledby="security-facts"
          className="rounded-[24px] border border-border bg-card p-5"
        >
          <h2 id="security-facts" className="mb-3 flex items-center gap-2 text-base font-black">
            <ShieldCheck className="size-5 text-primary" aria-hidden />
            {t("حالة حسابك")}
          </h2>
          <ul className="space-y-2.5">
            {facts.map((fact) => (
              <li key={fact.label} className="flex items-center gap-2.5 text-[14px] font-bold">
                {fact.on ? (
                  <CheckCircle2 className="size-5 shrink-0 text-emerald-500" aria-hidden />
                ) : (
                  <CircleDashed className="size-5 shrink-0 text-amber-500" aria-hidden />
                )}
                <span className={fact.on ? "" : "text-muted-foreground"}>
                  {fact.on ? fact.label : fact.off}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12px] leading-relaxed text-muted-foreground">
            {t(
              "عند تغيير كلمة المرور تخرج كل الأجهزة الأخرى من حسابك، ونرسل لك تنبيهاً على تلغرام أو بريدك إن وُجدا.",
            )}
          </p>
        </section>

        <div className="overflow-hidden rounded-[24px] border border-border bg-card p-1.5">
          <PasswordRow
            status={status.data}
            failed={status.isError}
            onRetry={() => void status.refetch()}
          />
          <RowDivider />
          <LoginCodeRow />
        </div>

        <h3 className="px-2 pt-1 text-sm font-black text-muted-foreground">{t("طرق الدخول")}</h3>
        <div className="overflow-hidden rounded-[24px] border border-border bg-card p-1.5">
          <SignInMethods status={status.data} />
        </div>
      </div>
    </TelegramLayout>
  );
}
