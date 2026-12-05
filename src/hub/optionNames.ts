import { displayOptionName } from "@/lib/optionNameDisplay";
import { ar, en } from "./dictionaries";

const ARABIC = /[؀-ۿ]/;

/**
 * An option or type name as the hub shows it, from the hub dictionary.
 *
 * Display only: the stored name is still what goes into the cart. On the
 * Arabic page an Arabic name is shown exactly as the admin wrote it (an
 * «اوفلاين» stays «اوفلاين»); only a name saved in English is read back in
 * Arabic.
 */
export function hubOptionName(name: string | null | undefined, locale: "ar" | "en"): string {
  if (!name) return name ?? "";
  if (locale === "ar") {
    return ARABIC.test(name) ? name : displayOptionName(name, (key) => ar.optionNames[key]);
  }
  return displayOptionName(name, (key) => en.optionNames[key]);
}
