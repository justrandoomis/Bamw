/**
 * Search every conversation the shop has had — and every account or code it
 * delivered — for the admins.
 *
 * Two ways to answer, the same results shape:
 *
 * - **index** — the FTS5 trigram tables from
 *   `migrations/20261215_chat_search_index.sql`. Matches are read newest first
 *   by rowid (FTS5 walks its index backwards, no sort), a page at a time, so a
 *   page reads about a page of rows whatever the history's size.
 * - **scan** — before that migration is applied, or for a word shorter than
 *   three letters (trigrams cannot find those): the newest `SCAN_ROWS` rows,
 *   folded and compared here. Bounded, and the response says `partial`, so
 *   the screen can say it searched only the recent past and offer to look
 *   further back — one more bounded window per tap.
 *
 * Nothing here logs the query or a row's contents: messages carry account
 * credentials.
 */
import { readMessageRow } from "../chat-message-row";
import { d1All, d1First, getD1 } from "../d1.server";
import { MIN_INDEXED_WORD, foldForSearch, matchRanges, searchWords } from "./fold";
import { DELIVERY_INDEX, MESSAGE_INDEX, MESSAGE_TEXT_FIELDS, THREAD_INDEX } from "./index-sql";
import type {
  ChatSearchDeliveryHit,
  ChatSearchHit,
  ChatSearchKind,
  ChatSearchMember,
  ChatSearchMessageHit,
  ChatSearchOrderRef,
  ChatSearchRequest,
  ChatSearchResponse,
  ChatSearchSnippet,
  ChatSearchThreadHit,
} from "./types";

export const MAX_PAGE = 30;
const DEFAULT_PAGE = 20;
/** Rows one scan page reads from `messages` when there is no index. */
export const SCAN_ROWS = 1500;
const SCAN_DELIVERY_ROWS = 500;
const SCAN_THREAD_ROWS = 300;
const MAX_THREAD_HITS = 8;
/** A member's newest conversations / orders a filter reaches. */
const MAX_SCOPE_IDS = 50;
/** Ids per lookup statement — well under D1's 100 bound parameters. */
const LOOKUP_CHUNK = 40;
const MAX_ROWID = Number.MAX_SAFE_INTEGER;
const SNIPPET_CHARS = 160;

const KIND_SQL: Record<Exclude<ChatSearchKind, "all" | "delivery">, string> = {
  credentials: `('item_credentials','item_verification_code','discount_code')`,
  text: `('text','system','instructions','shipping_update')`,
  media: `('image','video','audio','payment_receipt','login_proof')`,
};
const KIND_SET: Record<keyof typeof KIND_SQL, ReadonlySet<string>> = {
  credentials: new Set(["item_credentials", "item_verification_code", "discount_code"]),
  text: new Set(["text", "system", "instructions", "shipping_update"]),
  media: new Set(["image", "video", "audio", "payment_receipt", "login_proof"]),
};
const CREDENTIAL_KINDS = KIND_SET.credentials;
/** Card fields worth a copy button: the account, the code. */
const COPYABLE_FIELDS = new Set([
  "email",
  "username",
  "accountUser",
  "code",
  "activationCode",
  "cardCode",
]);

/* ─────────────────────────────── cursor ─────────────────────────────── */

interface Cursor {
  /** Exclusive upper rowid for each source; null once it has nothing more. */
  m: number | null;
  d: number | null;
}

export function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify({ v: 1, m: cursor.m, d: cursor.d }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const padded = raw.replace(/-/g, "+").replace(/_/g, "/");
    const value = JSON.parse(atob(padded)) as { v?: number; m?: unknown; d?: unknown };
    const bound = (x: unknown) =>
      x === null ? null : Number.isSafeInteger(x) && (x as number) > 0 ? (x as number) : undefined;
    const m = bound(value.m);
    const d = bound(value.d);
    if (value.v !== 1 || m === undefined || d === undefined) return null;
    return { m, d };
  } catch {
    return null;
  }
}

/* ─────────────────────────────── helpers ─────────────────────────────── */

let indexState: { ok: boolean; at: number } | undefined;

