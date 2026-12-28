import { describe, expect, it } from "vitest";
import { parseStoreQuery, removeStoreChip, searchStorefront } from "./storefront";

const game = (id: string, title: string, fields: Record<string, unknown> = {}) => ({
  id,
  title,
  price: 7000,
  stock: 12,
  kind: "game",
  categoryId: "cat_nintendo",
  platform: "switch1",
  ...fields,
});
const types = [
  { id: "off", name: "حساب أوفلاين", price: 7000 },
  { id: "on", name: "حساب أونلاين", price: 18000 },
];
const kart = game("mk", "Mario Kart 8 Deluxe", { types, genre: "Racing", mpLocalPlayers: "1-4" });
const card = game("jp", "Nintendo eShop Gift Card", {
  kind: "gift_card",
  categoryId: "cat_gift_cards",
  cardRegion: "Japan",
  cardCurrency: "JPY",
  options: [
    { id: "five", name: "5000 yen", price: 59000 },
    { id: "two", name: "2000 yen", price: 22500 },
  ],
});
const products = [
  game("hidden", kart.title, { isHidden: true, sales: 1_000_000, types }),
  game("dlc", kart.title + " – Booster Course Pass", { sales: 99999 }),
  game("gift", kart.title + " Gift Card", {
    sales: 10000,
    kind: "gift_card",
    categoryId: "cat_gift_cards",
  }),
  game("world", "Mario Kart World", { platform: "switch2", sales: 1000 }),
  kart,
  { ...kart },
  game("botw", "The Legend of Zelda: Breath of the Wild", { sales: 10 }),
  game("totk", "The Legend of Zelda: Tears of the Kingdom", { platform: "switch2" }),
  game("pika", "Pokémon Scarlet"),
  game("fc", "EA SPORTS FC 26"),
  game("sw", "1-2-Switch"),
  game("x", "Xenoblade Chronicles 2"),
  game("x3", "Xenoblade Chronicles 3 – Nintendo Switch 2 Edition", { platform: "switch2" }),
  game("s", "Splatoon 3"),
  game("console", "Nintendo Switch Console", { kind: "hardware", categoryId: "cat_hardware" }),
  card,
  { ...card, id: "us", cardRegion: "US" },
  game("mc", "Minecraft", { kind: "physical", platform: "switch2" }),
  game("digital", "Minecraft", { types, platform: "switch2" }),
  game("lend", "Minecraft", { format: "rental", platform: "switch2" }),
  game("guess", "Minecraft", { platform: "switch2" }),
];
const ids = (q: string, source = products, visuals?: string[]) =>
  searchStorefront(source, q, visuals).matches.map((m) => m.product.id);

