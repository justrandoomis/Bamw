import { useState } from "react";
import { ChevronDown, ExternalLink, Maximize2, Play } from "lucide-react";
import { useHub } from "./hubContext";
import { Section } from "@/hub/ui/Section";
import { Reveal, Segmented, SmartImage } from "@/hub/ui/Bits";
import { useI18n } from "@/hub/i18n";
import { formatDuration, formatDate } from "@/hub/utils/format";
import { cn } from "@/hub/utils/cn";
import type { ImageCategory, VideoKind } from "@/hub/types";
import { VideoPoster } from "./VideoPoster";
import { videoSource } from "./videoSource";

const VIDEO_LABEL_KEY: Record<VideoKind, string> = {
  trailer: "media.trailer",
  "launch-trailer": "media.launchTrailer",
  announcement: "media.announcement",
  gameplay: "media.gameplayVideo",
  direct: "media.direct",
  review: "media.review",
  tips: "media.tips",
  walkthrough: "media.walkthrough",
};

const CATEGORY_LABEL_KEY: Record<ImageCategory, string> = {
  screenshot: "media.categoryScreenshot",
  gameplay: "media.categoryGameplay",
  characters: "media.categoryCharacters",
  world: "media.categoryWorld",
  combat: "media.categoryCombat",
  ui: "media.categoryUi",
  art: "media.categoryArt",
};