/** Whether the migration is applied. A yes is remembered; a no is re-asked each minute. */
export async function hasSearchIndex(): Promise<boolean> {
  if (indexState && (indexState.ok || Date.now() - indexState.at < 60_000)) return indexState.ok;
  let ok = false;
  try {
    const row = await d1First<{ n: number }>(
      `SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('${MESSAGE_INDEX}', '${DELIVERY_INDEX}', '${THREAD_INDEX}')`,
    );
    ok = Number(row?.n ?? 0) === 3;
  } catch {
    ok = false;
  }
  indexState = { ok, at: Date.now() };
  return ok;
}

/** For tests: forget what `hasSearchIndex` learned. */
export function resetSearchIndexState() {
  indexState = undefined;
}

/** A phrase per word, so `"` in a query can never break the FTS5 syntax. */
export function ftsQuery(words: readonly string[]): string {
  return words.map((word) => `"${word.replace(/"/g, '""')}"`).join(" AND ");
}

/** Runs `sql(placeholders)` once per chunk of ids and concatenates the rows. */
async function lookup<T>(ids: Iterable<string>, sql: (placeholders: string) => string) {
  const unique = [...new Set([...ids].filter(Boolean))];
  const rows: T[] = [];
  for (let at = 0; at < unique.length; at += LOOKUP_CHUNK) {
    const chunk = unique.slice(at, at + LOOKUP_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    rows.push(...(await d1All<T>(sql(placeholders), ...chunk)));
  }
  return rows;
}

/** A Baghdad calendar day → the UTC instant it starts. */
function baghdadDayStart(day: string, plusDays = 0): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = Date.parse(`${day}T00:00:00+03:00`);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time + plusDays * 86_400_000).toISOString();
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** The searchable fields of a message body, in the index's order. */
function messageFields(body: Record<string, unknown>): Array<{ key: string; value: string }> {
  const fields: Array<{ key: string; value: string }> = [];
  for (const key of MESSAGE_TEXT_FIELDS) {
    const value = asText(body[key]).trim();
    if (value) fields.push({ key, value });
  }
  return fields;
}

function allWordsIn(values: readonly string[], words: readonly string[]): boolean {
  const folded = foldForSearch(values.join(" "));
  return words.every((word) => folded.includes(word));
}

