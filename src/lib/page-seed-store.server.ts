/**
 * Where a page's server-drawn record is kept between isolates and between
 * Cloudflare locations, and how a kept one is known to still be true.
 *
 * Why it exists. A category page's record is cut from the public catalogue the
 * Worker holds in `caches.default` — and that cache belongs to one Cloudflare
 * location. In a location that had not served banan.to lately, building the
 * catalogue took seconds, the page's deadline passed, and the page went out as
 * a skeleton: on Google PageSpeed (mobile) /category/nintendo_games scored 57
 * with the picture found 6.9 s in on a cold location, against 89 and 3.3 s on
 * the very next run. A product page's record comes from the isolate's own
 * catalogue snapshot, which a fresh isolate does not have either.
 *
 * So each finished record is also written to R2, which is one store for the
 * whole world: the first visitor anywhere pays for the build, and a cold
 * location afterwards reads a few kilobytes instead of five megabytes.
 *
 * WHERE. The private bucket (`BANANTO_PRIVATE_BUCKET`), under `page-seed/`.
 * The public bucket is served to the world, and although a record holds only
 * what a shopper is shown anyway, nothing about it needs to be addressable.
 *
 * ONE KEY PER PAGE, overwritten. A record carries the revision it was built
 * from, and a reader compares that to the current one, so there is never a
 * pile of old revisions to clean up — the number of objects is bounded by the
 * number of categories and products, whatever the number of saves.
 *
 * WHEN A KEPT RECORD IS TRUE. All of these, or it is not used:
 *
 * - the catalogue revision it was built from is the current `store_rev`.
 *   `persistStore` moves `store_rev` in the same transaction as any change to
 *   a price, a stock figure, a visibility flag or a setting (the deals among
 *   them), so a record from before a save is never shown after it;
 * - it was built by this very build of the Worker — a deploy can change a
 *   record's shape without any save, and a build that cannot name its commit
 *   keeps nothing here;
 * - the occasion deals would key the catalogue the same way now as when it
 *   was built (`dealsCacheKey`): a timed deal changes prices by the clock, and
 *   the catalogue cache already allows five minutes for that and no more;
 * - it is less than a day old — the lifetime `/api/data` gives the catalogue
 *   it holds per revision, so a record never outlives what that cache allows;
 * - it is the record for this page (the key is a hash for odd ids, and the
 *   record says which page it is).
 *
 * WHAT IT COSTS. Reading the current revision is one indexed read of a
 * one-row table (`SELECT MAX(rev) FROM store_rev`), made directly rather than
 * behind the schema bootstrap a cold isolate otherwise waits for — the table
 * is the catalogue's own and exists wherever there is a catalogue; if it does
 * not, the read fails and the page is drawn as before. Then one R2 read.
 * A record is written once per page per revision, and only by a visitor whose
 * page had to build it.
 */
import { getGlobalStartContext } from "@tanstack/react-start";

import { buildCommit, BUILD_COMMIT_UNKNOWN } from "@/lib/build-commit";
import { d1First } from "@/lib/d1.server";
import { dealsCacheKey, type DealsConfig } from "@/lib/deals";
import { getPrivateBucket, type R2Like } from "@/lib/storage.server";

/** Bumped when the record's own shape changes; a record of another shape is not read. */
export const SEED_RECORD_SHAPE = 1;

/** As long as `/api/data` keeps the catalogue of one revision (`max-age=86400`). */
export const SEED_RECORD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** A record is a few kilobytes; anything far larger is not one of ours. */
const SEED_RECORD_MAX_BYTES = 512 * 1024;

export type SeedKind = "category" | "product" | "home";

export interface SeedRecord<T> {
  shape: number;
  kind: SeedKind;
  /** The category id, or the product lookup, this record draws. */
  page: string;
  /** `store_rev` of the catalogue it was built from. */
  rev: number;
  /** The Worker build that built it. */
  build: string;
  /** `dealsCacheKey(deals, builtAt)`. */
  dealsKey: string;
  /** The deals as they stood — what `dealsKey` is computed from again on read. */
  deals: DealsConfig;
  builtAt: number;
  seed: T;
}

/** Where a record lives. Plain ids are kept readable; anything else is hashed. */
export function seedRecordKey(kind: SeedKind, page: string): string {
  const plain = /^[a-z0-9][a-z0-9._-]{0,119}$/.test(page) && !page.includes("..");
  return `page-seed/${kind}/${plain ? page : `h-${hash64(page)}`}.json`;
}

