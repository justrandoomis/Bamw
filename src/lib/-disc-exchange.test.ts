import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSqliteD1 } from "@/test/sqlite-d1";
import { offlineExchangeGame, tradePausedFor, tradeReply } from "./disc-exchange";
import type { Product } from "./types";

const db = createSqliteD1();
const member = { id: "usr_abc123", name: "Test shopper", email: "shopper@example.test" };
const offline = {
  id: "game_1",
  title: "Fox",
  kind: "game",
  categoryId: "games",
  status: "active",
  price: 15000,
  stock: 4,
  options: [{ id: "offline_account" }],
} as Product;
const content = { discTrade: { accepting_requests: true, photos_required: false, enabled: true } };
vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: db }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("@/lib/session.server", () => ({
  requireUser: async () => member,
  requireAdmin: async () => ({ email: "admin@example.test" }),
}));
vi.mock("@/lib/db.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db.server")>()),
  getStore: async () => ({ products: [offline] }),
  getStoreMeta: async () => ({ content }),
}));
vi.mock("@/lib/game-catalog.server", () => ({
  listTradeRules: async () => [
    {
      id: "r1",
      category: "box_presence",
      key: "no_box",
      label_ar: "بدون علبة",
      percent: -10,
      active: 1,
    },
    { id: "r2", category: "box_condition", key: "good", label_ar: "جيدة", percent: 0, active: 1 },
  ],
  backfillCanonicalIds: async () => undefined,
  getGame: async () => ({
    game_id: "disc_1",
    title: "Wolf",
    trade_enabled: 1,
    trade_value_iqd: 10_000,
  }),
}));
vi.mock("@/lib/member-notify.server", () => ({ notifyMember: vi.fn() }));
vi.mock("@/lib/notification-outbox.server", () => ({ enqueueNotification: vi.fn() }));

type Handler = (ctx: { request: Request }) => Promise<Response>;
let handlers: { POST: Handler; GET: Handler };
beforeAll(async () => {
  const { ensureSchema } = await import("./d1.server");
  await ensureSchema();
  const { Route } = await import("@/routes/api/disc-trade");
  handlers = (Route.options.server as { handlers: unknown }).handlers as typeof handlers;
});
beforeEach(() => {
  content.discTrade.accepting_requests = true;
  content.discTrade.photos_required = false;
  db.raw.exec("DELETE FROM disc_trades; DELETE FROM wallet_transactions; DELETE FROM users");
  db.raw
    .prepare("INSERT INTO users (id, name, email, created_at,wallet_balance) VALUES (?,?,?,?,0)")
    .run(member.id, member.name, member.email, new Date().toISOString());
});
afterAll(() => db.close());

const endpoint = "https://banan.to/api/disc-trade";
async function post(data: Record<string, unknown>) {
  const res = await handlers.POST({
    request: new Request(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    }),
  });
  const payload = (await res.json()) as { id: string; error?: string };
  return { status: res.status, payload };
}
const request = (payout = "offline_game") => ({
  accepted: true,
  game_name: "Wolf",
  game_id: "disc_1",
  offline_game_id: offline.id,
  payout_type: payout,
  selections: { payout_method: payout, box_presence: "no_box", offline_game_title: "spoofed" },
});
const admin = (id: string, status: string, more = {}) =>
  post({ trade_id: id, action: "admin_update", status, ...more });
const balance = () =>
  db.raw.prepare("SELECT wallet_balance FROM users WHERE id=?").get(member.id)?.wallet_balance;
const row = (id: string) => db.raw.prepare("SELECT * FROM disc_trades WHERE id=?").get(id);

