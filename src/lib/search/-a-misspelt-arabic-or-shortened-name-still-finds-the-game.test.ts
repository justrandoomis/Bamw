/**
 * «البحث يحتاج ترقية — يصبح أذكى، يتعرف على اللعبة أسرع، يقبل الأخطاء الإملائية
 * والعربي».
 *
 * One row per thing a customer actually types: a misspelling, an Arabic
 * spelling of an English name, an abbreviation, a numeral, a console word
 * around the name. Each row names the game(s) that must come back at the top.
 *
 * The fixture is shaped like the shop's real catalogue: almost every game has
 * an English name and nothing else, so an Arabic query has to cross alphabets
 * to reach it. The titles are real games because a search test on invented
 * names proves nothing about typos; nothing else in here (ids, platforms) is
 * a claim about the store. Bystanders are titles that a looser search was
 * measured to answer wrongly with.
 */

import { describe, expect, it } from "vitest";

import { queryTokens } from "../games-db";
import { resolveArabicWord, translateGameWord } from "./names";
import { normalize } from "./normalize";
import {
  buildProductIndex,
  catalogueQuery,
  searchProducts,
  suggestSearch,
  type IndexedProduct,
} from "./products";

const game = (id: string, titleEn: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: titleEn,
  titleEn,
  slug: titleEn.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  kind: "game",
  platform: "switch1",
  price: 9000,
  isActive: true,
  ...extra,
});

const CATALOGUE = [
  game("z1", "The Legend of Zelda: Tears of the Kingdom", {
    titleAr: "أسطورة زيلدا: دموع المملكة",
    seriesName: "The Legend of Zelda",
  }),
  game("z2", "The Legend of Zelda: Breath of the Wild"),
  game("z3", "The Legend of Zelda: Echoes of Wisdom"),
  game("mk1", "Mario Kart 8 Deluxe", { titleAr: "ماريو كارت ٨ ديلوكس", sales: 40 }),
  game("mk2", "Mario Kart World [Switch 2]", { platform: "switch2" }),
  game("sm1", "Super Mario Odyssey"),
  game("sm2", "Super Mario Bros. Wonder – Nintendo Switch 2 Edition + Meetup in Bellabel Park", {
    platform: "switch2",
  }),
  game("sm3", "Super Mario Party Jamboree"),
  game("ss1", "Super Smash Bros. Ultimate"),
  game("pk1", "Pokémon Scarlet"),
  game("pk2", "Pokémon Violet"),
  game("pk3", "Pokémon Legends: Arceus"),
  game("pk4", "Pokémon Legends: Z-A"),
  game("mc1", "Minecraft"),
  game("mc2", "Minecraft Dungeons: Ultimate Edition"),
  game("mc3", "Minecraft Legends"),
  game("kb1", "Kirby and the Forgotten Land"),
  game("dk1", "Donkey Kong Bananza", { platform: "switch2" }),
  game("dk2", "Donkey Kong Country Returns HD"),
  game("mt1", "Metroid Dread"),
  game("mt2", "Metroid Prime 4: Beyond"),
  game("fe1", "Fire Emblem Engage"),
  game("fe2", "Fire Emblem: Three Houses"),
  game("sp1", "Splatoon 3"),
  game("ac1", "Animal Crossing: New Horizons"),
  game("xc2", "Xenoblade Chronicles 2"),
  game("xc3", "Xenoblade Chronicles 3"),
  game("xc3s", "Xenoblade Chronicles 3 – Nintendo Switch 2 Edition", { platform: "switch2" }),
  game("xcx", "Xenoblade Chronicles X: Definitive Edition"),
  game("ff7", "FINAL FANTASY VII REMAKE INTERGRADE"),
  game("ff10", "FINAL FANTASY X/X-2 HD Remaster"),
  game("fc1", "EA SPORTS FC 26"),
  game("cod", "Call of Duty: Modern Warfare III"),
  game("re1", "Resident Evil 4"),
  game("sn1", "Sonic X Shadow Generations"),
  game("lg1", "Luigi's Mansion 3"),
  game("db1", "DRAGON BALL Z: KAKAROT"),
  game("hp1", "Hogwarts Legacy"),
  game("hp2", "LEGO Harry Potter Collection"),
  game("jd1", "Just Dance 2025 Edition"),
  game("oc1", "Overcooked! 2"),
  game("hk1", "Hollow Knight"),
  game("hk2", "Hollow Knight: Silksong"),
  game("sv1", "Stardew Valley"),
  game("mg1", "METAL GEAR SOLID: MASTER COLLECTION Vol. 1"),
  game("sk1", "The Elder Scrolls V: Skyrim"),
  game("wt1", "The Witcher 3: Wild Hunt – Complete Edition"),
  game("pm1", "Pikmin 4"),
  game("cr1", "Crash Bandicoot N. Sane Trilogy"),
  game("mo1", "Mortal Kombat 11"),
  game("sf1", "Street Fighter 6"),
  game("op1", "ONE PIECE ODYSSEY"),
  game("yo1", "Yoshi and the Mysterious Book"),
  game("cu1", "Cuphead"),
  // Bystanders: each was, at some point, a wrong answer to one of the queries below.
  game("x1", "Salt and Sacrifice"),
  game("x2", "Sally Face"),
  game("x3", "Gal Guardians"),
  game("x4", "Plants vs. Zombies: Replanted"),
  game("x5", "Botworld Odyssey"),
  game("x6", "Night Slashers: Remake"),
  game("x7", "MOUSE: P.I. For Hire"),
  game("x8", "ELDEN RING Tarnished Edition"),
  game("x9", "Everybody 1-2-Switch!"),
  game("x10", "Witch on the Holy Night"),
  game("x11", "Code: Realize ~Future Blessings~"),
  game("x12", "Magical Craft"),
];

