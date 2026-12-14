/** What the purchase card and sheet share: chip colours, the date and the title in the reader's language. */
import { currentLang } from "@/i18n";
import type { ChipTone, PurchaseItem } from "@/lib/purchases";

export const CHIP_TONE: Record<ChipTone, string> = {
  green: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  blue: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  red: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
  gray: "bg-muted text-muted-foreground",
};

const DATE_LOCALE: Record<string, string> = {
  ar: "ar-IQ",
  en: "en-GB",
  ku: "ckb-IQ",
  tr: "tr-TR",
};

/** The purchase date in the reader's language. */
export function purchaseDate(iso: string, options?: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleDateString(
      DATE_LOCALE[currentLang()] ?? "ar-IQ",
      options ?? { year: "numeric", month: "short", day: "numeric" },
    );
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** The title in the reader's language: the catalogue's English one for a non-Arabic page. */
export function purchaseTitle(item: PurchaseItem): string {
  return currentLang() !== "ar" && item.titleEn ? item.titleEn : item.title;
}
