/**
 * Learning answers from the shop's own chats.
 *
 * Every conversation where a person from the shop answered a customer —
 * support chats, order threads, replies sent from Telegram, open or closed —
 * is read for question → answer pairs. Each pair is checked for personal data
 * (a pair holding any is dropped whole), scrubbed, and folded into
 * `settings.kbArticles` as `pending_review`: nothing learned here reaches a
 * customer until an admin approves it on «إجابات تعلّمها البوت».
 *
 * ## Reading only what is new
 *
 * D1 bills rows read, and the shop has hit its read limit before. The job
 * keeps a cursor (`store_kv` key `kb_mining_state`, outside the store
 * document, so saving it does not rewrite the catalogue) and works in passes:
 *
 * - A pass covers the messages sent in the window `(passStart, passUntil]`.
 *   `passUntil` is fixed when the pass begins, two minutes in the past, so a
 *   message still being written is not half-read.
 * - The threads that can hold such messages are those whose
 *   `last_message_at` is after `passStart`. They are visited in id order, a
 *   batch at a time, with `afterId` remembering where the last batch stopped —
 *   id order because it does not move when a conversation gets a new message
 *   mid-pass, so no thread is read twice or skipped.
 * - A thread the shop never answered in the window (`lastAdminMessageAt`
 *   before it, or an assistant-only conversation) is skipped without reading
 *   one of its messages. Otherwise only that window's messages are read, at
 *   most `MESSAGES_PER_THREAD`, plus a few just before it when the first reply
 *   in the window answers a question asked earlier.
 * - When a batch comes back short the pass is done, and the next one starts
 *   at this one's `passUntil`.
 *
 * The very first pass starts at the beginning of time — the whole history,
 * forty conversations a batch — and every later pass reads one day of chats.
 *
 * A staff reply's message id is kept on the article it fed, so a window read
 * twice (a crash between saving the articles and saving the cursor) does not
 * count the same answer twice. Two runs at once (the cron and the admin's
 * «تعلّم الآن») are kept apart by a short lease on the cursor row.
 */

import { d1All, d1Ready, getMessages, getStore, listThreads, updateStore } from "../db.server";
import { readMessageRow } from "../chat-message-row";
import { d1RunChanges } from "../d1.server";
import { norm } from "./normalize";
import { looksLikeSecret } from "./sensitive";
import { countKb, mergeMinedPairs, readKbList, type KbCounts, type MinedPair } from "./kb-articles";
import type { Thread, ChatMessage } from "../types";

/** Regex patterns for sensitive data scrubbing */
const SENSITIVE_PATTERNS = [
  // Emails
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  // Passwords / credentials: the word, any filler («is», «مالتي», «:»), and the value.
  /(?:كلمة المرور|كلمه المرور|كلمة السر|كلمه السر|الباسورد|باسورد|الباس|password|passwd|pass|pin)(?:\s*(?:is|هو|هي|مالتي|مالي|[:=-]))*\s*[^\s,،]+/gi,
  /(?:البريد|الايميل|الحساب|email|user)\s*[:=]?\s*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi,
  // OTP codes, prefixed or standalone — but not device error codes like 2137-8056
  /(?:كود التحقق|رمز التحقق|كود|otp|code)\s*[:=]?\s*\d{4,8}(?!\d)/gi,
  /(?<![\d-])\d{4,8}(?![\d-])/g,
  // Order numbers: shop codes and mixed letter+digit references
  /\b(?:ord-[a-zA-Z0-9_-]+|BN-?(?:G-?)?[A-Za-z0-9]{4,})\b/gi,
  /#?\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,12}\b/g,
  // Phone numbers (Iraqi and international)
  /(?:\+?964|00964|07)[0-9]{8,10}\b/g,
  // IBAN / Card / Master numbers
  /\b(?:\d[ -]*?){13,19}\b/g,
];