const index = buildProductIndex(CATALOGUE);
const top = (query: string, n: number) =>
  searchProducts(index, query, { limit: 12 })
    .slice(0, n)
    .map((row) => String(row.product["id"]));

/**
 * `[query, games, n]`: every one of `games` must be among the first `n`
 * results — and when `n` equals the number of games, nothing else may be
 * there ahead of them.
 */
type Row = [query: string, expected: string[], n?: number];

const check = ([query, expected, n = expected.length]: Row) => {
  const found = top(query, n);
  for (const id of expected) expect(found, `«${query}» → ${found.join(", ")}`).toContain(id);
};

describe("a misspelt English name", () => {
  it.each<Row>([
    ["zelad", ["z1", "z2", "z3"]],
    ["zelda", ["z1", "z2", "z3"]],
    ["marioo kart", ["mk1", "mk2"]],
    ["mario krat", ["mk1", "mk2"]],
    ["pokemn", ["pk1"], 4],
    ["pokmo", ["pk1"], 4],
    ["minecraf", ["mc1"], 3],
    ["minecarft", ["mc1"], 3],
    ["smash bros ultimat", ["ss1"]],
    ["kirbby", ["kb1"]],
    ["metriod", ["mt1", "mt2"]],
    ["xenoblad", ["xc2", "xc3"], 4],
    ["splaton", ["sp1"]],
    ["spltoon", ["sp1"]],
    ["zelda breth of the wild", ["z2"]],
    ["harri poter", ["hp2"]],
    ["stardew vally", ["sv1"]],
  ])("«%s»", (...row) => check(row));
});

describe("the short names players type", () => {
  it.each<Row>([
    ["botw", ["z2"]],
    ["totk", ["z1"]],
    ["mk8", ["mk1"]],
    ["mk8dx", ["mk1"]],
    ["mkw", ["mk2"]],
    ["ssbu", ["ss1"]],
    ["smash", ["ss1"]],
    ["acnh", ["ac1"]],
    ["pla", ["pk3"]],
    ["sv", ["pk1", "pk2"]],
    ["xc3", ["xc3", "xc3s"]],
    ["xc2", ["xc2"]],
    ["ff7", ["ff7"]],
    ["cod", ["cod"]],
    ["re4", ["re1"]],
    ["fc26", ["fc1"]],
    ["fc 26", ["fc1"]],
    ["fc25", ["fc1"]],
    ["smo", ["sm1"]],
    ["lm3", ["lg1"]],
    ["hk", ["hk1", "hk2"]],
    ["mk11", ["mo1"]],
    ["sf6", ["sf1"]],
    ["dbz", ["db1"]],
  ])("«%s»", (...row) => check(row));

  it("puts the abbreviated game above a title that merely starts with the letters", () => {
    // «Botworld Odyssey» begins with «botw»; it is not what «botw» means.
    expect(top("botw", 1)).toEqual(["z2"]);
    expect(top("cod", 1)).toEqual(["cod"]);
  });

  it("does not let a partial phrase pass for the game", () => {
    // «mk8» is «mario kart 8 deluxe»; Mario Kart World has two of those words and is not it.
    expect(searchProducts(index, "mk8").map((row) => row.product["id"])).toEqual(["mk1"]);
  });
});

