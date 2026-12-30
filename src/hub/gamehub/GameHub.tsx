import { useEffect, useMemo } from "react";
import type { Game } from "@/hub/types";
import { HubShell } from "./HubShell";
import { Hero } from "./Hero";
import { HubNav, StickyBuyBar, type NavItem } from "./Chrome";
import { GlanceSection, FitSection } from "./Overview";
import { PricesSection } from "./Prices";
import {
  LanguagesSection,
  MultiplayerSection,
  NintendoSection,
  PerformanceSection,
  StorageSection,
  Switch2Section,
  SourcesSection,
} from "./Nintendo";
import {
  hasNintendoDetails,
  hasStorageDetails,
  hasSwitch2Details,
  hasMultiplayerDetails,
} from "./nintendoVisibility";
import { EditionsSection } from "./Editions";
import { FeaturesSection, GameplaySection, StorySection } from "./Narrative";
import { GallerySection, VideosSection } from "./Media";
import { CompletionSection, DlcSection, GuidesSection } from "./Extras";
import { CommunitySection, ReviewsSection, VerdictSection } from "./Social";
import { SeriesSection, SetupSection, SimilarGamesSection, StudioSection } from "./Discovery";
import { PatchNotesSection, SoundtrackSection, TimelineSection } from "./History";
import { FaqSection, FinalCta, PurchaseSection } from "./Closing";
import { useI18n } from "@/hub/i18n";
import {
  applySeo,
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildProductJsonLd,
  buildVideoJsonLd,
  gamePath,
} from "@/hub/utils/seo";

/**
 * The game hub.
 *
 * The hero carries the purchase — the ways to buy and the one button — so the
 * page below it follows the questions a buyer asks next, in order: what the
 * game is, how it runs on their Switch, which edition and add-ons, what
 * players and we think of it, what to know before paying, its history, and
 * what to play next. Every section returns `null` when its data is absent, so
 * a sparse record shortens the page instead of filling it with empty panels.
 */
export function GameHub({
  game,
  onNavigateGuide,
}: {
  game: Game;
  onNavigateGuide?: ((slug: string) => void) | undefined;
}) {
  const { t, ogLocale } = useI18n();

  const navItems = useMemo(() => buildNavItems(game, t), [game, t]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [game.slug]);

  useEffect(() => {
    const title = [game.title, game.subtitle].filter(Boolean).join(": ");
    applySeo({
      title: `${title} — ${t("common.brand")}`,
      description:
        game.tagline ??
        game.description?.slice(0, 155) ??
        `${title}: prices, editions, guides and reviews.`,
      canonicalPath: gamePath(game.slug),
      ...((game.keyArtUrl ?? game.coverUrl)
        ? { imageUrl: (game.keyArtUrl ?? game.coverUrl) as string }
        : {}),
      type: "product",
      locale: ogLocale,
      jsonLd: [
        buildProductJsonLd(game),
        buildFaqJsonLd(game),
        buildBreadcrumbJsonLd([
          { name: t("nav.home"), path: "/" },
          { name: t("nav.games"), path: "/games" },
          { name: game.title, path: gamePath(game.slug) },
        ]),
        ...buildVideoJsonLd(game),
      ].filter(Boolean) as object[],
    });
  }, [game, t, ogLocale]);

  return (
    <HubShell key={game.id} game={game} onNavigateGuide={onNavigateGuide}>
      <article>
        <Hero />
        <div className="mx-auto max-w-6xl px-4 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-6">
          {navItems.length > 0 && <HubNav items={navItems} />}
          <div className="min-w-0 lg:col-start-2">
            <GlanceSection />
            <VideosSection />
            <GallerySection />
            <GameplaySection />
            <StorySection />
            <FeaturesSection />
            <FitSection />

            <NintendoSection />
            <Switch2Section />
            <PerformanceSection />
            <StorageSection />
            <LanguagesSection />
            <MultiplayerSection />

            <EditionsSection />
            <DlcSection />
            <GuidesSection />
            <CompletionSection />
            <VerdictSection />
            <ReviewsSection />
            <CommunitySection />
            {hasPriceIntelligence(game) && <PricesSection />}
            <FaqSection />
            <PurchaseSection />

            <TimelineSection />
            <PatchNotesSection />
            <SoundtrackSection />
            <StudioSection />
            <SeriesSection />
            <SimilarGamesSection />
            <SetupSection />
            <FinalCta />
            <SourcesSection />
          </div>
        </div>

        <StickyBuyBar />
      </article>
    </HubShell>
  );
}

