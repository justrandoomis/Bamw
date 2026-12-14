/**
 * @vitest-environment node
 *
 * The chat's frequent reads seek an index once the migration is applied, and
 * give the same answer whether it is or not.
 *
 * `status` and `chatType` live inside the thread's JSON document. The minute
 * sweep, every order-thread poll, the admin inbox (every eight seconds) and
 * the bot-thread cleanup all filtered on them by scanning the whole table —
 * on an account that has already run out of D1 reads once.
 *
 * `migrations/20261214_thread_status_index.sql` indexes the exact expressions
 * the queries spell. These run the statements the Worker runs against a real
 * SQLite, ask SQLite's planner whether it uses the index, and compare the
 * answers before and after — so a later edit that changes one expression and
 * not the other fails here instead of silently going back to a full scan.
 */
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = new DatabaseSync(":memory:");
const statements: string[] = [];

vi.mock("./d1.server", () => ({
  d1Ready: async () => true,
  d1All: async (sql: string, ...binds: unknown[]) => {
    statements.push(sql);
    return db.prepare(sql).all(...(binds as never[]));
  },
  d1First: async (sql: string, ...binds: unknown[]) =>
    db.prepare(sql).get(...(binds as never[])) ?? null,
  d1Run: async (sql: string, ...binds: unknown[]) => {
    db.prepare(sql).run(...(binds as never[]));
  },
  d1RunChanges: async (sql: string, ...binds: unknown[]) =>
    Number(db.prepare(sql).run(...(binds as never[])).changes ?? 0),
  d1Execute: async (sql: string, ...binds: unknown[]) => {
    db.prepare(sql).run(...(binds as never[]));
  },
  d1BatchRun: async () => [],
  d1Batch: async () => [],
  getD1: () => ({ prepare: (sql: string) => ({ sql }) }),
  ensureSchema: async () => {},
  ensureUsersSchema: async () => {},
}));
vi.mock("./storage.server", () => ({
  listKeys: async () => [],
  mutateJson: async () => undefined,
  readJson: async (_key: string, fallback: unknown) => fallback,
  writeJson: async () => undefined,
}));
vi.mock("./whatsapp.server", () => ({ sendWhatsappMessage: async () => undefined }));
vi.mock("./telegram.server", () => ({ sendTelegramMessage: async () => undefined }));

const store = await import("./db.server");
const { processExpiredBotThreads } = await import("./scheduled-jobs.server");

const MIGRATION = readFileSync(
  resolve(process.cwd(), "migrations/20261214_thread_status_index.sql"),
  "utf8",
);

function createSchema() {
  db.exec(`DROP TABLE IF EXISTS threads`);
  db.exec(`DROP TABLE IF EXISTS messages`);
  db.exec(
    `CREATE TABLE threads (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, order_id TEXT,
       doc TEXT NOT NULL, last_message_at TEXT NOT NULL)`,
  );
  db.exec(`CREATE INDEX threads_last_msg_idx ON threads (last_message_at DESC)`);
  db.exec(
    `CREATE TABLE messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, doc TEXT NOT NULL,
       created_at TEXT NOT NULL, client_message_id TEXT)`,
  );
}

const DAY = 24 * 60 * 60 * 1000;
function insert(id: string, doc: Record<string, unknown> | string, ageMs: number) {
  const at = new Date(Date.now() - ageMs).toISOString();
  const text = typeof doc === "string" ? doc : JSON.stringify({ id, lastMessageAt: at, ...doc });
  db.prepare(
    `INSERT INTO threads (id, user_id, order_id, doc, last_message_at) VALUES (?, 'u1', NULL, ?, ?)`,
  ).run(id, text, at);
}

function seed() {
  insert("open-order", { status: "open", chatType: "ORDER_SUPPORT", orderId: "o1" }, 40 * DAY);
  insert("closed-old", { status: "closed", chatType: "GENERAL_SUPPORT" }, 60 * DAY);
  insert("closed-recent", { status: "closed", chatType: "GENERAL_SUPPORT" }, 2 * DAY);
  insert(
    "bot-expired",
    { status: "open", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" },
    3 * DAY,
  );
  insert("bot-fresh", { status: "open", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" }, 60_000);
  insert("bad", "{ not json", 5 * DAY);
}

const plan = (sql: string, ...binds: unknown[]) =>
  (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(binds as never[])) as { detail: string }[])
    .map((row) => row.detail)
    .join(" | ");

beforeEach(() => {
  createSchema();
  statements.length = 0;
});

describe("the migration", () => {
  it("builds over a malformed document and leaves later writes working", () => {
    seed();
    expect(() => db.exec(MIGRATION)).not.toThrow();
    expect(() => insert("bad-2", "also { not json", 1000)).not.toThrow();
  });
});

describe("listOpenThreads", () => {
  it("answers the same before and after the index, and seeks it after", async () => {
    seed();
    const before = (await store.listOpenThreads()).map((t) => t.id);
    db.exec(MIGRATION);
    const after = (await store.listOpenThreads()).map((t) => t.id);
    expect(after).toEqual(before);
    expect(after.sort()).toEqual(["bot-expired", "bot-fresh", "open-order"]);

    const sql = statements.at(-1)!;
    expect(plan(sql)).toContain("threads_status_expr_idx");
  });
});

describe("the admin inbox list", () => {
  it("is the open threads and a month of closed ones, not the whole history", async () => {
    seed();
    db.exec(MIGRATION);
    const ids = (await store.listAdminInboxThreads()).map((t) => t.id).sort();
    expect(ids).toContain("open-order");
    expect(ids).toContain("closed-recent");
    expect(ids).not.toContain("closed-old");
  });
});

describe("the expired bot-thread cleanup", () => {
  it("reaches an expired bot thread behind older keepers, and only deletes what has expired", async () => {
    seed();
    // Two hundred and more conversations the shop keeps for ever, older than the bot thread.
    for (let i = 0; i < 210; i += 1) {
      insert(
        `keeper-${i}`,
        { status: "closed", chatType: "ORDER_SUPPORT", orderId: `o${i}` },
        90 * DAY,
      );
    }
    db.exec(MIGRATION);
    const result = await processExpiredBotThreads();
    expect(result.deleted).toBe(1);
    const left = (db.prepare(`SELECT id FROM threads`).all() as { id: string }[]).map((r) => r.id);
    expect(left).not.toContain("bot-expired");
    expect(left).toContain("bot-fresh");
    expect(left).toContain("keeper-0");

    const sweep = statements.find((sql) => sql.includes("AUTOMATED_SUPPORT"))!;
    expect(plan(sweep, new Date().toISOString())).toContain("threads_kind_expr_idx");
  });
});

describe("messages after a cursor", () => {
  it("returns only what is newer, oldest first, bounded", async () => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 14, 12, 0, s)).toISOString();
    for (let i = 1; i <= 5; i += 1) {
      db.prepare(`INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, 't', ?, ?)`).run(
        `m${i}`,
        JSON.stringify({
          id: `m${i}`,
          senderRole: "user",
          kind: "text",
          body: { text: String(i) },
          createdAt: at(i),
        }),
        at(i),
      );
    }
    const page = await store.getPaginatedMessages("t", { after: `${at(2)},m2`, limit: 2 });
    expect(page.messages.map((m) => m.id)).toEqual(["m3", "m4"]);
    expect(page.hasMore).toBe(true);
    // A cursor nobody can read is refused, not read as "from the beginning".
    expect((await store.getPaginatedMessages("t", { after: "garbage" })).messages).toEqual([]);
  });
});
