import type { SolutionStep } from "@/lib/problems/types";
import { ContentGallery } from "@/components/content/ContentGallery";
import { tr } from "@/i18n";

export function SolutionSteps({ steps }: { steps: SolutionStep[] }) {
  return (
    <ol className="list-none space-y-4 p-0">
      {steps.map((step, index) => (
        <li key={index} className="flex gap-3">
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold"
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <h4 dir="auto" className="pt-0.5 text-[15px] leading-loose font-bold">
              {step.title}
            </h4>
            {step.detail && (
              <p
                dir="auto"
                className="text-[15px] leading-loose whitespace-pre-line text-muted-foreground"
              >
                {step.detail}
              </p>
            )}
            <ContentGallery images={step.slots} />
            {step.hint && (
              <p className="mt-2 border-s-2 border-border ps-3 text-sm leading-relaxed text-muted-foreground">
                <span className="font-bold">{tr("ملاحظة:")} </span>
                {step.hint}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
