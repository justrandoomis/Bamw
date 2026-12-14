import { useQuery } from "@tanstack/react-query";

import type { KbCounts, StoredKbArticle } from "@/lib/support/kb-articles";

/**
 * The «إجابات البوت» screen's server calls, and the menu badge's count.
 *
 * Kept apart from the screen so the dashboard can show the badge without
 * loading the screen's code.
 */

export const LEARNED_KEY = ["admin", "learned-answers"] as const;
export const LEARNED_SUMMARY_KEY = ["admin", "learned-answers", "summary"] as const;

export interface MiningInfo {
  lastRunAt: string | null;
  lastPassDoneAt: string | null;
  readUpTo: string | null;
  inProgress: boolean;
  history: boolean;
}

export interface LearnedList {
  articles: StoredKbArticle[];
  counts: KbCounts;
  mining?: MiningInfo;
}

export interface MineRun {
  ok?: boolean;
  busy: boolean;
  threadsChecked: number;
  threadsRead: number;
  pairsFound: number;
  added: number;
  merged: number;
  done: boolean;
  history: boolean;
  counts: KbCounts;
  mining?: MiningInfo;
}

export class LearnedError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

const ERRORS: Record<string, string> = {
  not_found: "لم تعد هذه الإجابة موجودة. حدّث الصفحة.",
  too_many_ids: "حدّد 200 إجابة أو أقل في المرة الواحدة.",
  forbidden: "هذه الشاشة للمشرفين فقط.",
};

export async function fetchLearned(): Promise<LearnedList> {
  const res = await fetch("/api/admin/knowledge-base", { credentials: "include" });
  if (!res.ok) throw new LearnedError("تعذّر تحميل الإجابات.");
  return (await res.json()) as LearnedList;
}

/** One action on the server; the answer carries the list as it is after it. */
export async function postLearned<T = LearnedList>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/knowledge-base", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    field?: string;
  };
  if (!res.ok) {
    throw new LearnedError(
      data.message || ERRORS[data.error ?? ""] || "تعذّر الحفظ. حاول مرة أخرى.",
      data.field,
    );
  }
  return data as T;
}

/** How many learned answers wait for an admin — the menu badge. Cheap, and refreshed rarely. */
export function usePendingLearnedCount(): number {
  const { data } = useQuery({
    queryKey: LEARNED_SUMMARY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/knowledge-base?summary=1", { credentials: "include" });
      if (!res.ok) return { counts: { pending: 0 } as KbCounts };
      return (await res.json()) as { counts: KbCounts };
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  return data?.counts?.pending ?? 0;
}
