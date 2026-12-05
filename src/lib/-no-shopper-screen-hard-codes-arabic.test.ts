/**
 * No shopper screen writes Arabic straight into its markup.
 *
 * A line typed into JSX as «تحت الصيانة» never reaches the translation table:
 * English, Kurdish and Turkish readers get it in Arabic, and nothing says so.
 * The services signboard on the home page, the shelf headings and the bundle
 * cards all did. Displayed copy goes through `tr("…")` (or the store's `t`),
 * whose keys `-every-shopper-line-has-english` then holds to the table.
 *
 * This reads JSX text, `{"…"}` children and the attributes a reader meets —
 * alt, aria-label, placeholder, title — in every `.tsx` outside the staff
 * screens. Toasts and other strings built in handlers are not markup and are
 * not seen here.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

const OUT_OF_SCOPE = [
  // Staff screens.
  /(^|\/)admin\//,
  /(^|\/)Admin[A-Z][^/]*\.tsx$/,
  /^routes\/admin\./,
  /^components\/support\/AdminShortcuts\.tsx$/,
  // Only the admin product editor renders it.
  /^components\/deals\/ProductOccasionDeal\.tsx$/,
  // Rendered nowhere.
  /^components\/Cartridge3D\.tsx$/,
  // The Telegram mini-app is not translated yet: a page of its own to do.
  /^routes\/telegram\//,
  /^components\/telegram\//,
  // The game hub has its own dictionary (src/hub/i18n).
  /^hub\//,
];

/** Arabic that is meant to stay Arabic whatever the reader's language. */
const ALLOWED = new Set<string>([
  // The shop's own name, drawn as a wordmark.
  "بنانتو",
  "بنانا ستور",
]);

/** Arabic a file draws on purpose, named one by one so the list can only shrink. */
const ALLOWED_IN: Record<string, string[]> = {
  // The welcome hero has an Arabic and an English version, chosen by language.
  "components/ChatView.tsx": ["أهلاً", "كيف أساعدك اليوم؟", "مرحباً بك في عالم بنانا", "هل تبحث عن", "؟"],
  // The staff panel inside an order chat: only an admin sees these.
  "components/OrderChat.tsx": [
    "تأكيد الدفع",
    "رفض الدفع",
    "إكمال الطلب",
    "بريد الحساب",
    "كلمة المرور (تُشفَّر)",
    "تجهيز البيانات",
    "رمز التحقق",
    "إرسال الرمز",
    "تم الشحن",
    "تم التسليم",
  ],
};

const ARABIC = /[؀-ۿ]/;
const SHOWN_ATTRIBUTES = new Set(["alt", "aria-label", "placeholder", "title"]);

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
  });
}

function hardCodedArabic(file: string): { line: number; text: string }[] {
  const source = readFileSync(file, "utf8");
  if (!ARABIC.test(source)) return [];
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: { line: number; text: string }[] = [];
  const keep = (node: ts.Node, text: string) => {
    const trimmed = text.trim().replace(/\s+/g, " ");
    if (!ARABIC.test(trimmed) || ALLOWED.has(trimmed)) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    found.push({ line, text: trimmed });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) keep(node, node.text);
    else if (
      ts.isJsxExpression(node) &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) &&
      node.expression &&
      (ts.isStringLiteral(node.expression) || ts.isNoSubstitutionTemplateLiteral(node.expression))
    )
      keep(node, node.expression.text);
    else if (
      ts.isJsxAttribute(node) &&
      SHOWN_ATTRIBUTES.has(node.name.getText(sf)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      keep(node, node.initializer.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function shopperFiles(): string[] {
  return tsxFiles(SRC)
    .map((file) => relative(SRC, file).replace(/\\/g, "/"))
    .filter((file) => !OUT_OF_SCOPE.some((pattern) => pattern.test(file)));
}

describe("no shopper screen hard-codes Arabic", () => {
  it("reads the shopper screens", () => {
    // A broken walk would find nothing to check and pass forever.
    expect(shopperFiles().length).toBeGreaterThan(200);
  });

  it("sends every Arabic line in shopper markup through the dictionary", () => {
    const offenders = shopperFiles().flatMap((file) =>
      hardCodedArabic(join(SRC, file))
        .filter(({ text }) => !(ALLOWED_IN[file] ?? []).includes(text))
        .map(({ line, text }) => `${file}:${line}: ${text}`),
    );
    expect(offenders).toEqual([]);
  });

  it("allows only Arabic that is still there", () => {
    // Once a line is translated or removed, its allowance goes too.
    const stale = Object.entries(ALLOWED_IN).flatMap(([file, texts]) => {
      const present = new Set(hardCodedArabic(join(SRC, file)).map(({ text }) => text));
      return texts.filter((text) => !present.has(text)).map((text) => `${file}: ${text}`);
    });
    expect(stale).toEqual([]);
  });
});
