import { useEffect, useMemo } from "react";
import type { Game } from "@/hub/types";
import { HubShell } from "./HubShell";
import { Hero } from "./Hero";
import { HubNav, StickyBuyBar, type NavItem } from "./Chrome";
import { hasOverviewFacts, GlanceSection, FitSection } from "./Overview";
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
import { EditionsSection } from "./Editions";
import { FeaturesSection, GameplaySection, StorySection } from "./Narrative";
import { GallerySection, VideosSection } from "./Media";
import { CompletionSection, DlcSection, GuidesSection } from "./Extras";
import { CommunitySection, ReviewsSection, VerdictSection } from "./Social";
import { SeriesSection, SetupSection, SimilarGamesSection, StudioSection } from "./Discovery";
import { PatchNotesSection, SoundtrackSection, TimelineSection } from "./History";
import { DataSourcesNote, FaqSection, FinalCta, PurchaseSection } from "./Closing";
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
    <HubShell game={game} onNavigateGuide={onNavigateGuide}>
      <article>
        <Hero />
        <HubNav items={navItems} />

        {/*
          The sections come in groups, and each group is laid out and painted
          only when it nears the screen (`content-visibility: auto`). The page
          is drawn on the server in full — thirty sections, most of its 150 KB
          of markup — and every full layout of it (when the HTML lands, again
          when the stylesheet and the Cairo font arrive) cost 50–65 ms on a
          desktop, several times that on a phone, all before the first screen
          could paint or answer a tap. The first screen is the hero above; the
          groups below wait their turn. Each group keeps its own side padding
          so a rail that bleeds to the screen edge is not clipped, and the
          sections are spaced by padding, so nothing moves. `auto` in the
          intrinsic size remembers a group's real height once it has been seen.
        */}
        <div className={DEFERRED_GROUP}>
          {/* 1 — What the game is: about, pictures, how it plays. */}
          <GlanceSection />
          <VideosSection />
          <GallerySection />
          <GameplaySection />
          <StorySection />
          <FeaturesSection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/* 2 — On your Switch: compatibility, performance and the facts. */}
          <NintendoSection />
          <Switch2Section />
          <PerformanceSection />
          <StorageSection />
          <LanguagesSection />
          <MultiplayerSection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/* 3 — Editions, add-ons and help. */}
          <EditionsSection />
          <DlcSection />
          <GuidesSection />
          <CompletionSection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/* 4 — What we and the players think. */}
          <VerdictSection />
          <ReviewsSection />
          <CommunitySection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/*
            5 — Before you buy. The shop's own ways to buy are in the hero
            now; the comparison table only earns a place when there is a price
            history or another store to compare against.
          */}
          {hasPriceIntelligence(game) ? <PricesSection /> : null}
          <FaqSection />
          <PurchaseSection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/* 6 — After launch. */}
          <TimelineSection />
          <PatchNotesSection />
          <SoundtrackSection />
        </div>

        <div className={DEFERRED_GROUP}>
          {/* 7 — What to play next. */}
          <FitSection />
          <SimilarGamesSection />
          <SeriesSection />
          <StudioSection />
          <SetupSection />

          <FinalCta />
          <SourcesSection />
        </div>

        <StickyBuyBar />
      </article>
    </HubShell>
  );
}

/** A group of sections laid out only when it nears the screen (see the page above). */
const DEFERRED_GROUP =
  "mx-auto max-w-6xl px-4 lg:px-6 [content-visibility:auto] [contain-intrinsic-size:auto_900px]";

/**
 * Nav entries for sections that will actually render.
 *
 * Each entry names its own condition, so a section hidden for lack of data
 * never leaves behind a link that scrolls nowhere.
 */
function buildNavItems(game: Game, t: ReturnType<typeof useI18n>["t"]): NavItem[] {
  const candidates: Array<[boolean, NavItem]> = [
    /*
      `hasOverviewFacts`, not `true`: the section drops itself when the game has
      no facts to show, and a chip that scrolls to a section that is not there
      is the exact failure this list promises cannot happen.
    */
    [hasOverviewFacts(game), { id: "overview", label: t("nav.overview") }],
    [(game.videos?.length ?? 0) > 0, { id: "videos", label: t("media.title") }],
    [(game.gameplayPillars?.length ?? 0) > 0, { id: "gameplay", label: t("nav.gameplay") }],
    [(game.story?.length ?? 0) > 0, { id: "story", label: t("nav.story") }],
    [Boolean(game.nintendo), { id: "nintendo", label: t("nav.nintendo") }],
    [Boolean(game.nintendo?.switch2Enhanced?.available), { id: "switch2", label: "2 Switch" }],
    [(game.performance?.length ?? 0) > 0, { id: "performance", label: t("performance.title") }],
    [(game.editions?.length ?? 0) > 0, { id: "editions", label: t("nav.editions") }],
    [(game.dlc?.length ?? 0) > 0, { id: "dlc", label: t("nav.dlc") }],
    [(game.guides?.length ?? 0) > 0, { id: "guides", label: t("nav.guides") }],
    [Boolean(game.verdict), { id: "verdict", label: t("verdict.title") }],
    [
      Boolean(game.reviewSummary) || (game.reviews?.length ?? 0) > 0,
      { id: "reviews", label: t("nav.reviews") },
    ],
    [(game.community?.length ?? 0) > 0, { id: "community", label: t("nav.community") }],
    [hasPriceIntelligence(game), { id: "prices", label: t("nav.prices") }],
    [(game.faq?.length ?? 0) > 0, { id: "faq", label: t("faq.title") }],
    [(game.timeline?.length ?? 0) > 0, { id: "timeline", label: t("timeline.title") }],
    [(game.similar?.length ?? 0) > 0, { id: "similar", label: t("similar.title") }],
    [Boolean(game.series), { id: "series", label: t("series.title") }],
    [(game.dataSources?.length ?? 0) > 0, { id: "sources", label: t("sources.title") }],
  ];

  return candidates.filter(([include]) => include).map(([, item]) => item);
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
