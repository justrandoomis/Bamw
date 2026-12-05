/**
 * The ways to buy a game read in the shopper's language, and what goes into the
 * cart is still the name stored on the product.
 *
 * «حساب أوفلاين — عادي» and «اللعبة مع الإضافات» are option and type names the
 * shop writes onto products. On the English page they stayed Arabic. They are
 * translated for display only: the cart line, the order and the staff message
 * carry the stored name, which is what checkout and the staff screens match on.
 *
 * The hub's dictionary is the source of truth for the hub: every English entry
 * must exist and read in English, and the shop-wide table must know every
 * option name too, so the cart reads it in Kurdish and Turkish as well.
 */
import { describe, expect, it } from "vitest";
import { ar, en } from "./dictionaries";
import { hubOptionName } from "./optionNames";
import { gameFromProduct } from "./data/fromProduct";
import { displayOptionName, OPTION_NAMES_AR, type OptionNameKey } from "@/lib/optionNameDisplay";
import { translations } from "@/i18n.data";

const ARABIC = /[؀-ۿ]/;

function leaves(tree: unknown, path = ""): Array<[string, unknown]> {
  if (typeof tree !== "object" || tree === null) return [[path, tree]];
  return Object.entries(tree as Record<string, unknown>).flatMap(([key, value]) =>
    leaves(value, path ? `${path}.${key}` : key),
  );
}

describe("the hub dictionary", () => {
  it("has an English line for every Arabic one, written in English", () => {
    const arabic = new Map(leaves(ar));
    const english = new Map(leaves(en));
    expect([...english.keys()].sort()).toEqual([...arabic.keys()].sort());
    const bad = [...english].filter(
      ([, value]) => typeof value !== "string" || !value.trim() || ARABIC.test(value),
    );
    expect(bad).toEqual([]);
  });

  it("knows every option name the shop writes, in the hub and in the shop's own table", () => {
    for (const [key, arabic] of Object.entries(OPTION_NAMES_AR) as [OptionNameKey, string][]) {
      expect(ar.optionNames[key]).toBe(arabic);
      const row = translations[arabic];
      expect(row?.en, arabic).toBeTruthy();
      expect(row?.ku, arabic).toBeTruthy();
      expect(row?.tr, arabic).toBeTruthy();
    }
  });
});

describe("an option name on screen", () => {
  const english = (name: string) => displayOptionName(name, (key) => en.optionNames[key]);

  it("reads a compound name part by part", () => {
    expect(english("حساب أوفلاين — عادي")).toBe("Offline Account — Standard");
    expect(english("حساب أونلاين — مع الإضافات")).toBe("Online Account — With Add-ons");
    expect(english("حساب اوفلاين / عادي")).toBe("Offline Account / Standard");
    expect(english("اللعبة مع الإضافات")).toBe("Game with add-ons");
  });

  it("leaves free text, and half-known names, exactly as stored", () => {
    expect(english("نسخة اليابان")).toBe("نسخة اليابان");
    expect(english("حساب أوفلاين — نسخة اليابان")).toBe("حساب أوفلاين — نسخة اليابان");
    expect(english("Deluxe + Pass")).toBe("Deluxe + Pass");
  });

  it("keeps the admin's Arabic on the Arabic page, and reads an English-saved name in Arabic", () => {
    expect(hubOptionName("حساب اوفلاين", "ar")).toBe("حساب اوفلاين");
    expect(hubOptionName("Offline Account", "ar")).toBe("حساب أوفلاين");
  });
});

describe("the buy sheet's options", () => {
  const product = {
    id: "p1",
    title: "ماريو كارت 8 ديلوكس",
    titleEn: "Mario Kart 8 Deluxe",
    price: 20000,
    options: [{ id: "opt_off", name: "حساب أوفلاين", description: "حساب مشترك", price: 20000 }],
    types: [
      { id: "typ_base", name: "حساب أوفلاين — عادي", optionId: "opt_off", price: 20000 },
      { id: "typ_dlc", name: "حساب أوفلاين — مع الإضافات", optionId: "opt_off", price: 30000 },
    ],
  };

  it("carry the stored Arabic name for the cart and an English label for the page", () => {
    const game = gameFromProduct(product, "en");
    expect(game.options?.[0]).toMatchObject({
      name: "حساب أوفلاين",
      label: "Offline Account",
      description: "Shared account",
    });
    expect(game.types?.map((type) => [type.name, type.label])).toEqual([
      ["حساب أوفلاين — عادي", "Offline Account — Standard"],
      ["حساب أوفلاين — مع الإضافات", "Offline Account — With Add-ons"],
    ]);
    expect(game.editions?.map((edition) => edition.name)).toEqual([
      "Offline Account — Standard",
      "Offline Account — With Add-ons",
    ]);
  });

  it("are untouched on the Arabic page", () => {
    const game = gameFromProduct(product, "ar");
    expect(game.types?.map((type) => type.label)).toEqual([
      "حساب أوفلاين — عادي",
      "حساب أوفلاين — مع الإضافات",
    ]);
  });
});
