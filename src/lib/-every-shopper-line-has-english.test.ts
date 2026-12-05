/**
 * Every line a shopper reads through `tr("…")` has an English version.
 *
 * `tr()` looks its Arabic source up in the legacy table (`src/i18n.data.ts`);
 * when the key is missing it quietly hands back the Arabic, so an English,
 * Kurdish or Turkish reader meets Arabic in the middle of their page — the
 * home hero's «اشترِ 3 ألعاب والرابعة مجاناً», the whole cart, the chat's
 * wallet panel. Nothing fails, nothing logs; it only shows. This keeps it from
 * happening again: a new `tr("…")` literal outside the admin screens needs its
 * row in the table before it ships.
 *
 * Literals only — `tr(label)` fed from a constant is checked by reading where
 * the constant lives, not here.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { translations } from "@/i18n.data";

const SRC = join(process.cwd(), "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "admin" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

/** Comments mention `tr("…")` as examples; only code counts. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** `tr("…")` and `tr(`…`)` with a plain string inside, one line or several. */
const TR_LITERAL = /\btr\(\s*("(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.)*`)\s*,?\s*\)/g;

function literalKeys(): { file: string; key: string }[] {
  return sourceFiles(SRC).flatMap((file) =>
    [...withoutComments(readFileSync(file, "utf8")).matchAll(TR_LITERAL)].map((m) => {
      const raw = m[1]!;
      const key = raw.startsWith("`") ? raw.slice(1, -1) : (JSON.parse(raw) as string);
      return { file: relative(SRC, file).replace(/\\/g, "/"), key };
    }),
  );
}

describe("every shopper line has English", () => {
  it("finds the tr() calls it is guarding", () => {
    // A broken pattern would match nothing and pass forever.
    expect(literalKeys().length).toBeGreaterThan(400);
  });

  it("has a table entry with English for every tr() literal outside admin", () => {
    const missing = literalKeys()
      // Punctuation such as tr(" · ") reads the same in every language.
      .filter(({ key }) => /\p{L}/u.test(key))
      .filter(({ key }) => !translations[key]?.en)
      .map(({ file, key }) => `${file} | ${key}`);
    expect([...new Set(missing)]).toEqual([]);
  });
});
