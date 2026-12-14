/**
 * @vitest-environment node
 *
 * «فريق بنانا ستور» — the one name a member sees on a reply from the shop.
 *
 * Staff replies are stored with the real staff name, so the inbox shows who
 * answered. A member must never receive that name: not in the conversation
 * they read, not on the live stream, not in a search of it, not in the
 * typing line. (The notifications are held in
 * `src/lib/-a-reply-reaches-the-member-where-they-asked.test.ts`.)
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
(globalThis as Record<string, unknown>)["__TEST_D1__"] = db;

let viewer: { id: string; name: string; isAdmin?: boolean } | undefined;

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

const nextReply: { text: string; escalate: boolean } = { text: "أهلاً", escalate: false };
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
const STAFF = "سارة الموظفة";
const staff = { id: "usr_staff", name: STAFF, isAdmin: true };
const TEAM = "فريق بنانا ستور";

const messagesOf = (threadId: string) =>
  (
    db.raw
      .prepare(`SELECT doc FROM messages WHERE thread_id = ? ORDER BY created_at, id`)
      .all(threadId) as { doc: string }[]
  ).map((r) => JSON.parse(r.doc));

async function seedThread(id: string) {
  const now = new Date(Date.now() - 30 * 60_000).toISOString();
  return store.saveThread({
    id,
    userId: member.id,
    userName: member.name,
    subject: "s",
    status: "open",
    chatType: "GENERAL_SUPPORT",
    mode: "ADMIN_ACTIVE",
    lastMessageAt: now,
    createdAt: now,
  } as never);
}

beforeAll(async () => {
  const { ensureSchema } = await import("@/lib/d1.server");
  await ensureSchema();
  store = await import("@/lib/db.server");
  route = await import("./chat");
});

beforeEach(() => {
  for (const table of ["messages", "threads", "orders"]) db.raw.exec(`DELETE FROM ${table}`);
  db.raw
    .prepare(
      `INSERT INTO store_kv (key, value, updated_at) VALUES ('admin_availability', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(JSON.stringify({ mode: "available" }), new Date().toISOString());
  viewer = member;
});

describe("a reply from a staff member", () => {
  it("is stored with the staff member's own name, for the inbox", async () => {
    await seedThread("thr_name");
    viewer = staff;
    await post({ threadId: "thr_name", text: "أهلاً، طلبك جاهز", surface: "admin" });
    const reply = messagesOf("thr_name").find((m) => m.senderRole === "admin");
    expect(reply.senderName).toBe(STAFF);

    const forStaff = await get("?threadId=thr_name");
    expect(forStaff.body.messages.find((m: any) => m.senderRole === "admin").senderName).toBe(
      STAFF,
    );
  });

  it("reaches the member as the team when the conversation is read", async () => {
    await seedThread("thr_read");
    viewer = staff;
    await post({ threadId: "thr_read", text: "أهلاً، طلبك جاهز", surface: "admin" });
    viewer = member;
    await post({ threadId: "thr_read", text: "شكراً" });

    const res = await get("?threadId=thr_read");
    expect(res.status).toBe(200);
    const reply = res.body.messages.find((m: any) => m.senderRole === "admin");
    expect(reply.senderName).toBe(TEAM);
    // The member's own name is still theirs.
    expect(res.body.messages.find((m: any) => m.senderRole === "user").senderName).toBe(
      member.name,
    );
    expect(JSON.stringify(res.body)).not.toContain(STAFF);
  });

  it("reaches the member's live stream as the team, and staff's as the person", async () => {
    await seedThread("thr_live");
    const { chatRealtime } = await import("@/lib/chat-realtime.server");
    const seenByMember: any[] = [];
    const seenByStaff: any[] = [];
    const offMember = chatRealtime.subscribe("thr_live", (e) => seenByMember.push(e), "member");
    const offStaff = chatRealtime.subscribe("thr_live", (e) => seenByStaff.push(e), "admin");
    viewer = staff;
    await post({ threadId: "thr_live", text: "تم إرسال الحساب", surface: "admin" });
    await post({ threadId: "thr_live", action: "typing", isTyping: true, surface: "admin" });
    offMember();
    offStaff();

    const created = (events: any[]) =>
      events.find((e) => e.type === "message.created" && e.payload.message.senderRole === "admin");
    expect(created(seenByMember).payload.message.senderName).toBe(TEAM);
    expect(created(seenByStaff).payload.message.senderName).toBe(STAFF);
    expect(JSON.stringify(seenByMember)).not.toContain(STAFF);
  });

  it("is found by the member's search as the team", async () => {
    await seedThread("thr_search");
    viewer = staff;
    await post({ threadId: "thr_search", text: "رمز الدخول بالصورة", surface: "admin" });
    viewer = member;

    const viaGet = await get(`?threadId=thr_search&action=search&q=${encodeURIComponent("رمز")}`);
    expect(viaGet.body.results.length).toBeGreaterThan(0);
    expect(viaGet.body.results[0].senderName).toBe(TEAM);

    const viaPost = await post({ action: "search", threadId: "thr_search", q: "رمز" });
    expect(viaPost.body.results[0].senderName).toBe(TEAM);
    expect(JSON.stringify([viaGet.body, viaPost.body])).not.toContain(STAFF);
  });

  it("types as the team", async () => {
    await seedThread("thr_typing");
    viewer = staff;
    await post({ threadId: "thr_typing", action: "typing", isTyping: true, surface: "admin" });
    viewer = member;
    const res = await get("?threadId=thr_typing");
    expect(res.body.typers.map((t: any) => t.userName)).toEqual([TEAM]);
    expect(JSON.stringify(res.body)).not.toContain(STAFF);
  });
});

describe("the member copy of one message", () => {
  it("names staff as the team, and leaves the assistant, the member and the system alone", async () => {
    const { redactMessageForMember } = await import("@/lib/redaction");
    const row = (senderRole: string, senderName?: string) =>
      ({ id: "m", senderRole, ...(senderName ? { senderName } : {}), body: { text: "x" } }) as {
        id: string;
        senderRole: string;
        senderName?: string;
        body: Record<string, unknown>;
      };
    expect(redactMessageForMember(row("admin", STAFF)).senderName).toBe(TEAM);
    expect(redactMessageForMember(row("admin")).senderName).toBe(TEAM);
    expect(redactMessageForMember(row("assistant", "الدعم الآلي")).senderName).toBe("الدعم الآلي");
    expect(redactMessageForMember(row("user", member.name)).senderName).toBe(member.name);
    // Nothing to change: the same object, so the stream sends one copy to all.
    const own = row("user", member.name);
    expect(redactMessageForMember(own)).toBe(own);
  });
});
