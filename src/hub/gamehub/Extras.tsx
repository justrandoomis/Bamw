import { safeHttpUrl } from "@/lib/content";
import {
  ChevronDown,
  ExternalLink,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Gem,
  ListChecks,
  Map as MapIcon,
  Package,
  Swords,
  Target,
  Trophy,
} from "lucide-react";
import { useHub } from "./hubContext";
import { Section, Seam } from "@/hub/ui/Section";
import { Panel } from "@/hub/ui/Panel";
import { Chip, Reveal, SmartImage } from "@/hub/ui/Bits";
import { useI18n } from "@/hub/i18n";
import { useCurrency } from "@/hub/context/CurrencyContext";
import { formatDate, formatRange } from "@/hub/utils/format";
import { cn } from "@/hub/utils/cn";
import type { Dlc, Guide } from "@/hub/types";

/* -------------------------------------------------------------------------- */
/* DLC                                                                        */
/* -------------------------------------------------------------------------- */

const NECESSITY_TONE: Record<
  NonNullable<Dlc["necessity"]>["verdict"],
  { tone: "good" | "warn" | "default" | "muted"; key: string }
> = {
  essential: { tone: "good", key: "dlc.essential" },
  recommended: { tone: "good", key: "dlc.recommended" },
  optional: { tone: "default", key: "dlc.optionalDlc" },
  skip: { tone: "muted", key: "dlc.skip" },
};

/**
 * DLC list with a straight answer per pack.
 *
 * "Do I need this?" is the question people actually have, so the verdict and
 * its reason are given the same prominence as the price.
 */