/** Two FNV-1a passes with different seeds: 64 bits, enough for a key; the record checks the rest. */
function hash64(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/** The build this Worker is, or null when it cannot say — and then nothing is kept. */
export function knownBuild(): string | null {
  const build = buildCommit();
  return build && build !== BUILD_COMMIT_UNKNOWN ? build : null;
}

/**
 * Is this kept record still exactly what a fresh build would draw?
 * See the file comment for why each condition is there.
 */
export function seedRecordIsCurrent<T>(
  record: SeedRecord<T> | null | undefined,
  expect: { kind: SeedKind; page: string; rev: number; build: string | null; now?: number },
): record is SeedRecord<T> {
  if (!record || typeof record !== "object") return false;
  const now = expect.now ?? Date.now();
  if (record.shape !== SEED_RECORD_SHAPE) return false;
  if (record.kind !== expect.kind || record.page !== expect.page) return false;
  if (!(expect.rev > 0) || record.rev !== expect.rev) return false;
  if (!expect.build || record.build !== expect.build) return false;
  if (!Number.isFinite(record.builtAt) || record.builtAt > now + 60_000) return false;
  if (now - record.builtAt >= SEED_RECORD_MAX_AGE_MS) return false;
  if (!record.deals || typeof record.deals !== "object") return false;
  if (dealsCacheKey(record.deals, now) !== record.dealsKey) return false;
  return record.seed != null;
}

/**
 * Whether a record built now with these deals could be read back at all.
 *
 * A deal that runs by the clock keys the catalogue to a five-minute window,
 * and a record kept for one would be rewritten every five minutes for every
 * page that is visited — R2 bills each write. Category pages are few enough
 * for that; product pages are not, and they are only kept when the deals do
 * not move with the clock.
 */
export function dealsMoveWithTheClock(deals: DealsConfig): boolean {
  return dealsCacheKey(deals, 0) !== dealsCacheKey(deals, 300_000);
}

/**
 * The current catalogue revision: one indexed read of a one-row table.
 *
 * 0 when it cannot be read — no D1 here, the table not made yet, an error —
 * and 0 means "unknown", which no kept record ever matches.
 */
export async function readCurrentRevision(): Promise<number> {
  try {
    const row = await d1First<{ rev: number | null }>(`SELECT MAX(rev) as rev FROM store_rev`);
    const rev = Number(row?.rev ?? 0);
    return Number.isFinite(rev) && rev > 0 ? rev : 0;
  } catch {
    return 0;
  }
}

function bucket(): R2Like | undefined {
  try {
    return getPrivateBucket();
  } catch {
    return undefined;
  }
}

/** The record kept for this page, whatever its revision — or null. */
export async function readSeedRecord<T>(kind: SeedKind, page: string): Promise<SeedRecord<T> | null> {
  const store = bucket();
  if (!store || !knownBuild()) return null;
  try {
    const object = await store.get(seedRecordKey(kind, page));
    if (!object) return null;
    if (typeof object.size === "number" && object.size > SEED_RECORD_MAX_BYTES) return null;
    return JSON.parse(await object.text()) as SeedRecord<T>;
  } catch {
    return null;
  }
}

/** Keeps a record for the pages that follow, anywhere. Never throws. */
export async function writeSeedRecord<T>(record: SeedRecord<T>): Promise<boolean> {
  const store = bucket();
  if (!store || !record.build || record.build !== knownBuild() || !(record.rev > 0)) return false;
  try {
    const body = JSON.stringify(record);
    if (body.length > SEED_RECORD_MAX_BYTES) return false;
    await store.put(seedRecordKey(record.kind, record.page), body, {
      httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
    });
    return true;
  } catch (error) {
    console.warn("[page-seed:record_write_failed]", record.kind, error);
    return false;
  }
}

/**
 * Lets work started for this page finish after the page has gone out.
 *
 * `server.ts` hands the Worker's execution context to the framework as
 * request context, and the framework keeps that in its own async-local store
 * — which is how this reaches `ctx.waitUntil` without a global. Outside a
 * Worker (tests, a local Node process) there is no such context, and the work
 * simply runs as an ordinary promise.
 */
export function keepAlive(work: Promise<unknown>): void {
  const settled = work.catch(() => undefined);
  try {
    const context = getGlobalStartContext() as
      | { ctx?: { waitUntil?: (promise: Promise<unknown>) => void } }
      | undefined;
    context?.ctx?.waitUntil?.(settled);
  } catch {
    // No request context: nothing to extend.
  }
}
