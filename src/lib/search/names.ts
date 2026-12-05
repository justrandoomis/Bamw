/**
 * What people call games, against what the catalogue calls them.
 *
 * Three tables, shared by the shop's own search (products.ts) and the Nintendo
 * games index (games-db.ts), so a word that finds a game in one finds it in
 * the other:
 *
 *   - `ARABIC_WORDS` — a franchise or title word as an Iraqi customer writes it
 *     in Arabic letters, and the English word(s) the catalogue uses. Most of
 *     the catalogue carries an English name and nothing else, so this is the
 *     bridge an Arabic query crosses. Several spellings per word, because
 *     nobody agrees whether "g" is غ, ج, ك or گ, or whether the short vowels
 *     get written.
 *   - `ABBREVIATIONS` — the short names players type: botw, mk8dx, ssbu, acnh.
 *   - The console and filler words («سويتش», «لعبة», «nintendo», «edition»)
 *     that say which shelf, not which game, and must not decide a ranking.
 *
 * Kept as plain data so it can sit in the search chunk and nowhere else; the
 * maps are built on first use, not at import.
 *
 * Unlisted Arabic spellings still have a chance twice over: `resolveArabicWord`
 * forgives one letter against a consonant-folded key, and the search itself
 * compares a transliteration of the Arabic against the English names
 * (`phoneticKey` in normalize.ts).
 */

import { editDistance, normalize } from "./normalize";

