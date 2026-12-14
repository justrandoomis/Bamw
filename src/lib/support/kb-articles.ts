/**
 * The shop's own knowledge-base articles (`settings.kbArticles`): what they
 * look like, which state each is in, and every change an admin or the mining
 * job can make to the list.
 *
 * Pure on purpose — no storage, no server imports — so the admin screen, the
 * API and the mining job agree on one set of rules, and each rule has a test.
 *
 * ## States
 *
 * - `pending_review` — learned from a staff chat, waiting for an admin. The
 *   bot never serves it (`articlesFromAdmin` in kb.ts drops it).
 * - `approved` — live. A row saved before statuses existed has no status and
 *   is live too, so it counts as approved here.
 * - `disabled` — rejected or switched off. Kept, not deleted, so the same
 *   question learned again merges into it and stays off instead of coming
 *   back as a new pending item.
 *
 * ## Writes touch one article
 *
 * Every action names the article(s) it changes and is applied inside
 * `updateStore`'s read-modify-write to the list as it is *now*. The screen
 * never sends the whole list back: two admins approving different answers at
 * the same time, or an admin approving while the mining job adds new ones,
 * cannot erase each other's work.
 */

import { norm } from "./normalize";
import { looksLikeSecret } from "./sensitive";

export type KbStatus = "approved" | "pending_review" | "disabled";

/** One chat message an article was learned from. */
export interface KbSource {
  threadId: string;
  /** The staff reply's message id — the key that stops one reply counting twice. */
  messageId: string;
  /** When the staff reply was sent. */
  at: string;
}

/** An article as stored in `settings.kbArticles` (text fields as the editor writes them). */
export interface StoredKbArticle {
  id: string;
  title: string;
  /** Customer phrasings, one per line (commas also separate). */
  match: string;
  ask?: string;
  /** One step per line. */
  steps: string;
  errorCodes?: string;
  imageUrl?: string;
  escalate?: boolean;
  status?: KbStatus;
  /** `mined` = learned from a chat; `admin` = written by hand. */
  origin?: "mined" | "admin";
  /** Times the question was seen in staff chats (1 for a new one). */
  usageCount?: number;
  /** The first chat it was learned from (kept for older rows). */
  sourceThreadId?: string;
  /** The latest chats it was seen in, newest first, at most `MAX_SOURCES`. */
  sources?: KbSource[];
  createdAt?: string;
  updatedAt?: string;
  lastSeenAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export const MAX_SOURCES = 5;
export const MAX_MATCH_PHRASES = 12;
export const MAX_BULK = 200;
/** The list lives inside the store document; past this, nothing new is learned. */
export const MAX_ARTICLES = 600;

export const KB_LIMITS = {
  title: 120,
  match: 1200,
  steps: 3000,
  ask: 300,
  errorCodes: 200,
} as const;

/** The state an article is in; a row with no status is a live pre-status row. */
export function kbStatusOf(row: Pick<StoredKbArticle, "status"> | null | undefined): KbStatus {
  const status = row?.status;
  if (status === "pending_review" || status === "disabled") return status;
  return "approved";
}

export interface KbCounts {
  pending: number;
  approved: number;
  disabled: number;
  total: number;
}

export function countKb(list: readonly StoredKbArticle[]): KbCounts {
  const counts: KbCounts = { pending: 0, approved: 0, disabled: 0, total: list.length };
  for (const row of list) {
    const status = kbStatusOf(row);
    if (status === "pending_review") counts.pending += 1;
    else if (status === "disabled") counts.disabled += 1;
    else counts.approved += 1;
  }
  return counts;
}

/** The stored list, with anything that is not an article object dropped. */
export function readKbList(raw: unknown): StoredKbArticle[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (row): row is StoredKbArticle =>
      !!row && typeof row === "object" && typeof (row as StoredKbArticle).id === "string",
  );
}

