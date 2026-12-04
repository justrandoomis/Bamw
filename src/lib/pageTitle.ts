import { translateIn } from "@/i18n";
import { readPrefs } from "@/lib/prefs";

/*
  The document title in the reader's language.

  Titles are written in Arabic, the shop's own language, as "<page> — <brand>".
  Each part is translated on its own, so a page name shared with the menus
  reuses their wording, and the brand reads "Bananto" outside Arabic, as it
  does everywhere else in the English, Kurdish and Turkish copy.

  The language comes from the cookie (readPrefs), the same on the server and in
  the browser, so the title the server sends is the one hydration expects.
  Crawlers send no cookie and keep the Arabic titles.
*/
const BRANDS = new Set(["بنانا ستور", "بنانتو"]);
const SEPARATOR = " — ";

/** The shop's name in the reader's language. */
export function brandName(lang = readPrefs().lang): string {
  return lang === "ar" ? "بنانا ستور" : "Bananto";
}

/** An Arabic "<page> — <brand>" title, in the reader's language. */
export function pageTitle(arabic: string, lang = readPrefs().lang): string {
  if (lang === "ar") return arabic;
  return arabic
    .split(SEPARATOR)
    .map((part) => {
      const trimmed = part.trim();
      return BRANDS.has(trimmed) ? brandName(lang) : translateIn(lang, trimmed);
    })
    .join(SEPARATOR);
}

/** "<name> — <brand>" for a name that is already in the reader's language. */
export function titleWithBrand(name: string, lang = readPrefs().lang): string {
  return `${name}${SEPARATOR}${brandName(lang)}`;
}
