/**
 * @vitest-environment node
 *
 * The chat route against a real SQLite behind the D1 binding.
 *
 * What these pin, from the 2026-12-14 chat audit:
 *
 *  - a member can open a conversation only about their own order, and gets
 *    that order's own conversation rather than a second one (finding 8);
 *  - a member's message is built by the server — no `kind`, no `body` of
 *    their choosing (finding 10);
 *  - writing into a closed conversation reopens it and puts it in front of an
 *    admin (finding 1);
 *  - a customer's follow-ups keep their place in the queue (finding 4);
 *  - the assistant's conversations are not closed after fifteen minutes, and
 *    one that was closed is answered when written into (finding 3);
 *  - «سأحوّلك للإدارة» hands the conversation to a person and tells the
 *    admins, once (finding 7, and 6 for the button);
 *  - a bot conversation an admin took over is a person's conversation
 *    (finding 2);
 *  - a retried send does nothing twice (finding 15);
 *  - an admin writing from the store chat into someone else's conversation is
 *    the shop speaking (finding 19);
 *  - a member's stream never carries the assistant's trace (finding 11);
 *  - a failed read is a 503, and `after` returns only what is new (14, 18).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
(globalThis as Record<string, unknown>)["__TEST_D1__"] = db;

let viewer: { id: string; name: string; isAdmin?: boolean; isService?: boolean } | undefined;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__TEST_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

vi.mock("@/lib/session.server", () => ({
  getSessionUser: vi.fn(async () => viewer),
  requireUser: vi.fn(async () => {
    if (!viewer) throw new Response("unauthorized", { status: 401 });
    return viewer;
  }),
  requireAdmin: vi.fn(async () => {
    if (!viewer?.isAdmin) throw new Response("forbidden", { status: 403 });
    return viewer;
  }),
}));

vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfter: 0, remaining: 1 })),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}));

const notifications: { type: string; dedupeKey: string; payload: any }[] = [];
vi.mock("@/lib/notification-outbox.server", () => ({
  enqueueNotification: vi.fn(async (envelope: any) => {
    notifications.push(envelope);
    return "queued";
  }),
}));

vi.mock("@/lib/telegram-notifications.server", () => ({
  getUserTelegramChatId: vi.fn(async () => null),
  notifyAdminCustomerMessage: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/member-notify.server", () => ({ notifyMemberOfReply: vi.fn(async () => {}) }));

vi.mock("@/lib/support-context.server", () => ({ buildSupportContext: vi.fn(async () => ({})) }));
vi.mock("@/lib/support/understand.server", () => ({ understand: vi.fn(async () => ({})) }));
vi.mock("@/lib/support/admin-suggestions", () => ({ suggestAdminReplies: vi.fn(() => []) }));

let nextReply: { text: string; escalate: boolean } = { text: "أهلاً", escalate: false };
const supportAnswer = vi.fn(() => ({
  text: nextReply.text,
  cards: [],
  suggestions: [],
  escalate: nextReply.escalate,
  memory: { secret: "memory" },
  trace: { intent: "greeting", secret: "trace" },
}));
vi.mock("@/lib/support/engine", () => ({
  supportAnswer: (...args: unknown[]) => supportAnswer(...(args as [])),
}));
vi.mock("@/lib/support/images", () => ({
  imageAnswer: vi.fn(() => ({
    text: "سأحوّل الصورة والرمز للإدارة الآن",
    cards: [],
    suggestions: [],
    escalate: true,
    memory: {},
    trace: {},
  })),
}));

type Handler = (ctx: { request: Request }) => Promise<Response>;
let route: typeof import("./chat");
let store: typeof import("@/lib/db.server");
const handlers = () =>
  route.Route.options.server!.handlers as unknown as { GET: Handler; POST: Handler };

const post = async (payload: Record<string, unknown>) => {
  const res = await handlers().POST({
    request: new Request("https://banan.to/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
};
const get = async (query: string) => {
  const res = await handlers().GET({ request: new Request(`https://banan.to/api/chat${query}`) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
};

const member = { id: "usr_buyer", name: "المشتري" };
const admin = { id: "usr_admin", name: "المدير", isAdmin: true };
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

function setAvailability(mode: "available" | "unavailable" | "activity") {
  db.raw
    .prepare(
      `INSERT INTO store_kv (key, value, updated_at) VALUES ('admin_availability', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(JSON.stringify({ mode }), new Date().toISOString());
}

function seedOrder(id: string, userId: string, threadId?: string) {
  const now = new Date().toISOString();
  const doc = {
    id,
    code: `BN-${id}`,
    userId,
    userName: "x",
    items: [],
    total: 1,
    currency: "IQD",
    status: "processing",
    paymentStatus: "paid",
    createdAt: now,
    updatedAt: now,
    events: [],
    ...(threadId ? { threadId } : {}),
  };
  db.raw
    .prepare(
      `INSERT INTO orders (id, code, user_id, doc, status, payment_status, total, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'processing', 'paid', 1, ?, ?)`,
    )
    .run(id, doc.code, userId, JSON.stringify(doc), now, now);
}

async function seedThread(thread: Record<string, unknown>) {
  const now = minutesAgo(30);
  return store.saveThread({
    userId: member.id,
    userName: member.name,
    subject: "s",
    status: "open",
    lastMessageAt: now,
    createdAt: now,
    ...thread,
  } as never);
}

const messagesOf = (threadId: string) =>
  (
    db.raw
      .prepare(`SELECT doc FROM messages WHERE thread_id = ? ORDER BY created_at, id`)
      .all(threadId) as { doc: string }[]
  ).map((r) => JSON.parse(r.doc));

beforeAll(async () => {
  const { ensureSchema } = await import("@/lib/d1.server");
  await ensureSchema();
  store = await import("@/lib/db.server");
  route = await import("./chat");
});

beforeEach(() => {
  for (const table of ["messages", "threads", "orders"]) db.raw.exec(`DELETE FROM ${table}`);
  notifications.length = 0;
  supportAnswer.mockClear();
  nextReply = { text: "أهلاً", escalate: false };
  setAvailability("available");
  viewer = member;
});

describe("the first page of a conversation", () => {
  it("loads a known order thread and scrolls back without a count, queue or order scan", async () => {
    await seedThread({ id: "thr_fast", orderId: "ord_fast", chatType: "ORDER_SUPPORT" });
    seedOrder("ord_fast", member.id, "thr_fast");
    for (const id of ["a", "b", "c"]) {
      const createdAt = "2026-01-01T12:00:00.000Z";
      const doc = { id, threadId: "thr_fast", senderRole: "user", text: id, createdAt };
      db.raw
        .prepare("INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, ?, ?, ?)")
        .run(id, doc.threadId, JSON.stringify(doc), createdAt);
    }
    db.reset();
    const url = "?threadId=thr_fast&orderId=ord_fast&pageOnly=1&limit=2";
    const first = await get(url);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ hasMore: true, messages: [{ id: "b" }, { id: "c" }] });
    expect(first.body.queueMetrics).toBeUndefined();
    const older = await get(url + "&before=" + encodeURIComponent(first.body.nextCursor));
    expect(older.body).toMatchObject({ hasMore: false, messages: [{ id: "a" }] });
    expect(db.log.filter((sql) => /FROM messages/i.test(sql))).toHaveLength(2);
    expect(db.log.join("\n")).not.toMatch(/COUNT\(|FROM orders|FROM store_kv/i);
    const byOrder = await get("?orderId=ord_fast&pageOnly=1");
    expect(byOrder.body.thread.id).toBe("thr_fast");
    expect((await store.getPaginatedMessages("thr_fast")).totalCount).toBe(3);
  });

  it("does not grant access to a different thread through an owned order", async () => {
    await seedThread({ id: "thr_private", userId: "another" });
    seedOrder("ord_owned", member.id, "thr_owned");
    const url = "?threadId=thr_private&orderId=ord_owned";
    expect((await get(url + "&pageOnly=1")).status).toBe(404);
    expect((await get(url + "&action=queue")).status).toBe(404);
  });
});

describe("automatic team availability", () => {
  it("only accepts admin activity and expires by server time across devices", async () => {
    db.raw.exec("DELETE FROM store_kv WHERE key = 'admin_last_activity'");
    viewer = admin;
    const saved = await post({
      action: "set_admin_availability",
      adminAvailabilityConfig: { mode: "activity" },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.config.mode).toBe("activity");
    viewer = member;
    const pulse = { action: "admin_activity", timestamp: "2099-01-01" };
    expect((await post(pulse)).status).toBe(403);
    expect((await store.getAdminAvailabilityStatus()).isAvailable).toBe(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = Date.now();
      viewer = admin;
      expect((await post(pulse)).status).toBe(200);
      vi.setSystemTime(start + 90_000);
      viewer = { ...admin, id: "second-admin" };
      expect((await post(pulse)).status).toBe(200);
      viewer = member;
      vi.setSystemTime(start + 120_000);
      const result = await post({ action: "get_admin_availability" });
      expect(result.body.config).toBeUndefined();
      expect(result.body.availability).toMatchObject({
        status: "activity",
        isAvailable: true,
        workingHoursText: "",
      });
      vi.setSystemTime(start + 210_000);
      expect((await store.getAdminAvailabilityStatus()).isAvailable).toBe(false);
      viewer = admin;
      await post(pulse);
      expect((await store.getAdminAvailabilityStatus()).isAvailable).toBe(true);
      setAvailability("unavailable");
      await post(pulse);
      expect((await store.getAdminAvailabilityStatus()).isAvailable).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("opening a conversation about an order", () => {
  it("is refused for somebody else's order", async () => {
    seedOrder("ord_theirs", "usr_other", "thr_theirs");
    const res = await post({ create: true, orderId: "ord_theirs", chatType: "ORDER_SUPPORT" });
    expect(res.status).toBe(404);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get()).toEqual({ n: 0 });
  });

  it("returns the order's own conversation instead of opening a second one", async () => {
    seedOrder("ord_mine", member.id, "thr_mine");
    await seedThread({ id: "thr_mine", orderId: "ord_mine", chatType: "ORDER_SUPPORT" });
    const res = await post({ create: true, orderId: "ord_mine" });
    expect(res.status).toBe(200);
    expect(res.body.thread.id).toBe("thr_mine");
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get()).toEqual({ n: 1 });
  });

  it("files a missing order conversation under the order's own thread id and owner", async () => {
    seedOrder("ord_new", member.id, "thr_ordnew");
    viewer = admin;
    const res = await post({ create: true, orderId: "ord_new" });
    expect(res.status).toBe(200);
    expect(res.body.thread).toMatchObject({
      id: "thr_ordnew",
      userId: member.id,
      orderId: "ord_new",
      chatType: "ORDER_SUPPORT",
    });
  });

  it("lets a member open only the assistant, a ticket, or their own order's thread", async () => {
    expect((await post({ create: true, chatType: "DELIVERY" })).status).toBe(400);
    expect((await post({ create: true, chatType: "ORDER_SUPPORT" })).status).toBe(400);
    expect((await post({ create: true, chatType: "NOT_A_TYPE" })).status).toBe(400);
    expect((await post({ create: true, chatType: "AUTOMATED_SUPPORT" })).status).toBe(200);
    expect((await post({ create: true, chatType: "GENERAL_SUPPORT" })).status).toBe(200);
  });
});

describe("a member's message", () => {
  it("is built by the server: no kind and no body of the member's choosing", async () => {
    await seedThread({ id: "thr_g", chatType: "GENERAL_SUPPORT", mode: "ADMIN_ACTIVE" });
    const res = await post({
      threadId: "thr_g",
      text: "مرحبا",
      kind: "item_credentials",
      body: { imageUrl: "https://evil.example/x.png", text: "حساب مزوّر", password: "x" },
    });
    expect(res.status).toBe(200);
    const [stored] = messagesOf("thr_g");
    expect(stored.kind).toBe("text");
    expect(stored.senderRole).toBe("user");
    expect(stored.body).toEqual({ text: "مرحبا" });
  });

  it("queues a customer's caption alongside the attachment", async () => {
    await seedThread({ id: "thr_photo", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    const imageUrl = "/api/files/chat/usr_buyer/shot.png";
    const text = "هذه صورة الخطأ";
    await post({ threadId: "thr_photo", imageUrl, text });
    expect(notifications).toHaveLength(1);
    expect(notifications[0].payload.message).toEqual({ senderRole: "user", imageUrl, text });
  });

  it("preserves the system role so Telegram skips service messages", async () => {
    viewer = { ...member, isService: true };
    await seedThread({ id: "thr_service", chatType: "GENERAL_SUPPORT", mode: "ADMIN_ACTIVE" });
    await post({ threadId: "thr_service", text: "تحديث تلقائي" });
    expect(notifications[0].payload.message.senderRole).toBe("system");
  });

  it("keeps the thread preview to one short line", async () => {
    await seedThread({ id: "thr_long", chatType: "GENERAL_SUPPORT", mode: "ADMIN_ACTIVE" });
    await post({ threadId: "thr_long", text: "ا".repeat(3000) });
    const thread = await store.getThread("thr_long");
    expect(thread!.lastMessagePreview!.length).toBeLessThanOrEqual(200);
  });
});

describe("writing into a closed conversation", () => {
  it("opens it again and puts it in front of an admin", async () => {
    await seedThread({
      id: "thr_closed",
      chatType: "GENERAL_SUPPORT",
      status: "closed",
      mode: "RESOLVED",
      needsAdmin: false,
    });
    await post({ threadId: "thr_closed", text: "لم تصلني الإجابة" });
    const thread = await store.getThread("thr_closed");
    expect(thread).toMatchObject({ status: "open", mode: "WAITING_FOR_ADMIN", needsAdmin: true });
    expect(notifications.some((n) => n.dedupeKey.startsWith("chat_message:"))).toBe(true);
  });
});

describe("the queue", () => {
  it("keeps a customer's place while they write again", async () => {
    seedOrder("ord_q", member.id, "thr_q");
    const entered = minutesAgo(40);
    await seedThread({
      id: "thr_q",
      orderId: "ord_q",
      chatType: "ORDER_SUPPORT",
      mode: "ORDER_PREPARATION",
      queueStatus: "queued",
      queueEnteredAt: entered,
    });
    await post({ threadId: "thr_q", text: "أي جديد؟" });
    await post({ threadId: "thr_q", text: "؟" });
    expect((await store.getThread("thr_q"))!.queueEnteredAt).toBe(entered);
  });
});

describe("the assistant's own conversation", () => {
  it("stays the assistant's after it answers, and the sweep leaves it open", async () => {
    await seedThread({ id: "thr_bot", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    const res = await post({ threadId: "thr_bot", text: "سلام" });
    expect(res.body.assistant?.body?.text).toBe("أهلاً");
    let thread = await store.getThread("thr_bot");
    expect(thread).toMatchObject({ status: "open", mode: "AI_ACTIVE" });

    // Twenty minutes of silence later, the every-minute sweep runs.
    await store.saveThread({ ...thread!, lastMessageAt: minutesAgo(20) });
    const { processInactivityAndQueue } = await import("@/lib/chat-queue.server");
    await processInactivityAndQueue();
    thread = await store.getThread("thr_bot");
    expect(thread!.status).toBe("open");
    expect(messagesOf("thr_bot").some((m) => m.senderRole === "system")).toBe(false);
  });

  it("answers a member who writes into one that was closed, and opens it", async () => {
    await seedThread({
      id: "thr_bot_closed",
      chatType: "AUTOMATED_SUPPORT",
      status: "closed",
      mode: "AI_ACTIVE",
    });
    const res = await post({ threadId: "thr_bot_closed", text: "مرحبا مجدداً" });
    expect(res.body.assistant).not.toBeNull();
    expect((await store.getThread("thr_bot_closed"))!.status).toBe("open");
  });

  it("is a person's conversation once an admin has taken it over", async () => {
    await seedThread({
      id: "thr_taken",
      chatType: "AUTOMATED_SUPPORT",
      mode: "ADMIN_ACTIVE",
      aiPaused: true,
    });
    const res = await post({ threadId: "thr_taken", text: "شكراً، وسؤال آخر" });
    expect(res.body.assistant).toBeNull();
    expect(supportAnswer).not.toHaveBeenCalled();
    const thread = await store.getThread("thr_taken");
    expect(thread).toMatchObject({ chatType: "GENERAL_SUPPORT", needsAdmin: true });
    expect(thread!.lastUserMessageAt).toBeTruthy();
    expect(notifications.some((n) => n.dedupeKey.startsWith("chat_message:"))).toBe(true);
  });
});

describe("«سأحوّلك للإدارة»", () => {
  it("hands the conversation to a person and tells the admins once", async () => {
    nextReply = { text: "سأحوّلك إلى فريق الدعم والإدارة الآن", escalate: true };
    await seedThread({ id: "thr_esc", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    const text = "أريد مشرف\n" + "تم تأخير الطلب ".repeat(20) + "هل يمكنكم المساعدة؟";
    await post({ threadId: "thr_esc", text });

    const thread = await store.getThread("thr_esc");
    expect(thread).toMatchObject({
      chatType: "GENERAL_SUPPORT",
      mode: "WAITING_FOR_ADMIN",
      needsAdmin: true,
      aiPaused: true,
    });
    const asks = notifications.filter((n) => n.dedupeKey.startsWith("human_request:thr_esc:"));
    expect(asks).toHaveLength(1);
    expect(asks[0].payload.message.text).toBe(`🙋 طلب التحدث مع الإدارة\n${text}`);

    // And the assistant is silent from here; the next message goes to a person.
    supportAnswer.mockClear();
    const next = await post({ threadId: "thr_esc", text: "هل من أحد؟" });
    expect(next.body.assistant).toBeNull();
    expect(supportAnswer).not.toHaveBeenCalled();
  });

  it("does not queue anybody while the team is off duty, and says so", async () => {
    setAvailability("unavailable");
    nextReply = { text: "سأحوّلك إلى فريق الدعم والإدارة الآن", escalate: true };
    await seedThread({ id: "thr_off", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    await post({ threadId: "thr_off", text: "أريد مشرف" });
    const thread = await store.getThread("thr_off");
    expect(thread).toMatchObject({ chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    expect(thread!.needsAdmin).toBeFalsy();
    expect(messagesOf("thr_off").some((m) => m.body?.offlineNotice)).toBe(true);
  });

  it("does not attribute a previous staff reply to the member requesting help", async () => {
    await seedThread({
      id: "thr_reused",
      chatType: "GENERAL_SUPPORT",
      mode: "WAITING_FOR_USER",
      lastMessagePreview: "رد المشرف السابق",
    });
    await post({ action: "request_human" });
    expect(notifications[0].payload.thread.id).toBe("thr_reused");
    expect(notifications[0].payload.message.text).toBe("🙋 طلب التحدث مع الإدارة");
  });

  it("opens one asynchronous ticket after hours, while live hand-offs remain unavailable", async () => {
    setAvailability("unavailable");
    expect((await post({ action: "request_human" })).body).toMatchObject({
      success: false,
      isAvailable: false,
    });
    const first = (await post({ action: "open_ticket" })).body;
    const next = (await post({ action: "open_ticket" })).body;
    expect(first).toMatchObject({
      success: true,
      isAvailable: false,
      targetThreadId: expect.any(String),
    });
    expect(next.targetThreadId).toBe(first.targetThreadId);
    expect(await store.getThread(first.targetThreadId)).toMatchObject({
      mode: "WAITING_FOR_ADMIN",
      chatType: "GENERAL_SUPPORT",
      aiPaused: true,
    });
    expect(messagesOf(first.targetThreadId)).toHaveLength(1);
    expect(notifications.filter((n) => n.dedupeKey.startsWith("human_request:"))).toHaveLength(1);
  });

  it("is announced once when the member taps «تحدث مع الإدارة» twice", async () => {
    await post({ action: "request_human" });
    await post({ action: "request_human" });
    expect(notifications.filter((n) => n.dedupeKey.startsWith("human_request:"))).toHaveLength(1);
  });
});

describe("a retried send", () => {
  it("answers with the first reply and runs nothing again", async () => {
    await seedThread({ id: "thr_retry", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    const first = await post({ threadId: "thr_retry", text: "سؤال", clientMessageId: "c-1" });
    const again = await post({ threadId: "thr_retry", text: "سؤال", clientMessageId: "c-1" });
    expect(supportAnswer).toHaveBeenCalledTimes(1);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.message.id).toBe(first.body.message.id);
    expect(again.body.assistant.id).toBe(first.body.assistant.id);
    expect(messagesOf("thr_retry")).toHaveLength(2);
  });

  it("does not announce a human-thread message twice", async () => {
    await seedThread({ id: "thr_retry_h", chatType: "GENERAL_SUPPORT", mode: "ADMIN_ACTIVE" });
    await post({ threadId: "thr_retry_h", text: "مرحبا", clientMessageId: "c-2" });
    await post({ threadId: "thr_retry_h", text: "مرحبا", clientMessageId: "c-2" });
    expect(notifications.filter((n) => n.dedupeKey.startsWith("chat_message:"))).toHaveLength(1);
  });
});

describe("an admin writing from the store chat", () => {
  it("is the shop speaking in somebody else's conversation", async () => {
    await seedThread({ id: "thr_member", chatType: "GENERAL_SUPPORT", needsAdmin: true });
    viewer = admin;
    await post({ threadId: "thr_member", text: "أهلاً، كيف نساعدك؟" });
    const [stored] = messagesOf("thr_member");
    expect(stored.senderRole).toBe("admin");
    expect((await store.getThread("thr_member"))!.needsAdmin).toBe(false);
  });
});

describe("the member's live stream", () => {
  it("never carries the assistant's trace, while staff still see it", async () => {
    const { chatRealtime } = await import("@/lib/chat-realtime.server");
    const seenByMember: any[] = [];
    const seenByAdmin: any[] = [];
    const offMember = chatRealtime.subscribe("thr_live", (e) => seenByMember.push(e), "member");
    const offAdmin = chatRealtime.subscribe("thr_live", (e) => seenByAdmin.push(e), "admin");
    await seedThread({ id: "thr_live", chatType: "AUTOMATED_SUPPORT", mode: "AI_ACTIVE" });
    await post({ threadId: "thr_live", text: "سلام" });
    offMember();
    offAdmin();

    const replyFor = (events: any[]) =>
      events.find(
        (e) => e.type === "message.created" && e.payload.message.senderRole === "assistant",
      );
    expect(replyFor(seenByMember).payload.message.body.support).toBeUndefined();
    expect(replyFor(seenByAdmin).payload.message.body.support).toBeDefined();
  });
});

describe("reading a conversation", () => {
  it("returns only what arrived after the cursor", async () => {
    await seedThread({ id: "thr_read", chatType: "GENERAL_SUPPORT", mode: "ADMIN_ACTIVE" });
    for (const text of ["١", "٢", "٣"]) await post({ threadId: "thr_read", text });
    const all = messagesOf("thr_read");
    const first = all[0];
    const res = await get(
      `?threadId=thr_read&after=${encodeURIComponent(`${first.createdAt},${first.id}`)}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: any) => m.id)).toEqual(all.slice(1).map((m) => m.id));
  });

  it("answers 503, not an empty conversation, when the database fails", async () => {
    await seedThread({ id: "thr_fail", chatType: "GENERAL_SUPPORT" });
    db.raw.exec("ALTER TABLE messages RENAME TO messages_away");
    try {
      const res = await get("?threadId=thr_fail");
      expect(res.status).toBe(503);
    } finally {
      db.raw.exec("ALTER TABLE messages_away RENAME TO messages");
    }
  });
});
