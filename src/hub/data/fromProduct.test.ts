import { describe, expect, it } from "vitest";
import { gameFromProduct } from "./fromProduct";

describe("gameFromProduct Timeline and Similar Games", () => {
  const catalog = [
    {
      id: "zelda-botw",
      title: "The Legend of Zelda: Breath of the Wild",
      titleEn: "The Legend of Zelda: Breath of the Wild",
      genres: ["Action", "Adventure", "Open World"],
      developer: "Nintendo",
      publisher: "Nintendo",
      series: "The Legend of Zelda",
      platform: "switch",
      active: true,
      hidden: false,
    },
    {
      id: "zelda-totk",
      title: "The Legend of Zelda: Tears of the Kingdom",
      titleEn: "The Legend of Zelda: Tears of the Kingdom",
      genres: ["Action", "Adventure", "Open World"],
      developer: "Nintendo",
      publisher: "Nintendo",
      series: "The Legend of Zelda",
      platform: "switch",
      active: true,
      hidden: false,
    },
    {
      id: "mario-odyssey",
      title: "Super Mario Odyssey",
      titleEn: "Super Mario Odyssey",
      genres: ["Platformer", "Action", "Adventure"],
      developer: "Nintendo",
      publisher: "Nintendo",
      series: "Super Mario",
      platform: "switch",
      active: true,
      hidden: false,
    },
    {
      id: "hidden-game",
      title: "Hidden Secret Game",
      genres: ["Action"],
      hidden: true,
      active: true,
    },
    {
      id: "deleted-game",
      title: "Deleted Game",
      genres: ["Action"],
      isDeleted: true,
      active: true,
    },
  ];

  it("handles games with full timeline data across multiple sources", () => {
    const raw = {
      id: "test-game-1",
      title: "Test Game 1",
      releaseDate: "2023-05-12",
      timeline: [
        {
          date: "2022-09-13",
          title: "Announcement",
          body: "Game announced during Nintendo Direct",
          kind: "announcement",
        },
        {
          date: "2023-05-12",
          title: "Launch Day",
          body: "Worldwide release",
        },
      ],
      patchNotes: [
        {
          version: "1.1.0",
          date: "2023-05-19",
          body: "Fixed duplicate glitch",
        },
      ],
      dlc: [
        {
          title: "Expansion Pass",
          releaseDate: "2023-11-01",
          description: "New dungeons and quests",
        },
      ],
    };

    const game = gameFromProduct(raw, "en", catalog);
    expect(game.timeline).toBeDefined();
    expect(game.timeline?.length).toBeGreaterThanOrEqual(4);

    const dates = game.timeline!.map((e) => e.date);
    expect(dates).toContain("2022-09-13");
    expect(dates).toContain("2023-05-12");
    expect(dates).toContain("2023-05-19");
    expect(dates).toContain("2023-11-01");
  });

  it("handles games with single event timeline without crashing", () => {
    const raw = {
      id: "single-event-game",
      title: "Single Event Game",
      releaseDate: "2024-01-01",
    };

    const game = gameFromProduct(raw, "ar", catalog);
    expect(game.timeline).toBeDefined();
    expect(game.timeline?.length).toBe(1);
    expect(game.timeline?.[0]?.kind).toBe("release");
    expect(game.timeline?.[0]?.date).toBe("2024-01-01");
  });

  it("handles games with no timeline data gracefully", () => {
    const raw = {
      id: "no-timeline-game",
      title: "No Timeline Game",
    };

    const game = gameFromProduct(raw, "ar", catalog);
    expect(game.timeline).toBeUndefined();
  });

  it("builds similar games from series, genres, and developer matching", () => {
    const raw = {
      id: "zelda-totk",
      title: "The Legend of Zelda: Tears of the Kingdom",
      genres: ["Action", "Adventure", "Open World"],
      developer: "Nintendo",
      publisher: "Nintendo",
      series: "The Legend of Zelda",
    };

    const game = gameFromProduct(raw, "en", catalog);
    expect(game.similar).toBeDefined();
    expect(game.similar?.length).toBeGreaterThan(0);

    const similarIds = game.similar!.map((s) => s.slug);
    // Should find Zelda BotW as top match
    expect(similarIds[0]).toBe("zelda-botw");
    // Should NOT include self
    expect(similarIds).not.toContain("zelda-totk");
    // Should NOT include hidden or deleted games
    expect(similarIds).not.toContain("hidden-game");
    expect(similarIds).not.toContain("deleted-game");
  });

  it("builds similar games from explicit similar_ids or seriesEntries", () => {
    const raw = {
      id: "custom-game",
      title: "Custom Game",
      similarIds: ["mario-odyssey", "zelda-botw"],
    };

    const game = gameFromProduct(raw, "ar", catalog);
    expect(game.similar).toBeDefined();
    expect(game.similar?.length).toBe(2);
    expect(game.similar?.map((s) => s.slug)).toEqual(["mario-odyssey", "zelda-botw"]);
  });

  it("survives corrupted, null, or malformed data safely", () => {
    const raw = {
      id: "corrupted-game",
      title: null,
      timeline: [null, undefined, 123, "just a string", { date: "invalid-date" }],
      similarIds: null,
      genres: [null, undefined, ""],
      dlc: [null],
      patchNotes: "not an array",
    };

    expect(() => gameFromProduct(raw as any, "ar", catalog)).not.toThrow();
    const game = gameFromProduct(raw as any, "ar", catalog);
    expect(game.id).toBe("corrupted-game");
  });
});

