import { normalizePromotions, type PromotionsData } from "./promotions";
import { d1First } from "./d1.server";
import { keepAlive } from "./page-seed-store.server";
import { withinDeadline } from "./seed-deadline.server";

// Read only the public offer flags. The general store reader also initializes
// unrelated tables. Keep it for older, missing and multi-part documents.
export async function readPublicPromotions(): Promise<PromotionsData> {
  const row = await d1First<{ flags: string | null }>(
    `SELECT CASE WHEN json_type(value, '$.promotions') = 'object' THEN json_extract(value, '$.promotions') END AS flags
       FROM store_kv WHERE key = 'store:content' AND value <> ''
       AND NOT EXISTS (SELECT 1 FROM store_kv WHERE key GLOB 'store:content#[0-9]*')`,
  ).catch(() => undefined);
  if (row) {
    return normalizePromotions(
      typeof row.flags === "string" && row.flags.startsWith("{")
        ? JSON.parse(row.flags)
        : undefined,
    );
  }
  const { getStoreMeta } = await import("./db.server");
  const store = await getStoreMeta();
  return normalizePromotions((store as { content?: { promotions?: unknown } }).content?.promotions);
}

/* ------------------------------- promotions ------------------------------- */

/**
 * How long the home page waits for the offer switches.
 */
export const PROMOTIONS_SEED_DEADLINE_MS = 150;

/**
 * The last answer this Cloudflare location read, kept in its cache.
 *
 * A cold isolate seldom reads the settings inside the deadline (Google's
 * phone test on 2026-12-05: the home page went out with a grey box where the
 * hero goes, and the slide was drawn only after the JavaScript and
 * `/api/promotions` had run, seconds later). Only then is this read, and what
 * it gives is marked as possibly old: the browser asks `/api/promotions` again
 * as the page starts, so a switch changed meanwhile is right a moment later.
 */
type EdgeCache = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};
const edgeCache = (): EdgeCache | undefined =>
  (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;

/** Bumped when the shape of PromotionsData changes. */
const PROMOTIONS_EDGE_KEY = "https://banan.to/__edge/page-seed/promotions/v1";
/** A cache read is a millisecond or two; never let it hold the page. */
const PROMOTIONS_EDGE_DEADLINE_MS = 50;
/** What this isolate last kept, so an unchanged answer is not written again. */
let promotionsKept: string | null = null;

async function keepPromotionsAtEdge(promotions: PromotionsData): Promise<void> {
  const cache = edgeCache();
  const body = JSON.stringify(promotions);
  if (!cache || body === promotionsKept) return;
  await cache.put(
    new Request(PROMOTIONS_EDGE_KEY),
    new Response(body, {
      headers: { "content-type": "application/json", "cache-control": "max-age=86400" },
    }),
  );
  promotionsKept = body;
}

async function promotionsFromEdge(): Promise<PromotionsData | null> {
  const cache = edgeCache();
  if (!cache) return null;
  const hit = await cache.match(new Request(PROMOTIONS_EDGE_KEY));
  return hit ? normalizePromotions(await hit.json()) : null;
}

export interface PromotionsSeed {
  promotions: PromotionsData;
  /** False when it is this location's last answer, not one read just now. */
  fresh: boolean;
}

/** The offer switches exactly as `/api/promotions` answers them, or null. */
export async function promotionsSeed(): Promise<PromotionsSeed | null> {
  const read = readPublicPromotions();
  keepAlive(read.then(keepPromotionsAtEdge));
  const promotions = await withinDeadline(read, PROMOTIONS_SEED_DEADLINE_MS);
  if (promotions) return { promotions, fresh: true };
  const kept = await withinDeadline(promotionsFromEdge(), PROMOTIONS_EDGE_DEADLINE_MS);
  return kept ? { promotions: kept, fresh: false } : null;
}

/** For tests: forget what this isolate has kept. */
export function resetPromotionsSeedForTests(): void {
  promotionsKept = null;
}