/** Clean human greetings and personal addressing from admin text */
function scrubGreetings(text: string): string {
  return text
    .replace(
      /^(?:أهلاً|مرحباً|هلا|حياك الله|حبيبي|عزيزي|أخي|اخي|يا هلا|مساء الخير|صباح الخير)\s*([ء-ي]+)?\s*[,،-]?\s*/i,
      "",
    )
    .replace(/(?:تدلل|من عيوني|بخدمتك|حياك الله|تكرم|أهلاً بك)\s*[,،.]?\s*$/i, "")
    .trim();
}

/**
 * Scrub a CHAT message before it can become an article. Only for text a
 * customer or staff member typed into a conversation — never for what an
 * admin writes on the answers screen (see `checkDraft` in kb-articles.ts).
 */
export function sanitizeTextForKnowledge(text: string): string {
  if (!text) return "";
  let clean = text;
  for (const pattern of SENSITIVE_PATTERNS) {
    clean = clean.replace(pattern, " ");
  }
  // Spaces collapse; line breaks survive, they separate the answer's steps.
  clean = clean
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .trim();
  clean = scrubGreetings(clean);
  return clean;
}

/**
 * Words that mean a message is about a secret, a payment instrument or where
 * someone lives. A pair containing any of them is dropped whole: scrubbing
 * leaked («Your password is Hunter2» became «Your Hunter2»), and a name or a
 * street cannot be scrubbed reliably at all.
 */
const UNSAFE_KEYWORDS = [
  "كلمة المرور",
  "كلمه المرور",
  "كلمة السر",
  "كلمه السر",
  "باسورد",
  "باسوورد",
  "الباس",
  "الرمز السري",
  "الرقم السري",
  "password",
  "passwd",
  "otp",
  "رمز التحقق",
  "كود التحقق",
  "ايميل",
  "إيميل",
  "الايميل",
  "البريد",
  "email",
  "e-mail",
  "gmail",
  "hotmail",
  "yahoo",
  "وصل التحويل",
  "صورة الحوالة",
  "رقم البطاقة",
  "رقم الحساب",
  "cvv",
  "iban",
  "mastercard",
  "zaincash",
  // Addresses
  "عنوان",
  "عنواني",
  "عنوانك",
  "شارع",
  "زقاق",
  "محلة",
  "محله",
  "قرب",
  "مقابل",
  "نقطة دالة",
  "نقطه داله",
  "دار رقم",
  "address",
  "street",
];

/** Something that reads like a phone number, card number or email address. */
const UNSAFE_PATTERNS = [
  /(?:\+?964|00964|\b0)7\d{9}\b/,
  /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /\b(?:at|dot)\s+(?:gmail|hotmail|yahoo|outlook)\b/i,
];

/** Whether a message must never feed the knowledge base, whatever its length. */
export function containsUnsafeContent(text: string, customerName?: string): boolean {
  const lower = String(text ?? "").toLowerCase();
  if (!lower.trim()) return false;
  if (UNSAFE_KEYWORDS.some((keyword) => lower.includes(keyword))) return true;
  if (UNSAFE_PATTERNS.some((pattern) => pattern.test(text))) return true;
  if (looksLikeSecret(text)) return true;
  // The customer's own name (any part of three letters or more) marks a personal reply.
  const flat = ` ${norm(text)} `;
  const nameParts = norm(customerName ?? "")
    .split(" ")
    .filter((part) => part.length >= 3);
  if (nameParts.some((part) => flat.includes(` ${part} `))) return true;
  return false;
}

/* --------------------------------------------------------- pair extraction */

/** «شكراً», «هلا», «اوك» — a message, but not a question anybody can learn from. */
const NOT_A_QUESTION = new Set(
  [
    "شكرا",
    "شكرا جزيلا",
    "مشكور",
    "مشكورين",
    "تسلم",
    "تسلمون",
    "هلا",
    "هلو",
    "مرحبا",
    "السلام عليكم",
    "اوك",
    "اوكي",
    "تمام",
    "ok",
    "okay",
    "thanks",
    "thank you",
  ].map(norm),
);

