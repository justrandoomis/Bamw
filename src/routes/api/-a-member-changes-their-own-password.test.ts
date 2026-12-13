/**
 * @vitest-environment node
 */
/**
 * «تغيير كلمة المرور» from the settings screen, end to end through the real
 * /api/account-password and /api/auth handlers, the real session cookie, the
 * real rate limiter and a SQLite database built by the application's schema:
 *
 * - a wrong current password is refused, and every try counts — after the
 *   limit even the right one waits;
 * - the right one replaces the hash, keeps this device signed in and signs
 *   every other device out;
 * - an account with no password (a login code, Google, Telegram, a phone code)
 *   may create one only from a fresh sign-in, or by typing its login code;
 * - the member is told, and the notice is handed nothing but who to tell.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
const SECRET = "test-session-secret-0123456789abcdef";

vi.mock("@/lib/env.server", () => ({
  env: (name: string) => (name === "SESSION_SECRET" ? SECRET : undefined),
  getEnv: () => ({ bananto: db, SESSION_SECRET: SECRET }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

/* Referral attribution rides on every sign-in; it is not under test here. */
vi.mock("@/lib/referral/service.server", () => ({
  bindAttributionToUser: vi.fn(async () => undefined),
}));

const notice = vi.fn(async (_userId: string, _options?: unknown) => ({
  telegram: true,
  email: true,
}));
vi.mock("@/lib/password-notice.server", () => ({
  sendPasswordChangedNotice: (...args: [string, unknown]) => notice(...args),
}));

const { Route: AuthRoute } = await import("./auth");
const { Route: PasswordRoute } = await import("./account-password");

type Handler = (ctx: { request: Request }) => Promise<Response>;
const auth = AuthRoute.options.server!.handlers as unknown as { GET: Handler; POST: Handler };
const password = PasswordRoute.options.server!.handlers as unknown as {
  GET: Handler;
  POST: Handler;
};

/** The session cookie a response set, as a browser would send it back. */
const cookieFrom = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

const headers = (cookie: string, ip: string) => ({
  "content-type": "application/json",
  "x-forwarded-proto": "https",
  "cf-connecting-ip": ip,
  ...(cookie ? { cookie } : {}),
});

const authPost = (payload: Record<string, unknown>, cookie = "", ip = "203.0.113.1") =>
  auth.POST({
    request: new Request("https://banan.to/api/auth", {
      method: "POST",
      headers: headers(cookie, ip),
      body: JSON.stringify(payload),
    }),
  });

const change = (payload: Record<string, unknown>, cookie: string, ip: string) =>
  password.POST({
    request: new Request("https://banan.to/api/account-password", {
      method: "POST",
      headers: headers(cookie, ip),
      body: JSON.stringify(payload),
    }),
  });

const status = async (cookie: string) =>
  (await (
    await password.GET({
      request: new Request("https://banan.to/api/account-password", {
        headers: headers(cookie, "203.0.113.9"),
      }),
    })
  ).json()) as Record<string, unknown>;

const me = async (cookie: string) => {
  const res = await auth.GET({
    request: new Request("https://banan.to/api/auth", { headers: headers(cookie, "203.0.113.9") }),
  });
  return ((await res.json()) as { user: Record<string, unknown> | null }).user;
};

const hashOf = (email: string) =>
  (
    db.raw.prepare(`SELECT password_hash FROM users WHERE email = ?`).get(email) as {
      password_hash: string;
    }
  )["password_hash"];

const register = async (email: string, pass: string) => {
  const res = await authPost({ action: "register", email, password: pass, name: "Ali" });
  expect(res.status).toBe(200);
  return cookieFrom(res);
};

