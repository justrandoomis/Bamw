"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ServiceHeading } from "@/components/services/ServiceHeading";
import { SearchPanel } from "./search-panel";
import { CategoryFilter, type CategoryFilterValue } from "./category-filter";
import { ProblemSection } from "./problem-section";
import { HelpCta } from "./help-cta";
import { ImageLightbox } from "./image-lightbox";
import { buildIndex, search } from "@/lib/search/engine";
import {
  problemCategories,
  type CategoryId,
  type Problem,
  type ProblemImage,
} from "@/lib/problems/types";
import { tr, useI18n } from "@/i18n";

export function ProblemSolutionView({
  problems,
  counts,
}: {
  problems: Problem[];
  counts: Record<CategoryId, number>;
}) {
  const lang = useI18n((state) => state.lang);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilterValue>("all");
  const [lightboxImage, setLightboxImage] = useState<ProblemImage | null>(null);
  const [target, setTarget] = useState<string | null>(null);

  const deferred = useDeferredValue(query.trim());
  const index = useMemo(() => buildIndex(problems), [problems]);
  const featured = problems.filter((problem) => problem.featured).length;
  const visible = useMemo(() => {
    const filtered = index.filter(
      ({ problem }) =>
        category === "all" ||
        (category === "featured"
          ? problem.featured
          : problemCategories(problem).includes(category)),
    );
    // A category narrows the corpus before ranking, so its results never get
    // displaced by another category's matches or the search engine's top 12.
    return deferred
      ? search(filtered, deferred, { limit: filtered.length })
      : filtered.map(({ problem }) => ({ problem, matched: [] as string[] }));
  }, [index, category, deferred]);

  useEffect(() => {
    function followHash() {
      let id: string;
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      if (!id || !problems.some((problem) => problem.id === id)) return;
      setQuery("");
      setCategory("all");
      setTarget(id);
    }
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, [problems]);

  useEffect(() => {
    if (!target || deferred) return;
    const item = document.getElementById(target);
    if (item instanceof HTMLDetailsElement) {
      item.open = true;
      item.querySelector("summary")?.focus({ preventScroll: true });
      item.scrollIntoView({ block: "start" });
    }
    setTarget(null);
  }, [target, deferred]);

  const description = {
    ar: "اكتب رمز الخطأ أو وصف المشكلة، أو اختر قسماً لتجد خطوات الحل.",
    en: "Enter an error code, describe your problem or choose a category.",
    ku: "کۆدی هەڵە یان وەسفی کێشەکە بنووسە، یان بەشێک هەڵبژێرە.",
    tr: "Hata kodunu girin, sorunu açıklayın veya bir kategori seçin.",
  }[lang];

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-6 pb-32">
      <ServiceHeading
        page="problem"
        lang={lang}
        title={tr("حلول المشاكل")}
        description={description}
      />
      {problems.length > 0 && (
        <>
          <div className="space-y-3">
            <SearchPanel value={query} onChange={setQuery} resultCount={visible.length} />
            <CategoryFilter
              value={category}
              onChange={setCategory}
              counts={counts}
              featured={featured}
            />
          </div>
          <section aria-label={tr("قائمة الحلول")} aria-busy={query.trim() !== deferred}>
            {visible.length > 0 ? (
              <div className="divide-y divide-border rounded-2xl border border-border bg-card">
                {visible.map(({ problem, matched }) => (
                  <ProblemSection
                    key={problem.id}
                    problem={problem}
                    matchedTokens={matched}
                    onOpenImage={setLightboxImage}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-border bg-card p-6 text-center">
                <p className="font-bold">{tr("لم نجد نتائج مطابقة")}</p>
                <button
                  type="button"
                  className="min-h-11 rounded-xl bg-muted px-4 text-sm font-bold"
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                  }}
                >
                  {tr("اعرض كل المشاكل")}
                </button>
              </div>
            )}
          </section>
        </>
      )}
      <HelpCta />
      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </main>
  );
}
