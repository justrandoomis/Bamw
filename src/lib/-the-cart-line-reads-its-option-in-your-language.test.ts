/**
 * A cart line names its option in the shopper's language.
 *
 * The line is saved with the product's own names — «حساب أوفلاين / عادي» — and
 * keeps them: checkout re-reads the option from the catalogue and staff read
 * the Arabic. `trOptionName()` is only how the cart shows them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ensureLanguageAssets, trOptionName, useI18n } from "@/i18n";

describe("the cart line reads its option in your language", () => {
  beforeAll(async () => {
    await ensureLanguageAssets("en");
    await ensureLanguageAssets("ku");
    await ensureLanguageAssets("tr");
  });
  afterAll(() => useI18n.setState({ lang: "ar" }));

  it("reads the shop's names in English, Kurdish and Turkish", () => {
    useI18n.setState({ lang: "en" });
    expect(trOptionName("حساب أوفلاين / حساب أوفلاين — عادي")).toBe(
      "Offline Account / Offline Account — Standard",
    );
    useI18n.setState({ lang: "ku" });
    expect(trOptionName("حساب أونلاين")).toBe("ئەکاونتی ئۆنلاین");
    useI18n.setState({ lang: "tr" });
    expect(trOptionName("اللعبة مع الإضافات")).toBe("Eklentili oyun");
  });

  it("shows free text as it was typed", () => {
    useI18n.setState({ lang: "en" });
    expect(trOptionName("نسخة اليابان")).toBe("نسخة اليابان");
  });

  it("leaves Arabic as written, and reads a line saved in English back in Arabic", () => {
    useI18n.setState({ lang: "ar" });
    expect(trOptionName("حساب اوفلاين")).toBe("حساب اوفلاين");
    expect(trOptionName("Offline Account")).toBe("حساب أوفلاين");
  });
});
