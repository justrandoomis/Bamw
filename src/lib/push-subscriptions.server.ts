/**
 * Browser push: the stored subscriptions, and the one function that sends.
 *
 * Off — and every caller hides it — until the owner sets all three secrets:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https:)
 * `node scripts/generate-vapid-keys.mjs` prints a pair.
 *
 * The table is made on first use, like the contests' and the rate limiter's,
 * so turning the feature on needs no migration.
 */
import { d1All, d1First, d1Run, d1RunChanges, getD1 } from "./d1.server";
import { env } from "./env.server";
import { joinShared, SCHEMA_WAIT_MS, trackShared } from "./shared-wait.server";
import {
  base64UrlDecode,
  encryptPushPayload,
  vapidAuthorization,
  vapidKeysUsable,
  type VapidKeys,
} from "./web-push/crypto";
import type { PushSubscriptionInput } from "./web-push/subscription";

/** One member, this many devices. A new one past it replaces the longest-quiet. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_MEMBER = 10;

/** Push services hold an undelivered message this long, then drop it. A reply older than a day is old news. */
const PUSH_TTL_SECONDS = 24 * 60 * 60;
const PUSH_TIMEOUT_MS = 10_000;

export function vapidKeys(): VapidKeys | null {
  const keys = {
    publicKey: (env("VAPID_PUBLIC_KEY") ?? "").trim(),
    privateKey: (env("VAPID_PRIVATE_KEY") ?? "").trim(),
    subject: (env("VAPID_SUBJECT") ?? "").trim(),
  };
  return vapidKeysUsable(keys) ? keys : null;
}

export function webPushConfigured(): boolean {
  return vapidKeys() !== null && Boolean(getD1());
}

/* ------------------------------------------------------------------ schema */

let schemaReady: Promise<void> | undefined;

export function ensurePushSchema(): Promise<void> {
  if (!getD1()) return Promise.resolve();
  if (!schemaReady) {
    schemaReady = (async () => {
      await d1Run(`CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        created_at TEXT NOT NULL,
        last_ok_at TEXT
      )`);
      await d1Run(
        `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions (user_id)`,
      );
    })().catch((error) => {
      schemaReady = undefined;
      throw error;
    });
    trackShared(schemaReady);
    return schemaReady;
  }
  const shared = schemaReady;
  return joinShared(shared, {
    label: "push-schema",
    waitMs: SCHEMA_WAIT_MS,
    restart: () => {
      if (schemaReady === shared) schemaReady = undefined;
      return ensurePushSchema();
    },
  });
}

/* -------------------------------------------------------------------- rows */

export interface StoredPushSubscription {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  last_ok_at: string | null;
}

/**
 * Keep a device's subscription for this member.
 *
 * The endpoint is the key, so a device that re-subscribes — or that a second
 * member signs into and turns on — moves to whoever asked last: a device
 * belongs to the person holding it now, not to the first account it served.
 */