/** "Watch the game" — videos grouped by kind, played inline in a modal. */
export function VideosSection() {
  const { t, intlLocale } = useI18n();
  const { game, openVideo } = useHub();
  const videos = game.videos ?? [];
  const [kind, setKind] = useState<VideoKind | "all">("all");

  const kinds = [...new Set(videos.map((v) => v.kind))];
  if (videos.length === 0) return null;

  const visible = kind === "all" ? videos : videos.filter((v) => v.kind === kind);
  const [lead, ...rest] = visible;
  const external = lead && videoSource(lead).type === "link";

  return (
    <Section
      id="videos"
      title={t("media.title")}
      weight="support"
      className="min-w-0 sm:[&>header]:min-h-10"
      action={
        kinds.length > 1 ? (
          <Segmented<VideoKind | "all">
            size="sm"
            value={kind}
            onChange={setKind}
            ariaLabel={t("media.title")}
            options={[
              { id: "all" as const, label: t("common.all"), count: videos.length },
              ...kinds.map((k) => ({ id: k, label: t(VIDEO_LABEL_KEY[k] as never) })),
            ]}
          />
        ) : undefined
      }
    >
      <Reveal>
        <div
          className={cn(
            "grid min-w-0 items-start gap-3",
            rest.length ? "lg:grid-cols-[1.8fr_1fr]" : "mx-auto max-w-4xl",
          )}
        >
          {lead && (
            <button
              type="button"
              onClick={() => openVideo(lead)}
              aria-label={`${external ? t("media.openLink") : t("media.play")} · ${lead.title}`}
              className="group relative aspect-video w-full overflow-hidden rounded-2xl bg-black text-start text-white shadow-md"
            >
              <VideoPoster key={lead.embedUrl} video={lead} />
              <span className="absolute inset-0 bg-linear-to-t from-black/85 via-black/10 to-transparent" />
              <span className="absolute inset-0 m-auto grid size-12 place-items-center rounded-full bg-[var(--brand-red)] text-white shadow-lg motion-safe:transition-transform motion-safe:group-hover:scale-110 sm:size-16">
                {external ? (
                  <ExternalLink className="size-5" />
                ) : (
                  <Play className="ms-0.5 size-5 fill-current sm:size-6" />
                )}
              </span>
              <span className="absolute inset-x-0 bottom-0 p-3 sm:p-5">
                <span dir="auto" className="block truncate text-sm font-extrabold sm:text-lg">
                  {lead.title}
                </span>
                <span className="block truncate text-xs text-white/85">
                  {[
                    external ? t("media.openLink") : lead.channel,
                    formatDate(lead.publishedAt, intlLocale),
                    formatDuration(lead.duration),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </button>
          )}
          {rest.length > 0 && (
            <div
              className={cn(
                "flex min-w-0 gap-3 overflow-x-auto pb-2",
                "lg:max-h-72 lg:flex-col lg:overflow-y-auto",
              )}
            >
              {rest.map((video) => (
                <button
                  type="button"
                  key={video.id}
                  onClick={() => openVideo(video)}
                  className={cn(
                    "flex w-56 shrink-0 items-center gap-3 rounded-xl p-1 text-start transition-colors hover:bg-muted",
                    "lg:w-full",
                  )}
                >
                  <span className="relative grid aspect-video w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-black text-white">
                    <VideoPoster key={video.embedUrl} video={video} compact />
                    <span className="relative grid size-7 place-items-center rounded-full bg-black/60">
                      <Play className="size-3 fill-current" />
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span dir="auto" className="line-clamp-2 text-sm font-bold">
                      {video.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[t(VIDEO_LABEL_KEY[video.kind] as never), formatDuration(video.duration)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Reveal>
    </Section>
  );
}

/** Screenshot gallery with category filtering; clicking opens the lightbox. */
export function GallerySection() {
  const { t } = useI18n();
  const { game, openLightbox } = useHub();
  const images = game.images ?? [];
  const [category, setCategory] = useState<ImageCategory | "all">("all");
  const [expanded, setExpanded] = useState(false);

  const categories = [...new Set(images.flatMap((i) => (i.category ? [i.category] : [])))];

  if (images.length === 0) return null;

  const visible = category === "all" ? images : images.filter((i) => i.category === category);
  const limit = 6;
  const tiles = expanded ? visible : visible.slice(0, limit);

  return (
    <Section
      id="gallery"
      className="min-w-0 sm:[&>header]:min-h-10"
      title={t("media.gallery")}
      weight="support"
      action={
        categories.length > 1 ? (
          <Segmented<ImageCategory | "all">
            size="sm"
            value={category}
            onChange={(next) => {
              setCategory(next);
              setExpanded(false);
            }}
            ariaLabel={t("media.gallery")}
            options={[
              { id: "all" as const, label: t("media.categoryAll"), count: images.length },
              ...categories.map((c) => ({ id: c, label: t(CATEGORY_LABEL_KEY[c] as never) })),
            ]}
          />
        ) : undefined
      }
    >
      <Reveal>
        <div
          className={cn(
            "grid gap-2 sm:gap-3",
            tiles.length === 1 ? "mx-auto max-w-3xl" : "grid-cols-2",
            tiles.length > 2 && "sm:grid-cols-3",
          )}
        >
          {tiles.map((image, index) => (
            <button
              type="button"
              key={image.id}
              onClick={() =>
                category === "all" ? openLightbox(image.id) : openLightbox(image.id, visible)
              }
              aria-label={`${t("media.gallery")} ${index + 1} · ${image.alt}`}
              className="group relative aspect-video w-full overflow-hidden rounded-xl bg-muted shadow-sm"
            >
              <SmartImage
                src={image.url}
                alt={image.alt}
                sizes={
                  tiles.length === 1
                    ? "(min-width: 768px) 768px, 100vw"
                    : "(min-width: 1024px) 288px, (min-width: 640px) 33vw, 50vw"
                }
                wrapperClassName="size-full"
                className={cn(
                  "size-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105",
                  image.width &&
                    image.height &&
                    Math.abs(image.width / image.height - 16 / 9) > 0.25
                    ? "object-contain"
                    : "object-cover",
                )}
              />
              <span className="absolute bottom-2 end-2 grid size-8 place-items-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                <Maximize2 className="size-4" />
              </span>
            </button>
          ))}
        </div>
        {visible.length > limit && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="mx-auto mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--clay-rim)] bg-card px-5 text-sm font-bold shadow-sm"
          >
            {expanded ? t("common.showLess") : t("media.seeAll", { count: visible.length })}
            <ChevronDown className={cn("size-4", expanded && "rotate-180")} />
          </button>
        )}
      </Reveal>
    </Section>
  );
}
