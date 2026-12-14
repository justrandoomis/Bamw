/**
 * The search index's SQL, written once.
 *
 * `migrations/20261215_chat_search_index.sql` is these statements, verbatim;
 * `-chat-search-index.test.ts` regenerates them and fails if the file and this
 * module disagree, so the triggers in production can never drift from what
 * the search code expects.
 *
 * ## Triggers, not a write in appendMessage
 *
 * The index is kept by triggers on `messages`, `order_delivery_items` and
 * `threads`, not by an extra statement in the code that writes them:
 *
 * - the backfill of every existing message has to be SQL (a migration cannot
 *   run JavaScript), so the SQL fold exists either way — the triggers reuse it;
 * - every writer is covered: appendMessage, the delivery routes, the scheduled
 *   cleanup that deletes a whole conversation, and any script run by hand;
 * - appendMessage keeps its one round trip; the index row is written in the
 *   same implicit transaction as the message, so the two cannot disagree.
 *
 * The cost is that the SQL fold is a long chain of REPLACE() calls built from
 * the table in `fold.ts`; the JS and SQL sides are pinned equal by a test.
 *
 * ## Shape
 *
 * FTS5 with the `trigram` tokenizer: every three-character run is a token, so
 * any substring of three or more characters is found — the middle of an email
 * address, the last digits of a phone, «BN-48» of «BN-481234» — which word
 * tokenizers (unicode61) cannot do without prefix tricks that only work at the
 * start of a word. The index row's rowid is the source row's rowid, so a
 * delete finds its index row through the primary key instead of a scan.
 */
import { sqlFold } from "./fold";

export const MESSAGE_INDEX = "chat_message_search";
export const DELIVERY_INDEX = "chat_delivery_search";
export const THREAD_INDEX = "chat_thread_search";

/**
 * The fields of a message whose text is searchable. A card's account
 * (email/username), its code, its game; a picture's caption; the order code a
 * card names. Never `password` or `pin`.
 */
export const MESSAGE_TEXT_FIELDS = [
  "text",
  "caption",
  "title",
  "gameName",
  "productTitle",
  "email",
  "username",
  "accountUser",
  "code",
  "activationCode",
  "cardCode",
  "cardType",
  "orderCode",
  "notes",
  "instructions",
] as const;

/** `doc` → the raw searchable text of a message (before folding). */
function messageRawText(doc: string): string {
  const parts = MESSAGE_TEXT_FIELDS.map(
    (field) => `coalesce(json_extract(${doc}, '$.body.${field}'), '')`,
  );
  return `CASE WHEN json_valid(${doc}) THEN ${parts.join(" || ' ' || ")} ELSE '' END`;
}

export function messageSearchText(doc: string): string {
  return `trim(${sqlFold(messageRawText(doc))})`;
}

function messageKind(doc: string): string {
  return `CASE WHEN json_valid(${doc}) THEN coalesce(json_extract(${doc}, '$.kind'), 'text') ELSE 'text' END`;
}

function insertMessageRow(row: "NEW"): string {
  return `INSERT INTO ${MESSAGE_INDEX} (rowid, body, message_id, thread_id, kind, created_at)
    SELECT ${row}.rowid, b, ${row}.id, ${row}.thread_id, ${messageKind(`${row}.doc`)}, ${row}.created_at
    FROM (SELECT ${messageSearchText(`${row}.doc`)} AS b) WHERE b <> '';`;
}

/** The game a delivery row is for: its order line's title, else the detected one. */
function deliveryRawText(row: "NEW" | "d"): string {
  return `coalesce(${row}.username, '') || ' ' || coalesce(${row}.detected_game, '') || ' ' || coalesce((SELECT oi.product_title FROM order_items oi WHERE oi.id = ${row}.order_item_id), '')`;
}

