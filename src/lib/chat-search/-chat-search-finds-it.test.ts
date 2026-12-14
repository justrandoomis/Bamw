/**
 * @vitest-environment node
 *
 * The admin's search across every chat finds what admins actually look for —
 * an account sent in a credentials card, a phone number however it was
 * written, an order code, a word in Iraqi Arabic spelled either way, the
 * account delivered for a game — with the index, and still (bounded, and
 * saying so) before the index migration is applied.
 */
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

let db: DatabaseSync;
const statements: string[] = [];

vi.mock("../d1.server", () => ({
  getD1: () => ({}),
  d1All: async (sql: string, ...binds: unknown[]) => {
    statements.push(sql.replace(/\s+/g, " ").trim());
    if (binds.length > 100) throw new Error("too many SQL variables");
    return db.prepare(sql).all(...(binds as never[]));
  },
  d1First: async (sql: string, ...binds: unknown[]) => {
    statements.push(sql.replace(/\s+/g, " ").trim());
    return db.prepare(sql).get(...(binds as never[])) ?? null;
  },
}));

const { searchAllChats, resetSearchIndexState, SCAN_ROWS } = await import("./search.server");

const MIGRATION = readFileSync(
  resolve(process.cwd(), "migrations/20261215_chat_search_index.sql"),
  "utf8",
);

const SCHEMA = `
  CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
    username TEXT);
  CREATE UNIQUE INDEX users_phone_idx ON users (phone);
  CREATE UNIQUE INDEX users_email_idx ON users (email);
  CREATE TABLE orders (id TEXT PRIMARY KEY, code TEXT NOT NULL, user_id TEXT NOT NULL,
    doc TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX orders_code_idx ON orders (code);
  CREATE INDEX orders_user_idx ON orders (user_id, created_at DESC);
  CREATE TABLE threads (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, order_id TEXT,
    doc TEXT NOT NULL, last_message_at TEXT NOT NULL);
  CREATE INDEX threads_user_idx ON threads (user_id, last_message_at DESC);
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
  CREATE INDEX order_delivery_items_order_status_idx ON order_delivery_items (order_id, status, archived_at);
`;

let clock = Date.parse("2026-11-01T08:00:00.000Z");
const tick = () => new Date((clock += 60_000)).toISOString();

function user(id: string, name: string, phone: string, email: string) {
  db.prepare(`INSERT INTO users (id, name, email, phone) VALUES (?, ?, ?, ?)`).run(
    id,
    name,
    email,
    phone,
  );
}
function thread(
  id: string,
  userId: string,
  userName: string,
  orderId: string | null = null,
  subject = "محادثة الدعم",
) {
  db.prepare(`INSERT INTO threads VALUES (?, ?, ?, ?, ?)`).run(
    id,
    userId,
    orderId,
    JSON.stringify({ id, userId, userName, orderId, subject, status: "open" }),
    tick(),
  );
}
function order(id: string, code: string, userId: string, threadId: string) {
  db.prepare(`INSERT INTO orders VALUES (?, ?, ?, ?, ?)`).run(
    id,
    code,
    userId,
    JSON.stringify({ id, code, userId, userName: "x", threadId }),
    tick(),
  );
}
function message(
  id: string,
  threadId: string,
  body: Record<string, unknown>,
  kind = "text",
  senderRole = "user",
  at = tick(),
) {
  db.prepare(`INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, ?, ?, ?)`).run(
    id,
    threadId,
    JSON.stringify({ id, threadId, senderRole, kind, body, createdAt: at }),
    at,
  );
}

function seed() {
  user("usr_ali", "علي حسن", "+9647701234567", "ali@example.com");
  user("usr_zahra", "زهراء كريم", "+9647809998877", "zahra@example.com");
  thread("thr_ali", "usr_ali", "علي حسن", "ord_1", "طلب BN-481234");
  thread("thr_zahra", "usr_zahra", "زهراء كريم");
  order("ord_1", "BN-481234", "usr_ali", "thr_ali");

  message("m_hello", "thr_ali", { text: "السلام عليكم، اللعبة ما تشتغل" });
  message(
    "m_creds",
    "thr_ali",
    {
      title: "Zelda: Tears of the Kingdom",
      email: "gamer.ali77@outlook.com",
      password: "Hunter2!",
    },
    "item_credentials",
    "admin",
  );
  message(
    "m_otp",
    "thr_ali",
    { title: "Zelda", code: "558213" },
    "item_verification_code",
    "admin",
  );
  message("m_phone", "thr_zahra", { text: "رقمي ٠٧٨٠٩٩٩٨٨٧٧ تواصلوا وياي" });
  message(
    "m_receipt",
    "thr_zahra",
    { imageUrl: "/r.png", text: "ايصال زين كاش رقم العملية 99812" },
    "payment_receipt",
  );
  message("m_tashkeel", "thr_zahra", { text: "أُرِيدُ إسترجاعَ المَبلغ" });

  db.prepare(
    `INSERT INTO order_items VALUES ('it1', 'ord_1', 'p1', 'Mario Kart 8 Deluxe', 'account', 1, 0, NULL, '{}', 'x', 'x')`,
  ).run();
  db.prepare(
    `INSERT INTO order_delivery_items (id, order_id, order_item_id, slot_number, status, username, password_enc, sent_at, created_at, updated_at)
     VALUES ('dl1', 'ord_1', 'it1', 1, 'sent', 'mk8.buyer@gmail.com', 'ENC', ?, ?, ?)`,
  ).run(tick(), tick(), tick());
}

