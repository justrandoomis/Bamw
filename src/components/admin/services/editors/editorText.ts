/** Arabic counted nouns: «خطوة واحدة · خطوتان · 3 خطوات · 11 خطوة». */
export function plural(
  n: number,
  forms: { zero: string; one: string; two: string; few: string; many: string },
) {
  if (n === 0) return forms.zero;
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}

/** Text a customer reads; the admin sees the first line of it in a list. */
export function firstLine(text: string | undefined | null, max = 90) {
  const line = String(text ?? "")
    .split("\n")
    .map((part) => part.trim())
    .find(Boolean);
  if (!line) return "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}
