/**
 * @vitest-environment node
 *
 * The admin chat search's index: the migration is the code's SQL, the SQL
 * folds Arabic exactly as the code folds a query, and the triggers keep the
 * three FTS tables in step with every write — insert, update and delete — on a
 * real SQLite (the trigram tokenizer and triggers behave as in D1).
 */
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { foldChars, foldForSearch, searchWords, sqlFold } from "./fold";
import { chatSearchMigrationSql } from "./index-sql";

const MIGRATION_PATH = resolve(process.cwd(), "migrations/20261215_chat_search_index.sql");

if (process.env["UPDATE_CHAT_SEARCH_MIGRATION"] === "1") {
  writeFileSync(MIGRATION_PATH, chatSearchMigrationSql(), "utf8");
}

const BASE_SCHEMA = `
  CREATE TABLE threads (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, order_id TEXT,
    doc TEXT NOT NULL, last_message_at TEXT NOT NULL);
  CREATE TABLE messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, doc TEXT NOT NULL,
    created_at TEXT NOT NULL, client_message_id TEXT);
  CREATE INDEX messages_thread_idx ON messages (thread_id, created_at);
  CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, product_id TEXT NOT NULL,
    product_title TEXT NOT NULL, kind TEXT NOT NULL, quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL DEFAULT 0, image_url TEXT, metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE order_delivery_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, order_item_id TEXT,
    product_id TEXT, slot_number INTEGER, kind TEXT NOT NULL DEFAULT 'account',
    status TEXT NOT NULL DEFAULT 'draft', username TEXT, password_enc TEXT, detected_game TEXT,
    match_confidence REAL, source_fingerprint TEXT, sent_at TEXT, proof_received_at TEXT,
    proof_url TEXT, otp_sent_at TEXT, completed_at TEXT, revision INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
`;

let db: DatabaseSync;

function migrate() {
  db.exec(readFileSync(MIGRATION_PATH, "utf8").replaceAll("\r\n","\n"));
}

function message(
  id: string,
  body: Record<string, unknown>,
  kind = "text",
  at = "2026-12-01T10:00:00.000Z",
) {
  db.prepare(`INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, 'thr_1', ?, ?)`).run(
    id,
    JSON.stringify({ id, threadId: "thr_1", senderRole: "user", kind, body, createdAt: at }),
    at,
  );
}

function found(table: string, word: string): string[] {
  const column =
    table === "chat_message_search"
      ? "message_id"
      : table === "chat_delivery_search"
        ? "delivery_id"
        : "thread_id";
  return (
    db
      .prepare(`SELECT ${column} AS id FROM ${table} WHERE ${table} MATCH ? ORDER BY rowid`)
      .all(`"${foldForSearch(word).replace(/"/g, '""')}"`) as Array<{ id: string }>
  ).map((row) => row.id);
}

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec(BASE_SCHEMA);
});

describe("the migration file", () => {
  it("is exactly what index-sql.ts generates", () => {
    expect(readFileSync(MIGRATION_PATH, "utf8").replaceAll("\r\n","\n")).toBe(chatSearchMigrationSql());
  });

  it("spells its SQL in plain ASCII, so no tool can mangle the Arabic it folds", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8").replaceAll("\r\n","\n")
      .split("\n")
      .filter((line) => !line.startsWith("--"))
      .join("\n");
    const outside = [...sql].filter((ch) => {
      const code = ch.charCodeAt(0);
      return !(code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126));
    });
    expect(outside).toEqual([]);
  });

  it("applies twice without error (every statement is IF NOT EXISTS or skips indexed rows)", () => {
    migrate();
    message("m1", { text: "hello" });
    migrate();
    expect(found("chat_message_search", "hello")).toEqual(["m1"]);
  });
});