function setup({ indexed }: { indexed: boolean }) {
  db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  if (indexed) db.exec(MIGRATION);
  seed();
  resetSearchIndexState();
  statements.length = 0;
}

const keys = (r: Awaited<ReturnType<typeof searchAllChats>>) => r.results.map((hit) => hit.key);

for (const indexed of [true, false]) {
  describe(indexed ? "with the index" : "before the migration (bounded scan)", () => {
    beforeEach(() => setup({ indexed }));

    it("reports which way it answered", async () => {
      const result = await searchAllChats({ q: "تشتغل" });
      expect(result.mode).toBe(indexed ? "index" : "scan");
      if (!indexed) expect(result.scanReason).toBe("no_index");
    });

    it("folds Arabic: أ/ا, ة/ه, tashkeel, and the word written either way", async () => {
      expect(keys(await searchAllChats({ q: "اللعبه ما تشتغل" }))).toEqual(["m:m_hello"]);
      expect(keys(await searchAllChats({ q: "اريد استرجاع" }))).toEqual(["m:m_tashkeel"]);
      expect(keys(await searchAllChats({ q: "إيصال" }))).toEqual(["m:m_receipt"]);
    });

    it("finds a phone number written in Arabic digits, from any spelling of it", async () => {
      for (const q of ["07809998877", "+964 780 999 8877", "٠٧٨٠٩٩٩٨٨٧٧", "9998877"]) {
        const result = await searchAllChats({ q });
        expect(
          result.results.map((h) => h.key),
          q,
        ).toContain("m:m_phone");
      }
    });

    it("finds a credentials card by part of its email, with the account to copy — never the password", async () => {
      const result = await searchAllChats({ q: "ali77@outl" });
      expect(keys(result)).toEqual(["m:m_creds"]);
      const hit = result.results[0]!;
      expect(hit).toMatchObject({
        type: "message",
        kind: "item_credentials",
        field: "email",
        copy: "gamer.ali77@outlook.com",
        threadId: "thr_ali",
        member: { id: "usr_ali", name: "علي حسن", phone: "+9647701234567" },
        order: { id: "ord_1", code: "BN-481234" },
      });
      expect(hit.snippet.text).toBe("gamer.ali77@outlook.com");
      expect(hit.snippet.marks).toEqual([[6, 16]]);
      expect(JSON.stringify(result)).not.toContain("Hunter2");
      expect((await searchAllChats({ q: "Hunter2" })).results).toEqual([]);
    });

    it("finds a code card and a receipt's transaction number", async () => {
      expect(keys(await searchAllChats({ q: "558213" }))).toEqual(["m:m_otp"]);
      expect(keys(await searchAllChats({ q: "99812" }))).toEqual(["m:m_receipt"]);
    });

    it("finds the account delivered for a game, from the account or the game", async () => {
      const byAccount = await searchAllChats({ q: "mk8.buyer" });
      expect(keys(byAccount)).toEqual(["d:dl1"]);
      expect(byAccount.results[0]).toMatchObject({
        type: "delivery",
        account: "mk8.buyer@gmail.com",
        game: "Mario Kart 8 Deluxe",
        copy: "mk8.buyer@gmail.com",
        status: "sent",
        threadId: "thr_ali",
        order: { id: "ord_1", code: "BN-481234" },
        member: { id: "usr_ali" },
      });
      expect(keys(await searchAllChats({ q: "mario kart" }))).toEqual(["d:dl1"]);
      expect(JSON.stringify(byAccount)).not.toContain("ENC");
    });

    it("finds conversations by the member's name, phone, email or order code (first page)", async () => {
      expect(
        (await searchAllChats({ q: "زهراء" })).threads.map((t) => [t.threadId, t.via]),
      ).toEqual([["thr_zahra", "name"]]);
      expect(
        (await searchAllChats({ q: "07701234567" })).threads.map((t) => [t.threadId, t.via]),
      ).toEqual([["thr_ali", "phone"]]);
      expect((await searchAllChats({ q: "zahra@ex" })).threads.map((t) => t.threadId)).toEqual([
        "thr_zahra",
      ]);
      const byCode = await searchAllChats({ q: "BN-481234" });
      expect(byCode.threads[0]).toMatchObject({
        threadId: "thr_ali",
        order: { code: "BN-481234" },
      });
    });

    it("filters by kind, member, order and date", async () => {
      expect(keys(await searchAllChats({ q: "zelda", kind: "credentials" })).sort()).toEqual([
        "m:m_creds",
        "m:m_otp",
      ]);
      expect(keys(await searchAllChats({ q: "zelda", kind: "text" }))).toEqual([]);
      expect(keys(await searchAllChats({ q: "99812", kind: "media" }))).toEqual(["m:m_receipt"]);
      expect(keys(await searchAllChats({ q: "gmail", kind: "delivery" }))).toEqual(["d:dl1"]);
      expect(keys(await searchAllChats({ q: "ايصال", member: "usr_ali" }))).toEqual([]);
      expect(keys(await searchAllChats({ q: "ايصال", member: "usr_zahra" }))).toEqual([
        "m:m_receipt",
      ]);
      expect(keys(await searchAllChats({ q: "zelda", order: "ord_1" })).sort()).toEqual([
        "m:m_creds",
        "m:m_otp",
      ]);
      expect(keys(await searchAllChats({ q: "zelda", from: "2026-12-01" }))).toEqual([]);
      expect(keys(await searchAllChats({ q: "zelda", to: "2026-11-01" })).sort()).toEqual([
        "m:m_creds",
        "m:m_otp",
      ]);
    });

    it("pages newest first with a cursor, never repeating a result", async () => {
      for (let i = 0; i < 25; i++)
        message(`m_page_${i}`, "thr_zahra", { text: `طلب رقم ${i} ماريو` });
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await searchAllChats({ q: "ماريو", limit: 10, ...(cursor ? { cursor } : {}) });
        seen.push(...keys(page));
        cursor = page.nextCursor ?? undefined;
        pages++;
      } while (cursor && pages < 10);
      expect(seen.length).toBe(25);
      expect(new Set(seen).size).toBe(25);
      expect(seen[0]).toBe("m:m_page_24");
      expect(seen[24]).toBe("m:m_page_0");
    });

    it("never pages more than thirty at a time", async () => {
      for (let i = 0; i < 40; i++) message(`m_many_${i}`, "thr_zahra", { text: `كلمة مكررة ${i}` });
      const page = await searchAllChats({ q: "مكرره", limit: 500 });
      expect(page.results.length).toBe(30);
      expect(page.nextCursor).not.toBeNull();
    });

    it("every statement it runs is bounded", async () => {
      await searchAllChats({ q: "zelda" });
      await searchAllChats({ q: "zelda", member: "usr_ali", kind: "credentials" });
      for (const sql of statements) {
        if (/sqlite_master/.test(sql)) continue;
        // A read either has a LIMIT, or looks rows up by their key.
        expect(/\bLIMIT\b/i.test(sql) || /\bWHERE (\w+\.)?id (IN|=)/i.test(sql), sql).toBe(true);
      }
    });
  });
}