/** The matched field, cut to a window around its first match, with the matches marked. */
export function makeSnippet(value: string, words: readonly string[]): ChatSearchSnippet {
  const flat = value.replace(/[\r\n\t]/g, " ");
  const ranges = matchRanges(flat, words);
  if (flat.length <= SNIPPET_CHARS) return { text: flat, marks: ranges };
  const first = ranges[0]?.[0] ?? 0;
  const start = Math.max(0, Math.min(first - 50, flat.length - SNIPPET_CHARS));
  const end = Math.min(flat.length, start + SNIPPET_CHARS);
  const prefix = start > 0 ? "…" : "";
  const text = `${prefix}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
  const marks = ranges
    .filter(([a, b]) => b > start && a < end)
    .map(([a, b]): [number, number] => [
      Math.max(a, start) - start + prefix.length,
      Math.min(b, end) - start + prefix.length,
    ]);
  return { text, marks };
}

function pickField<T extends { value: string }>(fields: readonly T[], words: readonly string[]) {
  const longest = [...words].sort((a, b) => b.length - a.length)[0] ?? "";
  return (
    fields.find((f) => foldForSearch(f.value).includes(longest)) ??
    fields.find((f) => words.some((w) => foldForSearch(f.value).includes(w))) ??
    fields[0]
  );
}

/* ─────────────────────────────── hits ─────────────────────────────── */

type Ranked<T> = T & { rid: number };

interface MessageRow {
  rid: number;
  id: string;
  thread_id: string;
  doc: string;
  created_at: string;
}

function messageHit(
  row: MessageRow,
  words: readonly string[],
): Ranked<ChatSearchMessageHit> | null {
  const message = readMessageRow({ doc: row.doc, rowId: row.id, threadId: row.thread_id });
  const fields = messageFields(message.body);
  if (
    !fields.length ||
    !allWordsIn(
      fields.map((f) => f.value),
      words,
    )
  )
    return null;
  const field = pickField(fields, words)!;
  const hit: Ranked<ChatSearchMessageHit> = {
    rid: row.rid,
    type: "message",
    key: `m:${message.id}`,
    messageId: message.id,
    threadId: row.thread_id,
    createdAt: row.created_at || message.createdAt,
    kind: message.kind,
    senderRole: message.senderRole,
    ...(message.senderName ? { senderName: message.senderName } : {}),
    member: null,
    order: null,
    snippet: makeSnippet(field.value, words),
    field: field.key,
  };
  if (CREDENTIAL_KINDS.has(message.kind) && COPYABLE_FIELDS.has(field.key)) hit.copy = field.value;
  return hit;
}

interface DeliveryRow {
  rid: number;
  id: string;
  order_id: string;
  kind: string | null;
  status: string | null;
  username: string | null;
  detected_game: string | null;
  product_title: string | null;
  slot_number: number | null;
  sent_at: string | null;
  created_at: string;
  archived_at: string | null;
}

const DELIVERY_COLUMNS = `d.rowid AS rid, d.id, d.order_id, d.kind, d.status, d.username,
  d.detected_game, oi.product_title, d.slot_number, d.sent_at, d.created_at, d.archived_at`;

function deliveryHit(
  row: DeliveryRow,
  words: readonly string[],
): Ranked<ChatSearchDeliveryHit> | null {
  const account = (row.username ?? "").trim();
  const game = (row.product_title || row.detected_game || "").trim();
  const fields = [
    { key: "account", value: account },
    { key: "game", value: game },
    { key: "game", value: (row.detected_game ?? "").trim() },
  ].filter((f) => f.value);
  if (
    !fields.length ||
    !allWordsIn(
      fields.map((f) => f.value),
      words,
    )
  )
    return null;
  const field = pickField(fields, words)!;
  return {
    rid: row.rid,
    type: "delivery",
    key: `d:${row.id}`,
    deliveryId: row.id,
    threadId: null,
    createdAt: row.sent_at || row.created_at,
    member: null,
    order: { id: row.order_id, code: "" },
    snippet: makeSnippet(field.value, words),
    field: field.key,
    ...(account ? { copy: account } : {}),
    game,
    account,
    status: row.status ?? "",
    slot: typeof row.slot_number === "number" ? row.slot_number : null,
    archived: Boolean(row.archived_at),
  };
}

/** What one source found for a page, and where it goes on from once all of it is used. */
interface SourcePage<T> {
  hits: Array<Ranked<T>>;
  /** The next exclusive rowid bound when every hit here is used; null when nothing is left. */
  bound: number | null;
  scanned: number;
}

const EMPTY_PAGE: SourcePage<never> = { hits: [], bound: null, scanned: 0 };

/* ─────────────────────────────── scope ─────────────────────────────── */

interface Scope {
  /** Only these conversations (member and/or order filter); undefined = all. */
  threadIds?: string[];
  /** Only these orders' deliveries; undefined = all. */
  orderIds?: string[];
  from?: string;
  to?: string;
}

async function resolveScope(input: ChatSearchRequest): Promise<Scope> {
  const scope: Scope = {};
  const from = input.from ? baghdadDayStart(input.from) : undefined;
  const to = input.to ? baghdadDayStart(input.to, 1) : undefined;
  if (from) scope.from = from;
  if (to) scope.to = to;

  if (input.member) {
    const threads = await d1All<{ id: string }>(
      `SELECT id FROM threads WHERE user_id = ? ORDER BY last_message_at DESC LIMIT ${MAX_SCOPE_IDS}`,
      input.member,
    );
    const orders = await d1All<{ id: string }>(
      `SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ${MAX_SCOPE_IDS}`,
      input.member,
    );
    scope.threadIds = threads.map((t) => t.id);
    scope.orderIds = orders.map((o) => o.id);
  }
  if (input.order) {
    const order = await d1First<{ id: string; thread_id: string | null }>(
      `SELECT id, CASE WHEN json_valid(doc) THEN json_extract(doc, '$.threadId') END AS thread_id
         FROM orders WHERE id = ?`,
      input.order,
    );
    const orderThreads = order ? [order.thread_id || "", `thr_${order.id}`].filter(Boolean) : [];
    const orderIds = order ? [order.id] : [];
    scope.threadIds = scope.threadIds
      ? scope.threadIds.filter((id) => orderThreads.includes(id))
      : orderThreads;
    scope.orderIds = scope.orderIds
      ? scope.orderIds.filter((id) => orderIds.includes(id))
      : orderIds;
  }
  return scope;
}

/** `AND <column> IN (?, …)` for a scope list; the list is ≤ MAX_SCOPE_IDS. */
function scopeClause(column: string, ids: string[] | undefined): { sql: string; binds: string[] } {
  if (!ids) return { sql: "", binds: [] };
  const scoped = ids.slice(0, MAX_SCOPE_IDS);
  const placeholders = scoped.map(() => "?").join(", ");
  return { sql: ` AND ${column} IN (${placeholders})`, binds: scoped };
}

function dateClause(column: string, scope: Scope): { sql: string; binds: string[] } {
  let sql = "";
  const binds: string[] = [];
  if (scope.from) {
    sql += ` AND ${column} >= ?`;
    binds.push(scope.from);
  }
  if (scope.to) {
    sql += ` AND ${column} < ?`;
    binds.push(scope.to);
  }
  return { sql, binds };
}

function inDateRange(at: string, scope: Scope): boolean {
  if (scope.from && at < scope.from) return false;
  if (scope.to && at >= scope.to) return false;
  return true;
}

function messageKindMatches(kind: string, filter: ChatSearchKind): boolean {
  if (filter === "all") return true;
  if (filter === "delivery") return false;
  return KIND_SET[filter].has(kind);
}

/* ─────────────────────────────── sources: index ─────────────────────────────── */

async function indexedMessages(
  words: string[],
  kind: ChatSearchKind,
  scope: Scope,
  below: number,
  limit: number,
): Promise<SourcePage<ChatSearchMessageHit>> {
  if (scope.threadIds && !scope.threadIds.length) return EMPTY_PAGE;
  const kindSql = kind === "all" || kind === "delivery" ? "" : ` AND kind IN ${KIND_SQL[kind]}`;
  const dates = dateClause("created_at", scope);
  const threads = scopeClause("thread_id", scope.threadIds);
  const matches = await d1All<{
    rid: number;
    message_id: string;
    thread_id: string;
    created_at: string;
  }>(
    `SELECT rowid AS rid, message_id, thread_id, created_at FROM ${MESSAGE_INDEX}
      WHERE ${MESSAGE_INDEX} MATCH ? AND rowid < ?${kindSql}${dates.sql}${threads.sql}
      ORDER BY rowid DESC LIMIT ?`,
    ftsQuery(words.filter((w) => w.length >= MIN_INDEXED_WORD)),
    below,
    ...dates.binds,
    ...threads.binds,
    limit + 1,
  );
  if (!matches.length) return EMPTY_PAGE;
  const docs = new Map(
    (
      await lookup<{ id: string; doc: string }>(
        matches.map((m) => m.message_id),
        (placeholders) => `SELECT id, doc FROM messages WHERE id IN (${placeholders})`,
      )
    ).map((row) => [row.id, row.doc]),
  );
  const hits: Array<Ranked<ChatSearchMessageHit>> = [];
  for (const match of matches) {
    const doc = docs.get(match.message_id);
    if (doc === undefined) continue;
    const hit = messageHit(
      {
        rid: match.rid,
        id: match.message_id,
        thread_id: match.thread_id,
        doc,
        created_at: match.created_at,
      },
      words,
    );
    if (hit) hits.push(hit);
  }
  const full = matches.length > limit;
  return { hits, bound: full ? matches[matches.length - 1]!.rid : null, scanned: matches.length };
}

async function indexedDeliveries(
  words: string[],
  scope: Scope,
  below: number,
  limit: number,
): Promise<SourcePage<ChatSearchDeliveryHit>> {
  if (scope.orderIds && !scope.orderIds.length) return EMPTY_PAGE;
  const dates = dateClause("created_at", scope);
  const orders = scopeClause("order_id", scope.orderIds);
  const matches = await d1All<{ rid: number; delivery_id: string }>(
    `SELECT rowid AS rid, delivery_id FROM ${DELIVERY_INDEX}
      WHERE ${DELIVERY_INDEX} MATCH ? AND rowid < ?${dates.sql}${orders.sql}
      ORDER BY rowid DESC LIMIT ?`,
    ftsQuery(words.filter((w) => w.length >= MIN_INDEXED_WORD)),
    below,
    ...dates.binds,
    ...orders.binds,
    limit + 1,
  );
  if (!matches.length) return EMPTY_PAGE;
  const rows = new Map(
    (
      await lookup<DeliveryRow>(
        matches.map((m) => m.delivery_id),
        (placeholders) =>
          `SELECT ${DELIVERY_COLUMNS} FROM order_delivery_items d
             LEFT JOIN order_items oi ON oi.id = d.order_item_id
            WHERE d.id IN (${placeholders})`,
      )
    ).map((row) => [row.id, row]),
  );
  const hits: Array<Ranked<ChatSearchDeliveryHit>> = [];
  for (const match of matches) {
    const row = rows.get(match.delivery_id);
    if (!row) continue;
    const hit = deliveryHit({ ...row, rid: match.rid }, words);
    if (hit) hits.push(hit);
  }
  const full = matches.length > limit;
  return { hits, bound: full ? matches[matches.length - 1]!.rid : null, scanned: matches.length };
}

/* ─────────────────────────────── sources: scan ─────────────────────────────── */

async function scannedMessages(
  words: string[],
  kind: ChatSearchKind,
  scope: Scope,
  below: number,
  limit: number,
): Promise<SourcePage<ChatSearchMessageHit>> {
  if (scope.threadIds && !scope.threadIds.length) return EMPTY_PAGE;
  /*
    With a member or order filter the conversation index (thread_id, …)
    narrows the read to their messages; without one, the newest rows by rowid
    — the table's own order — so the read stops after SCAN_ROWS either way.
  */
  const threads = scopeClause("thread_id", scope.threadIds);
  const rows = await d1All<MessageRow>(
    `SELECT rowid AS rid, id, thread_id, doc, created_at FROM messages
      WHERE rowid < ?${threads.sql}
      ORDER BY rowid DESC LIMIT ${SCAN_ROWS}`,
    below,
    ...threads.binds,
  );
  const hits: Array<Ranked<ChatSearchMessageHit>> = [];
  for (const row of rows) {
    if (!inDateRange(row.created_at, scope)) continue;
    const hit = messageHit(row, words);
    if (!hit || !messageKindMatches(hit.kind, kind)) continue;
    hits.push(hit);
    if (hits.length > limit) break;
  }
  const full = rows.length === SCAN_ROWS;
  return { hits, bound: full ? rows[rows.length - 1]!.rid : null, scanned: rows.length };
}

async function scannedDeliveries(
  words: string[],
  scope: Scope,
  below: number,
  limit: number,
): Promise<SourcePage<ChatSearchDeliveryHit>> {
  if (scope.orderIds && !scope.orderIds.length) return EMPTY_PAGE;
  const orders = scopeClause("d.order_id", scope.orderIds);
  const rows = await d1All<DeliveryRow>(
    `SELECT ${DELIVERY_COLUMNS} FROM order_delivery_items d
       LEFT JOIN order_items oi ON oi.id = d.order_item_id
      WHERE d.rowid < ?${orders.sql}
      ORDER BY d.rowid DESC LIMIT ${SCAN_DELIVERY_ROWS}`,
    below,
    ...orders.binds,
  ).catch(() => [] as DeliveryRow[]);
  const hits: Array<Ranked<ChatSearchDeliveryHit>> = [];
  for (const row of rows) {
    const hit = deliveryHit(row, words);
    if (!hit || !inDateRange(hit.createdAt, scope)) continue;
    hits.push(hit);
    if (hits.length > limit) break;
  }
  const full = rows.length === SCAN_DELIVERY_ROWS;
  return { hits, bound: full ? rows[rows.length - 1]!.rid : null, scanned: rows.length };
}

/* ─────────────────────────────── merge ─────────────────────────────── */

/**
 * Newest first across both sources, keeping each source in its own order so
 * that what one page used of a source is always a prefix — which is what lets
 * the cursor be a single rowid per source.
 */
export function mergePages(
  messages: SourcePage<ChatSearchMessageHit>,
  deliveries: SourcePage<ChatSearchDeliveryHit>,
  cursor: Cursor,
  limit: number,
): { hits: ChatSearchHit[]; next: Cursor } {
  const out: Array<Ranked<ChatSearchHit>> = [];
  let mi = 0;
  let di = 0;
  while (out.length < limit && (mi < messages.hits.length || di < deliveries.hits.length)) {
    const m = messages.hits[mi];
    const d = deliveries.hits[di];
    if (m && (!d || m.createdAt >= d.createdAt)) {
      out.push(m);
      mi++;
    } else if (d) {
      out.push(d);
      di++;
    }
  }
  const nextBound = (page: SourcePage<unknown>, used: number, previous: number | null) => {
    if (previous === null) return null;
    if (used >= page.hits.length) return page.bound;
    return used > 0 ? page.hits[used - 1]!.rid : previous;
  };
  return {
    hits: out.map(({ rid: _rid, ...hit }) => hit as ChatSearchHit),
    next: {
      m: nextBound(messages, mi, cursor.m),
      d: nextBound(deliveries, di, cursor.d),
    },
  };
}

/* ─────────────────────────────── threads ─────────────────────────────── */

interface ThreadCandidate {
  threadId: string;
  via: ChatSearchThreadHit["via"];
}

/** Conversations whose member or order the query names. First page only. */
async function threadCandidates(
  words: string[],
  rawQuery: string,
  indexed: boolean,
): Promise<ThreadCandidate[]> {
  const found: ThreadCandidate[] = [];
  const add = (threadId: string | null | undefined, via: ThreadCandidate["via"]) => {
    if (threadId && !found.some((f) => f.threadId === threadId)) found.push({ threadId, via });
  };

  // A phone number: the member's own phone, by the unique index's range.
  const digits = words.find((w) => /^\d{6,}$/.test(w));
  const userIds: Array<{ id: string; via: "phone" | "email" }> = [];
  if (digits) {
    const rows = await d1All<{ id: string }>(
      `SELECT id FROM users WHERE (phone >= ? AND phone < ?) OR (phone >= ? AND phone < ?) LIMIT 5`,
      `+964${digits}`,
      `+964${digits}~`,
      `+${digits}`,
      `+${digits}~`,
    );
    for (const row of rows) userIds.push({ id: row.id, via: "phone" });
  }
  // An email or a username: by the unique indexes' ranges.
  const handle = foldForSearch(rawQuery).replace(/\s+/g, "");
  if (/^[a-z0-9._%+@-]{3,}$/.test(handle) && !/^\d+$/.test(handle)) {
    const rows = await d1All<{ id: string }>(
      `SELECT id FROM users WHERE (email >= ? AND email < ?) OR (username >= ? AND username < ?) LIMIT 5`,
      handle,
      `${handle}￿`,
      handle,
      `${handle}￿`,
    ).catch(() => [] as Array<{ id: string }>);
    for (const row of rows)
      if (!userIds.some((u) => u.id === row.id)) userIds.push({ id: row.id, via: "email" });
  }
  if (userIds.length) {
    const byUser = new Map(userIds.map((u) => [u.id, u.via]));
    const memberIds = userIds.slice(0, 5).map((u) => u.id);
    const placeholders = memberIds.map(() => "?").join(", ");
    const threads = await d1All<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM threads WHERE user_id IN (${placeholders})
        ORDER BY last_message_at DESC LIMIT ${MAX_THREAD_HITS}`,
      ...memberIds,
    );
    for (const t of threads) add(t.id, byUser.get(t.user_id) ?? "phone");
  }

  // An order code: «BN-481234», or its six digits alone.
  const codeWord = words.find((w) => /^bn-[a-z0-9-]{2,}$/.test(w) || /^\d{6}$/.test(w));
  if (codeWord) {
    const prefix = /^\d{6}$/.test(codeWord) ? `BN-${codeWord}` : codeWord.toUpperCase();
    const orders = await d1All<{ id: string; thread_id: string | null }>(
      `SELECT id, CASE WHEN json_valid(doc) THEN json_extract(doc, '$.threadId') END AS thread_id
         FROM orders WHERE code >= ? AND code < ? LIMIT 5`,
      prefix,
      `${prefix}~`,
    );
    for (const order of orders) add(order.thread_id || `thr_${order.id}`, "order");
  }

  // The member's name (and the conversation's subject).
  if (found.length < MAX_THREAD_HITS) {
    if (indexed && words.some((w) => w.length >= MIN_INDEXED_WORD)) {
      const rows = await d1All<{ thread_id: string }>(
        `SELECT thread_id FROM ${THREAD_INDEX} WHERE ${THREAD_INDEX} MATCH ?
          ORDER BY rowid DESC LIMIT ${MAX_THREAD_HITS}`,
        ftsQuery(words.filter((w) => w.length >= MIN_INDEXED_WORD)),
      );
      for (const row of rows) add(row.thread_id, "name");
    } else {
      const rows = await d1All<{ id: string; doc: string }>(
        `SELECT id, doc FROM threads ORDER BY rowid DESC LIMIT ${SCAN_THREAD_ROWS}`,
      );
      for (const row of rows) {
        if (found.length >= MAX_THREAD_HITS) break;
        try {
          const doc = JSON.parse(row.doc) as { userName?: unknown; subject?: unknown };
          if (allWordsIn([asText(doc.userName), asText(doc.subject)], words)) add(row.id, "name");
        } catch {
          /* an unreadable thread is not a match */
        }
      }
    }
  }
  return found.slice(0, MAX_THREAD_HITS);
}

