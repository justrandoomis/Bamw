import { foldTitle, GENRE_LABELS, genreId, languageLabel } from "@/lib/games-db";
import { GAME_GENRES } from "@/lib/genres";

// Use the shop's existing Arabic names first. Exact aliases keep subgenres and
// regional variants distinct without guessing from a partial match.
const genres = new Map<string, string>([
  ...GAME_GENRES.map(({ id, label }) => [genreId(id), label] as const),
  ...Object.entries(GENRE_LABELS),
  ["role-playing", "تقمص أدوار"],
  ["role-playing-game", "تقمص أدوار"],
  ["action-adventure", "أكشن ومغامرات"],
  ["action-rpg", "أكشن وتقمص أدوار"],
  ["action-role-playing", "أكشن وتقمص أدوار"],
  ["jrpg", "تقمص أدوار ياباني"],
  ["turn-based-rpg", "تقمص أدوار بنظام الأدوار"],
  ["tactical-rpg", "تقمص أدوار تكتيكي"],
  ["turn-based-strategy", "استراتيجية بنظام الأدوار"],
  ["real-time-strategy", "استراتيجية في الوقت الحقيقي"],
  ["tactics", "تكتيك"],
  ["open-world", "عالم مفتوح"],
  ["exploration", "استكشاف"],
  ["indie", "مستقلة"],
  ["casual", "ألعاب خفيفة"],
  ["platform", "منصات"],
  ["2d-platformer", "منصات ثنائية الأبعاد"],
  ["3d-platformer", "منصات ثلاثية الأبعاد"],
  ["third-person-shooter", "تصويب من منظور الشخص الثالث"],
  ["fps", "تصويب من منظور الشخص الأول"],
  ["rhythm", "إيقاع"],
  ["music-rhythm", "موسيقى وإيقاع"],
  ["roguelite", "روجلايت"],
  ["survival-horror", "رعب وبقاء"],
  ["strategy-rpg", "استراتيجية وتقمص أدوار"],
  ["tower-defense", "دفاع عن الأبراج"],
  ["card-game", "ألعاب ورق"],
  ["board-games", "ألعاب لوحية"],
  ["board-card-game", "ألعاب لوحية وورق"],
  ["co-op", "لعب تعاوني"],
  ["management", "إدارة"],
  ["life-simulation", "محاكاة الحياة"],
  ["farming", "زراعة"],
  ["driving", "قيادة"],
  ["racing-driving", "سباق وقيادة"],
  ["football-soccer", "كرة قدم"],
  ["sports-racing", "رياضة وسباق"],
  ["fitness", "لياقة بدنية"],
  ["kids", "للأطفال"],
]);

const languageVariants = new Map<string, string>([
  ["american english", "الإنجليزية الأمريكية"],
  ["english us", "الإنجليزية الأمريكية"],
  ["english united states", "الإنجليزية الأمريكية"],
  ["british english", "الإنجليزية البريطانية"],
  ["english uk", "الإنجليزية البريطانية"],
  ["english united kingdom", "الإنجليزية البريطانية"],
  ["canadian french", "الفرنسية الكندية"],
  ["french canada", "الفرنسية الكندية"],
  ["european french", "الفرنسية الأوروبية"],
  ["french france", "الفرنسية (فرنسا)"],
  ["latin american spanish", "الإسبانية (أمريكا اللاتينية)"],
  ["spanish latin america", "الإسبانية (أمريكا اللاتينية)"],
  ["european spanish", "الإسبانية الأوروبية"],
  ["spanish spain", "الإسبانية (إسبانيا)"],
  ["brazilian portuguese", "البرتغالية البرازيلية"],
  ["portuguese brazil", "البرتغالية البرازيلية"],
  ["european portuguese", "البرتغالية الأوروبية"],
  ["portuguese portugal", "البرتغالية (البرتغال)"],
  ["simplified chinese", "الصينية المبسطة"],
  ["chinese simplified", "الصينية المبسطة"],
  ["simplified chinese mainland china", "الصينية المبسطة (برّ الصين الرئيسي)"],
  ["traditional chinese", "الصينية التقليدية"],
  ["chinese traditional", "الصينية التقليدية"],
  ["traditional chinese taiwan", "الصينية التقليدية (تايوان)"],
  ["traditional chinese taiwan region", "الصينية التقليدية (تايوان)"],
  ["traditional chinese hong kong", "الصينية التقليدية (هونغ كونغ)"],
  ["vietnamese", "الفيتنامية"],
  ["indonesian", "الإندونيسية"],
  ["romanian", "الرومانية"],
  ["bulgarian", "البلغارية"],
  ["hindi", "الهندية"],
]);

export function catalogueGenre(name: string, locale: string) {
  if (!/^ar(?:-|$)/i.test(locale)) return name;
  return genres.get(genreId(name)) ?? name;
}

export function catalogueLanguage(name: string, locale: string) {
  if (!/^ar(?:-|$)/i.test(locale)) return name;
  const label = languageVariants.get(foldTitle(name)) ?? languageLabel(name);
  return typeof label === "string" ? label : name;
}
