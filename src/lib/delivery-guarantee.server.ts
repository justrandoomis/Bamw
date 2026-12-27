import { DELIVERY_SLOT_TABLE } from "./delivery-slot-schema.server";
/**
 * The 24-hour delivery guarantee, on the server.
 *
 * `delivery-guarantee.ts` decides where an order stands; this module reads the
 * timestamps it needs, and moves the money when a customer chooses.
 *
 * THE MONEY CAN MOVE ONCE, AND FOUR THINGS SAY SO.
 *
 *  1. One row per order in `delivery_guarantees`, and the choice is written
 *     `WHERE choice IS NULL`. Two phones, two taps, a retried request: one wins.
 *  2. Every later statement of the batch is chained to that claim by
 *     `changes() = 1`, and a D1 batch is one transaction.
 *  3. The refund row uses the same ledger reference as an admin's cancel,
 *     `('order_refund', orderId)`, which is UNIQUE — so the guarantee and the
 *     admin's button can never both pay, whichever comes first.
 *  4. The amount is read from the wallet ledger's own payment row for this
 *     order and this member. Nothing the browser sends is an amount.
 */
import { randomId } from "./crypto.server";
import { d1All, d1First, d1Run, d1RunChanges, getD1 } from "./d1.server";
import { appendMessage, createNotification, d1Batch, getOrder } from "./db.server";
import {
  DELIVERY_GUARANTEE_MS,
  GUARANTEE_CLAIM_MS,
  GUARANTEE_WARNING_MS,
  guaranteeClock,
  guaranteeLateAt,
  guaranteeView,
  isGuaranteeCancellable,
  type GuaranteeChoice,
  type GuaranteeSlot,
  type GuaranteeView,
} from "./delivery-guarantee";
import { isFullyDigitalOrder } from "./delivery-kinds";
import { joinShared, SCHEMA_WAIT_MS, trackShared } from "./shared-wait.server";
import type { Order } from "./types";

const TABLE = `CREATE TABLE IF NOT EXISTS delivery_guarantees (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  late_at TEXT,
  warned_at TEXT,
  notified_at TEXT,
  choice TEXT CHECK (choice IN ('cancel','keep')),
  refunded_iqd REAL,
  refund_tx_id TEXT,
  decided_at TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL
)`;

/* Decisions whose follow-ups (bananas, referral, messages) did not finish. */
const UNSETTLED_INDEX = `CREATE INDEX IF NOT EXISTS delivery_guarantees_unsettled_idx
  ON delivery_guarantees (decided_at) WHERE decided_at IS NOT NULL AND settled_at IS NULL`;

let ready: Promise<void> | undefined;

async function ensureGuaranteeSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const statements = [
        TABLE,
        UNSETTLED_INDEX,
        "CREATE TABLE IF NOT EXISTS order_preparation_starts (order_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, staff_id TEXT NOT NULL)",
        "INSERT OR IGNORE INTO store_kv(key,value,updated_at) SELECT 'preparation_clock_from',stamp,stamp FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS stamp);",
      ];
      await d1Batch(statements.map((sql) => ({ sql, params: [] })));
    })().catch((error) => {
      ready = undefined;
      throw error;
    });
    trackShared(ready);
    return ready;
  }
  const shared = ready;
  return joinShared(shared, {
    label: "delivery-guarantee-schema",
    waitMs: SCHEMA_WAIT_MS,
    restart: () => {
      if (ready === shared) ready = undefined;
      return ensureGuaranteeSchema();
    },
  });
}

/* ------------------------------------------------- which orders are covered */

/**
 * The periods in which orders are promised 24 hours, oldest first.
 *
 * An order keeps the promise it was placed under: switching the guarantee off
 * stops making new promises, it does not break the ones already made. And the
 * first period starts the first time this runs, so orders that were already
 * waiting when the feature shipped — and were never promised anything — do not
 * all become free at once.
 */
export interface GuaranteePeriod {
  from: string;
  to: string | null;
}

const PERIODS_KEY = "delivery_guarantee_periods";
const PERIODS_TTL_MS = 60_000;
let periodsCache: { at: number; value: GuaranteePeriod[] } | undefined;