export async function savePushSubscription(
  userId: string,
  subscription: PushSubscriptionInput,
  label: string,
): Promise<void> {
  await ensurePushSchema();
  const now = new Date().toISOString();
  await d1Run(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, created_at, last_ok_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       last_ok_at = excluded.last_ok_at`,
    subscription.endpoint,
    userId,
    subscription.p256dh,
    subscription.auth,
    label.slice(0, 60),
    now,
    now,
  );
  /*
    The cap, in one statement with a fixed number of parameters: everything of
    this member's past the newest N goes. Ordered by the last time a push got
    through, so a phone in daily use outlives a laptop nobody has opened.
  */
  await d1Run(
    `DELETE FROM push_subscriptions
      WHERE user_id = ?
        AND endpoint NOT IN (
          SELECT endpoint FROM push_subscriptions
           WHERE user_id = ?
           ORDER BY COALESCE(last_ok_at, created_at) DESC
           LIMIT ?
        )`,
    userId,
    userId,
    MAX_PUSH_SUBSCRIPTIONS_PER_MEMBER,
  );
}

/** Only the member's own row: an endpoint someone else learnt does not let them unsubscribe it. */
export async function deletePushSubscription(userId: string, endpoint: string): Promise<boolean> {
  await ensurePushSchema();
  return (
    (await d1RunChanges(
      `DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?`,
      endpoint,
      userId,
    )) > 0
  );
}

export async function listPushSubscriptions(userId: string): Promise<StoredPushSubscription[]> {
  if (!getD1()) return [];
  await ensurePushSchema();
  return d1All<StoredPushSubscription>(
    `SELECT endpoint, user_id, p256dh, auth, user_agent, created_at, last_ok_at
       FROM push_subscriptions WHERE user_id = ?
      ORDER BY COALESCE(last_ok_at, created_at) DESC
      LIMIT ${MAX_PUSH_SUBSCRIPTIONS_PER_MEMBER}`,
    userId,
  );
}

export async function hasPushSubscription(userId: string, endpoint: string): Promise<boolean> {
  if (!getD1()) return false;
  await ensurePushSchema();
  return Boolean(
    await d1First<{ endpoint: string }>(
      `SELECT endpoint FROM push_subscriptions WHERE endpoint = ? AND user_id = ?`,
      endpoint,
      userId,
    ),
  );
}

/**
 * Whether any device of this member's is subscribed. One indexed read.
 *
 * A row is a live device: one the push service calls dead (404/410) is deleted
 * the moment a send finds out. Off when the keys are not set — a subscription
 * nothing can send to reaches nobody.
 */
export async function memberHasPush(userId: string): Promise<boolean> {
  if (!userId || !webPushConfigured()) return false;
  try {
    await ensurePushSchema();
    return Boolean(
      await d1First<{ user_id: string }>(
        `SELECT user_id FROM push_subscriptions WHERE user_id = ? LIMIT 1`,
        userId,
      ),
    );
  } catch (error) {
    console.warn("[push:lookup_failed]", {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/* -------------------------------------------------------------------- send */

/** What the service worker's `push` handler reads. Kept small: push bodies cap near 4 KB. */
export interface PushMessage {
  title: string;
  body: string;
  /** Same tag replaces the earlier notification: one per conversation, not one per reply. */
  tag: string;
  /** Same-origin path the tap opens. */
  url: string;
}

export type PushOutcome = "ok" | "gone" | "failed";

/**
 * Send one message to one subscription.
 *
 * `gone` is the push service saying the subscription is dead (404/410) —
 * the browser unsubscribed, the member cleared site data — and the caller
 * deletes it. Anything else that fails is `failed` and is left alone: a 429
 * or a 5xx today says nothing about tomorrow.
 */
export async function sendWebPush(
  subscription: Pick<StoredPushSubscription, "endpoint" | "p256dh" | "auth">,
  message: PushMessage,
  options: { topic?: string } = {},
): Promise<PushOutcome> {
  const keys = vapidKeys();
  if (!keys) return "failed";
  try {
    const payload = new TextEncoder().encode(
      JSON.stringify({
        title: message.title.slice(0, 120),
        body: message.body.slice(0, 600),
        tag: message.tag.slice(0, 120),
        url: message.url.startsWith("/") ? message.url : "/",
      }),
    );
    const body = await encryptPushPayload(
      payload,
      base64UrlDecode(subscription.p256dh),
      base64UrlDecode(subscription.auth),
    );
    const headers: Record<string, string> = {
      Authorization: await vapidAuthorization(subscription.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(PUSH_TTL_SECONDS),
      Urgency: "high",
    };
    /*
      RFC 8030 §5.4: a newer message with the same topic replaces one the
      device has not collected yet, so a phone that was off while support sent
      three replies wakes to one notification. At most 32 base64url characters.
    */
    const topic = (options.topic ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
    if (topic) headers["Topic"] = topic;

    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers,
      body: body as unknown as BodyInit,
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    if (response.status === 404 || response.status === 410) return "gone";
    if (!response.ok) {
      // The status only: the endpoint is a capability and stays out of the logs.
      console.warn("[push:send_failed]", { status: response.status });
      return "failed";
    }
    return "ok";
  } catch (error) {
    console.warn("[push:send_error]", {
      error: error instanceof Error ? error.message : String(error),
    });
    return "failed";
  }
}

/**
 * Send to every device the member turned on; drop the dead ones, stamp the live ones.
 *
 * Returns how many devices it reached. Never throws.
 */
export async function pushToMember(
  userId: string,
  message: PushMessage,
  options: { topic?: string } = {},
): Promise<{ sent: number; gone: number; failed: number }> {
  const tally = { sent: 0, gone: 0, failed: 0 };
  if (!userId || !webPushConfigured()) return tally;
  let subscriptions: StoredPushSubscription[];
  try {
    subscriptions = await listPushSubscriptions(userId);
  } catch (error) {
    console.warn("[push:list_failed]", {
      error: error instanceof Error ? error.message : String(error),
    });
    return tally;
  }
  const now = new Date().toISOString();
  await Promise.all(
    subscriptions.map(async (subscription) => {
      const outcome = await sendWebPush(subscription, message, options);
      try {
        if (outcome === "ok") {
          tally.sent += 1;
          await d1Run(
            `UPDATE push_subscriptions SET last_ok_at = ? WHERE endpoint = ?`,
            now,
            subscription.endpoint,
          );
        } else if (outcome === "gone") {
          tally.gone += 1;
          await d1Run(`DELETE FROM push_subscriptions WHERE endpoint = ?`, subscription.endpoint);
        } else {
          tally.failed += 1;
        }
      } catch {
        /* Book-keeping only; the push itself already went or did not. */
      }
    }),
  );
  return tally;
}
