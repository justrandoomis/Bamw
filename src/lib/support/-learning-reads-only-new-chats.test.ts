/**
 * @vitest-environment node
 *
 * Learning from the chats reads only what is new.
 *
 * Through a real SQLite database behind the D1 binding: the job reads the
 * conversations a person from the shop answered (support, order threads,
 * Telegram replies — open or closed), never an assistant-only one, and on the
 * next run only the messages sent since. Everything it learns waits for an
 * admin; the same question again counts, it does not duplicate.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
(globalThis as Record<string, unknown>)["__KB_MINING_D1__"] = db;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__KB_MINING_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

type Mining = typeof import("./kb-mining.server");
type Db = typeof import("../db.server");
let mining: Mining;
let store: Db;

const T = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, day, hour, minute)).toISOString();

let seq = 0;
function addThread(id: string, doc: Record<string, unknown>, lastMessageAt: string) {
  db.raw
    .prepare(
      `INSERT INTO threads (id, user_id, order_id, doc, last_message_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, last_message_at = excluded.last_message_at`,
    )
    .run(
      id,
      "u1",
      null,
      JSON.stringify({ id, userId: "u1", userName: "زبون", status: "open", ...doc, lastMessageAt }),
      lastMessageAt,
    );
}
function say(threadId: string, senderRole: string, text: string, at: string, kind = "text") {
  const id = `m${String(++seq).padStart(4, "0")}`;
  db.raw
    .prepare(`INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, ?, ?, ?)`)
    .run(
      id,
      threadId,
      JSON.stringify({ id, threadId, senderRole, kind, body: { text }, createdAt: at }),
      at,
    );
  return id;
}

async function articles() {
  store.invalidateStoreCache();
  const settings = await store.getStoreSettings();
  return (settings["kbArticles"] ?? []) as {
    status: string;
    usageCount: number;
    sourceThreadId?: string;
    match: string;
  }[];
}
const messageReads = () => db.log.filter((sql) => /FROM messages/.test(sql)).length;

beforeAll(async () => {
  const { ensureSchema } = await import("@/lib/d1.server");
  await ensureSchema();
  mining = await import("./kb-mining.server");
  store = await import("../db.server");
});

describe("learning from the chats", () => {
  beforeEach(() => db.reset());

  it("the first pass reads every staff-answered chat, and nothing it learns is live", async () => {
    // A support chat a person answered.
    addThread(
      "t-support",
      { chatType: "GENERAL_SUPPORT", status: "closed", lastAdminMessageAt: T(10, 9, 5) },
      T(10, 9, 5),
    );
    say("t-support", "user", "اللعبة تطلب انترنت كل مرة اشغلها", T(10, 9, 0));
    say("t-support", "admin", "شغل وضع الطيران قبل فتح اللعبة وراح تشتغل بدون انترنت", T(10, 9, 5));
    // An order thread, still open, answered from Telegram.
    addThread(
      "t-order",
      { chatType: "ORDER_SUPPORT", orderId: "o1", lastAdminMessageAt: T(10, 10, 5) },
      T(10, 10, 5),
    );
    say("t-order", "user", "التحميل واقف من ساعة ما يكمل", T(10, 10, 0));
    say("t-order", "admin", "اوقف التحميل مؤقتاً وشغله مرة ثانية من الشاشة الرئيسية", T(10, 10, 5));
    // The assistant alone: never read.
    addThread("t-bot", { chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" }, T(10, 11));
    say("t-bot", "user", "شلون اشحن المحفظة مالتي", T(10, 11));
    say("t-bot", "assistant", "من صفحة المحفظة اختر طريقة الشحن", T(10, 11));
    // A staff reply with the customer's address: dropped whole.
    addThread(
      "t-private",
      { chatType: "GENERAL_SUPPORT", lastAdminMessageAt: T(10, 12, 5) },
      T(10, 12, 5),
    );
    say("t-private", "user", "ممكن توصلوه للبيت اليوم", T(10, 12));
    say("t-private", "admin", "اكيد، عنوانك بغداد الكرادة شارع 62 قرب جامع الرحمن", T(10, 12, 5));

    const result = await mining.runKbMining({ now: new Date(T(11, 8)) });
    expect(result).toMatchObject({
      busy: false,
      done: true,
      added: 2,
      threadsChecked: 4,
      threadsRead: 3,
    });
    // One message read per answered thread; the assistant's own was skipped unread.
    expect(messageReads()).toBe(3);

    const rows = await articles();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.status === "pending_review")).toBe(true);
    expect(rows.map((row) => row.sourceThreadId).sort()).toEqual(["t-order", "t-support"]);
    expect(JSON.stringify(rows)).not.toMatch(/الكرادة|شارع/);
  });

  it("a run with nothing new reads no messages and does not rewrite the store", async () => {
    const revBefore = db.raw.prepare(`SELECT MAX(rev) AS rev FROM store_rev`).get() as {
      rev: number;
    };
    const result = await mining.runKbMining({ now: new Date(T(11, 9)) });
    expect(result).toMatchObject({ added: 0, merged: 0, threadsRead: 0, done: true });
    expect(messageReads()).toBe(0);
    const revAfter = db.raw.prepare(`SELECT MAX(rev) AS rev FROM store_rev`).get() as {
      rev: number;
    };
    expect(revAfter.rev).toBe(revBefore.rev);
  });

  it("the next pass reads only the new messages, and the same question counts instead of duplicating", async () => {
    // The support chat goes on: the same question from someone else's wording.
    say("t-support", "user", "اللعبة تطلب انترنت كل مرة اشغلها شنو الحل", T(12, 9));
    say("t-support", "admin", "فعّل وضع الطيران ثم افتح اللعبة من نفس المستخدم", T(12, 9, 5));
    addThread(
      "t-support",
      { chatType: "GENERAL_SUPPORT", lastAdminMessageAt: T(12, 9, 5) },
      T(12, 9, 5),
    );
    // A question asked before the last pass, answered after it.
    addThread("t-late", { chatType: "GENERAL_SUPPORT", lastAdminMessageAt: T(12, 10) }, T(12, 10));
    say("t-late", "user", "الجهاز يطلب تحديث النظام قبل اللعبة", T(11, 7));
    say("t-late", "admin", "حدّث النظام من الإعدادات ثم افتح اللعبة مرة ثانية", T(12, 10));

    const result = await mining.runKbMining({ now: new Date(T(13, 8)) });
    expect(result).toMatchObject({ added: 1, merged: 1, threadsRead: 2, done: true });

    const rows = await articles();
    expect(rows).toHaveLength(3);
    const internet = rows.find((row) => row.sourceThreadId === "t-support")!;
    // Seen twice: the old reply was not read (or counted) again.
    expect(internet.usageCount).toBe(2);
    expect(rows.every((row) => row.status === "pending_review")).toBe(true);
    // The question from before the window was paired through the context read.
    expect(rows.some((row) => row.sourceThreadId === "t-late")).toBe(true);
  });

  it("is not due again until a day after the last pass", async () => {
    expect(await mining.runScheduledKbMining(new Date(T(13, 12)))).toBeNull();
    expect(await mining.runScheduledKbMining(new Date(T(14, 9)))).not.toBeNull();
  });

  it("two runs at once: the second finds the lease and does nothing", async () => {
    const row = db.raw
      .prepare(`SELECT value FROM store_kv WHERE key = 'kb_mining_state'`)
      .get() as {
      value: string;
    };
    const locked = { ...JSON.parse(row.value), lockUntil: T(20, 0) };
    db.raw
      .prepare(`UPDATE store_kv SET value = ? WHERE key = 'kb_mining_state'`)
      .run(JSON.stringify(locked));
    expect(await mining.runKbMining({ now: new Date(T(15, 8)) })).toMatchObject({ busy: true });
    expect(messageReads()).toBe(0);
    db.raw.prepare(`UPDATE store_kv SET value = ? WHERE key = 'kb_mining_state'`).run(row.value);
  });

  it("a long history is read a batch at a time, from where the last batch stopped", async () => {
    db.raw.prepare(`DELETE FROM store_kv WHERE key = 'kb_mining_state'`).run();
    const before = (await articles()).length;
    const questions = [
      "كيف اربط الحساب على الجهاز الثاني",
      "متى ينزل تحديث لعبة زيلدا الجديد",
      "شلون اغير لغة اللعبة للعربي",
      "اليد ما تشحن من الشاحن الاصلي",
      "اللعبة تعلق بنص المرحلة الثالثة",
    ];
    questions.forEach((question, i) => {
      const id = `t-hist-${i}`;
      addThread(
        id,
        { chatType: "GENERAL_SUPPORT", lastAdminMessageAt: T(5, 9, i * 2 + 1) },
        T(5, 9, i * 2 + 1),
      );
      say(id, "user", question, T(5, 9, i * 2));
      say(
        id,
        "admin",
        `الحل رقم ${i + 1}: اتبع الخطوات من الإعدادات وأعد تشغيل الجهاز`,
        T(5, 9, i * 2 + 1),
      );
    });

    const now = new Date(T(16, 8));
    const threadCount = (db.raw.prepare(`SELECT COUNT(*) AS n FROM threads`).get() as { n: number })
      .n;
    let runs = 0;
    let result;
    do {
      result = await mining.runKbMining({ now, threadsPerBatch: 3 });
      runs += 1;
      // Never more than one batch of threads per run.
      expect(result.threadsChecked).toBeLessThanOrEqual(3);
    } while (!result.done && runs < 10);
    expect(runs).toBe(Math.floor(threadCount / 3) + 1);

    const rows = await articles();
    // The five new questions arrived once each; everything already learned only counted.
    expect(rows.length - before).toBe(5);
    expect(rows.every((row) => row.status === "pending_review")).toBe(true);
  });
});
