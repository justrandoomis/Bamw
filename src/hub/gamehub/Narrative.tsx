import { useState } from "react";
import { Check, Eye, EyeOff, Play } from "lucide-react";
import { useHub } from "./hubContext";
import { Section } from "@/hub/ui/Section";
import { Panel } from "@/hub/ui/Panel";
import { Chip, Reveal, SmartImage } from "@/hub/ui/Bits";
import { useI18n } from "@/hub/i18n";
import { cn } from "@/hub/utils/cn";
import { isUsableImageUrl } from "@/lib/nintendoImages";

// Older product records reference chapter art directly, newer ones use the gallery ID.
function ChapterArt({ imageId, title }: { imageId: string; title: string }) {
  const { imagesById } = useHub();
  const image = imagesById.get(imageId);
  const src = image?.url ?? imageId;
  if (!isUsableImageUrl(src)) return null;
  return (
    <SmartImage
      src={src}
      alt={image?.alt ?? title}
      sizes="(min-width: 768px) 340px, 95vw"
      wrapperClassName="aspect-video w-full shrink-0 rounded-xl md:w-1/3"
      className="size-full object-cover"
    />
  );
}

export function StorySection() {
  const { t } = useI18n();
  const { game } = useHub();
  const sections = game.story ?? [];
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  if (!sections.length) return null;

  const toggle = (id: string) =>
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Section id="story" title={t("story.title")} subtitle={t("story.subtitle")} weight="primary">
      <Reveal>
        <Panel className="divide-y divide-border/70 px-4 sm:px-6">
          {sections.map((section, index) => {
            const key = `${game.slug}-${section.id}-${index}`;
            const hidden = section.spoiler && !revealed.has(key);
            return (
              <article
                key={key}
                className="flex flex-col gap-4 py-5 md:flex-row md:items-center md:gap-6"
              >
                {/* Keep spoiler artwork and prose out of the DOM until requested. */}
                {!hidden && section.imageId && (
                  <ChapterArt imageId={section.imageId} title={section.title} />
                )}
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {section.title && (
                      <h3 dir="auto" className="text-base font-extrabold leading-relaxed">
                        {section.title}
                      </h3>
                    )}
                    {section.spoiler && (
                      <>
                        <Chip tone="warn" icon={EyeOff}>
                          {t("story.spoiler")}
                        </Chip>
                        <button
                          type="button"
                          aria-expanded={!hidden}
                          onClick={() => toggle(key)}
                          className="ms-auto inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold hover:underline"
                        >
                          {hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                          {hidden ? t("story.reveal") : t("story.hide")}
                        </button>
                      </>
                    )}
                  </div>
                  {!hidden && (
                    <p
                      dir="auto"
                      className="mt-1 whitespace-pre-line text-sm leading-[1.9] text-foreground/85"
                    >
                      {section.body}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </Panel>
      </Reveal>
    </Section>
  );
}

export function GameplaySection() {
  const { t } = useI18n();
  const { game, videosById, openVideo } = useHub();
  const pillars = game.gameplayPillars ?? [];

  if (!pillars.length) return null;

  return (
    <Section
      id="gameplay"
      title={t("gameplay.title")}
      subtitle={t("gameplay.subtitle")}
      weight="primary"
    >
      <Reveal>
        <Panel className="px-4 sm:px-6">
          <ul
            className={cn(
              "grid gap-x-8 divide-y divide-border/70",
              !pillars.some((pillar) => pillar.imageId) &&
                pillars.length > 1 &&
                "md:grid-cols-2 md:divide-y-0 md:[&>li:nth-child(n+3)]:border-t md:[&>li:last-child:nth-child(odd)]:col-span-2",
            )}
          >
            {pillars.map((pillar, index) => {
              const video = pillar.videoId ? videosById.get(pillar.videoId) : undefined;
              return (
                <li
                  key={`${pillar.id}-${index}`}
                  className="flex min-w-0 flex-col gap-4 border-border/70 py-5 md:flex-row md:items-center md:gap-6"
                >
                  {pillar.imageId && <ChapterArt imageId={pillar.imageId} title={pillar.title} />}
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <h3 className="flex items-center gap-2 text-base font-extrabold">
                      <span aria-hidden className="h-4 w-1 shrink-0 rounded bg-nin" />
                      <bdi>{pillar.title}</bdi>
                    </h3>
                    <p
                      dir="auto"
                      className="mt-1.5 whitespace-pre-line text-sm leading-[1.85] text-foreground/85"
                    >
                      {pillar.description}
                    </p>
                    {video && (
                      <button
                        type="button"
                        onClick={() => openVideo(video)}
                        className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg text-start text-sm font-bold hover:underline"
                      >
                        <Play className="size-4 shrink-0 fill-current text-nin" />
                        <bdi>{video.title}</bdi>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </Reveal>
    </Section>
  );
}

export function FeaturesSection() {
  const { t } = useI18n();
  const { game } = useHub();
  const features = game.features ?? [];
  if (!features.length) return null;

  return (
    <Section id="features" title={t("gameplay.features")} weight="support">
      <Reveal>
        <Panel className="p-4 sm:p-6">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-3">
            {features.map((feature, index) => (
              <li
                key={`${feature.id || feature.label}-${index}`}
                className="flex items-start gap-2.5 text-sm font-semibold leading-relaxed wrap-anywhere"
              >
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-good" />
                <bdi>{feature.label}</bdi>
              </li>
            ))}
          </ul>
        </Panel>
      </Reveal>
    </Section>
  );
}
