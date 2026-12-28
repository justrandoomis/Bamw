import { expect, it } from "vitest";
import { catalogueIndex, searchProducts } from "./products";
import { searchStorefront } from "./storefront";

const titles = [
  "Mario Kart 8 Deluxe",
  "Super Mario Odyssey",
  "The Legend of Zelda: Breath of the Wild",
  "The Legend of Zelda: Tears of the Kingdom",
  "EA SPORTS FC 26",
  "Pokemon Scarlet",
  "Metroid Dread",
  "Splatoon 3",
  "Animal Crossing: New Horizons",
  "Xenoblade Chronicles 2",
];
const queries = [
  "ماريو كارت ٨",
  "BOTW",
  "zelad",
  "ماريو حساب أونلاين",
  "زيلدا سويتش ٢",
  "FC 25",
  "z",
  "غسالة",
];
const products = Array.from({ length: 1710 }, (_, i) => ({
  id: String(i),
  title: titles[i % 10]!,
  price: 7000,
  stock: 10,
  status: "active",
  categoryId: 1,
  kind: "game" as const,
  platform: i % 10 === 3 ? "switch2" : "switch1",
  types: [
    { id: "off", name: "حساب أوفلاين", price: 7000 },
    { id: "on", name: "حساب أونلاين", price: 18000 },
  ],
}));

/** BANANTO_SEARCH_BENCH=1 npm test -- storefront.bench.test.ts --silent=false --reporter=verbose */
it("compares the original 60 hits with all storefront matches on the same warm catalogue", () => {
  const index = catalogueIndex(products);
  const original = (q: string) => searchProducts(index, q, { limit: 60 });
  const storefront = (q: string) => searchStorefront(products, q).matches;
  expect(original("ماريو حساب أونلاين")).toHaveLength(0);
  expect(storefront("ماريو حساب أونلاين")).toHaveLength(342);
  expect(storefront("FC 25")).toHaveLength(0);
  if (!process.env.BANANTO_SEARCH_BENCH) return;
  for (const fn of [original, storefront]) {
    queries.forEach(fn);
    const durations = Array.from({ length: 50 }, () => {
      const t = performance.now();
      queries.forEach(fn);
      return (performance.now() - t) / queries.length;
    }).sort((a, b) => a - b);
    console.log(fn.name, { medianMs: durations[24], p95Ms: durations[47] });
  }
}, 30000);
