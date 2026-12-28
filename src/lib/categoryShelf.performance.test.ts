import { describe, expect, it } from "vitest";
import { canonicalGenreIds } from "./genres";
import {
  categoryShelf,
  prepareCategoryShelf,
  shelfGenreIds,
  type SortOption,
} from "./categoryShelf";

const games = [
  { id: "a", title: "Mario Kart 8 Deluxe", tags: ["Kart"], price: 10000, platform: "switch1" },
  { id: "b", title: "B", genre: "Action RPG", price: 7000, platform: "both", coverImage: "/b" },
  { id: "c", title: "C", genres: '["أكشن"]', price: 7000, platform: "switch2", coverImage: "/c" },
  { id: "d", title: "D", genre: "Action", price: 7500, platform: "switch", switch2Enhanced: true },
  { id: "e", title: "Hidden", genre: "Survival", price: 10000, isHidden: true },
  { id: "f", title: "Accessory", category: "accessories", price: 19000 },
].map((row) => Object.freeze({ category: "cat_nintendo", ...row }));
const category = "nintendo_games";

describe("prepared category filters", () => {
  it("matches the one-shot shelf, including ties, missing art, and legacy platform flags", () => {
    const shelf = prepareCategoryShelf(games, category);
    expect(shelf.genreIds).toEqual(shelfGenreIds(games, category));
    expect(shelf.genreIds.has("survival")).toBe(false);
    const sorts: SortOption[] = [
      "best_sellers", "price_asc", "price_desc", "rating", "newest", "release_date",
    ];
    for (const sortBy of sorts) {
      const filter = shelf.order(sortBy);
      for (const platform of ["all", "switch1", "switch2"] as const) {
        for (const selectedGenre of ["all", "rpg", "action", "racing", "missing"]) {
          const options = { platform, selectedGenre };
          expect(filter(options)).toEqual(categoryShelf(games, category, { ...options, sortBy }));
        }
      }
    }
  });

  it("uses the current revision and never exposes cached genre arrays for mutation", () => {
    canonicalGenreIds("action RPG").pop();
    expect(canonicalGenreIds("Action RPG")).toEqual(["rpg", "action"]);
    const revised = games.map((row) => row.id === "b" ? { ...row, isHidden: true } : row);
    const filter = prepareCategoryShelf(revised, category).order("best_sellers");
    expect(filter({ selectedGenre: "rpg", platform: "all" })).toEqual([]);
  });
});