async function inspect(method: string) {
  const submitted = await post(request(method));
  expect(submitted.status).toBe(200);
  const id = submitted.payload.id;
  expect(row(id)?.status).toBe("priced");
  expect(
    (await admin(id, "awaiting_customer_approval", { approved_iqd: 8500, public_reply: "ready" }))
      .status,
  ).toBe(200);
  expect((await admin(id, "customer_approved")).status).toBe(400);
  expect((await post({ action: "accept", trade_id: id, expected_at: "stale" })).status).toBe(409);
  expect((await post({ action: "accept", trade_id: id, payout_type: "cash" })).status).toBe(200);
  expect(row(id)?.payout_type).toBe(method);
  expect((await admin(id, "awaiting_receipt", { approved_iqd: 200 })).status).toBe(409);
  expect(row(id)?.approved_iqd).toBe(8500);
  expect((await admin(id, "awaiting_receipt")).status).toBe(200);
  expect((await admin(id, "inspecting")).status).toBe(200);
  return id;
}

describe("disc exchange", () => {
  it("keeps old documents closed until a deliberate save", async () => {
    expect(tradePausedFor({ enabled: true })).toBe(true);
    content.discTrade.accepting_requests = false;
    expect((await post(request())).status).toBe(503);
  });
  it("rejects invented payout, missing conditions, unavailable games and unowned photos", async () => {
    expect(offlineExchangeGame({ ...offline, isHidden: true })).toBeNull();
    expect(offlineExchangeGame({ ...offline, options: [{ id: "online_account" }] })).toBeNull();
    expect(offlineExchangeGame({ ...offline, stock: 0 })).toBeNull();
    expect((await post(request("cash"))).status).toBe(400);
    expect(
      (await post({ ...request(), selections: { payout_method: "offline_game" } })).status,
    ).toBe(400);
    expect((await post({ ...request(), offline_game_id: "bad" })).status).toBe(400);
    content.discTrade.photos_required = true;
    expect((await post(request())).status).toBe(400);
    expect(
      (await post({ ...request(), images: [{ url: "/api/files/uploads/usr_other/p.png" }] }))
        .status,
    ).toBe(400);
    expect(
      (await post({ ...request(), images: [{ url: "/api/files/uploads/usr_abc123/p.png" }] }))
        .status,
    ).toBe(200);
  });
  it("records offline delivery without minting credit, even if service was later paused", async () => {
    const id = await inspect("offline_game");
    content.discTrade.accepting_requests = false;
    expect((await admin(id, "completed")).status).toBe(400);
    expect(row(id)?.status).toBe("inspecting");
    expect((await admin(id, "completed", { delivery_confirmed: true })).status).toBe(200);
    expect(row(id)).toMatchObject({
      status: "completed",
      payout_credited: 1,
      payout_type: "offline_game",
      payout_amount_credited: 0,
    });
    expect(balance()).toBe(0);
    expect((await admin(id, "completed", { delivery_confirmed: true })).status).not.toBe(200);
    db.raw.prepare("UPDATE disc_trades SET admin_notes='private' WHERE id=?").run(id);
    const res = await handlers.GET({ request: new Request(endpoint) });
    const payload = (await res.json()) as { items: unknown[] };
    expect(payload.items[0]).toMatchObject({
      exchangeGame: { id: "game_1", title: "Fox" },
      publicReply: "ready",
    });
    expect(JSON.stringify(payload)).not.toContain("private");
    expect(JSON.stringify(payload)).not.toContain("spoofed");
    expect(tradeReply('[{"note":"staff-only"}]')).toBe("");
  });
  it("pays exactly once under competing completion requests", async () => {
    const id = await inspect("store_credit");
    const results = await Promise.all([admin(id, "completed"), admin(id, "completed")]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(balance()).toBe(8500);
    expect(db.raw.prepare("SELECT * FROM wallet_transactions").all()).toHaveLength(1);
  });
  it("leaves the trade inspectable if the wallet transaction fails", async () => {
    const id = await inspect("store_credit");
    db.raw.exec(
      "CREATE TRIGGER fail_tx BEFORE INSERT ON wallet_transactions BEGIN SELECT RAISE(ABORT,'test'); END;",
    );
    try {
      expect((await admin(id, "completed")).status).not.toBe(200);
      expect(row(id)?.status).toBe("inspecting");
      expect(balance()).toBe(0);
    } finally {
      db.raw.exec("DROP TRIGGER fail_tx");
    }
  });
});
