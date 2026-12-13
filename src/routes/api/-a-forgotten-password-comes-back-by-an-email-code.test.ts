/**
 * @vitest-environment node
 */
/**
 * «نسيت كلمة المرور» by a code sent to the account's email, through the real
 * /api/otp handler, the real limiter and a real SQLite database. Only Resend
 * itself is played by the test.
 *
 * The address is the thing a prober wants to learn about, so beside «the
 * right code signs you in» this holds the answers for a registered address and
 * an unknown one to the same words, the same limits and the same refusals.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();

/*
  The SQLite harness answers each statement at once, so requests sent together
  run one after another and a race never shows. With `slowDb` on, every
  statement waits a timer turn first: parallel requests then take turns
  statement by statement, as they do against D1.
*/
let slowDb = false;
const realPrepare = db.prepare.bind(db);
const later = () => new Promise((resolve) => setTimeout(resolve, 0));
const slowed = (statement: any): any => ({
  ...statement,
  bind: (...values: unknown[]) => slowed(statement.bind(...values)),
  all: async () => (slowDb && (await later()), statement.all()),
  first: async () => (slowDb && (await later()), statement.first()),
  run: async () => (slowDb && (await later()), statement.run()),
});
db.prepare = ((sql: string) => slowed(realPrepare(sql))) as FakeD1["prepare"];
const VARS: Record<string, string | undefined> = {
  SESSION_SECRET: "test-session-secret-0123456789abcdef",
};
const RESEND = { RESEND_API_KEY: "re_test_not_a_real_key", EMAIL_FROM: "بنانا <no-reply@example.com>" };

vi.mock("@/lib/env.server", () => ({
  env: (name: string) => VARS[name],
  getEnv: () => ({ bananto: db, ...VARS }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));
vi.mock("@/lib/referral/service.server", () => ({
  bindAttributionToUser: vi.fn(async () => undefined),
}));

const { Route: OtpRoute } = await import("./otp");
const { createUser, findUserByEmail } = await import("@/lib/db.server");
const { verifyPassword } = await import("@/lib/crypto.server");

type Handler = (ctx: { request: Request }) => Promise<Response>;
const otp = OtpRoute.options.server!.handlers as unknown as { POST: Handler; GET: Handler };

let ipSeq = 0;
/** A fresh address per test, so one test's sends never spend another's limit. */
let ip = "";

const post = async (payload: Record<string, unknown>, from = ip) => {
  const res = await otp.POST({
    request: new Request("https://banan.to/api/otp", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": from },
      body: JSON.stringify(payload),
    }),
  });
  return { res, data: (await res.json()) as Record<string, any> };
};

const send = (email: string, from = ip) =>
  post({ action: "send", purpose: "reset", channel: "email", email }, from);
const verify = (email: string, code: string, password?: string) =>
  post({
    action: "verify",
    purpose: "reset",
    channel: "email",
    email,
    code,
    ...(password === undefined ? {} : { password }),
  });

let emails: { to: string[]; subject: string; text: string; html: string; auth: string | null }[] = [];

/** The code from the one email the test expects; the send runs after the answer. */
async function codeFrom(count = 1): Promise<string> {
  await vi.waitFor(() => expect(emails).toHaveLength(count));
  return emails.at(-1)!.text.match(/\b\d{6}\b/)![0];
}

const member = (email: string) =>
  createUser({ name: "Sara", email, password: "old-password-1" });

/*
  One address per test: the minute between sends is counted per address, and
  a second test reusing one would be told to wait.
*/
beforeAll(async () => {
  for (const name of [
    "sara", "noor", "huda", "zain", "rana", "lina", "maha", "dana", "expiry", "rush", "late",
  ]) {
    await member(`${name}@example.com`);
  }
});

beforeEach(() => {
  Object.assign(VARS, RESEND);
  ip = `192.0.2.${++ipSeq}`;
  emails = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (String(url) !== "https://api.resend.com/emails") throw new Error(`unexpected ${url}`);
    /*
      Only the reset-code emails are counted. A finished reset also sends a
      «password changed» notice after its answer, and under load that one can
      land while the next test is already running.
    */
    const sent = JSON.parse(String(init?.body)) as { subject?: string };
    if (!String(sent.subject ?? "").startsWith("رمز استعادة كلمة المرور")) {
      return Response.json({ id: "notice" });
    }
    emails.push({
      ...JSON.parse(String(init?.body)),
      auth: new Headers(init?.headers).get("authorization"),
    });
    return Response.json({ id: "email-1" });
  });
});
afterEach(() => {
  slowDb = false;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the email option", () => {
  it("is offered only when the server can send email", async () => {
    const ask = async () =>
      (await otp.GET({ request: new Request("https://banan.to/api/otp?capabilities=1") })).json();
    expect(await ask()).toEqual({ emailReset: true });
    VARS["RESEND_API_KEY"] = undefined;
    expect(await ask()).toEqual({ emailReset: false });
  });

  it("is refused, and nothing is sent, while the Resend secrets are missing", async () => {
    VARS["EMAIL_FROM"] = undefined;
    const { res, data } = await send("sara@example.com");
    expect(res.status).toBe(503);
    expect(data["error"]).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(emails).toHaveLength(0);
  });
});

