import { createFileRoute } from "@tanstack/react-router";

import AppShell from "@/components/AppShell";
import PurchasesView from "@/components/purchases/PurchasesView";
import { pageTitle } from "@/lib/pageTitle";

/**
 * «مشترياتي ← ألعابي»: every game and item the member bought, in one place.
 * The orders tab of the same screen lives at /orders.
 */
export const Route = createFileRoute("/library")({
  head: () => ({
    meta: [
      { title: pageTitle("ألعابي ومشترياتي — بنانا ستور") },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LibraryPage,
});

function LibraryPage() {
  return (
    <AppShell currentView="orders">
      <PurchasesView tab="games" />
    </AppShell>
  );
}