/*
  «spelling|spelling|…» → English. Keys are written naturally and folded with
  `normalize` when the map is built, so «أ»/«ة»/«ى» in a key are fine. A key
  may be two or three words run together («كولاوفديوتي»): the planner tries
  each run of adjacent typed words joined without spaces before it tries the
  words one by one.

  Deliberately left out: Arabic words that are also everyday words and would
  turn a sentence into a game — «غير» (other) for "gear", «دوم» (always, in
  Iraqi) for "doom", «ليك» (for you) for "league".
*/
const ARABIC_SOURCE: ReadonlyArray<readonly [string, string]> = [
  // — Nintendo's own
  ["زيلدا|زلدا|زيلده|زلده|زيلدة|زيلداا|الزيلدا", "zelda"],
  ["ماريو|مريو|ماريوو|ماريوا", "mario"],
  ["لويجي|لويجى|لوجي|لويغي|لويچي|لويجيز", "luigi"],
  ["يوشي|يوشى|يوشيي", "yoshi"],
  ["واريو|وايريو", "wario"],
  ["بيتش|بيج", "peach"],
  ["باوزر|بوزر|باوسر", "bowser"],
  ["دونكي|دونكى|دنكي|دونكيي|دانكي", "donkey"],
  ["كونج|كونغ|كنج|كونگ|كونك|كنغ", "kong"],
  ["دونكيكونج|دونكيكونغ|دنكيكونج", "donkey kong"],
  ["بانانزا|بنانزا", "bananza"],
  ["بوكيمون|بوكمون|بوكيمن|بوكيموون|بوكيمو|پوكيمون|بوكيمان|بوكي مون|بوكمن", "pokemon"],
  ["بيكاتشو|بيكاشو|بيكاتشوو|بيكتشو|بيكاچو", "pikachu"],
  ["ايفي|ايڤي", "eevee"],
  ["اركيوس|اركيس|ارسيوس|اركوس", "arceus"],
  ["سكارليت|سكارلت|سكارليط", "scarlet"],
  ["فايوليت|فيوليت|فايلت", "violet"],
  ["كيربي|كيربى|كربي|كيبي|كيربيي|كربى", "kirby"],
  ["ميترويد|ميترود|مترويد|ميتروويد|ميتريود", "metroid"],
  ["برايم|بريم", "prime"],
  ["دريد", "dread"],
  ["سبلاتون|سبلاتوون|سبلتون|سبلاتن|اسبلاتون", "splatoon"],
  ["سماش|سمش|سماشش|اسماش", "smash"],
  ["بروس|بروز|براذرز|برذرز|بروذرز", "bros"],
  ["التيميت|التميت|التمت|اولتيميت|التيمت|التيميط|اولتميت", "ultimate"],
  ["انيمال|انمال|اينمال|انيمل|انمل", "animal"],
  ["كروسنج|كروسنغ|كروسينج|كروسينغ|كروسنك|كروسن|كروسين|كروسنگ", "crossing"],
  ["انيمالكروسنج|انيمالكروسينج|انيمالكروسنغ", "animal crossing"],
  ["هورايزن|هورايزنز|هوريزن|هورايزون|هورايزونز", "horizons"],
  ["بيكمين|بيكمن|بكمين|بكمن|پيكمين", "pikmin"],
  ["زينوبليد|زينو بليد|زينوبلايد|اكسينوبليد|زنوبليد|زينوبلد|زينو", "xenoblade"],
  ["كرونيكلز|كرونكلز|كرونيكلس|كرونيكل|كرونكلس", "chronicles"],
  ["فاير|فايير|فايار", "fire"],
  ["امبلم|ايمبلم|امبليم|ايمبليم|امبلام|ايمبلام", "emblem"],
  ["فايرامبلم|فايرايمبلم|فايرامبليم", "fire emblem"],
  ["انجيج|انقيج|اينجيج", "engage"],
  ["بايونيتا|بايونتا|بايونيته|بيونيتا", "bayonetta"],
  ["ستار|استار", "star"],
  ["فوكس", "fox"],
  ["اوديسي|اوديسا|اوديسيي|اودسي", "odyssey"],
  ["وندر|ووندر|واندر", "wonder"],
  ["بارتي|پارتي|بارتى", "party"],
  ["جامبوري|جمبوري", "jamboree"],
  ["ميكر|ميكير|ميكار", "maker"],
  ["وورلد|ورلد|وورد|ويرلد|وورلدد", "world"],
  ["ديلوكس|دلوكس|ديلكس|ديلوكسس", "deluxe"],
  ["سوبر|سوبار|سبر|سوپر", "super"],
  ["كارت|كارط|كارتت", "kart"],
  ["ماريوكارت|ماريو كارت|مريوكارت", "mario kart"],
  ["لينك", "link"],
  ["هايرول|هيرول|هايرل|هاي رول", "hyrule"],
  ["وريورز|واريورز|ووريرز|وريرز", "warriors"],
  ["بريث|برث|بريذ", "breath"],
  ["وايلد|وايلدد|وايلدز", "wild"],
  ["تيرز|تيرس|تييرز", "tears"],
  ["كينغدم|كنجدم|كينجدم|كنغدم|كينگدم|كنكدم", "kingdom"],
  ["اوكارينا|اوكرينا|اوكارنا", "ocarina"],
  ["سكايوورد|سكاي وورد|سكايورد", "skyward"],
  ["سورد|سوورد", "sword"],
  ["شيلد|شيلدد", "shield"],
  ["اسطوره|الاسطوره", "legend"],
  ["ليجند|ليجيند|ليغند|لجند|ليجن", "legend"],
  ["ليجندز|ليجيندز|ليغندز|لجندز|ليجندس", "legends"],
  ["ارمز", "arms"],
  ["بانجو", "banjo"],
  ["اميبو|اميبوو|أميبو", "amiibo"],

  // — everyone else's
  ["سونيك|سونك|سونيگ|سونيكك", "sonic"],
  ["شادو", "shadow"],
  ["ماينكرافت|ماين كرافت|ماينكرفت|مينكرافت|ماينكراف|ماينكرافط|مينكرفت|ماينكرافتت", "minecraft"],
  ["ماين", "minecraft"],
  ["كرافت|كرفت", "craft"],
  ["دنجنز|دانجنز|دنجن", "dungeons"],
  ["فيفا|فيفاا", "fifa|ea sports fc"],
  ["اي اف سي|ايه اف سي|اي اي اف سي|ايافسي", "ea sports fc"],
  ["سبورتس|سبورت|اسبورتس", "sports"],
  ["فورتنايت|فورت نايت|فورتنيت|فورتنايط|فورتنات", "fortnite"],
  ["كول اوف ديوتي|كولاوفديوتي|كول اف ديوتي|كول اوف دوتي", "call of duty"],
  ["كول|كال", "call"],
  ["ديوتي|دوتي|ديوتى", "duty"],
  ["ريزدنت|رزدنت|ريزيدنت|رزيدنت|ريزدينت|رزدينت|ريسدنت|رزدنط", "resident"],
  ["ايفل|ايفيل|ايڤل|ايفلل", "evil"],
  ["كراش|كرش|كراشش", "crash"],
  ["بانديكوت|بانديكووت|بنديكوت", "bandicoot"],
  ["سبايرو|سبيرو", "spyro"],
  ["رايمان|ريمان|راي مان", "rayman"],
  ["رابيدز|رابيدس|رابدز|رابيد", "rabbids"],
  ["مورتال|مورتل|مورتيل", "mortal"],
  ["كومبات|كومبت|كمبات|كومبط", "kombat"],
  ["ستريت|ستريط|استريت", "street"],
  ["فايتر|فايتير|فايتار", "fighter"],
  ["تيكن|تكن", "tekken"],
  ["دراغون|دراجون|دراكون|دراگون|دراغن|دراجن", "dragon"],
  ["بول", "ball"],
  ["دراغونبول|دراجونبول|دراكونبول", "dragon ball"],
  ["ناروتو|نارتو|ناروطو", "naruto"],
  ["شيبودن|شيبودين", "shippuden"],
  ["ون بيس|ونبيس|ون پيس", "one piece"],
  ["ون", "one"],
  ["بيس", "piece"],
  ["هاري|هري", "harry"],
  ["بوتر|پوتر|بوتير|بوطر", "potter"],
  ["هوغوارتس|هوجوارتس|هوقوارتس|هوكوارتس|هوغورتس", "hogwarts"],
  ["ليغاسي|ليجاسي|ليكاسي|ليغسي", "legacy"],
  ["ليغو|ليجو|ليقو|ليگو|ليكو|لييغو", "lego"],
  ["جست دانس|جستدانس|جاست دانس", "just dance"],
  ["جست|جاست", "just"],
  ["دانس|دانص|دانز", "dance"],
  ["اوفركوكد|اوفر كوكد|اوفركوك|اوفركوكيد|اوڤركوكد|اوفركوكت", "overcooked"],
  ["كابهيد|كاب هيد|كبهيد|كب هيد|كاپهيد", "cuphead"],
  ["هولو|هلو|هولوو", "hollow"],
  ["نايت|نايط|نايتت", "knight|night"],
  ["سيلكسونغ|سيلك سونغ|سلكسونغ|سيلكسونج", "silksong"],
  ["ستاردو|ستارديو|ستاردوو|ستارديوو", "stardew"],
  ["فالي|فالى|فلي|ڤالي", "valley"],
  ["ستاردوفالي|ستاردو فالي", "stardew valley"],
  ["ميتال|متال|ميتل", "metal"],
  ["جير|قير|گير", "gear"],
  ["سولد|سوليد", "solid"],
  ["بيوشوك|بايوشوك|بيو شوك|بايو شوك", "bioshock"],
  ["سكايرم|سكاي رم|سكيرم|سكايريم|اسكايرم", "skyrim"],
  ["ويتشر|ويچر|وتشر|ويتشير", "witcher"],
  ["دووم", "doom"],
  ["مونستر|مونيستر|مونستار|منستر", "monster"],
  ["هنتر|هانتر|هنتير", "hunter"],
  ["رايز", "rise"],
  ["ستوريز|ستوريس", "stories"],
  ["فاينل|فاينال|فينال", "final"],
  ["فانتسي|فانتازي|فانتاسي|فانتزي", "fantasy"],
  ["سايبربنك|سايبر بنك|سايبربانك", "cyberpunk"],
  ["هيدز|هاديس|هيديز", "hades"],
  ["سيلست|سيليست", "celeste"],
  ["اوكتوباث|اوكتوبث|اكتوباث", "octopath"],
  ["ترافلر|ترافيلر|ترافلير", "traveler"],
  ["بيرسونا|برسونا|پرسونا", "persona"],
  ["هارتس|هارتز", "hearts"],
  ["رينغ|رنغ|رينج|رنج", "ring"],
  ["فت|فيت", "fit"],
  ["ميغا|ميجا|ميكا", "mega"],
  ["مان", "man"],
  ["ميغامان|ميجامان", "mega man"],
  ["باكمان|باك مان|بكمان", "pac man"],
  ["تتريس|تيتريس|تيترس", "tetris"],
  ["شوفل|شوڤل", "shovel"],
  ["تيراريا|تراريا|تيرارا", "terraria"],
  ["روكيت|روكت", "rocket"],
  ["ليغ|ليج", "league"],
  ["اوفرواتش|اوفر واتش", "overwatch"],
  ["باتمان|بات مان|بتمان", "batman"],
  ["سبايدرمان|سبايدر مان|سبايدر", "spider man"],
  ["مارفل|مارفيل|مارڤل", "marvel"],
  ["ديزني|دزني|ديزنى", "disney"],
  ["سبونج|سبونچ|سپونج", "spongebob"],
  ["سبونجبوب|سبونج بوب", "spongebob"],
  ["بوب", "spongebob"],
  ["ميكي|مكي", "mickey"],
  ["ريد ديد|ريدديد", "red dead"],
  ["ديد", "dead"],
  ["ريدمبشن|ريدمشن|ريدمبشين", "redemption"],
  ["اساسنز|اساسن|اساسينز|اساسنس", "assassins"],
  ["كريد|كرييد", "creed"],
  ["نيد", "need"],
  ["سبيد|سپيد", "speed"],
  ["دارك", "dark"],
  ["سولز|سولس", "souls"],
  ["الدن|ايلدن|ألدن", "elden"],
  ["ديجيمون|دجيمون|ديجمون", "digimon"],
  ["يوغي|يوجي|يوغي يو", "yu gi oh"],
  ["كاسلفانيا|كاسلڤانيا", "castlevania"],
  ["كونترا", "contra"],
  ["جي تي اي|جيتياي|جي تي ايه", "grand theft auto"],
  ["ان بي اي|انبياي|ان بي ايه", "nba"],
  ["دبليو دبليو اي|دبليودبليواي", "wwe"],
  ["بلانتس|بلانتز", "plants"],
  ["زومبيز|زومبيس|زومبي", "zombies"],
  ["نينجا|ننجا", "ninja"],
  ["تيرتلز|تيرتلس", "turtles"],
  ["كوكينج|كوكنج", "cooking"],
  ["فارمنج|فارمنغ|فارمينج", "farming"],
  ["سيميوليتر|سيموليتر|سيميوليتور", "simulator"],
  ["تو كي|توكي", "2k"],
  ["كاتان|كتان", "catan"],
  ["اوفر", "over"],
  ["لايف|لايڤ", "life"],
  ["بيبي", "baby"],
  ["دراجون كويست|دراغون كويست|دراغونكويست", "dragon quest"],
  ["كويست|كوست", "quest"],
  ["اوف", "of"],

  // — the shelf, not the game
  ["نينتندو|نينتيندو|ننتندو|نينتدو|نتندو|نينتيدو|نيتندو|نينتنتو", "nintendo"],
  ["سويتش|سويج|سوتش|سويچ|سوتج|سويش|سوتچ|سويتج|سويتچ|سوتيش", "switch"],
  ["لعبه|العاب|الالعاب|لعبات|ياري|يارييه|العابه", "game"],
  ["جزء|الجزء|بارت", "part"],
  ["اصدار|الاصدار|نسخه|النسخه|ايديشن|اديشن", "edition"],
];

