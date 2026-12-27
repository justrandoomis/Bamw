import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, enqueue } = vi.hoisted(() => ({
  create: vi.fn(async (value: Record<string, unknown>) => ({ id: "rrq_test", ...value })),
  enqueue: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
}));
vi.mock("@/lib/db.server", () => ({ createRechargeRequest: create }));
vi.mock("@/lib/session.server", () => ({ requireUser: async () => ({ id: "usr_test" }) }));
vi.mock("@/lib/rate-limit.server", () => ({ consumeRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/notification-outbox.server", () => ({ enqueueNotification: enqueue }));
vi.mock("@/lib/binance-pay/config.server", () => ({}));
vi.mock("@/lib/binance-pay/service.server", () => ({}));
vi.mock("@/lib/exchange-rate.server", () => ({}));
vi.mock("@/lib/http.server", () => ({
  guard: (fn: () => unknown) => fn(),
  body: (req: Request) => req.json(),
  json: (value: unknown, init?: ResponseInit) => Response.json(value, init),
}));

const { Route } = await import("./wallet");
const post = (
  Route as unknown as {
    server: { handlers: { POST: (ctx: { request: Request }) => Promise<Response> } };
  }
).server.handlers.POST;

function submit(input: Record<string, unknown>) {
  return post({
    request: new Request("https://example.invalid/api/wallet", {
      method: "POST",
      body: JSON.stringify({ action: "recharge", ...input }),
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("wallet top-up requests", () => {
  it("saves a normalized eShop code and queues a review button without the redeemable value", async () => {
    const response = await submit({
      method: "eshop_card",
      amount: 20,
      eshopCode: "test-1234 test-1234",
    });
    expect(response.status).toBe(200);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ eshopCode: "TEST1234TEST1234" }));
    const queued = enqueue.mock.calls[0]?.[0];
    expect(queued).toMatchObject({
      type: "telegram_admin_wallet_topup",
      payload: { requestId: "rrq_test", hasEshopCode: true, amount: 20, method: "eshop_card" },
    });
    expect(JSON.stringify(queued)).not.toContain("TEST1234TEST1234");
  });

  it("accepts an owned proof image instead of a code", async () => {
    const proofUrl = "/api/files/wallets/usr_test/card.webp";
    expect((await submit({ method: "eshop_card", amount: 25, proofUrl })).status).toBe(200);
    expect(enqueue.mock.calls[0]?.[0]?.payload).toMatchObject({ hasEshopCode: false, proofUrl });
  });

  it.each([
    { method: "eshop_card", amount: 20 },
    { method: "eshop_card", amount: 20, eshopCode: "1234" },
    { method: "crypto", amount: 10000 },
    { method: "crypto", amount: 0.001 },
    { method: "rafidain", amount: 0.5 },
    { method: "zain_cash", amount: 25000, proofUrl: "/api/files/wallets/usr_other/card.png" },
  ])("rejects invalid amounts and proofs before creating a request ($method)", async (input) => {
    expect((await submit(input)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
});
