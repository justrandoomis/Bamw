/** Order completion invites a review. Only an admin decision awards a gift. */
import { d1BatchRun, d1First, d1Run, d1RunChanges, ensureCouponsSchema } from "./d1.server";
import { notificationCopy } from "./notification-copy";
import { escapeHtml } from "./telegram.server";
import type { Order } from "./types";
import { isUnderMaintenance } from "./maintenance";

/** What the code is worth, in Iraqi dinars. */
export const REWARD_AMOUNT_IQD = 1000;

/** How long the customer has to spend it. */
export const REWARD_VALID_DAYS = 7;

/**
 * Characters a code is drawn from: unambiguous in a screenshot or read aloud.
 * The same alphabet the referral codes use — no O/0, no I/1.
 */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

/**
 * A fresh code, from the platform's CSPRNG.
 *
 * `Math.random()` is what the dead implementation used, with no retry against
 * a UNIQUE column. Two customers finishing an order in the same second is not
 * a rare event in a shop.
 */
function mintCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = "REV-";
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length];
  return out;
}

let ledgerReady = false;

/**
 * One reward per order, recorded.
 *
 * Created lazily rather than through a schema-version bump: bumping it is what
 * wedged production once, and this table is touched only when an order
 * finishes. `queue-consumer.server.ts` establishes the same pattern.
 *
 * `order_id` is the primary key, so a second completion of the same order
 * cannot mint a second code however many paths call in.
 */
export async function ensureReviewRewardSchema(): Promise<void> {
  if (ledgerReady) return;
  await d1Run(`
    CREATE TABLE IF NOT EXISTS review_rewards (
      order_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      coupon_code TEXT NOT NULL,
      amount_iqd REAL NOT NULL,
      expires_at TEXT NOT NULL,
      issued_at TEXT NOT NULL
    )
  `);
  await d1Run(
    `CREATE UNIQUE INDEX IF NOT EXISTS review_rewards_coupon_code_idx
     ON review_rewards (coupon_code)`,
  );
  await d1Run(
    `CREATE INDEX IF NOT EXISTS review_rewards_user_idx
     ON review_rewards (user_id, issued_at DESC)`,
  );
  await d1Run(`
    CREATE TABLE IF NOT EXISTS review_reward_notifications (
      order_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      attempted_at TEXT NOT NULL,
      sent_at TEXT
    )
  `);
  // Keep the existing per-member cooldown and legacy claims across upgrades.
  await d1Run(`
    CREATE TABLE IF NOT EXISTS review_reward_cooldowns (
      user_id          TEXT PRIMARY KEY,
      last_issued_at   TEXT NOT NULL,
      prev_issued_at   TEXT,
      last_coupon_code TEXT,
      last_order_id    TEXT
    )
  `);
  /*
    Which orders have already been invited to review, so that the three
    triggers — the customer confirming, the thirty-minute timer, and the admin
    completing by hand — send exactly one invitation between them.

    NOT `review_reward_notifications`: production rows there already read
    'sent' for every order completed since that table shipped, so reusing it
    would silently suppress the new invitation for all of them.
  */
  await d1Run(`
    CREATE TABLE IF NOT EXISTS order_review_prompts (
      order_id       TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL,
      prompted_at    TEXT NOT NULL,
      trigger_source TEXT NOT NULL
    )
  `);
  ledgerReady = true;
}

export interface ReviewReward {
  code: string;
  amountIqd: number;
  expiresAt: string;
}

/** The customer may recover a gift on reload, but a read never issues one. */
export async function readReviewReward(
  orderId: string,
  userId: string,
): Promise<ReviewReward | null> {
  await ensureReviewRewardSchema();
  const row = await d1First<ReviewReward>(
    `SELECT coupon_code AS code, amount_iqd AS amountIqd, expires_at AS expiresAt
     FROM review_rewards WHERE order_id = ? AND user_id = ?`,
    orderId,
    userId,
  );
  return row?.code ? row : null;
}

