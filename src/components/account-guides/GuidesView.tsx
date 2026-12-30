"use client";

import { useState } from "react";
import { ServiceHeading, SupportLink } from "@/components/services/ServiceHeading";
import { serviceText } from "@/lib/service-text";
import { AlertTriangle, ChevronLeft, Check, Info, ArrowUp } from "lucide-react";
import { localized, type GuideItem } from "@/lib/content";
import { guideAnchor, guideSteps } from "@/lib/siteGuides";
import { ContentGallery } from "@/components/content/ContentGallery";
import { currentLang, useI18n } from "@/i18n";

/**
 * The account manual: one page, one section per guide, one anchor per section.
 *
 * ## Why anchors rather than a picker
 *
 * The old page was a grid of cards that opened a guide one step at a time in
 * local state. Nothing outside the page could point at a step, and a delivery
 * card that says "follow the sign-in steps" had nowhere to send anybody — so
 * it sent them to the top of a list and left them to find it.
 *
 * Every guide is now a section with a stable fragment taken from its `slug`,
 * so `/account_guides#login-method-2` is a link an order, a Telegram reply or
 * the FAQ can hold. Everything is rendered on the server, which is also what
 * lets a customer use the browser's own find-in-page — the thing people
 * actually reach for on a long instruction page.
 */
export function GuidesView({ guides }: { guides: GuideItem[] }) {
  /*
    The page chrome follows the language switcher; the content follows what an
    admin has written. `localized` falls back to Arabic per field, so a guide
    translated only half way shows the English it has and the Arabic it does
    not — rather than an empty heading over a full step list.
  */
  const t = useI18n((state) => state.t);
  const lang = currentLang();
  const login = guides.filter((g) => g.id === "login_method_1" || g.id === "login_method_2");
  const rest = guides.filter((g) => !login.includes(g));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6" id="guide-top">
      <ServiceHeading
        page="account_guides"
        lang={lang}
        title={t("دليل الحساب والتشغيل")}
        description={t(
          "تسجيل الدخول مشترك بين Offline وOnline؛ الاختلاف يظهر عند تشغيل اللعبة فقط.",
        )}
      />
      {guides.length > 0 && (
        <nav aria-label={t("أقسام الدليل")} className="mb-6">
          {login.length > 0 && (
            <>
              <h2 className="mb-3 text-base font-black">{t("طرق تسجيل الدخول")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {login.map((guide) => (
                  <a
                    key={guide.id}
                    href={"#" + guideAnchor(guide)}
                    className="flex min-h-20 items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/40"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-black leading-6">
                        {localized(guide, "title", lang)}
                      </span>
                      <span className="mt-1 block text-xs font-medium text-muted-foreground">
                        {[guide.steps?.length + " " + t("خطوات"), guide.estimated_time]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <ChevronLeft className="size-5 shrink-0 ltr:rotate-180" aria-hidden />
                  </a>
                ))}
              </div>
            </>
          )}
          <div className="mt-4 grid gap-x-6 sm:grid-cols-2">
            {rest.map((guide) => (
              <a
                key={guide.id}
                href={"#" + guideAnchor(guide)}
                className="flex min-h-12 items-center justify-between gap-2 border-b border-border py-2 text-sm font-semibold hover:text-primary"
              >
                {guide.id === "download_game" &&
                lang !== "ar" &&
                localized(guide, "title", lang) === guide.title_ar
                  ? t("تحميل اللعبة")
                  : localized(guide, "title", lang)}
                <ChevronLeft className="size-4 shrink-0 ltr:rotate-180" aria-hidden />
              </a>
            ))}
          </div>
        </nav>
      )}
      <div className="mb-6">
        <Callout kind="note">
          {t(
            "اتبع الخطوات حسب الخيار الموجود في طلبك. لا تحذف مستخدم حساب اللعبة، ولا تغيّر بيانات الحساب، ولا تضغط Forgot your password. عند طلب رمز تحقق، أرسل صورة كاملة للشاشة داخل محادثة الطلب وانتظر تعليمات الأدمن.",
          )}
        </Callout>
      </div>
      <div className="space-y-6">
        {guides.map((guide) => (
          <GuideSection key={guide.id} guide={guide} lang={lang} />
        ))}
      </div>

      {guides.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          {t("لا توجد أدلة منشورة حالياً.")}
        </p>
      )}
      <SupportLink lang={lang} />
    </div>
  );
}

