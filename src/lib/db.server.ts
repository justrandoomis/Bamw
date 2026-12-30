import { advanceHomeRow, decodeHomeRow, HOME_SNAPSHOT_SQL, HOME_ROW, homeRow, type HomeChange } from "./home-row.server";
import type { Product } from "./types";
import { randomAvatar, randomDisplayName } from "./avatars";
import { readMessageRow } from "./chat-message-row";
import { DELIVERY_OTP_TTL_MINUTES, deliveryOtpExpiry } from "./delivery-otp";
import { expiryFor, hasExpired } from "./thread-lifecycle";
import { randomId, hashPassword } from "./crypto.server";
import {
  d1All as d1RawAll,
  d1First as d1RawFirst,
  d1Run as d1RawRun,
  d1RunChanges,
  ensureSchema,
  ensureUsersSchema,
  getD1,
} from "./d1.server";
import { codePlaceholderEmail, normalizePhone, arePhonesEqual } from "./phone";
import { listKeys, mutateJson, readJson, writeJson } from "./storage.server";
import { productIndexStatements, readProductIndexFingerprints } from "./product-index.server";
import { sendWhatsappMessage } from "./whatsapp.server";
import { getUserTelegramChatId } from "./telegram-notifications.server";
import { escapeHtml, sendTelegramMessage, telegramPublicOrigin } from "./telegram.server";
import { listingPrice } from "./productPricing";
import { isVisibleToPublic } from "./purchasable";
import { memberMessagePreview } from "./memberMessagePreview";
import { allowsNotification } from "./notification-preferences";
import { isOwnerAccount } from "./owner-auth.server";
import {
  type AdminAvailabilityConfig,
  type AdminAvailabilityStatus,
  checkAdminAvailability,
  DEFAULT_AVAILABILITY_CONFIG,
} from "./admin-availability";
import { dedupeDevicePerformance, getDevicePerformanceList } from "./devicePerformance";
import { normalizeProductOption, normalizeProductType } from "./productOptionDescriptions";
import { isUnderMaintenance } from "./maintenance";
import { joinShared, STORE_WAIT_MS } from "./shared-wait.server";
import { isDollarRechargeMethod, rechargeCredit } from "./exchange-rate";
export {
  isOwnerAccount,
  isOwnerEmail,
  isOwnerPhone,
  verifiedOwnerIdentity,
} from "./owner-auth.server";
export type { AdminAvailabilityConfig, AdminAvailabilityStatus };
export { checkAdminAvailability, DEFAULT_AVAILABILITY_CONFIG };

import type {
  Address,
  BananCode,
  ChatMessage,
  Gender,
  Order,
  PublicUser,
  StoreDoc,
  Thread,
  User,
  UserSettings,
  WalletRechargeRequest,
  RechargeRequestWithUser,
  RechargeMethod,
  RechargeStatus,
  WalletTransaction,
  WalletTransactionKind,
  ProductReview,
  ReviewStatus,
  Coupon,
  BananaLedgerEntry,
  BananaMarketOffer,
  BananaRedemptionOffer,
  BananaBot,
  StoreBanner,
  StoreGuide,
  ProblemSolution,
  GameRequest,
  DiscTrade,
  AuditLog,
  StoreNotification,
} from "./types";
import { ADMIN_FINISHED_ORDER_STATUSES, ORDER_STATUSES } from "./types";

/**
 * Executes multiple D1 statements in a single batch transaction.
 * Falls back to sequential execution in non-D1 environments.
 */
export async function d1Batch(sqls: { sql: string; params: unknown[] }[], options?: { atomic: boolean }) {
  const db = getD1();
  if (db && db.batch) {
    // `.bind()` with no arguments is not accepted by every D1 adapter, and a
    // parameterless statement (a plain DELETE) is a legitimate batch member.
    const stmts = sqls.map((s) =>
      s.params.length ? db.prepare(s.sql).bind(...s.params) : db.prepare(s.sql),
    );
    return db.batch(stmts);
  } else {
    if (options?.atomic) throw new Error("Transactional D1 batch required");
    for (const s of sqls) {
      await d1RawRun(s.sql, ...s.params);
    }
    return [];
  }
}

/**
 * Store an in-app notice for one member.
 *
 * The table has `type` and `reference_id`; it has never had a `link` column.
 * This function wrote `link`, so every insert failed with "no such column" and
 * no in-app notification was ever stored — the failure was invisible because a
 * second, losing `CREATE TABLE IF NOT EXISTS notifications` elsewhere in the
 * schema described the shape this code was written against. That duplicate is
 * gone, and `schema-coverage.test.ts` now holds this honest.
 */
export async function createNotification(
  userId: string,
  title: string,
  body: string,
  link?: string,
  type = "general",
) {
  await d1RawRun(
    `INSERT INTO notifications (id, user_id, title, body, type, reference_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    randomId("ntf"),
    userId,
    title,
    body,
    type,
    link || null,
    new Date().toISOString(),
  );
}

export async function createAuditLog(
  actorId: string,
  action: string,
  entityType?: string,
  entityId?: string,
  oldVal?: any,
  newVal?: any,
  details?: any,
) {
  await d1RawRun(
    `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, old_value, new_value, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomId("aud"),
    actorId,
    action,
    entityType || null,
    entityId || null,
    oldVal ? JSON.stringify(oldVal) : null,
    newVal ? JSON.stringify(newVal) : null,
    details ? JSON.stringify(details) : null,
    new Date().toISOString(),
  );
}

// Export raw D1 helpers for use in other server routes
export const d1All = d1RawAll;
export const d1First = d1RawFirst;
export async function d1Run(
  sql: string,
  ...binds: unknown[]
): Promise<{ meta: { changes: number } }> {
  const changes = await d1RunChanges(sql, ...binds).catch(() => 0);
  return { meta: { changes } };
}
export const d1Execute = d1RawRun;
export { randomId, hashPassword } from "./crypto.server";

const STORE_KEY = "store.json";
const USERS_KEY = "users.json";
const ORDER_INDEX_KEY = "orders/index.json";
const THREAD_INDEX_KEY = "threads/index.json";

export const emptyStore: StoreDoc = {
  banners: [],
  products: [],
  categories: [],
  musicList: [],
  notifications: [],
  settings: {},
  quickReplies: [],
  autoReplies: {
    onlineIntro: "مرحباً بك! فريق الدعم متصل الآن وسيرد عليك خلال دقائق.",
    offlineIntro: "مرحباً بك! فريق الدعم غير متصل حالياً، اترك رسالتك وسيتم الرد قريباً.",
  },
  adminPresence: { online: false },
  paymentMethods: [],
  visits: 0,
  views: 0,
  gameRequests: [],
  discTrades: [],
  problemSolutions: [],
};

const defaultSettings: UserSettings = {
  language: "ar",
  theme: "light",
  soundEnabled: true,
  musicEnabled: true,
};

/** True when running on Cloudflare with the D1 binding available. */
export async function d1Ready() {
  if (!getD1()) return false;
  // When D1 is configured, schema/query failures must fail closed. Silently
  // falling back to JSON storage here creates a split-brain production store.
  await Promise.all([ensureSchema(), ensureUsersSchema()]);
  return true;
}

function parse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/* ---------------------------------- store --------------------------------- */

/**
 * The store document is one large JSON blob (the whole catalogue). Reading it
 * from D1 costs a full round trip, so keep the last copy in the isolate for a
 * few seconds and let bursts of requests share a single read.
 */
let storeCache: { doc: StoreDoc; at: number } | undefined;
let storeInFlight: Promise<StoreDoc> | undefined;
let storeCacheVersion = 0;
const STORE_TTL_MS = 60_000;

export function getStoreCacheVersion(): number {
  return storeCacheVersion;
}

/**
 * Does this isolate hold a catalogue snapshot young enough that `getStore()`
 * answers it after at most one revision check?
 *
 * Asked by the server render of a product page (src/lib/page-seed.server.ts),
 * which on a cold isolate would rather read one small stored record than wait
 * seconds for the whole catalogue. Reads nothing.
 */
export function hasStoreSnapshot(): boolean {
  const cached = storeCache;
  return Boolean(cached && Date.now() - cached.at < STORE_TTL_MS);
}

/*
  The revision each catalogue document was read at — only for documents built
  from D1's own rows. A document recovered from somewhere else (the game
  catalogue, a file) has none, and a caller that keeps a record of it anywhere
  lasting must not keep that one.
*/
const storeDocRevisions = new WeakMap<object, number>();

/**
 * The `store_rev` read alongside this document's rows, or 0 when it is not
 * known. See {@link hasStoreSnapshot} for who asks.
 */
export function storeDocRevision(doc: StoreDoc | null | undefined): number {
  if (!doc || typeof doc !== "object") return 0;
  return storeDocRevisions.get(doc) ?? 0;
}

export function invalidateStoreCache() {
  storeCache = undefined;
  storeInFlight = undefined;
  // The metadata snapshot is a projection of the same rows, so a write that
  // invalidates one has to invalidate the other or the two disagree.
  storeMetaCache = undefined;
  storeMetaInFlight = undefined;
  storeCacheVersion++;
}

/**
 * "This store is empty because the read failed", as distinct from "this store
 * is empty".
 *
 * Nothing downstream could tell those apart. A failed catalogue read was
 * swallowed into an empty row set, `getStore` returned `emptyStore`, and
 * `/api/data` served it as a perfectly good 200 — which the edge then cached
 * for five seconds and the service worker kept for six hours. The storefront
 * drew its section headings over nothing, with no error and no retry, because
 * as far as every layer knew the shop genuinely had no products.
 *
 * The marker is a symbol so it cannot reach a customer: `JSON.stringify`
 * ignores symbol keys, and it is defined non-enumerable so a spread of the
 * document does not carry it either. Callers ask {@link isStoreDegraded}.
 */
export const STORE_DEGRADED = Symbol.for("bananto.store.degraded");

/** Whether this document is a failure dressed as an empty catalogue. */
export function isStoreDegraded(store: unknown): boolean {
  if (!store || typeof store !== "object") return false;
  return (store as Record<symbol, unknown>)[STORE_DEGRADED] === true;
}

function asDegraded(doc: StoreDoc): StoreDoc {
  return Object.defineProperty({ ...doc }, STORE_DEGRADED, {
    value: true,
    enumerable: false,
  }) as StoreDoc;
}

/**
 * D1 rejects single column values above ~1MB, and the catalogue blob passed
 * that ceiling once products carried full hub data. The heavy sections are
 * therefore stored in their own rows (and split into chunks when a single
 * section is still too big), so saving a product never fails on size.
 */
const HEAVY_SECTIONS = ["products", "banners", "content", "bundles"] as const;
const CHUNK_LIMIT = 400_000;

export function isValidProductRecord(item: unknown): item is Product {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const p = item as Record<string, unknown>;
  const id =
    typeof p.id === "string" ? p.id.trim() : typeof p.id === "number" ? String(p.id).trim() : "";
  if (!id) return false;

  // Exclude known non-product sub-objects (like option ids, type ids, feature fragments)
  if (id.startsWith("opt_") || id.startsWith("typ_") || id.startsWith("feat_")) {
    return false;
  }

  const title =
    (typeof p.title === "string" && p.title.trim()) ||
    (typeof p.titleEn === "string" && p.titleEn.trim()) ||
    (typeof p.titleAr === "string" && p.titleAr.trim()) ||
    (typeof p.english_name === "string" && p.english_name.trim()) ||
    (typeof p.canonical_name === "string" && p.canonical_name.trim()) ||
    (typeof p.name === "string" && p.name.trim()) ||
    (typeof p.slug === "string" && p.slug.trim());

  if (!title) return false;

  return true;
}

const KNOWN_GAME_COVERS: Record<string, string> = {
  prd_ca9a9392db394624: "https://art.gametdb.com/switch/cover/US/AC4NA.jpg",
  prd_ebcb11cda2854251: "https://art.gametdb.com/switch/cover/US/AKZRA.jpg",
  prd_ed0f0c2742ab46d8: "https://art.gametdb.com/switch/cover/US/A24MA.jpg",
  prd_032470e4f7dd4cf0:
    "https://gamesdb-images.launchbox.gg/r2_a1a586f9-c64e-4401-9fa0-073209704dbe.jpg",
  prd_6e23a34819ac4bc6:
    "https://assets.nintendo.com/image/upload/ar_16:9,b_auto:border,c_lpad/b_white/f_auto/q_auto/dpr_1.5/store/software/switch2/70010000101665/3a8331b2f7b73d1fdb9b92dd9afdb2aff9602f1d89a9cfa171bf2561e480076e",
  prd_91e34a020d374ca5:
    "https://cdn.switch-images-julio.com/file/switch-images-julio/A7HLA/front.png",
  prd_6143c4166fc84049:
    "https://cdn.essential-japan.com/wp-content/uploads/2025/09/super-mario-galaxy-1-2-switch-2.webp",
  prd_7037e22716fa4681:
    "https://www.jnlgame.com/cdn/shop/files/71-VuMoP_vL.jpg?v=1772148408&width=5760",
  prd_7415614215294c49:
    "https://www.nintendo.com/my/games/switch2/aaaca/assets/img/product-img.jpg",
  prd_34be2de35cbe4d6b:
    "https://www.nintendo.com/ph/games/switch2/aaaaa/assets/img/product/package.webp",
  prd_3c36dc21c4964b5e: "https://www.nintendo.com/my/games/switch2/aadla/img/package.jpg",
  prd_10cbc863226547e2: "https://art.gametdb.com/switch/cover/US/AXN7A.jpg",
  prd_c5e13fa3f0c84edd:
    "https://cdn.switch-images-julio.com/file/switch-images-julio/AZ89A/front.png",
  prd_0dbec174d9834d8e: "https://art.gametdb.com/switch/cover/US/AAAAA.jpg",
  prd_8305beacb7f14685: "https://art.gametdb.com/switch/cover/US/AAACA.jpg",
};

function fixDisplayUrl(url?: string | null): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  const trimmed = url.trim();
  const julioMatch = /switch-images-julio\.com\/.*\/display\/index\.html\?code=([A-Z0-9]+)/i.exec(
    trimmed,
  );
  if (julioMatch && julioMatch[1]) {
    return `https://cdn.switch-images-julio.com/file/switch-images-julio/${julioMatch[1]}/front.png`;
  }
  return trimmed;
}

/**
 * Objects this function has itself produced.
 *
 * `loadStore` normalises every product on the way out of D1 (line ~705), then
 * normalises the same objects again at the section sweep (~817), and
 * `persistStore` normalises them a third time before writing (~976). Passes two
 * and three run over records that pass one already produced: the function is a
 * fixed point on its own output, so they cost a full rebuild of the catalogue —
 * three per import batch — and change nothing.
 *
 * Identity is the check, not a flag on the record: nothing is written to the
 * product, so nothing about what a product *contains* changes. Any object this
 * function did not mint — a record straight from JSON.parse, a granular
 * overlay, a listing `buildListing` just built, an admin's edited copy — is
 * absent from the set and is normalised exactly as before. A `WeakSet` holds no
 * strong reference, so a catalogue that goes out of scope is still collected.
 */
const alreadyNormalized = new WeakSet<object>();