function parsePeriods(raw: string | undefined): GuaranteePeriod[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry) => entry && typeof entry.from === "string")
      .map((entry) => ({ from: entry.from, to: typeof entry.to === "string" ? entry.to : null }));
  } catch {
    return [];
  }
}

export async function readGuaranteePeriods(now = Date.now()): Promise<GuaranteePeriod[]> {
  if (periodsCache && now >= periodsCache.at && now - periodsCache.at < PERIODS_TTL_MS) {
    return periodsCache.value;
  }
  const read = () =>
    d1First<{ value: string }>(`SELECT value FROM store_kv WHERE key = ? LIMIT 1`, PERIODS_KEY);
  let row = await read();
  if (!row) {
    const iso = new Date(now).toISOString();
    await d1Run(
      `INSERT OR IGNORE INTO store_kv (key, value, updated_at) VALUES (?, ?, ?)`,
      PERIODS_KEY,
      JSON.stringify([{ from: iso, to: null }]),
      iso,
    );
    row = await read();
  }
  const value = parsePeriods(row?.value);
  periodsCache = { at: now, value };
  return value;
}

export function isGuaranteeOn(periods: readonly GuaranteePeriod[]): boolean {
  return periods.length > 0 && periods[periods.length - 1]!.to === null;
}

export async function setGuaranteeOn(on: boolean, now = Date.now()): Promise<boolean> {
  periodsCache = undefined;
  const periods = await readGuaranteePeriods(now);
  if (isGuaranteeOn(periods) === on) return on;
  const iso = new Date(now).toISOString();
  const next = on
    ? [...periods, { from: iso, to: null }]
    : periods.map((entry) => (entry.to === null ? { ...entry, to: iso } : entry));
  await d1Run(
    `UPDATE store_kv SET value = ?, updated_at = ? WHERE key = ?`,
    JSON.stringify(next.slice(-20)),
    iso,
    PERIODS_KEY,
  );
  periodsCache = undefined;
  return on;
}

/**
 * Digital, paid from the wallet, and placed while the promise was on.
 *
 * `paymentReference` is the wallet transaction checkout wrote, so an order an
 * admin marked paid by hand is not covered: there is no wallet payment to give
 * back. A pre-order waits for a release date, not for the shop.
 */
export function isGuaranteedOrder(order: Order, periods: readonly GuaranteePeriod[]): boolean {
  return (
    !order.isGift &&
    !order.needsAddress &&
    Number(order.total) > 0 &&
    Boolean(order.paymentReference) &&
    (order.paymentStatus === "paid" || order.status === "cancelled") &&
    isFullyDigitalOrder(order.items) &&
    !order.items.some((item) => item.kind === "preorder") &&
    periods.some(
      (period) =>
        order.createdAt >= period.from && (period.to === null || order.createdAt < period.to),
    )
  );
}

/* ------------------------------------------------------ where orders stand */

// Only authenticated staff transitions start preparation. Retries cannot reset it.
export async function beginPreparation(orderId: string, staffId: string) {
  const statement = await preparationStatement(orderId, staffId);
  await d1Run(statement.sql, ...statement.params);
}

export async function preparationStatement(orderId: string, staffId: string) {
  await ensureGuaranteeSchema();
  return {
    sql: `INSERT OR IGNORE INTO order_preparation_starts(order_id, started_at, staff_id)
    SELECT id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ? FROM orders
    WHERE id=? AND payment_status='paid' AND status IN ('pending','processing','delivering')`,
    params: [staffId, orderId],
  };
}

// Keep existing payment-based promises. New orders wait for the first staff action.
// The same expression guards both the read and the atomic settlement.
function clockStart(alias: "w" | "p") {
  return `CASE WHEN ${alias}.created_at < (SELECT value FROM store_kv WHERE key='preparation_clock_from')
    THEN ${alias}.created_at ELSE MAX(${alias}.created_at,
      (SELECT started_at FROM order_preparation_starts WHERE order_id=${alias}.order_id)) END`;
}

interface GuaranteeRow {
  debit_id: string;
  started_at: string | null;
  paid_iqd: number;
  payer: string;
  order_id: string;
  late_at: string | null;
  warned_at: string | null;
  choice: GuaranteeChoice | null;
  refunded_iqd: number | null;
}

