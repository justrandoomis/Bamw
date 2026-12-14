/**
 * @vitest-environment node
 *
 * The search across every chat reads customers' accounts and phone numbers,
 * so: admins only, rate-limited, never cached by anything but the admin's own
 * browser for the moment it is shown, and the query is never written to a log.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

let viewer: { id: string; isAdmin: boolean } | null = { id: "usr_admin", isAdmin: true };
let allowed = true;
const search = vi.fn(async (_input: unknown) => ({
  results: [],
  threads: [],
  nextCursor: null,
  mode: "index",
  partial: false,
}));

vi.mock("@/lib/session.server", () => ({
  requireAdmin: vi.fn(async () => {
    if (!viewer) throw new Response(JSON.stringify({ error: "unauthorised" }), { status: 401 });
    if (!viewer.isAdmin)
      throw new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
    return viewer;
  }),
}));
vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed, retryAfter: 30, remaining: allowed ? 10 : 0 })),
  rateLimitResponse: (retryAfter: number) =>
    new Response(JSON.stringify({ error: "rate" }), {
      status: 429,
      headers: { "retry-after": String(retryAfter) },
    }),
}));
vi.mock("@/lib/chat-search/search.server", () => ({
  searchAllChats: (input: unknown) => search(input),
  normaliseKind: (kind: unknown) =>
    ["credentials", "text", "media", "delivery"].includes(String(kind)) ? kind : "all",
}));

const { Route, readSearchRequest } = await import("./chat-search");
type Handler = (ctx: { request: Request }) => Promise<Response>;
const handlers = Route.options.server!.handlers as unknown as Record<string, Handler>;

const post = (payload: unknown) =>
  handlers["POST"]!({
    request: new Request("https://banan.to/api/admin/chat-search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });

beforeEach(() => {
  viewer = { id: "usr_admin", isAdmin: true };
  allowed = true;
  search.mockClear();
});

describe("POST /api/admin/chat-search", () => {
  it("refuses a member with 403 and never searches", async () => {
    viewer = { id: "usr_member", isAdmin: false };
    const res = await post({ q: "gamer@outlook.com" });
    expect(res.status).toBe(403);
    expect(search).not.toHaveBeenCalled();
  });

  it("refuses a visitor who is not signed in", async () => {
    viewer = null;
    expect((await post({ q: "x" })).status).toBe(401);
    expect(search).not.toHaveBeenCalled();
  });

  it("answers an admin, private and uncached", async () => {
    const res = await post({ q: "BN-481234", kind: "credentials", limit: 10 });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(search).toHaveBeenCalledWith({ q: "BN-481234", kind: "credentials", limit: 10 });
  });

  it("stops an admin who searches too fast", async () => {
    allowed = false;
    const res = await post({ q: "x" });
    expect(res.status).toBe(429);
    expect(search).not.toHaveBeenCalled();
  });

  it("is POST only: the query never travels in a URL", () => {
    expect(Object.keys(handlers)).toEqual(["POST"]);
  });

  it("logs a failure by reference, never with the query", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    search.mockRejectedValueOnce(new Error('fts5: syntax error near "secret.account@mail.com"'));
    const res = await post({ q: "secret.account@mail.com" });
    expect(res.status).toBe(500);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("admin-chat-search:error");
    expect(logged).not.toContain("secret.account");
    expect(JSON.stringify(await res.json())).not.toContain("secret.account");
    spy.mockRestore();
  });
});

describe("readSearchRequest", () => {
  it("keeps only well-formed filters", () => {
    expect(
      readSearchRequest({
        q: "  zelda  ",
        kind: "nonsense",
        from: "2026-12-01",
        to: "yesterday",
        member: "usr_1",
        order: "ord_1'; DROP TABLE messages; --",
        cursor: "x".repeat(500),
      }),
    ).toEqual({ q: "zelda", kind: "all", from: "2026-12-01", member: "usr_1" });
    expect(readSearchRequest({ q: "   " })).toBeNull();
  });
});
