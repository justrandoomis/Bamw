/**
 * Which products a chat message is about.
 *
 * The shop's own search (`lib/search`) knows that «سماش» is Super Smash Bros.,
 * that «زلدا» is Zelda and what people abbreviate. The assistant had a second,
 * weaker matcher of its own and never asked it. The search expects a name
 * though, and a chat message is a sentence, so the sentence is taken off first
 * and what is left is looked up: whole, then in shorter and shorter runs.
 */
import { buildProductIndex, searchProducts, type IndexedProduct } from "../search/products";
import { norm } from "./normalize";
import type { SafeProduct } from "./types";

/** Words of a question that are never a game's name. Compared after `norm`. */
const SENTENCE = new Set(
  `اريد اريدها اريده ابي ابغي ابغى احتاج ممكن بليز رجاء لو سمحت سمحتو فضلك من في على الى عن مع او و يا اذا هم
   هل اكو ماكو عندكم عدكم عندك عدك عندنا موجود موجوده متوفر متوفره متوفرات يتوفر تتوفر متاح متاحه باقي بقى
   سعر السعر سعره سعرها سعركم اسعار الاسعار بكم كم شكد شكدها بيش بيشها شنو شنهو شلون كيف متى شوكت ليش وين منين يمته
   هاي هذا هذه هذي هذن ذاك ذيج هسه الان اليوم باچر باجر بعد بعده بعدها لحد لسه قبل
   لعبه اللعبه لعبة العاب الالعاب العب نلعب تلعب يلعب جهاز الجهاز نسخه نسخة النسخه نسختين
   حساب الحساب حسابات الحسابات اوفلاين الاوفلاين اونلاين الاونلاين اوف اون لاين مشترك خاص عادي
   اشتري اشتريها اشتريه اشتريهم شراء اطلب اطلبها طلب الطلب اخذ اخذها اخذت اكدر اقدر تكدر يكدر يصير
   ادفع الدفع دفع كاش استلام الاستلام عند زين محفظه المحفظه توصيل التوصيل توصلون تسليم التسليم
   تشتغل يشتغل تعمل يعمل تركب يركب نزلت نازله تنزل ينزل صدرت تصدر مسبق حجز احجز احجزها
   سويتش السويتش سويج سوتش نينتندو ننتندو لايت جديد جديده احدث اخر حلو حلوه زين زينه زينه خوش كلش افضل احسن
   فرق الفرق بين ضمان الضمان اصليه اصلي نفس شي لا نعم مو غير بس هو هي هم انا اني انت انتو احنا
   صديقي اخوي اخي حبيبي عيني استاذ ابني ويا وياه وياكم مال مالت حق تبع لي له لها الي اللي
   واحد وحده ارخص اغلى باقه باقات بكج عرض عروض خصم تخفيض
   سلام مرحبا هلو شكرا تمام بالموقع الموقع المتجر بالمتجر عدد نفر شخص
   paid already maybe price prices cost how much is are it its the a an this that does do did can could you your i we my me to for of on in at and or
   have has got get buy want need like please pls plz game games account accounts offline online available stock sell
   work works working compatible run runs play plays with when where what which out release released pre order preorder
   switch nintendo console lite oled new good best any some there hello hi hey thanks warranty pay payment also about still
   would will if be not no yes ok get money digital physical version edition download
   نرخي نرخ چهنده چهند چه نده كرين بكرم ههيه هه يه يه ياري ياريه كه دهمهويت ئايا له بو ئهم ئه م من چون هه ژمار
   fiyat fiyati ne kadar var mi oyun oyunu kac para icin ve bu`
    .split(/\s+/)
    .map((word) => norm(word))
    .filter(Boolean),
);

/** Kurdish letters as the Arabic ones a title is written with. */
const arabicLetters = (value: string) =>
  value
    .replace(/[ۆ]/g, "و")
    .replace(/[ێ]/g, "ي")
    .replace(/[ە]/g, "ه")
    .replace(/[ڕ]/g, "ر")
    .replace(/[ڵ]/g, "ل")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

const isSentence = (word: string) => {
  if (SENTENCE.has(word)) return true;
  // «وزيلدا» keeps its name; «وبيش», «والسعر», «للجهاز», «بالحساب» are sentence.
  const bare = word.replace(/^(?:وال|بال|لل|فال|و|ف|ب|ل|ك)/, "");
  return bare !== word && (SENTENCE.has(bare) || SENTENCE.has(`ال${bare}`));
};

/** What is left of a message once the question around the name is taken off. */
export function nameWords(input: string): string[] {
  return norm(arabicLetters(input))
    .split(" ")
    .filter((word) => word && !isSentence(word))
    .map((word) =>
      // «وبوكيمون»: the «and» belongs to the sentence. Only when a real word is left.
      /^و\p{L}{4,}/u.test(word) && !/^و(?:ور|اي|ار|ند|يتش)/u.test(word) ? word.slice(1) : word,
    );
}