/** Match phrases as a list: one per line or comma. */
export function splitPhrases(value: string | undefined): string[] {
  return String(value ?? "")
    .split(/[\n,،]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Steps as a list: one per line. */
export function splitSteps(value: string | undefined): string[] {
  return String(value ?? "")
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------ similarity */

const words = (text: string) =>
  new Set(
    norm(text)
      .split(" ")
      .filter((word) => word.length > 2),
  );

/**
 * How alike two customer questions are, 0–1: the same words in any order
 * (Jaccard), or one wholly inside the other when the shorter is a real
 * sentence — «الدفع» inside every payment question is not a match.
 */
export function questionSimilarity(a: string, b: string): number {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = shorter === na ? nb : na;
  if (shorter.length >= 12 && longer.includes(shorter)) return 0.8;
  const wa = words(na);
  const wb = words(nb);
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const word of wa) if (wb.has(word)) shared += 1;
  return shared / new Set([...wa, ...wb]).size;
}

export const SAME_QUESTION = 0.6;

/** The article already holding this question (by its title or any match phrase). */
export function findSameQuestion(
  list: readonly StoredKbArticle[],
  question: string,
): StoredKbArticle | undefined {
  let best: { row: StoredKbArticle; score: number } | undefined;
  for (const row of list) {
    for (const phrase of [row.title, ...splitPhrases(row.match)]) {
      const score = questionSimilarity(phrase, question);
      if (score >= SAME_QUESTION && (!best || score > best.score)) best = { row, score };
    }
  }
  return best?.row;
}

/* ---------------------------------------------------------------- mining */

/** One question a customer asked and the staff reply that answered it, already scrubbed. */
export interface MinedPair {
  question: string;
  steps: string[];
  source: KbSource;
}

export interface MergeResult {
  list: StoredKbArticle[];
  added: number;
  merged: number;
  /** Pairs whose staff reply had already been counted. */
  repeated: number;
  /** Pairs dropped because the list is full. */
  overflow: number;
}

const shortTitle = (question: string) =>
  question.length > 60 ? `${question.slice(0, 58).trimEnd()}…` : question;

/**
 * Fold learned pairs into the list.
 *
 * The same question again bumps the article it matches (times seen, latest
 * chat) instead of adding a copy, whatever that article's state: a rejected
 * question stays rejected, an approved one stays as the admin approved it —
 * its match phrases are not widened behind the admin's back. Only a pending
 * one gathers the new phrasing, so the admin sees how customers ask it.
 *
 * Everything new is `pending_review`. Nothing here can produce a live article.
 */
export function mergeMinedPairs(
  current: readonly StoredKbArticle[],
  pairs: readonly MinedPair[],
  now: string,
  makeId: () => string,
): MergeResult {
  const list = current.map((row) => ({ ...row }));
  const result: MergeResult = { list, added: 0, merged: 0, repeated: 0, overflow: 0 };
  const counted = new Set(
    list.flatMap((row) => (row.sources ?? []).map((source) => source.messageId)),
  );

  for (const pair of pairs) {
    if (counted.has(pair.source.messageId)) {
      result.repeated += 1;
      continue;
    }
    counted.add(pair.source.messageId);

    const same = findSameQuestion(list, pair.question);
    if (same) {
      const index = list.indexOf(same);
      const next: StoredKbArticle = {
        ...same,
        usageCount: (Number(same.usageCount) || 1) + 1,
        lastSeenAt: pair.source.at || now,
        sources: [pair.source, ...(same.sources ?? [])].slice(0, MAX_SOURCES),
      };
      if (kbStatusOf(same) === "pending_review") {
        const phrases = splitPhrases(same.match);
        const known = phrases.some((phrase) => norm(phrase) === norm(pair.question));
        if (!known && phrases.length < MAX_MATCH_PHRASES) {
          const joined = [...phrases, pair.question].join("\n");
          if (joined.length <= KB_LIMITS.match) next.match = joined;
        }
      }
      list[index] = next;
      result.merged += 1;
      continue;
    }

    if (list.length >= MAX_ARTICLES) {
      result.overflow += 1;
      continue;
    }
    list.push({
      id: makeId(),
      title: shortTitle(pair.question),
      match: pair.question,
      ask: "",
      steps: pair.steps.join("\n"),
      errorCodes: "",
      status: "pending_review",
      origin: "mined",
      usageCount: 1,
      sourceThreadId: pair.source.threadId,
      sources: [pair.source],
      createdAt: now,
      updatedAt: now,
      lastSeenAt: pair.source.at || now,
    });
    result.added += 1;
  }
  return result;
}

/* ----------------------------------------------------------- admin input */

export interface KbDraft {
  title?: unknown;
  match?: unknown;
  steps?: unknown;
  ask?: unknown;
  errorCodes?: unknown;
  escalate?: unknown;
}

export interface CleanDraft {
  title: string;
  match: string;
  steps: string;
  ask: string;
  errorCodes: string;
  escalate: boolean;
}

export type DraftCheck =
  { ok: true; value: CleanDraft } | { ok: false; field: keyof CleanDraft; error: string };

const text = (value: unknown) =>
  String(typeof value === "string" ? value : "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * An admin's article, checked — not scrubbed.
 *
 * The old save ran admin text through the chat scrubber, which deletes every
 * four-to-eight digit number, the first word after «مرحباً», anything shaped
 * like an order code… so «اضغط 2 ثم 1234» lost its number and a step about a
 * 2124-4508 error lost its code. An admin's own words are kept as written.
 * What is still refused is what must never be in an answer a bot repeats to
 * every customer: a card number, a password or PIN, a CVV.
 */
export function checkDraft(input: KbDraft): DraftCheck {
  const value: CleanDraft = {
    title: text(input.title).replace(/\s+/g, " "),
    match: text(input.match),
    steps: text(input.steps),
    ask: text(input.ask).replace(/\s+/g, " "),
    errorCodes: text(input.errorCodes).replace(/\s+/g, " "),
    escalate: input.escalate === true,
  };
  if (!value.title) return { ok: false, field: "title", error: "اكتب عنواناً للإجابة." };
  if (!value.escalate && splitSteps(value.steps).length === 0)
    return {
      ok: false,
      field: "steps",
      error: "اكتب خطوة واحدة على الأقل، أو فعّل التحويل للإدارة.",
    };
  for (const field of Object.keys(KB_LIMITS) as (keyof typeof KB_LIMITS)[]) {
    if (value[field].length > KB_LIMITS[field])
      return { ok: false, field, error: `النص أطول من ${KB_LIMITS[field]} حرفاً.` };
  }
  for (const field of ["title", "match", "steps", "ask"] as const) {
    if (looksLikeSecret(value[field]))
      return {
        ok: false,
        field,
        error: "النص فيه رقم بطاقة أو كلمة مرور. احذفها: البوت يكرر هذا النص لكل الزبائن.",
      };
  }
  return { ok: true, value };
}

/* --------------------------------------------------------------- actions */

export type KbAction =
  | { action: "approve"; id: string }
  | { action: "reject"; id: string }
  | { action: "delete"; id: string }
  | { action: "update"; id: string; article: KbDraft; approve?: boolean }
  | { action: "create"; article: KbDraft }
  | { action: "bulk"; op: "approve" | "reject" | "delete"; ids: string[] };

export type ActionOutcome =
  | { ok: true; list: StoredKbArticle[]; touched: string[] }
  | { ok: false; status: number; error: string; field?: string };

/**
 * Apply one admin action to the list as it is now. Returns a new list; the
 * articles it does not name are passed through untouched (same objects).
 */
export function applyKbAction(
  current: readonly StoredKbArticle[],
  input: KbAction,
  ctx: { now: string; by: string; makeId: () => string },
): ActionOutcome {
  const list = [...current];
  const indexOf = (id: string) => list.findIndex((row) => row.id === id);
  const review = (row: StoredKbArticle, status: KbStatus): StoredKbArticle => ({
    ...row,
    status,
    updatedAt: ctx.now,
    reviewedAt: ctx.now,
    reviewedBy: ctx.by,
  });

  switch (input.action) {
    case "approve":
    case "reject":
    case "delete": {
      const index = indexOf(input.id);
      if (index === -1) return { ok: false, status: 404, error: "not_found" };
      if (input.action === "delete") list.splice(index, 1);
      else list[index] = review(list[index]!, input.action === "approve" ? "approved" : "disabled");
      return { ok: true, list, touched: [input.id] };
    }
    case "update": {
      const index = indexOf(input.id);
      if (index === -1) return { ok: false, status: 404, error: "not_found" };
      const checked = checkDraft(input.article);
      if (!checked.ok)
        return { ok: false, status: 400, error: checked.error, field: checked.field };
      const row = list[index]!;
      const next: StoredKbArticle = { ...row, ...checked.value, updatedAt: ctx.now };
      list[index] = input.approve ? review(next, "approved") : next;
      return { ok: true, list, touched: [input.id] };
    }
    case "create": {
      const checked = checkDraft(input.article);
      if (!checked.ok)
        return { ok: false, status: 400, error: checked.error, field: checked.field };
      if (list.length >= MAX_ARTICLES)
        return { ok: false, status: 409, error: "القائمة ممتلئة. احذف إجابات قديمة أولاً." };
      const id = ctx.makeId();
      // Written by an admin: live straight away.
      list.unshift({
        id,
        ...checked.value,
        status: "approved",
        origin: "admin",
        usageCount: 0,
        createdAt: ctx.now,
        updatedAt: ctx.now,
        reviewedAt: ctx.now,
        reviewedBy: ctx.by,
      });
      return { ok: true, list, touched: [id] };
    }
    case "bulk": {
      const ids = new Set(input.ids);
      const touched: string[] = [];
      if (input.op === "delete") {
        const kept = list.filter((row) => {
          if (!ids.has(row.id)) return true;
          touched.push(row.id);
          return false;
        });
        if (!touched.length) return { ok: false, status: 404, error: "not_found" };
        return { ok: true, list: kept, touched };
      }
      const status: KbStatus = input.op === "approve" ? "approved" : "disabled";
      const next = list.map((row) => {
        if (!ids.has(row.id)) return row;
        touched.push(row.id);
        return review(row, status);
      });
      if (!touched.length) return { ok: false, status: 404, error: "not_found" };
      return { ok: true, list: next, touched };
    }
  }
}

/**
 * The request body, read strictly: unknown actions, missing ids and oversized
 * bulk lists are refused here, before anything is read or written.
 */
export function parseKbAction(data: Record<string, unknown>): KbAction | { error: string } {
  const id = typeof data["id"] === "string" ? data["id"].trim() : "";
  const article =
    data["article"] && typeof data["article"] === "object" ? (data["article"] as KbDraft) : null;
  switch (data["action"]) {
    case "approve":
    case "reject":
    case "delete":
      return id ? { action: data["action"], id } : { error: "missing_id" };
    case "update":
      if (!id) return { error: "missing_id" };
      if (!article) return { error: "missing_article" };
      return { action: "update", id, article, approve: data["approve"] === true };
    case "create":
      return article ? { action: "create", article } : { error: "missing_article" };
    case "bulk": {
      const op = data["op"];
      if (op !== "approve" && op !== "reject" && op !== "delete") return { error: "bad_op" };
      const ids = Array.isArray(data["ids"])
        ? [...new Set(data["ids"].filter((x): x is string => typeof x === "string" && !!x))]
        : [];
      if (!ids.length) return { error: "missing_ids" };
      if (ids.length > MAX_BULK) return { error: "too_many_ids" };
      return { action: "bulk", op, ids };
    }
    default:
      return { error: "unknown_action" };
  }
}
