// Explicit opt-in, local-only fixture for the dev server and browser checks.
// Never overwrite a developer's store, or clean up a modified fixture.
import { readFile, writeFile, unlink } from "node:fs/promises";
const root = new URL("../.data/", import.meta.url);
const { products } = JSON.parse(
  await readFile(new URL("search-cover/fixtures/catalogue.json", root), "utf8"),
);
const titles = [
  ["The Legend of Zelda: Breath of the Wild", "أسطورة زيلدا"],
  ["Mario Kart 8 Deluxe", "ماريو كارت ٨"],
  ["Super Mario Odyssey", "سوبر ماريو"],
  ["Nintendo eShop Gift Card", "بطاقة شحن نينتندو"],
  ["The Legend of Zelda: Tears of the Kingdom", "زيلدا"],
].map(([title, titleAr], i) => ({
  id: "title-" + i,
  title,
  titleEn: title,
  titleAr,
  stock: 10,
  price: 7000,
  categoryId: i === 3 ? "cat_gift_cards" : "cat_nintendo",
  platform: i === 4 ? "switch2" : "switch1",
  kind: i === 3 ? "gift_card" : "game",
  types: i === 3 ? undefined : products[0].types,
}));
const store = JSON.stringify({
  products: [...products, ...titles].map((p) => ({
    status: "active",
    isActive: true,
    stock: 10,
    slug: p.id,
    categoryId: "cat_nintendo",
    ...p,
  })),
  banners: [],
  categories: [],
  bundles: [],
  settings: {},
  notifications: [],
  musicList: [],
  gameRequests: [],
  discTrades: [],
  problemSolutions: [],
});
const file = new URL("store.json", root);
if (process.argv[2] === "--prepare") {
  await writeFile(file, store, { flag: "wx" });
  console.log("Created the local search fixture.");
} else if (process.argv[2] === "--clean") {
  if ((await readFile(file, "utf8")) !== store)
    throw new Error("Local store is not the original search fixture. Left unchanged.");
  await unlink(file);
  console.log("Removed the local search fixture.");
} else throw new Error("Use --prepare or --clean");
