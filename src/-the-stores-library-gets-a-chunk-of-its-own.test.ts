/**
 * zustand is built into a chunk of its own, never merged with the shop's code.
 *
 * Every store calls zustand the moment its file runs. The shared chunks import
 * one another in circles, and which code lands in a circle moves with the
 * size of unrelated code: on 2026-12-05 a few lines' change to the home page
 * put zustand's `persist` in a circle with the cart's store, the store ran
 * first («ie is not a function»), and no page in the shop came to life —
 * while the type check and every test passed. A library that imports nothing
 * of ours cannot sit in such a circle if it has a chunk of its own.
 */
import { describe, expect, it } from "vitest";
import config from "../vite.config";

type Group = { name: string; test?: RegExp; priority?: number };

describe("the browser build", () => {
  it("gives zustand its own chunk, ahead of the shared merging", () => {
    const groups = (
      config as {
        environments: { client: { build: { rollupOptions: { output: { codeSplitting: { groups: Group[] } } } } } };
      }
    ).environments.client.build.rollupOptions.output.codeSplitting.groups;
    const zustand = groups.find((g) => g.test?.test("/app/node_modules/zustand/esm/middleware.mjs"));
    const shared = groups.find((g) => g.name === "shared");
    expect(zustand).toBeDefined();
    expect(zustand!.name.startsWith("shared")).toBe(true);
    expect(zustand!.priority ?? 0).toBeGreaterThan(shared?.priority ?? 0);
    // Only zustand: the rest of the shared code is merged as before.
    expect(zustand!.test!.test("/app/node_modules/react/index.js")).toBe(false);
    expect(zustand!.test!.test("/app/src/store/useCartStore.ts")).toBe(false);
  });
});
