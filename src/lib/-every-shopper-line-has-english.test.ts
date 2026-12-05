/**
 * Every line a shopper reads through the legacy table has an English version.
 *
 * `tr("…")`, and the `t` a component takes from `useI18n()`, look their Arabic
 * source up in `src/i18n.data.ts`; when the key is missing they quietly hand
 * back the Arabic, so an English, Kurdish or Turkish reader meets Arabic in the
 * middle of their page — the home hero's «اشترِ 3 ألعاب والرابعة مجاناً», the
 * whole cart, the header's «الوضع الداكن». Nothing fails, nothing logs; it only
 * shows. This keeps it from happening again: a new literal outside the admin
 * screens needs its row in the table before it ships.
 *
 * Literals only — `tr(label)` fed from a constant is checked by reading where
 * the constant lives, not here. The key-based `t("product.addToCart")` from
 * `src/i18n.ts` has its own typed dictionaries and is left alone.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { translations } from "@/i18n.data";

const SRC = join(process.cwd(), "src");
const LEGACY_MODULE = join(SRC, "i18n");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "admin" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

/**
 * Comments mention `tr("…")` as examples; only code counts. A block comment
 * opens after a space, a line start or `{` — not inside `accept="image/*"`,
 * which would otherwise swallow the file up to the next comment.
 */
function withoutComments(source: string): string {
  return source
    .replace(/(^|[\s{(;,])\/\*[\s\S]*?\*\//g, "$1")
    .replace(/^\s*\/\/.*$/gm, "");
}

/** A plain string argument, `"…"` or a template with nothing interpolated, alone in the call. */
const LITERAL = /("(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.)*`)\s*,?\s*\)/.source;
const TR_CALL = new RegExp(/\btr\(\s*/.source + LITERAL, "g");
/** `trCount(n, "…")`: the unit after a number. */
const TR_COUNT_CALL = new RegExp(/\btrCount\([^"`\n]*?,\s*/.source + LITERAL, "g");
const T_CALL = new RegExp(/(?<![\w.$])t\(\s*/.source + LITERAL, "g");

/** `useI18n` imported from `src/i18n` — the game hub has a store of the same name. */
function importsLegacyStore(file: string, source: string): boolean {
  return [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)].some(([, names, from]) => {
    if (!/\buseI18n\b/.test(names!)) return false;
    const target = from!.startsWith("@/") ? join(SRC, from!.slice(2)) : resolve(dirname(file), from!);
    return target === LEGACY_MODULE;
  });
}

/** `const { t } = useI18n()` or `const t = useI18n((s) => s.t)`. */
function bindsLegacyT(source: string): boolean {
  return (
    /\{[^}]*\bt\b[^}]*\}\s*=\s*useI18n\(\s*\)/.test(source) ||
    /\bt\s*=\s*useI18n\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.t\s*\)/.test(source)
  );
}

/** A dotted key such as "product.addToCart" belongs to the key-based dictionaries. */
const KEYED = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/;

function decode(raw: string): string {
  return raw.startsWith("`") ? raw.slice(1, -1) : (JSON.parse(raw) as string);
}

function literalKeys(): { file: string; key: string; via: "tr" | "t" }[] {
  return sourceFiles(SRC).flatMap((file) => {
    const raw = readFileSync(file, "utf8");
    const source = withoutComments(raw);
    const name = relative(SRC, file).replace(/\\/g, "/");
    const viaTr = [...source.matchAll(TR_CALL), ...source.matchAll(TR_COUNT_CALL)].map((m) => ({
      file: name,
      key: decode(m[1]!),
      via: "tr" as const,
    }));
    const viaT =
      importsLegacyStore(file, raw) && bindsLegacyT(source)
        ? [...source.matchAll(T_CALL)]
            .map((m) => ({ file: name, key: decode(m[1]!), via: "t" as const }))
            .filter(({ key }) => !KEYED.test(key))
        : [];
    return [...viaTr, ...viaT];
  });
}

describe("every shopper line has English", () => {
  it("finds the calls it is guarding", () => {
    // A broken pattern would match nothing and pass forever.
    const keys = literalKeys();
    expect(keys.filter(({ via }) => via === "tr").length).toBeGreaterThan(400);
    expect(keys.filter(({ via }) => via === "t").length).toBeGreaterThan(150);
  });

  it("has a table entry with English for every tr() / useI18n().t literal outside admin", () => {
    const missing = literalKeys()
      // Punctuation such as tr(" · ") reads the same in every language.
      .filter(({ key }) => /\p{L}/u.test(key))
      .filter(({ key }) => !translations[key]?.en)
      .map(({ file, key, via }) => `${file} | ${via}("${key}")`);
    expect([...new Set(missing)]).toEqual([]);
  });
});
