/**
 * The home page's hero is drawn by the server even when the settings read is
 * slow, from the last answer this Cloudflare location read.
 *
 * Google's phone test of the home page (2026-12-05) found the hero a grey box
 * in the server's HTML: a cold isolate had not read the offer switches inside
 * the 150 ms the page waits, so the slide was drawn only after the scripts and
 * `/api/promotions` had run, seconds later — the largest change on the first
 * screen, and most of a 5.3 s Speed Index. The location's last answer is used
 * only then, and marked as possibly old so the browser checks it on arrival.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const meta = vi.hoisted(() => ({
  read: (): Promise<unknown> => Promise.resolve({}),
}));

vi.mock("@/lib/d1.server", async (original) => ({
  ...(await original<typeof import("@/lib/d1.server")>()),
  d1First: async () => {
    const doc = (await meta.read()) as { content?: { promotions?: unknown } };
    return { flags: JSON.stringify(doc.content?.promotions) };
  },
}));
vi.mock("@/lib/db.server", () => ({
  getStore: async () => ({ products: [], settings: {} }),
  getStoreMeta: () => meta.read(),
  getStoreSettings: async () => ({}),
  hasStoreSnapshot: () => true,
  isStoreDegraded: () => false,
  storeDocRevision: () => 0,
}));
vi.mock("@/routes/api/data", () => ({ answerCatalogueRead: async () => new Response("") }));

import {
  PROMOTIONS_SEED_DEADLINE_MS,
  promotionsSeed,
  resetPromotionsSeedForTests,
} from "./page-seed.server";

/** A stand-in for `caches.default`, one Cloudflare location's cache. */
function locationCache() {
  const kept = new Map<string, string>();
  return {
    kept,
    match: async (request: Request) => {
      const body = kept.get(request.url);
      return body === undefined ? undefined : new Response(body);
    },
    put: async (request: Request, response: Response) => {
      kept.set(request.url, await response.text());
    },
  };
}

const ON = { content: { promotions: { buy3get1: { enabled: true, repeat: false } } } };
const OFF = { content: { promotions: { buy3get1: { enabled: false, repeat: true } } } };
const slow = (doc: unknown) => () =>
  new Promise((resolve) => setTimeout(() => resolve(doc), PROMOTIONS_SEED_DEADLINE_MS * 10));

let cache: ReturnType<typeof locationCache>;

beforeEach(() => {
  cache = locationCache();
  (globalThis as { caches?: unknown }).caches = { default: cache };
  resetPromotionsSeedForTests();
});
afterEach(() => {
  delete (globalThis as { caches?: unknown }).caches;
  vi.useRealTimers();
});

/** Lets the read the page stopped waiting for finish, as `waitUntil` would. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the offer switches for the home page's hero", () => {
  it("are read fresh when the database answers in time, and kept for the location", async () => {
    meta.read = () => Promise.resolve(ON);
    expect(await promotionsSeed()).toEqual({
      promotions: { buy3get1: { enabled: true, repeat: false } },
      fresh: true,
    });
    await flush();
    expect(cache.kept.size).toBe(1);
  });

  it("come from the location's last answer when the database is slow, marked not fresh", async () => {
    meta.read = () => Promise.resolve(ON);
    await promotionsSeed();
    await flush();

    vi.useFakeTimers();
    meta.read = slow(OFF);
    const pending = promotionsSeed();
    await vi.advanceTimersByTimeAsync(PROMOTIONS_SEED_DEADLINE_MS + 100);
    expect(await pending).toEqual({
      promotions: { buy3get1: { enabled: true, repeat: false } },
      fresh: false,
    });

    // The slow read still finishes, and the next page gets what it found.
    await vi.advanceTimersByTimeAsync(PROMOTIONS_SEED_DEADLINE_MS * 10);
    vi.useRealTimers();
    await flush();
    meta.read = slow(OFF);
    vi.useFakeTimers();
    const next = promotionsSeed();
    await vi.advanceTimersByTimeAsync(PROMOTIONS_SEED_DEADLINE_MS + 100);
    expect((await next)?.promotions.buy3get1.enabled).toBe(false);
  });

  it("are left to the browser when the database is slow and nothing was kept", async () => {
    vi.useFakeTimers();
    meta.read = slow(ON);
    const pending = promotionsSeed();
    await vi.advanceTimersByTimeAsync(PROMOTIONS_SEED_DEADLINE_MS + 100);
    expect(await pending).toBeNull();
  });

  it("are left to the browser outside a Worker", async () => {
    delete (globalThis as { caches?: unknown }).caches;
    vi.useFakeTimers();
    meta.read = slow(ON);
    const pending = promotionsSeed();
    await vi.advanceTimersByTimeAsync(PROMOTIONS_SEED_DEADLINE_MS + 100);
    expect(await pending).toBeNull();
  });
});