function insertDeliveryRow(): string {
  return `INSERT INTO ${DELIVERY_INDEX} (rowid, body, delivery_id, order_id, created_at)
    SELECT NEW.rowid, b, NEW.id, NEW.order_id, coalesce(NEW.sent_at, NEW.created_at)
    FROM (SELECT trim(${sqlFold(deliveryRawText("NEW"))}) AS b) WHERE b <> '';`;
}

function threadRawText(doc: string): string {
  return `CASE WHEN json_valid(${doc}) THEN coalesce(json_extract(${doc}, '$.userName'), '') || ' ' || coalesce(json_extract(${doc}, '$.subject'), '') ELSE '' END`;
}

function insertThreadRow(): string {
  return `INSERT INTO ${THREAD_INDEX} (rowid, body, thread_id, user_id)
    SELECT NEW.rowid, b, NEW.id, NEW.user_id
    FROM (SELECT trim(${sqlFold(threadRawText("NEW.doc"))}) AS b) WHERE b <> '';`;
}

/** The name and subject a thread is found by: what its index row depends on. */
function threadKey(row: "OLD" | "NEW"): string {
  return `CASE WHEN json_valid(${row}.doc) THEN coalesce(json_extract(${row}.doc, '$.userName'), '') || char(31) || coalesce(json_extract(${row}.doc, '$.subject'), '') END`;
}

