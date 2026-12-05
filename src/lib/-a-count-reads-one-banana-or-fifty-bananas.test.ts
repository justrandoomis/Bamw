/**
 * The word after a number agrees with it.
 *
 * «50 موزة» is right in Arabic, and Kurdish and Turkish keep a noun singular
 * after a number too, but English read "50 banana". `trCount()` takes a row's
 * `en_other` for any count but one; every other language reads as `tr()` does.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ensureLanguageAssets, trCount, useI18n } from "@/i18n";

describe("a count reads one banana or fifty bananas", () => {
  beforeAll(async () => {
    await ensureLanguageAssets("en");
  });
  afterAll(() => useI18n.setState({ lang: "ar" }));

  it("agrees with the number in English", () => {
    useI18n.setState({ lang: "en" });
    expect(trCount(1, "موزة")).toBe("banana");
    expect(trCount(50, "موزة")).toBe("bananas");
    expect(trCount(0, "تذكرة")).toBe("tickets");
    expect(trCount(1, "لعبة")).toBe("game");
    expect(trCount(1200, "لعبة")).toBe("games");
  });

  it("falls back to the plain row where a language has no plural", () => {
    useI18n.setState({ lang: "ku" });
    expect(trCount(50, "تذكرة")).toBe("بلیت");
    useI18n.setState({ lang: "en" });
    expect(trCount(3, "رصيدك")).toBe("Your balance");
  });

  it("leaves Arabic as it is", () => {
    useI18n.setState({ lang: "ar" });
    expect(trCount(50, "موزة")).toBe("موزة");
  });
});
