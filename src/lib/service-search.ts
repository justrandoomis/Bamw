/** Compare terms independently, including Arabic spelling variants and vowel marks. */
export function serviceSearch(value: string) {
  const fold = (text: string) =>
    text
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\p{M}ـ]/gu, "")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const words = fold(value).split(" ").filter(Boolean);
  return (...fields: Array<string | undefined>) => {
    if (!words.length) return true;
    const text = fold(fields.join(" "));
    return words.every((word) => text.includes(word));
  };
}