/*
  Abbreviations, written as players write them. A value may hold several
  games, separated by «|» — «sv» is two games, and either one is right.
*/
const ABBREVIATION_SOURCE: Record<string, string> = {
  botw: "breath of the wild",
  totk: "tears of the kingdom",
  loz: "legend of zelda",
  eow: "echoes of wisdom",
  sshd: "skyward sword hd",
  oot: "ocarina of time",
  hwaoc: "hyrule warriors age of calamity",
  aoc: "hyrule warriors age of calamity",
  aoi: "hyrule warriors age of imprisonment",
  smash: "super smash bros",
  ssbu: "super smash bros ultimate",
  ssb: "super smash bros",
  mk: "mario kart",
  mk8: "mario kart 8 deluxe",
  mk8d: "mario kart 8 deluxe",
  mk8dx: "mario kart 8 deluxe",
  mkw: "mario kart world",
  mk1: "mortal kombat 1",
  mk11: "mortal kombat 11",
  smo: "super mario odyssey",
  smbw: "super mario bros wonder",
  sm3dw: "super mario 3d world",
  sm3das: "super mario 3d all stars",
  nsmbu: "new super mario bros u deluxe",
  smm2: "super mario maker 2",
  smp: "super mario party",
  smpj: "super mario party jamboree",
  ttyd: "thousand year door",
  lm2: "luigis mansion 2",
  lm3: "luigis mansion 3",
  dk: "donkey kong",
  dkc: "donkey kong country",
  dkcr: "donkey kong country returns",
  dkb: "donkey kong bananza",
  acnh: "animal crossing new horizons",
  ac: "animal crossing",
  pkmn: "pokemon",
  pkm: "pokemon",
  poke: "pokemon",
  pla: "pokemon legends arceus",
  plza: "pokemon legends z a",
  sv: "pokemon scarlet|pokemon violet",
  swsh: "pokemon sword|pokemon shield",
  bdsp: "pokemon brilliant diamond|pokemon shining pearl",
  lgpe: "pokemon lets go",
  xc: "xenoblade chronicles",
  xc1: "xenoblade chronicles definitive edition",
  xcde: "xenoblade chronicles definitive edition",
  xc2: "xenoblade chronicles 2",
  xc3: "xenoblade chronicles 3",
  xcx: "xenoblade chronicles x",
  fe: "fire emblem",
  fe3h: "fire emblem three houses",
  fee: "fire emblem engage",
  mp4: "metroid prime 4",
  mpr: "metroid prime remastered",
  kfl: "kirby and the forgotten land",
  splat: "splatoon",
  bde: "bayonetta",
  bayo: "bayonetta",
  gta: "grand theft auto",
  cod: "call of duty",
  rdr: "red dead redemption",
  rdr2: "red dead redemption 2",
  nba2k: "nba 2k",
  fc: "ea sports fc",
  eafc: "ea sports fc",
  ff: "final fantasy",
  ffcc: "final fantasy crystal chronicles",
  sf6: "street fighter 6",
  dbz: "dragon ball z",
  dbfz: "dragon ball fighterz",
  dbx2: "dragon ball xenoverse 2",
  kh: "kingdom hearts",
  mh: "monster hunter",
  mhr: "monster hunter rise",
  mhgu: "monster hunter generations ultimate",
  mhs: "monster hunter stories",
  mhs2: "monster hunter stories 2",
  p5r: "persona 5 royal",
  p5s: "persona 5 strikers",
  p3r: "persona 3 reload",
  p4g: "persona 4 golden",
  smt: "shin megami tensei",
  smtv: "shin megami tensei v",
  hk: "hollow knight",
  hkss: "hollow knight silksong",
  pvz: "plants vs zombies",
  tmnt: "teenage mutant ninja turtles",
  nfs: "need for speed",
  dq: "dragon quest",
  dq11: "dragon quest xi",
  dqxi: "dragon quest xi",
  ctr: "crash team racing",
  jd: "just dance",
  mc: "minecraft",
  mcd: "minecraft dungeons",
  ow: "overwatch",
  ac3: "assassins creed iii",
  mgs: "metal gear solid",
};

