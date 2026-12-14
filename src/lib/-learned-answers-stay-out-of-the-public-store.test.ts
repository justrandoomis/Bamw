import { describe, expect, it } from "vitest";

import { redactPrivateKeys } from "./public-product.server";

describe("the public store copy", () => {
  it("drops the bot's learned answers and the learning position from settings", () => {
    const store = {
      settings: {
        storeName: "بنانا ستور",
        kbArticles: [
          {
            id: "kb_1",
            status: "pending_review",
            title: "متى يوصل الكود",
            sources: [{ threadId: "thr_secret" }],
            reviewedBy: "admin",
          },
        ],
        kbMiningState: { cursor: "2026-12-15T00:00:00.000Z" },
      },
    };
    const out = redactPrivateKeys(store) as { settings: Record<string, unknown> };
    expect(out.settings.storeName).toBe("بنانا ستور");
    expect(out.settings).not.toHaveProperty("kbArticles");
    expect(out.settings).not.toHaveProperty("kbMiningState");
    expect(JSON.stringify(out)).not.toContain("thr_secret");
  });
});