const textOf = (message: ChatMessage) =>
  typeof message.body?.["text"] === "string" ? (message.body["text"] as string).trim() : "";

/** A plain text message (rows from before `kind` existed count as text). */
const isText = (message: ChatMessage) => (message.kind ?? "text") === "text";

/** A text the customer typed. */
function isCustomerText(message: ChatMessage): boolean {
  return message.senderRole === "user" && isText(message) && !!textOf(message);
}

/**
 * A text a person from the shop typed — in the inbox or from Telegram. Not the
 * shop's cards (credentials, codes, payment prompts are other kinds), not the
 * queue's «⏳ نرجو الرد» nudges, not an internal note.
 */
function isStaffText(message: ChatMessage): boolean {
  if (message.senderRole !== "admin" || !isText(message)) return false;
  const body = message.body ?? {};
  if (body["internal"] === true || body["isInternal"] === true || body["reminder"] === true)
    return false;
  const text = textOf(message);
  return !!text && !text.startsWith("⏳");
}

export interface MessageWindow {
  /** Exclusive. `EPOCH` = from the beginning. */
  from: string;
  /** Inclusive. */
  until: string;
}

export const EPOCH = "";

const inWindow = (at: string | undefined, window: MessageWindow) =>
  at ? at > window.from && at <= window.until : window.from === EPOCH;

interface RawPair {
  question: string;
  answer: string;
  answerId: string;
  answerAt: string;
}

/**
 * Question → answer pairs in a conversation, in order. The customer's
 * messages since the shop last spoke (the last three) are the question; the
 * shop's messages that follow, up to the customer's next one (the first
 * three), are the answer. The assistant's own messages and the shop's cards
 * in between are ignored, so «question → bot → hand-over → staff reply»
 * still pairs the question with the person's answer. Only pairs whose first
 * staff reply falls in `window` are returned: earlier messages are context,
 * already learned from in an earlier pass.
 */
export function pairsInConversation(
  threadId: string,
  messages: readonly ChatMessage[],
  window: MessageWindow,
): RawPair[] {
  const pairs: RawPair[] = [];
  let asked: ChatMessage[] = [];
  let answer: ChatMessage[] = [];
  const close = () => {
    if (!asked.length || !answer.length) return;
    const first = answer[0]!;
    if (!inWindow(first.createdAt, window)) return;
    pairs.push({
      question: asked.slice(-3).map(textOf).join("\n"),
      answer: answer.slice(0, 3).map(textOf).join("\n"),
      answerId: first.id || `${threadId}#${messages.indexOf(first)}`,
      answerAt: first.createdAt || "",
    });
  };
  for (const message of messages) {
    if (isCustomerText(message)) {
      if (answer.length) {
        close();
        asked = [];
        answer = [];
      }
      asked.push(message);
    } else if (isStaffText(message) && asked.length) {
      answer.push(message);
    }
  }
  close();
  return pairs;
}

/**
 * The pairs of one conversation that are safe to learn from, scrubbed.
 * A pair with anything personal in it — on either side — is dropped whole.
 */
export function minePairs(
  thread: Pick<Thread, "id" | "userName">,
  messages: readonly ChatMessage[],
  window: MessageWindow = { from: EPOCH, until: "￿" },
): MinedPair[] {
  const out: MinedPair[] = [];
  for (const pair of pairsInConversation(thread.id, messages, window)) {
    if (pair.question.length < 6 || pair.answer.length < 15) continue;
    if (containsUnsafeContent(pair.question, thread.userName)) continue;
    if (containsUnsafeContent(pair.answer, thread.userName)) continue;

    const question = sanitizeTextForKnowledge(pair.question).replace(/\s+/g, " ").trim();
    const answer = sanitizeTextForKnowledge(pair.answer);
    if (question.length < 6 || answer.length < 15) continue;
    if (NOT_A_QUESTION.has(norm(question))) continue;
    if (looksLikeSecret(question) || looksLikeSecret(answer)) continue;

    const steps = answer
      .split(/\n+|(?<=[.!؟?])\s+/)
      .map((step) => step.replace(/^\d+[-.)]\s*/, "").trim())
      .filter((step) => step.length >= 3);
    out.push({
      question,
      steps: steps.length ? steps : [answer],
      source: { threadId: thread.id, messageId: pair.answerId, at: pair.answerAt },
    });
  }
  return out;
}