const ROMAN = [
  "",
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
  "xvi",
];

/* Numbered families, written as one token: ff7, re4, fc25, fifa23, nba2k25. */
function numberedAbbreviations(target: Record<string, string>): void {
  for (let n = 1; n <= 16; n += 1) {
    target[`ff${n}`] ??= n > 1 ? `final fantasy ${ROMAN[n]}|final fantasy ${n}` : "final fantasy";
  }
  for (let n = 2; n <= 9; n += 1) target[`re${n}`] ??= `resident evil ${n}`;
  for (let n = 23; n <= 28; n += 1) {
    target[`fc${n}`] ??= `ea sports fc ${n}`;
    target[`nba2k${n}`] ??= `nba 2k${n}`;
    target[`2k${n}`] ??= `2k${n}`;
  }
  for (let n = 18; n <= 23; n += 1) target[`fifa${n}`] ??= `fifa ${n}`;
}

/* Words that name the shelf or the format rather than a game. */
const CONSOLE_SOURCE = ["nintendo", "switch", "switch2", "switch1", "ns", "ns2", "nsw"];
const FILLER_SOURCE = ["game", "games", "edition", "part", "version", "the"];

/*
  What an Iraqi customer types around a game's name: «اريد زيلدا», «عدكم
  ماريو؟», «سعر فيفا». The name is the query; these must not be required of a
  product, or «ريد زيلدا» finds nothing.
*/
const ARABIC_FILLER_SOURCE = [
  "اريد",
  "ريد",
  "ابي",
  "ابغي",
  "ابغى",
  "اريدها",
  "عندكم",
  "عدكم",
  "عدك",
  "موجود",
  "موجوده",
  "متوفر",
  "متوفره",
  "سعر",
  "بكم",
  "شكد",
  "كم",
  "ممكن",
  "بليز",
  "رجاء",
  "رجاءا",
  "لو",
  "او",
  "مال",
  "حق",
];