/** Every statement of the migration, in order. */
export function chatSearchMigrationStatements(): string[] {
  return [
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${MESSAGE_INDEX} USING fts5(
  body, message_id UNINDEXED, thread_id UNINDEXED, kind UNINDEXED, created_at UNINDEXED,
  tokenize = 'trigram'
);`,
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${DELIVERY_INDEX} USING fts5(
  body, delivery_id UNINDEXED, order_id UNINDEXED, created_at UNINDEXED,
  tokenize = 'trigram'
);`,
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${THREAD_INDEX} USING fts5(
  body, thread_id UNINDEXED, user_id UNINDEXED,
  tokenize = 'trigram'
);`,

    // messages: rows are appended; a whole conversation is deleted at once.
    `CREATE TRIGGER IF NOT EXISTS ${MESSAGE_INDEX}_ai AFTER INSERT ON messages BEGIN
  ${insertMessageRow("NEW")}
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${MESSAGE_INDEX}_ad AFTER DELETE ON messages BEGIN
  DELETE FROM ${MESSAGE_INDEX} WHERE rowid = OLD.rowid;
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${MESSAGE_INDEX}_au AFTER UPDATE OF doc, thread_id, created_at ON messages BEGIN
  DELETE FROM ${MESSAGE_INDEX} WHERE rowid = OLD.rowid;
  ${insertMessageRow("NEW")}
END;`,

    // order_delivery_items: status moves on every step; only these columns change what is found.
    `CREATE TRIGGER IF NOT EXISTS ${DELIVERY_INDEX}_ai AFTER INSERT ON order_delivery_items BEGIN
  ${insertDeliveryRow()}
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${DELIVERY_INDEX}_ad AFTER DELETE ON order_delivery_items BEGIN
  DELETE FROM ${DELIVERY_INDEX} WHERE rowid = OLD.rowid;
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${DELIVERY_INDEX}_au AFTER UPDATE OF username, detected_game, order_item_id, sent_at ON order_delivery_items BEGIN
  DELETE FROM ${DELIVERY_INDEX} WHERE rowid = OLD.rowid;
  ${insertDeliveryRow()}
END;`,

    /*
      threads: the document is rewritten on every message (last message time,
      preview), so the update trigger only fires when the name, the subject or
      the member changed — the WHEN clause costs two json_extract calls, the
      index write is skipped.
    */
    `CREATE TRIGGER IF NOT EXISTS ${THREAD_INDEX}_ai AFTER INSERT ON threads BEGIN
  ${insertThreadRow()}
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${THREAD_INDEX}_ad AFTER DELETE ON threads BEGIN
  DELETE FROM ${THREAD_INDEX} WHERE rowid = OLD.rowid;
END;`,
    `CREATE TRIGGER IF NOT EXISTS ${THREAD_INDEX}_au AFTER UPDATE OF doc, user_id ON threads
  WHEN ${threadKey("OLD")} IS NOT ${threadKey("NEW")} OR OLD.user_id IS NOT NEW.user_id
BEGIN
  DELETE FROM ${THREAD_INDEX} WHERE rowid = OLD.rowid;
  ${insertThreadRow()}
END;`,

    // Backfill what already exists. Re-running the file rebuilds nothing twice:
    // a row already indexed is skipped by its rowid.
    `INSERT INTO ${MESSAGE_INDEX} (rowid, body, message_id, thread_id, kind, created_at)
SELECT rowid, b, id, thread_id, k, created_at FROM (
  SELECT m.rowid AS rowid, ${messageSearchText("m.doc")} AS b, m.id AS id, m.thread_id AS thread_id,
         ${messageKind("m.doc")} AS k, m.created_at AS created_at
  FROM messages m
  WHERE m.rowid NOT IN (SELECT rowid FROM ${MESSAGE_INDEX})
) WHERE b <> '';`,
    `INSERT INTO ${DELIVERY_INDEX} (rowid, body, delivery_id, order_id, created_at)
SELECT rowid, b, id, order_id, at FROM (
  SELECT d.rowid AS rowid, trim(${sqlFold(deliveryRawText("d"))}) AS b, d.id AS id,
         d.order_id AS order_id, coalesce(d.sent_at, d.created_at) AS at
  FROM order_delivery_items d
  WHERE d.rowid NOT IN (SELECT rowid FROM ${DELIVERY_INDEX})
) WHERE b <> '';`,
    `INSERT INTO ${THREAD_INDEX} (rowid, body, thread_id, user_id)
SELECT rowid, b, id, user_id FROM (
  SELECT t.rowid AS rowid, trim(${sqlFold(threadRawText("t.doc"))}) AS b, t.id AS id, t.user_id AS user_id
  FROM threads t
  WHERE t.rowid NOT IN (SELECT rowid FROM ${THREAD_INDEX})
) WHERE b <> '';`,
  ];
}

export const MIGRATION_HEADER = `-- Search across every chat for the admins («بحث في كل المحادثات»).
--
-- GENERATED from src/lib/chat-search/index-sql.ts — edit that file, then run
--   UPDATE_CHAT_SEARCH_MIGRATION=1 npx vitest run src/lib/chat-search
-- to rewrite this one (src/lib/chat-search/-chat-search-index.test.ts fails
-- while the two differ). Only before it is applied: once applied, a change
-- is a new migration.
--
-- Three FTS5 tables with the trigram tokenizer, so any piece of three or more
-- characters is found: the middle of an email, the end of a phone number, a
-- word from a message. Each index row has the rowid of the row it indexes.
--
--   chat_message_search   every message's text and card fields (account,
--                         code, game, caption) — never a password or a PIN
--   chat_delivery_search  the delivered accounts/codes and their game
--   chat_thread_search    the member's name and the conversation's subject
--
-- The text is folded (أ/إ/آ → ا, ة → ه, ى → ي, no tashkeel or tatweel,
-- Arabic-Indic digits → 0-9) by the long replace() chains below, the same
-- table the code folds a query with. Triggers keep the three tables in step
-- with messages, order_delivery_items and threads; the INSERTs at the end
-- index what already exists.
--
-- Before this file is applied the admin search still works: it reads a
-- bounded window of the newest rows and says the result is partial.
--
-- Note: a D1 database with virtual tables cannot be exported with
-- \`wrangler d1 export\` (Time Travel restores are unaffected). To remove the
-- index: drop the nine triggers, then the three tables.
`;

export function chatSearchMigrationSql(): string {
  return `${MIGRATION_HEADER}\n${chatSearchMigrationStatements().join("\n\n")}\n`;
}