/*
  One index per product list, kept while the list is. The server hands the
  same filtered array to every message until the catalogue changes (see
  `support-context.server.ts`); a list seen once costs one build.
*/
const indexes = new WeakMap<object, IndexedProduct[]>();
function indexOf(products: readonly SafeProduct[]): IndexedProduct[] {
  let index = indexes.get(products);
  if (!index) {
    index = buildProductIndex(
      products.map((product) => ({
        id: product.id,
        title: product.titleEn ?? product.title,
        titleAr: product.title,
        titleEn: product.titleEn,
        genre: product.genre,
        publisher: product.publisher,
        sales: product.rank,
        safe: product,
      })),
    );
    indexes.set(products, index);
  }
  return index;
}

/** A name's numbers decide between its parts: «ماريو كارت 8» is not the next one. */
const numbers = (value: string) => value.match(/\d+/g) ?? [];

/*
  The search scores a full match near 1 and a name it knows half of near 0.5
  («ماريو بارتي» → Mario Kart). The second is «something like it», never «it».
*/
const SURE = 0.6;
const SURE_ONE_WORD = 0.8;

function lookUp(
  query: string,
  products: readonly SafeProduct[],
  limit: number,
  sure = SURE,
): { products: SafeProduct[]; near: SafeProduct[] } {
  const results = searchProducts(indexOf(products), query, { limit: 8 });
  const best = results[0];
  if (!best) return { products: [], near: [] };
  if (best.score < sure) {
    const near = results.slice(0, 2).map((row) => row.product["safe"] as SafeProduct);
    return { products: [], near };
  }
  let rows = results.filter((row) => row.score >= best.score * 0.86);
  const asked = numbers(query);
  if (asked.length) {
    const exact = rows.filter((row) => {
      const product = row.product["safe"] as SafeProduct;
      const has = numbers(`${product.title} ${product.titleEn ?? ""}`);
      return asked.every((n) => has.includes(n));
    });
    if (exact.length) rows = exact;
  }
  return {
    products: rows.slice(0, limit).map((row) => row.product["safe"] as SafeProduct),
    near: [],
  };
}

export interface Found {
  products: SafeProduct[];
  /** the name that was asked about and matched nothing, as it was typed */
  missing?: string;
  /** what the shop has that is something like `missing` */
  near?: SafeProduct[];
}

/** «سويتش 2», «switch 1», «OLED» say which console, not which game. */
const CONSOLE =
  /(?:على\s+)?(?:نينتندو\s+)?(?:ال)?(?:سويتش|سويج|سوتش|switch|nintendo\s+switch)\s*(?:[12١٢]\b|٢|١|lite|لايت|oled|اوليد)?/giu;

/** The typed words around what matched nothing: «جي تي اي 6», not its normalised half. */
function asTyped(input: string, words: string[]): string {
  const typed = input.split(/\s+/).filter(Boolean);
  const wanted = new Set(words);
  const at = typed.flatMap((word, index) =>
    norm(arabicLetters(word))
      .split(" ")
      .some((part) => wanted.has(part) || wanted.has(part.replace(/^و/, "")))
      ? [index]
      : [],
  );
  const run = at.length ? typed.slice(at[0], at[at.length - 1]! + 1) : words;
  return run
    .join(" ")
    .replace(/[؟?!.,،]+/g, "")
    .trim()
    .slice(0, 40);
}

/**
 * The products a message names, best first. `missing` is set when the message
 * names something and the shop has nothing called that.
 */
export function matchProducts(input: string, products: readonly SafeProduct[], limit = 4): Found {
  if (!products.length) return { products: [] };
  const words = nameWords(input.replace(CONSOLE, " "));
  if (!words.some((word) => /\p{L}{2,}/u.test(word))) return { products: [] };

  const whole = lookUp(words.join(" "), products, limit);
  if (whole.products.length) return { products: whole.products };

  /*
    The sentence had a word this file does not know. Shorter runs of it, the
    longest first; a short word alone proves nothing.
  */
  const found: SafeProduct[] = [];
  const used = new Set<number>();
  for (let size = Math.min(words.length - 1, 5); size >= 1; size -= 1) {
    for (let at = 0; at + size <= words.length; at += 1) {
      const span = Array.from({ length: size }, (_, i) => at + i);
      if (span.some((i) => used.has(i))) continue;
      const run = span.map((i) => words[i]!);
      if (size === 1 && run[0]!.length < 4) continue;
      const hit = lookUp(run.join(" "), products, size === 1 ? 2 : limit, size === 1 ? SURE_ONE_WORD : SURE);
      if (!hit.products.length) continue;
      for (const product of hit.products) if (!found.includes(product)) found.push(product);
      for (const i of span) used.add(i);
    }
  }
  if (found.length) return { products: found.slice(0, limit) };
  return {
    products: [],
    missing: asTyped(input, words),
    ...(whole.near.length ? { near: whole.near } : {}),
  };
}