beforeAll(async () => {
  const { d1Ready } = await import("@/lib/db.server");
  expect(await d1Ready()).toBe(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  notice.mockClear();
});

describe("changing a password", () => {
  it("refuses a wrong current password, and counts every try", async () => {
    const cookie = await register("wrong@example.com", "first-pass-123");
    const before = hashOf("wrong@example.com");

    for (let i = 0; i < 5; i += 1) {
      const res = await change(
        { current: `guess-${i}-xxxx`, next: "second-pass-456" },
        cookie,
        "198.51.100.1",
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ field: "current" });
    }
    expect(hashOf("wrong@example.com")).toBe(before);

    // The limit is met: the right password waits it out too, so a guesser learns nothing.
    const blocked = await change(
      { current: "first-pass-123", next: "second-pass-456" },
      cookie,
      "198.51.100.1",
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(hashOf("wrong@example.com")).toBe(before);
    expect(notice).not.toHaveBeenCalled();
  });

  it("counts the account's tries from any address", async () => {
    const cookie = await register("roaming@example.com", "first-pass-123");
    for (let i = 0; i < 5; i += 1) {
      await change({ current: "nope-nope-nope", next: "second-pass-456" }, cookie, `192.0.2.${i}`);
    }
    const res = await change(
      { current: "first-pass-123", next: "second-pass-456" },
      cookie,
      "192.0.2.99",
    );
    expect(res.status).toBe(429);
  });

  it("changes the hash with the right one, keeps this device and signs the others out", async () => {
    const thisDevice = await register("right@example.com", "first-pass-123");
    const otherDevice = cookieFrom(
      await authPost({
        action: "login",
        identifier: "right@example.com",
        password: "first-pass-123",
      }),
    );
    expect(await me(otherDevice)).toMatchObject({ email: "right@example.com" });
    const before = hashOf("right@example.com");

    const res = await change(
      { current: "first-pass-123", next: "second-pass-456" },
      thisDevice,
      "198.51.100.2",
    );
    expect(res.status).toBe(200);
    const answer = await res.text();
    expect(JSON.parse(answer)).toEqual({ ok: true, created: false });
    expect(answer).not.toContain("second-pass-456");

    const after = hashOf("right@example.com");
    expect(after).not.toBe(before);
    expect(after).toMatch(/^pbkdf2-sha256:/);

    // Every cookie made with the old hash is dead; the one handed back works.
    const fresh = cookieFrom(res);
    expect(fresh).toMatch(/^banana_session=/);
    expect(await me(otherDevice)).toBeNull();
    expect(await me(thisDevice)).toBeNull();
    expect(await me(fresh)).toMatchObject({ email: "right@example.com" });

    const oldLogin = await authPost({
      action: "login",
      identifier: "right@example.com",
      password: "first-pass-123",
    });
    expect(oldLogin.status).toBe(401);
    const newLogin = await authPost({
      action: "login",
      identifier: "right@example.com",
      password: "second-pass-456",
    });
    expect(newLogin.status).toBe(200);

    // Told once, by account id — the notice is never handed the password.
    expect(notice).toHaveBeenCalledTimes(1);
    const [userId, options] = notice.mock.calls[0]!;
    expect(userId).toBe((await me(fresh))!["id"]);
    expect(options).toEqual({ kind: "changed" });
    expect(JSON.stringify(notice.mock.calls)).not.toContain("second-pass-456");
    expect(JSON.stringify(notice.mock.calls)).not.toContain("first-pass-123");
  });

  it("refuses a new password outside 8 to 128 characters, and one equal to the current", async () => {
    const cookie = await register("short@example.com", "first-pass-123");
    const short = await change(
      { current: "first-pass-123", next: "short" },
      cookie,
      "198.51.100.3",
    );
    expect(short.status).toBe(400);
    expect(await short.json()).toMatchObject({ field: "next" });
    const long = await change(
      { current: "first-pass-123", next: "x".repeat(129) },
      cookie,
      "198.51.100.3",
    );
    expect(long.status).toBe(400);
    const same = await change(
      { current: "first-pass-123", next: "first-pass-123" },
      cookie,
      "198.51.100.3",
    );
    expect(same.status).toBe(400);
    expect(await same.json()).toMatchObject({ field: "next" });
  });
});

describe("an account with no password", () => {
  it("creates one from a fresh sign-in, and can then sign in with it", async () => {
    const res = await authPost({ action: "code_register", username: "fresh_player" });
    expect(res.status).toBe(200);
    const cookie = cookieFrom(res);

    const before = await status(cookie);
    expect(before).toMatchObject({ hasPassword: false, provider: "code", hasLoginCode: true });
    expect(typeof before["createOpenUntil"]).toBe("string");

    const created = await change({ next: "my-first-pass-1" }, cookie, "198.51.100.4");
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({ ok: true, created: true });
    expect(await me(cookie)).toBeNull();
    expect(await status(cookieFrom(created))).toMatchObject({ hasPassword: true });
    expect(notice).toHaveBeenCalledWith(expect.any(String), { kind: "created" });

    const login = await authPost({
      action: "login",
      identifier: "fresh_player",
      password: "my-first-pass-1",
    });
    expect(login.status).toBe(200);
  });

  it("asks an old sign-in to sign in again — a login code typed in the form is not proof", async () => {
    // A session opened an hour ago.
    const hourAgo = Date.now() - 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(hourAgo);
    const res = await authPost({ action: "code_register", username: "stale_player" });
    vi.restoreAllMocks();
    const cookie = cookieFrom(res);
    const { code } = (await res.json()) as { code: string };
    expect(await me(cookie)).toMatchObject({ username: "stale_player" });
    expect((await status(cookie))["createOpenUntil"]).toBeNull();

    const refused = await change({ next: "my-first-pass-1" }, cookie, "198.51.100.5");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reauth: true });

    // The right code alongside makes no difference: the form takes no code.
    const withCode = await change(
      { next: "my-first-pass-1", loginCode: code },
      cookie,
      "198.51.100.5",
    );
    expect(withCode.status).toBe(403);
    expect(await withCode.json()).toMatchObject({ reauth: true });
    const stored = db.raw
      .prepare(`SELECT password_hash FROM users WHERE username = 'stale_player'`)
      .get() as { password_hash: string };
    expect(stored.password_hash).toBe("");
    expect(notice).not.toHaveBeenCalled();

    // Signing in again with the code is the proof; then the password can be made.
    const signedIn = await authPost({ action: "code_login", code });
    expect(signedIn.status).toBe(200);
    const created = await change({ next: "my-first-pass-1" }, cookieFrom(signedIn), "198.51.100.5");
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({ ok: true, created: true });
  });

  it("cannot be talked into it by an old session that asks for a new login code first", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() - 60 * 60 * 1000);
    const res = await authPost({ action: "code_register", username: "chain_player" });
    vi.restoreAllMocks();
    const old = cookieFrom(res);

    const rotated = await authPost({ action: "code_rotate" }, old);
    expect(rotated.status).toBe(200);
    const { code } = (await rotated.json()) as { code: string };
    const refused = await change(
      { next: "my-first-pass-1", loginCode: code },
      cookieFrom(rotated),
      "198.51.100.10",
    );
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reauth: true });
  });

  it("is refused to a visitor with no session", async () => {
    const res = await change({ next: "my-first-pass-1" }, "", "198.51.100.6");
    expect(res.status).toBe(401);
  });
});