async function claimInvitation(
  orderId: string,
  now: string,
): Promise<"send" | "already_sent" | "busy"> {
  const inserted = await d1RunChanges(
    `INSERT OR IGNORE INTO review_reward_notifications
       (order_id, status, attempted_at, sent_at)
     VALUES (?, 'sending', ?, NULL)`,
    orderId,
    now,
  );
  if (inserted === 1) return "send";

  const existing = await d1First<{ status: string; attempted_at: string }>(
    `SELECT status, attempted_at FROM review_reward_notifications WHERE order_id = ?`,
    orderId,
  );
  if (existing?.status === "sent") return "already_sent";

  // A crashed Worker can leave a claim behind. Reclaim only after ten minutes;
  // ordinary retries during the same completion stay silent.
  const retryBefore = new Date(Date.parse(now) - 10 * 60 * 1000).toISOString();
  const reclaimed = await d1RunChanges(
    `UPDATE review_reward_notifications
     SET status = 'sending', attempted_at = ?, sent_at = NULL
     WHERE order_id = ? AND status != 'sent' AND attempted_at <= ?`,
    now,
    orderId,
    retryBefore,
  );
  return reclaimed === 1 ? "send" : "busy";
}

async function releaseInvitationClaim(orderId: string, attemptedAt: string): Promise<void> {
  await d1Run(
    `DELETE FROM review_reward_notifications
     WHERE order_id = ? AND status = 'sending' AND attempted_at = ?`,
    orderId,
    attemptedAt,
  );
}