/* ---------------------------------------------------------------- maps */

interface NameTables {
  arabic: Map<string, string[]>;
  /** Consonant-folded key → the keys it came from, for spellings nobody listed. */
  folded: Map<string, string[]>;
  foldedKeys: string[];
  abbreviations: Map<string, string[]>;
  console: Set<string>;
  filler: Set<string>;
  arabicFiller: Set<string>;
}

let tables: NameTables | null = null;

function build(): NameTables {
  const arabic = new Map<string, string[]>();
  const folded = new Map<string, string[]>();
  for (const [spellings, english] of ARABIC_SOURCE) {
    const meanings = english
      .split("|")
      .map((m) => normalize(m))
      .filter(Boolean);
    for (const spelling of spellings.split("|")) {
      const key = normalize(spelling).replace(/ /g, "");
      if (!key) continue;
      const known = arabic.get(key) ?? [];
      for (const meaning of meanings) if (!known.includes(meaning)) known.push(meaning);
      arabic.set(key, known);
      const loose = foldArabicConsonants(key);
      const siblings = folded.get(loose) ?? [];
      if (!siblings.includes(key)) siblings.push(key);
      folded.set(loose, siblings);
    }
  }
  const source: Record<string, string> = { ...ABBREVIATION_SOURCE };
  numberedAbbreviations(source);
  const abbreviations = new Map<string, string[]>();
  for (const [short, long] of Object.entries(source)) {
    abbreviations.set(
      short,
      long.split("|").map((m) => normalize(m)),
    );
  }
  return {
    arabic,
    folded,
    foldedKeys: [...folded.keys()],
    abbreviations,
    console: new Set(CONSOLE_SOURCE),
    filler: new Set(FILLER_SOURCE),
    arabicFiller: new Set(ARABIC_FILLER_SOURCE.map((word) => normalize(word))),
  };
}

