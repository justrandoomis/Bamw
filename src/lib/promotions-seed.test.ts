/** @vitest-environment node */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createSqliteD1 } from "@/test/sqlite-d1";
import { publishEnv } from "./env.server";
import { readPublicPromotions } from "./promotions-seed.server";
const legacy = vi.hoisted(() =>
  vi.fn(async () => ({ content: { promotions: { buy3get1: { enabled: false } } } })),
);
vi.mock("./db.server", () => ({ getStoreMeta: legacy }));
afterEach(() => {
  publishEnv({});
  legacy.mockClear();
});
describe("home offer read", () => {
  it.each(["plain", "chunked", "missing", "invalid", "string"])(
    "handles %s content",
    async (kind) => {
      const db = createSqliteD1(["CREATE TABLE store_kv(key TEXT PRIMARY KEY,value TEXT)"]);
      publishEnv({ bananto: db });
      try {
        const insert = db.raw.prepare("INSERT INTO store_kv VALUES (?,?)");
        if (kind !== "missing")
          insert.run(
            "store:content",
            kind === "invalid"
              ? "{"
              : JSON.stringify({
                  private: "hidden",
                  promotions:
                    kind === "string"
                      ? "{wrong"
                      : { buy3get1: { enabled: true, repeat: false }, private: "hidden" },
                }),
          );
        if (kind === "chunked") insert.run("store:content#1", "{}");
        expect(await readPublicPromotions()).toEqual({
          buy3get1: { enabled: kind === "plain", repeat: kind !== "plain" },
        });
        expect(legacy).toHaveBeenCalledTimes(["plain", "string"].includes(kind) ? 0 : 1);
        expect(db.log).toHaveLength(1);
      } finally {
        db.close();
      }
    },
  );
});