function buildNavItems(game: Game, t: ReturnType<typeof useI18n>["t"]): NavItem[] {
  const items: NavItem[] = [];
  const c = game.completion;
  const p = game.purchase;
  const ost = game.soundtrack;
  const explore = t("nav.explore");
  if (game.description?.trim())
    items.push({ id: "overview", label: t("nav.overview"), group: explore });
  if (game.videos?.length) items.push({ id: "videos", label: t("media.title"), group: explore });
  if (game.images?.length) items.push({ id: "gallery", label: t("media.gallery"), group: explore });
  if (game.gameplayPillars?.length)
    items.push({ id: "gameplay", label: t("gameplay.title"), group: explore });
  if (game.story?.length) items.push({ id: "story", label: t("story.title"), group: explore });
  if (game.features?.length)
    items.push({ id: "features", label: t("gameplay.features"), group: explore });
  if (game.audienceTags?.length || game.similar?.some((s) => s.reasons.length))
    items.push({ id: "fit", label: t("fit.title"), group: explore });

  const device = t("nav.device");
  if (hasNintendoDetails(game))
    items.push({ id: "nintendo", label: t("nav.nintendo"), group: device });
  if (hasSwitch2Details(game))
    items.push({ id: "switch2", label: t("nintendo.switch2Enhanced"), group: device });
  if (game.performance?.length)
    items.push({ id: "performance", label: t("performance.title"), group: device });
  if (hasStorageDetails(game))
    items.push({ id: "storage", label: t("storage.title"), group: device });
  if (game.languages?.length)
    items.push({ id: "languages", label: t("languages.title"), group: device });
  if (hasMultiplayerDetails(game))
    items.push({ id: "multiplayer", label: t("multiplayer.title"), group: device });

  const more = t("nav.more");
  if (game.editions?.length) items.push({ id: "editions", label: t("nav.editions"), group: more });
  if (game.dlc?.length) items.push({ id: "dlc", label: t("nav.dlc"), group: more });
  if (game.guides?.length) items.push({ id: "guides", label: t("nav.guides"), group: more });
  if (
    c?.mainStoryHours ||
    c?.mainPlusExtrasHours ||
    c?.hundredPercentHours ||
    c?.collectibles?.length ||
    c?.challenges?.length ||
    c?.inGameAchievements?.supported
  )
    items.push({ id: "completion", label: t("completion.title"), group: more });
  if (game.verdict) items.push({ id: "verdict", label: t("verdict.title"), group: more });
  if (game.reviewSummary || game.reviews?.length)
    items.push({ id: "reviews", label: t("nav.reviews"), group: more });
  if (game.community?.length)
    items.push({ id: "community", label: t("nav.community"), group: more });
  if (hasPriceIntelligence(game)) items.push({ id: "prices", label: t("nav.prices"), group: more });
  if (game.faq?.some((f) => f.question.trim() && f.answer.trim()))
    items.push({ id: "faq", label: t("faq.title"), group: more });
  if (
    p?.steps?.length ||
    p?.supportedRegions?.length ||
    p?.deliveryTime ||
    p?.accountRegionRequirement ||
    p?.warnings?.length ||
    p?.notes?.length
  )
    items.push({ id: "purchase", label: t("purchase.title"), group: more });

  const reference = t("nav.reference");
  if (game.timeline?.length)
    items.push({ id: "timeline", label: t("timeline.title"), group: reference });
  if (game.patchNotes?.length)
    items.push({ id: "patches", label: t("patches.title"), group: reference });
  if (ost?.composer || ost?.mainTheme || ost?.links?.length)
    items.push({ id: "soundtrack", label: t("soundtrack.title"), group: reference });
  if (game.developer || game.publisher)
    items.push({ id: "studio", label: t("nav.studio"), group: reference });
  if ((game.series?.entries.length ?? 0) >= 2)
    items.push({ id: "series", label: t("series.title"), group: reference });
  if (game.similar?.length)
    items.push({ id: "similar", label: t("similar.title"), group: reference });
  if (game.accessories?.length)
    items.push({ id: "setup", label: t("setup.title"), group: reference });
  if (game.dataSources?.length)
    items.push({ id: "sources", label: t("sources.title"), group: reference });
  return items;
}

/**
 * Whether the price comparison has anything the hero does not already say:
 * a price history to chart, or a store other than this one to compare with.
 * The shop's own ways to buy are listed in the hero's purchase card.
 */
function hasPriceIntelligence(game: Game): boolean {
  return (
    Boolean(game.priceHistory?.length) || (game.offers ?? []).some((offer) => !offer.firstParty)
  );
}
