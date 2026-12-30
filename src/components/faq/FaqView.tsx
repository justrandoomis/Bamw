"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, Plus } from "lucide-react";
import { ServiceHeading, SupportLink } from "@/components/services/ServiceHeading";
import { ServiceSearch } from "@/components/services/ServiceSearch";
import { serviceSearch } from "@/lib/service-search";
import { localized, type FaqCategory, type FaqItem } from "@/lib/content";
import { faqMoreHref } from "@/lib/siteFaq";
import { currentLang, useI18n } from "@/i18n";

/**
 * Short answers, and a link to whoever owns the long one.
 *
 * The FAQ is the page a customer opens first, so it answers in three sentences
 * and then points at the guide or the policy clause that owns the subject.
 * Writing the full answer here as well would mean two copies of every rule,
 * and the copy nobody remembers to update is the one a customer reads.
 *
 * Every question is a `<details>`. Closed content is still in the document, so
 * the browser's own find-in-page reaches it and so does a search engine —
 * which a div toggled by React state does not, and this page's whole job is
 * being findable.
 */
export function FaqView({ categories, items }: { categories: FaqCategory[]; items: FaqItem[] }) {
  const t = useI18n((state) => state.t);
  const lang = currentLang();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const visible = useMemo(() => {
    const matches = serviceSearch(query);
    return items.filter((item) => {
      if (category !== "all" && item.category_id !== category) return false;
      return matches(
        item.question_ar,
        item.question_en,
        item.question_tr,
        item.answer_ar,
        item.answer_en,
        item.answer_tr,
        item.keywords,
      );
    });
  }, [items, query, category]);

  const grouped = useMemo(() => {
    return categories
      .map((entry) => ({
        category: entry,
        questions: visible.filter((item) => item.category_id === entry.id),
      }))
      .filter((group) => group.questions.length > 0);
  }, [categories, visible]);

  /* Questions whose category was deleted still have to appear somewhere. */
  const orphans = visible.filter(
    (item) => !categories.some((entry) => entry.id === item.category_id),
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6">
      <ServiceHeading
        page="faq"
        lang={lang}
        title={t("الأسئلة الشائعة")}
        description={t("أجوبة قصيرة، ورابط للشرح الكامل في الدليل أو السياسة.")}
      />
      <div className="mb-4">
        <ServiceSearch
          lang={lang}
          value={query}
          onChange={setQuery}
          count={visible.length}
          label={t("ابحث عن سؤال…")}
        />
      </div>
      {categories.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-1.5">
          <Chip active={category === "all"} onClick={() => setCategory("all")}>
            {t("الكل")}
          </Chip>
          {categories.map((entry) => (
            <Chip
              key={entry.id}
              active={category === entry.id}
              onClick={() => setCategory(entry.id)}
            >
              {localized(entry, "name", lang)}
            </Chip>
          ))}
        </div>
      )}

      {grouped.length === 0 && orphans.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          {t("لا يوجد سؤال يطابق بحثك.")}
          <button
            type="button"
            onClick={() => {
              setCategory("all");
              setQuery("");
            }}
            className="mx-auto mt-2 block min-h-11 px-3 font-bold text-foreground underline"
          >
            {t("الكل")}
          </button>
        </p>
      )}

      <div className="space-y-6">
        {grouped.map((group) => (
          <section key={group.category.id}>
            <h2 className="mb-2 text-sm font-black text-foreground">
              {localized(group.category, "name", lang)}
            </h2>
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {group.questions.map((item) => (
                <Answer key={item.id} item={item} lang={lang} label={t("الشرح الكامل")} />
              ))}
            </div>
          </section>
        ))}

        {orphans.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-black text-foreground">{t("أسئلة أخرى")}</h2>
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {orphans.map((item) => (
                <Answer key={item.id} item={item} lang={lang} label={t("الشرح الكامل")} />
              ))}
            </div>
          </section>
        )}
      </div>
      <SupportLink lang={lang} />
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-10 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-card text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Answer({ item, lang, label }: { item: FaqItem; lang: string; label: string }) {
  const more = faqMoreHref(item);
  return (
    <details id={item.id} className="group scroll-mt-24 px-4 open:bg-muted/30">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm leading-6 [overflow-wrap:anywhere] font-bold text-foreground marker:content-['']">
        <span className="min-w-0">{localized(item, "question", lang)}</span>
        <Plus
          className="size-5 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-45 group-open:text-foreground"
          aria-hidden
        />
      </summary>
      <div className="whitespace-pre-line pb-4 text-sm leading-7 text-foreground/80 [overflow-wrap:anywhere]">
        {localized(item, "answer", lang)}
      </div>
      {more && (
        <a
          href={more}
          className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm font-bold text-foreground underline underline-offset-4"
        >
          {label}
          <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden />
        </a>
      )}
    </details>
  );
}