function GuideSection({ guide, lang }: { guide: GuideItem; lang: string }) {
  const steps = guideSteps(guide);
  const [completed, setCompleted] = useState<string[]>([]);
  const toggleStep = (id: string) =>
    setCompleted((done) =>
      done.includes(id) ? done.filter((entry) => entry !== id) : [...done, id],
    );
  const doneCount = steps.filter((step) => completed.includes(step.id)).length;

  return (
    <section
      id={guideAnchor(guide)}
      /* `scroll-mt` keeps the heading clear of the sticky header on arrival. */
      className="scroll-mt-24 rounded-2xl border border-border bg-card p-4 [overflow-wrap:anywhere] target:ring-2 target:ring-primary sm:p-6"
    >
      <h2 className="text-lg font-black leading-snug text-foreground sm:text-xl">
        {localized(guide, "title", lang)}
      </h2>
      {guide.cover_image && (
        <ContentGallery
          images={undefined}
          legacy={guide.cover_image}
          legacyAlt={localized(guide, "title", lang)}
        />
      )}

      {localized(guide, "description", lang) && (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {localized(guide, "description", lang)}
        </p>
      )}

      {localized(guide, "note", lang) && (
        <Callout kind="note">{localized(guide, "note", lang)}</Callout>
      )}
      {localized(guide, "warning", lang) && (
        <Callout kind="warning">{localized(guide, "warning", lang)}</Callout>
      )}

      {steps.length > 0 && (
        <div className="mt-5 flex items-center gap-3 text-xs font-semibold">
          <span>
            {serviceText(
              lang,
              "حدّد الخطوات المكتملة",
              "Mark completed steps",
              "Adımları işaretle",
              "هەنگاوە تەواوبووەکان دیاری بکە",
            )}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-primary motion-safe:transition-all"
              style={{ width: (doneCount / steps.length) * 100 + "%" }}
            />
          </div>
          <bdi dir="ltr" aria-live="polite" className="tabular-nums">
            {doneCount} / {steps.length}
          </bdi>
        </div>
      )}
      <ol className="mt-2 divide-y divide-border">
        {steps.map((step, index) => (
          <li key={step.id} className="py-3">
            <h3>
              <button
                type="button"
                aria-pressed={completed.includes(step.id)}
                onClick={() => toggleStep(step.id)}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl text-start text-sm font-bold leading-6"
              >
                <span
                  aria-hidden
                  className={
                    "grid size-8 shrink-0 place-items-center rounded-full text-sm font-black " +
                    (completed.includes(step.id)
                      ? "bg-foreground text-background"
                      : "bg-banana/30 text-foreground")
                  }
                >
                  {completed.includes(step.id) ? <Check className="size-4" /> : index + 1}
                </span>
                {localized(step, "title", lang)}
              </button>
            </h3>
            <div className="min-w-0 ps-11">
              {localized(step, "description", lang) && (
                <p className="mt-1 whitespace-pre-line text-sm leading-7 text-foreground/80">
                  {localized(step, "description", lang)}
                </p>
              )}

              {/* Absent entirely until the shop owner uploads something. */}
              <ContentGallery
                images={step.images}
                legacy={step.image}
                legacyAlt={localized(step, "title", lang)}
                priority={index === 0 && guide.id === "login_method_1"}
              />

              {localized(step, "note", lang) && (
                <Callout kind="note">{localized(step, "note", lang)}</Callout>
              )}
              {localized(step, "warning", lang) && (
                <Callout kind="warning">{localized(step, "warning", lang)}</Callout>
              )}
            </div>
          </li>
        ))}
      </ol>
      <a
        href="#guide-top"
        className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-xs font-bold text-muted-foreground hover:text-foreground"
      >
        <ArrowUp aria-hidden className="size-4" />
        {serviceText(lang, "أقسام الدليل", "Guide index", "Rehber dizini", "بەشەکان")}
      </a>
    </section>
  );
}

function Callout({ kind, children }: { kind: "note" | "warning"; children: React.ReactNode }) {
  const warning = kind === "warning";
  return (
    <p
      className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed ${
        warning
          ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "border-border bg-muted/50 text-foreground"
      }`}
    >
      {warning ? (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      )}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