describe("the shop parses Arabic and English before searching the shared catalogue", () => {
  it.each([
    ["ماريو كارت ٨", "mk"],
    ["مريوكارت", "world"],
    ["ماريو كارت", "world"],
    ["MK8DX", "mk"],
    ["زلدا botw", "botw"],
    ["BOTW", "botw"],
    ["zelad", "botw"],
    ["TOTK", "totk"],
    ["زيلدا سويچ ۲", "totk"],
    ["Pokémon", "pika"],
    ["بوكي مون", "pika"],
    ["1-2-Switch", "sw"],
    ["Xenoblade ٢", "x"],
    ["FC 26", "fc"],
    ["Splatoon 3", "s"],
  ])("%s ranks %s first", (q, id) => expect(ids(q)[0]).toBe(id));

  it("uses sales to break a tie when no part was typed", () => {
    expect(ids("مريوكارت").slice(0, 2)).toEqual(["world", "mk"]);
  });
  it("a console name on its own can find the hardware", () => {
    expect(ids("سويتش")).toContain("console");
  });
  it("a sequel number is required, never inferred from the platform or price", () => {
    expect(ids("Xenoblade 2")).toEqual(["x"]);
    expect(parseStoreQuery("Splatoon 3 على سويتش ٢")).toMatchObject({
      title: "Splatoon 3",
      platform: "switch2",
    });
    expect(parseStoreQuery("Xenoblade 2 local wireless")).toMatchObject({
      title: "Xenoblade 2",
      mode: "wireless",
    });
    expect(ids("FC 25")).toEqual([]);
    expect(searchStorefront(products, "FC 25").alternatives).toContainEqual(
      expect.objectContaining({ reason: "number", product: expect.objectContaining({ id: "fc" }) }),
    );
    expect(ids("fc25")).toEqual([]);
    expect(parseStoreQuery("Splatoon 3")).toMatchObject({ title: "Splatoon 3", chips: [] });
  });
  it("keeps generation and edition separate and labels conflicts", () => {
    expect(ids("زيلدا تشتغل على سويتش ٢")).toEqual(["totk"]);
    expect(ids("Zelda Switch 2 Edition")).toEqual([]);
    expect(ids("Xenoblade Switch 2 Edition")).toEqual(["x3"]);
    expect(searchStorefront(products, "زيلدا سويچ ٢").alternatives[0]).toMatchObject({
      product: { id: "botw" },
      reason: "platform",
    });
    expect(parseStoreQuery("سويتش ٢ سويتش ١").conflict).toBe(true);
  });
  it("preserves exact spans even when the input has punctuation or combining marks", () => {
    const raw = "  سويچ ۲   مَاريو كارت حساب أون لاين لحد ۲۰٬۰۰۰ د.ع";
    const parsed = parseStoreQuery(raw);
    expect(parsed).toMatchObject({
      raw,
      title: "مَاريو كارت",
      platform: "switch2",
      purchase: "online",
      maxPrice: 20000,
    });
    expect(parsed.chips.map((c) => raw.slice(c.start, c.end))).toEqual([
      "سويچ ۲",
      "حساب أون لاين",
      "لحد ۲۰٬۰۰۰ د.ع",
    ]);
    const next = parseStoreQuery(removeStoreChip(raw, parsed.chips[1]!));
    expect(next.purchase).toBeUndefined();
    expect(next.title).toBe(parsed.title);
    expect(next.maxPrice).toBe(20000);
  });
  it.each(["", "  ", "###", "غسالة", "ماريو غسالة", "غسالة حساب أونلاين"])(
    "does not turn %s into an all-products query",
    (q) => {
      expect(ids(q)).toEqual([]);
    },
  );
  it("limits Nintendo lookups to supported constraints and a non-empty title", () => {
    expect(parseStoreQuery("سباق ماريو سويتش ٢")).toMatchObject({
      title: "ماريو",
      genre: "Racing",
      platform: "switch2",
      allowNintendo: true,
    });
    for (const q of [
      "",
      "ملحقات ماريو",
      "نينتندو",
      "the",
      "اريد",
      "سويتش",
      "سويتش ٢",
      "بطاقة شحن",
      "Zelda online account",
      "Zelda < 20k",
      "ألعاب اثنين بنفس الجهاز",
    ]) {
      expect(parseStoreQuery(q).allowNintendo).toBe(false);
    }
  });
});