/* ─────────────────────────────── hydrate ─────────────────────────────── */

interface ThreadInfo {
  id: string;
  user_id: string;
  order_id: string | null;
  user_name: string | null;
  subject: string | null;
  status: string | null;
  last_message_at: string;
}

async function hydrate(
  hits: ChatSearchHit[],
  candidates: ThreadCandidate[],
): Promise<ChatSearchThreadHit[]> {
  const orderIds = new Set<string>();
  for (const hit of hits) if (hit.type === "delivery" && hit.order) orderIds.add(hit.order.id);
  const orders = new Map(
    (
      await lookup<{
        id: string;
        code: string;
        user_id: string;
        thread_id: string | null;
        user_name: string | null;
      }>(
        orderIds,
        (placeholders) =>
          `SELECT id, code, user_id,
                  CASE WHEN json_valid(doc) THEN json_extract(doc, '$.threadId') END AS thread_id,
                  CASE WHEN json_valid(doc) THEN json_extract(doc, '$.userName') END AS user_name
             FROM orders WHERE id IN (${placeholders})`,
      )
    ).map((row) => [row.id, row]),
  );
  for (const hit of hits) {
    if (hit.type !== "delivery" || !hit.order) continue;
    const order = orders.get(hit.order.id);
    hit.threadId = order ? order.thread_id || `thr_${order.id}` : null;
  }

  const threadIds = new Set<string>();
  for (const hit of hits) if (hit.threadId) threadIds.add(hit.threadId);
  for (const c of candidates) threadIds.add(c.threadId);
  const threads = new Map(
    (
      await lookup<ThreadInfo>(
        threadIds,
        (placeholders) =>
          `SELECT id, user_id, order_id,
                  CASE WHEN json_valid(doc) THEN json_extract(doc, '$.userName') END AS user_name,
                  CASE WHEN json_valid(doc) THEN json_extract(doc, '$.subject') END AS subject,
                  CASE WHEN json_valid(doc) THEN json_extract(doc, '$.status') END AS status,
                  last_message_at
             FROM threads WHERE id IN (${placeholders})`,
      )
    ).map((row) => [row.id, row]),
  );

  // The order codes the conversations belong to.
  const missingOrders = new Set<string>();
  for (const t of threads.values())
    if (t.order_id && !orders.has(t.order_id)) missingOrders.add(t.order_id);
  for (const row of await lookup<{ id: string; code: string; user_id: string }>(
    missingOrders,
    (placeholders) => `SELECT id, code, user_id FROM orders WHERE id IN (${placeholders})`,
  )) {
    orders.set(row.id, { ...row, thread_id: null, user_name: null });
  }

  const userIds = new Set<string>();
  for (const t of threads.values()) userIds.add(t.user_id);
  for (const o of orders.values()) userIds.add(o.user_id);
  const users = new Map(
    (
      await lookup<{ id: string; name: string | null; phone: string | null }>(
        userIds,
        (placeholders) => `SELECT id, name, phone FROM users WHERE id IN (${placeholders})`,
      ).catch(() => [] as Array<{ id: string; name: string | null; phone: string | null }>)
    ).map((row) => [row.id, row]),
  );

  const member = (
    userId: string | undefined,
    fallbackName: string | null | undefined,
  ): ChatSearchMember | null => {
    if (!userId) return null;
    const user = users.get(userId);
    const name = (user?.name || fallbackName || "").trim() || "عضو";
    return { id: userId, name, ...(user?.phone ? { phone: user.phone } : {}) };
  };
  const orderRef = (orderId: string | null | undefined): ChatSearchOrderRef | null => {
    if (!orderId) return null;
    const order = orders.get(orderId);
    return order ? { id: order.id, code: order.code } : null;
  };

  for (const hit of hits) {
    const thread = hit.threadId ? threads.get(hit.threadId) : undefined;
    if (hit.type === "delivery") {
      const order = hit.order ? orders.get(hit.order.id) : undefined;
      hit.order = orderRef(hit.order?.id);
      hit.member = member(order?.user_id ?? thread?.user_id, order?.user_name ?? thread?.user_name);
      // A delivery opens its order's conversation — when there is one to open.
      if (!thread) hit.threadId = null;
    } else {
      hit.member = member(thread?.user_id, thread?.user_name);
      hit.order = orderRef(thread?.order_id);
    }
  }

  const threadHits: ChatSearchThreadHit[] = [];
  for (const c of candidates) {
    const thread = threads.get(c.threadId);
    if (!thread) continue;
    threadHits.push({
      threadId: thread.id,
      member: member(thread.user_id, thread.user_name),
      order: orderRef(thread.order_id),
      subject: thread.subject ?? "",
      status: thread.status ?? "",
      lastMessageAt: thread.last_message_at,
      via: c.via,
    });
  }
  threadHits.sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1));
  return threadHits;
}

