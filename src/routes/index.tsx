import { createFileRoute, useNavigate } from "@tanstack/react-router";

import AppShell from "@/components/AppShell";
import HomeView from "@/components/HomeView";
import { pageTitle } from "@/lib/pageTitle";
import { loadHomeShelf, loadPromotionsSeed } from "@/lib/page-seed";

export const Route = createFileRoute("/")({
  /*
    The offer switches the hero's first slide depends on, read on the server
    so the slide is in the HTML. Null in the browser and when the read is slow;
    see loadPromotionsSeed. Not fresh when it is the edge's last answer: the
    browser then checks it once as the page starts.
  */
  loader: async () => {
    const [seed, games] = await Promise.all([loadPromotionsSeed(), loadHomeShelf()]);
    return { promotions: seed?.promotions ?? null, promotionsFresh: seed?.fresh ?? true, games };
  },
  head: () => ({
    meta: [
      { title: pageTitle("بنانا ستور — ألعاب وحسابات ننتندو سويتش") },
      {
        name: "description",
        content:
          "متجر بنانا لألعاب وحسابات ننتندو سويتش والأجهزة والملحقات، مع تسليم فوري للحسابات ودعم مباشر عبر المحادثة.",
      },
      { property: "og:title", content: "بنانا ستور — ألعاب وحسابات ننتندو سويتش" },
      {
        property: "og:description",
        content:
          "متجر بنانا لألعاب وحسابات ننتندو سويتش والأجهزة والملحقات، مع تسليم فوري للحسابات ودعم مباشر عبر المحادثة.",
      },
    ],
    links: [
      /*
        The store-services sign is the home page's largest paint on a phone.
        Same URL as PUBLIC_SERVICES_IMAGES.hangBanner — the edge-resized copy
        (13 KB AVIF instead of the 40 KB original), from banan.to's own host.
      */
      {
        rel: "preload",
        as: "image",
        href: "https://banan.to/cdn-cgi/image/width=650,quality=85,format=auto/https://assets.banan.to/Images/Services/Hang_Banner.webp",
        fetchPriority: "high",
      },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const navigate = useNavigate();
  const { promotions, promotionsFresh, games } = Route.useLoaderData();

  return (
    <AppShell currentView="home">
      <HomeView
        initialGames={games}
        promotionsSeed={promotions}
        promotionsSeedFresh={promotionsFresh}
        onGameClick={(game: { id?: string | number }) => {
          if (game?.id !== undefined) {
            void navigate({ to: "/product/$productId", params: { productId: String(game.id) } });
          }
        }}
      />
    </AppShell>
  );
}