describe("numbers, written either way", () => {
  it.each<Row>([
    ["xenoblade chronicles iii", ["xc3", "xc3s"]],
    ["xenoblade 3", ["xc3", "xc3s"]],
    ["xenoblade3", ["xc3", "xc3s"]],
    ["xenoblade 2", ["xc2"]],
    ["final fantasy 7", ["ff7"]],
    ["final fantasy vii", ["ff7"]],
    ["resident evil 4", ["re1"]],
    ["mario kart 8", ["mk1"]],
  ])("«%s»", (...row) => check(row));

  it("does not let «Switch 2 Edition» answer for a game numbered 2", () => {
    // «Xenoblade Chronicles 3 – Nintendo Switch 2 Edition» has a «2» in its title, and is not XC2.
    expect(top("xenoblade 2", 1)).toEqual(["xc2"]);
    expect(top("xenoblade chronicles 2", 1)).toEqual(["xc2"]);
  });
});

describe("an Arabic name for an English-only listing", () => {
  it.each<Row>([
    ["زيلدا", ["z1", "z2", "z3"]],
    ["زلدا", ["z1", "z2", "z3"]],
    ["ماريو كارت", ["mk1", "mk2"]],
    ["بوكيمون", ["pk1", "pk2", "pk3", "pk4"]],
    ["بوكمون", ["pk1", "pk2", "pk3", "pk4"]],
    ["بوكيمن", ["pk1", "pk2", "pk3", "pk4"]],
    ["سماش", ["ss1"]],
    ["كيربي", ["kb1"]],
    ["دونكي كونج", ["dk1", "dk2"]],
    ["دونكي كونغ", ["dk1", "dk2"]],
    ["ميترويد", ["mt1", "mt2"]],
    ["فاير ايمبلم", ["fe1", "fe2"]],
    ["فاير امبلم", ["fe1", "fe2"]],
    ["فايرامبلم", ["fe1", "fe2"]],
    ["سبلاتون", ["sp1"]],
    ["انيمال كروسينج", ["ac1"]],
    ["انمال كروسنغ", ["ac1"]],
    ["ماينكرافت", ["mc1"], 3],
    ["ماين كرافت", ["mc1"], 3],
    ["فيفا", ["fc1"]],
    ["اي اف سي", ["fc1"]],
    ["كول اوف ديوتي", ["cod"]],
    ["رزدنت ايفل", ["re1"]],
    ["ريزدنت ايفل 4", ["re1"]],
    ["سونيك", ["sn1"]],
    ["لويجي", ["lg1"]],
    ["دراجون بول", ["db1"]],
    ["دراغون بول", ["db1"]],
    ["هاري بوتر", ["hp2"]],
    ["هوغوارتس", ["hp1"]],
    ["ليغو", ["hp2"]],
    ["جست دانس", ["jd1"]],
    ["اوفركوكد", ["oc1"]],
    ["هولو نايت", ["hk1", "hk2"]],
    ["ستاردو فالي", ["sv1"]],
    ["ميتال جير", ["mg1"]],
    ["سكايرم", ["sk1"]],
    ["ويتشر", ["wt1"]],
    ["بيكمين", ["pm1"]],
    ["بيكمن", ["pm1"]],
    ["كراش", ["cr1"]],
    ["مورتال كومبات", ["mo1"]],
    ["ستريت فايتر", ["sf1"]],
    ["ون بيس", ["op1"]],
    ["يوشي", ["yo1"]],
    ["كابهيد", ["cu1"]],
    ["زينوبليد", ["xc2", "xc3", "xcx"], 4],
    ["بوكيمون سكارليت", ["pk1"]],
  ])("«%s»", (...row) => check(row));

  it("an Arabic spelling nobody listed still has a chance", () => {
    // Neither spelling is in names.ts; one letter off a listed one, or the transliteration, reaches it.
    check(["كيربيي", ["kb1"]]);
    check(["سبلاتووون", ["sp1"]]);
  });

  it("answers while the Arabic word is still being typed", () => {
    check(["زيل", ["z1"], 3]);
    check(["بوكيم", ["pk1"], 4]);
  });
});

