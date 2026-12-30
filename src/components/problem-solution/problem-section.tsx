"use client";

import { useState } from "react";
import { ChevronDown, Copy, TriangleAlert } from "lucide-react";
import { SolutionSteps } from "./solution-steps";
import { ProblemFigure } from "./problem-figure";
import { ContentGallery } from "@/components/content/ContentGallery";
import { tr } from "@/i18n";
import { CATEGORY_MAP, type Problem, type ProblemImage } from "@/lib/problems/types";
import { highlight } from "@/lib/search/highlight";

export function ProblemSection({
  problem,
  onOpenImage,
  matchedTokens = [],
}: {
  problem: Problem;
  onOpenImage: (image: ProblemImage) => void;
  matchedTokens?: string[];
}) {
  const picture = problem.slots?.find((slot) => slot.url)?.url;
  return (
    <details
      id={problem.id}
      name="solutions"
      className="group/row scroll-mt-[calc(var(--header-h)+1rem)] [overflow-wrap:anywhere]"
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-xl p-4 text-start hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-5 [&::-webkit-details-marker]:hidden">
        {picture && (
          <img
            src={picture}
            loading="lazy"
            alt=""
            className="size-12 shrink-0 rounded-lg border border-border object-contain"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="mb-1 flex flex-wrap items-center gap-x-3 text-xs font-semibold text-muted-foreground">
            {tr(CATEGORY_MAP[problem.category].label)}
            {problem.relatedErrors
              .filter((code) => /\d/.test(code))
              .slice(0, 2)
              .map((code) => (
                <bdi key={code} dir="ltr" className="font-mono">
                  {code}
                </bdi>
              ))}
          </span>
          <span
            className="block text-[15px] leading-relaxed font-bold text-foreground sm:text-base"
            dir="auto"
          >
            {highlight(problem.title, matchedTokens)}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-muted-foreground group-open/row:rotate-180"
        />
      </summary>
      <div className="space-y-5 px-4 pb-5 sm:px-5">
        <ProblemBody problem={problem} onOpenImage={onOpenImage} />
        <CopyLinkButton problemId={problem.id} />
      </div>
    </details>
  );
}

/** The admin preview and the storefront share the same reading order. */
export function ProblemBody({
  problem,
  onOpenImage,
}: {
  problem: Problem;
  onOpenImage: (image: ProblemImage) => void;
}) {
  const hasScreenshot = problem.slots?.some((slot) => slot.url);
  return (
    <>
      {problem.description && (
        <p dir="auto" className="text-[15px] leading-loose whitespace-pre-line">
          {problem.description}
        </p>
      )}
      {hasScreenshot ? (
        <ContentGallery images={problem.slots} />
      ) : problem.images.length > 0 ? (
        <div className="mx-auto max-w-sm space-y-2">
          {problem.images.map((image) => (
            <ProblemFigure key={image.src} image={image} onOpen={onOpenImage} />
          ))}
        </div>
      ) : null}
      {problem.cause && (
        <div>
          <h3 className="mb-1 font-bold">{tr("لماذا تحدث؟")}</h3>
          <p
            dir="auto"
            className="text-[15px] leading-loose whitespace-pre-line text-muted-foreground"
          >
            {problem.cause}
          </p>
        </div>
      )}
      <div>
        <h3 className="mb-3 font-bold">{tr("الحل خطوة بخطوة")}</h3>
        <SolutionSteps steps={problem.steps} />
      </div>
      {Boolean(problem.avoid?.length) && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
          <h3 className="mb-2 flex items-center gap-2 font-bold">
            <TriangleAlert className="size-4" aria-hidden />
            {tr("ما لا يجب فعله")}
          </h3>
          <ul className="list-disc space-y-1 ps-5 text-sm leading-loose">
            {problem.avoid?.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {problem.contactAdminWhen && (
        <div className="rounded-xl bg-muted/50 p-4 text-sm leading-loose">
          <h3 className="font-bold">{tr("متى تتواصل معنا")}</h3>
          <p dir="auto">{problem.contactAdminWhen}</p>
          <a
            className="inline-flex min-h-11 items-center font-bold underline underline-offset-4"
            href="/support"
          >
            {tr("تواصل مع الدعم")}
          </a>
        </div>
      )}
      {problem.relatedErrors.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {tr("أكواد مرتبطة:")}
          {problem.relatedErrors.map((code) => (
            <bdi dir="ltr" key={code} className="font-mono text-xs">
              {code}
            </bdi>
          ))}
        </p>
      )}
    </>
  );
}

function CopyLinkButton({ problemId }: { problemId: string }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(problemId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setManual("");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setManual(url);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={copy}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm font-bold"
      >
        <Copy className="size-4" aria-hidden />
        {copied ? tr("تم النسخ") : tr("نسخ الرابط")}
        <span className="sr-only"> {tr("لهذه المشكلة")}</span>
      </button>
      {manual && (
        <input
          aria-label={tr("نسخ الرابط")}
          dir="ltr"
          readOnly
          value={manual}
          onFocus={(e) => e.target.select()}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-border px-3"
        />
      )}
    </div>
  );
}