describe("a query that tries to break out", () => {
  beforeEach(() => setup({ indexed: true }));

  it("treats quotes and FTS operators as text, and a forged cursor as the first page", async () => {
    await expect(searchAllChats({ q: '"zelda" OR * NEAR( ali77' })).resolves.toBeTruthy();
    expect(keys(await searchAllChats({ q: 'ali77"' }))).toEqual([]);
    const forged = await searchAllChats({ q: "zelda", cursor: "eyJ2IjoxLCJtIjoiMSBPUiAxPTEifQ" });
    expect(forged.results.map((h) => h.key).sort()).toEqual(["m:m_creds", "m:m_otp"]);
  });
});

describe("before the migration", () => {
  beforeEach(() => setup({ indexed: false }));

  it("reads at most one window of messages per page and says the answer is partial", async () => {
    for (let i = 0; i < SCAN_ROWS + 20; i++)
      message(`m_fill_${i}`, "thr_zahra", { text: `filler ${i}` });
    const first = await searchAllChats({ q: "تشتغل" });
    expect(first.results).toEqual([]);
    expect(first.partial).toBe(true);
    expect(first.scanned).toBeLessThanOrEqual(SCAN_ROWS + 500);
    const reads = statements.filter((s) => /FROM messages/.test(s));
    expect(reads.every((s) => s.includes(`LIMIT ${SCAN_ROWS}`))).toBe(true);
    // The next page reaches the older message the first window did not.
    const second = await searchAllChats({ q: "تشتغل", cursor: first.nextCursor! });
    expect(keys(second)).toEqual(["m:m_hello"]);
  });
});

describe("a word too short for the index", () => {
  beforeEach(() => setup({ indexed: true }));

  it("is answered by the bounded scan, and says why", async () => {
    message("m_short", "thr_zahra", { text: "اي نعم" });
    const result = await searchAllChats({ q: "اي" });
    expect(result.mode).toBe("scan");
    expect(result.scanReason).toBe("short_word");
    expect(keys(result)).toContain("m:m_short");
  });
});