export function normalizeProductRecord(p: any): Product {
  if (p && typeof p === "object" && alreadyNormalized.has(p)) return p as Product;
  if (!p || typeof p !== "object") {
    return {
      id: `prod_${Date.now()}`,
      title: "منتج بدون اسم",
      titleEn: "Untitled Product",
      slug: `prod-${Date.now()}`,
      price: 0,
      cost: 0,
      stock: 0,
      options: [],
      types: [],
      editions: [],
      dlcs: [],
      images: [],
      gallery: [],
      boxContents: [],
      modes: [],
    } as unknown as Product;
  }

  const id = String(p.id || "").trim();
  const rawTitle =
    (typeof p.title === "string" && p.title.trim()) ||
    (typeof p.titleAr === "string" && p.titleAr.trim()) ||
    (typeof p.name === "string" && p.name.trim()) ||
    (typeof p.titleEn === "string" && p.titleEn.trim()) ||
    (typeof p.english_name === "string" && p.english_name.trim()) ||
    (typeof p.canonical_name === "string" && p.canonical_name.trim()) ||
    id;

  const rawTitleEn =
    (typeof p.titleEn === "string" && p.titleEn.trim()) ||
    (typeof p.english_name === "string" && p.english_name.trim()) ||
    (typeof p.canonical_name === "string" && p.canonical_name.trim()) ||
    rawTitle;

  const title = rawTitle;
  const titleEn = rawTitleEn;
  const slug =
    typeof p.slug === "string" && p.slug.trim()
      ? p.slug.trim()
      : typeof p.id === "string" && p.id.trim()
        ? p.id.trim()
        : `product-${Date.now().toString(36)}`;

  const createdAt =
    p.createdAt ||
    p.created_at ||
    p.created_time ||
    p.createdTime ||
    (id.startsWith("prd_") ? new Date().toISOString() : undefined);
  const updatedAt = p.updatedAt || p.updated_at || createdAt || new Date().toISOString();

  // Normalize image fields and inject verified covers for known catalogue games
  const knownCover = KNOWN_GAME_COVERS[id];
  const boxFront = fixDisplayUrl(
    p.box_front_url || p.boxFrontUrl || (knownCover ? knownCover : undefined),
  );
  const coverUrl = fixDisplayUrl(
    p.coverUrl || p.cover_front_url || p.cover_box_url || (knownCover ? knownCover : undefined),
  );
  const cartridgeImage = fixDisplayUrl(p.cartridgeImage);
  const coverImage = fixDisplayUrl(p.coverImage);
  const image = fixDisplayUrl(p.image || boxFront || coverUrl || knownCover);

  const out = {
    ...p,
    id,
    title,
    titleEn,
    slug,
    ...(boxFront ? { box_front_url: boxFront, boxFrontUrl: boxFront } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    ...(cartridgeImage ? { cartridgeImage } : {}),
    ...(coverImage ? { coverImage } : {}),
    ...(image ? { image } : {}),
    price: Number(p.price) || 0,
    cost: Number(p.cost) || 0,
    stock: Number(p.stock) || 0,
    sales: Number(p.sales) || 0,
    status: p.status || "نشط",
    isActive: p.isActive !== false,
    isHidden: p.isHidden === true,
    categoryId: p.categoryId || p.category || "cat_nintendo",
    category: p.category || p.categoryId || "cat_nintendo",
    createdAt,
    created_at: createdAt,
    updatedAt,
    updated_at: updatedAt,
    options: Array.isArray(p.options)
      ? p.options.filter(Boolean).map((o: any) => normalizeProductOption(o))
      : [],
    types: Array.isArray(p.types)
      ? p.types.filter(Boolean).map((t: any) => normalizeProductType(t))
      : Array.isArray(p.variants)
        ? p.variants.filter(Boolean).map((t: any) => normalizeProductType(t))
        : [],
    editions: Array.isArray(p.editions)
      ? p.editions.filter(Boolean).map((e: any) => normalizeProductType(e))
      : [],
    dlcs: Array.isArray(p.dlcs) ? p.dlcs.filter(Boolean) : [],
    images: Array.isArray(p.images) ? p.images.filter(Boolean) : [],
    gallery: Array.isArray(p.gallery) ? p.gallery.filter(Boolean) : [],
    boxContents: Array.isArray(p.boxContents) ? p.boxContents.filter(Boolean) : [],
    modes: Array.isArray(p.modes) ? p.modes.filter(Boolean) : [],
    ...(p.devicePerformance || p.device_performance
      ? { devicePerformance: dedupeDevicePerformance(getDevicePerformanceList(p)) }
      : {}),
  };
  alreadyNormalized.add(out);
  return out;
}

function chunkJson(value: unknown): string[] {
  const raw = JSON.stringify(value ?? null);
  if (raw.length <= CHUNK_LIMIT) return [raw];
  const parts: string[] = [];
  for (let i = 0; i < raw.length; i += CHUNK_LIMIT) parts.push(raw.slice(i, i + CHUNK_LIMIT));
  return parts;
}

/**
 * Safely parse JSON array data, with automatic recovery/salvaging for truncated or slightly corrupted JSON.
 */
function parseArraySafely<T>(raw: string, fallback: T[] = []): T[] {
  if (!raw || typeof raw !== "string" || !raw.trim()) return fallback;
  const trimmed = raw.trim();
  try {
    const result = JSON.parse(trimmed);
    if (Array.isArray(result)) return result as T[];
    if (result && typeof result === "object") return [result as unknown as T];
  } catch (err) {
    console.warn("[parseArraySafely:attempting_salvage]", err);
  }

  // Robust object scanner to salvage all valid items even if some elements or boundaries are broken
  const items: T[] = [];
  let pos = 0;
  while (pos < trimmed.length) {
    const nextStart = trimmed.indexOf('{"', pos);
    if (nextStart === -1) break;

    let depth = 0;
    let inString = false;
    let escape = false;
    let foundEnd = -1;

    for (let i = nextStart; i < Math.min(trimmed.length, nextStart + 600000); i++) {
      const char = trimmed[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (char === "\\") {
        escape = true;
        continue;
      }
      if (char === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (char === "{") depth++;
      else if (char === "}") {
        depth--;
        if (depth === 0) {
          foundEnd = i;
          break;
        }
      }
    }

    if (foundEnd !== -1) {
      const candidate = trimmed.slice(nextStart, foundEnd + 1);
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object") {
          items.push(parsed as T);
        }
        pos = foundEnd + 1;
      } catch {
        pos = nextStart + 1;
      }
    } else {
      pos = nextStart + 1;
    }
  }

  return items.length > 0 ? items : fallback;
}

/**
 * Visit/view counters live in their own `store_kv` rows rather than inside the
 * store blob. Tracking a page view used to go through `updateStore()`, which
 * rewrites the entire catalogue (products, banners, content, bundles — hundreds
 * of KB) on every single hit and could clobber a concurrent admin edit. They are
 * overlaid onto the loaded document below so readers still see `store.visits`
 * and `store.views` exactly as before.
 */
const COUNTER_KEYS = { visits: "analytics:visits", views: "analytics:views" } as const;

/**
 * The revision the loaded document was read at.
 *
 * A write is only accepted when the catalogue has not moved since; see
 * `persistStore`. Kept beside the cached document rather than inside it so the
 * shape handed to callers never changes.
 */
let storeRev = 0;

/** Like `readStoreRev`, but a failed read throws instead of reading as 0. */
async function readStoreRevStrict(): Promise<number> {
  const row = await d1RawFirst<{ rev: number | null }>(`SELECT MAX(rev) as rev FROM store_rev`);
  return Number(row?.rev ?? 0);
}

async function readStoreRev(): Promise<number> {
  try {
    const row = await d1RawFirst<{ rev: number | null }>(`SELECT MAX(rev) as rev FROM store_rev`);
    return Number(row?.rev ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Everything except the catalogue.
 *
 * `store:products#NNN` chunks are 400 KB apiece and the per-product overlay
 * rows are the rest of the document; together they are almost all of it. A
 * caller that only wants categories, banners or settings was still reading,
 * transferring, parsing and normalising the entire catalogue to get them —
 * which is why `/api/admin/store`, an endpoint that *deletes* `products` from
 * its own response, was timing out alongside the products endpoint.
 */
/*
  Key ranges, not LIKE.

  The old form (`key LIKE 'store:%' ... AND key NOT LIKE 'store:product:%'`)
  could not use the primary key, so D1 walked every row of `store_kv` —
  including the ~1,500 per-product rows it then threw away — and billed each
  one as a row read: 5.5 million reads a day for this query alone (Cloudflare
  D1 metrics, 2026-12-04), more than the free plan's whole daily allowance.
  Each branch below is a primary-key range that skips the product rows
  (`store:product:*`, `store:products`, `store:products#*`) without reading
  them. The LIKE filters stay as a guard on what the ranges return.
*/
/*
  One statement per range, not one compound SELECT.

  The six ranges used to be `UNION ALL`ed into a single statement, and D1
  refuses that: «too many terms in compound SELECT: SQLITE_ERROR» — D1 caps
  compound SELECTs below six terms. Every `getStoreMeta()` threw, so
  /api/promotions, the banana market's settings and everything else that reads
  the shop's settings without the catalogue answered 500 (seen on banan.to,
  2026-12-04). The ranges now go as one D1 batch — still one round trip, still
  primary-key ranges only — and are merged here.
*/
const NON_PRODUCT_ROW_RANGES = [
  `SELECT key, value FROM store_kv WHERE key = 'store'`,
  `SELECT key, value FROM store_kv WHERE key >= 'store:' AND key < 'store:product:'`,
  `SELECT key, value FROM store_kv WHERE key >= 'store:product;' AND key < 'store:products'`,
  `SELECT key, value FROM store_kv WHERE key > 'store:products' AND key < 'store:products#'`,
  `SELECT key, value FROM store_kv WHERE key >= 'store:products$' AND key < 'store;'`,
  `SELECT key, value FROM store_kv WHERE key >= 'analytics:' AND key < 'analytics;'`,
] as const;

/** The guard the LIKE filters used to be: no catalogue row gets through. */
function isNonProductRow(key: string): boolean {
  return (
    !key.startsWith("store:product:") && key !== "store:products" && !key.startsWith("store:products#")
  );
}

async function readNonProductRows(): Promise<{ key: string; value: string }[]> {
  type Row = { key: string; value: string };
  let rows: Row[];
  const db = getD1();
  if (db && typeof db.batch === "function") {
    const results = (await db.batch(NON_PRODUCT_ROW_RANGES.map((sql) => db.prepare(sql)))) as {
      results?: Row[];
    }[];
    rows = results.flatMap((result) => result?.results ?? []);
  } else {
    // An adapter without `batch` (local tooling): the same reads, one by one.
    rows = (await Promise.all(NON_PRODUCT_ROW_RANGES.map((sql) => d1RawAll<Row>(sql)))).flat();
  }
  return rows
    .filter((row) => isNonProductRow(row.key))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const ALL_ROWS_SQL = `SELECT key, value FROM store_kv WHERE key = 'store' OR key LIKE 'store:%' OR key LIKE 'analytics:%' ORDER BY key ASC`;

const STORE_REV_SQL = `SELECT MAX(rev) as rev FROM store_rev`;

/**
 * The catalogue's rows and its revision, read as one snapshot.
 *
 * They used to be two parallel reads. A save landing between them labelled
 * the old rows with the new revision, and everything keyed on that label —
 * the Worker's catalogue cache, the page records kept in R2 — then held the
 * old catalogue as if it were current until the next save. A D1 batch runs
 * as one transaction, so the rows and the number come from the same moment.
 *
 * Null when there is no batch (local tooling) or the batch fails — a missing
 * `store_rev` table fails the whole batch — and the caller then reads the two
 * the old way, as before.
 */
async function readRowsWithRevision(
  skipProducts: boolean,
): Promise<[{ key: string; value: string }[], number] | null> {
  type Row = { key: string; value: string };
  const db = getD1();
  if (!db || typeof db.batch !== "function") return null;
  const rowQueries = skipProducts ? NON_PRODUCT_ROW_RANGES : [ALL_ROWS_SQL];
  try {
    const results = (await db.batch([
      ...rowQueries.map((sql) => db.prepare(sql)),
      db.prepare(STORE_REV_SQL),
    ])) as { results?: unknown[] }[];
    if (!Array.isArray(results) || results.length !== rowQueries.length + 1) return null;
    const revRow = results[rowQueries.length]?.results?.[0] as { rev?: number | null } | undefined;
    const rev = Number(revRow?.rev ?? 0);
    let rows = results.slice(0, rowQueries.length).flatMap((r) => (r?.results ?? []) as Row[]);
    if (skipProducts) {
      rows = rows
        .filter((row) => isNonProductRow(row.key))
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    }
    return [rows, Number.isFinite(rev) ? rev : 0];
  } catch (error) {
    console.warn("[store:rows_with_rev_batch_failed]", error instanceof Error ? error.message : error);
    return null;
  }
}

async function loadStore(options?: {
  skipProducts?: boolean;
  onRev?: (rev: number) => void;
}): Promise<StoreDoc> {
  const skipProducts = options?.skipProducts === true;
  if (await d1Ready()) {
    /*
      A failed read is not an empty catalogue.

      This used to be `.catch(() => [])`, which turned a D1 timeout or a
      transient error into a store with no rows — and from there into a
      successful, cacheable, empty response that the storefront rendered as
      bare section headings. The error now travels; `getStore` decides what to
      serve instead (a stale snapshot when it has one) and marks the result
      when it has nothing.
    */
    const [allStoreRows, rev] =
      (await readRowsWithRevision(skipProducts)) ??
      (await Promise.all([
        (skipProducts
          ? readNonProductRows()
          : d1RawAll<{ key: string; value: string }>(ALL_ROWS_SQL)
        ).catch((err) => {
          throw new Error(
            `store_rows_unreadable: ${err instanceof Error ? err.message : String(err)}`,
            { cause: err },
          );
        }),
        readStoreRev(),
      ]));
    storeRev = rev;
    options?.onRev?.(rev);
    const base = allStoreRows.find((r) => r.key === "store");
    const doc = { ...emptyStore, ...parse<Partial<StoreDoc>>(base?.value, {}) } as Record<
      string,
      unknown
    >;

    /*
      A catalogue caught half-written.

      `persistStore` is one transaction only through the Worker's D1 binding.
      Over the REST API — every GitHub workflow — the statements run one by one:
      the chunks are deleted, then rewritten. A read in that window found the
      multi-part marker with no chunks (or a truncated set) and assembled the
      catalogue from the per-product rows alone: on 2026-11-05 `/api/health`
      counted 199 and 304 products for a shop of 1,715 while a workflow wrote.
      Such a read is marked, so it is never cached, never served as the shop,
      and never written back by a read-modify-write.
    */
    let productsIncomplete = false;

    // Process each heavy section from the fetched rows
    for (const section of HEAVY_SECTIONS) {
      if (skipProducts && section === "products") {
        doc.products = [];
        continue;
      }
      try {
        const chunkRegex = new RegExp(`^store:${section}#(\\d+)$`);
        const chunkRows = allStoreRows
          .map((r) => {
            const m = r.key.match(chunkRegex);
            return m && m[1] ? { index: parseInt(m[1], 10), key: r.key, value: r.value } : null;
          })
          .filter((c): c is { index: number; key: string; value: string } => c !== null);

        if (section === "products") {
          const marker = allStoreRows.find((r) => r.key === "store:products");
          const indices = [...new Set(chunkRows.map((r) => r.index))].sort((a, b) => a - b);
          const contiguous = indices.every((index, i) => index === i + 1);
          // The marker says "split into chunks" ("") but the chunks are gone or gapped.
          if (marker && marker.value === "" && (indices.length === 0 || !contiguous)) {
            productsIncomplete = true;
          }
        }

        let parsed: unknown;
        if (chunkRows.length > 0) {
          // Deduplicate chunks by numeric index
          const chunkMap = new Map<number, string>();
          for (const r of chunkRows) {
            chunkMap.set(r.index, r.value);
          }
          const sortedIndices = Array.from(chunkMap.keys()).sort((a, b) => a - b);
          const chunkedParts = sortedIndices.map((idx) => chunkMap.get(idx)!).join("");

          if (chunkedParts.trim()) {
            if (section === "content") {
              try {
                parsed = JSON.parse(chunkedParts);
              } catch {
                parsed = {};
              }
            } else {
              parsed = parseArraySafely(chunkedParts, []);
            }
          }

          // If joined chunks yielded empty or failed, salvage item-by-item from individual chunk rows
          if (
            (parsed === undefined || (Array.isArray(parsed) && parsed.length === 0)) &&
            section !== "content"
          ) {
            const salvagedFromChunks: any[] = [];
            for (const r of chunkRows) {
              if (r.value && r.value.trim()) {
                const items = parseArraySafely(r.value, []);
                if (Array.isArray(items) && items.length > 0) {
                  salvagedFromChunks.push(...items);
                }
              }
            }
            if (salvagedFromChunks.length > 0) {
              parsed = salvagedFromChunks;
              // Salvaged pieces of the catalogue are not the catalogue.
              if (section === "products") productsIncomplete = true;
              console.warn(
                `[store:load_section:chunk_salvage_success] section=${section} salvagedCount=${salvagedFromChunks.length}`,
              );
            }
          }
        }

        if (parsed === undefined || (Array.isArray(parsed) && parsed.length === 0)) {
          const baseRow = allStoreRows.find((r) => r.key === `store:${section}`);
          if (baseRow?.value && baseRow.value.trim()) {
            if (section === "content") {
              try {
                parsed = JSON.parse(baseRow.value);
              } catch (err) {
                console.warn(`[store:corrupt_content_isolated] section=${section}`);
                parsed = {};
              }
            } else {
              try {
                parsed = JSON.parse(baseRow.value);
              } catch (err) {
                const salvaged = parseArraySafely(baseRow.value, []);
                if (salvaged.length === 0) {
                  throw new Error(`store_section_unreadable:${section}`);
                }
                console.warn(
                  `[store:corrupt_section_salvaged] section=${section} salvagedCount=${salvaged.length}`,
                );
                parsed = salvaged;
              }
            }
          }
        }

        if (parsed !== undefined) {
          if (section === "products" && Array.isArray(parsed)) {
            const validProducts: Product[] = [];
            for (const item of parsed) {
              if (isValidProductRecord(item)) {
                validProducts.push(normalizeProductRecord(item));
              } else {
                console.warn(`[store:corrupt_product_isolated] Skipping invalid product record:`, {
                  id: (item as any)?.id,
                  title: (item as any)?.title,
                  type: typeof (item as any)?.title,
                });
              }
            }
            doc[section] = validProducts;
          } else {
            doc[section] = parsed;
          }
        }
      } catch (sectionErr) {
        console.error(`[store:load_section_failed] section=${section}`, sectionErr);
        if (
          sectionErr instanceof Error &&
          sectionErr.message.startsWith("store_section_unreadable")
        ) {
          throw sectionErr;
        }
        /*
          Emptying the failed section is fine for banners or bundles — the page
          loses a strip. For `products` it is the whole shop, and passing an
          empty array off as the catalogue is the fault this file exists to
          stop. It travels instead, so `getStore` can answer from its last good
          snapshot and mark the result if it has none.
        */
        if (section === "products") {
          throw new Error(
            `store_products_unreadable: ${sectionErr instanceof Error ? sectionErr.message : String(sectionErr)}`,
            { cause: sectionErr },
          );
        }
        doc[section] = section === "content" ? {} : [];
      }
    }

    // Load granular products and merge them
    try {
      const granularRows = skipProducts
        ? []
        : allStoreRows.filter((r) => r.key.startsWith("store:product:"));
      if (granularRows.length > 0) {
        if (!Array.isArray(doc.products)) {
          doc.products = [];
        }
        const granularProducts = granularRows
          .map((r) => {
            try {
              return JSON.parse(r.value);
            } catch {
              return null;
            }
          })
          .filter(Boolean);

        // Deduplicate: granular products overwrite chunked products
        const productsMap = new Map<string, any>();
        const existingIds = new Set((doc.products as any[]).map((p) => String(p?.id || "")));

        // 1. First add newly created granular products that aren't in base chunks yet (so they appear first!)
        for (const p of granularProducts) {
          if (p && p.id && !p._deleted && isValidProductRecord(p)) {
            const pid = String(p.id);
            if (!existingIds.has(pid)) {
              productsMap.set(pid, normalizeProductRecord(p));
            }
          }
        }

        // 2. Add base chunked products, overlaying any granular updates
        const granularMap = new Map<string, any>();
        for (const p of granularProducts) {
          if (p && p.id) {
            granularMap.set(String(p.id), p);
          }
        }

        for (const p of doc.products as any[]) {
          if (!p || !p.id) continue;
          const pid = String(p.id);
          const override = granularMap.get(pid);
          if (override) {
            if (!override._deleted && isValidProductRecord(override)) {
              productsMap.set(pid, normalizeProductRecord(override));
            }
          } else {
            productsMap.set(pid, p);
          }
        }

        doc.products = Array.from(productsMap.values());
      }
    } catch (err) {
      console.error(`[store:load_granular_products] failed`, err);
    }

    for (const [field, key] of Object.entries(COUNTER_KEYS)) {
      const row = allStoreRows.find((r) => r.key === key);
      if (!row) continue;
      const value = Number(row.value);
      if (Number.isFinite(value)) doc[field] = value;
    }

    // Ensure all sections are strictly sanitized arrays / objects
    const cleanList = <T>(list: unknown): T[] =>
      (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object") as T[];

    doc.products = cleanList<Product>(doc.products)
      .filter(isValidProductRecord)
      .map(normalizeProductRecord);

    // Only a full catalogue can need recovery. Metadata reads deliberately
    // leave products empty and must not load 2,000 game records instead.
    const currentProducts = doc.products as Product[];
    const productsFromRows = currentProducts.length > 0;
    if (!skipProducts && currentProducts.length === 0) {
      try {
        const catalogRows = await d1RawAll<any>(
          `SELECT id, game_id, title, english_name, canonical_name, slug, release_date, description_en, description_ar, publisher, developer, box_front_url, cover_front_url, cover_box_url, metacritic_score, genres, is_active FROM game_catalog WHERE is_active = 1 OR is_active IS NULL LIMIT 2000`,
        );
        if (catalogRows && catalogRows.length > 0) {
          const recoveredProducts: Product[] = [];
          for (const row of catalogRows) {
            const rowId =
              row.game_id ||
              row.id ||
              `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const rowTitle = row.title || row.canonical_name || row.english_name || "Game";
            const rowImg = row.box_front_url || row.cover_front_url || row.cover_box_url || "";
            let genres: string[] = [];
            try {
              genres = JSON.parse(row.genres || "[]");
            } catch {
              genres = [];
            }
            recoveredProducts.push(
              normalizeProductRecord({
                id: String(rowId),
                title: String(rowTitle),
                titleEn: String(row.english_name || rowTitle),
                titleAr: String(rowTitle),
                slug: String(row.slug || rowId),
                price: 0,
                cost: 0,
                stock: 10,
                image: rowImg,
                gallery: rowImg ? [rowImg] : [],
                description: String(row.description_ar || row.description_en || ""),
                categories: genres.length > 0 ? genres : ["games"],
                tags: genres,
              }),
            );
          }
          if (recoveredProducts.length > 0) {
            console.warn(`[store:recovered_from_game_catalog] Count=${recoveredProducts.length}`);
            doc.products = recoveredProducts;
          }
        }
      } catch (catErr) {
        console.warn(`[store:catalog_recovery_skipped]`, catErr);
      }
    }
    doc.categories = cleanList<any>(doc.categories).map((c: any) => ({
      ...c,
      id: String(c.id || ""),
      title: String(c.title || c.name || ""),
    }));
    doc.banners = cleanList(doc.banners);
    doc.bundles = cleanList<any>(doc.bundles).map((b: any) => ({
      ...b,
      gameIds: Array.isArray(b.gameIds) ? b.gameIds.filter(Boolean) : [],
    }));
    doc.musicList = cleanList(doc.musicList);
    doc.notifications = cleanList(doc.notifications);
    doc.gameRequests = cleanList(doc.gameRequests);
    doc.discTrades = cleanList(doc.discTrades);
    doc.problemSolutions = cleanList(doc.problemSolutions);
    doc.settings = doc.settings && typeof doc.settings === "object" ? doc.settings : {};

    if (productsIncomplete) {
      console.warn("[store:half_written_catalogue_read]", {
        products: (doc.products as unknown[]).length,
      });
      return asDegraded(doc as unknown as StoreDoc);
    }
    if (!skipProducts && productsFromRows && rev > 0) storeDocRevisions.set(doc, rev);
    return doc as unknown as StoreDoc;
  }
  return readJson<StoreDoc>(STORE_KEY, emptyStore);
}

/**
 * Bump the site counters without touching the catalogue.
 *
 * The increment happens inside the UPSERT so parallel hits add up instead of
 * overwriting each other. The first write seeds from whatever the store blob
 * already held, so existing totals carry over.
 */
export async function incrementSiteCounters(delta: {
  visits?: number;
  views?: number;
}): Promise<{ visits: number; views: number }> {
  const store = await getStore();
  const current = { visits: store.visits ?? 0, views: store.views ?? 0 };
  const next = {
    visits: current.visits + (delta.visits ?? 0),
    views: current.views + (delta.views ?? 0),
  };

  if (!(await d1Ready())) {
    await updateStore((doc) => ({ ...doc, ...next }));
    return next;
  }

  const now = new Date().toISOString();
  for (const [field, key] of Object.entries(COUNTER_KEYS) as ["visits" | "views", string][]) {
    const amount = delta[field] ?? 0;
    if (!amount) continue;
    await d1Execute(
      `INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = CAST(CAST(store_kv.value AS INTEGER) + ? AS TEXT),
         updated_at = excluded.updated_at`,
      key,
      String(next[field]),
      now,
      amount,
    );
  }

  // Keep the in-isolate cache coherent so the next reader does not serve a
  // stale total for the rest of the TTL.
  if (storeCache) storeCache = { doc: { ...storeCache.doc, ...next }, at: storeCache.at };
  return next;
}

class StoreConflictError extends Error {
  constructor() {
    super("store_revision_conflict");
  }
}

/**
 * Write the whole catalogue, atomically, and only if nobody else has.
 *
 * ## Why a revision guard
 *
 * The catalogue is one document, so every save rewrites all of it from the
 * snapshot the request started with. Two saves that overlap therefore do not
 * merge — the second one's snapshot simply does not contain the first one's
 * change, and writing it erases that change. Across Workers isolates, each with
 * its own read cache, this is not a rare race: a product created a moment ago
 * disappears, and a product deleted a moment ago comes back.
 *
 * `store_rev` closes it. Every write inserts the next revision number, and the
 * primary key makes a second writer at the same revision fail rather than
 * overwrite. The failure rolls back the whole batch, and `updateStore` re-reads
 * and re-applies the change to the newer catalogue.
 *
 * ## Why one batch
 *
 * The base row, four heavy sections and their chunk cleanups are a dozen
 * statements. Run one at a time, a failure halfway leaves a catalogue whose
 * sections disagree — products from the new save, bundles from the old. D1's
 * `batch` runs them in a single transaction, so the store either moves forward
 * completely or not at all.
 */
async function persistStore(next: StoreDoc, expectedRev: number): Promise<number> {
  const now = new Date().toISOString();
  const nextRev = expectedRev + 1;
  const statements: { sql: string; params: unknown[] }[] = [];

  // Ensure products are completely valid and normalized before persisting to D1
  if (Array.isArray(next.products)) {
    const cleanProducts: Product[] = [];
    for (const p of next.products) {
      if (isValidProductRecord(p)) {
        cleanProducts.push(normalizeProductRecord(p));
      } else {
        console.error(
          `[store:persist_corrupt_product_prevented] Filtered out invalid product before persist:`,
          {
            id: (p as any)?.id,
            title: (p as any)?.title,
          },
        );
      }
    }
    next = {
      ...next,
      products: cleanProducts,
    };
  }

  /*
    The guard, first: a duplicate primary key aborts the transaction before any
    catalogue row is touched. An UPDATE ... WHERE would report zero changes and
    let the rest of the batch commit regardless, which is exactly the overwrite
    this exists to prevent.
  */
  statements.push({
    sql: `INSERT INTO store_rev (rev, updated_at) VALUES (?, ?)`,
    params: [nextRev, now],
  });

  const write = (key: string, value: string) =>
    statements.push({
      sql: `INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      params: [key, value, now],
    });

  const base = { ...(next as unknown as Record<string, unknown>) };
  for (const section of HEAVY_SECTIONS) delete base[section];
  write("store", JSON.stringify(base));
  // Commit the first screen with its catalogue, independent of Worker or R2 caches.
  const shelf = JSON.stringify(homeRow(next, nextRev));
  if (new TextEncoder().encode(shelf).length <= 400_000) write(HOME_ROW, shelf);

  for (const section of HEAVY_SECTIONS) {
    const parts = chunkJson((next as unknown as Record<string, unknown>)[section]);
    // Always clear old chunks for this section to prevent stale or duplicate chunk keys
    statements.push({
      sql: `DELETE FROM store_kv WHERE key LIKE ?`,
      params: [`store:${section}#%`],
    });

    if (parts.length === 1) {
      write(`store:${section}`, parts[0]!);
    } else {
      // Multi-part payloads are stored as `store:section#001…` so the loader can
      // stitch them back together in order.
      write(`store:${section}`, "");
      for (let i = 0; i < parts.length; i++) {
        write(`store:${section}#${String(i + 1).padStart(3, "0")}`, parts[i]!);
      }
    }
  }

  /*
    The admin listing projection, in the same batch as the catalogue it
    describes. Committing them together is what makes the projection safe to
    read as authoritative: it cannot exist without the products it came from,
    and a failed catalogue write leaves neither behind.

    Only the rows that changed. A save edits one product; rewriting the whole
    table to reflect it would be hundreds of statements on every save, because
    D1 caps a statement at 100 bound variables and a projection row is 27 of
    them. Reading the current fingerprints costs one narrow indexed scan and
    turns a typical save into a single INSERT OR REPLACE.
  */
  const currentIndex = await readProductIndexFingerprints().catch((err) => {
    // A projection that cannot be read is rebuilt wholesale rather than skipped
    // — a stale listing is worse than a slower save.
    console.warn("[product_index:fingerprints_unavailable]", err);
    return undefined;
  });
  statements.push(
    ...productIndexStatements(
      (next.products ?? []) as Record<string, unknown>[],
      nextRev,
      currentIndex,
    ),
  );

  /*
    Tombstones are redundant once the aggregate is rewritten without them.

    A delete writes `store:product:<id>` with `_deleted: true` and leaves the
    aggregate alone, because rewriting ten megabytes to remove one product is
    what made sequential deletes degrade. The rows are tiny, but they are also
    unbounded — so the next full aggregate write, which by construction already
    excludes every tombstoned product, clears them. Only `_deleted` rows: a live
    granular overlay is somebody else's unsaved write.
  */
  statements.push({
    sql: `DELETE FROM store_kv WHERE key LIKE 'store:product:%' AND value LIKE '%"_deleted":true%'`,
    params: [],
  });

  // Keep the revision table at a single row.
  statements.push({ sql: `DELETE FROM store_rev WHERE rev < ?`, params: [nextRev] });

  try {
    /*
      `d1Batch` runs the statements in one transaction where the binding
      supports it, and falls back to running them in order where it does not.
      In the fallback the revision guard still holds — the insert is first, and
      a duplicate revision throws before any catalogue row is written — but the
      section writes are not one transaction, which is the best that backend
      can offer.
    */
    await d1Batch(statements);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/unique|constraint|primary key/i.test(message)) throw new StoreConflictError();
    throw err;
  }

  return nextRev;
}

/**
 * Last time this isolate confirmed its snapshot against the durable revision.
 *
 * A Worker runs many isolates and each keeps its own `storeCache` for up to
 * `STORE_TTL_MS`. `invalidateStoreCache()` only ever clears the isolate that
 * handled the mutation, so the *next* request — very likely a different isolate
 * — kept answering from a snapshot taken up to a minute earlier. That is why a
 * product deleted or edited in Admin could still be served to the storefront,
 * and no amount of client-side cache busting could fix it: the server itself
 * was returning the old catalogue.
 *
 * `store_rev` is written by `persistStore` inside the same transaction as the
 * catalogue, so it is the one number every isolate agrees on. Confirming a
 * cached snapshot against it costs a single indexed read of a one-row table,
 * which is far cheaper than the full catalogue load it protects.
 */
let storeRevCheckedAt = 0;

/*
  A single request calls `getStore()` several times. This window collapses
  those into one revision check without letting a snapshot outlive a mutation
  in any way a person could notice.
*/
const REV_CHECK_GRACE_MS = 250;

/**
 * The durable catalogue version: the revision every isolate agrees on.
 *
 * Exposed so API responses can carry it (`catalogVersion`, `ETag`) and a client
 * can tell a changed catalogue from an unchanged one without diffing payloads.
 */
export async function getCatalogVersion(): Promise<number> {
  if (!(await d1Ready())) return storeRev;
  const rev = await readStoreRev();
  return rev || storeRev;
}

/**
 * Store metadata without the catalogue: categories, banners, bundles, content,
 * settings, counters.
 *
 * Its own cache slot, because it is a different document — caching it as
 * `storeCache` would hand a later caller a store whose `products` array is
 * empty and let it conclude the catalogue was deleted. Callers that need
 * products call {@link getStore}; callers that never look at them (the admin
 * store endpoint, settings) call this and skip almost the entire payload.
 */
let storeMetaCache: { doc: StoreDoc; at: number; rev: number | null } | undefined;

/*
  How long a metadata snapshot may be kept while the catalogue revision says
  nothing has changed. Past `STORE_TTL_MS` it is confirmed with one indexed read
  of `store_rev` instead of reloaded; past this bound it is reloaded anyway, so
  the counters and the few rows written without a revision bump (admin
  availability) are never more than a few minutes old.
*/
const STORE_META_MAX_AGE_MS = 10 * 60_000;
let storeMetaRevCheckedAt = 0;
let storeMetaInFlight: Promise<StoreDoc> | undefined;

export function invalidateStoreMetaCache() {
  storeMetaCache = undefined;
  storeMetaInFlight = undefined;
}

/**
 * Moves the catalogue revision without rewriting the catalogue.
 *
 * A delete does not change the products blob any more — it writes a tombstone,
 * which every read already honours — but it *is* a catalogue change, and every
 * isolate's snapshot, the edge ETag and the browser's stored snapshot are all
 * keyed on this number. Move the revision and the bounded homepage row together
 * instead of a full rewrite of a document that can run to ten megabytes.
 *
 * Returns the new revision so the caller can hand it to the client, which uses
 * it to refuse a snapshot older than the change it just made.
 */
export async function bumpCatalogVersion(change?: HomeChange): Promise<number> {
  if (!(await d1Ready())) {
    storeRev += 1;
    invalidateStoreCache();
    return storeRev;
  }
  const snapshot = change
    ? await d1RawFirst<{ rev: number; value: string | null }>(
        HOME_SNAPSHOT_SQL,
        HOME_ROW,
      )
    : null;
  const current = Number(snapshot?.rev ?? (await readStoreRev()));
  const next = current + 1;
  const now = new Date().toISOString();
  const projection: { sql: string; params: string[] }[] = [];
  if (change) {
    // Only reuse an editor's full snapshot if no intervening write changed it.
    const source = "source" in change && change.source && current > 0 &&
      storeDocRevision(change.source) === current ? change.source : undefined;
    const previous = decodeHomeRow(snapshot?.value ?? null, current) ??
      (source ? homeRow(source, current) : null);
    if (previous) {
      const delta = "saved" in change ? { saved: change.saved, source } : change;
      const updated = advanceHomeRow(previous, delta, next);
      const value = JSON.stringify(updated);
      if (updated.products.length && new TextEncoder().encode(value).length <= 400_000) {
        projection.push({
          sql: "INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
          params: [HOME_ROW, value, now],
        });
      }
    }
  }
  await d1Batch([
    { sql: `INSERT INTO store_rev (rev, updated_at) VALUES (?, ?)`, params: [next, now] },
    ...projection,
    { sql: `DELETE FROM store_rev WHERE rev < ?`, params: [next] },
  ]);
  storeRev = next;
  invalidateStoreCache();
  return next;
}

export async function getStoreMeta(): Promise<StoreDoc> {
  const cached = storeMetaCache;
  const age = cached ? Date.now() - cached.at : Infinity;
  if (cached && age < STORE_TTL_MS) return cached.doc;
  if (cached && cached.rev !== null && age < STORE_META_MAX_AGE_MS) {
    // One indexed read of a one-row table instead of reloading every setting row.
    if (Date.now() - storeMetaRevCheckedAt < STORE_TTL_MS) return cached.doc;
    try {
      const durableRev = await readStoreRevStrict();
      storeMetaRevCheckedAt = Date.now();
      if (durableRev === cached.rev && storeMetaCache === cached) return cached.doc;
    } catch {
      // Unreadable revision: reload below, as before.
    }
  }
  if (storeMetaInFlight) {
    // Another request's load: bounded, see shared-wait.server.ts.
    const shared = storeMetaInFlight;
    return joinShared(shared, {
      label: "store:meta",
      waitMs: STORE_WAIT_MS,
      restart: () => {
        if (storeMetaInFlight === shared) storeMetaInFlight = undefined;
        return getStoreMeta();
      },
    });
  }

  let loadedRev: number | null = null;
  storeMetaInFlight = loadStore({
    skipProducts: true,
    onRev: (rev) => {
      loadedRev = rev;
    },
  })
    .then((doc) => {
      storeMetaCache = { doc, at: Date.now(), rev: loadedRev };
      storeMetaRevCheckedAt = Date.now();
      return doc;
    })
    .finally(() => {
      storeMetaInFlight = undefined;
    });
  return storeMetaInFlight;
}

/**
 * The shop's settings, without reading the shop's catalogue.
 *
 * `settings` lives on the base `store` row — it is not one of `HEAVY_SECTIONS`
 * — so reading it never needed the products, and yet the two callers that want
 * it most both went through `getStore()`.
 *
 * What that cost, measured from Cloudflare's own record over six hours:
 * `getMarketConfig()` reads five numbers out of `settings.bananaMarket`, and
 * `processBotTrading()` calls it on **every firing of the every-minute cron**.
 * Each of those calls read 3.8 MB of catalogue chunks, parsed them, and ran
 * `normalizeProductRecord` over 876 products — to find a base price. The cron
 * ended `exceededCpu` **119 times** in that window against 15 that finished,
 * and an isolate killed for exceeding CPU takes the requests sharing it down
 * too: that is why `/api/data` and the catalogue import were being answered
 * 503 by a shop whose own code was fine.
 *
 * `getUsdIqdRate()` did the same for one number.
 *
 * Staleness is the same bound `getStore()` already lives with — one minute, and
 * `invalidateStoreCache()` clears this snapshot with the other.
 */
export async function getStoreSettings(): Promise<Record<string, unknown>> {
  const meta = await getStoreMeta();
  const settings = (meta.settings ?? {}) as Record<string, unknown>;
  return settings;
}

export async function getStore(): Promise<StoreDoc> {
  const now = Date.now();
  // Captured because the awaits below mean the module-level cache could be
  // replaced underneath this call.
  const cached = storeCache;
  if (cached && now - cached.at < STORE_TTL_MS) {
    // Within the TTL the snapshot is still only trustworthy if nothing has been
    // written since it was taken — by this isolate or any other.
    if (now - storeRevCheckedAt < REV_CHECK_GRACE_MS) return cached.doc;
    if (await d1Ready()) {
      try {
        const durableRev = await readStoreRev();
        storeRevCheckedAt = Date.now();
        if (durableRev === storeRev) return cached.doc;
        console.info("[store:stale_snapshot_refreshed]", { had: storeRev, now: durableRev });
        storeCache = undefined;
        storeCacheVersion++;
      } catch {
        // A failed revision check must not take the catalogue down; the TTL
        // remains the fallback bound on staleness.
        storeRevCheckedAt = Date.now();
        return cached.doc;
      }
    } else {
      return cached.doc;
    }
  }

  if (storeInFlight) {
    /*
      Another request's catalogue load. Joined, but never trusted to finish:
      if its visitor left, its D1 reads went with them and this promise can
      stay pending for the life of the isolate — which is exactly how every
      shopper after them got a storefront with no games (see
      shared-wait.server.ts). Past the bound, this request loads for itself.
    */
    const shared = storeInFlight;
    return joinShared(shared, {
      label: "store:catalogue",
      waitMs: STORE_WAIT_MS,
      restart: () => {
        if (storeInFlight === shared) storeInFlight = undefined;
        return getStore();
      },
    });
  }

  const loadWithTimeout = async (): Promise<StoreDoc> => {
    return Promise.race([
      loadStore(),
      new Promise<StoreDoc>((_, reject) =>
        setTimeout(() => reject(new Error("loadStore_timeout_exceeded")), 25000),
      ),
    ]);
  };

  storeRevCheckedAt = Date.now();
  storeInFlight = loadWithTimeout()
    .then((doc) => {
      /*
        Caught mid-write (see `loadStore`): never cached. The last complete
        snapshot answers if this isolate has one; otherwise the marked doc goes
        back, and `/api/data` says 503 "try again" rather than selling a
        quarter of the shop.
      */
      if (isStoreDegraded(doc)) {
        if (storeCache?.doc && (storeCache.doc.products?.length ?? 0) > 0) return storeCache.doc;
        return doc;
      }
      // Only cache if doc has meaningful data
      if (doc && (doc.products?.length > 0 || doc.categories?.length > 0)) {
        storeCache = { doc, at: Date.now() };
      } else if (storeCache?.doc && (storeCache.doc.products?.length ?? 0) > 0) {
        // Retain previous cache if loaded doc was unexpectedly empty
        return storeCache.doc;
      }
      return doc;
    })
    .catch(async (err) => {
      console.error("[getStore:failed_or_timed_out]", err);
      if (err instanceof Error && err.message.startsWith("store_section_unreadable")) {
        throw err;
      }
      if (storeCache?.doc && (storeCache.doc.products?.length ?? 0) > 0) {
        console.warn("[getStore:serving_stale_cache_on_error]");
        return storeCache.doc;
      }
      try {
        const fileDoc = await readJson<StoreDoc>(STORE_KEY, emptyStore);
        if (fileDoc && (fileDoc.products?.length ?? 0) > 0) {
          return fileDoc;
        }
      } catch {
        // ignore fallback error
      }
      /*
        Nothing left to serve. The shape callers expect is still returned so a
        page can render its shell rather than crash, but it is marked: an
        endpoint must not pass this off as the catalogue, and none of it may be
        cached anywhere.
      */
      console.error("[getStore:degraded_empty_store] no snapshot and no file fallback");
      return asDegraded(emptyStore);
    })
    .finally(() => {
      storeInFlight = undefined;
    });

  return storeInFlight;
}

export async function updateStore(
  mutate: (current: StoreDoc) => StoreDoc | void,
): Promise<StoreDoc> {
  /*
    The snapshot that used to be taken here was thrown away.

    This opened with `getStore()` and applied the mutation to it — and then the
    retry loop below unconditionally re-read from D1 and re-applied on its very
    first attempt, discarding both. So every write in the shop paid for **two**
    full catalogue reads and **two** full mutation passes where one of each was
    ever used. On the catalogue import that is two `ALL_ROWS_SQL` pulls of every
    `store:products#NNN` chunk and two passes of `decide()` over the whole shop,
    per batch, sixteen times.

    The placeholder is safe because nothing reads these before the loop assigns
    them: the loop runs at least once, and if it never saved, `store_write_conflict`
    throws below before `storeCache` or the price diff is reached.
  */
  const usingD1 = await d1Ready();
  let current: StoreDoc = usingD1 ? (emptyStore as StoreDoc) : await getStore();
  let next: StoreDoc = usingD1 ? current : ((mutate(current) ?? current) as StoreDoc);

  if (usingD1) {
    /*
      Read fresh, then write under the revision the read saw.

      `getStore()` may be up to a minute stale, and every isolate keeps its own
      copy — so mutating the cached document and writing the result is how a
      product saved seconds ago on another isolate got erased, and how a
      deleted one came back. The first attempt therefore re-reads from D1, and
      a losing writer re-reads and re-applies its change rather than
      overwriting the winner.
    */
    let saved = false;
    for (let attempt = 0; attempt < 4 && !saved; attempt++) {
      current = await loadStore();
      /*
        Never write back a catalogue read mid-write (see `loadStore`): saving
        it would persist the missing products as deleted. Wait for the other
        writer to finish and read again.
      */
      let waits = 0;
      while (isStoreDegraded(current) && waits < 6) {
        waits += 1;
        await new Promise((resolve) => setTimeout(resolve, 1_500 * waits));
        current = await loadStore();
      }
      if (isStoreDegraded(current)) {
        throw new Error("store_busy_try_again: the catalogue is being written by another job");
      }
      next = (mutate(current) ?? current) as StoreDoc;
      try {
        storeRev = await persistStore(next, storeRev);
        saved = true;
      } catch (err) {
        if (!(err instanceof StoreConflictError)) {
          console.error("[store:write_failed]", {
            attempt,
            products: (next?.products ?? []).length,
            error: err instanceof Error ? err.message : String(err),
          });
          throw err;
        }
        console.warn("[store:revision_conflict]", { attempt, rev: storeRev });
        storeCache = undefined;
      }
    }
    if (!saved) {
      throw new Error("store_write_conflict");
    }
  } else {
    /*
      No D1. `mutateJson` writes to the filesystem in development and to an
      in-memory map in a Worker, where it is lost when the isolate ends — so
      say so rather than reporting a save that did not durably happen.
    */
    console.warn("[store:no_d1]", { products: (next?.products ?? []).length });
    await mutateJson<StoreDoc>(STORE_KEY, emptyStore, (c) => mutate(c) ?? c);
  }

  storeCache = { doc: next, at: Date.now() };
  /*
    The metadata snapshot is a projection of the rows just rewritten, so it has
    to move with them.

    `invalidateStoreCache()` says as much — "a write that invalidates one has to
    invalidate the other or the two disagree" — but this line repoints the
    catalogue cache without going through it, so `storeMetaCache` kept whatever
    it last read. That was invisible while nothing read settings through the
    metadata path; the moment `getMarketConfig()` did, an admin who saved a
    banana base price of 0.31 read back 0.24 for the next minute. There is a
    test for exactly that, and it failed.

    Cleared rather than repointed: one query on the next read is a cheaper way
    to be right than a second place that has to know what `skipProducts` omits.
  */
  invalidateStoreMetaCache();

  // Notification: Product Price Change.
  // Collect the changes first: the previous version called getUsers() — a full
  // table scan — once per repriced product, so a bulk catalogue save loaded
  // every user hundreds of times while the admin's request was still open.
  const previousProducts = new Map(
    (current.products ?? []).map((product) => [String(product.id), product]),
  );
  const repriced = (next.products ?? []).flatMap((product) => {
    const previous = previousProducts.get(String(product.id));
    if (!previous || previous.price === product.price || !isVisibleToPublic(product)) return [];

    // Match the public listing. A cheaper option may have kept the visible price unchanged.
    const before = listingPrice(previous);
    const now = listingPrice(product);
    if (before <= 0 || now <= 0 || before === now) return [];
    return [{ product, before, now }];
  });

  if (repriced.length > 0) {
    const users = await getUsers();
    /*
      Filtering on `u.telegramId` selected nobody: the `users` table has no
      telegram column, so the field is always undefined and this alert has
      never been sent to anyone. The link lives in `telegram_links`, which is
      what `getUserTelegramChatId` reads.
    */
    /*
      A price alert is a promotional message, and a member who has switched
      those off in `/telegram/notifications` does not get one. Decided from the
      rows already in hand — these users are loaded above, so honouring the
      preference costs no extra query.
    */
    const withFavourites = users.filter(
      (u) => u.favorites?.length && allowsNotification(u.settings, "promotions"),
    );
    const chatIds = new Map<string, string>();
    for (const u of withFavourites) {
      const chatId = await getUserTelegramChatId(String(u.id ?? ""));
      if (chatId) chatIds.set(String(u.id), chatId);
    }
    const watchers = withFavourites.filter((u) => chatIds.has(String(u.id)));
    const iqd = (value: number) => `${value.toLocaleString("en-US")} د.ع`;
    for (const { product, before, now } of repriced) {
      const recipients = watchers.filter((user) => user.favorites?.includes(product.id));
      if (!recipients.length) continue;
      const title = Array.from(String(product.title ?? "").replace(/\s+/g, " ").trim());
      const name = title.slice(0, 140).join("") + (title.length > 140 ? "…" : "");
      const text = [
        now < before ? "🔻 <b>انخفض السعر في مفضّلتك</b>" : "🔔 <b>ارتفع السعر في مفضّلتك</b>",
        escapeHtml(name || "منتج من مفضّلتك"),
        "",
        `السعر الآن  <b>${iqd(now)}</b>`,
        `السعر السابق  ${iqd(before)}`,
        ...(now < before ? [`التوفير  <b>${iqd(before - now)}</b>`] : []),
      ].join("\n");
      const url = `${telegramPublicOrigin()}/product/${encodeURIComponent(String(product.id))}`;
      for (const watcher of recipients) {
        await sendTelegramMessage(chatIds.get(String(watcher.id))!, text, {
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: {
            inline_keyboard: [[{ text: "عرض التفاصيل", web_app: { url }, style: "primary" }]],
          },
        });
      }
    }
  }

  return next;
}

/* -------------------------- admin availability ---------------------------- */

export async function getAdminAvailabilityConfig(): Promise<AdminAvailabilityConfig> {
  if (await d1Ready()) {
    const row = await d1First<{ value: string }>(
      `SELECT value FROM store_kv WHERE key = ?`,
      "admin_availability",
    );
    if (row?.value) {
      return {
        ...DEFAULT_AVAILABILITY_CONFIG,
        ...parse<Partial<AdminAvailabilityConfig>>(row.value, {}),
      };
    }
  }
  // Legacy availability lives on the base store row. Keep the existing
  // full-snapshot fallback if the independent metadata read fails.
  const store = await getStoreMeta().catch(() => getStore());
  const raw = store.settings?.["admin_availability"];
  if (raw && typeof raw === "object") {
    return { ...DEFAULT_AVAILABILITY_CONFIG, ...(raw as Partial<AdminAvailabilityConfig>) };
  }
  if (store.adminPresence) {
    return {
      ...DEFAULT_AVAILABILITY_CONFIG,
      mode: store.adminPresence.online ? "available" : "unavailable",
    };
  }
  return DEFAULT_AVAILABILITY_CONFIG;
}

export async function saveAdminAvailabilityConfig(
  config: Partial<AdminAvailabilityConfig>,
): Promise<AdminAvailabilityConfig> {
  const current = await getAdminAvailabilityConfig();
  const next: AdminAvailabilityConfig = {
    ...current,
    ...config,
    updatedAt: new Date().toISOString(),
  };

  if (await d1Ready()) {
    await d1Execute(
      `INSERT INTO store_kv (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      "admin_availability",
      JSON.stringify(next),
      next.updatedAt,
    );
  }

  const availability = checkAdminAvailability(next);

  await updateStore((s) => ({
    ...s,
    adminPresence: {
      online: availability.isAvailable,
      updatedAt: next.updatedAt,
    },
    settings: {
      ...s.settings,
      admin_availability: next,
    },
  }));

  return next;
}

// One server timestamp for the whole support team. Closing a tab cannot mark
// another active device offline. Never store staff identities or input events.
let localAdminActivity: number | undefined;

export async function recordAdminActivity() {
  if ((await getAdminAvailabilityConfig()).mode !== "activity") return;
  const now = Date.now();
  if (!(await d1Ready())) {
    localAdminActivity = now;
    return;
  }
  await d1Execute(
    `INSERT INTO store_kv (key, value, updated_at) VALUES ('admin_last_activity', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
     WHERE excluded.updated_at > store_kv.updated_at`,
    String(now),
    new Date(now).toISOString(),
  );
}

export async function getAdminAvailabilityStatus(
  loadedConfig?: AdminAvailabilityConfig,
): Promise<AdminAvailabilityStatus> {
  const config = loadedConfig ?? (await getAdminAvailabilityConfig());
  if (config.mode !== "activity") return checkAdminAvailability(config);
  const lastActivity = (await d1Ready())
    ? Number(
        (await d1First<{ value: string }>(
          "SELECT value FROM store_kv WHERE key = 'admin_last_activity'",
        ))?.value,
      )
    : localAdminActivity;
  return checkAdminAvailability(config, lastActivity);
}

/* ---------------------------------- users --------------------------------- */

interface UserRow {
  id: string;
  name: string;
  username: string | null;
  member_no: string | null;
  email: string;
  email_verified_at?: string | null;
  phone: string | null;
  phone_verified_at: string | null;
  password_hash: string;
  avatar: string | null;
  gender: string | null;
  birth_date: string | null;
  preferred_genres: string | null;
  profile_completed_at: string | null;
  is_admin: number;
  provider: string;
  provider_id: string | null;
  settings: string;
  addresses: string;
  favorites: string;
  friend_id?: string | null;
  wallet_balance: number;
  banana_balance: number;
  banana_locked: number;
  login_code_hash?: string | null;
  login_code_saved_at?: string | null;
  created_at: string;
}

function rowToUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    ...(row.username ? { username: row.username } : {}),
    ...(row.member_no ? { memberNo: row.member_no } : {}),
    email: row.email,
    ...(row.email_verified_at ? { emailVerifiedAt: row.email_verified_at } : {}),
    ...(row.phone ? { phone: row.phone } : {}),
    ...(row.phone_verified_at ? { phoneVerifiedAt: row.phone_verified_at } : {}),
    passwordHash: row.password_hash,
    ...(row.login_code_hash ? { loginCodeHash: row.login_code_hash } : {}),
    ...(row.login_code_saved_at ? { loginCodeSavedAt: row.login_code_saved_at } : {}),
    ...(row.avatar ? { avatar: row.avatar } : {}),
    ...(row.gender ? { gender: row.gender as Gender } : {}),
    ...(row.birth_date ? { birthDate: row.birth_date } : {}),
    preferredGenres: parse<string[]>(row.preferred_genres, []),
    ...(row.profile_completed_at ? { profileCompletedAt: row.profile_completed_at } : {}),
    isAdmin: row.is_admin === 1,
    provider: (row.provider as User["provider"]) ?? "password",
    ...(row.provider_id ? { providerId: row.provider_id } : {}),
    settings: { ...defaultSettings, ...parse<Partial<UserSettings>>(row.settings, {}) },
    addresses: parse<Address[]>(row.addresses, []),
    favorites: parse<(string | number)[]>(row.favorites, []),
    ...(row.friend_id ? { friendId: row.friend_id } : {}),
    walletBalance: row.wallet_balance ?? 0,
    bananaBalance: row.banana_balance ?? 0,
    bananaLocked: row.banana_locked ?? 0,
    createdAt: row.created_at,
  };
}

/**
 * Write a user row — everything about them EXCEPT their money.
 *
 * `wallet_balance`, `banana_balance` and `banana_locked` are set when the row
 * is created and are never written again from here. They used to be in the
 * `DO UPDATE SET` clause, bound from an in-memory snapshot, and `updateUser`
 * is a read-modify-write of the whole row — so ANY save of anything about a
 * member rewrote their balance to whatever it had been when that request
 * started.
 *
 * That is a hole a customer can drive through. Save a profile field in one tab
 * while buying a game in another: checkout debits the balance correctly and
 * atomically, the profile save then puts the pre-purchase number back, and the
 * game is already delivered. Nothing in the debit is wrong; it is simply
 * overwritten afterwards by a request that had no business touching money.
 *
 * Money moves through the paths built for it, each of which changes the column
 * RELATIVE to itself under a guard — `adjustUserWalletBalance`, the checkout
 * batch in `orders.server.ts`, `creditBananaBalance`. A snapshot can never win
 * a race against a relative update, because it never takes part in one.
 */
async function upsertUserRow(user: User) {
  await d1Execute(
    `INSERT INTO users (id, name, username, member_no, email, email_verified_at, phone, phone_verified_at, password_hash, avatar,
       gender, birth_date, preferred_genres, profile_completed_at, is_admin, provider,
       provider_id, settings, addresses, favorites, friend_id, wallet_balance, banana_balance, banana_locked, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name, username = excluded.username, member_no = excluded.member_no,
       email = excluded.email, email_verified_at = excluded.email_verified_at,
       phone = excluded.phone,
       phone_verified_at = excluded.phone_verified_at,
       password_hash = excluded.password_hash, avatar = excluded.avatar,
       gender = excluded.gender, birth_date = excluded.birth_date,
       preferred_genres = excluded.preferred_genres,
       profile_completed_at = excluded.profile_completed_at,
       is_admin = excluded.is_admin, provider = excluded.provider,
       provider_id = excluded.provider_id, settings = excluded.settings,
        addresses = excluded.addresses, favorites = excluded.favorites,
        friend_id = excluded.friend_id`,
    user.id,
    user.name,
    user.username ?? null,
    user.memberNo ?? null,
    user.email,
    user.emailVerifiedAt ?? null,
    user.phone ?? null,
    user.phoneVerifiedAt ?? null,
    user.passwordHash,
    user.avatar ?? null,
    user.gender ?? null,
    user.birthDate ?? null,
    JSON.stringify(user.preferredGenres ?? []),
    user.profileCompletedAt ?? null,
    user.isAdmin ? 1 : 0,
    user.provider ?? "password",
    user.providerId ?? null,
    JSON.stringify(user.settings),
    JSON.stringify(user.addresses),
    JSON.stringify(user.favorites),
    user.friendId ?? null,
    user.walletBalance ?? 0,
    user.bananaBalance ?? 0,
    user.bananaLocked ?? 0,
    user.createdAt,
  );
  return user;
}

export async function getUsers(): Promise<User[]> {
  if (await d1Ready()) {
    const rows = await d1All<UserRow>(`SELECT * FROM users ORDER BY created_at ASC`);
    return rows.map(rowToUser);
  }
  return readJson<User[]>(USERS_KEY, []);
}

export async function countUsers(): Promise<number> {
  if (await d1Ready()) {
    const row = await d1First<{ total: number }>(`SELECT COUNT(*) AS total FROM users`);
    return Number(row?.total ?? 0);
  }
  return (await getUsers()).length;
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, providerId: _providerId, loginCodeHash, ...rest } = user;
  return { ...rest, hasLoginCode: Boolean(loginCodeHash) };
}

export async function findUserByEmail(email: string): Promise<User | undefined> {
  const normalized = email.trim().toLowerCase();
  if (await d1Ready()) {
    const row = await d1First<UserRow>(`SELECT * FROM users WHERE email = ?`, normalized);
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find((u) => u.email.toLowerCase() === normalized);
}

export async function findUserById(id: string): Promise<User | undefined> {
  if (await d1Ready()) {
    const row = await d1First<UserRow>(`SELECT * FROM users WHERE id = ?`, id);
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find((u) => u.id === id);
}

export async function findUserByPhone(phone: string): Promise<User | undefined> {
  const norm = normalizePhone(phone);
  const clean = phone.replace(/[^\d+]/g, "");
  if (await d1Ready()) {
    const row = await d1First<UserRow>(
      `SELECT * FROM users WHERE phone = ? OR phone = ? OR phone = ? LIMIT 1`,
      phone,
      norm || phone,
      clean,
    );
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find(
    (u) => u.phone && (u.phone === phone || u.phone === norm || arePhonesEqual(u.phone, phone)),
  );
}

export async function findUserByUsername(username: string): Promise<User | undefined> {
  const normalized = username.trim().toLowerCase().replace(/^@/, "");
  if (!normalized) return undefined;
  if (await d1Ready()) {
    const row = await d1First<UserRow>(`SELECT * FROM users WHERE lower(username) = ?`, normalized);
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find((u) => (u.username ?? "").toLowerCase() === normalized);
}

export async function findUserByMemberNo(memberNo: string): Promise<User | undefined> {
  const normalized = memberNo.trim().replace(/\D/g, "");
  if (!normalized) return undefined;
  if (await d1Ready()) {
    const row = await d1First<UserRow>(`SELECT * FROM users WHERE member_no = ?`, normalized);
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find((u) => u.memberNo === normalized);
}

/**
 * Try one lookup without letting it take the whole sign-in down.
 *
 * `member_no` and `username` are columns added by a schema patch. On a database
 * where that patch never landed the query fails with "no such column", and a
 * single unusable lookup used to turn every sign-in — including ones by email
 * or phone that would have succeeded — into a bare `server_error`.
 */
async function tryLookup(
  label: string,
  lookup: () => Promise<User | undefined>,
): Promise<User | undefined> {
  try {
    return await lookup();
  } catch (error) {
    console.error(`[auth:lookup] ${label} unavailable:`, (error as Error).message);
    return undefined;
  }
}

/** Sign-in accepts a username, a phone number, an email or a membership number. */
export async function findUserByIdentifier(identifier: string): Promise<User | undefined> {
  const trimmed = identifier.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes("@") && !trimmed.startsWith("@")) return findUserByEmail(trimmed);

  const digitsOnly = /^[\d\s+\-()]+$/.test(trimmed);
  if (digitsOnly) {
    const phone = normalizePhone(trimmed);
    if (phone) {
      const byPhone = await tryLookup("phone", () => findUserByPhone(phone));
      if (byPhone) return byPhone;
    }
    const byMember = await tryLookup("member_no", () => findUserByMemberNo(trimmed));
    if (byMember) return byMember;
  }

  const byUsername = await tryLookup("username", () => findUserByUsername(trimmed));
  if (byUsername) return byUsername;

  return tryLookup("email", () => findUserByEmail(trimmed));
}

/** banan + short random suffix, guaranteed free. */
export async function generateUsername(): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 5);
    const candidate = `banan${suffix}`;
    if (!(await findUserByUsername(candidate))) return candidate;
  }
  return `banan${Date.now().toString(36)}`;
}

/** Sequential membership numbers starting at 10001 (custom ones sold later). */
export async function nextMemberNo(): Promise<string> {
  const base = 10001 + (await countUsers());
  for (let candidate = base; candidate < base + 200; candidate += 1) {
    if (!(await findUserByMemberNo(String(candidate)))) return String(candidate);
  }
  return String(Date.now()).slice(-8);
}

export async function setUserPassword(id: string, password: string) {
  const passwordHash = await hashPassword(password);
  return updateUser(id, (user) => ({ ...user, passwordHash }));
}

export class PhoneAlreadyVerifiedError extends Error {
  constructor() {
    super("PHONE_ALREADY_VERIFIED");
    this.name = "PhoneAlreadyVerifiedError";
  }
}

/**
 * Attach a phone only after its OTP has been accepted.
 *
 * Failed/incomplete registrations may leave an unverified row holding the
 * unique phone value. A signed-in OAuth account that proves ownership of that
 * phone is allowed to reclaim it, while a verified account can never be
 * displaced. The D1 batch makes the release + claim atomic.
 */
export async function setPhoneVerified(id: string, phone: string) {
  const current = await findUserById(id);
  if (!current) return undefined;
  const existing = await findUserByPhone(phone);
  if (existing && existing.id !== id && existing.phoneVerifiedAt) {
    throw new PhoneAlreadyVerifiedError();
  }

  const verifiedAt = new Date().toISOString();
  if (await d1Ready()) {
    const statements: { sql: string; params: unknown[] }[] = [];
    if (existing && existing.id !== id) {
      statements.push({
        sql: `UPDATE users SET phone = NULL, phone_verified_at = NULL
              WHERE id = ? AND phone = ? AND phone_verified_at IS NULL`,
        params: [existing.id, phone],
      });
    }
    statements.push({
      sql: `UPDATE users SET phone = ?, phone_verified_at = ? WHERE id = ?`,
      params: [phone, verifiedAt, id],
    });
    try {
      await d1Batch(statements);
    } catch (error) {
      // A concurrent verification may have claimed the number between the
      // read and the batch. Report a stable conflict instead of server_error.
      if (/unique|constraint/i.test(error instanceof Error ? error.message : String(error))) {
        throw new PhoneAlreadyVerifiedError();
      }
      throw error;
    }
    return findUserById(id);
  }

  const users = await getUsers();
  const conflict = users.find(
    (user) => user.phone === phone && user.id !== id && Boolean(user.phoneVerifiedAt),
  );
  if (conflict) throw new PhoneAlreadyVerifiedError();
  let updated: User | undefined;
  const next = users.map((user) => {
    if (user.id === id) {
      updated = { ...user, phone, phoneVerifiedAt: verifiedAt };
      return updated;
    }
    if (user.phone === phone && !user.phoneVerifiedAt) {
      const { phone: _phone, phoneVerifiedAt: _phoneVerifiedAt, ...rest } = user;
      return rest as User;
    }
    return user;
  });
  await writeJson(USERS_KEY, next);
  return updated;
}

/** Promote only after a provider/OTP has verified the supplied owner identity. */
export async function ensureOwnerAdmin(
  user: User,
  verifiedIdentity: { email?: string; phone?: string },
): Promise<User> {
  if (user.isAdmin) return user;
  if (!isOwnerAccount(verifiedIdentity)) return user;
  const updated = await updateUser(user.id, (current) => ({ ...current, isAdmin: true }));
  return updated ?? { ...user, isAdmin: true };
}

export async function createUser(input: {
  name: string;
  email: string;
  emailVerifiedAt?: string;
  phone?: string;
  phoneVerifiedAt?: string;
  password?: string;
  isAdmin?: boolean;
  provider?: User["provider"];
  providerId?: string;
  avatar?: string;
}): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const user: User = {
    id: randomId("usr"),
    name: input.name || randomDisplayName(),
    username: await generateUsername(),
    memberNo: await nextMemberNo(),
    email,
    ...(input.emailVerifiedAt ? { emailVerifiedAt: input.emailVerifiedAt } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    ...(input.phoneVerifiedAt ? { phoneVerifiedAt: input.phoneVerifiedAt } : {}),
    passwordHash: input.password ? await hashPassword(input.password) : "",
    avatar: input.avatar || randomAvatar(),
    gender: "unspecified",
    preferredGenres: [],
    // The caller must have completed a provider/OTP ownership proof before it
    // may request administrator rights. Merely typing an owner identity is
    // never sufficient.
    isAdmin: input.isAdmin === true,

    provider: input.provider ?? "password",
    ...(input.providerId ? { providerId: input.providerId } : {}),
    settings: { ...defaultSettings },
    addresses: [],
    favorites: [],
    walletBalance: 0,
    createdAt: new Date().toISOString(),
  };

  if (await d1Ready()) return upsertUserRow(user);
  const users = await getUsers();
  await writeJson(USERS_KEY, [...users, user]);
  return user;
}

/**
 * An account with nothing but a username and a login code.
 *
 * One statement, so two people choosing the same name in the same second
 * cannot both get it: the row is written only where no account already holds
 * the name, compared without regard to case. The email is a placeholder in the
 * same form phone accounts use, so nothing that reads an email ever mistakes
 * it for an address that can receive mail. Returns undefined when the name was
 * taken first.
 */
export async function createCodeUser(input: {
  username: string;
  loginCodeHash: string;
}): Promise<User | undefined> {
  const now = new Date().toISOString();
  const id = randomId("usr");
  const user: User = {
    id,
    name: input.username,
    username: input.username,
    memberNo: await nextMemberNo(),
    email: codePlaceholderEmail(id),
    passwordHash: "",
    avatar: randomAvatar(),
    gender: "unspecified",
    preferredGenres: [],
    isAdmin: false,
    provider: "code",
    loginCodeHash: input.loginCodeHash,
    settings: { ...defaultSettings },
    addresses: [],
    favorites: [],
    walletBalance: 0,
    createdAt: now,
  };

  if (await d1Ready()) {
    const written = await d1RunChanges(
      `INSERT INTO users (id, name, username, member_no, email, password_hash, avatar, gender,
         preferred_genres, is_admin, provider, settings, addresses, favorites, wallet_balance,
         banana_balance, banana_locked, login_code_hash, login_code_created_at, created_at)
       SELECT ?, ?, ?, ?, ?, '', ?, 'unspecified', '[]', 0, 'code', ?, '[]', '[]', 0, 0, 0, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username) = ?)`,
      user.id,
      user.name,
      user.username,
      user.memberNo ?? null,
      user.email,
      user.avatar ?? null,
      JSON.stringify(user.settings),
      input.loginCodeHash,
      now,
      now,
      input.username.toLowerCase(),
    );
    return written > 0 ? user : undefined;
  }

  if (await findUserByUsername(input.username)) return undefined;
  const users = await getUsers();
  await writeJson(USERS_KEY, [...users, user]);
  return user;
}

/** The account a login code belongs to, by the code's hash. */
export async function findUserByLoginCodeHash(hash: string): Promise<User | undefined> {
  if (!hash) return undefined;
  if (await d1Ready()) {
    const row = await d1First<UserRow>(
      `SELECT * FROM users WHERE login_code_hash = ? LIMIT 1`,
      hash,
    );
    return row ? rowToUser(row) : undefined;
  }
  return (await getUsers()).find((u) => u.loginCodeHash === hash);
}

/**
 * A new login code for an account; the old one stops working at once.
 *
 * Its own statement rather than `updateUser`: the upsert behind that writes a
 * fixed list of columns and leaves these alone, which is what keeps a profile
 * edit from wiping the code.
 */
export async function setUserLoginCodeHash(id: string, hash: string): Promise<void> {
  const now = new Date().toISOString();
  if (await d1Ready()) {
    await d1RunChanges(
      `UPDATE users SET login_code_hash = ?, login_code_created_at = ?, login_code_saved_at = NULL
        WHERE id = ?`,
      hash,
      now,
      id,
    );
    return;
  }
  await updateUser(id, (user) => {
    const { loginCodeSavedAt: _saved, ...rest } = user;
    return { ...rest, loginCodeHash: hash };
  });
}

/** The member confirmed they kept the code somewhere safe. */
export async function markUserLoginCodeSaved(id: string): Promise<void> {
  const now = new Date().toISOString();
  if (await d1Ready()) {
    await d1RunChanges(
      `UPDATE users SET login_code_saved_at = ? WHERE id = ? AND login_code_hash IS NOT NULL`,
      now,
      id,
    );
    return;
  }
  await updateUser(id, (user) => (user.loginCodeHash ? { ...user, loginCodeSavedAt: now } : user));
}

export async function updateUser(
  id: string,
  mutate: (user: User) => User,
): Promise<User | undefined> {
  if (await d1Ready()) {
    const current = await findUserById(id);
    if (!current) return undefined;
    return upsertUserRow(mutate(current));
  }
  const users = await getUsers();
  let updated: User | undefined;
  const next = users.map((user) => {
    if (user.id !== id) return user;
    updated = mutate(user);
    return updated;
  });
  await writeJson(USERS_KEY, next);
  return updated;
}

/** Sign in with Google / Apple: link by provider id, then by email, else create. */
export async function findOrCreateOAuthUser(profile: {
  provider: "google" | "apple";
  providerId: string;
  email: string;
  name: string;
  avatar?: string;
}): Promise<User> {
  const now = new Date().toISOString();
  let user: User | undefined;

  if (await d1Ready()) {
    const linked = await d1First<UserRow>(
      `SELECT * FROM users WHERE provider = ? AND provider_id = ?`,
      profile.provider,
      profile.providerId,
    );
    if (linked) {
      const u = rowToUser(linked);
      if (!u.emailVerifiedAt) {
        await updateUser(u.id, (prev) => ({ ...prev, emailVerifiedAt: now }));
        u.emailVerifiedAt = now;
      }
      user = await ensureOwnerAdmin(u, { email: profile.email });
    }
  }

  if (!user) {
    const existing = await findUserByEmail(profile.email);
    if (existing) {
      /*
        An address typed into the email sign-up was never proven. If nothing
        else ever proved the account either — no verified email, no verified
        phone — whoever typed it may not be whoever owns it: someone can sign
        up with a stranger's Gmail and a password of their own, and wait. When
        the real owner then arrives through Google, they take the account and
        that password stops opening it. The provider change already signs out
        every session the other person had (see `sessionFingerprint`).
      */
      const unproven =
        existing.provider === "password" && !existing.emailVerifiedAt && !existing.phoneVerifiedAt;
      if (unproven) {
        console.warn("[oauth] verified email took over an unproven password account");
      }
      const updated = await updateUser(existing.id, (u) => ({
        ...u,
        provider: profile.provider,
        providerId: profile.providerId,
        emailVerifiedAt: u.emailVerifiedAt || now,
        ...(unproven ? { passwordHash: "" } : {}),
        ...(u.avatar ? {} : profile.avatar ? { avatar: profile.avatar } : {}),
      }));
      user = await ensureOwnerAdmin(updated ?? existing, { email: profile.email });
    } else {
      user = await createUser({
        name: profile.name,
        email: profile.email,
        emailVerifiedAt: now,
        provider: profile.provider,
        providerId: profile.providerId,
        ...(profile.avatar ? { avatar: profile.avatar } : {}),
        isAdmin: isOwnerAccount({ email: profile.email }),
      });
    }
  }

  // Auto-claim legacy accounts matching verified OAuth email (Idempotent retry for all OAuth logins)
  if (user && user.email) {
    try {
      const { claimLegacyAccount } = await import("./legacy-claim.server");
      await claimLegacyAccount({
        userId: user.id,
        email: user.email,
        claimType: profile.provider === "google" ? "oauth_google" : "oauth_apple",
      });
    } catch (claimErr) {
      console.error("[OAuth] legacy claim check error:", claimErr);
    }
  }

  return user;
}

/* --------------------------------- orders --------------------------------- */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateOrderIntegrity(order: unknown): { ok: boolean; reason?: string } {
  if (!order || typeof order !== "object") return { ok: false, reason: "invalid_order_object" };
  const o = order as Record<string, unknown>;

  if (!o.id || typeof o.id !== "string" || !o.id.trim())
    return { ok: false, reason: "missing_order_id" };
  if (!o.userId || typeof o.userId !== "string" || !o.userId.trim())
    return { ok: false, reason: "missing_user_id" };
  if (!o.code || typeof o.code !== "string" || !o.code.trim())
    return { ok: false, reason: "missing_order_code" };

  const total = Number(o.total);
  if (!Number.isFinite(total) || total <= 0 || Number.isNaN(total)) {
    return { ok: false, reason: "invalid_total_amount" };
  }

  const items = o.items;
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, reason: "empty_order_items" };
  }

  for (const item of items) {
    if (!item || typeof item !== "object") return { ok: false, reason: "invalid_item_object" };
    const it = item as Record<string, unknown>;

    if (it.productId === undefined || it.productId === null || it.productId === "") {
      return { ok: false, reason: "missing_product_id" };
    }

    if (!it.title || typeof it.title !== "string" || !it.title.trim()) {
      return { ok: false, reason: "missing_item_title" };
    }
    const cleanTitle = it.title.trim();
    if (
      UUID_PATTERN.test(cleanTitle) ||
      cleanTitle.toLowerCase() === "undefined" ||
      cleanTitle.toLowerCase() === "null" ||
      cleanTitle.toLowerCase() === "nan"
    ) {
      return { ok: false, reason: "illegal_uuid_or_corrupt_title" };
    }

    const unitPrice = Number(it.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || Number.isNaN(unitPrice)) {
      return { ok: false, reason: "invalid_unit_price" };
    }

    const quantity = Number(it.quantity);
    if (!Number.isFinite(quantity) || quantity < 1) {
      return { ok: false, reason: "invalid_quantity" };
    }
  }

  return { ok: true };
}

/**
 * Reasons that make an order impossible to identify or render at all.
 *
 * Everything else — a missing item title, a total that does not add up — makes
 * an order *degraded*, not unreadable, and a degraded order must still be
 * visible. Every read path used to `.filter(validateOrderIntegrity(o).ok)`, so
 * one item with an empty title made a paid order vanish from the admin's queue
 * and from the customer's own list. Nobody could see it to fix it, and nothing
 * said why: the exact "order stuck and invisible" complaint.
 *
 * A degraded order is now returned, and the surfaces render what is wrong with
 * it — {@link ORDER_ITEM_TITLE_UNAVAILABLE_AR} in place of a name it does not
 * have, rather than a plausible-looking stand-in.
 */
const FATAL_INTEGRITY_REASONS = new Set([
  "invalid_order_object",
  "missing_order_id",
  "missing_user_id",
]);

export function isOrderReadable(order: unknown): boolean {
  const check = validateOrderIntegrity(order);
  if (check.ok) return true;
  const reason = check.reason ?? "unknown";
  if (FATAL_INTEGRITY_REASONS.has(reason)) {
    console.warn("[orders:dropped_unreadable]", {
      orderId: (order as { id?: unknown } | null)?.id ?? null,
      reason,
    });
    return false;
  }
  console.warn("[orders:degraded]", {
    orderId: (order as { id?: unknown } | null)?.id ?? null,
    reason,
  });
  return true;
}

export function orderKey(id: string) {
  return `orders/${id}.json`;
}

export async function getOrder(id: string): Promise<Order | undefined> {
  if (!id) return undefined;
  if (await d1Ready()) {
    /*
      Two primary/indexed lookups, not `id = ? OR code = ?`: D1 answered the
      OR form with a scan of the whole orders table — every row billed as a
      read — on each of ~24,000 calls a day (3.9M reads, 2026-12-04).
    */
    const row =
      (await d1First<{ doc: string }>(`SELECT doc FROM orders WHERE id = ? LIMIT 1`, id)) ??
      (await d1First<{ doc: string }>(`SELECT doc FROM orders WHERE code = ? LIMIT 1`, id));
    if (!row) return undefined;
    const parsed = parse<Order | undefined>(row.doc, undefined);
    return parsed && isOrderReadable(parsed) ? parsed : undefined;
  }
  const direct = await readJson<Order | undefined>(orderKey(id), undefined);
  if (direct && isOrderReadable(direct)) return direct;
  const all = await listOrders();
  return all.find((o) => o.id === id || o.code === id);
}

export async function listOrders(limit?: number): Promise<Order[]> {
  if (await d1Ready()) {
    const rows =
      limit && limit > 0
        ? await d1All<{ doc: string }>(
            `SELECT doc FROM orders ORDER BY created_at DESC LIMIT ?`,
            limit,
          )
        : await d1All<{ doc: string }>(`SELECT doc FROM orders ORDER BY created_at DESC`);
    return rows.map((r) => parse<Order>(r.doc, {} as Order)).filter((o) => o && isOrderReadable(o));
  }
  const ids = await readJson<string[]>(ORDER_INDEX_KEY, []);
  const orders = await Promise.all(ids.map((id) => getOrder(id)));
  const all = orders.filter((o): o is Order => !!o && isOrderReadable(o));
  return limit && limit > 0 ? all.slice(0, limit) : all;
}

/**
 * A member's own orders, resolved by the `orders_user_idx` index.
 *
 * The member-facing screens used to call listOrders() and filter in JS, which
 * pulled every order in the database into the isolate and JSON-parsed all of
 * them just to show one customer their handful of purchases.
 */
export async function listOrdersByUser(userId: string, limit = 200): Promise<Order[]> {
  if (await d1Ready()) {
    const rows = await d1All<{ doc: string }>(
      `SELECT doc FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
      userId,
      limit,
    );
    return rows.map((r) => parse<Order>(r.doc, {} as Order)).filter((o) => o && isOrderReadable(o));
  }
  const all = await listOrders();
  return all.filter((order) => order.userId === userId && isOrderReadable(order)).slice(0, limit);
}

/**
 * A refund outlives a stale save.
 *
 * Most writers here read an order, change one thing and write the whole
 * document back. A customer's refund can land between those two, and the copy
 * written back knows nothing of it: the cancelled order came back to life, or
 * the free one forgot it was refunded and was counted as a sale. So the refund
 * already on the row is carried over whatever is being saved. The document is
 * bound twice.
 */
export const KEEP_REFUND_DOC_SQL = `CASE
            WHEN json_valid(orders.doc) AND json_extract(orders.doc, '$.guarantee') IS NOT NULL
            THEN json_set(?, '$.guarantee', json(json_extract(orders.doc, '$.guarantee')),
              '$.refundedAmount', json_extract(orders.doc, '$.refundedAmount'))
            ELSE ? END`;

/** Cancelled is final: only another cancelled copy may be written over it. */
export class OrderAlreadyCancelledError extends Error {
  constructor() {
    super("order_already_cancelled");
    this.name = "OrderAlreadyCancelledError";
  }
}

export async function saveOrder(order: Order): Promise<Order> {
  const check = validateOrderIntegrity(order);
  if (!check.ok) {
    const reason = check.reason ?? "unknown";
    /*
      Refuse only what cannot be identified. Rejecting every imperfection here
      would undo the point of keeping degraded orders readable: an admin could
      finally see the order with the unnameable item, and then no action on it
      — sending an account, completing it — could ever be saved. Log the flaw
      loudly and let the work proceed.

      Only ids and the reason are logged; an order carries the credentials it
      was delivered with.
    */
    if (FATAL_INTEGRITY_REASONS.has(reason)) {
      console.error("[saveOrder:integrity_failed]", { orderId: order?.id ?? null, reason });
      throw new Error(`order_integrity_violation: ${reason}`);
    }
    console.warn("[saveOrder:degraded]", { orderId: order?.id ?? null, reason });
  }

  if (await d1Ready()) {
    const doc = JSON.stringify(order);
    let changed: number;
    try {
      changed = await d1RunChanges(
        `INSERT INTO orders (
          id, code, user_id, doc, status, payment_status, total, created_at, updated_at, cancelled_at,
          idempotency_key, checkout_session_id, payment_reference, source, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET 
          code = excluded.code, 
          user_id = excluded.user_id,
          doc = ${KEEP_REFUND_DOC_SQL},
          status = excluded.status,
          payment_status = excluded.payment_status,
          total = excluded.total,
          updated_at = excluded.updated_at,
          cancelled_at = excluded.cancelled_at,
          idempotency_key = excluded.idempotency_key,
          checkout_session_id = excluded.checkout_session_id,
          payment_reference = excluded.payment_reference,
          source = excluded.source,
          created_by = excluded.created_by
        WHERE orders.status IS NOT 'cancelled' OR excluded.status = 'cancelled'`,
        order.id,
        order.code,
        order.userId,
        doc,
        order.status,
        order.paymentStatus,
        order.total,
        order.createdAt,
        order.updatedAt,
        order.cancelledAt || (order.status === "cancelled" ? order.updatedAt : null),
        order.idempotencyKey || null,
        order.checkoutSessionId || null,
        order.paymentReference || null,
        order.source || "checkout_web",
        order.createdBy || order.userId,
        doc,
        doc,
      );
    } catch {
      changed = await d1RunChanges(
        `INSERT INTO orders (id, code, user_id, doc, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET code = excluded.code, user_id = excluded.user_id,
           doc = ${KEEP_REFUND_DOC_SQL}, updated_at = excluded.updated_at
         WHERE json_extract(orders.doc, '$.status') IS NOT 'cancelled'
            OR json_extract(excluded.doc, '$.status') = 'cancelled'`,
        order.id,
        order.code,
        order.userId,
        doc,
        order.createdAt,
        order.updatedAt,
        doc,
        doc,
      );
    }
    if (changed === 0) {
      console.warn("[saveOrder:already_cancelled]", { orderId: order.id, status: order.status });
      throw new OrderAlreadyCancelledError();
    }
    return order;
  }
  await writeJson(orderKey(order.id), order);
  await mutateJson<string[]>(ORDER_INDEX_KEY, [], (ids) =>
    ids.includes(order.id) ? ids : [order.id, ...ids],
  );
  return order;
}

export async function deleteOrder(id: string): Promise<boolean> {
  if (await d1Ready()) {
    // 1. Fetch order details before deleting to clean up thread/messages if needed
    const existing = await getOrder(id);
    const threadId = existing?.threadId;

    // 2. Delete main order row
    await d1Execute(`DELETE FROM orders WHERE id = ?`, id);

    // 3. Clean up associated dependencies safely
    try {
      await d1Execute(`DELETE FROM order_items_snapshot WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM order_queue WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM account_batch_entries WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM order_status_history WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM order_status_history_v2 WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM coupon_redemptions WHERE order_id = ?`, id);
      await d1Execute(`DELETE FROM product_reviews WHERE order_id = ?`, id);
    } catch (e) {
      console.warn("[deleteOrder:tables_cleanup_warn]", e);
    }

    // 4. Clean up order-specific conversation thread and messages
    if (threadId) {
      try {
        await d1Execute(`DELETE FROM messages WHERE thread_id = ?`, threadId);
        await d1Execute(`DELETE FROM threads WHERE id = ? OR order_id = ?`, threadId, id);
      } catch (e) {
        console.warn("[deleteOrder:thread_cleanup_warn]", e);
      }
    }
    return true;
  }
  const { deleteStoreKey } = await import("./storage.server");
  const existing = await getOrder(id);
  if (existing?.threadId) {
    await deleteStoreKey(`messages/${existing.threadId}.json`);
    await deleteStoreKey(`threads/${existing.threadId}.json`);
    await mutateJson<string[]>(THREAD_INDEX_KEY, [], (ids) =>
      ids.filter((i) => i !== existing.threadId),
    );
  }
  await deleteStoreKey(orderKey(id));
  await mutateJson<string[]>(ORDER_INDEX_KEY, [], (ids) => ids.filter((i) => i !== id));
  return true;
}

/**
 * Automatically cleans up cancelled orders that have been cancelled for >= 7 days.
 * Only targets orders with status = 'cancelled'.
 * Preserves financial transactions and wallet ledger history with order code/metadata intact.
 */
export async function cleanupExpiredCancelledOrders(): Promise<number> {
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  const cutoffDate = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();
  let deletedCount = 0;

  try {
    if (await d1Ready()) {
      const expiredOrders = await d1All<{ id: string; doc: string }>(
        `SELECT id, doc FROM orders 
         WHERE status = 'cancelled' 
           AND (
             (cancelled_at IS NOT NULL AND cancelled_at <= ?)
             OR (cancelled_at IS NULL AND updated_at <= ?)
           )
         LIMIT 50`,
        cutoffDate,
        cutoffDate,
      );

      for (const row of expiredOrders) {
        try {
          const parsed = parse<Order>(row.doc, {} as Order);
          if (parsed.status === "cancelled") {
            await deleteOrder(row.id);
            deletedCount++;
          }
        } catch {
          await deleteOrder(row.id);
          deletedCount++;
        }
      }
    } else {
      const allOrders = await listOrders();
      for (const order of allOrders) {
        if (order.status === "cancelled") {
          const cancelledTime = new Date(
            order.cancelledAt || order.updatedAt || order.createdAt,
          ).getTime();
          if (Date.now() - cancelledTime >= SEVEN_DAYS_MS) {
            await deleteOrder(order.id);
            deletedCount++;
          }
        }
      }
    }
  } catch (err) {
    console.error("[cleanupExpiredCancelledOrders:err]", err);
  }

  return deletedCount;
}

/* --------------------------------- threads -------------------------------- */

function normalizeThread(thread: Thread): Thread {
  if (!thread.chatType) {
    if (thread.orderId) {
      thread.chatType = "ORDER_SUPPORT";
    } else if (thread.mode === "AI_ACTIVE") {
      thread.chatType = "AUTOMATED_SUPPORT";
    } else {
      thread.chatType = "GENERAL_SUPPORT";
    }
  }
  /*
    The expiry is derived here, not authored anywhere.

    Deriving it means every message that lands recomputes it for free, and no
    write can leave a thread carrying an expiry that no longer matches its
    kind — which is the state that would delete a conversation somebody was
    still having. Absent means "keeps for ever", unambiguously.
  */
  const expires = expiryFor(thread);
  if (expires) thread.expiresAt = expires;
  else delete thread.expiresAt;
  return thread;
}

export async function getThread(id: string): Promise<Thread | undefined> {
  if (await d1Ready()) {
    const row = await d1First<{ doc: string }>(`SELECT doc FROM threads WHERE id = ?`, id);
    const parsed = row ? parse<Thread | undefined>(row.doc, undefined) : undefined;
    return parsed ? normalizeThread(parsed) : undefined;
  }
  const parsed = await readJson<Thread | undefined>(`threads/${id}.json`, undefined);
  return parsed ? normalizeThread(parsed) : undefined;
}

export async function listThreads(): Promise<Thread[]> {
  if (await d1Ready()) {
    const rows = await d1All<{ doc: string }>(
      `SELECT doc FROM threads ORDER BY last_message_at DESC`,
    );
    return rows.map((r) => normalizeThread(parse<Thread>(r.doc, {} as Thread)));
  }
  const ids = await readJson<string[]>(THREAD_INDEX_KEY, []);
  const threads = await Promise.all(ids.map((id) => getThread(id)));
  return threads.filter((t): t is Thread => !!t).map(normalizeThread);
}

/**
 * The conversations that are still going.
 *
 * `processInactivityAndQueue()` runs on the every-minute cron and wanted these
 * — and got them by calling `listThreads()` and filtering the answer. That
 * reads the document of every conversation the shop has ever had, closed ones
 * included, ships them all to the Worker and parses each one, sixty times an
 * hour, to look at two fields. It is the same shape as the market config read
 * that was killing this cron before: read everything to find a little, and get
 * slower every week the shop is open.
 *
 * `status` and `mode` live inside the document rather than in columns, so the
 * filter is a JSON path. That still scans the table, but it scans it *inside
 * D1* — and what exceeds the CPU limit and kills the isolate is the Worker's
 * own parsing, not the database's read. Only open conversations cross the
 * wire now.
 *
 * `json_extract` raises on a malformed document and would take the whole sweep
 * down with one unreadable row, so `json_valid` is asked first, inside a CASE
 * that fixes the order of evaluation. Such a row is skipped — which is what
 * already happened, since `parse()` turned it into an object with no `status`
 * and the filter dropped it.
 *
 * `COALESCE` on `mode` for the reason SQL always needs it: a thread with no
 * mode yields NULL, `NULL <> 'RESOLVED'` is NULL rather than true, and the
 * open conversation would have been silently left out of the sweep.
 *
 * The status test is written as exactly `THREAD_STATUS_EXPR = 'open'` because
 * that is the expression `migrations/20261214_thread_status_index.sql` indexes:
 * SQLite uses an index on an expression only when the query spells the same
 * expression. Before that migration is applied the statement is the same scan
 * it always was, with the same answer; after it, D1 reads the open rows and no
 * others. This runs every minute and on every order-thread poll, which is what
 * made it one of the larger lines on the D1 read bill.
 */
export const THREAD_STATUS_EXPR = `(CASE WHEN json_valid(doc) THEN json_extract(doc, '$.status') END)`;

export async function listOpenThreads(): Promise<Thread[]> {
  if (await d1Ready()) {
    const rows = await d1All<{ doc: string }>(
      `SELECT doc FROM threads
        WHERE ${THREAD_STATUS_EXPR} = 'open'
          AND COALESCE(CASE WHEN json_valid(doc) THEN json_extract(doc, '$.mode') END, '') <> 'RESOLVED'
        ORDER BY last_message_at DESC`,
    );
    return rows.map((r) => normalizeThread(parse<Thread>(r.doc, {} as Thread)));
  }
  const all = await listThreads();
  return all.filter((t) => t.status === "open" && t.mode !== "RESOLVED");
}

/** How far back the admin inbox shows conversations that are already closed. */
export const ADMIN_INBOX_CLOSED_DAYS = 30;
/** And at most this many of them, newest first. */
export const ADMIN_INBOX_CLOSED_LIMIT = 200;

/**
 * The conversations the admin inbox lists: every open one, and the recently
 * closed ones.
 *
 * The inbox polls this every eight seconds, and it used to be `listThreads()` —
 * every conversation the shop has ever had, read and parsed on each poll for
 * as long as an admin kept the tab open. Closed conversations older than a
 * month are not something anybody works from the inbox; they are still in the
 * member's own history and reachable by link.
 *
 * Two bounded reads: the open ones (indexed, see `listOpenThreads`) and the
 * newest closed ones by `last_message_at` (indexed by `threads_last_msg_idx`),
 * skipping the assistant's own threads, which the inbox hides anyway and which
 * would otherwise crowd the 200 out. A legacy thread with no `chatType` is
 * still read and judged by `isAdminThread` like any other.
 */
export async function listAdminInboxThreads(now = new Date()): Promise<Thread[]> {
  const cutoff = new Date(
    now.getTime() - ADMIN_INBOX_CLOSED_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  if (await d1Ready()) {
    const [open, recent] = await Promise.all([
      listOpenThreads(),
      d1All<{ doc: string }>(
        `SELECT doc FROM threads
          WHERE last_message_at >= ?
            AND COALESCE(CASE WHEN json_valid(doc) THEN json_extract(doc, '$.chatType') END, '') <> 'AUTOMATED_SUPPORT'
          ORDER BY last_message_at DESC
          LIMIT ?`,
        cutoff,
        ADMIN_INBOX_CLOSED_LIMIT,
      ),
    ]);
    const byId = new Map<string, Thread>();
    for (const thread of open) byId.set(thread.id, thread);
    for (const row of recent) {
      const thread = normalizeThread(parse<Thread>(row.doc, {} as Thread));
      if (thread.id && !byId.has(thread.id)) byId.set(thread.id, thread);
    }
    return [...byId.values()].sort((a, b) =>
      String(b.lastMessageAt ?? "").localeCompare(String(a.lastMessageAt ?? "")),
    );
  }
  const all = await listThreads();
  return all.filter(
    (t) => (t.status === "open" && t.mode !== "RESOLVED") || (t.lastMessageAt ?? "") >= cutoff,
  );
}

/**
 * The orders that are still waiting for the admin to do something.
 *
 * A customer was shown «أنت السابع في الطابور» with nobody in front of them,
 * and the reason was that the queue counted every open conversation carrying
 * an order id. A conversation stays open long after its order is delivered —
 * that is the point of it — so the queue grew by one with every order the shop
 * ever completed and never shrank.
 *
 * The queue is a list of work, so it is built from the state of the work.
 * `ADMIN_FINISHED_ORDER_STATUSES` already names the states that are done as
 * far as the admin is concerned; this asks for their complement, positively,
 * because `status IN (...)` can use an index and `NOT IN (...)` cannot.
 *
 * Returns the ids, not the orders: the caller needs set membership and nothing
 * else, and reading whole order documents to answer a customer's poll is how
 * this sort of thing got expensive in the first place.
 */
export async function listUnfinishedOrderIds(): Promise<Set<string>> {
  const active = ORDER_STATUSES.filter((status) => !ADMIN_FINISHED_ORDER_STATUSES.includes(status));
  if (await d1Ready()) {
    const rows = await d1All<{ id: string }>(
      `SELECT id FROM orders WHERE status IN (${active.map(() => "?").join(", ")})`,
      ...active,
    );
    return new Set(rows.map((r) => String(r.id)));
  }
  const all = await listOrders();
  return new Set(
    all
      .filter((order) => !ADMIN_FINISHED_ORDER_STATUSES.includes(order.status))
      .map((order) => String(order.id)),
  );
}

/**
 * One conversation, by its own id or by the order it belongs to.
 *
 * The queue metrics needed this and reached it through the whole thread list,
 * on a customer's request rather than on a cron. Both columns are indexed.
 */
export async function findThreadByIdOrOrder(ref: string): Promise<Thread | undefined> {
  if (!ref) return undefined;
  if (await d1Ready()) {
    const row = await d1First<{ doc: string }>(
      `SELECT doc FROM threads WHERE id = ? OR order_id = ?
        ORDER BY last_message_at DESC LIMIT 1`,
      ref,
      ref,
    );
    const parsed = row ? parse<Thread | undefined>(row.doc, undefined) : undefined;
    return parsed ? normalizeThread(parsed) : undefined;
  }
  const all = await listThreads();
  return all.find((t) => t.id === ref || t.orderId === ref);
}

/** Threads owned by a single user — scoped at the query level, never filtered client-side. */
export async function listThreadsByUser(userId: string): Promise<Thread[]> {
  if (!userId) return [];
  if (await d1Ready()) {
    const rows = await d1All<{ doc: string }>(
      `SELECT doc FROM threads WHERE user_id = ? ORDER BY last_message_at DESC`,
      userId,
    );
    /*
      Expired assistant threads are filtered on read as well as swept by the
      cron, so the member's list is right the moment the clock passes rather
      than the next time the job happens to run. Only bot threads can be
      expired at all — see `thread-lifecycle.ts`.
    */
    return rows
      .map((r) => normalizeThread(parse<Thread>(r.doc, {} as Thread)))
      .filter((thread) => !hasExpired(thread));
  }
  const all = await listThreads();
  return all.filter((t) => t.userId === userId && !hasExpired(t));
}

export async function saveThread(thread: Thread): Promise<Thread> {
  const norm = normalizeThread(thread);
  if (await d1Ready()) {
    try {
      await d1Execute(
        `INSERT INTO threads (id, user_id, order_id, doc, last_message_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET 
           doc = excluded.doc, 
           last_message_at = excluded.last_message_at,
           user_id = excluded.user_id,
           order_id = excluded.order_id`,
        norm.id,
        norm.userId,
        norm.orderId ?? null,
        JSON.stringify(norm),
        norm.lastMessageAt,
      );
    } catch (err: any) {
      console.error(`[db:saveThread:error] threadId=${norm.id} userId=${norm.userId} error=`, err);
      throw err;
    }
    return norm;
  }
  await writeJson(`threads/${norm.id}.json`, norm);
  await mutateJson<string[]>(THREAD_INDEX_KEY, [], (ids) =>
    ids.includes(norm.id) ? ids : [norm.id, ...ids],
  );
  return norm;
}

/* -------------------------------- messages -------------------------------- */

/**
 * Reads one stored message document into a `ChatMessage` that is safe to hand
 * to any caller. See `chat-message-row.ts` for what the repair guarantees and
 * why a single unreadable row used to 500 the member's whole conversation.
 */
function parseMessageRow(raw: unknown, rowId?: string | null, threadId?: string): ChatMessage {
  return readMessageRow({ doc: raw, rowId, threadId });
}

export interface PaginatedMessagesResult {
  messages: ChatMessage[];
  hasMore: boolean;
  nextCursor: string | null;
  totalCount: number;
}

export interface SearchMessageResult {
  id: string;
  senderRole: string;
  senderName?: string;
  kind: string;
  createdAt: string;
  snippet: string;
  fullText?: string;
}

export function normalizeSearchText(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "") // remove tashkeel
    .replace(/[إأآٱ]/g, "ا") // normalize alef
    .replace(/ة/g, "ه") // normalize taa marbuta
    .replace(/[ىي]/g, "ي") // normalize yaa
    .replace(/ـ/g, "") // remove tatweel
    .replace(/\s+/g, " ")
    .trim();
}

export async function getMessages(threadId: string): Promise<ChatMessage[]> {
  if (await d1Ready()) {
    const rows = await d1All<{ id: string; doc: string }>(
      `SELECT id, doc FROM messages WHERE thread_id = ? ORDER BY created_at ASC`,
      threadId,
    );
    return rows.map((r) => parseMessageRow(r.doc, r.id, threadId));
  }
  return readJson<ChatMessage[]>(`messages/${threadId}.json`, []);
}

/**
 * A message cursor: the `createdAt` and `id` of one message.
 *
 * Accepts the base64 JSON form `nextCursor` hands out, and the plain
 * `<createdAt>,<id>` form, which is what a client that only has the last
 * message it holds can write without asking the server first. Returns null for
 * anything else, so a mangled cursor is refused rather than read as "from the
 * beginning of time".
 */
export function parseMessageCursor(cursor: string): { createdAt: string; id: string } | null {
  const raw = String(cursor ?? "").trim();
  if (!raw) return null;
  const comma = raw.lastIndexOf(",");
  if (comma > 0) {
    const createdAt = raw.slice(0, comma).trim();
    const id = raw.slice(comma + 1).trim();
    if (createdAt && !Number.isNaN(Date.parse(createdAt))) return { createdAt, id };
  }
  try {
    const decoded = JSON.parse(atob(raw)) as { createdAt?: unknown; id?: unknown };
    if (typeof decoded?.createdAt === "string" && decoded.createdAt) {
      return { createdAt: decoded.createdAt, id: typeof decoded.id === "string" ? decoded.id : "" };
    }
  } catch {
    /* not base64 JSON */
  }
  return null;
}

/** The cursor of a message, in the plain form `parseMessageCursor` reads. */
export function messageCursor(message: Pick<ChatMessage, "createdAt" | "id">): string {
  return `${message.createdAt},${message.id}`;
}

/**
 * The newest `limit` messages of a thread, oldest first.
 *
 * For the callers that wanted "the last few messages" and read the whole
 * conversation to get them — every assistant answer read the thread twice, and
 * an offline notice read it once more to look at three rows.
 */
export async function getRecentMessages(threadId: string, limit: number): Promise<ChatMessage[]> {
  const bounded = Math.min(Math.max(Math.floor(Number(limit) || 1), 1), 100);
  if (await d1Ready()) {
    const rows = await d1All<{ id: string; doc: string }>(
      `SELECT id, doc FROM messages WHERE thread_id = ?
        ORDER BY created_at DESC, id DESC LIMIT ?`,
      threadId,
      bounded,
    );
    return rows.reverse().map((r) => parseMessageRow(r.doc, r.id, threadId));
  }
  const all = await getMessages(threadId);
  return all.slice(-bounded);
}

/** The message a client sent under `clientMessageId`, if it was stored. One indexed read. */
export async function getMessageByClientId(
  threadId: string,
  clientMessageId: string,
): Promise<ChatMessage | undefined> {
  if (!clientMessageId) return undefined;
  if (await d1Ready()) {
    const row = await d1First<{ id: string; doc: string }>(
      `SELECT id, doc FROM messages WHERE thread_id = ? AND client_message_id = ?`,
      threadId,
      clientMessageId,
    );
    return row ? parseMessageRow(row.doc, row.id, threadId) : undefined;
  }
  const all = await getMessages(threadId);
  return all.find((m) => m.body?.["clientMessageId"] === clientMessageId);
}

export async function getPaginatedMessages(
  threadId: string,
  options?: {
    limit?: number;
    before?: string;
    around?: string;
    after?: string;
    includeTotal?: boolean;
  },
): Promise<PaginatedMessagesResult> {
  const limit = Math.min(Math.max(Number(options?.limit) || 10, 1), 50);

  /*
    Catching up: what arrived after the last message the screen holds.

    A phone that slept, a stream that dropped between the Durable Object and
    the browser — any message broadcast in that gap was simply never seen until
    a reload. With `after` the client asks for exactly the gap. Oldest first,
    bounded; `hasMore` means the gap is bigger than one page and the client
    should reload the newest page instead. No COUNT(*): that reads every row of
    the conversation, and nothing on this path needs the total.
  */
  if (options?.after) {
    const cursor = parseMessageCursor(options.after);
    if (!cursor) return { messages: [], hasMore: false, nextCursor: null, totalCount: 0 };
    if (!(await d1Ready())) {
      const all = await getMessages(threadId);
      const newer = all.filter(
        (m) =>
          m.createdAt > cursor.createdAt || (m.createdAt === cursor.createdAt && m.id > cursor.id),
      );
      return {
        messages: newer.slice(0, limit),
        hasMore: newer.length > limit,
        nextCursor: null,
        totalCount: all.length,
      };
    }
    const rows = await d1All<{ id: string; doc: string }>(
      `SELECT id, doc FROM messages
        WHERE thread_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
        ORDER BY created_at ASC, id ASC LIMIT ?`,
      threadId,
      cursor.createdAt,
      cursor.createdAt,
      cursor.id,
      limit + 1,
    );
    const hasMore = rows.length > limit;
    const page = (hasMore ? rows.slice(0, limit) : rows).map((r) =>
      parseMessageRow(r.doc, r.id, threadId),
    );
    return { messages: page, hasMore, nextCursor: null, totalCount: -1 };
  }

  if (!(await d1Ready())) {
    // Fallback to memory for non-D1 environments
    const all = await getMessages(threadId);
    const totalCount = all.length;
    let eligible = all;

    if (options?.around) {
      const targetIdx = all.findIndex((m) => m.id === options.around);
      if (targetIdx !== -1) {
        const half = Math.floor(limit / 2);
        const start = Math.max(0, targetIdx - half);
        const end = Math.min(all.length, start + limit);
        const slice = all.slice(start, end);
        const oldest = slice[0];
        const hasMore = start > 0;
        return {
          messages: slice,
          hasMore,
          nextCursor:
            oldest && hasMore
              ? btoa(JSON.stringify({ createdAt: oldest.createdAt, id: oldest.id }))
              : null,
          totalCount,
        };
      }
    }

    if (options?.before) {
      let beforeTime = "";
      let beforeId = "";
      try {
        const decoded = JSON.parse(atob(options.before));
        beforeTime = decoded.createdAt;
        beforeId = decoded.id;
      } catch {
        // Fallback for old cursor format
        const parts = options.before.split("_");
        beforeTime = parts[0] || "";
        beforeId = parts[1] || "";
      }

      eligible = all.filter((m) => {
        if (m.createdAt < beforeTime) return true;
        if (m.createdAt === beforeTime && beforeId && m.id < beforeId) return true;
        return false;
      });
    }

    const slice = eligible.slice(-limit);
    const hasMore = eligible.length > limit;
    const oldest = slice[0];

    return {
      messages: slice,
      hasMore,
      nextCursor:
        oldest && hasMore
          ? btoa(JSON.stringify({ createdAt: oldest.createdAt, id: oldest.id }))
          : null,
      totalCount,
    };
  }

  // D1 Path
  // Page readers already fetch one extra row for hasMore. Don't scan an
  // entire conversation on each open or scroll just to count its messages.
  const totalCount =
    options?.includeTotal === false && !options.around
      ? -1
      : (await d1First<{ count: number }>(
          `SELECT COUNT(*) as count FROM messages WHERE thread_id = ?`,
          threadId,
        ))?.count ?? 0;

  if (options?.around) {
    // Find the around message to get its created_at
    const aroundMsg = await d1First<{ created_at: string; id: string }>(
      `SELECT created_at, id FROM messages WHERE thread_id = ? AND id = ?`,
      threadId,
      options.around,
    );

    if (aroundMsg) {
      const half = Math.floor(limit / 2);

      // Fetch messages around this timestamp
      const rows = await d1All<{ doc: string; created_at: string; id: string }>(
        `SELECT doc, created_at, id FROM (
           SELECT doc, created_at, id FROM messages WHERE thread_id = ? AND (created_at > ? OR (created_at = ? AND id >= ?)) ORDER BY created_at ASC, id ASC LIMIT ?
         )
         UNION
         SELECT doc, created_at, id FROM (
           SELECT doc, created_at, id FROM messages WHERE thread_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?
         )
         ORDER BY created_at ASC, id ASC`,
        threadId,
        aroundMsg.created_at,
        aroundMsg.created_at,
        aroundMsg.id,
        limit - half,
        threadId,
        aroundMsg.created_at,
        aroundMsg.created_at,
        aroundMsg.id,
        half,
      );

      const slice = rows.map((r) => parseMessageRow(r.doc, r.id, threadId));
      const oldest = slice[0];
      const hasMore = Boolean(
        totalCount > slice.length &&
        oldest &&
        (oldest.id !== aroundMsg.id || slice.length === limit),
      );

      return {
        messages: slice,
        hasMore,
        nextCursor:
          oldest && hasMore
            ? btoa(JSON.stringify({ createdAt: oldest.createdAt, id: oldest.id }))
            : null,
        totalCount,
      };
    }
  }

  let query = `SELECT id, doc FROM messages WHERE thread_id = ?`;
  const params: any[] = [threadId];

  if (options?.before) {
    let beforeTime = "";
    let beforeId = "";
    try {
      const decoded = JSON.parse(atob(options.before));
      beforeTime = decoded.createdAt;
      beforeId = decoded.id;
    } catch {
      const parts = options.before.split("_");
      beforeTime = parts[0] || "";
      beforeId = parts[1] || "";
    }

    query += ` AND (created_at < ? OR (created_at = ? AND id < ?))`;
    params.push(beforeTime, beforeTime, beforeId);
  }

  // Fetch exactly limit + 1 to know if there's more
  query += ` ORDER BY created_at DESC, id DESC LIMIT ?`;
  params.push(limit + 1);

  const rows = await d1All<{ id: string; doc: string }>(query, ...params);
  const hasMore = rows.length > limit;
  const fetchedRows = hasMore ? rows.slice(0, limit) : rows;

  // They are ordered DESC in SQL, we need them ASC for the chat UI
  fetchedRows.reverse();

  const slice = fetchedRows.map((r) => parseMessageRow(r.doc, r.id, threadId));
  const oldest = slice[0];

  return {
    messages: slice,
    hasMore,
    nextCursor:
      oldest && hasMore
        ? btoa(JSON.stringify({ createdAt: oldest.createdAt, id: oldest.id }))
        : null,
    totalCount,
  };
}

export async function searchMessagesInThread(
  threadId: string,
  query: string,
  limit = 20,
): Promise<SearchMessageResult[]> {
  const cleanQ = normalizeSearchText(query);
  if (!cleanQ) return [];

  // Annotated: `let rows = []` infers `never[]` under strictNullChecks, and
  // every field read on a message below then failed to type.
  let rows: ChatMessage[] = [];
  if (await d1Ready()) {
    // If we have D1, we can just grab the docs, we don't need to load the whole JSON into memory array first,
    // but without FTS we still have to parse and search in JS.
    // However, fetching them from DB limits memory to just the serialized strings initially.
    const res = await d1All<{ id: string; doc: string }>(
      `SELECT id, doc FROM messages WHERE thread_id = ? ORDER BY created_at DESC`,
      threadId,
    );
    rows = res.map((r) => parseMessageRow(r.doc, r.id, threadId));
  } else {
    rows = [...(await getMessages(threadId))].reverse();
  }

  const results: SearchMessageResult[] = [];

  for (const msg of rows) {
    if (msg.kind === "item_credentials" || msg.kind === "item_verification_code") {
      continue;
    }

    const text = typeof msg.body["text"] === "string" ? msg.body["text"] : "";
    if (!text) continue;

    const normText = normalizeSearchText(text);
    if (normText.includes(cleanQ)) {
      // Find position in raw text approximately
      const matchIdx = normText.indexOf(cleanQ);
      const start = Math.max(0, matchIdx - 30);
      const end = Math.min(text.length, matchIdx + cleanQ.length + 40);
      const snippet =
        (start > 0 ? "..." : "") + text.slice(start, end).trim() + (end < text.length ? "..." : "");

      results.push({
        id: msg.id,
        senderRole: msg.senderRole,
        senderName: msg.senderName,
        kind: msg.kind,
        createdAt: msg.createdAt,
        snippet,
        // intentional omission of fullText to avoid leaking passwords in search payload
      });

      if (results.length >= limit) break;
    }
  }

  return results;
}

export async function appendMessage(
  threadId: string,
  message: Partial<ChatMessage> & { clientMessageId?: string },
): Promise<ChatMessage> {
  return (await appendMessageOnce(threadId, message)).message;
}

/**
 * `appendMessage`, saying whether the message was new.
 *
 * A retried send carries the same `clientMessageId`, and the store has always
 * collapsed it onto the first copy — but it returned that copy looking exactly
 * like a fresh write, so the route went on to run everything a new message
 * triggers a second time: queue re-entry, the admin notification, another
 * assistant answer. `duplicate` lets the caller stop.
 */
export async function appendMessageOnce(
  threadId: string,
  message: Partial<ChatMessage> & { clientMessageId?: string },
): Promise<{ message: ChatMessage; duplicate: boolean }> {
  const clientMessageId = message.clientMessageId;
  const body = { ...(message.body || {}) };
  if (clientMessageId) {
    body["clientMessageId"] = clientMessageId;
  }

  /*
    Every verification code gets its expiry stamped here, by the server, at the
    moment it is persisted.

    There are several ways to send one — the dedicated admin action, the account
    tools modal, a quick reply — and each used to decide the lifetime for itself
    (or not at all). Stamping it at the single point they all funnel through is
    what makes the 60 minutes a property of the code rather than a label the
    sender happened to attach, and it is what lets a refreshed card compute the
    real time remaining instead of restarting a local timer.
  */
  if (message.kind === "item_verification_code") {
    const createdAt = message.createdAt || new Date().toISOString();
    if (!body["expiresAt"]) body["expiresAt"] = deliveryOtpExpiry(createdAt);
    body["expiresInMinutes"] = DELIVERY_OTP_TTL_MINUTES;
    if (!body["sentAt"]) body["sentAt"] = createdAt;
  }

  const full: ChatMessage = {
    id: message.id || randomId("msg"),
    threadId: message.threadId || threadId,
    senderRole: message.senderRole || "system",
    kind: message.kind || "text",
    body,
    createdAt: message.createdAt || new Date().toISOString(),
    ...(message.senderName ? { senderName: message.senderName } : {}),
  };

  if (await d1Ready()) {
    // Check idempotency first if clientMessageId is present
    if (clientMessageId) {
      try {
        const existingRow = await d1First<{ doc: string }>(
          `SELECT doc FROM messages WHERE thread_id = ? AND client_message_id = ?`,
          threadId,
          clientMessageId,
        );
        if (existingRow) {
          return { message: parseMessageRow(existingRow.doc, null, threadId), duplicate: true };
        }
      } catch (err) {
        console.warn(`[db:appendMessage:idempotency_check_failed] threadId=${threadId}`, err);
      }
    }

    try {
      await d1Execute(
        `INSERT INTO messages (id, thread_id, doc, created_at, client_message_id) VALUES (?, ?, ?, ?, ?)`,
        full.id,
        threadId,
        JSON.stringify(full),
        full.createdAt,
        clientMessageId || null,
      );
    } catch (e: any) {
      if (
        clientMessageId &&
        (e.message?.includes("UNIQUE constraint failed") ||
          e.message?.includes("constraint failed"))
      ) {
        try {
          const existingRow = await d1First<{ doc: string }>(
            `SELECT doc FROM messages WHERE thread_id = ? AND client_message_id = ?`,
            threadId,
            clientMessageId,
          );
          if (existingRow) {
            return { message: parseMessageRow(existingRow.doc, null, threadId), duplicate: true };
          }
        } catch {
          // ignore
        }
      }
      console.error(
        `[db:appendMessage:error] threadId=${threadId} msgId=${full.id} senderRole=${full.senderRole} clientMsgId=${clientMessageId} error=`,
        e?.message || e,
      );
      throw e;
    }
  } else {
    await mutateJson<ChatMessage[]>(`messages/${threadId}.json`, [], (msgs) => [...msgs, full]);
  }

  /*
    Broadcast realtime event — and a member-safe copy for the member.

    The assistant's reply carries its reasoning trace and memory in
    `body.support`. Every HTTP read strips it for a member; this broadcast sent
    the stored row as it was, so the trace reached the member's browser over
    the stream anyway. Staff subscribers still get the full row.

    Awaited: a Worker may cancel what is still pending once the response is
    sent, and a broadcast lost that way is a message nobody sees until reload.
  */
  try {
    const { chatRealtime } = await import("./chat-realtime.server");
    const { redactMessageForMember } = await import("./redaction");
    const memberMessage = redactMessageForMember(full);
    await chatRealtime.broadcast(
      threadId,
      { type: "message.created", payload: { message: full, clientMessageId } },
      memberMessage === full
        ? undefined
        : {
            member: {
              type: "message.created",
              payload: { message: memberMessage, clientMessageId },
            },
          },
    );
  } catch (rtErr) {
    console.warn(`[db:appendMessage:broadcast_warning] threadId=${threadId}`, rtErr);
  }

  // Notification: Chat Message
  if (full.senderRole === "admin") {
    /*
      The member is told the shop wrote — on Telegram, or in the browser when
      Telegram does not reach them. `member-notify.server.ts` holds the rules
      (one channel, not while they are reading, never the delivered password);
      this only hands it the message. It never throws: the message is written
      and shown whatever happens to the notification.
    */
    try {
      const thread = await getThread(threadId);
      if (thread) {
        const { notifyMemberOfReply } = await import("./member-notify.server");
        await notifyMemberOfReply(thread, full);
      }
    } catch (notifyErr) {
      console.warn(`[db:appendMessage:notify_warning] threadId=${threadId}`, notifyErr);
    }
  }

  return { message: full, duplicate: false };
}

/* ---------------------------------- wallet --------------------------------- */

export async function getWalletTransactions(userId: string): Promise<WalletTransaction[]> {
  if (await d1Ready()) {
    // Auto-repair legacy bugged banan code transactions with fractional amounts
    try {
      const bugged = await d1All<{
        id: string;
        user_id: string;
        amount: number;
        description: string;
      }>(
        `SELECT id, user_id, amount, description FROM wallet_transactions WHERE user_id = ? AND description LIKE 'Banan Code:% (% IQD)' AND amount < 500`,
        userId,
      );
      for (const tx of bugged) {
        const match = tx.description?.match(/\((\d+)\s*IQD\)/i);
        if (match && match[1]) {
          const correctAmount = Number(match[1]);
          if (correctAmount > 0 && tx.amount < correctAmount) {
            const diff = correctAmount - tx.amount;
            await d1Execute(
              `UPDATE wallet_transactions SET amount = ? WHERE id = ?`,
              correctAmount,
              tx.id,
            );
            /*
              ROUND THE CORRECTION, NEVER THE BALANCE.

              This was `SET wallet_balance = ROUND(COALESCE(wallet_balance, 0) + ?)`,
              which rounds the member's WHOLE balance, not the amount being put
              right. A balance of 12,500.60 became 12,501 — and this runs inside
              a GET that the wallet page polls every five seconds, so it happened
              while a member was merely looking at the screen, with nothing in
              the statement to explain the change.

              The correction is a whole number already (it is parsed out of
              «(N IQD)»), and it is rounded here before binding rather than in
              SQL, so only the delta is ever rounded and the stored total keeps
              whatever precision it had.
            */
            await d1Execute(
              `UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + ? WHERE id = ?`,
              Math.round(diff),
              tx.user_id,
            );
          }
        }
      }
    } catch {
      // Ignore repair error if any
    }

    const rows = await d1All<any>(
      `SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC`,
      userId,
    );
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id || r.userId,
      kind: r.kind,
      amount: Number(r.amount) || 0,
      description: r.description || "",
      orderId: r.order_id || r.orderId || "",
      referenceType: r.reference_type || r.referenceType || "",
      referenceId: r.reference_id || r.referenceId || "",
      createdAt: r.created_at || r.createdAt || new Date().toISOString(),
    }));
  }
  return []; // Filesystem fallback omitted for brevity
}

export async function createWalletTransaction(
  tx: Omit<WalletTransaction, "id" | "createdAt">,
): Promise<WalletTransaction> {
  const full: WalletTransaction = {
    id: randomId("wtx"),
    createdAt: new Date().toISOString(),
    ...tx,
  };
  if (await d1Ready()) {
    await d1Execute(
      `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      full.id,
      full.userId,
      full.kind,
      full.amount,
      full.description ?? null,
      full.orderId ?? null,
      full.createdAt,
    );
  }
  return full;
}

/**
 * Move money in or out of a wallet.
 *
 * The balance is changed with a single conditional `UPDATE ... SET
 * wallet_balance = wallet_balance + ?` rather than a read-modify-write, so two
 * concurrent requests can never both read the same starting balance and clobber
 * each other. Debits carry their own `wallet_balance >= ?` guard, which is what
 * makes overdrawing impossible even under a race. The ledger row is written in
 * the same D1 batch and is skipped (`WHERE changes() = 1`) when the balance
 * update did not apply, so the ledger can never record a transfer that did not
 * happen.
 */
/**
 * Add bananas to a member, relative to whatever the column holds now.
 *
 * The two banana-code redemptions did this through `updateUser`, which is a
 * read-modify-write of the whole user row — the one thing `upsertUserRow` no
 * longer does for money. Redeeming two codes at once would have had the second
 * overwrite the first; now each adds to the stored value.
 */
export async function addBananaBalance(userId: string, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount === 0) return;
  if (await d1Ready()) {
    await d1Run(
      `UPDATE users SET banana_balance = COALESCE(banana_balance, 0) + ? WHERE id = ?`,
      amount,
      userId,
    );
    return;
  }
  // JSON driver (local sandbox): no SQL, and no concurrency to lose to either.
  const users = await readJson<User[]>(USERS_KEY, []);
  await writeJson(
    USERS_KEY,
    users.map((u) =>
      u.id === userId ? { ...u, bananaBalance: (Number(u.bananaBalance) || 0) + amount } : u,
    ),
  );
}

export async function adjustUserWalletBalance(
  userId: string,
  amount: number,
  kind: WalletTransactionKind,
  description?: string,
  orderId?: string,
): Promise<User | undefined> {
  if (!Number.isFinite(amount)) throw new Error("invalid_amount");

  const user = await findUserById(userId);
  if (!user) return undefined;

  if (!(await d1Ready())) {
    // JSON fallback driver (local sandbox only): no transactions available.
    const newBalance = (user.walletBalance ?? 0) + amount;
    if (newBalance < 0 && amount < 0) throw new Error("Insufficient wallet balance");
    const updated = await updateUser(userId, (u) => ({ ...u, walletBalance: newBalance }));
    if (updated) {
      await createWalletTransaction({
        userId,
        amount,
        kind,
        description: description ?? `Wallet adjustment: ${kind}`,
        orderId: orderId ?? "",
      });
    }
    return updated;
  }

  const now = new Date().toISOString();
  const balanceSql =
    amount < 0
      ? `UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ? AND wallet_balance >= ?`
      : `UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?`;
  const balanceParams = amount < 0 ? [amount, userId, -amount] : [amount, userId];
  const ledgerParams = [
    randomId("wtx"),
    userId,
    kind,
    amount,
    description ?? `Wallet adjustment: ${kind}`,
    orderId ?? "",
    now,
  ];
  const ledgerSql = `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, created_at)
            SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`;

  const db = getD1();
  if (db?.batch) {
    const results = await d1Batch([
      { sql: balanceSql, params: balanceParams },
      { sql: ledgerSql, params: ledgerParams },
    ]);
    if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
      throw new Error("Insufficient wallet balance");
    }
    return findUserById(userId);
  }

  // Driver without batch support: the guard still runs inside the single
  // UPDATE, so the balance stays correct; only the ledger row loses atomicity.
  const changed = await d1RunChanges(balanceSql, ...balanceParams);
  if (changed !== 1) throw new Error("Insufficient wallet balance");
  await d1Execute(
    `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ...ledgerParams,
  );
  return findUserById(userId);
}

export async function createRechargeRequest(
  req: Omit<WalletRechargeRequest, "id" | "status" | "createdAt" | "updatedAt">,
): Promise<WalletRechargeRequest> {
  const full: WalletRechargeRequest = {
    id: randomId("rrq"),
    status: "pending",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...req,
  };
  if (await d1Ready()) {
    await d1Execute(
      `INSERT INTO recharge_requests (id, user_id, amount, method, proof_url, eshop_code, banan_code, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      full.id,
      full.userId,
      full.amount,
      full.method,
      full.proofUrl ?? null,
      full.eshopCode ?? null,
      full.bananCode ?? null,
      full.status,
      full.createdAt,
      full.updatedAt,
    );
  }
  return full;
}

/**
 * D1 hands back the raw column names. The rest of the app — and every review
 * screen — reads the camelCase shape, so a `SELECT *` passed straight through
 * silently produced a request with no proofUrl and no userId: staff could not
 * see the receipt or tell whose it was.
 */
function rowToRechargeRequest(row: Record<string, unknown>): WalletRechargeRequest {
  const text = (value: unknown) =>
    value === null || value === undefined ? undefined : String(value);
  return {
    id: String(row["id"] ?? ""),
    userId: String(row["user_id"] ?? row["userId"] ?? ""),
    amount: Number(row["amount"] ?? 0),
    method: String(row["method"] ?? "") as RechargeMethod,
    status: String(row["status"] ?? "pending") as RechargeStatus,
    createdAt: String(row["created_at"] ?? row["createdAt"] ?? ""),
    updatedAt: String(row["updated_at"] ?? row["updatedAt"] ?? ""),
    ...(text(row["proof_url"] ?? row["proofUrl"])
      ? { proofUrl: text(row["proof_url"] ?? row["proofUrl"])! }
      : {}),
    ...(text(row["eshop_code"] ?? row["eshopCode"])
      ? { eshopCode: text(row["eshop_code"] ?? row["eshopCode"])! }
      : {}),
    ...(text(row["banan_code"] ?? row["bananCode"])
      ? { bananCode: text(row["banan_code"] ?? row["bananCode"])! }
      : {}),
    ...(text(row["admin_notes"] ?? row["adminNotes"])
      ? { adminNotes: text(row["admin_notes"] ?? row["adminNotes"])! }
      : {}),
    ...(text(row["reviewed_by"]) ? { reviewedBy: text(row["reviewed_by"])! } : {}),
    ...(text(row["reviewed_by_name"]) ? { reviewedByName: text(row["reviewed_by_name"])! } : {}),
    ...(text(row["reviewed_at"]) ? { reviewedAt: text(row["reviewed_at"])! } : {}),
    ...(text(row["review_source"]) ? { reviewSource: text(row["review_source"])! } : {}),
    ...(row["credited_amount"] === null || row["credited_amount"] === undefined
      ? {}
      : { creditedAmount: Number(row["credited_amount"]) }),
  };
}

export async function getRechargeRequest(
  requestId: string,
): Promise<WalletRechargeRequest | undefined> {
  if (!(await d1Ready())) return undefined;
  const row = await d1First<Record<string, unknown>>(
    `SELECT * FROM recharge_requests WHERE id = ?`,
    requestId,
  );
  return row ? rowToRechargeRequest(row) : undefined;
}

/** The member's details a reviewer needs, and nothing they do not. */
function reviewerVisibleUser(user: User): NonNullable<RechargeRequestWithUser["user"]> {
  return {
    id: user.id,
    name: user.name,
    ...(user.phone ? { phone: user.phone } : {}),
    ...(user.username ? { username: user.username } : {}),
    ...(user.email ? { email: user.email } : {}),
    walletBalance: Number(user.walletBalance ?? 0),
    isAdmin: Boolean(user.isAdmin),
    ...(user.createdAt ? { createdAt: user.createdAt } : {}),
  };
}

export async function getRechargeRequestWithUser(
  requestId: string,
): Promise<RechargeRequestWithUser | undefined> {
  const request = await getRechargeRequest(requestId);
  if (!request) return undefined;
  const [user, settings] = await Promise.all([
    findUserById(request.userId),
    request.status === "pending" && isDollarRechargeMethod(request.method) ? getStoreSettings() : undefined,
  ]);
  const expectedIqd = request.status === "pending"
    ? rechargeCredit(request.method, request.amount, settings).credited
    : undefined;
  return { ...request, expectedIqd, ...(user ? { user: reviewerVisibleUser(user) } : {}) };
}

export interface RechargeReviewResult {
  ok: boolean;
  /** Why it did not go through, when it did not. */
  reason?: "not_found" | "already_settled" | "credit_failed" | "rate_changed";
  request?: WalletRechargeRequest;
  creditedAmount?: number;
  /** The member's balance after a successful approval. */
  balance?: number;
}

export interface RechargeReviewer {
  expectedIqd?: number;
  id: string;
  name?: string;
  /** Where the decision was taken: "admin_panel", "telegram", ... */
  source?: string;
  notes?: string;
}

/**
 * Approve a top-up and credit the member.
 *
 * The status is claimed with a guarded UPDATE so two reviewers — or the
 * dashboard and the Telegram bot pressing at the same moment — can never both
 * win, and the money is credited exactly once. If the credit itself fails, the
 * claim is released so the request goes back to pending rather than sitting
 * marked approved with nothing paid.
 */
export async function approveRechargeRequest(
  requestId: string,
  reviewer: RechargeReviewer,
): Promise<RechargeReviewResult> {
  if (!(await d1Ready())) return { ok: false, reason: "not_found" };

  const existing = await getRechargeRequest(requestId);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status !== "pending") {
    return { ok: false, reason: "already_settled", request: existing };
  }

  // Calculate before claiming. A settings read failure must leave the request pending.
  const settings = isDollarRechargeMethod(existing.method) ? await getStoreSettings() : undefined;
  const finalAmount = rechargeCredit(existing.method, existing.amount, settings).credited;
  if (reviewer.expectedIqd != null && reviewer.expectedIqd !== finalAmount) {
    return { ok: false, reason: "rate_changed", request: existing };
  }
  const now = new Date().toISOString();
  const claimed = await d1RunChanges(
    `UPDATE recharge_requests
        SET status = 'approved', admin_notes = ?, updated_at = ?,
            reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ?, review_source = ?
      WHERE id = ? AND status = 'pending'`,
    reviewer.notes ?? null,
    now,
    reviewer.id,
    reviewer.name ?? null,
    now,
    reviewer.source ?? "admin_panel",
    requestId,
  );
  if (claimed !== 1) {
    return { ok: false, reason: "already_settled", request: await getRechargeRequest(requestId) };
  }

  /*
    The eShop bonus, and — for a dollar method — the conversion to dinars.

    The top-up sheet asks for a card's value in dollars and promises
    «(value + bonus) × rate» in dinars, but this credited the dollar figure as
    if it were dinars: a $20 eShop card became 23 IQD. In production every
    eShop-card request (4, all $10–$70) had been rejected rather than approved.
    `rechargeCredit` is the one rule, shared with the reviewer's Telegram card.
    Settings only — the catalogue has nothing to say about a top-up.
  */
  let updatedUser: User | undefined;
  try {
    updatedUser = await adjustUserWalletBalance(
      existing.userId,
      finalAmount,
      "deposit",
      `Recharge approved: ${existing.method} (${requestId})`,
    );
    if (!updatedUser) throw new Error("wallet_user_not_found");
  } catch (error) {
    // Release the claim: an approved row with no credit is money the member
    // never receives and nobody notices.
    await d1Execute(
      `UPDATE recharge_requests
          SET status = 'pending', reviewed_by = NULL, reviewed_by_name = NULL,
              reviewed_at = NULL, review_source = NULL, updated_at = ?
        WHERE id = ? AND status = 'approved'`,
      new Date().toISOString(),
      requestId,
    );
    console.error("[wallet] crediting an approved recharge failed", requestId, error);
    return { ok: false, reason: "credit_failed", request: existing };
  }

  await d1Execute(
    `UPDATE recharge_requests SET credited_amount = ? WHERE id = ?`,
    finalAmount,
    requestId,
  );

  const settled = await getRechargeRequest(requestId);

  /*
    Tell the member their money arrived.

    Neither settling function said anything to anybody through any channel —
    not Telegram, not even an in-app row. The shop is told the moment a top-up
    request arrives, and the member who sent the receipt was never told the
    verdict, so the only way to find out their wallet had been credited was to
    keep opening the app and looking.

    Best-effort and after the credit: a message about money already in the
    wallet must not be able to fail the crediting of it.
  */
  await notifyRechargeVerdict(existing.userId, "approved", finalAmount, requestId);

  return {
    ok: true,
    ...(settled ? { request: settled } : {}),
    creditedAmount: finalAmount,
    ...(updatedUser ? { balance: Number(updatedUser.walletBalance ?? 0) } : {}),
  };
}

/**
 * Reject a top-up.
 *
 * Guarded on `pending` for the same reason approval is: without it an already
 * approved request could be flipped to rejected after the wallet was credited,
 * leaving a paid member with a rejected record.
 */
export async function rejectRechargeRequest(
  requestId: string,
  reviewer: RechargeReviewer,
): Promise<RechargeReviewResult> {
  if (!(await d1Ready())) return { ok: false, reason: "not_found" };

  const existing = await getRechargeRequest(requestId);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status !== "pending") {
    return { ok: false, reason: "already_settled", request: existing };
  }

  const now = new Date().toISOString();
  const claimed = await d1RunChanges(
    `UPDATE recharge_requests
        SET status = 'rejected', admin_notes = ?, updated_at = ?,
            reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ?, review_source = ?
      WHERE id = ? AND status = 'pending'`,
    reviewer.notes ?? null,
    now,
    reviewer.id,
    reviewer.name ?? null,
    now,
    reviewer.source ?? "admin_panel",
    requestId,
  );
  if (claimed !== 1) {
    return { ok: false, reason: "already_settled", request: await getRechargeRequest(requestId) };
  }

  /* And the same when it is refused — see the note in the approval above. */
  await notifyRechargeVerdict(
    existing.userId,
    "rejected",
    // A dollar method's amount is in dollars; the notice speaks in dinars or not at all.
    isDollarRechargeMethod(existing.method) ? 0 : Number(existing.amount ?? 0),
    requestId,
  );

  return {
    ok: true,
    ...((await getRechargeRequest(requestId))
      ? { request: (await getRechargeRequest(requestId))! }
      : {}),
  };
}

/**
 * What the member is told about their top-up, and by `notifyMember`: on
 * Telegram or the browser, and by email because it is their money.
 *
 * Awaited — it was a bare `void`, which a Worker may drop the moment the
 * reviewer's answer is sent — and unable to undo anything: the wallet has
 * already been credited or the request already refused, and what is awaited is
 * a hand-off to the queue that swallows its own failure.
 *
 * The amount is stated because the credited figure can differ from the one
 * requested — a bonus, or a correction the reviewer made — and a member seeing
 * a different number in their wallet with no explanation is a support ticket.
 */
async function notifyRechargeVerdict(
  userId: string,
  verdict: "approved" | "rejected",
  amount: number,
  requestId: string,
): Promise<void> {
  try {
    const { notifyMember } = await import("./member-notify.server");
    await notifyMember({
      type: verdict === "approved" ? "topup_approved" : "topup_rejected",
      userId: String(userId ?? ""),
      requestId,
      amountIqd: amount,
    });
  } catch (error) {
    console.warn("[wallet:recharge_verdict_notify_failed]", {
      verdict,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function consumeBananCode(
  userId: string,
  rawCode: string,
): Promise<{ success: boolean; amount?: number; currency?: string; error?: string }> {
  const code = String(rawCode ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!code) return { success: false, error: "يرجى إدخال الكود" };

  const store = await getStore();
  const now = new Date().toISOString();

  if (await d1Ready()) {
    const bc = await d1First<{ id: string; code: string; value: number; is_used: number }>(
      `SELECT * FROM banan_codes WHERE UPPER(code) = ? AND is_used = 0`,
      code,
    );
    if (!bc) return { success: false, error: "كود غير صالح أو مستخدم مسبقاً" };

    const claimed = await d1RunChanges(
      `UPDATE banan_codes SET is_used = 1, used_by = ?, used_at = ?
       WHERE id = ? AND is_used = 0`,
      userId,
      now,
      bc.id,
    );
    if (claimed !== 1) return { success: false, error: "كود غير صالح أو مستخدم مسبقاً" };

    // Credit full amount directly in IQD (Iraqi Dinar)
    await adjustUserWalletBalance(
      userId,
      bc.value,
      "deposit",
      `كود بنانتو: ${bc.code} (${bc.value.toLocaleString("en-US")} د.ع)`,
    );

    // Reward user with bananas based on dinarPerBanana setting
    const dinarPerBanana = Number(store.settings?.["dinarPerBanana"] || 1000);
    if (dinarPerBanana > 0) {
      const bananasEarned = Math.floor(bc.value / dinarPerBanana);
      // The wallet credit above is the money the code is worth; the bananas
      // are a bonus, and under maintenance the bonus is paused.
      if (bananasEarned > 0 && !isUnderMaintenance("bananas")) {
        await addBananaBalance(userId, bananasEarned);
      }
    }

    return { success: true, amount: bc.value, currency: "IQD" };
  }

  // Fallback storage when D1 is not active
  let targetCode: BananCode | undefined;
  await mutateJson<BananCode[]>("banan_codes.json", [], (list) => {
    return list.map((c) => {
      if (c.code.toUpperCase() === code && !c.isUsed) {
        targetCode = c;
        return {
          ...c,
          isUsed: true,
          usedBy: userId,
          usedAt: now,
        };
      }
      return c;
    });
  });

  if (!targetCode) {
    return { success: false, error: "كود غير صالح أو مستخدم مسبقاً" };
  }

  await adjustUserWalletBalance(
    userId,
    targetCode.value,
    "deposit",
    `كود بنانتو: ${targetCode.code} (${targetCode.value.toLocaleString("en-US")} د.ع)`,
  );

  const dinarPerBanana = Number(store.settings?.["dinarPerBanana"] || 1000);
  if (dinarPerBanana > 0) {
    const bananasEarned = Math.floor(targetCode.value / dinarPerBanana);
    if (bananasEarned > 0 && !isUnderMaintenance("bananas")) {
      await addBananaBalance(userId, bananasEarned);
    }
  }

  return { success: true, amount: targetCode.value, currency: "IQD" };
}

export async function createBananCode(value: number): Promise<BananCode> {
  const codes = await createBananCodesBatch(value, 1);
  if (!codes[0]) {
    throw new Error("Failed to create BananCode");
  }
  return codes[0];
}

export async function createBananCodesBatch(value: number, count = 1): Promise<BananCode[]> {
  const effectiveCount = Math.max(1, Math.min(100, Math.floor(Number(count) || 1)));
  const codes: BananCode[] = [];
  const now = new Date().toISOString();

  for (let i = 0; i < effectiveCount; i++) {
    const rawSuffix = randomId("BANAN")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 7);
    const code = `BANAN${rawSuffix}`.slice(0, 12);
    codes.push({
      id: randomId("bc"),
      code,
      value,
      isUsed: false,
      createdAt: now,
    });
  }

  if (await d1Ready()) {
    for (const c of codes) {
      await d1Execute(
        `INSERT INTO banan_codes (id, code, value, is_used, created_at) VALUES (?, ?, ?, ?, ?)`,
        c.id,
        c.code,
        c.value,
        0,
        c.createdAt,
      );
    }
  } else {
    await mutateJson<BananCode[]>("banan_codes.json", [], (list) => [...codes, ...list]);
  }

  return codes;
}

export interface BananCodeDetail {
  id: string;
  code: string;
  value: number;
  isUsed: boolean;
  usedBy?: string;
  usedAt?: string;
  createdAt: string;
  usedByUser?: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    username?: string;
    memberNo?: string;
  } | null;
}

export async function listBananCodesWithDetails(): Promise<BananCodeDetail[]> {
  if (await d1Ready()) {
    const rows = await d1All<{
      id: string;
      code: string;
      value: number;
      is_used: number;
      used_by: string | null;
      used_at: string | null;
      created_at: string;
      user_name: string | null;
      user_email: string | null;
      user_phone: string | null;
      user_member_no: string | null;
      user_username: string | null;
    }>(
      `SELECT 
        bc.id,
        bc.code,
        bc.value,
        bc.is_used,
        bc.used_by,
        bc.used_at,
        bc.created_at,
        u.name as user_name,
        u.email as user_email,
        u.phone as user_phone,
        u.member_no as user_member_no,
        u.username as user_username
      FROM banan_codes bc
      LEFT JOIN users u ON u.id = bc.used_by
      ORDER BY bc.created_at DESC
      LIMIT 500`,
    );

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      value: Number(r.value),
      isUsed: Boolean(r.is_used),
      usedBy: r.used_by ?? undefined,
      usedAt: r.used_at ?? undefined,
      createdAt: r.created_at,
      usedByUser: r.used_by
        ? {
            id: r.used_by,
            name: r.user_name || "مستخدم مسجل",
            email: r.user_email ?? undefined,
            phone: r.user_phone ?? undefined,
            username: r.user_username ?? undefined,
            memberNo: r.user_member_no ?? undefined,
          }
        : null,
    }));
  }

  // Fallback storage
  const rawCodes = await readJson<BananCode[]>("banan_codes.json", []);
  const users = await getUsers();
  const userMap = new Map(users.map((u) => [u.id, u]));

  return rawCodes.map((c) => {
    const u = c.usedBy ? userMap.get(c.usedBy) : undefined;
    return {
      id: c.id,
      code: c.code,
      value: Number(c.value),
      isUsed: Boolean(c.isUsed),
      usedBy: c.usedBy,
      usedAt: c.usedAt,
      createdAt: c.createdAt,
      usedByUser: c.usedBy
        ? {
            id: c.usedBy,
            name: u?.name || "مستخدم مسجل",
            email: u?.email,
            phone: u?.phone,
            username: u?.username,
            memberNo: u?.memberNo,
          }
        : null,
    };
  });
}

export async function deleteBananCode(id: string): Promise<boolean> {
  if (await d1Ready()) {
    const changes = await d1RunChanges(`DELETE FROM banan_codes WHERE id = ? AND is_used = 0`, id);
    return changes > 0;
  }
  let deleted = false;
  await mutateJson<BananCode[]>("banan_codes.json", [], (list) => {
    const item = list.find((c) => c.id === id);
    if (item && !item.isUsed) {
      deleted = true;
      return list.filter((c) => c.id !== id);
    }
    return list;
  });
  return deleted;
}

/**
 * Every top-up request, newest first, with the member attached.
 *
 * The listing is what a reviewer decides on, so it carries the identity and
 * the balance rather than a bare user id, and it keeps settled requests: they
 * are the log of what was approved, by whom and for how much.
 */
export async function listAllRechargeRequests(
  options: { limit?: number; users?: User[] } = {},
): Promise<RechargeRequestWithUser[]> {
  if (!(await d1Ready())) return [];

  const limit = Math.min(Math.max(Number(options.limit ?? 400), 1), 1000);
  const rows = await d1All<Record<string, unknown>>(
    `SELECT * FROM recharge_requests ORDER BY created_at DESC LIMIT ?`,
    limit,
  );
  const requests: RechargeRequestWithUser[] = rows.map(rowToRechargeRequest);
  if (requests.length === 0) return [];

  // One pass over the members involved rather than a lookup per row.
  const [users, settings] = await Promise.all([
    options.users ?? getUsers(),
    requests.some((r) => r.status === "pending" && isDollarRechargeMethod(r.method)) ? getStoreSettings() : undefined,
  ]);
  const byId = new Map(users.map((user) => [user.id, user]));
  return requests.map((request) => {
    if (request.status === "pending") {
      request.expectedIqd = rechargeCredit(request.method, request.amount, settings).credited;
    }
    const user = byId.get(request.userId);
    if (!user) return request;
    // `userName` is kept alongside the full member object because the Mini App
    // review card reads it directly.
    return { ...request, userName: user.name, user: reviewerVisibleUser(user) };
  });
}

export async function listAllUsers(): Promise<User[]> {
  return getUsers();
}

export async function listUserTransactions(userId: string): Promise<WalletTransaction[]> {
  return getWalletTransactions(userId);
}

export async function listRechargeRequestsByUser(
  userId: string,
  options: { limit?: number } = {},
): Promise<WalletRechargeRequest[]> {
  if (!(await d1Ready())) return [];
  const limit = Math.min(Math.max(Number(options.limit ?? 100), 1), 500);
  const rows = await d1All<Record<string, unknown>>(
    `SELECT * FROM recharge_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    userId,
    limit,
  );
  return rows.map(rowToRechargeRequest);
}

/* -------------------------------- preferences ------------------------------ */

export async function getUserPreferences(userId: string): Promise<any> {
  const row = await d1First<{ prefs_json: string }>(
    `SELECT prefs_json FROM user_preferences WHERE user_id = ?`,
    userId,
  );
  return row ? JSON.parse(row.prefs_json) : {};
}

export async function saveUserPreferences(userId: string, prefs: any): Promise<void> {
  const now = new Date().toISOString();
  await d1Execute(
    `INSERT INTO user_preferences (user_id, prefs_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(prefs),
    now,
  );
}

/* -------------------------------- activity --------------------------------- */

export async function logLogin(params: {
  userId: string;
  type: string;
  provider?: string;
  request: Request;
}) {
  const { userId, type, provider, request } = params;
  const { getRequestInfo } = await import("./activity.functions.server");
  const info = await getRequestInfo(request);

  await d1Execute(
    `INSERT INTO login_history (
      id, user_id, type, provider, device_info_json, ip_hash, region, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    randomId("log"),
    userId,
    type,
    provider || null,
    JSON.stringify({
      userAgent: info.userAgent,
      deviceType: info.deviceType,
      browser: info.browser,
      os: info.os,
    }),
    info.ipHash,
    null, // region could be added from cf-ipcountry if available
    new Date().toISOString(),
  );
}
