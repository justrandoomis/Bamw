/** @vitest-environment node */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSqliteD1 } from "@/test/sqlite-d1";
import type { ChatMessage } from "@/lib/types";

const db = createSqliteD1();
const memberId = "usr_buyer";
let admin = false;
vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: db }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("@/lib/session.server", () => ({
  requireUser: async () => ({ id: memberId }),
  requireAdmin: async () => {
    if (!admin) throw new Response("forbidden", { status: 403 });
    return { id: "staff" };
  },
}));
vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: async () => ({ allowed: true }),
}));
vi.mock("@/lib/chat-realtime.server", () => ({ chatRealtime: { broadcast: vi.fn() } }));
vi.mock("@/lib/db.server", async (original) => ({
  ...(await original<typeof import("@/lib/db.server")>()),
  getStoreMeta: async () => ({
    content: { reviewPrompt: { instagram_post_url: "https://www.instagram.com/p/test/" } },
  }),
}));

type Handler = (ctx: { request: Request }) => Promise<Response>;
type Handlers = { GET: Handler; POST: Handler };
let customer: Handlers;
let staff: Handlers;
const post = (route: Handlers, data: Record<string, unknown>) =>
  route.POST({
    request: new Request("https://banan.to/api/test", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  });
const get = (route: Handlers, orderId: string) =>
  route.GET({
    request: new Request(`https://banan.to/api/test?orderId=${orderId}`),
  });
const submission = {
  orderId: "one",
  rating: 4,
  comment: "وصل كلشي مثل ما طلبت",
  mediaUrl: "/api/files/reviews/usr_buyer/photo.webp",
  instagramProofUrl: "/api/files/reviews/usr_buyer/proof.png",
  instagramUsername: "  @my.insta_1  ",
};
const messages = (orderId: string) =>
  db.raw
    .prepare("SELECT doc FROM messages WHERE thread_id = ? ORDER BY rowid")
    .all("chat_" + orderId)
    .map((row) => JSON.parse(String(row.doc)) as ChatMessage);

beforeAll(async () => {
  await (await import("@/lib/d1.server")).ensureSchema();
  await (await import("@/lib/reviews.server")).ensureReviewsSchema();
  await (await import("@/lib/review-reward.server")).ensureReviewRewardSchema();
  customer = (await import("./order-review")).Route.options.server!.handlers as unknown as Handlers;
  staff = (await import("./admin/review-submissions")).Route.options.server!
    .handlers as unknown as Handlers;
});

beforeEach(() => {
  admin = false;
  for (const table of [
    "orders",
    "order_items_snapshot",
    "threads",
    "messages",
    "product_reviews",
    "coupons",
    "review_rewards",
    "review_reward_cooldowns",
  ]) {
    db.raw.exec(`DELETE FROM ${table}`);
  }
  const old = "2025-01-01T00:00:00.000Z";
  for (const id of ["one", "two", "other"]) {
    const userId = id === "other" ? "usr_other" : memberId;
    const thread = {
      id: "chat_" + id,
      userId,
      orderId: id,
      chatType: "ORDER_SUPPORT",
      status: "closed",
      mode: "RESOLVED",
      lastMessageAt: old,
      createdAt: old,
    };
    const order = { id, userId, status: "completed", threadId: thread.id, items: [] };
    db.raw
      .prepare(
        `INSERT INTO orders (id, code, user_id, doc, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'completed', ?, ?)`,
      )
      .run(id, id, userId, JSON.stringify(order), old, old);
    db.raw
      .prepare("INSERT INTO threads (id,user_id,order_id,doc,last_message_at) VALUES (?,?,?,?,?)")
      .run(thread.id, userId, id, JSON.stringify(thread), old);
    for (const [index, product] of ["game", "game", "card"].entries()) {
      db.raw
        .prepare(
          `INSERT INTO order_items_snapshot
        (id, order_id, product_id, title, price_iqd, quantity, created_at)
        VALUES (?, ?, ?, ?, 5000, 1, ?)`,
        )
        .run(id + index, id, product, product, old);
    }
  }
});

describe("moderating a whole order from its conversation", () => {
  it("checks ownership, proof, username and admin access", async () => {
    expect((await post(customer, { ...submission, orderId: "other" })).status).toBe(404);
    expect((await get(customer, "other")).status).toBe(404);
    for (const fields of [
      { instagramUsername: "" },
      { instagramUsername: "bad/name" },
      { instagramProofUrl: "/api/files/reviews/usr_other/proof.png" },
    ]) {
      expect((await post(customer, { ...submission, ...fields })).status).toBe(400);
    }
    expect((await get(staff, "one")).status).toBe(403);
    expect((await post(staff, { action: "approve" })).status).toBe(403);
    expect(messages("one")).toHaveLength(0);
  });

  it("keeps one live group, shows evidence in the right chat and allows corrections", async () => {
    const requests = await Promise.all([post(customer, submission), post(customer, submission)]);
    expect(requests.map((r) => r.status).sort()).toEqual([200, 409]);
    const { groupId, products } = await requests.find((r) => r.ok)!.json();
    expect(products).toBe(2);
    const { pendingReviewThreads } = await import("@/lib/order-review-chat.server");
    expect((await pendingReviewThreads()).map((t) => t.id)).toEqual(["chat_one"]);
    expect(messages("one")).toMatchObject([
      { senderRole: "user", body: { status: "awaiting_admin", reward: null } },
    ]);
    admin = true;
    const { groups } = await (await get(staff, "one")).json();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      groupId,
      instagramUsername: "my.insta_1",
      comment: submission.comment,
      screenshotUrl: submission.mediaUrl,
      instagramProofUrl: submission.instagramProofUrl,
    });
    expect(groups[0].products).toHaveLength(2);
    expect((await (await get(staff, "two")).json()).groups).toEqual([]);
    expect((await post(staff, { action: "approve", orderId: "two", groupId })).status).toBe(404);
    const reason = "الصورة غير واضحة";
    expect((await post(staff, { action: "reject", orderId: "one", groupId, reason })).ok).toBe(
      true,
    );
    expect(await pendingReviewThreads()).toEqual([]);
    expect(messages("one")[1]?.body).toMatchObject({
      status: "rejected",
      rejectionReason: reason,
      reward: null,
    });
    expect((await (await get(customer, "one")).json()).submission).toMatchObject({
      status: "rejected",
      rejectionReason: reason,
      instagramUsername: "my.insta_1",
      mediaUrl: submission.mediaUrl,
    });
    const response = await post(customer, {
      ...submission,
      mediaUrl: "/api/files/reviews/usr_buyer/new.png",
    });
    expect(response.ok).toBe(true);
    const next = await response.json();
    expect(next.groupId).not.toBe(groupId);
    expect((await post(staff, { orderId: "one", groupId, action: "approve" })).ok).toBe(false);
    expect(db.raw.prepare("SELECT * FROM coupons").all()).toHaveLength(0);
    expect(
      (await post(staff, { orderId: "one", groupId: next.groupId, action: "approve" })).ok,
    ).toBe(true);
    expect(
      db.raw
        .prepare(
          "SELECT * FROM product_reviews WHERE status = 'approved' AND rejection_reason IS NULL",
        )
        .all(),
    ).toHaveLength(2);
  });

  it("delivers one private gift and a durable thanks-only approval on the second order", async () => {
    admin = true;
    for (const orderId of ["one", "two"]) {
      const { groupId } = await (await post(customer, { ...submission, orderId })).json();
      const decision = { orderId, groupId, action: "approve" };
      const responses = await Promise.all([post(staff, decision), post(staff, decision)]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await post(customer, { ...submission, orderId })).status).toBe(409);
      const result = await responses.find((r) => r.ok)!.json();
      const state = (await (await get(customer, orderId)).json()).submission;
      expect(state.status).toBe("approved");
      expect(state.reward).toEqual(result.reward);
      const events = messages(orderId);
      expect(events).toHaveLength(2);
      expect(events[1]?.body).toMatchObject({
        orderId,
        groupId,
        status: "approved",
        reward: state.reward,
      });
      expect(events[1]?.body.text).not.toContain("REV-");
      if (orderId === "one") {
        expect(state.reward).toMatchObject({
          code: expect.stringMatching(/^REV-/),
          amountIqd: 1000,
        });
        expect(state.weeklyLimitReached).toBe(false);
      } else {
        expect(result.cooldown.nextEligibleAt).toBeTruthy();
        expect(state.reward).toBeNull();
        expect(state.weeklyLimitReached).toBe(true);
        expect(events[1]?.body.text).toContain("الأسبوع القادم");
      }
    }
    expect(messages("other")).toHaveLength(0);
    expect(db.raw.prepare("SELECT * FROM coupons").all()).toHaveLength(1);
    expect(
      db.raw.prepare("SELECT * FROM product_reviews WHERE status = 'approved'").all(),
    ).toHaveLength(4);
  });
});
