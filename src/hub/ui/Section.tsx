import type { ReactNode } from "react";
import { cn } from "@/hub/utils/cn";

/**
 * A hub section.
 *
 * `weight` is the visual-hierarchy control. The page must not present 30
 * sections at equal volume, so each one declares its rank:
 *   - `lead`    — the two or three things a visitor came for (price, Nintendo).
 *   - `primary` — substantial content (gameplay, editions, guides).
 *   - `support` — reference material (storage, languages, patch notes).
 * Weight drives heading size and vertical rhythm only; it never introduces new
 * colours or borders.
 */
export type SectionWeight = "lead" | "primary" | "support";

interface SectionProps {
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  weight?: SectionWeight;
  /** Rendered at the far end of the header row (filters, counts, links). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

const TITLE_SIZE: Record<SectionWeight, string> = {
  lead: "text-xl sm:text-2xl",
  primary: "text-xl sm:text-2xl",
  support: "text-lg sm:text-xl",
};

const SPACING: Record<SectionWeight, string> = {
  lead: "py-6 sm:py-8",
  primary: "py-5 sm:py-6",
  support: "py-4 sm:py-5",
};

export function Section({
  id,
  eyebrow,
  title,
  subtitle,
  weight = "primary",
  action,
  children,
  className,
}: SectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      tabIndex={-1}
      className={cn("scroll-mt-0 outline-none", SPACING[weight], className)}
    >
      <header
        data-reveal="shown"
        className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 sm:mb-5"
      >
        <div className="min-w-0">
          {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
          <h2
            id={`${id}-title`}
            className={cn("font-extrabold leading-snug text-balance", TITLE_SIZE[weight])}
          >
            {title}
          </h2>
          {subtitle && <p className="mt-1 max-w-2xl text-sm leading-relaxed muted">{subtitle}</p>}
        </div>
        {/*
          The action slot holds filter rails that scroll internally. It must be
          allowed to shrink (`min-w-0`), otherwise a long rail pushes the header
          — and therefore the page — wider than the viewport at mid widths.
        */}
        {action && <div className="min-w-0 max-w-full">{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** Hairline divider that fades at both ends instead of cutting the layout. */
export function Seam({ className }: { className?: string }) {
  return <div className={cn("seam", className)} role="presentation" />;
}
