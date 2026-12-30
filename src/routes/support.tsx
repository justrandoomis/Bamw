import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  Clock,
  Headphones,
  Instagram,
  Mail,
  MessageCircle,
  Phone,
  Send,
  Users,
} from "lucide-react";
import { useRef, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { ServiceHeading } from "@/components/services/ServiceHeading";
import { serviceText } from "@/lib/service-text";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/i18n";
import { rememberAfterSignIn } from "@/lib/signInReturn";
import { api } from "@/lib/api";
import { localized, DEFAULT_CONTENT, safeHttpUrl } from "@/lib/content";
import { loadSiteContent } from "@/lib/content.functions";
import { pageTitle } from "@/lib/pageTitle";
import { supportContacts } from "@/lib/service-contacts";

export const Route = createFileRoute("/support")({
  loader: async () => {
    try {
      return (await loadSiteContent()).support;
    } catch {
      return DEFAULT_CONTENT.support;
    }
  },
  head: () => ({ meta: [{ title: pageTitle("الدعم والتواصل — بنانا ستور") }] }),
  component: SupportComponent,
});

function SupportComponent() {
  const support = Route.useLoaderData();
  const lang = useI18n((s) => s.lang);
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const opening = useRef(false);
  const txt = (ar: string, en: string, tr: string, ku: string) => serviceText(lang, ar, en, tr, ku);
  const labels = {
    instagram: ["Instagram", Instagram],
    telegram: [txt("تيليجرام", "Telegram", "Telegram", "تێلیگرام"), Send],
    telegram_group: [
      txt("مجموعة تيليجرام", "Telegram group", "Telegram grubu", "گرووپی تێلیگرام"),
      Users,
    ],
    phone: [txt("اتصال هاتفي", "Phone", "Telefon", "تەلەفۆن"), Phone],
    whatsapp: ["WhatsApp", MessageCircle],
    email: [txt("البريد الإلكتروني", "Email", "E-posta", "ئیمەیڵ"), Mail],
  } as const;
  const hours = localized(support, "working_hours", lang);
  const notice = localized(support, "emergency_notice", lang);
  const quick = [
    ["/problem", txt("حلول المشاكل", "Troubleshooting", "Sorun giderme", "چارەسەری کێشەکان")],
    [
      "/account_guides",
      txt("خطوات تسجيل الدخول", "Sign-in steps", "Giriş adımları", "هەنگاوەکانی چوونەژوورەوە"),
    ],
    ["/faq", txt("الأسئلة الشائعة", "FAQs", "Sık sorulanlar", "پرسیارە باوەکان")],
    ["/policy", txt("سياسة المتجر", "Store policy", "Mağaza politikası", "سیاسەتی فرۆشگا")],
  ];
  for (const item of [...(Array.isArray(support.services) ? support.services : [])].sort(
    (a, b) => a.sort_order - b.sort_order,
  )) {
    const href = safeHttpUrl(item.link);
    if (
      item.active &&
      href &&
      localized(item, "title", lang).trim() &&
      !quick.some(([link]) => link === href)
    )
      quick.push([href, localized(item, "title", lang)]);
  }
  async function openTicket() {
    if (opening.current || isLoading) return;
    if (!user) {
      rememberAfterSignIn("/support");
      await navigate({ to: "/auth" });
      return;
    }
    opening.current = true;
    setPending(true);
    setFailed(false);
    try {
      const result = await api.openSupportTicket();
      if (!result.success || !result.targetThreadId) throw new Error("No ticket");
      void client.invalidateQueries({ queryKey: ["threads"] });
      await navigate({ to: "/chat", search: { ticket: result.targetThreadId } });
    } catch {
      setFailed(true);
    } finally {
      opening.current = false;
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <PageHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pt-6 pb-32">
        <ServiceHeading
          page="support"
          lang={lang}
          title={
            localized(support, "hero_title", lang) ||
            txt("الدعم والتواصل", "Support", "Destek", "پشتگیری")
          }
          description={localized(support, "support_intro", lang)}
        />
        {notice && <p className="rounded-xl border border-amber-500/40 p-3 text-sm">{notice}</p>}
        <section className="rounded-3xl border border-border bg-card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-black">
            <Headphones className="size-5" aria-hidden />
            {txt(
              "تواصل مع الإدارة",
              "Contact the team",
              "Yönetimle iletişim",
              "پەیوەندی بە بەڕێوەبەرەوە",
            )}
          </h2>
          <p className="mt-2 text-sm leading-7 text-muted-foreground">
            {txt(
              "افتح تذكرة داخل الموقع واكتب سؤالك. إذا عندك تذكرة مفتوحة، نرجعك لنفس المحادثة.",
              "Start a ticket on the site or return to your open conversation.",
              "Talep açın veya açık görüşmenize dönün.",
              "داواکارییەک بکەرەوە یان بگەڕێوە بۆ گفتوگۆکەت.",
            )}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={isLoading || pending}
              onClick={openTicket}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-60 sm:w-auto"
            >
              <MessageCircle className="size-5" aria-hidden />
              {pending
                ? txt("جارٍ فتح التذكرة…", "Opening…", "Açılıyor…", "دەکرێتەوە…")
                : !user && !isLoading
                  ? txt(
                      "سجّل الدخول لفتح تذكرة",
                      "Sign in to open a ticket",
                      "Talep açmak için giriş yap",
                      "بچۆ ژوورەوە بۆ داواکاری",
                    )
                  : txt(
                      "فتح تذكرة مع الإدارة",
                      "Open support ticket",
                      "Destek talebi aç",
                      "داواکاری بکەرەوە",
                    )}
            </button>
            {hours && (
              <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                <Clock className="size-4 shrink-0" aria-hidden />
                {hours}
              </p>
            )}
          </div>
          {failed && (
            <p className="mt-3 text-sm text-destructive" role="alert">
              {txt(
                "تعذّر فتح التذكرة. حاول مرة أخرى أو استخدم إحدى وسائل التواصل أدناه.",
                "Could not open the ticket. Try again or use a contact below.",
                "Talep açılamadı. Tekrar deneyin.",
                "داواکاری نەکرایەوە. دووبارە هەوڵ بدە.",
              )}
            </p>
          )}
        </section>
        <section>
          <h2 className="mb-3 font-black">
            {txt("قنوات التواصل", "Contact options", "İletişim kanalları", "پەیوەندی")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {supportContacts(support).map(({ key, href, text }) => {
              const [label, Icon] = labels[key];
              return (
                <a
                  key={key}
                  href={href}
                  target={href.startsWith("https:") ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
                >
                  <Icon className="size-5 shrink-0 text-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{label}</span>
                    <bdi
                      dir="ltr"
                      className="text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]"
                    >
                      {text}
                    </bdi>
                  </div>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </a>
              );
            })}
          </div>
        </section>
        <nav
          aria-label={txt("المساعدة", "Help", "Yardım", "یارمەتی")}
          className="grid gap-x-6 sm:grid-cols-2"
        >
          {quick.map(([href, title]) => (
            <a
              key={href}
              href={href}
              className="flex min-h-12 items-center justify-between border-b border-border text-sm font-bold hover:text-primary"
            >
              {title}
              <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden />
            </a>
          ))}
        </nav>
      </main>
    </div>
  );
}