async function readSlots(orderIds: readonly string[]): Promise<Map<string, GuaranteeSlot[]>> {
  const query = () => d1All<{
    order_id: string;
    status: string;
    sent_at: string | null;
    proof_received_at: string | null;
    otp_sent_at: string | null;
    completed_at: string | null;
  }>(
    `SELECT order_id, status, sent_at, proof_received_at, otp_sent_at, completed_at
     FROM order_delivery_items
     WHERE order_id IN (SELECT value FROM json_each(?))
       AND archived_at IS NULL AND order_item_id IS NOT NULL`,
    JSON.stringify(orderIds),
  );
  // A new database can serve order status before the first delivery modal runs.
  // Never turn unrelated read errors into empty (apparently undelivered) slots.
  const rows = await query().catch(async (error: unknown) => {
    if (!(error instanceof Error) || !/no such table: (?:main\.)?order_delivery_items\b/i.test(error.message)) throw error;
    await d1Run(DELIVERY_SLOT_TABLE);
    return query();
  });
  const byOrder = new Map<string, GuaranteeSlot[]>();
  for (const row of rows) {
    const list = byOrder.get(row.order_id) ?? [];
    list.push({
      status: row.status,
      sentAt: row.sent_at,
      proofReceivedAt: row.proof_received_at,
      otpSentAt: row.otp_sent_at,
      completedAt: row.completed_at,
    });
    byOrder.set(row.order_id, list);
  }
  return byOrder;
}

async function readRows(orderIds: readonly string[]): Promise<Map<string, GuaranteeRow>> {
  const rows = await d1All<GuaranteeRow>(
    `SELECT w.id AS debit_id, w.order_id, g.late_at, g.warned_at, g.choice, g.refunded_iqd,
            ${clockStart("w")} AS started_at, -w.amount AS paid_iqd, w.user_id AS payer
     FROM wallet_transactions w LEFT JOIN delivery_guarantees g ON g.order_id = w.order_id
     WHERE w.order_id IN (SELECT value FROM json_each(?)) AND w.kind = 'payment' AND w.amount < 0
     GROUP BY w.order_id HAVING COUNT(*) = 1`,
    JSON.stringify(orderIds),
  );
  return new Map(rows.map((row) => [row.order_id, row]));
}

/** Could this order still show a clock or an open choice? Decided from the order alone. */
function mayMatter(order: Order, now: number): boolean {
  if (order.guarantee || isGuaranteeCancellable(order.status)) return true;
  if (order.status === "cancelled") return false;
  const closed = Date.parse(order.lastOtpSentAt || order.completedAt || order.updatedAt);
  if (!Number.isFinite(closed) || now - closed > GUARANTEE_CLAIM_MS) return false;
  /* Closed within a day of being paid: it cannot have been late. */
  return closed - Date.parse(order.createdAt) >= DELIVERY_GUARANTEE_MS;
}

/** The guarantee on each of these orders, for the ones that have something to say. */
export async function guaranteesFor(
  orders: readonly Order[],
  now = Date.now(),
): Promise<Record<string, GuaranteeView>> {
  const result: Record<string, GuaranteeView> = {};
  if (!getD1() || !orders.length) return result;
  const candidates = orders.filter((order) => mayMatter(order, now));
  if (!candidates.length) return result;
  const periods = await readGuaranteePeriods(now);
  const relevant = candidates.filter((order) => isGuaranteedOrder(order, periods));
  if (!relevant.length) return result;
  await ensureGuaranteeSchema();
  const ids = relevant.map((order) => order.id);
  const [slots, rows] = await Promise.all([readSlots(ids), readRows(ids)]);
  for (const order of relevant) {
    const row = rows.get(order.id);
    if (
      !row ||
      row.debit_id !== order.paymentReference ||
      row.payer !== order.userId ||
      (row.started_at !== null && !Number.isFinite(Date.parse(row.started_at))) ||
      !Number.isSafeInteger(row.paid_iqd) ||
      row.paid_iqd <= 0
    )
      continue;
    if (!row.choice && (order.guarantee || Number(order.refundedAmount) > 0)) continue;
    if (!row.started_at) {
      if (isGuaranteeCancellable(order.status))
        result[order.id] = {
          state: "waiting",
          remainingMs: DELIVERY_GUARANTEE_MS,
          deadlineAt: null,
          serverNow: new Date(now).toISOString(),
          amountIqd: row.paid_iqd,
          choices: [],
          claimUntil: null,
        };
      continue;
    }
    const view = guaranteeView({
      status: order.status,
      amountIqd: row.paid_iqd,
      clock: guaranteeClock({ startedAt: row.started_at, slots: slots.get(order.id) ?? [], now }),
      recordedLateAt: row?.late_at ?? null,
      decided: row?.choice
        ? { choice: row.choice, refundedIqd: Number(row.refunded_iqd ?? 0) }
        : null,
      now,
    });
    if (view) result[order.id] = view;
  }
  return result;
}