describe("gameFromProduct trailer", () => {
  it("reads the youtubeTrailer field the import schema and admin form write", () => {
    const game = gameFromProduct(
      { id: "t1", title: "T", youtubeTrailer: "https://www.youtube.com/watch?v=abcdefgh123" },
      "ar",
    );
    expect(game.videos?.length).toBe(1);
    expect(game.videos?.[0]?.kind).toBe("trailer");
    expect(game.videos?.[0]?.embedUrl).toContain("abcdefgh123");
  });

  it("still reads the legacy trailerUrl field first", () => {
    const game = gameFromProduct(
      {
        id: "t2",
        title: "T",
        trailerUrl: "https://www.youtube.com/watch?v=legacy12345",
        youtubeTrailer: "https://www.youtube.com/watch?v=newer123456",
      },
      "ar",
    );
    expect(game.videos?.[0]?.embedUrl).toContain("legacy12345");
  });
});

describe("gameFromProduct media", () => {
  it("keeps the editor's order and fills in unique screenshots from legacy fields", () => {
    const game = gameFromProduct(
      {
        id: "gallery",
        title: "Title",
        galleryImages: [
          { url: "/b.jpg", altEn: "World", category: "world", thumbUrl: "/thumb.jpg" },
          " /a.jpg ",
          { url: "/a.jpg" },
        ],
        gallery: [{ url: "/b.jpg", title: "Older caption" }, "/c.jpg"],
        galleryDetails: [{ imageUrl: "/d.jpg", description: "Scene" }],
        screenshots: [null, { src: "/e.jpg" }],
        metadata: { images: { screenshots: [{ imageUrl: "/f.jpg" }, "/c.jpg"] } },
      },
      "en",
    );
    expect(game.images?.map((image) => image.url)).toEqual([
      "/b.jpg",
      "/a.jpg",
      "/c.jpg",
      "/d.jpg",
      "/e.jpg",
      "/f.jpg",
    ]);
    expect(game.images?.[0]).toMatchObject({
      alt: "World",
      category: "world",
      thumbUrl: "/thumb.jpg",
    });
    expect(game.images?.[3]?.alt).toBe("Scene");
  });

  it("leads with the trailer once, preserving custom posters and distinct clips", () => {
    const game = gameFromProduct(
      {
        id: "clips",
        youtubeTrailer: "https://youtu.be/trailer1234",
        videos: [
          { youtubeUrl: "https://youtu.be/review12345", type: "review", duration: "123" },
          { url: "https://www.youtube.com/watch?v=trailer1234", thumbnail: "/poster.jpg" },
          { url: "https://www.youtube.com/shorts/review12345" },
          { url: "/second.mp4?hd=1", kind: "tips" },
        ],
      },
      "ar",
    );
    expect(game.videos?.map((video) => video.kind)).toEqual(["trailer", "review", "tips"]);
    expect(game.videos?.[0]).toMatchObject({
      title: "الإعلان الرسمي",
      thumbnailUrl: "/poster.jpg",
    });
    expect(game.videos?.[1]).toMatchObject({
      duration: 123,
      thumbnailUrl: "https://img.youtube.com/vi/review12345/hqdefault.jpg",
    });
    expect(game.videos?.[2]?.embedUrl).toBe("/second.mp4?hd=1");
  });

  it("keeps direct trailers while ignoring non-video reference links in video lists", () => {
    const url = "https://video.example/store_trailers/movie_max_vp9.webm?t=1718760084";
    const game = gameFromProduct(
      {
        id: "direct",
        trailer_url: url,
        videos: [{ url: "https://shop.example/review" }, { url }, null],
      },
      "en",
    );
    expect(game.videos).toHaveLength(1);
    expect(game.videos?.[0]).toMatchObject({ kind: "trailer", embedUrl: url });
    expect(game.videos?.[0]?.thumbnailUrl).toBeUndefined();
  });

  it("omits sections when the record has no usable media", () => {
    const game = gameFromProduct(
      {
        id: "empty",
        gallery: ["", null, { title: "Missing file" }],
        videos: [{ url: "https://example.com" }, { url: "javascript:unsafe.mp4" }],
      },
      "ar",
    );
    expect(game.images).toBeUndefined();
    expect(game.videos).toBeUndefined();
  });
});

