import { describe, expect, it } from "vitest";
import { gameFromProduct } from "./fromProduct";
import { arabicCopyKey, loadArabicCopy } from "./arabicCopy";
import { catalogueGenre } from "@/hub/utils/catalogueLabels";
import catalogue from "./arabic/catalogue.json";

const product = {
  id: "fc27",
  title: "EA SPORTS FC 27",
  platform: "switch1",
  slug: "ea-sports-fc-27",
  genres: ["Sports", "Football / Soccer"],
  description_ar:
    "EA SPORTS FC 27 — EA SPORTS FC 27 delivers licensed football clubs, leagues, players, career and competitive modes on Nintendo hardware.",
  worldSummary:
    "EA SPORTS FC 27 delivers licensed football clubs, leagues, players, career and competitive modes on Nintendo hardware. Players choose teams and competitions across licensed leagues. Updated rosters, kits, competitions, and mechanical changes define each annual release.",
  storyChapters: [
    {
      title: "Start a club season",
      body: "Players choose teams and competitions across licensed leagues.",
      spoiler: true,
      imageUrl: "/football.jpg",
    },
    {
      title: "Build squads",
      body: "Career and squad-building modes revolve around transfers, team chemistry, roles, and progression.",
    },
  ],
  gameplayPillars: [
    {
      title: "Nintendo-specific feature set",
      description:
        "The Nintendo release is tuned to the capabilities and feature availability of its target Switch platform.",
    },
  ],
  features: [{ value: "Career modes" }],
  faq: [
    {
      q: "Does it support local multiplayer?",
      a: "Yes. Nintendo football releases support shared-system matches, with exact limits depending on mode.",
    },
  ],
};

describe("Arabic game details", () => {
  it("translates the football import without changing English or leaking across requests", () => {
    const before = structuredClone(product);
    const ar = gameFromProduct(product, "ar");
    expect(ar.description).toContain("الدوريات");
    expect(ar.story).toHaveLength(3);
    expect(ar.story?.[1]).toMatchObject({
      title: "ابدأ موسمًا مع ناديك",
      spoiler: true,
      imageId: "/football.jpg",
    });
    expect(ar.story?.[2]?.title).toBe("شكّل فريقك");
    expect(ar.gameplayPillars?.[0]?.title).toContain("نينتندو");
    for (const row of ar.story ?? []) expect(row.body).toMatch(/[ء-ي]/);
    expect(ar.features?.[0]?.label).toBe("أطوار المسيرة");
    expect(ar.faq?.[0]?.answer).toContain("عدد اللاعبين");
    expect(ar.rawProduct).toBe(product);
    const en = gameFromProduct(product, "en");
    expect(en.story?.[0]?.body).toBe(product.worldSummary);
    expect(en.story?.[1]?.title).toBe("Start a club season");
    expect(product).toEqual(before);
  });

  it("prefers Arabic across nested and snake case aliases even if a mislabeled default is English", () => {
    const game = gameFromProduct(
      {
        ...product,
        description: "وصف عربي محفوظ",
        world_summary_ar: "ملخص العالم",
        storyChapters: [
          {
            titleAr: "بداية الموسم",
            title: "Start a club season",
            body_ar: "اختر ناديك",
            body: "Pick a club",
          },
        ],
        gameplayPillarsAr: [{ title: "تحكم", description: "تحكم بالفريق" }],
        features: [{ value_ar: "بطولات", value: "Cups" }],
      },
      "ar",
    );
    expect(game.description).toBe("وصف عربي محفوظ");
    expect(game.story?.[0]?.body).toBe("ملخص العالم");
    expect(game.story?.[1]).toMatchObject({ title: "بداية الموسم", body: "اختر ناديك" });
    expect(game.gameplayPillars?.[0]?.title).toBe("تحكم");
    expect(game.features?.[0]?.label).toBe("بطولات");
  });

  it("uses exact phrases only and preserves changed copy", () => {
    const copy = { "First chapter": "الفصل الأول", "Some plot": "تفاصيل القصة" };
    const row = {
      ...product,
      storyChapters: [{ title: "First chapter", body: "Some plot changed" }],
    };
    expect(gameFromProduct(row, "ar", undefined, copy).story?.[1]).toMatchObject({
      title: "الفصل الأول",
      body: "Some plot changed",
    });
    expect(gameFromProduct(row, "en", undefined, copy).story?.[1]?.title).toBe("First chapter");
  });

  it("resolves every game dictionary and falls back safely for other games", async () => {
    expect(arabicCopyKey({ slug: "__proto__" })).toBeUndefined();
    expect(arabicCopyKey({ slug: "no-similar-title" })).toBeUndefined();
    const ids = [...new Set(Object.values(catalogue))];
    expect(ids.length).toBeGreaterThanOrEqual(68);
    await Promise.all(
      ids.map(async (id) => {
        const entries = Object.values(await loadArabicCopy(id));
        expect(entries.length).toBeGreaterThan(15);
        expect(entries.every((t) => /[ء-ي]/.test(t))).toBe(true);
      }),
    );
  }, 30000);

  it("localizes both shared genres without changing the comparison keys", () => {
    const base = {
      id: "original",
      title: "Original",
      platform: "switch",
      genres: ["Music", "Party"],
    };
    const pair = {
      ...base,
      id: "similar",
      title: "Long official title",
      titleAr: "اللعبة المقترحة",
    };
    const ar = gameFromProduct(base, "ar", [base, pair]).similar?.[0];
    const en = gameFromProduct(base, "en", [base, pair]).similar?.[0];
    expect(ar?.reasons[0]?.text).toBe("نوع مشابه: موسيقى وحفلات");
    expect(ar?.title).toBe("اللعبة المقترحة");
    expect(ar?.matchScore).toBe(en?.matchScore);
    expect(en?.reasons[0]?.text).toBe("Similar genre: Music & Party");
    expect(catalogueGenre("Action RPG / Looting", "ar")).toContain("الغنائم");
  });
});