function names(): NameTables {
  return (tables ??= build());
}

/*
  Letters Iraqi spellings of English names swap freely, folded together: "g"
  is written غ, ج, ك, ق or گ; "t" ط or ت; "s" ص or س. Used only to look a word
  up in this file's own table, never to compare it with a title.
*/
const CONSONANT_CLASSES: Record<string, string> = {
  غ: "ك",
  ج: "ك",
  گ: "ك",
  ق: "ك",
  چ: "ش",
  ط: "ت",
  ص: "س",
  ث: "س",
  ض: "د",
  ظ: "ز",
  ذ: "ز",
  پ: "ب",
  ڤ: "ف",
  ى: "ي",
};

export function foldArabicConsonants(word: string): string {
  let out = "";
  for (const char of word) out += CONSONANT_CLASSES[char] ?? char;
  return out.replace(/(.)\1+/g, "$1");
}

const ARABIC_LETTER = /[؀-ۿ]/;

export function isArabicWord(word: string): boolean {
  return ARABIC_LETTER.test(word);
}

const PREFIXES = /^(?:وال|بال|لل|ال|و)(?=.{3,})/;

/**
 * The English the catalogue uses for one Arabic word (or a few, run
 * together), or nothing. `word` must already be `normalize`d and space-free.
 *
 * Exact first; then without «ال»/«و»; then the same with consonants folded
 * («كروسينغ» is «كروسينج»); then one letter off a folded key, but only when
 * that letter points at a single meaning — two different games one letter
 * apart is a guess, and a guess is worse than the transliteration fallback.
 */
