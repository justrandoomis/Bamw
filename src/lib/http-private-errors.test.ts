import { expect, it, vi } from "vitest";
import { guard } from "./http.server";

it("keeps supplier input out of error logs and responses", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const result = await guard(async () => { throw new Error("D1_ERROR: private-fixture-line"); });
    expect(result.status).toBe(500);
    const body = await result.json();
    expect(body).toEqual({error:"server_error",ref:expect.any(String)});
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-fixture-line");
    expect(log.mock.calls[0]?.[0]).toContain(body.ref);
  } finally {
    log.mockRestore();
  }
});
