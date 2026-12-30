import type { ContentImage, ProblemEntry } from "../content";
import { CATEGORIES, CATEGORY_IDS, type CategoryId, type Problem } from "./types";

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
export function problemTerms(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : text(value).split(/[,،\n]/);
  return [...new Set(raw.map(text).filter(Boolean))];
}

function slots(value: unknown, legacy: unknown, title: string): ContentImage[] {
  const images = (Array.isArray(value) ? value : []).flatMap((slot, index) => {
    if (!slot || typeof slot !== "object") return [];
    return [
      {
        id: text(slot.id) || `slot_${index}`,
        url: text(slot.url),
        hint: text(slot.hint),
        caption: text(slot.caption),
        caption_en: text(slot.caption_en),
        alt: text(slot.alt) || (text(slot.url) ? title : ""),
        alt_en: text(slot.alt_en),
        sort_order: Number.isFinite(slot.sort_order) ? slot.sort_order : index + 1,
      },
    ];
  });
  const url = text(legacy);
  if (url && !images.some((image) => image.url)) {
    return [{ id: "legacy", url, alt: title, sort_order: 0 }, ...images];
  }
  return images;
}

/**
 * The previous support editor wrote strings (including a newline-separated
 * solution) into fields the public page expected to be arrays. Read both
 * shapes here, including imported templates, before building the search index.
 */
export function normalizeProblemEntry(value: unknown): ProblemEntry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  if (!id) return null;
  const title = text(row.title);
  const category = CATEGORIES.find((c) => c.id === row.category || c.label === row.category);
  const steps = Array.isArray(row.steps) ? row.steps : text(row.steps).split(/\r?\n/);
  return {
    id,
    title,
    category: category?.id ?? "",
    description: text(row.description) || text(row.ask),
    ...(row.emoji ? { emoji: text(row.emoji) } : {}),
    ...(row.cause !== undefined ? { cause: text(row.cause) } : {}),
    ...(row.contactAdminWhen !== undefined ? { contactAdminWhen: text(row.contactAdminWhen) } : {}),
    ...(row.avoid !== undefined
      ? {
          avoid: Array.isArray(row.avoid)
            ? row.avoid.map(text).filter(Boolean)
            : text(row.avoid).split(/\r?\n/).filter(Boolean),
        }
      : {}),
    ...(row.keywords !== undefined || row.match !== undefined
      ? { keywords: problemTerms(row.keywords ?? row.match) }
      : {}),
    ...(row.errorCodes !== undefined ? { errorCodes: problemTerms(row.errorCodes) } : {}),
    ...(row.images !== undefined || text(row.imageUrl)
      ? { images: slots(row.images, row.imageUrl, title) }
      : {}),
    ...(Number.isFinite(row.priority) ? { priority: Number(row.priority) } : {}),
    ...(typeof row.featured === "boolean" ? { featured: row.featured } : {}),
    ...(typeof row.published === "boolean" ? { published: row.published } : {}),
    steps: steps.flatMap((step) => {
      if (typeof step === "string") {
        const line = step.trim().replace(/^[0-9٠-٩]+[.)-]\s+/, "");
        return line ? [{ title: line, description: "" }] : [];
      }
      if (!step || !text(step.title)) return [];
      return [
        {
          title: text(step.title),
          description: text(step.description ?? step.detail),
          ...(step.note !== undefined ? { note: text(step.note) } : {}),
          ...(step.images !== undefined
            ? { images: slots(step.images, null, text(step.title)) }
            : {}),
        },
      ];
    }),
  };
}

export function problemToEntry(problem: Problem): ProblemEntry {
  return {
    id: problem.id,
    title: problem.title,
    category: problem.category,
    description: problem.description,
    cause: problem.cause,
    keywords: problem.keywords,
    images: problem.slots ?? [],
    errorCodes: problem.relatedErrors,
    avoid: problem.avoid,
    contactAdminWhen: problem.contactAdminWhen,
    featured: problem.featured,
    published: problem.published,
    priority: problem.priority,
    steps: problem.steps.map((step) => ({
      title: step.title,
      description: step.detail ?? "",
      note: step.hint ?? "",
      images: step.slots ?? [],
    })),
  };
}

/** Preserve shipped search aliases and illustrations when an admin edits the text. */
function mergeEntry(entry: ProblemEntry, existing?: Problem): Problem {
  const category = (entry.category || existing?.category || "other") as CategoryId;
  const keywords = entry.keywords ?? existing?.keywords ?? [];
  return {
    aliases: [],
    symptoms: [],
    images: [],
    relatedGames: [],
    relatedProducts: [],
    englishKeywords: [],
    kurdishKeywords: [],
    ...existing,
    id: entry.id,
    emoji: entry.emoji || existing?.emoji || "❓",
    title: entry.title || existing?.title || "",
    description: entry.description || existing?.description || "",
    category,
    alsoIn: existing?.alsoIn?.filter((id) => id !== category),
    cause: entry.cause ?? existing?.cause ?? "",
    keywords,
    arabicKeywords: existing?.arabicKeywords ?? keywords,
    slots: entry.images ?? existing?.slots ?? [],
    avoid: entry.avoid ?? existing?.avoid,
    contactAdminWhen: entry.contactAdminWhen ?? existing?.contactAdminWhen,
    relatedErrors: entry.errorCodes ?? existing?.relatedErrors ?? [],
    steps: entry.steps?.length
      ? entry.steps.map((step) => {
          const prior = existing?.steps.find((candidate) => candidate.title === step.title);
          return {
            title: step.title,
            detail: step.description,
            hint: step.note ?? prior?.hint,
            slots: step.images ?? prior?.slots ?? [],
          };
        })
      : (existing?.steps ?? []),
    priority: entry.priority ?? existing?.priority ?? 50,
    featured: entry.featured ?? existing?.featured,
    published: entry.published ?? existing?.published ?? true,
  };
}

/** Both views use the same order. The editor also needs to see hidden entries. */
export function mergeProblems(base: Problem[], entries: ProblemEntry[]): Problem[] {
  const byId = new Map(base.map((problem) => [problem.id, problem]));
  for (const raw of entries) {
    const entry = normalizeProblemEntry(raw);
    if (!entry || (!entry.title && !byId.has(entry.id))) continue;
    byId.set(entry.id, mergeEntry(entry, byId.get(entry.id)));
  }
  return [...byId.values()].sort(
    (a, b) => b.priority - a.priority || a.title.localeCompare(b.title),
  );
}

export function applyProblemOverrides(base: Problem[], entries: ProblemEntry[]): Problem[] {
  return mergeProblems(base, entries).filter(
    (problem) => problem.published && problem.steps.length > 0,
  );
}

export function countCategories(problems: Problem[]): Record<CategoryId, number> {
  const counts = Object.fromEntries(CATEGORY_IDS.map((id) => [id, 0])) as Record<
    CategoryId,
    number
  >;
  for (const problem of problems) {
    for (const category of [problem.category, ...(problem.alsoIn ?? [])]) counts[category] += 1;
  }
  return counts;
}
