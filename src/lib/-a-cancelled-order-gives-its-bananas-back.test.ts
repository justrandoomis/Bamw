/**
 * @vitest-environment node
 */
/**
 * A cancelled order does not keep the bananas it earned.
 *
 * With consoles earning up to 1,000,000 bananas, an admin cancel that refunds
 * the wallet and leaves the reward would hand out a million bananas for an
 * order nobody paid for. The reversal takes it back once, never more than
 * the member holds, and a second cancel moves nothing.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1([
  `CREATE TABLE users (id TEXT PRIMARY KEY, banana_balance INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE banana_ledger (id TEXT PRIMARY KEY, user_id TEXT, amount INTEGER, type TEXT, direction TEXT,
     balance_before INTEGER, balance_after INTEGER, reference_type TEXT, reference_id TEXT, created_at TEXT)`,
]);
(globalThis as Record<string, unknown>)["__TEST_D1__"] = db;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__TEST_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

let reverse: typeof import("./orders.server").reverseOrderBananaReward;

beforeAll(async () => {
  ({ reverseOrderBananaReward: reverse } = await import("./orders.server"));
});

function balance(id: string): number {
  return Number(
    (db.raw.prepare(`SELECT banana_balance AS b FROM users WHERE id = ?`).get(id) as { b: number }).b,
  );
}

function seed(user: string, order: string, held: number, earned: number) {
  db.raw.prepare(`INSERT INTO users (id, banana_balance) VALUES (?, ?)`).run(user, held);
  db.raw
    .prepare(
      `INSERT INTO banana_ledger (id, user_id, amount, type, direction, reference_type, reference_id)
       VALUES (?, ?, ?, 'reward', 'in', 'order', ?)`,
    )
    .run(`blg_${order}`, user, earned, order);
}

beforeEach(() => {
  db.raw.exec(`DELETE FROM users; DELETE FROM banana_ledger;`);
});

describe("cancelling an order", () => {
  it("takes back the bananas it earned, once", async () => {
    seed("u1", "o1", 1_200_000, 1_000_000);
    expect(await reverse("u1", "o1")).toBe(1_000_000);
    expect(balance("u1")).toBe(200_000);
    expect(await reverse("u1", "o1")).toBe(0);
    expect(balance("u1")).toBe(200_000);
  });

  it("never takes more than the member holds", async () => {
    seed("u2", "o2", 300_000, 1_000_000);
    expect(await reverse("u2", "o2")).toBe(300_000);
    expect(balance("u2")).toBe(0);
  });

  it("moves nothing for an order that earned nothing", async () => {
    db.raw.prepare(`INSERT INTO users (id, banana_balance) VALUES ('u3', 5000)`).run();
    expect(await reverse("u3", "o3")).toBe(0);
    expect(balance("u3")).toBe(5000);
  });
});