describe("Arabic as it is really typed", () => {
  it.each<Row>([
    ["زِيلْدا", ["z1", "z2", "z3"]], // tashkeel
    ["زيلـــدا", ["z1", "z2", "z3"]], // tatweel
    ["ماريو كارت ٨", ["mk1"]], // Arabic-Indic digit
    ["ماريو كارت ۸", ["mk1"]], // Persian digit
    ["أسطورة زيلدا", ["z1"]],
    ["اسطوره زيلدا", ["z1"]],
    ["لعبة زيلدا", ["z1", "z2", "z3"]],
    ["اريد ماريو كارت", ["mk1", "mk2"]],
    ["سعر فيفا", ["fc1"]],
    ["زيلدا سويتش", ["z1", "z2", "z3"]],
    ["زێلدا", ["z1", "z2", "z3"]], // Kurdish ێ
    ["کیربی", ["kb1"]], // Kurdish/Persian ک and ی
    ["پۆکیمۆن", ["pk1"], 4], // Kurdish ۆ and پ
  ])("«%s»", (...row) => check(row));
});

describe("punctuation, accents, order and console words", () => {
  it.each<Row>([
    ["pokémon legends arceus", ["pk3"]],
    ["Pokemon™ Legends: Arceus", ["pk3"]],
    ["zelda: tears-of the kingdom", ["z1"]],
    ["kingdom tears zelda", ["z1"]],
    ["luigis mansion", ["lg1"]],
    ["luigi's mansion", ["lg1"]],
    ["mario switch", ["mk1", "mk2", "sm1", "sm2", "sm3"], 5],
    ["سويتش ماريو", ["mk1", "mk2", "sm1", "sm2", "sm3"], 5],
    ["nintendo switch zelda", ["z1", "z2", "z3"]],
  ])("«%s»", (...row) => check(row));

  it("«switch 2» picks the Switch 2 version, and «1-2-Switch» does not win on its words", () => {
    const found = top("mario switch 2", 2);
    expect(["mk2", "sm2"]).toContain(found[0]);
    expect(top("سويتش 2", 3)).not.toContain("x9");
  });

  it("ranks the exact name above a longer one that starts with it", () => {
    expect(top("minecraft", 1)).toEqual(["mc1"]);
    expect(top("hollow knight", 1)).toEqual(["hk1"]);
  });
});

describe("and what it must still refuse", () => {
  it.each(["غسالة", "خبز", "تلفزيون", "سيارة", "قميص", "مكيف هواء", "refrigerator"])(
    "«%s» returns nothing",
    (query) => {
      expect(searchProducts(index, query)).toEqual([]);
    },
  );

  it("an identified name the shop does not sell is not answered with lookalikes", () => {
    // «فورتنايت» is Fortnite. «MOUSE: P.I. For Hire» starts with «for» and is not.
    expect(top("فورتنايت", 5)).toEqual([]);
    expect(top("gta", 5)).toEqual([]);
  });

  it("does not trail lookalikes behind a confident answer", () => {
    expect(top("سماش", 5)).toEqual(["ss1"]);
  });
});

describe("«هل تقصد…» when nothing matches", () => {
  it("offers the nearest thing the shop has", () => {
    const suggestion = suggestSearch(index, "hollo nite");
    expect(suggestion?.results.map((row) => row.product["id"])).toContain("hk1");
  });

  it("offers nothing for a word with nothing near it", () => {
    expect(suggestSearch(index, "غسالة")).toBeNull();
    expect(suggestSearch(index, "refrigerator")).toBeNull();
  });
});