describe("SQL folds exactly as the code does", () => {
  const SAMPLES = [
    "أريد إسترجاع آلة ٱلقرآن",
    "مُحَمَّدٌ ـــ الحسابـــات",
    "مدرسة ومستشفى وفتى",
    "سؤال عن رئيس",
    "رقمي ٠٧٧٠١٢٣٤٥٦٧ و ۰۷۸۰",
    "کوردی یەک",
    "line one\nline two\r\n\ttab  and   spaces",
    "Mixed CASE User@Mail.COM",
    "‏RLM‎ and ‌ zwnj﻿",
    "no break",
  ];
  for (const sample of SAMPLES) {
    it(JSON.stringify(sample.slice(0, 24)), () => {
      const row = db.prepare(`SELECT ${sqlFold("?")} AS f`).get(sample) as { f: string };
      expect(row.f).toBe(foldChars(sample));
    });
  }

  it("folds the spellings an admin and a customer use for the same thing", () => {
    expect(foldForSearch("إشتغل")).toBe(foldForSearch("اشتغل"));
    expect(foldForSearch("لعبة")).toBe(foldForSearch("لعبه"));
    expect(foldForSearch("مستشفى")).toBe(foldForSearch("مستشفي"));
    expect(foldForSearch("٠٧٧٠١٢٣")).toBe("0770123");
    expect(foldForSearch("ZELDA")).toBe("zelda");
  });

  it("cuts a phone number to the part every spelling shares", () => {
    expect(searchWords("+964 7701234567")).toEqual(["7701234567"]);
    expect(searchWords("0770 123 4567")).toEqual(["7701234567"]);
    expect(searchWords("+9647701234567")).toEqual(["7701234567"]);
    expect(searchWords("009647701234567")).toEqual(["7701234567"]);
    expect(searchWords("٠٧٧٠١٢٣٤٥٦٧")).toEqual(["7701234567"]);
  });
});