/**
 * The pairs of one whole conversation (every message, open or closed), each
 * marked as waiting for an admin. For callers that mine one thread on
 * purpose; the job itself reads windows (`runKbMining`).
 */
export async function mineKnowledgeFromThread(
  thread: Thread,
): Promise<(MinedPair & { status: "pending_review" })[]> {
  const messages = await getMessages(thread.id);
  return minePairs(thread, messages).map((pair) => ({
    ...pair,
    status: "pending_review" as const,
  }));
}

/* ------------------------------------------------------------ the cursor */

export interface KbMiningState {
  /** Every message up to here (inclusive) has been read. `EPOCH` = never ran. */
  passStart: string;
  /** End of the pass under way (inclusive); null between passes. */
  passUntil: string | null;
  /** The last thread id of the pass under way already read. */
  afterId: string;
  /** When the last pass finished. */
  lastPassDoneAt?: string;
  lastRunAt?: string;
  lastAdded?: number;
  lastMerged?: number;
  /** Lease: another run is under way until then. */
  lockUntil?: string;
}

const STATE_KEY = "kb_mining_state";
/** Without D1 the cursor lives in the settings it is saved with. */
const SETTINGS_STATE_KEY = "kbMiningState";
export const THREADS_PER_BATCH = 40;
export const MESSAGES_PER_THREAD = 150;
/** How many recently active threads a daily pass lists through the date index. */
const ACTIVE_SCAN_LIMIT = 1000;
const SETTLE_MS = 2 * 60_000;
const LEASE_MS = 3 * 60_000;
/** A finished pass is followed by the next one about a day later. */
export const PASS_INTERVAL_MS = 23 * 60 * 60_000;

const freshState = (): KbMiningState => ({ passStart: EPOCH, passUntil: null, afterId: "" });

function readState(raw: unknown): KbMiningState {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object") return freshState();
  const state = value as Partial<KbMiningState>;
  return {
    ...state,
    passStart: typeof state.passStart === "string" ? state.passStart : EPOCH,
    passUntil: typeof state.passUntil === "string" ? state.passUntil : null,
    afterId: typeof state.afterId === "string" ? state.afterId : "",
  };
}

/**
 * Whether this runtime stores in D1. A test double of `db.server` that has
 * no `d1Ready` reads as "no" (the access itself is what throws there). A real
 * D1 failure — `d1Ready()` rejecting — is NOT swallowed: falling back to JSON
 * storage in production would learn into a store nobody reads.
 */
async function usingD1(): Promise<boolean> {
  let ready: typeof d1Ready;
  try {
    ready = d1Ready;
    if (typeof ready !== "function") return false;
  } catch {
    return false;
  }
  return ready();
}

/** The cursor, as stored. */
export async function readMiningState(): Promise<KbMiningState> {
  if (await usingD1()) {
    const rows = await d1All<{ value: string }>(
      `SELECT value FROM store_kv WHERE key = ? LIMIT 1`,
      STATE_KEY,
    );
    return readState(rows[0]?.value);
  }
  const settings = ((await getStore()).settings ?? {}) as Record<string, unknown>;
  return readState(settings[SETTINGS_STATE_KEY]);
}

interface Claim {
  state: KbMiningState;
  stamp: string;
}

/**
 * Take the lease, or learn that another run holds it. Compare-and-set on the
 * row's `updated_at`, so two runs that read the same state cannot both win.
 */
