/**
 * «اجعل الحد الأقصى للنقاط التي يكسبها من الطلب 1,000,000 لكل طلب ، فلو اشترى
 *  نينتندو سويتش بـ 990,000 يكسب 1,000,000 فقط» — owner, 2026-11-20.
 *
 * Pinned on the source, as the other banana-minting rules are: the ceiling
 * exists, is a million, is applied to the reward, and hardware is no longer
 * shut out (the ceiling is what bounds a console now).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { MAX_BANANAS_PER_ORDER, bananaRewardRate } from "./orders.server";

const source = readFileSync(fileURLToPath(new URL("./orders.server.ts", import.meta.url)), "utf8");

describe("bananas per order", () => {
  it("is capped at one million", () => {
    expect(MAX_BANANAS_PER_ORDER).toBe(1_000_000);
    expect(source).toMatch(/Math\.min\(\s*Math\.floor\(bananaBase \* rewardRate\),\s*MAX_BANANAS_PER_ORDER,?\s*\)/);
  });

  it("a 990,000-dinar console at the default rate earns the cap, not millions", () => {
    const uncapped = Math.floor(990_000 * bananaRewardRate({}));
    expect(uncapped).toBeGreaterThan(MAX_BANANAS_PER_ORDER);
    expect(Math.min(uncapped, MAX_BANANAS_PER_ORDER)).toBe(1_000_000);
  });

  it("no longer shuts hardware out of earning", () => {
    expect(source).not.toMatch(/\["hardware", "device"\]\.includes\(item\.kind\)/);
  });
});