/* ------------------------------------------------------- the choice itself */

export type SettleOutcome =
  | { ok: true; view: GuaranteeView | null; order: Order }
  | {
      ok: false;
      code: "not_found" | "not_available" | "already_decided";
      view: GuaranteeView | null;
    };

const isDecided = (view: GuaranteeView | null) =>
  view?.state === "refunded_cancelled" || view?.state === "refunded_kept";

/**
 * The customer's answer to a late order: call it off, or keep it for nothing.
 * Either way the wallet gets back exactly what it paid.
 */
export async function chooseGuarantee(input: {
  orderId: string;
  userId: string;
  choice: GuaranteeChoice;
  now?: number;
}): Promise<SettleOutcome> {
  const now = input.now ?? Date.now();
  const iso = new Date(now).toISOString();
  const cancelling = input.choice === "cancel";
  const chosenState = cancelling ? "refunded_cancelled" : "refunded_kept";

  const order = await getOrder(input.orderId);
  if (!order || order.userId !== input.userId) return { ok: false, code: "not_found", view: null };

  const view = (await guaranteesFor([order], now))[order.id] ?? null;
  if (isDecided(view)) {
    /* The same answer twice is a retried request, not an error. */
    return view!.state === chosenState
      ? { ok: true, view, order }
      : { ok: false, code: "already_decided", view };
  }
  if (!view?.choices.includes(input.choice)) return { ok: false, code: "not_available", view };

  const amount = view.amountIqd;
  if (!Number.isSafeInteger(amount) || amount <= 0)
    return { ok: false, code: "not_available", view };

  await d1Run(
    `INSERT OR IGNORE INTO delivery_guarantees (order_id, user_id, created_at)
     VALUES (?, ?, ?)`,
    order.id,
    order.userId,
    iso,
  );

  const txId = randomId("wtx");
  const record = JSON.stringify({ choice: input.choice, refundedIqd: amount, at: iso });
  const description = cancelling
    ? `استرجاع مبلغ الطلب #${order.code} — ضمان التسليم خلال 24 ساعة`
    : `ضمان التسليم: الطلب #${order.code} أصبح مجانيًا`;

  const results = await d1Batch([
    {
      /*
        The claim, carrying every condition the refund depends on, so nothing
        read above has to still be true: the order is this member's and still
        paid, it has not been delivered in the meantime (to cancel it), and it
        has not been refunded by anybody else.
      */
      sql: `UPDATE delivery_guarantees
            SET choice = ?, refunded_iqd = ?, refund_tx_id = ?, decided_at = ?,
                late_at = COALESCE(late_at, ?)
            WHERE order_id = ? AND user_id = ? AND choice IS NULL
              AND EXISTS (
                SELECT 1 FROM orders AS o
                WHERE o.id = delivery_guarantees.order_id
                  AND o.user_id = delivery_guarantees.user_id
                  AND o.payment_status = 'paid' AND o.status <> 'cancelled'
                  AND json_extract(o.doc, '$.paymentReference') = ?
                  AND COALESCE(json_extract(o.doc, '$.refundedAmount'), 0) = 0
                  AND json_extract(o.doc, '$.guarantee') IS NULL
                  AND (? = 'keep' OR o.status IN ('pending','processing','delivering'))
              )
              AND (SELECT COUNT(*) FROM wallet_transactions p
                   WHERE p.order_id = delivery_guarantees.order_id AND p.kind = 'payment' AND p.amount < 0) = 1
              AND EXISTS (SELECT 1 FROM wallet_transactions p
                   WHERE p.order_id = delivery_guarantees.order_id AND p.user_id = delivery_guarantees.user_id
                     AND p.id = ? AND p.kind = 'payment' AND p.amount = ? AND julianday(${clockStart("p")}) + 1 <= julianday(?))
              AND NOT EXISTS (SELECT 1 FROM order_delivery_items d
                   WHERE d.order_id = delivery_guarantees.order_id AND d.archived_at IS NULL
                     AND d.order_item_id IS NOT NULL AND d.status IN ('otp_sent','completed')
                   GROUP BY d.order_id
                   HAVING COUNT(*) = (SELECT COUNT(*) FROM order_delivery_items a
                      WHERE a.order_id = d.order_id AND a.archived_at IS NULL AND a.order_item_id IS NOT NULL)
                     AND (? = 'cancel' OR MAX(julianday(COALESCE(d.otp_sent_at,d.completed_at))) <=
                        (SELECT julianday(${clockStart("p")}) + 1 FROM wallet_transactions p
                         WHERE p.order_id = d.order_id AND p.kind = 'payment' AND p.amount < 0)))
              AND EXISTS (SELECT 1 FROM users AS u WHERE u.id = delivery_guarantees.user_id)
              AND NOT EXISTS (
                SELECT 1 FROM wallet_transactions AS w
                WHERE (w.reference_type = 'order_refund' AND w.reference_id = delivery_guarantees.order_id)
                   OR (w.user_id = delivery_guarantees.user_id
                       AND w.kind IN ('refund','order_refund')
                       AND (w.order_id IN (delivery_guarantees.order_id, ?)
                         OR w.reference_id IN (delivery_guarantees.order_id, ?)))
              )`,
      params: [
        input.choice,
        amount,
        txId,
        iso,
        iso,
        order.id,
        order.userId,
        order.paymentReference,
        input.choice,
        order.paymentReference,
        -amount,
        iso,
        input.choice,
        order.code,
        order.code,
      ],
    },
    {
      sql: `UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + ?
            WHERE id = ? AND changes() = 1`,
      params: [amount, order.userId],
    },
    {
      sql: `INSERT INTO wallet_transactions (
              id, user_id, kind, amount, description, order_id, reference_type, reference_id, created_at
            ) SELECT ?, ?, 'order_refund', ?, ?, ?, 'order_refund', ?, ? WHERE changes() = 1`,
      params: [txId, order.userId, amount, description, order.id, order.id, iso],
    },
    cancelling
      ? {
          sql: `UPDATE orders
                SET status = 'cancelled', payment_status = 'rejected', cancelled_at = ?, updated_at = ?,
                    doc = json_set(doc, '$.status', 'cancelled', '$.paymentStatus', 'rejected',
                      '$.cancelledAt', ?, '$.updatedAt', ?, '$.refundedAmount', ?,
                      '$.guarantee', json(?))
                WHERE id = ? AND changes() = 1`,
          params: [iso, iso, iso, iso, amount, record, order.id],
        }
      : {
          sql: `UPDATE orders
                SET updated_at = ?,
                    doc = json_set(doc, '$.updatedAt', ?, '$.refundedAmount', ?,
                      '$.guarantee', json(?))
                WHERE id = ? AND changes() = 1`,
          params: [iso, iso, amount, record, order.id],
        },
    {
      // Only the winning order update writes an audit. Failure rolls back the credit.
      sql: `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
            SELECT ?, ?, 'delivery_guarantee', 'order', ?, ?, ? WHERE changes() = 1`,
      params: [randomId("aud"), order.userId, order.id,
        JSON.stringify({ choice: input.choice, refundedIqd: amount, refundTxId: txId }), iso],
    },
  ], { atomic: true });
  const claimed = Number(
    (results[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0,
  );

  const latest = (await getOrder(order.id)) ?? order;
  const nextView = (await guaranteesFor([latest], now))[order.id] ?? null;
  if (claimed !== 1) {
    if (nextView?.state === chosenState) return { ok: true, view: nextView, order: latest };
    return {
      ok: false,
      code: isDecided(nextView) ? "already_decided" : "not_available",
      view: nextView,
    };
  }

  await settleFollowUps(latest, input.choice, amount, order.status, iso);
  return { ok: true, view: nextView, order: latest };
}

/**
 * What a refund owes everybody else. Runs after the money has moved, and again
 * from the cron if the worker died in between: each step is idempotent.
 */
async function settleFollowUps(
  order: Order,
  choice: GuaranteeChoice,
  amount: number,
  previousStatus: string,
  decidedAt: string,
): Promise<void> {
  const cancelling = choice === "cancel";
  const money = `${Math.round(amount).toLocaleString("en-US")} د.ع`;
  let complete = true;
  const step = async (name: string, run: () => Promise<unknown>, essential = true) => {
    try {
      await run();
    } catch {
      if (essential) complete = false;
      console.error("[delivery-guarantee:follow_up_failed]", {
        orderId: order.id,
        step: name,
      });
    }
  };

  /* An order nobody paid for earns nobody anything — same rule as a cancel. */
  await step("bananas", async () => {
    const { reverseOrderBananaReward } = await import("./orders.server");
    await reverseOrderBananaReward(order.userId, order.id);
  });
  await step("referral", async () => {
    const { reverseRewardsForOrder } = await import("./referral/rewards.server");
    const reversal = await reverseRewardsForOrder({
      order: { id: order.id, code: order.code },
      refundedIqd: amount,
      paidIqd: amount,
      reason: "delivery_guarantee",
    });
    if (reversal.reversed > 0) {
      const { notifyReferralReversed } = await import("./referral/notifications.server");
      await notifyReferralReversed({ id: order.id }).catch(() => undefined);
    }
  });
  if (cancelling) {
    await step("queue", () =>
      d1Run(
        `UPDATE order_queue SET status = 'completed', updated_at = ? WHERE order_id = ?`,
        decidedAt,
        order.id,
      ),
    );
    await step("history", () =>
      d1Run(
        `INSERT OR IGNORE INTO order_status_history
           (id, order_id, old_status, new_status, changed_by, note, created_at)
         VALUES (?, ?, ?, 'cancelled', ?, ?, ?)`,
        `osh_guarantee_${order.id}`,
        order.id,
        previousStatus,
        order.userId,
        "إلغاء من العميل — ضمان التسليم خلال 24 ساعة",
        decidedAt,
      ),
    );
  }
  if (order.threadId) {
    await step("thread", () =>
      appendMessage(order.threadId, {
        senderRole: "system",
        kind: "system",
        clientMessageId: `delivery-guarantee-${order.id}`,
        body: {
          text: cancelling
            ? `تم إلغاء الطلب لأنه تأخر عن 24 ساعة، وعاد ${money} إلى محفظتك.`
            : `طلبك صار مجانيًا: عاد ${money} إلى محفظتك، وسنكمل تسليمه لك هنا.`,
        },
      }),
    );
  }

  if (!complete) return;
  const first = await d1RunChanges(
    `UPDATE delivery_guarantees SET settled_at = ? WHERE order_id = ? AND settled_at IS NULL`,
    new Date().toISOString(),
    order.id,
  );
  if (first !== 1) return;

  /* Messages last, and once: only the run that closed the row sends them. */
  await step("member", () => tellMemberRefunded(order, cancelling, money), false);
  await step(
    "staff",
    async () => {
      const { sendAdminNotification } = await import("./telegram-notifications.server");
      /*
        A bundle can be half delivered when it runs late. The refund is whole
        either way, so the accounts already handed over are the staff's to take
        back — and only they can.
      */
      const handedOver = cancelling
        ? ((await readSlots([order.id])).get(order.id) ?? []).filter((slot) => slot.sentAt).length
        : 0;
      const reclaim = handedOver
        ? `\n⚠️ أُرسل له ${handedOver} حساب قبل الإلغاء: غيّر كلمة المرور.`
        : "";
      await sendAdminNotification(
        "order",
        cancelling
          ? `⛔️ <b>العميل ألغى الطلب ${order.code}</b>\nتأخر عن 24 ساعة، وعاد ${money} إلى محفظته. لا ترسل الحساب.${reclaim}`
          : `🎁 <b>الطلب ${order.code} صار مجانيًا</b>\nتأخر عن 24 ساعة، وعاد ${money} إلى محفظة العميل. تأكد من إكمال تسليمه.`,
      );
    },
    false,
  );
}

async function tellMemberRefunded(order: Order, cancelling: boolean, money: string) {
  await createNotification(
    order.userId,
    cancelling ? "أُلغي الطلب وعاد مبلغه" : "طلبك صار مجانيًا",
    cancelling
      ? `أُلغي طلبك #${order.code} وعاد ${money} إلى محفظتك.`
      : `عاد ${money} إلى محفظتك مقابل طلبك #${order.code}.`,
    "/orders",
    "order_refunded",
  );
  const { notifyMember } = await import("./member-notify.server");
  await notifyMember({
    type: "order_refunded",
    userId: order.userId,
    orderId: order.id,
    orderCode: String(order.code ?? ""),
    statusText: cancelling ? `ملغى — عاد ${money} إلى محفظتك` : `مجاني — عاد ${money} إلى محفظتك`,
  });
}

async function tellMemberLate(order: Order) {
  await createNotification(
    order.userId,
    "تأخر طلبك، والخيار لك",
    `لم نكمل طلبك #${order.code} خلال 24 ساعة. يمكنك إلغاؤه واسترجاع مبلغه كاملًا، أو إبقاؤه مجانًا.`,
    "/orders",
    "delivery_overdue",
  );
  const { notifyMember } = await import("./member-notify.server");
  await notifyMember({
    type: "delivery_overdue",
    userId: order.userId,
    orderId: order.id,
    orderCode: String(order.code ?? ""),
  });
}

/* ---------------------------------------------------------------- the cron */

export interface GuaranteeSweep {
  warned: number;
  late: number;
  resumed: number;
}

function parseOrder(doc: string): Order | null {
  try {
    return JSON.parse(doc) as Order;
  } catch {
    return null;
  }
}

/**
 * Warn the staff while an order can still make it, record the ones that did
 * not, and finish any refund whose follow-ups were cut short.
 *
 * The customer's screen does not wait for this — it computes the same clock on
 * every read — so running every fifteen minutes only delays the message.
 */
export async function sweepDeliveryGuarantees(now = Date.now()): Promise<GuaranteeSweep> {
  const result: GuaranteeSweep = { warned: 0, late: 0, resumed: 0 };
  if (!getD1()) return result;
  const periods = await readGuaranteePeriods(now);
  await ensureGuaranteeSchema();
  const iso = new Date(now).toISOString();

  const unsettled = await d1All<{
    order_id: string;
    choice: GuaranteeChoice;
    refunded_iqd: number;
    decided_at: string;
  }>(
    `SELECT order_id, choice, refunded_iqd, decided_at FROM delivery_guarantees
     WHERE decided_at IS NOT NULL AND settled_at IS NULL AND decided_at <= ?
     ORDER BY decided_at ASC LIMIT 20`,
    new Date(now - 60_000).toISOString(),
  );
  for (const row of unsettled) {
    const order = await getOrder(row.order_id);
    if (!order) continue;
    await settleFollowUps(
      order,
      row.choice,
      Number(row.refunded_iqd),
      "processing",
      row.decided_at,
    );
    result.resumed += 1;
  }

  const since = periods[0]?.from;
  if (!since) return result;
  const candidates = await d1All<{ doc: string }>(
    `SELECT o.doc FROM orders AS o
     LEFT JOIN delivery_guarantees AS g ON g.order_id = o.id
     WHERE o.status IN ('pending','processing','delivering')
       AND o.created_at >= ? AND o.created_at <= ?
       AND (o.created_at < (SELECT value FROM store_kv WHERE key='preparation_clock_from')
         OR EXISTS (SELECT 1 FROM order_preparation_starts s WHERE s.order_id=o.id AND s.started_at <= ?))
       AND o.payment_status = 'paid' AND g.notified_at IS NULL AND g.choice IS NULL
     ORDER BY o.created_at ASC LIMIT 100`,
    since,
    new Date(now - (DELIVERY_GUARANTEE_MS - GUARANTEE_WARNING_MS)).toISOString(),
    new Date(now - (DELIVERY_GUARANTEE_MS - GUARANTEE_WARNING_MS)).toISOString(),
  );
  const orders = candidates
    .map((row) => parseOrder(row.doc))
    .filter((order): order is Order => Boolean(order && isGuaranteedOrder(order, periods)));
  if (!orders.length) return result;

  const ids = orders.map((order) => order.id);
  const [slots, rows] = await Promise.all([readSlots(ids), readRows(ids)]);
  const lines: string[] = [];
  for (const order of orders) {
    const row = rows.get(order.id);
    if (
      !row ||
      row.debit_id !== order.paymentReference ||
      row.payer !== order.userId ||
      (row.started_at !== null && !Number.isFinite(Date.parse(row.started_at))) ||
      !Number.isSafeInteger(row.paid_iqd) ||
      row.paid_iqd <= 0
    )
      continue;
    if (!row.started_at) continue;
    const clock = guaranteeClock({
      startedAt: row.started_at,
      slots: slots.get(order.id) ?? [],
      now,
    });
    const lateAt = guaranteeLateAt(clock, row?.late_at);
    const nearly = clock.phase === "running" && clock.remainingMs <= GUARANTEE_WARNING_MS;
    if (lateAt === null && (!nearly || row?.warned_at)) continue;

    await d1Run(
      `INSERT OR IGNORE INTO delivery_guarantees (order_id, user_id, created_at) VALUES (?, ?, ?)`,
      order.id,
      order.userId,
      iso,
    );
    if (lateAt === null) {
      const claimed = await d1RunChanges(
        `UPDATE delivery_guarantees SET warned_at = ? WHERE order_id = ? AND warned_at IS NULL`,
        iso,
        order.id,
      );
      if (claimed !== 1) continue;
      const minutes = Math.round(clock.remainingMs / 60_000);
      lines.push(`• ${order.code} — باقي ${Math.floor(minutes / 60)}س ${minutes % 60}د`);
      result.warned += 1;
      continue;
    }
    const claimed = await d1RunChanges(
      `UPDATE delivery_guarantees SET late_at = COALESCE(late_at, ?), notified_at = ?
       WHERE order_id = ? AND notified_at IS NULL AND choice IS NULL`,
      new Date(lateAt).toISOString(),
      iso,
      order.id,
    );
    if (claimed !== 1) continue;
    result.late += 1;
    lines.push(`• ${order.code} — تأخر، وصار للعميل حق الإلغاء أو المجانية`);
    await tellMemberLate(order).catch(() =>
      console.error("[delivery-guarantee:late_notice_failed]", { orderId: order.id }),
    );
  }

  if (lines.length) {
    const { sendAdminNotification } = await import("./telegram-notifications.server");
    await sendAdminNotification(
      "order",
      `⏰ <b>ضمان التسليم خلال 24 ساعة</b>\n${lines.slice(0, 30).join("\n")}\n\nإذا سلّمت طلبًا خارج الأداة فأكمله يدويًا حتى يتوقف العداد.`,
    ).catch(() => undefined);
  }
  return result;
}

/* --------------------------------------------------------------- the admin */

export interface GuaranteeSummary {
  on: boolean;
  /** Over the last 30 days. */
  cancelled: number;
  kept: number;
  refundedIqd: number;
  waiting: number;
}

export async function guaranteeSummary(now = Date.now()): Promise<GuaranteeSummary> {
  periodsCache = undefined;
  const periods = await readGuaranteePeriods(now);
  await ensureGuaranteeSchema();
  const row = await d1First<{ cancelled: number; kept: number; refunded: number; waiting: number }>(
    `SELECT COALESCE(SUM(choice = 'cancel'), 0) AS cancelled,
            COALESCE(SUM(choice = 'keep'), 0) AS kept,
            COALESCE(SUM(refunded_iqd), 0) AS refunded,
            COALESCE(SUM(late_at IS NOT NULL AND choice IS NULL), 0) AS waiting
     FROM delivery_guarantees WHERE created_at >= ?`,
    new Date(now - 30 * 24 * 60 * 60 * 1_000).toISOString(),
  );
  return {
    on: isGuaranteeOn(periods),
    cancelled: Number(row?.cancelled ?? 0),
    kept: Number(row?.kept ?? 0),
    refundedIqd: Number(row?.refunded ?? 0),
    waiting: Number(row?.waiting ?? 0),
  };
}