describe("asking for a code", () => {
  it("emails a registered member an Arabic code that is never in the answer", async () => {
    const { res, data } = await send("Sara@Example.com");
    expect(res.status).toBe(200);
    const code = await codeFrom();
    const email = emails[0]!;
    expect(email.to).toEqual(["sara@example.com"]);
    expect(email.auth).toBe(`Bearer ${RESEND.RESEND_API_KEY}`);
    expect(email.text).toContain("5 دقائق");
    expect(email.text).toContain("بنانا");
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain(code);
    expect(JSON.stringify(data)).not.toContain(code);
  });

  it("answers an unknown address with the same words, and sends nothing", async () => {
    const known = await send("rana@example.com");
    await codeFrom();
    const unknown = await send("nobody@example.com");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(emails).toHaveLength(1);

    const shape = ({ expiresAt, email, ...rest }: Record<string, any>) => rest;
    expect(unknown.res.status).toBe(known.res.status);
    expect(shape(unknown.data)).toEqual(shape(known.data));
    expect(unknown.data["notice"]).toBe("إذا كان البريد مسجلاً سيصلك رمز");
  });

  it("makes a registered and an unknown address wait the same minute", async () => {
    const statuses = async (email: string) => [
      (await send(email)).res.status,
      (await send(email)).res.status,
    ];
    expect(await statuses("huda@example.com")).toEqual([200, 429]);
    expect(await statuses("ghost@example.com")).toEqual([200, 429]);
  });

  it("never writes to one of our placeholder addresses", async () => {
    const { res } = await send("9647701234567@phone.banana.local");
    expect(res.status).toBe(400);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(emails).toHaveLength(0);
  });

  it("stops at five an hour for one address, whatever network asks", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await send("limit@example.com", `198.51.100.${i + 10}`)).res.status);
      vi.setSystemTime(Date.now() + 61_000);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe("the code", () => {
  it("sets a new password, confirms the email and signs the member in — once", async () => {
    await send("zain@example.com");
    const code = await codeFrom();

    const checked = await verify("zain@example.com", code);
    expect(checked.res.status).toBe(200);
    expect(checked.data).toEqual({ verified: true });
    expect(checked.res.headers.get("set-cookie")).toBeNull();

    const saved = await verify("zain@example.com", code, "a-brand-new-password");
    expect(saved.data["error"]).toBeUndefined();
    expect(saved.res.status).toBe(200);
    expect(saved.data["user"].email).toBe("zain@example.com");
    expect(saved.res.headers.get("set-cookie")).toContain("banana_session=");

    const account = await findUserByEmail("zain@example.com");
    expect(account!.emailVerifiedAt).toBeTruthy();
    expect(await verifyPassword("a-brand-new-password", account!.passwordHash)).toBe(true);

    // The same code cannot set a second password.
    const replay = await verify("zain@example.com", code, "somebody-elses-password");
    expect(replay.res.status).toBe(400);
    expect(replay.res.headers.get("set-cookie")).toBeNull();
    const after = await findUserByEmail("zain@example.com");
    expect(await verifyPassword("a-brand-new-password", after!.passwordHash)).toBe(true);
  });

  it("refuses a wrong code with the same words it gives an unknown address", async () => {
    await send("lina@example.com");
    const code = await codeFrom();
    const wrong = code === "123456" ? "654321" : "123456";

    const refused = await verify("lina@example.com", wrong, "never-saved-password");
    expect(refused.res.status).toBe(400);
    const unknown = await verify("nobody@example.com", wrong);
    expect(unknown.res.status).toBe(400);
    expect(unknown.data["error"]).toBe(refused.data["error"]);

    const account = await findUserByEmail("lina@example.com");
    expect(await verifyPassword("never-saved-password", account!.passwordHash)).toBe(false);
  });

  it("does not spend the code on a password that is too short", async () => {
    await send("maha@example.com");
    const code = await codeFrom();
    expect((await verify("maha@example.com", code, "short")).res.status).toBe(400);
    expect((await verify("maha@example.com", code, "long-enough-now")).res.status).toBe(200);
  });

  it("refuses the right code after five wrong ones", async () => {
    await send("dana@example.com");
    const code = await codeFrom();
    const wrong = code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i += 1) await verify("dana@example.com", wrong);
    expect((await verify("dana@example.com", code, "too-late-password")).res.status).toBe(400);
  });

  /*
    The try used to be counted after the comparison, so guesses sent together
    all read «0 tries used» and were all compared.
  */
  it("compares only five of ten guesses sent at once, then locks the code", async () => {
    await send("rush@example.com");
    const code = await codeFrom();
    // Nine wrong guesses and, last, the right one — all at once.
    const guesses = [
      ...Array.from({ length: 10 }, (_, i) => String(100000 + i)).filter((c) => c !== code).slice(0, 9),
      code,
    ];
    slowDb = true;
    const answers = await Promise.all(guesses.map((c) => verify("rush@example.com", c)));
    slowDb = false;

    // Five tries went to the first five; the right code, tenth, never got one.
    expect(answers.map((a) => a.res.status)).toEqual(Array(10).fill(400));
    expect((await verify("rush@example.com", code, "too-late-password")).res.status).toBe(400);
  });

  it("still takes the right code on the fifth try, and then the password", async () => {
    await send("late@example.com");
    const code = await codeFrom();
    const wrong = code === "333333" ? "444444" : "333333";
    for (let i = 0; i < 4; i += 1) await verify("late@example.com", wrong);
    expect((await verify("late@example.com", code)).data).toEqual({ verified: true });
    const saved = await verify("late@example.com", code, "found-it-at-last");
    expect(saved.res.status).toBe(200);
    expect(saved.res.headers.get("set-cookie")).toContain("banana_session=");
  });

  it("refuses the right code after five minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await send("expiry@example.com");
    const code = await codeFrom();
    vi.setSystemTime(Date.now() + 5 * 60_000 + 1_000);
    const late = await verify("expiry@example.com", code, "too-late-password");
    expect(late.res.status).toBe(400);
    expect(late.res.headers.get("set-cookie")).toBeNull();
  });
});