describe("the same words reach the Nintendo games index", () => {
  it("corrects a typo against the shop's own words before asking it", () => {
    expect(catalogueQuery(index, "zelad")).toBe("zelda");
    expect(catalogueQuery(index, "pokemno scarlet")).toBe("pokemon scarlet");
  });

  it("leaves a query with nothing to correct exactly as typed", () => {
    expect(catalogueQuery(index, "Zelda")).toBe("Zelda");
    expect(catalogueQuery(index, "زيلدا")).toBe("زيلدا");
    expect(catalogueQuery(index, "botw")).toBe("botw");
  });

  it.each<[string, string[]]>([
    ["botw", ["breath", "wild"]],
    ["كول اوف ديوتي", ["call", "duty"]],
    ["انيمال كروسينج", ["animal", "crossing"]],
    ["ماين كرافت", ["minecraft"]],
    ["اريد زيلدا", ["zelda"]],
    ["fc 26", ["ea", "sports", "fc", "26"]],
    ["جزء 2 زيلدا", ["2", "zelda"]],
  ])("the API reads «%s» as %j", (query, expected) => {
    expect(queryTokens(query, translateGameWord)).toEqual(expected);
  });
});

describe("the dictionary", () => {
  it.each([
    ["كروسينغ", "crossing"],
    ["الزيلدا", "zelda"],
    ["ستريط", "street"],
    ["بوكيمووون", "pokemon"],
  ])("«%s» is «%s»", (word, english) => {
    expect(resolveArabicWord(normalize(word))).toContain(english);
  });

  it("does not guess between two games one letter apart", () => {
    // A word one edit from two different meanings resolves to neither.
    expect(resolveArabicWord(normalize("غساله"))).toBeUndefined();
  });
});

/* -------------------------------------------------------------- speed */

/**
 * A catalogue the size of the real one (≈2,200), with the variety of words
 * the real one has, so the word pool is a realistic size.
 */
function bigCatalogue(): Record<string, unknown>[] {
  const words = CATALOGUE.flatMap((p) => String(p.titleEn).split(/\W+/)).filter(Boolean);
  return Array.from({ length: 2200 }, (_, i) => {
    const base = CATALOGUE[i % CATALOGUE.length]!;
    const extra = `${words[(i * 7) % words.length]} ${words[(i * 13) % words.length]}`;
    return game(`g${i}`, `${base.titleEn} ${extra} ${i % 97}`, {
      publisher: ["Nintendo", "Capcom", "SEGA", "Ubisoft", "Bandai Namco"][i % 5],
      genres: [["action"], ["rpg"], ["racing"], ["puzzle"]][i % 4],
    });
  });
}

describe("speed", () => {
  const QUERIES = [
    "z",
    "ma",
    "zelad",
    "marioo kart",
    "smash bros ultimat",
    "botw",
    "زيلدا",
    "انيمال كروسينج",
    "كول اوف ديوتي",
    "xenoblade chronicles iii",
    "غسالة",
  ];

  it("answers a cold query on 2,200 products in a few milliseconds", () => {
    const big = buildProductIndex(bigCatalogue());
    searchProducts(big, "warm the word pool");
    let worst = 0;
    for (const query of QUERIES) {
      // A copy of the index has its own, empty, word cache: every word is scored from scratch.
      const fresh: IndexedProduct[] = big.slice();
      searchProducts(fresh, "warm the word pool");
      const started = performance.now();
      searchProducts(fresh, query, { limit: 6 });
      worst = Math.max(worst, performance.now() - started);
    }
    // Measured at ~2 ms on a desktop; a phone is several times slower and CI noisier.
    expect(worst).toBeLessThan(60);
  });

  it("answers each keystroke of a query being typed", () => {
    const big = buildProductIndex(bigCatalogue());
    searchProducts(big, "warm the word pool");
    const typed = "smash bros ultimate";
    let total = 0;
    for (let i = 1; i <= typed.length; i += 1) {
      const started = performance.now();
      searchProducts(big, typed.slice(0, i), { limit: 6 });
      total += performance.now() - started;
    }
    // Earlier words are remembered, so each keystroke re-scores only the last word.
    expect(total / typed.length).toBeLessThan(15);
  });
});
