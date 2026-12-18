import { isVisibleToPublic } from "../purchasable";
import { it, expect } from "vitest";
import { play, scoreTable } from "./-conversations.score";
import { ORDERS, PRODUCTS, BUNDLES, NOW } from "./-conversations.fixture";
import { toSafeProduct, toSafeOrder, toSafeBundle } from "./facts";
import { supportAnswer } from "./engine";
import { imageAnswer } from "./images";
import { emptyMemory, type SupportContext } from "./types";

it("checks multilingual dialogues against a fixed shop and private fields", async () => {
  const products = PRODUCTS.filter(isVisibleToPublic).map((p) => toSafeProduct(p, new Date(NOW)));
  const results = await play({
    answer(input, c, memory, recent) {
      const ctx: SupportContext = {
        products,
        bundles: BUNDLES.map(toSafeBundle),
        now: NOW,
        lang: c.lang ?? "ar",
        memory: memory ?? emptyMemory(),
        recent,
        orders: (c.orders ?? []).map((k) => toSafeOrder(ORDERS[k])),
        team: { available: !c.off, hours: "10:00 AM – 12:00 AM" },
        articles: [],
        pageContext: { productId: c.onProduct },
        delivery: { base: 5000, cities: [{ city: "البصرة", price: 8000 }] },
        topUpMethods: ["zain_cash"],
        wallet: {
          balance: 7000,
          bananaBalance: 0,
          currency: "IQD",
          recentTransactions: [],
          pendingTopUps: (c.pendingTopUps ?? []).map((amount) => ({
            amount,
            method: "zain_cash",
            createdAt: NOW,
          })),
        },
      };
      return input.say !== undefined
        ? supportAnswer(input.say, ctx)
        : imageAnswer({ imageCount: input.pictures, caption: input.picture }, ctx);
    },
  });
  const score = scoreTable(results).total;
  expect(results.filter((row) => !row.facts).map((row) => row.name)).toEqual([]);
  expect(score.manners).toBeGreaterThanOrEqual(74);

  for (const row of results)
    for (const turn of row.turns) {
      expect(turn.reply.text).not.toMatch(/4321|4,321|deliveryPasswordEnc/);
    }
});
