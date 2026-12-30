import { contactFor, supportFields } from "./service-contacts";
import type { ContentDoc } from "./content";

export function moveRow<T extends { sort_order: number }>(
  rows: T[],
  from: number,
  to: number,
): T[] {
  if (!rows[from] || !rows[to] || from === to) return rows;
  const ordered = rows.slice();
  ordered.splice(to, 0, ...ordered.splice(from, 1));
  return ordered.map((item, index) => ({ ...item, sort_order: index + 1 }));
}

function invalidList(rows: unknown, key: string, extraKey?: string) {
  if (!Array.isArray(rows)) return true;
  const ids = new Set<string>();
  const anchors = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id.trim() || ids.has(row.id)) return true;
    ids.add(row.id);
    if (row.published === false) continue;
    if (typeof row[key] !== "string" || !row[key].trim()) return true;
    if (extraKey && (typeof row[extraKey] !== "string" || !row[extraKey].trim())) return true;
    const anchor = row.anchor || row.slug || row.id;
    if (typeof anchor !== "string" || anchors.has(anchor) || /[\s#]/.test(anchor)) return true;
    anchors.add(anchor);
  }
  return false;
}

export function serviceContentError(patch: Partial<ContentDoc>): string | undefined {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return "تحقّق من بنية المحتوى.";
  if (patch.support !== undefined) {
    if (!patch.support || typeof patch.support !== "object" || Array.isArray(patch.support))
      return "تحقّق من بيانات الدعم.";
    for (const field of supportFields) {
      const value = patch.support[field];
      if (
        value !== undefined &&
        (typeof value !== "string" || (value.trim() && !contactFor(field, value)))
      )
        return "تحقّق من حسابات التواصل ورقم الهاتف والبريد قبل الحفظ.";
    }
  }
  if (patch.faqCategories !== undefined && invalidList(patch.faqCategories, "name_ar"))
    return "أدخل اسماً لكل قسم وتحقّق من عدم تكرار المعرّفات.";
  if (patch.faq !== undefined) {
    if (invalidList(patch.faq, "question_ar", "answer_ar"))
      return "أكمل السؤال والجواب لكل سؤال منشور وتحقّق من عدم تكرار المعرّفات.";
    if (
      patch.faq.some(
        (q) =>
          q.more_href &&
          (typeof q.more_href !== "string" || !/^\/(?!\/)[^\\\s]*$/.test(q.more_href.trim())),
      )
    )
      return "اختر رابط شرح داخل الموقع يبدأ بشرطة مائلة واحدة.";
  }
  for (const key of ["policy", "tradePolicy"] as const) {
    const policy = patch[key];
    if (policy !== undefined && (!policy || invalidList(policy.sections, "title_ar", "body_ar")))
      return "أكمل عنوان ونص كل بند منشور وتحقّق من عدم تكرار روابط البنود.";
  }
  if (
    patch.guides !== undefined &&
    (invalidList(patch.guides, "title_ar") ||
      patch.guides.some(
        (g) => g.published !== false && (!g.steps?.length || invalidList(g.steps, "title_ar")),
      ))
  )
    return "تحقّق من روابط الأدلة. يحتاج كل دليل منشور إلى عنوان وخطوة واحدة على الأقل، ولكل خطوة عنوان.";
}