describe("the triggers keep the index in step", () => {
  it("indexes a new message's text and card fields, folded — never the password", () => {
    migrate();
    message("m1", { text: "اللعبة ما تشتغل عندي" });
    message(
      "m2",
      { title: "Zelda TOTK", email: "gamer.ali77@outlook.com", password: "Secret-Pass-9" },
      "item_credentials",
    );
    message("m3", { imageUrl: "/x.png", text: "إيصال التحويل رقم ٤٤٥٦٧٨" }, "payment_receipt");
    message("m4", { imageUrl: "/y.png" }, "image");

    expect(found("chat_message_search", "ما يشتغل")).toEqual([]);
    expect(found("chat_message_search", "ما تشتغل")).toEqual(["m1"]);
    expect(found("chat_message_search", "اللعبه")).toEqual(["m1"]);
    expect(found("chat_message_search", "ali77@out")).toEqual(["m2"]);
    expect(found("chat_message_search", "zelda")).toEqual(["m2"]);
    expect(found("chat_message_search", "Secret-Pass")).toEqual([]);
    expect(found("chat_message_search", "445678")).toEqual(["m3"]);
    // A picture with no caption has nothing to find, so it takes no index row.
    expect(db.prepare(`SELECT count(*) AS n FROM chat_message_search`).get()).toEqual({ n: 3 });
    const kinds = db
      .prepare(`SELECT message_id, kind FROM chat_message_search ORDER BY rowid`)
      .all() as Array<{ message_id: string; kind: string }>;
    expect(kinds.map((k) => k.kind)).toEqual(["text", "item_credentials", "payment_receipt"]);
  });

  it("replaces a message's index row when it is edited, and drops it when deleted", () => {
    migrate();
    message("m1", { text: "first wording" });
    db.prepare(`UPDATE messages SET doc = ? WHERE id = 'm1'`).run(
      JSON.stringify({ id: "m1", kind: "text", body: { text: "second wording" } }),
    );
    expect(found("chat_message_search", "first")).toEqual([]);
    expect(found("chat_message_search", "second")).toEqual(["m1"]);
    db.prepare(`DELETE FROM messages WHERE thread_id = 'thr_1'`).run();
    expect(found("chat_message_search", "second")).toEqual([]);
    expect(db.prepare(`SELECT count(*) AS n FROM chat_message_search`).get()).toEqual({ n: 0 });
  });

  it("a rejected duplicate send leaves no index row behind", () => {
    db.exec(
      `CREATE UNIQUE INDEX messages_client_msg_idx ON messages (thread_id, client_message_id) WHERE client_message_id IS NOT NULL`,
    );
    migrate();
    const insert = db.prepare(
      `INSERT INTO messages (id, thread_id, doc, created_at, client_message_id) VALUES (?, 'thr_1', ?, '2026-12-01', 'c1')`,
    );
    insert.run("m1", JSON.stringify({ kind: "text", body: { text: "only once" } }));
    expect(() =>
      insert.run("m2", JSON.stringify({ kind: "text", body: { text: "only once" } })),
    ).toThrow();
    expect(found("chat_message_search", "only once")).toEqual(["m1"]);
  });

  it("indexes what existed before the migration (the backfill)", () => {
    message("old1", { text: "رسالة قديمة عن ماريو" });
    db.prepare(`INSERT INTO threads VALUES ('thr_9', 'usr_9', NULL, ?, '2026-01-01')`).run(
      JSON.stringify({ id: "thr_9", userName: "فاطمة الزهراء", subject: "طلب BN-123456" }),
    );
    migrate();
    expect(found("chat_message_search", "ماريو")).toEqual(["old1"]);
    expect(found("chat_thread_search", "فاطمه")).toEqual(["thr_9"]);
    expect(found("chat_thread_search", "BN-1234")).toEqual(["thr_9"]);
  });

  it("indexes a delivered account with its game, and follows the account when it changes", () => {
    migrate();
    db.prepare(
      `INSERT INTO order_items VALUES ('it1', 'ord1', 'p1', 'Mario Kart 8 Deluxe', 'account', 1, 0, NULL, '{}', 'x', 'x')`,
    ).run();
    db.prepare(
      `INSERT INTO order_delivery_items (id, order_id, order_item_id, slot_number, status, username, password_enc, created_at, updated_at)
       VALUES ('dl1', 'ord1', 'it1', 1, 'ready', 'buyer.one@gmail.com', 'ENCRYPTED', '2026-12-01', '2026-12-01')`,
    ).run();
    expect(found("chat_delivery_search", "one@gmail")).toEqual(["dl1"]);
    expect(found("chat_delivery_search", "mario kart")).toEqual(["dl1"]);
    expect(found("chat_delivery_search", "ENCRYPTED")).toEqual([]);

    // A status step does not rewrite the index row (only the found columns do).
    const before = db.prepare(`SELECT rowid FROM chat_delivery_search`).all();
    db.prepare(`UPDATE order_delivery_items SET status = 'sent', revision = revision + 1`).run();
    expect(db.prepare(`SELECT rowid FROM chat_delivery_search`).all()).toEqual(before);

    db.prepare(`UPDATE order_delivery_items SET username = 'replaced@gmail.com'`).run();
    expect(found("chat_delivery_search", "one@gmail")).toEqual([]);
    expect(found("chat_delivery_search", "replaced@")).toEqual(["dl1"]);
    db.prepare(`DELETE FROM order_delivery_items`).run();
    expect(found("chat_delivery_search", "replaced@")).toEqual([]);
  });

  it("re-indexes a conversation only when its member's name or subject changes", () => {
    migrate();
    const upsert = db.prepare(
      `INSERT INTO threads (id, user_id, order_id, doc, last_message_at) VALUES (?, ?, NULL, ?, ?)
       ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, last_message_at = excluded.last_message_at,
         user_id = excluded.user_id, order_id = excluded.order_id`,
    );
    const doc = (userName: string, preview: string) =>
      JSON.stringify({
        id: "thr_1",
        userName,
        subject: "محادثة الدعم",
        lastMessagePreview: preview,
      });
    upsert.run("thr_1", "usr_1", doc("علي حسن", "a"), "2026-12-01T01");
    const rowid = db.prepare(`SELECT rowid FROM chat_thread_search`).all();
    // Every message rewrites the thread; the index row is left alone.
    upsert.run("thr_1", "usr_1", doc("علي حسن", "b"), "2026-12-01T02");
    upsert.run("thr_1", "usr_1", doc("علي حسن", "c"), "2026-12-01T03");
    expect(db.prepare(`SELECT rowid FROM chat_thread_search`).all()).toEqual(rowid);
    expect(found("chat_thread_search", "علي")).toEqual(["thr_1"]);

    upsert.run("thr_1", "usr_1", doc("علي الجديد", "d"), "2026-12-01T04");
    expect(found("chat_thread_search", "حسن")).toEqual([]);
    expect(found("chat_thread_search", "الجديد")).toEqual(["thr_1"]);
    expect(db.prepare(`SELECT count(*) AS n FROM chat_thread_search`).get()).toEqual({ n: 1 });
  });
});