export function DlcSection() {
  const { t, intlLocale } = useI18n();
  const { game } = useHub();
  const { formatConverted } = useCurrency();
  const dlc = game.dlc ?? [];
  const editionNames = new Map((game.editions ?? []).map((e) => [e.id, e.name]));

  if (dlc.length === 0) return null;

  return (
    <Section id="dlc" title={t("dlc.title")} subtitle={t("dlc.subtitle")} weight="primary">
      <div className="space-y-3">
        {dlc.map((pack, index) => {
          const verdict = pack.necessity ? NECESSITY_TONE[pack.necessity.verdict] : null;
          return (
            <Reveal key={`${pack.id || pack.name}-${index}`} delay={Math.min(index, 4) * 50}>
              <Panel className="overflow-hidden">
                <div className="flex flex-col gap-5 p-5 sm:flex-row sm:p-6">
                  {pack.coverUrl && (
                    <SmartImage
                      src={pack.coverUrl}
                      alt={pack.name}
                      sizes="(min-width: 640px) 144px, 94vw"
                      wrapperClassName="h-40 w-full shrink-0 rounded-xl sm:h-36 sm:w-36"
                      className="h-full w-full object-contain"
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 dir="auto" className="text-base font-extrabold wrap-anywhere">
                          {pack.name}
                        </h3>
                        {(pack.releaseDate || pack.playTimeHours) && (
                          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs muted">
                            {pack.releaseDate && (
                              <span>{formatDate(pack.releaseDate, intlLocale)}</span>
                            )}
                            {pack.playTimeHours && (
                              <span>
                                {t("dlc.playTime")}:{" "}
                                {formatRange(pack.playTimeHours, t("common.hours"))}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                      {pack.price && (
                        <span className="num text-lg font-extrabold text-good">
                          {formatConverted(pack.price)}
                        </span>
                      )}
                    </div>

                    {pack.description && (
                      <p
                        dir="auto"
                        className="mt-2 whitespace-pre-line text-sm leading-[1.85] text-foreground/85 wrap-anywhere"
                      >
                        {pack.description}
                      </p>
                    )}
                    {pack.contents && pack.contents.length > 0 && (
                      <ul className="mt-3 grid gap-1 text-xs muted sm:grid-cols-2">
                        {pack.contents.map((line, lineIdx) => (
                          <li key={`${line}-${lineIdx}`} className="flex items-start gap-1.5">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-nin-soft" />
                            {line}
                          </li>
                        ))}
                      </ul>
                    )}

                    {pack.includedInEditionIds && pack.includedInEditionIds.length > 0 && (
                      <p className="mt-3 text-[11px] muted">
                        {t("dlc.includedIn")}:{" "}
                        <span className="font-semibold">
                          {pack.includedInEditionIds
                            .map((id) => editionNames.get(id) ?? id)
                            .join(" · ") || ""}
                        </span>
                      </p>
                    )}

                    {pack.necessity && verdict && (
                      <>
                        <Seam className="my-4" />
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                          <span className="shrink-0">
                            <span className="eyebrow">{t("dlc.doINeedIt")}</span>
                            <span className="mt-1 block">
                              <Chip tone={verdict.tone}>{t(verdict.key as never)}</Chip>
                            </span>
                          </span>
                          <p className="text-xs leading-relaxed muted sm:ps-4">
                            {pack.necessity.reason}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </Panel>
            </Reveal>
          );
        })}
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */
/* Guides                                                                     */
/* -------------------------------------------------------------------------- */

const GUIDE_META: Record<Guide["category"], { icon: typeof Compass; key: string }> = {
  beginner: { icon: Compass, key: "guides.beginner" },
  tips: { icon: Flame, key: "guides.tips" },
  builds: { icon: Target, key: "guides.builds" },
  weapons: { icon: Swords, key: "guides.weapons" },
  bosses: { icon: Crosshair, key: "guides.bosses" },
  secrets: { icon: Eye, key: "guides.secrets" },
  collectibles: { icon: Gem, key: "guides.collectibles" },
  walkthrough: { icon: MapIcon, key: "guides.walkthrough" },
  completion: { icon: ListChecks, key: "guides.completion" },
};

// Some imported guides contain only a source URL. Render that as a direct link
// and reserve the inline reader for guides with actual instructions.
function guideLink(body?: string) {
  const value = body?.trim();
  return value && /^https?:\/\/\S+$/i.test(value) ? safeHttpUrl(value) : "";
}

function GuideContent({ guide }: { guide: Guide }) {
  const { t } = useI18n();
  const sections = guide.sections?.filter(
    (section) => section.body?.trim() || section.steps?.length,
  );
  if (!sections?.length) return null;

  const link = (href: string) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold hover:underline"
    >
      {t("guides.openGuide")}
      <span className="sr-only"> {guide.title}</span>
      <ExternalLink className="size-4 shrink-0 text-nin" />
    </a>
  );

  const first = sections[0];
  const href = guideLink(first?.body);
  if (sections.length === 1 && href && !first?.steps?.length && !first?.heading) return link(href);

  return (
    <details className="group mt-1">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-sm font-bold hover:underline [&::-webkit-details-marker]:hidden">
        {t("guides.openGuide")}
        <span className="sr-only"> {guide.title}</span>
        <ChevronDown className="size-4 text-nin group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-s-2 border-border ps-4 text-sm leading-[1.85]">
        {sections.map((section, index) => {
          const href = guideLink(section.body);
          return (
            <div key={index} className="space-y-1">
              {section.heading && (
                <h4 dir="auto" className="font-bold">
                  {section.heading}
                </h4>
              )}
              {href
                ? link(href)
                : section.body && (
                    <p dir="auto" className="whitespace-pre-line">
                      {section.body}
                    </p>
                  )}
              {!!section.steps?.length && (
                <ol className="list-decimal space-y-1 ps-5 marker:font-bold">
                  {section.steps.map((step, i) => (
                    <li key={i}>
                      <bdi>{step}</bdi>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

export function GuidesSection() {
  const { t, intlLocale } = useI18n();
  const { game, imagesById } = useHub();
  const guides = game.guides ?? [];
  if (!guides.length) return null;
  const featured = guides.find((guide) => guide.category === "beginner");
  const ordered = featured ? [featured, ...guides.filter((guide) => guide !== featured)] : guides;

  return (
    <Section id="guides" title={t("guides.title")} subtitle={t("guides.subtitle")} weight="primary">
      <Reveal>
        <Panel className="divide-y divide-border/70 px-4 sm:px-6">
          {ordered.map((guide, index) => {
            const Icon = guideCategoryIcon(guide.category);
            const image = guide.heroImageId ? imagesById.get(guide.heroImageId) : undefined;
            return (
              <article
                key={`${guide.slug}-${index}`}
                className="flex flex-col gap-4 py-5 sm:flex-row sm:items-start sm:gap-6"
              >
                {image?.url && (
                  <SmartImage
                    src={image.url}
                    alt={image.alt ?? guide.title}
                    sizes="(min-width: 640px) 192px, 95vw"
                    wrapperClassName="aspect-video w-full shrink-0 rounded-xl sm:w-48"
                    className="size-full object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Icon className="size-4 shrink-0 text-nin" />
                      {guideCategoryLabel(guide.category, t)}
                    </span>
                    {guide.readingTime != null && (
                      <span>{t("guides.readingTime", { minutes: guide.readingTime })}</span>
                    )}
                    {guide.updatedAt && <span>{formatDate(guide.updatedAt, intlLocale)}</span>}
                    {guide.spoilerLevel && guide.spoilerLevel !== "none" && (
                      <Chip tone="warn">
                        {t(
                          guide.spoilerLevel === "heavy"
                            ? "guides.spoilerHeavy"
                            : "guides.spoilerLight",
                        )}
                      </Chip>
                    )}
                  </div>
                  <h3 dir="auto" className="mt-2 text-base font-extrabold leading-relaxed">
                    {guide.title}
                  </h3>
                  {guide.summary && (
                    <p dir="auto" className="mt-1 text-sm leading-[1.85] text-foreground/85">
                      {guide.summary}
                    </p>
                  )}
                  <GuideContent guide={guide} />
                </div>
              </article>
            );
          })}
        </Panel>
      </Reveal>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */
/* Completion                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Completion, not trophies.
 *
 * Nintendo systems have no platform achievement layer, so inventing a trophy
 * list would be fiction. This shows what the game itself tracks.
 */
export function CompletionSection() {
  const { t } = useI18n();
  const { game } = useHub();
  const completion = game.completion;

  if (!completion) return null;

  const durations = [
    { label: t("completion.mainStory"), range: completion.mainStoryHours },
    { label: t("completion.mainPlusExtras"), range: completion.mainPlusExtrasHours },
    { label: t("completion.hundredPercent"), range: completion.hundredPercentHours },
  ].filter((d) => d.range);

  const hasTrackables =
    (completion.collectibles?.length ?? 0) > 0 ||
    (completion.challenges?.length ?? 0) > 0 ||
    completion.inGameAchievements?.supported;

  if (durations.length === 0 && !hasTrackables) return null;

  return (
    <Section
      id="completion"
      title={t("completion.title")}
      subtitle={t("completion.subtitle")}
      weight="support"
    >
      <Reveal>
        <div
          className={cn("grid gap-3", durations.length > 0 && hasTrackables && "lg:grid-cols-2")}
        >
          {durations.length > 0 && (
            <Panel className="p-5 sm:p-6">
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
                {durations.map((duration) => (
                  <div
                    key={duration.label}
                    className="flex items-baseline justify-between gap-2 sm:flex-col"
                  >
                    <dt className="text-sm text-muted-foreground">{duration.label}</dt>
                    <dd className="text-base font-extrabold tabular-nums sm:text-lg">
                      <bdi>{formatRange(duration.range, t("common.hours"))}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
          )}

          {hasTrackables && (
            <Panel className="p-5 sm:p-6">
              <div className="flex flex-wrap gap-2">
                {completion.collectibles?.map((item, itemIdx) => (
                  <Chip key={`${item.label}-${itemIdx}`} icon={Gem}>
                    {item.label} · <b>{item.total}</b>
                  </Chip>
                ))}
                {completion.challenges?.map((item, itemIdx) => (
                  <Chip key={`${item.label}-${itemIdx}`} icon={Target}>
                    {item.label}
                    {item.total != null && (
                      <>
                        {" · "}
                        <b>{item.total}</b>
                      </>
                    )}
                  </Chip>
                ))}
                {completion.inGameAchievements?.supported && (
                  <Chip icon={Trophy} tone="warn">
                    {t("completion.inGameAchievements")}
                    {completion.inGameAchievements.total != null && (
                      <>
                        {" · "}
                        <b>{completion.inGameAchievements.total}</b>
                      </>
                    )}
                  </Chip>
                )}
              </div>
              <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed muted">
                <Package className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {completion.inGameAchievements?.note ?? t("completion.noAchievementSystem")}
              </p>
            </Panel>
          )}
        </div>
      </Reveal>
    </Section>
  );
}

function guideCategoryLabel(
  category: Guide["category"],
  t: ReturnType<typeof useI18n>["t"],
): string {
  return t(GUIDE_META[category].key as never);
}

function guideCategoryIcon(category: Guide["category"]) {
  return GUIDE_META[category].icon;
}