describe("the proof behind a fresh session", () => {
  /** A session opened an hour ago, by registering a login-code account then. */
  const oldSession = async (username: string) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() - 60 * 60 * 1000);
    const res = await authPost({ action: "code_register", username });
    vi.restoreAllMocks();
    return cookieFrom(res);
  };

  it("is not renewed by a new login code: a rotated old session still cannot create a password", async () => {
    const old = await oldSession("rotated_player");
    const rotated = await authPost({ action: "code_rotate" }, old);
    expect(rotated.status).toBe(200);
    const fresh = cookieFrom(rotated);
    expect(fresh).toMatch(/^banana_session=/);
    expect(await me(fresh)).toMatchObject({ username: "rotated_player" });

    // A brand-new cookie, but the proof time it carries is the old one.
    expect((await status(fresh))["createOpenUntil"]).toBeNull();
    const refused = await change({ next: "my-first-pass-1" }, fresh, "198.51.100.7");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reauth: true });
  });

  it("keeps the proof time across a new login code", async () => {
    const res = await authPost({ action: "code_register", username: "kept_player" });
    const first = cookieFrom(res);
    const { sessionAuthAt } = await import("@/lib/session.server");
    const asRequest = (cookie: string) => new Request("https://banan.to/", { headers: { cookie } });
    const before = await sessionAuthAt(asRequest(first));
    expect(before).toBeGreaterThan(0);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 60 * 1000);
    const rotated = await authPost({ action: "code_rotate" }, first);
    vi.restoreAllMocks();
    expect(await sessionAuthAt(asRequest(cookieFrom(rotated)))).toBe(before);
  });

  it("accepts a cookie from before proof times were recorded, but never as fresh", async () => {
    const res = await authPost({ action: "code_register", username: "legacy_player" });
    const current = decodeURIComponent(cookieFrom(res).split("=").slice(1).join("="));
    const { signValue, unsignValue } = await import("@/lib/crypto.server");
    const payload = (await unsignValue(current))!;
    expect(payload.split(":")).toHaveLength(5);
    const fourFields = payload.split(":").slice(0, 4).join(":");
    const legacy = `banana_session=${encodeURIComponent(await signValue(fourFields))}`;

    expect(await me(legacy)).toMatchObject({ username: "legacy_player" });
    expect((await status(legacy))["createOpenUntil"]).toBeNull();
    const refused = await change({ next: "my-first-pass-1" }, legacy, "198.51.100.8");
    expect(refused.status).toBe(403);
  });
});

describe("a request from another site", () => {
  const raw = (extra: Record<string, string>, cookie: string) =>
    password.POST({
      request: new Request("https://banan.to/api/account-password", {
        method: "POST",
        headers: { ...headers(cookie, "198.51.100.9"), ...extra },
        body: JSON.stringify({ current: "first-pass-123", next: "second-pass-456" }),
      }),
    });

  it("is refused before anything is checked or changed", async () => {
    const cookie = await register("csrf@example.com", "first-pass-123");
    const before = hashOf("csrf@example.com");

    expect((await raw({ "sec-fetch-site": "cross-site" }, cookie)).status).toBe(403);
    expect((await raw({ origin: "https://evil.example" }, cookie)).status).toBe(403);
    // A plain HTML form cannot send JSON; anything else is not this API.
    expect((await raw({ "content-type": "text/plain" }, cookie)).status).toBe(415);
    expect(
      (await raw({ "content-type": "application/x-www-form-urlencoded" }, cookie)).status,
    ).toBe(415);

    expect(hashOf("csrf@example.com")).toBe(before);
    expect(notice).not.toHaveBeenCalled();

    // The same request from the shop itself goes through.
    const same = await raw({ origin: "https://banan.to", "sec-fetch-site": "same-origin" }, cookie);
    expect(same.status).toBe(200);
  });
});