describe("gameFromProduct user score", () => {
  it("halves an imported 0-10 player score into the site's 5-star scale", () => {
    const game = gameFromProduct({ id: "u1", title: "T", userScore: 8.1 }, "ar");
    expect(game.userScore).toBe(4.1);
  });

  it("keeps a native 0-5 aggregate untouched", () => {
    const game = gameFromProduct({ id: "u2", title: "T", userScore: 4.4 }, "ar");
    expect(game.userScore).toBe(4.4);
  });
});

describe("gameFromProduct sale prices", () => {
  it("preserves compare-at prices on account options and types", () => {
    const game = gameFromProduct(
      {
        id: "sale-game",
        title: "Sale Game",
        price: 9000,
        originalPrice: 15000,
        stock: 10,
        options: [
          {
            id: "offline_account",
            name: "Offline",
            price: 9000,
            originalPrice: 15000,
          },
        ],
        types: [
          {
            id: "offline_extras",
            optionId: "offline_account",
            name: "Offline + DLC",
            price: 12500,
            originalPrice: 20000,
          },
        ],
      },
      "en",
    );

    expect(game.options?.[0]).toMatchObject({ price: 9000, originalPrice: 15000 });
    expect(game.types?.[0]).toMatchObject({ price: 12500, originalPrice: 20000 });
    expect(game.offers?.[0]?.price.amount).toBe(9000);
    expect(game.offers?.[0]?.listPrice?.amount).toBe(15000);
    expect(game.offers?.[0]?.discountPercent).toBe(40);
  });
});

describe("player counts", () => {
  it("keeps mode-specific limits together instead of using the first as the overall limit", () => {
    const limits = "1–4 local; 2–8 local wireless; 2–12 online";
    const modes = gameFromProduct({ numberOfPlayers: limits }).multiplayer;
    expect(modes?.notes).toBe(limits);
    expect(modes?.players).toBeUndefined();
    expect(gameFromProduct({ numberOfPlayers: "1-4" }).multiplayer?.players).toEqual({ min: 1, max: 4 });
  });
});

describe("gameFromProduct languages", () => {
  it("keeps language names separate and leaves out sound descriptions", () => {
    const game = gameFromProduct({
      languagesAudio: ["Character vocalizations", "Race announcer / character voices"],
      languagesText: ["Japanese / English", "French / German"],
    });
    expect(game.languages?.map((language) => language.name)).toEqual([
      "Japanese", "English", "French", "German",
    ]);
  });

  it("reads the array-valued audio/text language fields the importer writes", () => {
    const game = gameFromProduct(
      {
        id: "g1",
        title: "Game",
        languagesAudio: ["English, Japanese"],
        languagesText: ["English", "Arabic"],
      },
      "ar",
    );
    const names = (game.languages ?? []).map((l) => l.name).sort();
    expect(names).toEqual(["Arabic", "English", "Japanese"]);
    const english = game.languages?.find((l) => l.name === "English");
    expect(english?.channels).toContain("audio");
    expect(english?.channels).toContain("subtitles");
  });

  it("keeps the general list without claiming any particular language channel", () => {
    const game = gameFromProduct(
      { id: "g2", title: "Game", supportedLanguages: "English, French, German" },
      "ar",
    );
    expect((game.languages ?? []).map((l) => l.name)).toEqual(["English", "French", "German"]);
    expect(game.languages?.[0]?.channels).toEqual([]);
  });

  it("does not render referral sentences as languages", () => {
    const game = gameFromProduct(
      {
        id: "g3",
        title: "Game",
        languagesAudio: [
          "Audio language availability varies by title and region; see official product information",
        ],
      },
      "ar",
    );
    expect(game.languages).toBeUndefined();
  });
});

describe("gameFromProduct Arabic title", () => {
  it("shows the stored Arabic name on the Arabic page and the English one elsewhere", () => {
    const p = {
      id: "t",
      titleEn: "Mario Kart World",
      title: "Mario Kart World",
      titleAr: "ماريو كارت وورلد",
    };
    expect(gameFromProduct(p, "ar").title).toBe("ماريو كارت وورلد");
    expect(gameFromProduct(p, "en").title).toBe("Mario Kart World");
  });

  it("falls back to a legacy Arabic title carried in `title`", () => {
    const p = { id: "t", titleEn: "Bayonetta", title: "بايونيتا" };
    expect(gameFromProduct(p, "ar").title).toBe("بايونيتا");
    expect(gameFromProduct(p, "en").title).toBe("Bayonetta");
  });
});
