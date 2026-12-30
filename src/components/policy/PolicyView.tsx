"use client";

import { useState } from "react";
import { ServiceHeading, SupportLink } from "@/components/services/ServiceHeading";
import { serviceText } from "@/lib/service-text";
import { ServiceSearch } from "@/components/services/ServiceSearch";
import { serviceSearch } from "@/lib/service-search";
import { ArrowUp, ChevronDown, ChevronLeft, ShieldAlert } from "lucide-react";
import { localized, type PolicyData, type PolicySection } from "@/lib/content";
import { currentLang, useI18n } from "@/i18n";
import { policyAnchor } from "@/lib/sitePolicy";
import { ContentGallery } from "@/components/content/ContentGallery";

/**
 * The store policy: a summary anybody will read, then the clauses in full.
 *
 * ## Why the summary is not decoration
 *
 * The clauses that decide whether somebody keeps their game — do not delete
 * the game account user, no refund once the account has been sent, what the
 * ban warranty does and does not cover — were nine screens down a wall of
 * justified Arabic prose under a hero that took the whole first screen. A
 * policy nobody reaches protects nobody, and "it was in the terms" is not a
 * defence when the terms were unreadable.
 *
 * So each clause carries one sentence, the summary lists them, and every entry
 * links to its own anchor. The full text is one tap away and unchanged.
 */
export function PolicyView({ policy, trade }: { policy: PolicyData; trade?: PolicyData }) {
  const [showTrade, setShowTrade] = useState(false);
  const lang = currentLang();
  const selected = showTrade && trade ? trade : policy;
  return (
    <PolicyDocument policy={selected} key={showTrade ? "trade" : "purchase"}>
      {trade && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
          {[
            serviceText(
              lang,
              "الشراء والضمان",
              "Purchases & warranty",
              "Satın alma",
              "کڕین و گەرەنتی",
            ),
            serviceText(lang, "تبديل الأقراص", "Disc trades", "Disk takası", "گۆڕینەوەی دیسک"),
          ].map((label, index) => (
            <button
              type="button"
              key={index}
              aria-pressed={showTrade === Boolean(index)}
              onClick={() => setShowTrade(Boolean(index))}
              className="min-h-11 rounded-xl text-sm font-bold aria-pressed:bg-card aria-pressed:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </PolicyDocument>
  );
}

function PolicyDocument({ policy, children }: { policy: PolicyData; children: React.ReactNode }) {
  const t = useI18n((state) => state.t);
  const lang = currentLang();
  const sections = policy.sections ?? [];
  const [query, setQuery] = useState("");
  const match = serviceSearch(query);
  const results = sections.filter((section) =>
    match(
      localized(section, "title", lang),
      localized(section, "summary", lang),
      localized(section, "body", lang),
      section.title_ar,
      section.body_ar,
      section.title_en,
      section.body_en,
    ),
  );
  const hint = serviceText(
    lang,
    "ابحث في بنود السياسة",
    "Search the policy",
    "Politikada ara",
    "گەڕان لە سیاسەت",
  );
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6" id="policy-top">
      <ServiceHeading
        page="policy"
        title={localized(policy, "title", lang) || t("سياسة المتجر")}
        description={localized(policy, "subtitle", lang)}
        lang={lang}
      />
      <div className="mb-4">
        {(policy.version || policy.last_updated) && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            {policy.version ? `${t("الإصدار")} ${policy.version}` : ""}
            {policy.version && policy.last_updated ? " · " : ""}
            {policy.last_updated ? `${t("آخر تحديث")} ${policy.last_updated}` : ""}
          </p>
        )}
      </div>

      {children}
      {policy.important_notices?.trim() && (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs leading-relaxed text-foreground">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
          <span>{policy.important_notices}</span>
        </p>
      )}

      {sections.length > 0 && (
        <ServiceSearch
          label={hint}
          lang={lang}
          value={query}
          onChange={setQuery}
          count={results.length}
        />
      )}
      {results.length > 0 && !query && (
        <details className="group mt-4 rounded-2xl border border-border bg-card">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-bold">
            <span>
              {t("الملخص")} · {results.length}
            </span>
            <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
          </summary>
          <nav aria-label={t("ملخص السياسة")} className="grid gap-x-5 px-4 pb-3 sm:grid-cols-2">
            {results.map((section) => (
              <a
                key={section.id}
                href={"#" + policyAnchor(section)}
                className="flex min-h-12 items-center gap-2 border-t border-border py-3 text-sm hover:text-primary"
              >
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <strong className="block">{localized(section, "title", lang)}</strong>
                  <span className="text-xs leading-6 text-muted-foreground">
                    {localized(section, "summary", lang)}
                  </span>
                </span>
                <ChevronLeft className="size-4 shrink-0 ltr:rotate-180" aria-hidden />
              </a>
            ))}
          </nav>
        </details>
      )}
      {query && results.length === 0 && (
        <p className="p-5 text-center text-sm" role="status">
          {serviceText(
            lang,
            "لا يوجد بند يطابق بحثك.",
            "No matching clauses.",
            "Sonuç bulunamadı.",
            "هیچ ئەنجامێک نییە.",
          )}
        </p>
      )}
      <div className="mt-5 space-y-4">
        {results.map((section) => (
          <PolicyClause key={section.id} section={section} lang={lang} />
        ))}
      </div>

      {policy.contact_note?.trim() && (
        <p className="mt-10 border-t border-border pt-6 text-center text-xs text-muted-foreground">
          {policy.contact_note}
        </p>
      )}

      {sections.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          {t("لا توجد بنود منشورة حالياً.")}
        </p>
      )}
      <SupportLink lang={lang} />
    </div>
  );
}

function PolicyClause({ section, lang }: { section: PolicySection; lang: string }) {
  return (
    <section
      id={policyAnchor(section)}
      className={`scroll-mt-24 rounded-2xl border p-4 [overflow-wrap:anywhere] target:ring-2 target:ring-primary sm:p-6 ${
        section.highlight ? "border-banana/60 bg-card" : "border-border bg-card"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-black leading-7 text-foreground sm:text-lg">
          {localized(section, "title", lang)}
        </h2>
        <a
          href="#policy-top"
          aria-label={serviceText(lang, "أعلى الصفحة", "Back to top", "Yukarı", "سەرەوە")}
          className="-m-2 grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted"
        >
          <ArrowUp className="size-4" aria-hidden />
        </a>
      </div>

      {/*
        `whitespace-pre-line`, not `pre-wrap`: these clauses are written as
        lines and bullets, and `pre-wrap` also preserves the indentation of the
        source, which on a 360px screen pushes the text off its own column.
      */}
      <div className="mt-2 whitespace-pre-line break-words text-sm leading-8 text-foreground/85">
        {localized(section, "body", lang)}
      </div>

      <ContentGallery images={section.images} />
    </section>
  );
}
