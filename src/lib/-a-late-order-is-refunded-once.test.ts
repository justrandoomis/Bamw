/**
 * @vitest-environment node
 */
/**
 * The 24-hour guarantee: the clock is fair, and the money moves once.
 *
 * Run against real SQLite, because every promise here is kept by a statement —
 * the claim, the chain of `changes() = 1`, the unique ledger reference — and a
 * hand-written fake would only agree with itself.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

import { DELIVERY_GUARANTEE_MS, guaranteeClock, type GuaranteeSlot } from "./delivery-guarantee";
import type { Order } from "./types";

const HOUR = 3_600_000;
const PAID = Date.parse("2026-12-20T08:00:00.000Z");
const at = (hours: number) => new Date(PAID + hours * HOUR).toISOString();

const sent = vi.hoisted(() => ({ admin: [] as string[], member: [] as string[] }));
vi.mock("./telegram-notifications.server", () => ({
  getUserTelegramChatId: async () => undefined,
  sendAdminNotification: async (_kind: string, text: string) => {
    sent.admin.push(text);
    return { ok: true };
  },
}));
vi.mock("./member-notify.server", () => ({
  notifyMember: async (event: { type: string }) => {
    sent.member.push(event.type);
    return "sent";
  },
}));

const db: FakeD1 = createSqliteD1([
  `CREATE TABLE store_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, wallet_balance REAL NOT NULL DEFAULT 0,
     banana_balance INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE orders (id TEXT PRIMARY KEY, code TEXT, user_id TEXT, doc TEXT NOT NULL, status TEXT,
     payment_status TEXT, total REAL, created_at TEXT, updated_at TEXT, cancelled_at TEXT,
     idempotency_key TEXT, checkout_session_id TEXT, payment_reference TEXT, source TEXT, created_by TEXT)`,
  `CREATE TABLE wallet_transactions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL,
     amount REAL NOT NULL, description TEXT, order_id TEXT, created_at TEXT NOT NULL,
     reference_type TEXT, reference_id TEXT)`,
  `CREATE UNIQUE INDEX wallet_transactions_ref_idx ON wallet_transactions (reference_type, reference_id)
     WHERE reference_type IS NOT NULL AND reference_id IS NOT NULL`,
  `CREATE TABLE order_delivery_items (id TEXT PRIMARY KEY, order_id TEXT, order_item_id TEXT, status TEXT,
     sent_at TEXT, proof_received_at TEXT, otp_sent_at TEXT, completed_at TEXT, archived_at TEXT)`,
  `CREATE TABLE banana_ledger (id TEXT PRIMARY KEY, user_id TEXT, amount INTEGER, type TEXT, direction TEXT,
     balance_before INTEGER, balance_after INTEGER, reference_type TEXT, reference_id TEXT, created_at TEXT)`,
  `CREATE TABLE order_queue (id TEXT, order_id TEXT, status TEXT, updated_at TEXT)`,
  `CREATE TABLE order_status_history (id TEXT PRIMARY KEY, order_id TEXT, old_status TEXT, new_status TEXT,
     changed_by TEXT, note TEXT, created_at TEXT)`,
  `CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, body TEXT, type TEXT,
     reference_id TEXT, is_read INTEGER, created_at TEXT)`,
  `CREATE TABLE audit_logs (id TEXT PRIMARY KEY, user_id TEXT, action TEXT, entity_type TEXT, entity_id TEXT,
     old_value TEXT, new_value TEXT, details TEXT, created_at TEXT)`,
]);
(globalThis as Record<string, unknown>)["__TEST_D1__"] = db;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__TEST_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("./d1.server", async () => ({
  ...(await vi.importActual<typeof import("./d1.server")>("./d1.server")),
  ensureSchema: async () => {},
  ensureUsersSchema: async () => {},
  d1Ready: async () => true,
}));
vi.mock("./referral/rewards.server", () => ({
  reverseRewardsForOrder: async () => ({ reversed: 0, debitedIqd: 0 }),
}));

let guarantee: typeof import("./delivery-guarantee.server");
let store: typeof import("./db.server");

beforeAll(async () => {
  guarantee = await import("./delivery-guarantee.server");
  store = await import("./db.server");
});

function order(id: string, extra: Partial<Order> = {}): Order {
  return {
    id,
    code: `BN-${id}`,
    userId: "member",
    userName: "Member",
    items: [
      {
        id: `${id}-1`,
        productId: "p1",
        title: "Game",
        kind: "account",
        quantity: 1,
        unitPrice: 9000,
      },
    ],
    total: 9000,
    currency: "IQD",
    status: "processing",
    paymentStatus: "paid",
    needsAddress: false,
    threadId: "",
    createdAt: at(0),
    updatedAt: at(0),
    events: [],
    paymentReference: `pay-${id}`,
    ...extra,
  } as Order;
}

function seed(value: Order, slot: Partial<Record<string, string>> = {}) {
  db.raw
    .prepare(
      `INSERT INTO orders (id, code, user_id, doc, status, payment_status, total, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      value.id,
      value.code,
      value.userId,
      JSON.stringify(value),
      value.status,
      value.paymentStatus,
      value.total,
      value.createdAt,
      value.updatedAt,
    );
  db.raw
    .prepare(
      `INSERT INTO wallet_transactions (id, user_id, kind, amount, order_id, created_at)
       VALUES (?, ?, 'payment', ?, ?, ?)`,
    )
    .run(`pay-${value.id}`, value.userId, -value.total, value.id, value.createdAt);
  db.raw
    .prepare(
      `INSERT INTO order_delivery_items (id, order_id, order_item_id, status, sent_at, proof_received_at, otp_sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `slot-${value.id}`,
      value.id,
      `${value.id}-1`,
      slot["status"] ?? "draft",
      slot["sent"] ?? null,
      slot["proof"] ?? null,
      slot["otp"] ?? null,
    );
}

const one = <T>(sql: string, ...binds: string[]) => db.raw.prepare(sql).get(...binds) as T;
const balance = () =>
  one<{ b: number }>(`SELECT wallet_balance AS b FROM users WHERE id='member'`).b;
const refunds = (id: string) =>
  one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM wallet_transactions WHERE kind='order_refund' AND order_id=?`,
    id,
  ).n;
const choose = (id: string, choice: "cancel" | "keep", hours = 25, userId = "member") =>
  guarantee.chooseGuarantee({ orderId: id, userId, choice, now: PAID + hours * HOUR });
const viewOf = async (id: string, hours: number) =>
  (await guarantee.guaranteesFor([(await store.getOrder(id))!], PAID + hours * HOUR))[id];

beforeEach(async () => {
  db.raw.exec(
    "CREATE TABLE IF NOT EXISTS order_preparation_starts(order_id TEXT PRIMARY KEY,started_at TEXT NOT NULL,staff_id TEXT NOT NULL); DELETE FROM order_preparation_starts;",
  );
  sent.admin.length = 0;
  sent.member.length = 0;
  db.raw.exec(`DELETE FROM users; DELETE FROM orders; DELETE FROM wallet_transactions;
    DELETE FROM order_delivery_items; DELETE FROM banana_ledger; DELETE FROM store_kv;
    DELETE FROM notifications; DELETE FROM order_status_history;
    DROP TABLE IF EXISTS delivery_guarantees;`);
  db.raw.exec(`CREATE TABLE delivery_guarantees (order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    late_at TEXT, warned_at TEXT, notified_at TEXT, choice TEXT, refunded_iqd REAL, refund_tx_id TEXT,
    decided_at TEXT, settled_at TEXT, created_at TEXT NOT NULL)`);
  db.raw.exec(
    `INSERT INTO users (id, name, wallet_balance, banana_balance) VALUES ('member','Member',1000,0)`,
  );
  db.raw
    .prepare(`INSERT INTO store_kv VALUES ('delivery_guarantee_periods', ?, '')`)
    .run(JSON.stringify([{ from: at(-1000), to: null }]));
  db.raw.prepare("INSERT INTO store_kv VALUES ('preparation_clock_from',?, '')").run(at(1000));
});

describe("the clock", () => {
  const clock = (slots: GuaranteeSlot[], hours: number) =>
    guaranteeClock({ startedAt: at(0), slots, now: PAID + hours * HOUR });

  it("runs from the payment, and is late at exactly 24 hours", () => {
    expect(clock([{ status: "draft" }], 23).remainingMs).toBe(HOUR);
    expect(clock([{ status: "draft" }], 23).lateAt).toBeNull();
    expect(clock([{ status: "draft" }], 24).lateAt).toBe(PAID + DELIVERY_GUARANTEE_MS);
    expect(clock([], 30).lateAt).toBe(PAID + DELIVERY_GUARANTEE_MS);
  });

  it("does not pause while the customer owes sign-in proof", () => {
    const waiting = [{ status: "sent", sentAt: at(2) }];
    expect(clock(waiting, 90)).toMatchObject({
      phase: "running",
      lateAt: PAID + 24 * HOUR,
      remainingMs: 0,
    });
  });

  it("does not reset the deadline on proof receipt", () => {
    const owed = [{ status: "proof_received", sentAt: at(2), proofReceivedAt: at(50) }];
    expect(clock(owed, 60).remainingMs).toBe(0);
    expect(clock(owed, 73).lateAt).toBe(PAID + 24 * HOUR);
  });

  it("does not stop for one account while another is not prepared", () => {
    const slots = [{ status: "sent", sentAt: at(1) }, { status: "draft" }];
    expect(clock(slots, 25).lateAt).toBe(PAID + DELIVERY_GUARANTEE_MS);
  });

  it("is kept by a delivery inside the day, and not excused by one after it", () => {
    const done = (hours: number) => [
      { status: "otp_sent", sentAt: at(hours), otpSentAt: at(hours) },
    ];
    expect(clock(done(24), 400).lateAt).toBeNull();
    expect(clock(done(23), 400)).toMatchObject({ phase: "delivered", lateAt: null });
    expect(clock(done(30), 31).lateAt).toBe(PAID + DELIVERY_GUARANTEE_MS);
  });
});

describe("the customer's choice", () => {
  it("uses the recorded manual completion time when there was no OTP", async () => {
    seed(order("manual"), { status: "completed" });
    db.raw
      .prepare("UPDATE order_delivery_items SET completed_at=? WHERE order_id='manual'")
      .run(at(25));
    expect((await viewOf("manual", 26))?.choices).toEqual(["keep"]);
    expect((await choose("manual", "cancel", 26)).ok).toBe(false);
    expect((await choose("manual", "keep", 26)).ok).toBe(true);
    expect(refunds("manual")).toBe(1);
  });
  it("waits for preparation, keeps the first staff start and locks early claims", async () => {
    db.raw.prepare("UPDATE store_kv SET value=? WHERE key='preparation_clock_from'").run(at(-1));
    seed(order("new"));
    expect((await viewOf("new", 40))?.state).toBe("waiting");
    expect((await choose("new", "cancel", 40)).ok).toBe(false);
    db.raw.prepare("INSERT INTO order_preparation_starts VALUES ('new',?,'original')").run(at(36));
    await guarantee.beginPreparation("new", "other");
    expect((await viewOf("new", 40))?.remainingMs).toBe(20 * HOUR);
    expect((await choose("new", "keep", 59.99)).ok).toBe(false);
    expect((await choose("new", "keep", 60)).ok).toBe(true);
    expect(refunds("new")).toBe(1);
  });

  it("starts at the debit, not the order draft, and rejects ambiguous payments", async () => {
    seed(order("a"));
    db.raw.prepare("UPDATE wallet_transactions SET created_at=? WHERE order_id='a'").run(at(5));
    expect((await viewOf("a", 25))?.remainingMs).toBe(4 * HOUR);
    expect((await choose("a", "keep", 25)).ok).toBe(false);
    db.raw
      .prepare(
        "INSERT INTO wallet_transactions(id,user_id,kind,amount,order_id,created_at) SELECT 'extra',user_id,kind,amount,order_id,created_at FROM wallet_transactions WHERE order_id='a'",
      )
      .run();
    expect((await choose("a", "keep", 30)).ok).toBe(false);
    expect(balance()).toBe(1000);
  });

  it("is refused before the 24 hours are over, and moves nothing", async () => {
    seed(order("a"));
    expect(await choose("a", "cancel", 23.9)).toMatchObject({ ok: false, code: "not_available" });
    expect(balance()).toBe(1000);
  });

  it("cancels with the full amount back, and takes the order out of the queue", async () => {
    seed(order("a"));
    expect((await viewOf("a", 25))?.choices).toEqual(["cancel", "keep"]);
    expect(await choose("a", "cancel")).toMatchObject({
      ok: true,
      view: { state: "refunded_cancelled" },
    });
    expect(balance()).toBe(10_000);
    expect(await store.getOrder("a")).toMatchObject({
      status: "cancelled",
      refundedAmount: 9000,
      guarantee: { choice: "cancel" },
    });
    expect(one(`SELECT status, payment_status FROM orders WHERE id='a'`)).toEqual({
      status: "cancelled",
      payment_status: "rejected",
    });
    expect(sent.admin).toHaveLength(1);
  });

  it("keeps the order alive and gives the money back when kept for free", async () => {
    seed(order("a"));
    expect(await choose("a", "keep")).toMatchObject({ ok: true, view: { state: "refunded_kept" } });
    expect(balance()).toBe(10_000);
    expect((await store.getOrder("a"))?.status).toBe("processing");
  });

  it("rolls back a refund on audit failure and records one audit after concurrent retries", async () => {
    seed(order("audit"));
    db.raw.exec("CREATE TEMP TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'audit failed'); END");
    try {
      await expect(choose("audit", "cancel")).rejects.toThrow();
      expect(balance()).toBe(1000);
      expect(refunds("audit")).toBe(0);
      expect((await viewOf("audit", 25))?.state).toBe("late");
    } finally {
      db.raw.exec("DROP TRIGGER fail_audit");
    }
    await Promise.all([choose("audit", "cancel"), choose("audit", "cancel")]);
    expect(refunds("audit")).toBe(1);
    expect(one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs a JOIN wallet_transactions w ON w.id=json_extract(a.details,'$.refundTxId') WHERE a.entity_id='audit' AND a.action='delivery_guarantee'").n).toBe(1);
  });

  it("rolls back the entire refund when the final order write fails", async () => {
    seed(order("rollback"));
    db.raw.exec(
      "CREATE TEMP TRIGGER fail_order BEFORE UPDATE ON orders WHEN OLD.id='rollback' BEGIN SELECT RAISE(ABORT,'write failed'); END",
    );
    try {
      await expect(choose("rollback", "keep")).rejects.toThrow();
      expect(balance()).toBe(1000);
      expect(refunds("rollback")).toBe(0);
      expect((await viewOf("rollback", 25))?.state).toBe("late");
    } finally {
      db.raw.exec("DROP TRIGGER fail_order");
    }
    expect((await choose("rollback", "keep")).ok).toBe(true);
    expect(refunds("rollback")).toBe(1);
    expect(sent.member).toEqual(["order_refunded"]);
  });

  it("pays once, whatever is pressed and however often", async () => {
    seed(order("a"));
    const answers = await Promise.all([
      choose("a", "cancel"),
      choose("a", "keep"),
      choose("a", "cancel"),
      choose("a", "keep"),
    ]);
    expect(answers.some((answer) => answer.ok)).toBe(true);
    expect(refunds("a")).toBe(1);
    expect(balance()).toBe(10_000);
    const repeat = await choose("a", "cancel");
    const other = await choose("a", "keep");
    expect([repeat.ok, other.ok].filter(Boolean)).toHaveLength(1);
    expect(balance()).toBe(10_000);
    expect(sent.admin).toHaveLength(1);
  });

  it("pays nothing when an admin already refunded the order", async () => {
    seed(order("a"));
    db.raw
      .exec(`INSERT INTO wallet_transactions (id, user_id, kind, amount, order_id, created_at, reference_type, reference_id)
      VALUES ('r','member','order_refund',9000,'a','','order_refund','a')`);
    expect((await choose("a", "keep")).ok).toBe(false);
    expect(balance()).toBe(1000);
    expect(refunds("a")).toBe(1);
  });

  it("serializes conflicting choices made together", async () => {
    seed(order("a"));
    const results = await Promise.all([choose("a", "cancel"), choose("a", "keep")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(refunds("a")).toBe(1);
    expect(balance()).toBe(1000 + order("a").total);
  });

  it("does not repay a legacy refund recorded by order code", async () => {
    const value = order("a");
    seed(value);
    db.raw
      .prepare(
        `INSERT INTO wallet_transactions (id,user_id,kind,amount,order_id,created_at)
      VALUES ('legacy','member','refund',9000,?,'')`,
      )
      .run(value.code);
    expect((await choose("a", "keep")).ok).toBe(false);
    expect(balance()).toBe(1000);
    expect(refunds("a")).toBe(0);
  });

  it("belongs to the member who paid", async () => {
    seed(order("a"));
    expect(await choose("a", "cancel", 25, "somebody")).toMatchObject({ code: "not_found" });
    expect(refunds("a")).toBe(0);
  });

  it("cannot cancel an order that was delivered late, but can still make it free", async () => {
    seed(order("a", { status: "awaiting_customer_confirmation", lastOtpSentAt: at(26) }), {
      status: "otp_sent",
      sent: at(26),
      otp: at(26),
    });
    expect((await viewOf("a", 27))?.choices).toEqual(["keep"]);
    expect((await choose("a", "cancel", 27)).ok).toBe(false);
    expect((await choose("a", "keep", 27)).ok).toBe(true);
    expect(balance()).toBe(10_000);
  });

  it("takes back the bananas the order earned", async () => {
    seed(order("a"));
    db.raw.exec(`UPDATE users SET banana_balance = 5000;
      INSERT INTO banana_ledger (id, user_id, amount, type, reference_id) VALUES ('b','member',4000,'reward','a')`);
    await choose("a", "keep");
    expect(one<{ b: number }>(`SELECT banana_balance AS b FROM users`).b).toBe(1000);
  });

  it("covers only orders placed while the promise was on, and only digital wallet ones", async () => {
    seed(order("old", { createdAt: at(-2000) }));
    seed(order("ship", { needsAddress: true }));
    seed(
      order("pre", { items: [{ ...order("x").items[0]!, kind: "preorder" }] } as Partial<Order>),
    );
    seed(order("hand", { paymentReference: undefined } as Partial<Order>));
    for (const id of ["old", "ship", "pre", "hand"]) {
      expect(await viewOf(id, 30), id).toBeUndefined();
      expect((await choose(id, "cancel", 30)).ok, id).toBe(false);
    }
    expect(balance()).toBe(1000);
  });
});

describe("a save that read the order before the refund", () => {
  it("cannot bring a cancelled order back", async () => {
    seed(order("a"));
    const stale = (await store.getOrder("a"))!;
    await choose("a", "cancel");
    await expect(store.saveOrder({ ...stale, status: "delivering" })).rejects.toThrow(
      "order_already_cancelled",
    );
    expect((await store.getOrder("a"))?.status).toBe("cancelled");
  });

  it("cannot forget that a kept order was refunded", async () => {
    seed(order("a"));
    const stale = (await store.getOrder("a"))!;
    await choose("a", "keep");
    await store.saveOrder({ ...stale, status: "delivering" });
    expect(await store.getOrder("a")).toMatchObject({
      status: "delivering",
      refundedAmount: 9000,
      guarantee: { choice: "keep" },
    });
  });
});

describe("the sweep", () => {
  it("warns the staff once, then tells the customer once", async () => {
    seed(order("a"));
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 10 * HOUR)).toMatchObject({
      warned: 0,
      late: 0,
    });
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 21 * HOUR)).toMatchObject({
      warned: 1,
      late: 0,
    });
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 22 * HOUR)).toMatchObject({
      warned: 0,
      late: 0,
    });
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 24.1 * HOUR)).toMatchObject({
      warned: 0,
      late: 1,
    });
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 25 * HOUR)).toMatchObject({
      warned: 0,
      late: 0,
    });
    expect(sent.member).toEqual(["delivery_overdue"]);
    expect(sent.admin).toHaveLength(2);
    expect(balance()).toBe(1000);
  });

  it("finishes a refund whose follow-ups were cut short, without paying again", async () => {
    seed(order("a"));
    await choose("a", "keep");
    db.raw.exec(`UPDATE delivery_guarantees SET settled_at = NULL`);
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 26 * HOUR)).toMatchObject({ resumed: 1 });
    expect(await guarantee.sweepDeliveryGuarantees(PAID + 27 * HOUR)).toMatchObject({ resumed: 0 });
    expect(balance()).toBe(10_000);
  });
});

describe("the admin's switch", () => {
  it("keeps the promises already made", async () => {
    seed(order("before"));
    seed(order("after", { createdAt: at(3) }));
    await guarantee.setGuaranteeOn(false, PAID + 2 * HOUR);
    expect((await viewOf("before", 30))?.state).toBe("late");
    expect(await viewOf("after", 30)).toBeUndefined();
    expect((await guarantee.guaranteeSummary(PAID + 30 * HOUR)).on).toBe(false);
  });
});

it("can read the preparation clock before fulfillment initializes its slot table", async () => {
  db.raw.prepare("UPDATE store_kv SET value=? WHERE key='preparation_clock_from'").run(at(-1));
  seed(order("fresh"));
  db.raw.exec("ALTER TABLE order_delivery_items RENAME TO saved_slots");
  try {
    expect((await viewOf("fresh", 25))?.state).toBe("waiting");
    expect((await choose("fresh","keep",25)).ok).toBe(false);
    expect(balance()).toBe(1000);
  } finally {
    db.raw.exec("DROP TABLE IF EXISTS order_delivery_items; ALTER TABLE saved_slots RENAME TO order_delivery_items");
  }
});
