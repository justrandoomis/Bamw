import { createFileRoute } from "@tanstack/react-router";

import AppShell from "@/components/AppShell";
import { RoulettePage } from "@/components/roulette/WheelPage";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/wheel")({
  head: () => ({
    meta: [
      { title: pageTitle("روليت بنانتو") },
      {
        name: "description",
        content: "اختر عدد التذاكر ودوّر الروليت لتربح لعبة من متجر بنانتو، ثم استوردها متى شئت.",
      },
      { property: "og:title", content: "روليت بنانتو" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: RouletteRoute,
});

/**
 * Inside the shop's frame, like `/banana` — header above, bottom bar below,
 * the bar marking the banana section the roulette belongs to. The page itself
 * stays a bare component so it can be rendered on its own in tests.
 */
function RouletteRoute() {
  return (
    <AppShell currentView="market">
      <RoulettePage />
    </AppShell>
  );
}