describe("one purchasable offer must meet all active conditions", () => {
  it("uses the online tier and never fabricates a price on the product", () => {
    const { matches } = searchStorefront(products, "ماريو حساب أونلاين لحد ٢٠ ألف");
    expect(matches).toHaveLength(1);
    expect(matches[0]?.product).toBe(kart);
    expect(matches[0]?.offer).toMatchObject({ price: 18000, typeId: "on" });
    expect(kart.price).toBe(7000);
    expect(ids("ماريو حساب أونلاين أقل من ١٨ ألف")).toEqual([]);
    expect(ids("ماريو حساب أون لاين لحد ١٨ ألف")).toEqual(["mk"]);
    expect(searchStorefront(products, "ماريو كارت ٨").matches[0]?.offer).toBeUndefined();
  });
  it("works without a name and rejects unknown account types or unavailable rows", () => {
    const unknown = game("u", "Other", { types: [{ id: "strange", name: "Other", price: 1000 }] });
    const gone = game("g", "Gone", { types: [{ ...types[0], stock: 0 }] });
    const all = searchStorefront([kart, unknown, gone], "ألعاب أوفلاين لحد ٧ آلاف");
    expect(all.matches.map((m) => m.product.id)).toEqual(["mk"]);
    expect(all.matches[0]?.offer).toMatchObject({ price: 7000, typeId: "off" });
    expect(ids("ألعاب حساب اوف لاين أقل من ٧ آلاف")).toEqual([]);
  });
  it("extracts currency and ranges before normalization and keeps fuzzy budgets editable", () => {
    expect(parseStoreQuery("بين ٧ و١٢ ألف")).toMatchObject({
      minPrice: 7000,
      maxPrice: 12000,
      title: "",
    });
    expect(parseStoreQuery("أقل من ١٠ آلاف")).toMatchObject({
      maxPrice: 10000,
      exclusiveMax: true,
    });
    expect(parseStoreQuery("ماريو <= 20k")).toMatchObject({ title: "ماريو", maxPrice: 20000 });
    expect(parseStoreQuery("لحد 10,000")).toMatchObject({ maxPrice: 10000 });
    expect(parseStoreQuery("٢٠ الف")).toMatchObject({ minPrice: 20000, maxPrice: 20000 });
    expect(parseStoreQuery("لحد ٢٠٠٠٠ دينار")).toMatchObject({ maxPrice: 20000 });
    expect(parseStoreQuery("20k").chips).toEqual([]);
    expect(parseStoreQuery("20k دينار").maxPrice).toBe(20000);
    expect(parseStoreQuery("٢٥").chips).toEqual([]);
    const suggestion = parseStoreQuery("Mario بحدود ١٢ ألف");
    expect(suggestion.around).toBe(12000);
    expect(suggestion.maxPrice).toBeUndefined();
    expect(suggestion.minPrice).toBeUndefined();
  });
  it("orders by the actual matching offer", () => {
    const cheap = game("cheap", "Mario Kart World", { types: [{ ...types[1], price: 9000 }] });
    expect(ids("ماريو حساب أونلاين الأرخص", [kart, cheap])).toEqual(["cheap", "mk"]);
  });
  it("selects a matching denomination without mistaking it for the dinar price", () => {
    const { matches } = searchStorefront(products, "بطاقه ياباني ٥٠٠٠ ين");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      product: { id: "jp" },
      offer: { price: 59000, optionId: "five", currency: "JPY", value: 5000 },
    });
    expect(ids("كارت شحن ياباني ٥٠٠٠ ين أقل من ٥٩ ألف")).toEqual([]);
  });
  it("will not substitute a digital account, rental or unclassified game for a cartridge", () => {
    expect(ids("ماين كرافت شريط سويتش ٢")).toEqual(["mc"]);
    expect(ids("ماين كرافت شريط للإعارة سويتش ٢")).toEqual(["lend"]);
  });
  it("does not mix standalone DLC and an account with extras", () => {
    const extras = game("extras", "Mario Kart", {
      types: [{ id: "extras", name: "حساب أونلاين مع الإضافات", price: 22000 }],
    });
    const catalogue = [...products, extras];
    expect(ids("ماريو حساب أونلاين مع الإضافات", catalogue)).toEqual(["extras"]);
    expect(ids("ماريو إضافة", catalogue)).toEqual(["dlc"]);
  });
  it("requires explicit text and mode-specific player counts", () => {
    const source = [
      kart,
      game("net", "A", {
        genre: "Racing",
        mpOnlinePlayers: "1-8",
        languagesInfo: { audioLanguages: ["Arabic"] },
      }),
      game("wlan", "B", { genre: "Racing", mpLocalWireless: "1-4", titleAr: "لعبة عربية" }),
      game("unknown", "C", { genre: "Racing", mpLocalPlayers: true }),
      game("ar", "D", { languagesInfo: { textLanguages: ["Arabic"] } }),
    ];
    expect(ids("ألعاب اثنين بنفس الجهاز", source)).toEqual(["mk"]);
    expect(ids("سباق محلي لأربعة", source)).toEqual(["mk"]);
    expect(ids("ألعاب لعب أونلاين", source)).toEqual(["net"]);
    expect(ids("ألعاب local wireless", source)).toEqual(["wlan"]);
    expect(ids("ألعاب مترجمة عربي", source)).toEqual(["ar"]);
  });
});

describe("all candidates are considered before any display limit", () => {
  it("keeps the 72nd product even when it is the only accessory", () => {
    const rows = Array.from({ length: 72 }, (_, i) =>
      game(String(i), "Mario " + i, { sales: 72 - i, kind: i === 71 ? "accessory" : "game" }),
    );
    expect(ids("Mario", rows)).toEqual(rows.map((row) => row.id));
  });
  it("does not let a stronger ineligible hit set the acceptance floor", () => {
    const rows = [
      game("wrong", "Zelad"),
      game("right", "The Legend of Zelda", { platform: "switch2" }),
    ];
    expect(ids("Zelad Switch 2", rows)).toEqual(["right"]);
  });
  it("intersects a shared cover with the current catalogue, then text, and forgets stale IDs", () => {
    const visual = ["hidden", "botw", "totk", "deleted"];
    expect(ids("", products, visual)).toEqual(["botw", "totk"]);
    expect(ids("سويتش ٢", products, visual)).toEqual(["totk"]);
    expect(ids("Mario", products, visual)).toEqual([]);
    expect(ids("Mario", products, [])).toEqual([]);
    expect(ids("Mario", products)).toContain("mk");
  });
});
