/**
 * @vitest-environment node
 */
/**
 * Signing in with a code sent to WhatsApp by otpiq, through the real /api/otp
 * handler, the real limiter and a real SQLite database. Only otpiq itself is
 * played by the test.
 *
 * Beside it, three faults that kept members out: recovery by membership
 * number, Google started from www.banan.to, and a wrong password answered
 * with «sign in to continue».
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
const VARS: Record<string, string> = {
  SESSION_SECRET: "test-session-secret-0123456789abcdef",
  OTPIQ_API_KEY: "sk_test_not_a_real_key",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
};

vi.mock("@/lib/env.server", () => ({
  env: (name: string) => VARS[name],
  getEnv: () => ({ bananto: db, ...VARS }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("@/lib/referral/service.server", () => ({
  bindAttributionToUser: vi.fn(async () => undefined),
}));
const ownerAlert = vi.fn(async (_params: { errorCode?: string }) => undefined);
vi.mock("@/lib/telegram-notifications.server", () => ({ notifyAdminOtpChannelDown: ownerAlert }));

const { Route: OtpRoute } = await import("./otp");
const { Route: OAuthRoute } = await import("./oauth.$provider");
const { createUser, updateUser } = await import("@/lib/db.server");
const { api } = await import("@/lib/api");

type Handler = (ctx: { request: Request; params?: unknown }) => Promise<Response>;
const otp = OtpRoute.options.server!.handlers as unknown as { POST: Handler };
const oauth = OAuthRoute.options.server!.handlers as unknown as { GET: Handler };

const post = async (payload: Record<string, unknown>, ip = "203.0.113.7") => {
  const res = await otp.POST({
    request: new Request("https://banan.to/api/otp", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify(payload),
    }),
  });
  return { res, data: (await res.json()) as Record<string, any> };
};

let calls: { url: string; auth: string | null; body: Record<string, string> }[] = [];
let answer: () => Response;

const member = (phone: string) =>
  createUser({
    name: "Ali",
    email: `${phone.slice(1)}@phone.banana.local`,
    phone,
    phoneVerifiedAt: new Date().toISOString(),
    password: "password-123",
  });

beforeAll(async () => {
  await member("+9647701234567");
  await member("+9647701234568");
  await member("+9647701234569");
});

beforeEach(() => {
  calls = [];
  ownerAlert.mockClear();
  answer = () => Response.json({ message: "SMS task created successfully", smsId: "sms-1" });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    calls.push({
      url: String(url),
      auth: new Headers(init?.headers).get("authorization"),
      body: JSON.parse(String(init?.body)),
    });
    return answer();
  });
});
afterEach(() => vi.restoreAllMocks());

describe("a WhatsApp code", () => {
  it("is sent by otpiq, signs the member in, and works once", async () => {
    const phone = "+9647701234567";
    const sent = await post({ action: "send", purpose: "login", channel: "whatsapp", phone });
    expect(sent.res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.otpiq.com/api/sms");
    expect(calls[0]!.auth).toBe(`Bearer ${VARS["OTPIQ_API_KEY"]}`);
    expect(calls[0]!.body).toEqual({
      phoneNumber: "9647701234567",
      smsType: "verification",
      verificationCode: expect.stringMatching(/^\d{6}$/),
      provider: "whatsapp",
    });

    const code = calls[0]!.body["verificationCode"];
    const entered = await post({ action: "verify", purpose: "login", phone, code });
    expect(entered.res.status).toBe(200);
    expect(entered.data["user"].phone).toBe(phone);
    expect(entered.res.headers.get("set-cookie")).toContain("banana_session=");

    const again = await post({ action: "verify", purpose: "login", phone, code });
    expect(again.res.status).toBe(400);
    expect(again.res.headers.get("set-cookie")).toBeNull();
  });

  it("is not paid for when no account has the number", async () => {
    const { res } = await post({
      action: "send",
      purpose: "login",
      channel: "whatsapp",
      phone: "+9647709999999",
    });
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("that otpiq has no credit for points to Telegram and tells the owner why", async () => {
    answer = () =>
      Response.json({ error: "Insufficient credit", yourCredit: 0, requiredCredit: 80 }, { status: 400 });
    const { res, data } = await post({
      action: "send",
      purpose: "login",
      channel: "whatsapp",
      phone: "+9647701234568",
    });
    expect(res.status).toBe(400);
    expect(data["fallbackChannel"]).toBe("telegram");
    expect(JSON.stringify(data)).not.toContain(VARS["OTPIQ_API_KEY"]);
    await vi.waitFor(() => expect(ownerAlert).toHaveBeenCalled());
    expect(ownerAlert.mock.calls[0]![0].errorCode).toBe("OTPIQ_NO_CREDIT");
  });

  it("stops at five an hour for one number, whatever address asks", async () => {
    answer = () => Response.json({ message: "down" }, { status: 500 });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const { res } = await post(
        { action: "send", purpose: "login", channel: "whatsapp", phone: "+9647701234569" },
        `198.51.100.${i}`,
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    expect(calls).toHaveLength(5);
  });
});

describe("recovery by membership number", () => {
  /*
    The code is kept under `member:<number>`; checking it read those digits as
    a phone (`member:705432` → `+964705432`) and refused the right code.
  */
  it.each(["705432", "123456"])("accepts the code it sent for %s", async (memberId) => {
    const account = await member(`+964780${memberId}1`);
    await updateUser(account.id, (user) => ({ ...user, memberNo: memberId }));

    await post({ action: "send", purpose: "reset", memberId });
    const code = calls.at(-1)!.body["verificationCode"];
    const reset = await post({
      action: "verify",
      purpose: "reset",
      memberId,
      code,
      password: "a-new-password",
    });
    expect(reset.data["error"]).toBeUndefined();
    expect(reset.res.status).toBe(200);
    expect(reset.res.headers.get("set-cookie")).toContain("banana_session=");
  });
});

describe("Google from www", () => {
  const start = (url: string) =>
    oauth.GET({ request: new Request(url), params: { provider: "google" } });

  it("moves to the bare domain, the only callback Google accepts", async () => {
    const res = await start("https://www.banan.to/api/oauth/google?next=/auth");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://banan.to/api/oauth/google?next=/auth");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("goes to Google from the bare domain", async () => {
    const res = await start("https://banan.to/api/oauth/google?next=/auth");
    const target = new URL(res.headers.get("location")!);
    expect(target.hostname).toBe("accounts.google.com");
    expect(target.searchParams.get("redirect_uri")).toBe(
      "https://banan.to/api/oauth/google/callback",
    );
  });
});

describe("a wrong password", () => {
  it("is called a wrong password", async () => {
    answer = () => Response.json({ error: "بيانات الدخول غير صحيحة" }, { status: 401 });
    await expect(api.login("ali@example.com", "nope")).rejects.toThrow("بيانات الدخول غير صحيحة");
  });

  it("leaves every other 401 asking the visitor to sign in", async () => {
    answer = () => Response.json({ error: "unauthorised" }, { status: 401 });
    await expect(api.fetch("/api/wallet", { method: "POST", body: "{}" })).rejects.toThrow(
      "سجّل الدخول للمتابعة",
    );
  });
});
