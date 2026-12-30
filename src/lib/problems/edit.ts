import type { ProblemEntry } from "../content";
import { normalizeProblemEntry } from "./merge";
import type { Problem } from "./types";

/** Save only changed content. A move must not freeze every shipped article
 * at today's text, so untouched articles get just their id and new priority. */
export function placeProblem(
  entries: ProblemEntry[],
  all: Problem[],
  item: ProblemEntry,
  position: number,
) {
  const byId = new Map(entries.filter((entry) => entry?.id).map((entry) => [entry.id, entry]));
  byId.set(item.id, item);
  const previous = all.findIndex((p) => p.id === item.id);
  if (position !== previous) {
    const ids = all.filter((p) => p.id !== item.id).map((p) => p.id);
    ids.splice(position, 0, item.id);
    ids.forEach((id, index) => {
      const current = byId.get(id) ?? { id, title: "", description: "", category: "" };
      byId.set(id, { ...current, priority: ids.length - index });
    });
  }
  return [...byId.values()];
}

export function importProblems(raw: unknown[], all: Problem[]) {
  const ids = new Set(all.map((problem) => problem.id));
  let priority = Math.max(0, ...all.map((problem) => problem.priority)) + raw.length;
  const added: ProblemEntry[] = [];
  for (const row of raw) {
    const entry = normalizeProblemEntry(row);
    if (!entry?.title || !entry.steps?.length || ids.has(entry.id)) continue;
    ids.add(entry.id);
    added.push({ ...entry, category: entry.category || "other", priority: priority-- });
  }
  return added;
}