async function claim(now: Date): Promise<Claim | null> {
  const rows = await d1All<{ value: string; updated_at: string }>(
    `SELECT value, updated_at FROM store_kv WHERE key = ? LIMIT 1`,
    STATE_KEY,
  );
  const row = rows[0];
  const state = readState(row?.value);
  if (state.lockUntil && Date.parse(state.lockUntil) > now.getTime()) return null;
  const stamp = `${new Date().toISOString()}#${Math.random().toString(36).slice(2, 8)}`;
  const locked = JSON.stringify({
    ...state,
    lockUntil: new Date(now.getTime() + LEASE_MS).toISOString(),
  });
  const changes = row
    ? await d1RunChanges(
        `UPDATE store_kv SET value = ?, updated_at = ? WHERE key = ? AND updated_at = ?`,
        locked,
        stamp,
        STATE_KEY,
        row.updated_at,
      )
    : await d1RunChanges(
        `INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING`,
        STATE_KEY,
        locked,
        stamp,
      );
  return changes === 1 ? { state, stamp } : null;
}

async function release(held: Claim, state: KbMiningState): Promise<void> {
  const { lockUntil: _lease, ...rest } = state;
  const changes = await d1RunChanges(
    `UPDATE store_kv SET value = ?, updated_at = ? WHERE key = ? AND updated_at = ?`,
    JSON.stringify(rest),
    new Date().toISOString(),
    STATE_KEY,
    held.stamp,
  );
  if (changes !== 1) console.warn("[kb-mining:cursor_lease_lost]");
}

/* ------------------------------------------------------------ the reads */

interface ThreadRow {
  id: string;
  doc: string;
}