/* ─────────────────────────────── entry ─────────────────────────────── */

export function normaliseKind(kind: unknown): ChatSearchKind {
  return kind === "credentials" || kind === "text" || kind === "media" || kind === "delivery"
    ? kind
    : "all";
}

export async function searchAllChats(input: ChatSearchRequest): Promise<ChatSearchResponse> {
  const empty: ChatSearchResponse = {
    results: [],
    threads: [],
    nextCursor: null,
    mode: "scan",
    partial: false,
  };
  const words = searchWords(input.q ?? "");
  if (!words.length || !getD1()) return empty;

  const limit = Math.min(Math.max(Math.floor(Number(input.limit) || DEFAULT_PAGE), 1), MAX_PAGE);
  const kind = normaliseKind(input.kind);
  const firstPage = !input.cursor;
  const cursor = decodeCursor(input.cursor) ?? { m: MAX_ROWID, d: MAX_ROWID };
  const indexed = await hasSearchIndex();
  // Every word too short for trigrams: the index cannot answer, the scan can.
  const useIndex = indexed && words.some((w) => w.length >= MIN_INDEXED_WORD);
  const scope = await resolveScope(input);

  const wantMessages = kind !== "delivery" && cursor.m !== null;
  const wantDeliveries =
    (kind === "all" || kind === "credentials" || kind === "delivery") && cursor.d !== null;

  let mode: ChatSearchResponse["mode"] = useIndex ? "index" : "scan";
  const run = async (viaIndex: boolean) =>
    Promise.all([
      wantMessages
        ? viaIndex
          ? indexedMessages(words, kind, scope, cursor.m!, limit)
          : scannedMessages(words, kind, scope, cursor.m!, limit)
        : EMPTY_PAGE,
      wantDeliveries
        ? viaIndex
          ? indexedDeliveries(words, scope, cursor.d!, limit)
          : scannedDeliveries(words, scope, cursor.d!, limit)
        : EMPTY_PAGE,
    ]);

  let pages: [SourcePage<ChatSearchMessageHit>, SourcePage<ChatSearchDeliveryHit>];
  try {
    pages = await run(useIndex);
  } catch (error) {
    if (!useIndex) throw error;
    // The index is there but would not answer: say so without the query, and scan.
    console.warn("[chat-search:index_failed]", error instanceof Error ? error.name : "error");
    indexState = { ok: false, at: Date.now() };
    mode = "scan";
    pages = await run(false);
  }
  const [messagePage, deliveryPage] = pages;
  const merged = mergePages(
    messagePage,
    deliveryPage,
    {
      m: wantMessages ? cursor.m : null,
      d: wantDeliveries ? cursor.d : null,
    },
    limit,
  );

  const candidates =
    firstPage && kind === "all" && !input.member && !input.order
      ? await threadCandidates(words, input.q, mode === "index")
      : [];
  const threads = await hydrate(merged.hits, candidates);

  const more = merged.next.m !== null || merged.next.d !== null;
  return {
    results: merged.hits,
    threads,
    nextCursor: more ? encodeCursor(merged.next) : null,
    mode,
    partial: mode === "scan" && more,
    ...(mode === "scan" ? { scanReason: indexed && !useIndex ? "short_word" : "no_index" } : {}),
    ...(mode === "scan" ? { scanned: messagePage.scanned + deliveryPage.scanned } : {}),
  };
}
