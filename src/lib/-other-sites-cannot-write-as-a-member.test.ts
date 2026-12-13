import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
});