function parseThread(row: ThreadRow): Thread | null {
  try {
    const thread = JSON.parse(row.doc) as Thread;
    return thread && typeof thread === "object" ? { ...thread, id: row.id } : null;
  } catch {
    return null;
  }
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The next batch of threads that may hold messages after `passStart`, in id order. */
async function nextThreadsD1(state: KbMiningState, limit: number): Promise<Thread[]> {
  let rows: ThreadRow[] | null = null;
  if (state.passStart !== EPOCH) {
    /*
      A daily pass: the conversations active since the last one are few, and
      the date index finds them without touching the rest. Sorted by id here
      so the batches page the same way the history pass does.
    */
    const active = await d1All<ThreadRow>(
      `SELECT id, doc FROM threads WHERE last_message_at > ?
        ORDER BY last_message_at ASC LIMIT ?`,
      state.passStart,
      ACTIVE_SCAN_LIMIT + 1,
    );
    if (active.length <= ACTIVE_SCAN_LIMIT) {
      rows = active
        .filter((row) => row.id > state.afterId)
        .sort(byId)
        .slice(0, limit);
    }
  }
  /*
    The history pass (or a day busier than that list): walk the primary key,
    `limit` rows at a time.
  */
  rows ??= await d1All<ThreadRow>(
    `SELECT id, doc FROM threads
      WHERE last_message_at > ? AND id > ? ORDER BY id ASC LIMIT ?`,
    state.passStart,
    state.afterId,
    limit,
  );
  return rows.map(parseThread).filter((thread): thread is Thread => !!thread);
}

async function windowMessagesD1(threadId: string, window: MessageWindow): Promise<ChatMessage[]> {
  const rows = await d1All<{ id: string; doc: string }>(
    `SELECT id, doc FROM messages
      WHERE thread_id = ? AND created_at > ? AND created_at <= ? AND COALESCE(internal, 0) = 0
      ORDER BY created_at ASC, id ASC LIMIT ?`,
    threadId,
    window.from,
    window.until,
    MESSAGES_PER_THREAD,
  );
  return rows.map((row) => readMessageRow({ doc: row.doc, rowId: row.id, threadId }));
}

async function contextBeforeD1(threadId: string, at: string): Promise<ChatMessage[]> {
  const rows = await d1All<{ id: string; doc: string }>(
    `SELECT id, doc FROM messages
      WHERE thread_id = ? AND created_at <= ? AND COALESCE(internal, 0) = 0
      ORDER BY created_at DESC, id DESC LIMIT 6`,
    threadId,
    at,
  );
  return rows.reverse().map((row) => readMessageRow({ doc: row.doc, rowId: row.id, threadId }));
}

/** Without D1 (development, JSON storage): the same pass over the stored threads. */
async function nextThreadsJson(state: KbMiningState, limit: number): Promise<Thread[]> {
  const all = await listThreads();
  return all
    .filter((thread) =>
      thread.lastMessageAt ? thread.lastMessageAt > state.passStart : state.passStart === EPOCH,
    )
    .filter((thread) => String(thread.id) > state.afterId)
    .sort(byId)
    .slice(0, limit);
}

/**
 * Whether a person from the shop can have answered in this thread during the
 * window. An assistant-only conversation, or one whose last staff reply is
 * older than the window, is skipped without reading a message.
 */
export function staffMayHaveAnswered(thread: Thread, window: MessageWindow): boolean {
  const lastStaff = thread.lastAdminMessageAt || thread.lastAdminActivityAt;
  if (lastStaff) return lastStaff > window.from;
  // Never answered by a person: the assistant's own conversation.
  if (thread.chatType === "AUTOMATED_SUPPORT") return false;
  // Rows older than the field: only the history pass reads them.
  return window.from === EPOCH;
}

/* ------------------------------------------------------------- the job */

export interface KbMiningResult {
  /** Another run held the lease; nothing was done. */
  busy: boolean;
  /** Threads looked at (their stored document only). */
  threadsChecked: number;
  /** Threads whose messages were read. */
  threadsRead: number;
  pairsFound: number;
  /** New answers waiting for an admin. */
  added: number;
  /** Questions already known: their article's «times seen» went up. */
  merged: number;
  /** The pass under way finished. */
  done: boolean;
  /** This run read the history (the first pass). */
  history: boolean;
  counts?: KbCounts;
}

let idCounter = 0;
const makeId = () =>
  `kb_mined_${Date.now().toString(36)}${(idCounter++).toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;

/** Fold pairs into the store's list: one read-modify-write of the list as it is now. */
async function saveMined(
  pairs: MinedPair[],
  now: string,
  extraSettings?: Record<string, unknown>,
): Promise<{ added: number; merged: number; counts: KbCounts }> {
  let added = 0;
  let merged = 0;
  let counts: KbCounts = { pending: 0, approved: 0, disabled: 0, total: 0 };
  await updateStore((doc) => {
    const settings = (doc.settings ?? {}) as Record<string, unknown>;
    const result = mergeMinedPairs(readKbList(settings["kbArticles"]), pairs, now, makeId);
    // The mutator can run again on a fresher document: the last run's numbers stand.
    added = result.added;
    merged = result.merged;
    counts = countKb(result.list);
    return { ...doc, settings: { ...settings, kbArticles: result.list, ...extraSettings } };
  });
  return { added, merged, counts };
}

const idle = (history: boolean): KbMiningResult => ({
  busy: false,
  threadsChecked: 0,
  threadsRead: 0,
  pairsFound: 0,
  added: 0,
  merged: 0,
  done: false,
  history,
});

/**
 * Read up to `batches` batches of conversations from the cursor and learn
 * from them. Safe to call from the cron and from the admin at the same time.
 */
export async function runKbMining(
  options: { batches?: number; now?: Date; threadsPerBatch?: number } = {},
): Promise<KbMiningResult> {
  const now = options.now ?? new Date();
  const batches = Math.max(1, Math.min(options.batches ?? 1, 10));
  const perBatch = Math.max(1, Math.min(options.threadsPerBatch ?? THREADS_PER_BATCH, 100));
  const d1 = await usingD1();

  const held = d1 ? await claim(now) : null;
  if (d1 && !held) return { ...idle(false), busy: true };
  let state = held ? held.state : await readMiningState();
  const result = idle(state.passStart === EPOCH);
  const pairs: MinedPair[] = [];

  try {
    for (let batch = 0; batch < batches && !result.done; batch++) {
      if (!state.passUntil) {
        state = {
          ...state,
          passUntil: new Date(now.getTime() - SETTLE_MS).toISOString(),
          afterId: "",
        };
      }
      const window: MessageWindow = { from: state.passStart, until: state.passUntil! };
      const threads = d1
        ? await nextThreadsD1(state, perBatch)
        : await nextThreadsJson(state, perBatch);
      result.threadsChecked += threads.length;

      for (const thread of threads) {
        if (!staffMayHaveAnswered(thread, window)) continue;
        result.threadsRead += 1;
        let messages = d1
          ? await windowMessagesD1(thread.id, window)
          : (await getMessages(thread.id)).filter((m) => inWindow(m.createdAt, window));
        /*
          The first staff reply in the window may answer a question asked
          before it: read the few messages just before, once.
        */
        const first = messages.find((m) => isCustomerText(m) || isStaffText(m));
        if (d1 && window.from !== EPOCH && first && isStaffText(first)) {
          messages = [...(await contextBeforeD1(thread.id, window.from)), ...messages];
        }
        pairs.push(...minePairs(thread, messages, window));
      }

      const last = threads[threads.length - 1];
      if (last) state = { ...state, afterId: last.id };
      if (threads.length < perBatch) {
        state = {
          ...state,
          passStart: state.passUntil!,
          passUntil: null,
          afterId: "",
          lastPassDoneAt: now.toISOString(),
        };
        result.done = true;
      }
    }

    result.pairsFound = pairs.length;
    state = { ...state, lastRunAt: now.toISOString() };
    if (d1) {
      // Nothing learned: the catalogue document is not rewritten for nothing.
      if (pairs.length) Object.assign(result, await saveMined(pairs, now.toISOString()));
      await release(held!, { ...state, lastAdded: result.added, lastMerged: result.merged });
    } else {
      Object.assign(
        result,
        await saveMined(pairs, now.toISOString(), { [SETTINGS_STATE_KEY]: state }),
      );
    }
    return result;
  } catch (error) {
    // The cursor stays where it was: the same window is read again next time.
    if (held) await release(held, held.state).catch(() => undefined);
    throw error;
  }
}

/**
 * The cron's hook (every 15 minutes): while a pass is under way — the history
 * at first — two batches a run; once caught up, a new pass about a day after
 * the last one finished. Nothing due costs one read of the cursor row.
 */
export async function runScheduledKbMining(now = new Date()): Promise<KbMiningResult | null> {
  const state = await readMiningState();
  const due =
    !!state.passUntil ||
    !state.lastPassDoneAt ||
    now.getTime() - Date.parse(state.lastPassDoneAt) >= PASS_INTERVAL_MS;
  if (!due) return null;
  return runKbMining({ batches: 2, now });
}

/** What the admin screen shows about the job. */
export function describeMining(state: KbMiningState) {
  return {
    lastRunAt: state.lastRunAt ?? null,
    lastPassDoneAt: state.lastPassDoneAt ?? null,
    readUpTo: state.passStart || null,
    inProgress: !!state.passUntil,
    history: state.passStart === EPOCH,
  };
}

/**
 * Older name: one run from the cursor, reported in the old shape.
 * @deprecated use `runKbMining`.
 */
export async function mineAllResolvedThreads(): Promise<{
  totalMined: number;
  mergedCount: number;
  newArticlesCount: number;
}> {
  const result = await runKbMining({ batches: 3 });
  return {
    totalMined: result.pairsFound,
    mergedCount: result.merged,
    newArticlesCount: result.added,
  };
}
