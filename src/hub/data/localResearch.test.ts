import { describe, expect, it } from "vitest";
import { gameFromProduct } from "./fromProduct";
import { localResearchUrl, mergeGameResearch } from "./localResearch";

const id = "item_23-x";
const product = {
  id,
  slug: "aeruta",
  titleEn: "Aeruta",
  platform: "switch",
  price: 25000,
  stock: 2,
  releaseDate: "2026-12-09",
  description: "Catalogue copy",
  galleryImages: [{ url: "https://example.org/first.jpg" }],
  screenshots: ["https://example.org/second.jpg"],
  videos: [{ url: "https://example.org/one.mp4" }],
  sources: [{ name: "Initial", url: "https://example.org/first" }],
};
const envelope = {
  id,
  title: product.titleEn,
  slug: product.slug,
  platform: product.platform,
  checkedAt: "2026-12-29T10:05:30.000Z",
  patch: { description: "بحث" },
};

describe("per-game research lookups", () => {
  it("uses the product ID and index revision for its single static file request", () => {
    expect(localResearchUrl(id, { [id]: "ab1234" })).toBe("/game-details/item_23-x.json?v=ab1234");
    expect(localResearchUrl(37, { "37": "acf2" })).toBe("/game-details/37.json?v=acf2");
    expect(localResearchUrl(id, {})).toBeUndefined();
    expect(localResearchUrl(id, Object.create({ [id]: "ab1234" }))).toBeUndefined();
    expect(localResearchUrl(id, { [id]: "../other" })).toBeUndefined();
    expect(localResearchUrl("../index", { "../index": "a1" })).toBeUndefined();
  });

  it("keeps the live product when research is absent, malformed, or for a different release", () => {
    for (const record of [
      null,
      {},
      { ...envelope, id: "another" },
      { ...envelope, slug: "another" },
      { ...envelope, platform: "switch2" },
      { ...envelope, checkedAt: "2026-02-30T00:00:00.000Z" },
      { ...envelope, checkedAt: "yesterday" },
      { ...envelope, patch: [] },
    ])
      expect(mergeGameResearch(product, record)).toBe(product);
    expect(
      mergeGameResearch({ ...product, slug: "" }, { ...envelope, slug: "", title: "Another" })
        .description,
    ).toBe(product.description);
    expect(mergeGameResearch({ ...product, slug: "" }, { ...envelope, slug: "" }).description).toBe(
      "بحث",
    );
  });

  it("restricts changes to displayed facts and keeps the original record for transactions", () => {
    const merchandising = {
      ...product,
      title: "Original",
      nsuid: "70010000080760",
      options: [{ id: "a", name: "Option", price: 1 }],
      types: [{ id: "type" }],
      editions: [{ id: "edition" }],
      relatedGames: [{ id: "related" }],
      englishSupport: false,
      isPreorder: true,
      discountPercent: 0,
      accountEnabled: true,
      accountPrice: 11000,
      rawProduct: {},
    };
    const injected = Object.fromEntries(
      Object.keys(merchandising).map((key) => [key, "replacement"]),
    );
    const display = mergeGameResearch(merchandising, {
      ...envelope,
      patch: {
        ...injected,
        description: "خبز",
        descriptionEn: "Bread",
        releaseDate: "2026-02-31",
        worldSummaryEn: "World",
        soundtrackComposer: "Composer",
        soundtrackTrackCount: 9,
        completionAll: 45,
        switch2Compatible: true,
        nintendoNotesEn: "Supported",
        patchNotes: [{ version: "1.0" }],
        dataSources: [],
        galleryImages: [],
      },
    });
    expect(display).toMatchObject({
      ...merchandising,
      description: "خبز",
      descriptionEn: "Bread",
      worldSummaryEn: "World",
      soundtrackComposer: "Composer",
      soundtrackTrackCount: 9,
      completionAll: 45,
      switch2Compatible: true,
      nintendoNotesEn: "Supported",
      patchNotes: [{ version: "1.0" }],
    });
    expect(display.options).toBe(merchandising.options);
    expect(display.relatedGames).toBe(merchandising.relatedGames);
    expect(merchandising.description).toBe(product.description);
    expect(merchandising).not.toHaveProperty("soundtrackComposer");
  });

  it("retains curated values when matching fields automatically and accepts documented size corrections", () => {
    const prev = {
      ...product,
      size: "0.5 GB",
      downloadSizeGb: 0.5,
      gameIsOnline: false,
      features: [{ value: "original" }],
    };
    const auto = mergeGameResearch(prev, {
      ...envelope,
      origin: "matched",
      patch: {
        description: "short",
        features: [{ value: "replacement" }],
        gameIsOnline: true,
        developer: "Studio",
        size: "659 MB",
        downloadSizeGb: 659 / 1024,
      },
    });
    expect(auto).toMatchObject({
      ...prev,
      developer: "Studio",
      size: "659 MB",
      downloadSizeGb: 659 / 1024,
    });
  });

  it("displays confirmed compatible consoles without changing the purchased platform", () => {
    const original = { ...product, platform: "switch2" };
    const record = {
      ...envelope,
      platform: "switch2",
      origin: "matched",
      patch: { compatibility: ["Nintendo Switch", "Nintendo Switch 2"] },
    };
    const display = mergeGameResearch(original, record);
    expect(display.platform).toBe("switch2");
    expect(gameFromProduct(display, "ar").platforms).toEqual(["switch", "switch2"]);
    expect(gameFromProduct({ ...display, switch2Exclusive: true }, "en").platforms).toEqual([
      "switch2",
    ]);
    expect(
      gameFromProduct({ ...display, compatibility: ["Nintendo Switch 2"] }, "ar").platforms,
    ).toEqual(["switch2"]);
  });

  it("uses a verified local sleeve as a texture and keeps the flat front separate", () => {
    const sleeveUrl = "/game-details/sleeves/AB123-EN-0123456789ab.jpg";
    const patch = { sleeveUrl, cartridgeImage: "https://example.org/front.jpg" };
    const game = gameFromProduct(
      mergeGameResearch(product, { ...envelope, origin: "matched", patch }),
      "ar",
    );
    expect(game.coverTextureUrl).toBe(sleeveUrl);
    expect(game.caseSleeve?.url).toBe(sleeveUrl);
    expect(game.coverUrl).toBe(patch.cartridgeImage);
    for (const invalid of ["https://example.org/front.jpg", "/game-details/sleeves/../private.jpg"])
      expect(mergeGameResearch(product, { ...envelope, patch: { sleeveUrl: invalid } })).toEqual(
        product,
      );
  });

  it("only replaces positive multiplayer flags with documented counts", () => {
    const patch = { mpLocalPlayers: "2-4", mpOnlinePlayers: "2-8" };
    const record = { ...envelope, origin: "matched", patch };
    expect(
      mergeGameResearch({ ...product, mpLocalPlayers: true, mpOnlinePlayers: true }, record),
    ).toMatchObject(patch);
    const prior = { ...product, mpLocalPlayers: false, mpOnlinePlayers: "2-3" };
    expect(mergeGameResearch(prior, record)).toEqual(prior);
  });

  it("carries citation dates, spoiler gates, correction notes and soundtrack credits into both locales", () => {
    const display = mergeGameResearch(product, {
      ...envelope,
      origin: "editorial",
      patch: {
        dataSources: [
          {
            name: "الناشر",
            nameEn: "Publisher",
            updatedAt: envelope.checkedAt,
            url: "https://example.org/game",
          },
          { name: "Unsafe", url: "javascript:alert(1)", updatedAt: "bad-date" },
        ],
        storyChapters: [
          { title: "سر", titleEn: "Secret", body: "مفاجأة", bodyEn: "Surprise", spoiler: "True" },
        ],
        soundtrackComposer: "Studio",
        soundtrackTrackCount: 28,
        patchNotes: [
          { kind: "fix", body: "الكاميرا", bodyEn: "Camera", version: "1.3", date: "2026-12-24" },
        ],
      },
    });
    for (const locale of ["ar", "en"] as const) {
      const game = gameFromProduct(display, locale);
      expect(game.dataSources?.[1]).toMatchObject({
        label: locale === "ar" ? "الناشر" : "Publisher",
        updatedAt: envelope.checkedAt,
      });
      expect(game.dataSources?.[2]?.url).toBeUndefined();
      expect(game.dataSources?.[2]?.updatedAt).toBeUndefined();
      expect(game.story?.[0]?.spoiler).toBe(true);
      expect(game.soundtrack).toMatchObject({ composer: "Studio", trackCount: 28 });
      expect(game.patchNotes?.[0]?.fixed).toEqual([locale === "ar" ? "الكاميرا" : "Camera"]);
    }
  });

  it("keeps the screenshots and character art without importing decorative page elements", () => {
    const photo = (name: string, category?: string) => ({
      url: "https://example.org/" + name + ".webp",
      width: 900,
      height: 600,
      category,
    });
    const record = {
      ...envelope,
      origin: "matched",
      patch: {
        galleryImages: [
          photo("gameplay"),
          photo("Title_char2", "art"),
          photo("Title_bg", "art"),
          photo("Title_scr01", "art"),
          photo("Title_button", "art"),
        ],
      },
    };
    const merged = gameFromProduct(
      mergeGameResearch({ ...product, galleryImages: [], screenshots: [] }, record),
      "ar",
    );
    expect(merged.images?.map((im) => im.category)).toEqual([
      "screenshot",
      "characters",
      "screenshot",
    ]);
    expect(record.patch.galleryImages).toHaveLength(5);
  });

  it("combines both galleries, videos and existing citations before the adapter deduplicates URLs", () => {
    const display = mergeGameResearch(product, {
      ...envelope,
      patch: {
        ...envelope.patch,
        galleryImages: [{ url: "https://example.org/third.jpg" }],
        screenshots: ["https://example.org/third.jpg", "https://example.org/fourth.jpg"],
        videos: [{ url: "https://example.org/one.mp4" }, { url: "https://example.org/two.mp4" }],
        dataSources: [
          { name: "New", url: "https://example.org/new" },
          { name: "Initial", url: "https://example.org/first" },
        ],
      },
    });
    const game = gameFromProduct(display, "ar");
    expect(game.images?.map(({ url }) => url)).toEqual([
      "https://example.org/first.jpg",
      "https://example.org/third.jpg",
      "https://example.org/second.jpg",
      "https://example.org/fourth.jpg",
    ]);
    expect(game.videos?.map(({ embedUrl }) => embedUrl)).toEqual([
      "https://example.org/one.mp4",
      "https://example.org/two.mp4",
    ]);
    expect(game.dataSources?.map(({ label }) => label)).toEqual(["Initial", "New"]);
    expect(product.galleryImages).toHaveLength(1);
    expect(product.screenshots).toHaveLength(1);
    expect(product.videos).toHaveLength(1);
  });
});
