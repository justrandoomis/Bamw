/**
 * The language an answer is written in, and reading Iraqi Arabic typed in
 * Latin letters.
 *
 * The customer's own language, message by message. Kurdish is Sorani in
 * Arabic script, the Kurdish the rest of the site is written in; the scripted
 * answers used to be Kurmanji in Latin letters, so a Sorani message was
 * answered in Arabic instead.
 */
import { detectLang } from "./normalize";
import type { SupportLang } from "./types";

/** One line in every language. Kurdish and Turkish fall back where they are missing. */
export interface Copy {
  ar: string;
  en: string;
  ku?: string;
  tr?: string;
}

export function pick(lang: SupportLang, copy: Copy): string {
  if (lang === "ku") return copy.ku ?? copy.ar;
  if (lang === "tr") return copy.tr ?? copy.en;
  return copy[lang] ?? copy.ar;
}

/**
 * Words an Iraqi customer types in Latin letters, under the Arabic they are.
 * None of them is an English, Turkish or Kurdish word: one hit is enough to
 * read the whole message as Arabic.
 */
const ARABIZI_WORDS: Record<string, string> = {
  شكد: "shkd shkad shgd shgad shged shqd shqad eshkad",
  بيش: "bish beesh beish",
  بكم: "bkam bkm bikam",
  سعر: "s3r se3r si3r",
  سعرها: "s3rha se3rha si3rha s3ra",
  وين: "wen wein ween wayn",
  طلبي: "talabi 6alabi talaby tlby 6lby 6alaby",
  طلب: "6alab 6lb",
  سلام: "salam slm slam",
  مرحبا: "marhaba mar7aba mrhba",
  هلو: "halaw hlaw",
  شلونكم: "shlonkm shlonkum shlonak shlonk shlonik",
  شلون: "shlon shloon shlwn",
  ادفع: "adfa3 adf3 2dfa3 edfa3",
  دفعت: "dfa3t dfa3et df3t",
  حولت: "7awalt 7wlt 7awlt",
  اكو: "aku akoo",
  ماكو: "maku makoo mako",
  عندكم: "3dkm 3idkum 3edkum 3ndkm 3indkum 3endkum 3dkum",
  اريد: "areed aryd ared areid",
  اشتري: "ashtri ashtry",
  حساب: "7sab 7esab 7isab hsab",
  الحساب: "el7sab al7sab l7sab il7sab",
  وصل: "wsl wsal wisal",
  يوصل: "ywsl yosal yewsal",
  يفتح: "yfta7 yefta7 yift7",
  يشتغل: "yshtghl yshtghil yishtighil yeshtghl",
  يطلب: "ytlb y6lb yetlub ytlub",
  كود: "kod kood",
  رمز: "ramz rmz",
  مشكلة: "mshkla mushkila moshkila mshkle mushkla",
  ليش: "lish leesh lesh laysh",
  شوكت: "shwkt shwakt shwaket shwkit",
  فلوسي: "flosi floosi flusi",
  فلوس: "flos floos",
  رصيدي: "raseedi rasidi rsedi raseedy",
  المحفظة: "ma7fatha m7fdha mahfaza el7fdha",
  اشحن: "ash7an ash7n",
  لعبة: "la3ba lo3ba l3ba le3ba",
  العاب: "al3ab l3ab",
  شكرا: "shukran shukrn",
  مشكور: "mashkor mshkor",
  تمام: "tmam tamam",
  موجود: "mawjod mawjood mwjod",
  متوفر: "mtwfr mutawafir mtwafr",
  جهاز: "jhaz jihaz",
  موظف: "muwadhaf mwdf mowadaf",
  احجي: "a7chi a7ki a7chy",
  ضمان: "dhaman daman 8man",
  شنو: "shno shnu shinu shnw",
  توصيل: "tawseel twsel",
  توصلون: "twslon twslun",
  الغي: "algi al8i alghi",
};

/** Said beside the words above, and words of other languages on their own. */
const ARABIZI_SMALL: Record<string, string> = {
  ma: "ما",
  hay: "هاي",
  hai: "هاي",
  hatha: "هذا",
  w: "و",
  wa: "و",
  "3la": "على",
  ala: "على",
  mal: "مال",
  la: "لا",
  na3am: "نعم",
};

const ARABIZI = new Map<string, string>();
for (const [arabic, spellings] of Object.entries(ARABIZI_WORDS))
  for (const spelling of spellings.split(" ")) ARABIZI.set(spelling, arabic);

/**
 * The message in Arabic letters when it is Iraqi Arabic typed in Latin ones,
 * otherwise undefined. Names keep their letters: «shkd s3r minecraft» becomes
 * «شكد سعر minecraft», which the shop's search reads as it is.
 */
export function fromArabizi(input: string): string | undefined {
  const raw = String(input ?? "");
  if (/[؀-ۿ]/.test(raw)) return undefined;
  const words = raw.split(/(\s+|[?!.,]+)/);
  if (!words.some((word) => ARABIZI.has(word.toLowerCase()))) return undefined;
  return words
    .map((word) => {
      const key = word.toLowerCase();
      return ARABIZI.get(key) ?? ARABIZI_SMALL[key] ?? word;
    })
    .join("")
    .replace(/\?/g, "؟")
    .replace(/\s+/g, " ")
    .trim();
}

/** The message as the rules read it, and the language to answer in. */
export function readLanguage(
  input: string,
  site: SupportLang,
): { text: string; lang: SupportLang } {
  if (/[ێەۆڵڕڤ]/u.test(input)) return {text:input,lang:"ku"};
  const arabizi = fromArabizi(input);
  if (arabizi) return { text: arabizi, lang: "ar" };
  return { text: input, lang: detectLang(input, site) };
}
