import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { rejectCrossSiteMutation } from "./security.server";

/*
  `rejectCrossSiteMutation` was written, tested, and then dropped from the
  Worker entry in a refactor, so for months it guarded nothing while its own
  tests stayed green. This checks the part that went missing: the entry calls
  it before any route runs.
*/
describe("the Worker entry refuses cross-site /api writes", () => {
  const source = readFileSync(new URL("../server.ts", import.meta.url), "utf8");

  it("imports the guard and calls it before the request reaches the routes", () => {
    expect(source).toMatch(/import \{[^}]*rejectCrossSiteMutation[^}]*\} from "\.\/lib\/security\.server"/);
    const guard = source.indexOf("rejectCrossSiteMutation(request)");
    const routes = source.indexOf("await fetchHandler(request");
    expect(guard).toBeGreaterThan(-1);
    expect(routes).toBeGreaterThan(guard);
  });

  it("covers server functions too, not only /api", () => {
    const post = (path: string, headers: Record<string, string>) =>
      rejectCrossSiteMutation(new Request(`https://banan.to${path}`, { method: "POST", headers }));
    expect(post("/_serverFn/abc123", { origin: "https://evil.invalid" })?.status).toBe(403);
    expect(post("/_serverFn/abc123", { "sec-fetch-site": "cross-site" })?.status).toBe(403);
    expect(post("/_serverFn/abc123", { origin: "https://banan.to", "sec-fetch-site": "same-origin" })).toBeUndefined();
    // No browser Origin at all: a webhook or a workflow, let through as before.
    expect(post("/api/public/hooks/trade-catalog-sync", {})).toBeUndefined();
    expect(post("/api/oauth/apple/callback", { origin: "https://appleid.apple.com", "sec-fetch-site": "cross-site" })).toBeUndefined();
  });
});