/** Send an invitation without creating a coupon. */
export async function sendReviewInvitation(
  order: Order,
  options: { now?: string } = {},
): Promise<boolean> {
  let invitationAttemptedAt = "";
  try {
    const userId = String(order.userId ?? "");
    if (!userId) return false;

    /*
      No coupon is minted here any more.

      This used to mint one on completion, unconditionally, once per order. The
      owner's rule is that the code is earned: the customer rates the order,
      comments on the shop's Instagram post, sends a screenshot of their own
      comment as proof, an admin approves it, and only then is a code issued —
      at most one per customer per week, not one per order.

      So this function is now purely an invitation.
    */
    /*
      Sent as the order's completion notice, through the same door as every
      other one (`sendCopy`): Telegram, or the browser where Telegram does not
      reach. Filed under orders, not promotions.

      This is an invitation, not a coupon. Keep the completion notification
      available to members who have disabled promotions.
    */
    invitationAttemptedAt = options.now ?? new Date().toISOString();
    const claim = await claimInvitation(String(order.id ?? ""), invitationAttemptedAt);
    if (claim === "already_sent") return true;
    if (claim === "busy") return false;

    /*
      The steps describe the popup, because that is where the code is earned.
      No code appears in this message: there is none to show yet.
    */
    /*
      Under maintenance the message still says the order is done and how to
      rate it — that part is not a promotion — but it promises no code.
    */
    const lines = [
      "🎉 <b>اكتمل طلبك</b>",
      `رقم الطلب  <code>${escapeHtml(String(order.code ?? ""))}</code>`,
      "",
      ...(isUnderMaintenance("reviewReward")
        ? [
            "يسعدنا أن نعرف رأيك في التسليم. يمكنك إرفاق صورة أو فيديو مع تقييمك.",
            "مكافأة التقييم متوقفة مؤقتاً للصيانة.",
          ]
        : [
            `للحصول على خصم <b>${REWARD_AMOUNT_IQD.toLocaleString("en-US")} د.ع</b>، يرجى التقييم بهذه الخطوات`,
            "1️⃣ اكتب رأيك في التسليم وأرفق صورة أو فيديو.",
            "2️⃣ علّق على منشور الإنستغرام المثبّت.",
            "3️⃣ أرفق لقطة لتعليقك واكتب اسم حسابك على الإنستغرام.",
            "",
            "يصلك الكود في محادثة الطلب بعد موافقة الإدارة. الهدية مرة كل ٧ أيام، والكود صالح لاستخدام واحد لمدة ٧ أيام.",
          ]),
    ];

    const { markEventTold, sendCopy } = await import("./member-notify.server");
    const told = {
      type: "order_completed" as const,
      userId,
      orderId: String(order.id ?? ""),
      orderCode: String(order.code ?? ""),
      statusText: "يسعدنا تقييمك: افتح الطلب واكتب رأيك بالتسليم.",
    };
    const reached = await sendCopy(
      told.type,
      userId,
      { ...notificationCopy(told), button: "تقييم الطلب" },
      { telegramHtml: lines.join("\n") },
    );

    if (reached) {
      // This is the completion notice; the status change must not send a second.
      await markEventTold(told);
      await d1Run(
        `UPDATE review_reward_notifications
         SET status = 'sent', sent_at = ?
         WHERE order_id = ? AND status = 'sending' AND attempted_at = ?`,
        invitationAttemptedAt,
        order.id,
        invitationAttemptedAt,
      );
      return true;
    }
    await releaseInvitationClaim(String(order.id ?? ""), invitationAttemptedAt);
    return false;
  } catch (error) {
    if (invitationAttemptedAt && order?.id) {
      await releaseInvitationClaim(String(order.id), invitationAttemptedAt).catch(() => undefined);
    }
    console.warn("[review-reward:invite_failed]", {
      orderId: order?.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** The customer's week. One code per customer per seven days, not per order. */
export const REWARD_COOLDOWN_DAYS = 7;

export type ApprovedRewardOutcome =
  | { ok: true; reward: ReviewReward; alreadyIssued: boolean }
  | { ok: false; reason: "cooldown"; lastIssuedAt: string; nextEligibleAt: string }
  | { ok: false; reason: "maintenance" }
  | { ok: false; reason: "failed" | "already_decided" };

/** Seven days after `iso`, which is when that customer may earn again. */
export function nextEligibleAfter(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed + REWARD_COOLDOWN_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Commit the decision, weekly entitlement and spendable coupon in one D1
 * batch. A failed coupon insert must leave the group pending and the week free.
 * Existing ledger entries are authoritative, even on databases without the
 * original cooldown backfill. A code that has been used still counts.
 */
export async function issueApprovedReviewReward(
  order: Pick<Order, "id" | "userId" | "status">,
  options: { now?: string; groupId: string; adminId: string },
): Promise<ApprovedRewardOutcome> {
  const { id: orderId, userId } = order;
  const { groupId, adminId } = options;
  const now = options.now ?? new Date().toISOString();
  if (!userId || !orderId || !groupId || !adminId) return { ok: false, reason: "failed" };

  try {
    await ensureReviewRewardSchema();
    if (isUnderMaintenance("reviewReward")) return { ok: false, reason: "maintenance" };
    if (order.status !== "completed" && order.status !== "awaiting_customer_confirmation") {
      return { ok: false, reason: "failed" };
    }
    await ensureCouponsSchema();
    const cutoff = new Date(Date.parse(now) - REWARD_COOLDOWN_DAYS * 86400000).toISOString();
    const expiresAt = new Date(Date.parse(now) + REWARD_VALID_DAYS * 86400000).toISOString();
    const code = mintCode();
    const pending = `review_group_id = ? AND order_id = ? AND user_id = ? AND status = 'awaiting_admin'
      AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND user_id = ?
                  AND status IN ('completed', 'awaiting_customer_confirmation'))`;
    const target = [groupId, orderId, userId, orderId, userId];

    const results = await d1BatchRun([
      {
        // The gate and insert are one statement, so racing orders cannot both win.
        sql: `INSERT INTO review_rewards
                (order_id, user_id, coupon_code, amount_iqd, expires_at, issued_at)
              SELECT ?, ?, ?, ?, ?, ?
              WHERE EXISTS (SELECT 1 FROM product_reviews AS pending_group WHERE ${pending})
                AND NOT EXISTS (SELECT 1 FROM review_rewards AS prior WHERE prior.user_id = ? AND prior.issued_at > ?)
                AND NOT EXISTS (SELECT 1 FROM review_reward_cooldowns AS cooldown WHERE cooldown.user_id = ? AND cooldown.last_issued_at > ?)
              ON CONFLICT(order_id) DO NOTHING`,
        binds: [
          orderId,
          userId,
          code,
          REWARD_AMOUNT_IQD,
          expiresAt,
          now,
          ...target,
          userId,
          cutoff,
          userId,
          cutoff,
        ],
      },
      {
        // Restore a missing legacy coupon with its original dates. Never reset usage.
        sql: `INSERT INTO coupons (
                id, code, discount_type, discount_value, start_at, expiration_at, usage_limit,
                per_user_limit, eligible_users, is_active, created_at
              )
              SELECT ?, coupon_code, 'fixed', amount_iqd, issued_at, expires_at, 1,
                     1, ?, 1, issued_at
              FROM review_rewards AS gift WHERE gift.order_id = ? AND gift.user_id = ?
                AND EXISTS (SELECT 1 FROM product_reviews AS pending_group WHERE ${pending})
                AND NOT EXISTS (
                  SELECT 1 FROM coupons AS coupon WHERE coupon.code = gift.coupon_code
                    AND coupon.id IN (?, 'cpn_' || gift.coupon_code)
                )`,
        binds: [
          `cpn_review_${orderId}`,
          JSON.stringify([userId]),
          orderId,
          userId,
          ...target,
          `cpn_review_${orderId}`,
        ],
      },
      {
        sql: `INSERT INTO review_reward_cooldowns (user_id, last_issued_at, last_coupon_code, last_order_id)
              SELECT gift.user_id, gift.issued_at, gift.coupon_code, gift.order_id FROM review_rewards AS gift
              WHERE gift.order_id = ? AND gift.user_id = ? AND gift.coupon_code = ?
              ON CONFLICT(user_id) DO UPDATE SET
                prev_issued_at = last_issued_at, last_issued_at = excluded.last_issued_at,
                last_coupon_code = excluded.last_coupon_code, last_order_id = excluded.last_order_id`,
        binds: [orderId, userId, code],
      },
      {
        // Record the outcome on this review. A later week must not change it.
        sql: `UPDATE product_reviews SET status = 'approved', approved_at = ?, approved_by = ?,
                updated_at = ?, rejection_reason = NULL,
                reward_limited = NOT EXISTS (SELECT 1 FROM review_rewards WHERE order_id = ? AND user_id = ?)
              WHERE ${pending}`,
        binds: [now, `admin:${adminId}`, now, orderId, userId, ...target],
      },
      {
        sql: `SELECT coupon_code AS code, amount_iqd AS amountIqd, expires_at AS expiresAt
              FROM review_rewards WHERE order_id = ? AND user_id = ?`,
        binds: [orderId, userId],
      },
      {
        sql: `SELECT MAX(issued) AS lastIssuedAt FROM (
                SELECT MAX(issued_at) AS issued FROM review_rewards WHERE user_id = ?
                UNION ALL SELECT last_issued_at FROM review_reward_cooldowns WHERE user_id = ?
              )`,
        binds: [userId, userId],
      },
    ]);
    if (!results.length) return { ok: false, reason: "failed" };
    if (!results[3]?.meta?.changes) return { ok: false, reason: "already_decided" };
    const reward = results[4]?.results?.[0] as ReviewReward | undefined;
    if (reward?.code) return { ok: true, reward, alreadyIssued: reward.code !== code };

    const held = results[5]?.results?.[0] as { lastIssuedAt?: string } | undefined;
    if (!held?.lastIssuedAt) return { ok: false, reason: "failed" };
    return {
      ok: false,
      reason: "cooldown",
      lastIssuedAt: held.lastIssuedAt,
      nextEligibleAt: nextEligibleAfter(held.lastIssuedAt),
    };
  } catch (error) {
    console.warn("[review-reward:approved_issue_failed]", { orderId, error });
    return { ok: false, reason: "failed" };
  }
}

/** Which of the three triggers asked. Recorded so the owner can see what works. */
export type ReviewPromptSource = "customer_confirmed" | "otp_timer" | "admin_manual" | "completed";

/**
 * Ask for the review, once per order, whichever trigger gets there first.
 *
 * The owner named three: the customer pressing «تم استلام», thirty minutes
 * after the last OTP, and an admin completing the order by hand. They overlap
 * by design — a customer who confirms at minute twenty-nine beats the timer —
 * so the claim below is what keeps it to one message.
 *
 * `order_review_prompts` and not `review_reward_notifications`: the latter
 * already reads 'sent' for every order completed since it shipped, so reusing
 * it would suppress the new invitation for all of them.
 */
export async function promptForReview(
  order: Order,
  source: ReviewPromptSource,
  options: { now?: string } = {},
): Promise<boolean> {
  const userId = String(order.userId ?? "");
  const orderId = String(order.id ?? "");
  if (!userId || !orderId) return false;

  const now = options.now ?? new Date().toISOString();
  try {
    await ensureReviewRewardSchema();
    const claimed = await d1RunChanges(
      `INSERT OR IGNORE INTO order_review_prompts (order_id, user_id, prompted_at, trigger_source)
       VALUES (?, ?, ?, ?)`,
      orderId,
      userId,
      now,
      source,
    );
    if (claimed !== 1) return false;

    const sent = await sendReviewInvitation(order, { now });
    if (!sent) {
      /*
        Give the claim back. A customer whose Telegram message failed — or who
        has no chat id yet — must still be asked when the next trigger fires,
        and a claim left behind would make this order silent forever.
      */
      await d1Run(
        `DELETE FROM order_review_prompts WHERE order_id = ? AND prompted_at = ?`,
        orderId,
        now,
      ).catch(() => undefined);
    }
    return sent;
  } catch (error) {
    console.warn("[review-reward:prompt_failed]", {
      orderId,
      source,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
