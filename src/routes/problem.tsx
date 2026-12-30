import { createFileRoute } from "@tanstack/react-router";
import PageHeader from "@/components/PageHeader";
import { ProblemSolutionView } from "@/components/problem-solution/problem-solution-view";
import { loadSiteContent } from "@/lib/content.functions";
import { stripAdminNotes } from "@/lib/content";
import type { Problem } from "@/lib/problems/types";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/problem")({
  head: () => ({
    meta: [
      { title: pageTitle("حلول المشاكل — بنانا ستور") },
      {
        name: "description",
        content: "دليل تفاعلي لحل أشهر مشاكل تسجيل الدخول ورمز التحقق والتحميل وتشغيل الألعاب.",
      },
      { property: "og:title", content: "حلول المشاكل — بنانا ستور" },
      { property: "og:type", content: "website" },
    ],
  }),
  /*
    A help page is the last thing that may be down.

    This loader used to be two awaits with nothing around them, and it answered
    500 with an empty body in production for every visitor — the state a
    customer reaches precisely when something has already gone wrong for them.
    Whatever fails here, the page still renders: the shipped troubleshooting
    entries survive an unreadable store, and an unreadable content document
    costs the admin's overrides rather than the whole page.
  */
  loader: async () => {
    let base: Problem[] = [];
    try {
      // On demand: the shipped entries are ~35 KB of JSON, and whatever a route
      // loader imports statically ships in the entry chunk every page downloads.
      const { getPublishedProblems } = await import("@/lib/problems/repository");
      base = await getPublishedProblems();
    } catch (error) {
      console.error("[problem:shipped_entries_unreadable]", error);
    }

    let overrides: Awaited<ReturnType<typeof loadSiteContent>>["problems"] = [];
    try {
      overrides = (await loadSiteContent()).problems ?? [];
    } catch (error) {
      console.error("[problem:overrides_unreadable]", error);
    }

    // On demand too, for the same reason (1.7 KB the home page never ran).
    const { applyProblemOverrides, countCategories } = await import("@/lib/problems/merge");
    let problems = base;
    try {
      problems = applyProblemOverrides(base, overrides ?? []);
    } catch (error) {
      console.error("[problem:overrides_unmergeable]", error);
    }

    // Image hints are instructions for staff. Step hints are advice for readers.
    const items = problems.map((problem) => ({
      ...problem,
      slots: stripAdminNotes(problem.slots),
      steps: problem.steps.map((step) => ({ ...step, slots: stripAdminNotes(step.slots) })),
    }));
    return { problems: items, counts: countCategories(problems) };
  },
  component: ProblemPage,
});

function ProblemPage() {
  const { problems, counts } = Route.useLoaderData();

  return (
    <>
      <PageHeader view="problem" />
      <ProblemSolutionView problems={problems} counts={counts} />
    </>
  );
}