export function resolveArabicWord(word: string, fuzzy = true): string[] | undefined {
  if (!word || !isArabicWord(word)) return undefined;
  const { arabic, folded, foldedKeys } = names();
  const direct = arabic.get(word);
  if (direct) return direct;
  const bare = word.replace(PREFIXES, "");
  if (bare !== word) {
    const stripped = arabic.get(bare);
    if (stripped) return stripped;
  }
  const loose = foldArabicConsonants(bare);
  const viaFold = folded.get(loose);
  if (viaFold) return arabic.get(viaFold[0]!);
  /*
    Not for a run of words, and not for anything with a digit: «جزء2» is one
    letter from «جزء», and the «2» was the point.
  */
  if (!fuzzy || loose.length < 4 || /\d/.test(loose)) return undefined;
  let found: string[] | undefined;
  for (const key of foldedKeys) {
    if (Math.abs(key.length - loose.length) > 1 || key.length < 4) continue;
    if (editDistance(loose, key, 1) > 1) continue;
    const meaning = arabic.get(folded.get(key)![0]!)!;
    if (found && found.join("|") !== meaning.join("|")) return undefined;
    found = meaning;
  }
  return found;
}

/** What a short name stands for, or nothing. `word` normalised, space-free. */
export function expandAbbreviation(word: string): string[] | undefined {
  return names().abbreviations.get(word);
}

/** «switch», «nintendo», «سويتش» — the shelf, not the game. Takes an English word. */
export function isConsoleWord(word: string): boolean {
  return names().console.has(word);
}

/** «game», «edition», «part» — say nothing about which game. Takes an English word. */
export function isFillerWord(word: string): boolean {
  return names().filler.has(word);
}

/** «اريد», «عدكم», «سعر» — the sentence around a name. Takes a normalised word. */
export function isArabicFillerWord(word: string): boolean {
  return names().arabicFiller.has(word);
}

/**
 * The same number the other way: «3» ↔ «iii». Only 2–16, because «i» is a
 * word and a numeral one at a time, and no game is numbered past sixteen.
 */
export function numberTwin(word: string): string | undefined {
  if (/^\d+$/.test(word)) {
    const n = Number(word);
    return n >= 2 && n <= 16 ? ROMAN[n] : undefined;
  }
  const index = ROMAN.indexOf(word);
  return index >= 2 ? String(index) : undefined;
}

/**
 * For the Nintendo games index (games-db.ts `GameWordTranslator`): a typed
 * word — or two or three run together (`run`) — as the English its titles use. An
 * empty string for the words around a name («اريد», «سعر»), which a title
 * should not be asked to contain.
 */
export function translateGameWord(folded: string, run = false): string | undefined {
  const key = normalize(folded).replace(/ /g, "");
  if (!key) return undefined;
  const abbreviation = expandAbbreviation(key);
  if (abbreviation) return abbreviation[0];
  if (!isArabicWord(key)) return undefined;
  if (isArabicFillerWord(key)) return "";
  // Only a single word is forgiven a letter; a run of words must be a key exactly.
  return resolveArabicWord(key, !run)?.[0];
}