/* ------------------------------------------------------------- suggestions */

/** What a customer calls a kind of game → words the catalogue files it under. */
const GENRES: { said: RegExp; filed: RegExp; ar: string; en: string; ku: string; tr: string }[] = [
  { said: /سباق|سيارات|racing|\brace\b|car game|پيشبركي|yaris/, filed: /سباق|racing/i, ar: "سباق", en: "racing", ku: "پێشبڕکێ", tr: "yarış" },
  { said: /رياض|كره قدم|كره القدم|فوتبول|football|soccer|sports?\b|وهرزش|spor\b/, filed: /رياض|sport/i, ar: "رياضة", en: "sports", ku: "وەرزش", tr: "spor" },
  { said: /قتال|مصارعه|fighting|شهر\b/, filed: /قتال|fight/i, ar: "قتال", en: "fighting", ku: "شەڕ", tr: "dövüş" },
  { said: /مغامر|adventure|سهرکيشي|macera/, filed: /مغامر|adventure/i, ar: "مغامرات", en: "adventure", ku: "سەرکێشی", tr: "macera" },
  { said: /رعب|تخوف|مرعب|horror|scary|korku/, filed: /رعب|horror/i, ar: "رعب", en: "horror", ku: "ترسناک", tr: "korku" },
  { said: /اطفال|للاطفال|جاهل|ابني الصغير|\bkids?\b|children|مندال|cocuk/, filed: /اطفال|أطفال|عائل|kids|famil|party|حفل/i, ar: "أطفال وعائلة", en: "family", ku: "منداڵان", tr: "aile" },
  { said: /جماعي|تعاوني|لشخصين|لنفرين|multiplayer|co.?op|party|2 players|two players/, filed: /حفل|جماعي|تعاون|party|co.?op|multiplayer/i, ar: "لعب جماعي", en: "multiplayer", ku: "بەکۆمەڵ", tr: "çok oyunculu" },
  { said: /اكشن|action/, filed: /اكشن|أكشن|action/i, ar: "أكشن", en: "action", ku: "ئەکشن", tr: "aksiyon" },
  { said: /الغاز|ذكاء|puzzle|bulmaca/, filed: /الغاز|ألغاز|puzzle/i, ar: "ألغاز", en: "puzzle", ku: "مەتەڵ", tr: "bulmaca" },
  { said: /ار بي جي|تقمص|\brpg\b|role.?playing/, filed: /تقمص|rpg|role/i, ar: "تقمص أدوار", en: "RPG", ku: "ئار پی جی", tr: "RPG" },
];

export interface Picks {
  products: SafeProduct[];
  genre?: { ar: string; en: string; ku: string; tr: string };
}

const IS_GAME = new Set(["game", "account", "offline_account", "online_account", "physical"]);

/** What sells and can be bought now, of the kind that was asked for. */
export function recommend(input: string, products: readonly SafeProduct[], limit = 3): Picks {
  const said = norm(input);
  const genre = GENRES.find((row) => row.said.test(said));
  const games = products.filter(
    (product) =>
      IS_GAME.has(product.kind) &&
      product.price > 0 &&
      (product.availability === undefined || product.availability === "available"),
  );
  const fits = genre
    ? games.filter((product) =>
        genre.filed.test(`${product.genre ?? ""} ${(product.tags ?? []).join(" ")}`),
      )
    : games;
  const sorted = [...fits].sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
  return { products: sorted.slice(0, limit), ...(genre ? { genre } : {}) };
}

/** «اكسسوارات», «games»: a shelf, not a name. */
export function shelf(input: string, products: readonly SafeProduct[], limit = 3): SafeProduct[] {
  const said = norm(input);
  const kind = /اكسسوار|ملحقات|accessor|aksesuar|ييكسسوار/.test(said)
    ? ["accessory"]
    : /اجهزه|جهاز سويتش|consoles?\b|ئاميره?كان/.test(said)
      ? ["hardware", "device"]
      : undefined;
  if (!kind) return [];
  return products
    .filter((product) => kind.includes(product.kind) && product.availability !== "coming")
    .sort(
      (a, b) =>
        Number(b.availability === "available") - Number(a.availability === "available") ||
        (b.rank ?? 0) - (a.rank ?? 0),
    )
    .slice(0, limit);
}
