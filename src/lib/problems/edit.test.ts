import { describe, expect, it } from "vitest";
import { publicContent, type ProblemEntry } from "../content";
import { buildIndex, search } from "../search/engine";
import { importProblems, placeProblem } from "./edit";
import { applyProblemOverrides, mergeProblems, problemToEntry } from "./merge";
import { getPublishedProblems } from "./repository";

const base = await getPublishedProblems();
const internet = base.find((p) => p.id === "INTERNET_CODES")!;

describe("editing troubleshooting content", () => {
  it("reads legacy support strings without breaking another saved solution or its search", () => {
    const raw = [
      {
        id: "old",
        title: "تجربة",
        steps: "1. شغّل الجهاز\n2. افتح المتجر",
        errorCodes: "0088-9777،1234-5678",
        match: "المتجر، اختفى",
        imageUrl: "/api/files/guides/test.webp",
        category: "الألعاب",
      },
      { id: "bad", steps: false },
      { id: "second", title: "خطأ آخر", steps: [{ title: "خطوة" }] },
    ];
    const problems = applyProblemOverrides([], publicContent({ problems: raw }).problems!);
    expect(problems).toHaveLength(2);
    const [result] = search(buildIndex(problems), "0088-9777");
    expect(result?.problem).toMatchObject({
      id: "old",
      keywords: ["المتجر", "اختفى"],
      category: "games",
      steps: [{ title: "شغّل الجهاز" }, { title: "افتح المتجر" }],
      slots: [{ url: "/api/files/guides/test.webp" }],
    });
  });

  it("suppresses hidden defaults even after the public response redacts the content", () => {
    const hidden = [{ ...problemToEntry(internet), published: false }];
    expect(mergeProblems(base, hidden).find((p) => p.id === internet.id)?.published).toBe(false);
    const response = publicContent({ problems: hidden }).problems!;
    expect(response).toEqual([{ id: internet.id, published: false }]);
    expect(applyProblemOverrides(base, response).some((p) => p.id === internet.id)).toBe(false);
  });

  it("persists the list order, steps, notes and photos without exposing upload hints", () => {
    const [first, second] = internet.steps;
    const photo = {
      id: "img",
      url: "/api/files/guides/example.webp",
      sort_order: 1,
      alt: "شاشة",
      hint: "staff only",
    };
    const edited: ProblemEntry = {
      ...problemToEntry(internet),
      category: "hardware",
      featured: false,
      images: [photo],
      steps: [
        { title: second!.title, description: "تفاصيل", note: "نصيحة", images: [photo] },
        { title: first!.title, description: "تفصيل آخر", images: [] },
      ],
    };
    const entries = placeProblem([], base, edited, 0);
    const response = publicContent({ problems: entries }).problems!;
    expect(JSON.stringify(response)).not.toContain("staff only");
    const publicList = applyProblemOverrides(base, response);
    expect(publicList[0]).toMatchObject({
      category: "hardware",
      id: internet.id,
      featured: false,
      relatedErrors: internet.relatedErrors,
      slots: [{ alt: photo.alt }],
      steps: [
        { title: second!.title, hint: "نصيحة", slots: [{ url: photo.url }] },
        { title: first!.title, slots: [] },
      ],
    });
    expect(publicList.slice(1).map((p) => p.id)).toEqual(
      base.filter((p) => p !== internet).map((p) => p.id),
    );
  });

  it("skips incomplete and duplicate imports, leaving the existing entry intact", () => {
    const item = { title: "عنوان", id: "custom", steps: ["خطوة"] };
    const imported = importProblems(
      [item, { ...item, id: internet.id }, item, { id: "missing" }],
      base,
    );
    expect(imported).toHaveLength(1);
    expect(applyProblemOverrides(base, imported)[0]?.id).toBe(item.id);
  });
});
