import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureLanguageAssets } from "@/i18n";
import { translations } from "@/i18n.data";
import { brandName, pageTitle, titleWithBrand } from "@/lib/pageTitle";

const ROUTES = join(process.cwd(), "src", "routes");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
  });
}

/** Every literal title a route hands to pageTitle(). */
function literalTitles(): { file: string; title: string }[] {
  return routeFiles(ROUTES).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/pageTitle\(\s*"([^"]+)"/g)].map((m) => ({
      file,
      title: m[1]!,
    })),
  );
}

describe("the tab speaks the reader's language", () => {
  beforeAll(async () => {
    await ensureLanguageAssets("en");
    await ensureLanguageAssets("tr");
  });

  it("leaves an Arabic title as it is for an Arabic reader", () => {
    expect(pageTitle("سلة المشتريات — بنانا ستور", "ar")).toBe("سلة المشتريات — بنانا ستور");
  });

  it("translates each part and names the shop Bananto outside Arabic", () => {
    expect(pageTitle("سلة المشتريات — بنانا ستور", "en")).toBe("Shopping cart — Bananto");
    expect(pageTitle("الموز والمسابقات — بنانتو", "tr")).toBe("Muzlar ve yarışmalar — Bananto");
  });

  it("puts the brand after a name in the reader's language", () => {
    expect(titleWithBrand("Mario Kart 8 Deluxe", "en")).toBe("Mario Kart 8 Deluxe — Bananto");
    expect(titleWithBrand("Mario Kart 8 Deluxe", "ar")).toBe("Mario Kart 8 Deluxe — بنانا ستور");
    expect(brandName("ku")).toBe("Bananto");
  });

  it("finds titles in the routes, so the next check is not vacuous", () => {
    expect(literalTitles().length).toBeGreaterThan(20);
  });

  it("has English for every part of every route title", () => {
    const missing = literalTitles().flatMap(({ file, title }) =>
      title
        .split(" — ")
        .map((part) => part.trim())
        .filter((part) => part !== "بنانا ستور" && part !== "بنانتو")
        .filter((part) => !translations[part]?.en)
        .map((part) => `${file}: ${part}`),
    );
    expect(missing).toEqual([]);
  });
});
