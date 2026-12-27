import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSqliteD1 } from "@/test/sqlite-d1";
import {
  eshopCardCode,
  requestedAmount,
  walletAmountIqd,
  type StaffAdjustment,
} from "./wallet-money";
import { rechargeCredit, usdToIqd } from "./exchange-rate";

const db = createSqliteD1([
  `
  CREATE TABLE users(id TEXT PRIMARY KEY, wallet_balance REAL);
  CREATE TABLE threads(id TEXT PRIMARY KEY, user_id TEXT);
  CREATE TABLE wallet_transactions(
    id TEXT PRIMARY KEY, user_id TEXT, kind TEXT, amount REAL, description TEXT,
    order_id TEXT, created_at TEXT, reference_type TEXT, reference_id TEXT
  );
  INSERT INTO users VALUES('customer', 10000), ('stranger', 0);
  INSERT INTO threads VALUES ('conversation', 'customer'), ('another', 'customer');
`,
]);
const append = vi.fn(async () => undefined);
vi.mock("./env.server", () => ({
  getEnv: () => ({ bananto: db }),
  env: () => undefined,
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("./db.server", async (importOriginal) => {
  const original = await importOriginal<typeof import("./db.server")>();
  return {
    ...original,
    getStoreSettings: async () => ({ usdExchangeRate: 1550 }),
    getThread: async (id: string) => ({ id, userId: "customer", status: "open" }),
    appendMessageOnce: append,
  };
});
const { applyStaffAdjustment } = await import("./wallet-adjustment.server");

beforeEach(() => {
  append.mockClear();
  db.raw.exec(
    "DELETE FROM wallet_transactions; UPDATE users SET wallet_balance=10000 WHERE id='customer'",
  );
});
afterAll(() => db.close());

const credit: StaffAdjustment = {
  userId: "customer",
  threadId: "conversation",
  operationId: "00000000-0011-1234-5678",
  amount: 4.52,
  currency: "USD",
  expectedIqd: 7006,
};
const operator = { id: "admin" };

describe("wallet units", () => {
  it("keeps exact whole dinars at decimal-cent boundaries", () => {
    expect(usdToIqd(4.52, 1550)).toBe(7006);
    expect(walletAmountIqd(4.52, "USD", 1550)).toBe(7006);
    expect(walletAmountIqd(-4.52, "USD", 1550)).toBe(-7006);
    expect(walletAmountIqd(0.01, "USD", 1550)).toBe(15);
    expect(walletAmountIqd(0.001, "USD", 1550)).toBeNull();
    expect(walletAmountIqd(1.5, "IQD", 1550)).toBeNull();
    expect(walletAmountIqd(1, "IQD", 1550)).toBe(1);
    expect(rechargeCredit("eshop_card", 4.52, { usdExchangeRate: 1550 }).credited).toBe(7006);
  });
  it("labels the original request separately from the credited dinars", () => {
    expect(requestedAmount({ method: "rafidain", amount: 25000 })).toBe("25,000 د.ع");
    expect(requestedAmount({ method: "eshop_card", amount: 25 })).toBe("$25.00");
    expect(requestedAmount({ method: "crypto", amount: 25000 })).toBe("25,000 د.ع");
  });
  it("normalizes grouped card codes without accepting arbitrary messages", () => {
    expect(eshopCardCode("test-1234 TEST-1234")).toBe("TEST1234TEST1234");
    expect(eshopCardCode("<bad input>")).toBe("");
    expect(eshopCardCode("TEST")).toBe("");
  });
});

describe("staff credits", () => {
  it("applies an operation once even when the same request is repeated", async () => {
    const first = await applyStaffAdjustment(credit, operator);
    const retry = await applyStaffAdjustment(credit, operator);
    expect(first).toMatchObject({ success: true, duplicate: false, balance: 17006 });
    expect(retry).toMatchObject({ success: true, duplicate: true, balance: 17006 });
    expect(db.raw.prepare("SELECT user_id, amount FROM wallet_transactions").all()).toEqual([
      { user_id: "customer", amount: 7006 },
    ]);
    expect(append).toHaveBeenCalledWith(
      "conversation",
      expect.objectContaining({
        clientMessageId: expect.any(String),
        body: expect.objectContaining({ walletCreditIqd: 7006 }),
      }),
    );
    expect(
      await applyStaffAdjustment({ ...credit, amount: 5, expectedIqd: 7750 }, operator),
    ).toMatchObject({ error: "operation_mismatch" });
    expect(await applyStaffAdjustment({ ...credit, threadId: "another" }, operator)).toMatchObject({
      error: "operation_mismatch",
    });
  });
  it("refuses a different member, a stale quote, a chat debit and an overdraw", async () => {
    const apply = (override: Partial<StaffAdjustment>) =>
      applyStaffAdjustment({ ...credit, ...override }, operator);
    expect(await apply({ userId: "stranger" })).toMatchObject({ error: "wrong_thread" });
    expect(await apply({ threadId: "missing" })).toMatchObject({ error: "user_not_found" });
    expect(await apply({ expectedIqd: 7005 })).toMatchObject({ error: "rate_changed" });
    expect(await apply({ amount: -4.52 })).toMatchObject({ error: "invalid_adjustment" });
    expect(
      await apply({ threadId: undefined, currency: "IQD", amount: -10001, expectedIqd: -10001 }),
    ).toMatchObject({ error: "insufficient_balance" });
    expect(db.raw.prepare("SELECT * FROM wallet_transactions").all()).toHaveLength(0);
    expect(append).not.toHaveBeenCalled();
  });
  it("keeps a successful IQD credit when the chat notification fails", async () => {
    append.mockRejectedValueOnce(new Error("offline"));
    const result = await applyStaffAdjustment(
      { ...credit, amount: 250, expectedIqd: 250, currency: "IQD" },
      operator,
    );
    expect(result).toMatchObject({ success: true, balance: 10250, noticeSent: false });
  });
});
