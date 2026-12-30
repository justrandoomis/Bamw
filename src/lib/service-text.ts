export function serviceText(lang: string, ar: string, en: string, tr: string, ku: string) {
  return lang === "en" ? en : lang === "tr" ? tr : lang === "ku" ? ku : ar;
}
