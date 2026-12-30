import { useId, useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useHub } from "./hubContext";
import { Section } from "@/hub/ui/Section";
import { Panel } from "@/hub/ui/Panel";
import { Chip, Reveal, SmartImage } from "@/hub/ui/Bits";
import { useI18n } from "@/hub/i18n";
import { gamePath } from "@/hub/utils/seo";
import { catalogueGenre } from "@/hub/utils/catalogueLabels";
import { cn } from "@/hub/utils/cn";

/*
  "About the game" + "Is this game for you?".
*/

export function GlanceSection() {
  const { t, intlLocale } = useI18n();
  const { game } = useHub();
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const description = game.description?.trim();
  if (!description) return null;
  const paragraphs = description.split(/\n\s*\n/);
  const long = description.length > 420 || paragraphs.length > 2;
  // Keep the full genre list and the two studio roles distinct. The quick
  // facts above the tabs already show the platform, player count and size.
  const credits = [
    { label: t("hero.developer"), value: game.developer?.name },
    { label: t("hero.publisher"), value: game.publisher?.name },
    {
      label: t("glance.genre"),
      value: game.genres?.map((name) => catalogueGenre(name, intlLocale)).join(" · "),
    },
  ].filter((item) => item.value?.trim());

  return (
    <Section id="overview" title={t("glance.about")} weight="primary">
      <Reveal>
        <Panel
          className={cn(
            "grid min-w-0 items-start gap-5 p-4 sm:p-6",
            credits.length > 0 && "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8",
          )}
        >
          <div className="min-w-0">
            <div
              id={detailsId}
              className={cn(
                "space-y-3 text-[15px] leading-[1.9] text-foreground/90",
                long && !expanded && "line-clamp-6",
              )}
            >
              {paragraphs.map((paragraph, index) => (
                <p key={index} dir="auto" className="whitespace-pre-line wrap-anywhere">
                  {paragraph}
                </p>
              ))}
            </div>
            {long && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setExpanded((value) => !value)}
                className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-bold text-foreground hover:underline"
              >
                {expanded ? t("common.showLess") : t("common.readMore")}
                <ChevronDown
                  aria-hidden
                  className={cn("size-4 text-nin", expanded && "rotate-180")}
                />
              </button>
            )}
          </div>
          {credits.length > 0 && (
            <dl className="grid min-w-0 gap-3 border-t border-border/70 pt-4 sm:grid-cols-3 lg:grid-cols-1 lg:border-s lg:border-t-0 lg:ps-6 lg:pt-0">
              {credits.map(({ label, value }) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 text-sm font-bold leading-relaxed wrap-anywhere">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * "Is this game for you?"
 *
 * Recommendation reasons are always shown. A similar game with no stated reason
 * is not a recommendation, it is a guess, so those are filtered out.
 */
export function FitSection() {
  const { t } = useI18n();
  const { game } = useHub();

  const tags = game.audienceTags ?? [];
  const picks = (game.similar ?? []).filter((s) => s.reasons.length > 0).slice(0, 4);

  if (tags.length === 0 && picks.length === 0) return null;

  return (
    <Section id="fit" title={t("fit.title")} subtitle={t("fit.subtitle")} weight="primary">
      <div
        className={cn(
          "grid grid-cols-1 gap-4",
          tags.length > 0 && picks.length > 0 && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]",
        )}
      >
        {tags.length > 0 && (
          <Reveal>
            <Panel className="h-full p-5 sm:p-6">
              <p className="eyebrow mb-4">{t("fit.tags")}</p>
              <div className="flex flex-wrap gap-2">
                {tags.map((tag, index) => (
                  <Chip
                    key={`${tag.id || tag.label}-${index}`}
                    tone={tag.positive ? "good" : "default"}
                  >
                    {tag.label}
                  </Chip>
                ))}
              </div>
            </Panel>
          </Reveal>
        )}

        {picks.length > 0 && (
          <Reveal delay={80}>
            <Panel className="h-full p-5 sm:p-6">
              <p className="eyebrow mb-4 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-warn" />
                {t("fit.perfectIf")}
              </p>
              <ul
                className={cn(
                  "grid grid-cols-1 gap-2",
                  tags.length === 0 && picks.length > 1 && "md:grid-cols-2",
                )}
              >
                {picks.map((pick, index) => (
                  <li key={`${pick.slug || pick.title}-${index}`} className="min-w-0">
                    <Link
                      to={gamePath(pick.slug)}
                      className="group flex items-center gap-2 rounded-xl py-2 transition-colors hover:bg-muted/60 sm:gap-3 sm:px-2"
                    >
                      {pick.coverUrl && (
                        <SmartImage
                          src={pick.coverUrl}
                          sizes="44px"
                          alt=""
                          wrapperClassName="h-14 w-11 shrink-0 rounded-md"
                          className="h-full w-full object-contain"
                        />
                      )}
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        <span className="block text-sm font-bold leading-snug transition-colors group-hover:text-nin-soft">
                          <bdi>{pick.title}</bdi>
                        </span>
                        <span className="line-clamp-2 text-xs leading-relaxed muted">
                          <bdi>{pick.reasons[0]?.text}</bdi>
                        </span>
                      </span>
                      {pick.matchScore != null && (
                        <span
                          dir="ltr"
                          className="shrink-0 text-[11px] font-extrabold whitespace-nowrap text-good tabular-nums"
                        >
                          {Math.round(pick.matchScore * 100)}%
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          </Reveal>
        )}
      </div>
    </Section>
  );
}
