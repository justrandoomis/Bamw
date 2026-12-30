import { createFileRoute } from "@tanstack/react-router";
import { body, guard, json } from "@/lib/http.server";
import { maintenanceError } from "@/lib/maintenance";
import { requireAdmin, requireUser } from "@/lib/session.server";
import { d1All, d1First, ensureSchema } from "@/lib/d1.server";
import { d1Batch, getStore, getStoreMeta } from "@/lib/db.server";
import { mergeContent } from "@/lib/content";
import { isOwnUploadUrl, isVideoUploadUrl } from "@/lib/uploads";
import {
  conditionAnswers,
  exchangeGameOf,
  offlineExchangeGame,
  tradePausedFor,
  tradePhotoLimit,
  tradeReply,
} from "@/lib/disc-exchange";
import { randomId } from "@/lib/crypto.server";
import {
  computeTradeValue,
  canTransition,
  initialTradeStatus,
  normalizeTradeStatus,
  TRADE_STATUS_LABEL_AR,
  TRADE_STATUSES,
  type TradeRule,
  type TradeStatus,
} from "@/lib/trade-calc";
import {
  backfillCanonicalIds,
  getGame,
  listTradeRules,
  matchGame,
} from "@/lib/game-catalog.server";
import { redactDiscTradeForMember } from "@/lib/redaction";
import { describeSelections, payoutMethodOf, parseSelections } from "@/lib/tradeConditionView";
import { chunkForParams } from "@/lib/sql-params";
import { adminTradePageQuery, takePage, DEFAULT_PAGE_SIZE } from "@/lib/disc-trade-page";

interface TradeBody extends Record<string, unknown> {
  action?: string;
}

const now = () => new Date().toISOString();

/*
  What keeps running while trade-in is under maintenance: everything about a
  trade that ALREADY exists. A member can still cancel one or accept the offer
  the shop made, and the admin can still price, receive and settle it — a disc
  may already be on its way, and stopping mid-trade would strand it. Every
  other action is a quote or a new submission (an unknown action falls through
  to submit), and those are the ones the owner paused.
*/
const OPEN_DURING_MAINTENANCE = new Set([
  "cancel",
  "user_cancel",
  "accept",
  "accept_offer",
  "admin_update",
]);

/** Tell the member where their trade stands. Never breaks the trade lifecycle. */
async function notify(tradeId: string, what: string, text: string, userId?: string) {
  if (!userId) return;
  const { notifyMember } = await import("@/lib/member-notify.server");
  await notifyMember({
    type: "request_update",
    userId,
    // A reopened trade can reach the same state again on another day.
    key: `trade:${tradeId}:${what}:${now().slice(0, 13)}`,
    title: "تحديث على مقايضتك",
    body: text,
    path: "/disc_trade",
    button: "فتح المقايضة",
  });
}

type TradeRecord = {
  id: string;
  status: string;
  updated_at: string;
  status_history: string | null;
  user_id: string;
  valuation_iqd: number | null;
  final_iqd: number | null;
  admin_valuation_iqd: number | null;
  approved_iqd: number | null;
  payout_credited: number | null;
  preferred_trade: string | null;
  payout_type: string | null;
  selections: string | null;
};

type Statement = { sql: string; params: unknown[] };

async function tradeConfig() {
  const store = (await getStoreMeta()) as { content?: unknown };
  return mergeContent(store?.content).discTrade;
}

const stale = () =>
  json({ error: "تغيّر الطلب، حدّث الصفحة وراجع التفاصيل قبل المتابعة." }, { status: 409 });

/**
 * Only the writer that observed the current version can claim the event.
 * Every write in this D1 transaction is guarded by that fresh random id.
 * Status, approval, wallet and event either all change together or none do.
 */
async function saveTrade(
  trade: TradeRecord,
  next: TradeStatus,
  actor: string,
  options: {
    approved?: number;
    publicReply?: string;
    note?: string;
    settlement?: (eventId: string, stamp: string) => Statement[];
  } = {},
) {
  const eventId = randomId("dev");
  const stamp = new Date(
    Math.max(Date.now(), (Date.parse(trade.updated_at) || 0) + 1),
  ).toISOString();
  let history: unknown[] = [];
  try {
    const old = JSON.parse(trade.status_history || "[]");
    if (Array.isArray(old)) history = old;
  } catch {
    /* Legacy malformed history, start with this event. */
  }
  history.push({
    status: next,
    actor,
    at: stamp,
    note: options.note,
    publicReply: options.publicReply,
  });
  const changed = normalizeTradeStatus(trade.status) !== next;
  const result = await d1Batch(
    [
      {
        sql: `INSERT INTO delivery_events (id, context_kind, context_id, event, actor, note, created_at)
            SELECT ?, 'trade', id, ?, ?, ?, ? FROM disc_trades
            WHERE id = ? AND status = ? AND updated_at = ?
              AND (payout_credited IS NULL OR payout_credited = 0)
              AND (? = 0 OR EXISTS (SELECT 1 FROM users WHERE id = disc_trades.user_id))`,
        params: [
          eventId,
          changed ? `status:${next}` : "trade:edit",
          actor,
          options.note ?? null,
          stamp,
          trade.id,
          trade.status,
          trade.updated_at,
          next === "completed" ? 1 : 0,
        ],
      },
      {
        sql: `UPDATE disc_trades SET status = ?, status_history = ?, updated_at = ?,
              approved_iqd = COALESCE(?, approved_iqd),
              admin_valuation_iqd = COALESCE(?, admin_valuation_iqd),
              priced_at = COALESCE(priced_at, ?),
              approved_at = COALESCE(?, approved_at),
              customer_approved_at = COALESCE(?, customer_approved_at),
              payout_type = COALESCE(?, payout_type)
            WHERE id = ? AND EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
        params: [
          next,
          JSON.stringify(history),
          stamp,
          options.approved ?? null,
          options.approved ?? null,
          options.approved ? stamp : null,
          changed && next === "awaiting_customer_approval" ? stamp : null,
          changed && next === "customer_approved" ? stamp : null,
          changed && next === "customer_approved"
            ? (payoutMethodOf(trade.selections) ?? trade.payout_type ?? trade.preferred_trade)
            : null,
          trade.id,
          eventId,
        ],
      },
      ...(options.settlement?.(eventId, stamp) ?? []),
    ],
    { atomic: true },
  );
  return Number(result[0]?.meta?.changes) === 1;
}

export const Route = createFileRoute("/api/disc-trade")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          await ensureSchema();
          const url = new URL(request.url);
          const scope = url.searchParams.get("scope") || "mine";

          if (scope === "availability") {
            return json({ paused: tradePausedFor(await tradeConfig()) });
          }

          if (scope === "rules") return json({ rules: await listTradeRules() });

          if (scope === "admin") {
            await requireAdmin(request);
            const rawStatus = url.searchParams.get("status") || "";
            const filterStatus = rawStatus ? normalizeTradeStatus(rawStatus) : "";

            /*
              A page of trades, not the newest two hundred.

              The statement and the cursor live in `disc-trade-page.ts`, which
              documents why they are shaped the way they are and is tested
              against real SQLite with more rows than the old cap.
            */
            const page = adminTradePageQuery({
              status: filterStatus,
              payout: url.searchParams.get("payout") ?? "",
              cursor: url.searchParams.get("cursor") ?? "",
              limit: Number(url.searchParams.get("limit") ?? DEFAULT_PAGE_SIZE),
              search: url.searchParams.get("q") ?? "",
            });
            const {
              items: rows,
              hasMore,
              nextCursor,
            } = takePage(await d1All<Record<string, any>>(page.sql, ...page.binds), page.limit);

            /*
              Everything the shop owner needs to put a price on the disc.

              The row alone carries none of it. `selections` is a JSON string
              the client cannot read through its own `typeof === "object"`
              guard; the values inside it are rule keys, whose Arabic labels
              live in `trade_rules`; every photo after the first sits in
              `disc_trade_images`, which nothing had ever SELECTed; and the
              catalogue's own valuation — the number a manual price is judged
              against — was joined for the member's view and not for the
              admin's. Resolved here, once, rather than asked of the client.
            */
            const rules = (await listTradeRules()) as unknown as TradeRule[];

            /*
              Both lookups are `IN (...)` over up to 200 rows, and D1 accepts
              fewer bound variables than that. `chunkForParams` splits each
              into statements that fit — the same guard the product index uses,
              and the one `sql-bounds-audit.test.ts` exists to make sure a new
              dynamic statement cannot skip.
            */
            const ids = rows.map((r) => String(r["id"] ?? "")).filter(Boolean);
            const photos = new Map<string, { url: string; kind: string }[]>();
            for (const group of chunkForParams(ids, 1)) {
              const placeholders = group.map(() => "?").join(",");
              const imageRows = await d1All<Record<string, any>>(
                `SELECT trade_id, url, kind FROM disc_trade_images
                  WHERE trade_id IN (${placeholders}) ORDER BY created_at`,
                ...group,
              );
              for (const row of imageRows) {
                const key = String(row["trade_id"] ?? "");
                const url = String(row["url"] ?? "");
                if (!key || !url) continue;
                photos.set(key, [
                  ...(photos.get(key) ?? []),
                  { url, kind: String(row["kind"] ?? "other") },
                ]);
              }
            }

            const catalogue = new Map<string, Record<string, any>>();
            const gameIds = [
              ...new Set(rows.map((r) => String(r["game_id"] ?? "")).filter(Boolean)),
            ];
            for (const group of chunkForParams(gameIds, 1)) {
              const placeholders = group.map(() => "?").join(",");
              const catalogueRows = await d1All<Record<string, any>>(
                `SELECT game_id, title, trade_value_iqd, store_offer_bonus_iqd, cover_url
                   FROM game_catalog WHERE game_id IN (${placeholders})`,
                ...group,
              );
              for (const row of catalogueRows) {
                catalogue.set(String(row["game_id"] ?? ""), row);
              }
            }

            const normalizedRows = rows.map((r) => {
              const id = String(r["id"] ?? "");
              const game = catalogue.get(String(r["game_id"] ?? ""));
              const gallery = photos.get(id) ?? [];
              const first = r["photo_url"] ? String(r["photo_url"]) : "";
              return {
                ...r,
                status: normalizeTradeStatus(r.status),
                /* Finished labels, in the order the customer answered them. */
                conditionAnswers: describeSelections(r["selections"], rules),
                /*
                  Every photo, the thumbnail included and never duplicated. The
                  close-up of the scratch is usually the one that decides the
                  price, and it was the one nobody could see.
                */
                photos: [
                  ...(first ? [{ url: first, kind: "primary" }] : []),
                  ...gallery.filter((p) => p.url !== first),
                ],
                /* What the customer actually asked for, not the hardcoded column. */
                payoutMethod: payoutMethodOf(r["selections"]) ?? r.payout_type ?? r.preferred_trade,
                exchangeGame: exchangeGameOf(r.selections),
                publicReply: tradeReply(r.status_history),
                catalogTitle: game?.["title"] ?? null,
                catalogValuationIqd: game?.["trade_value_iqd"] ?? null,
                catalogBonusIqd: game?.["store_offer_bonus_iqd"] ?? null,
                coverUrl: game?.["cover_url"] ?? null,
              };
            });
            return json({
              items: normalizedRows,
              nextCursor,
              hasMore,
              paused: tradePausedFor(await tradeConfig()),
            });
          }

          const user = await requireUser(request);
          const trades = await d1All<Record<string, any>>(
            `SELECT dt.*, gc.title AS catalog_title, gc.trade_value_iqd AS official_valuation, gc.store_offer_bonus_iqd AS catalog_bonus_iqd, gc.cover_url
             FROM disc_trades dt
             LEFT JOIN game_catalog gc ON gc.game_id = dt.game_id
             WHERE dt.user_id = ? ORDER BY dt.created_at DESC`,
            user.id,
          );
          const normalizedTrades = trades.map((t) => ({
            ...redactDiscTradeForMember(t),
            payoutMethod: payoutMethodOf(t.selections) ?? t.payout_type ?? t.preferred_trade,
            exchangeGame: exchangeGameOf(t.selections),
            publicReply: tradeReply(t.status_history),
            status: normalizeTradeStatus(t.status),
          }));
          return json({ items: normalizedTrades });
        }),

      POST: async ({ request }) =>
        guard(async () => {
          await ensureSchema();
          const data = await body<TradeBody>(request);
          const action = String(data.action || "submit");

          /* Before the backfill below: a refused request should cost nothing. */
          const cfg = OPEN_DURING_MAINTENANCE.has(action) ? null : await tradeConfig();
          if (cfg && tradePausedFor(cfg)) {
            return json(maintenanceError("discTrade"), { status: 503 });
          }
          await backfillCanonicalIds();

          /* ---------------- quote: deterministic, no AI, no network -------- */
          if (action === "quote") {
            const isCustom = data["is_custom"] === true || data["game_id"] === "custom";
            if (isCustom) {
              return json({
                matched: false,
                is_custom: true,
                priced: false,
                message: "السعر بعد المراجعة من قبل الإدارة",
              });
            }

            const rules = (await listTradeRules()) as unknown as TradeRule[];
            let gameId = String(data["game_id"] || "");
            if (!gameId && data["game_name"]) {
              const match = await matchGame(String(data["game_name"]));
              if (!match) {
                return json({
                  matched: false,
                  priced: false,
                  message: "لم يتم العثور على اللعبة في القائمة الرسمية (السعر بعد المراجعة).",
                });
              }
              gameId = match.game_id;
            }
            const game = gameId ? await getGame(gameId) : undefined;
            if (!game) {
              return json({
                matched: false,
                priced: false,
                message: "اللعبة غير موجودة في القائمة التلقائية (السعر بعد المراجعة)",
              });
            }

            // Check if game is disabled for trades
            if (game.trade_enabled === 0) {
              return json({
                matched: true,
                game,
                priced: false,
                trade_enabled: false,
                message: "المقايضة غير متاحة لهذه اللعبة حالياً بقرار من الإدارة.",
              });
            }

            const base = Number(game.trade_value_iqd || 0);
            if (!base) {
              return json({
                matched: true,
                game,
                priced: false,
                message: "لم يتم اعتماد سعر مقايضة لهذه اللعبة بعد (السعر بعد المراجعة).",
              });
            }
            const selections = (data["selections"] as Record<string, string>) || {};
            const result = computeTradeValue(base, selections, rules);
            const bonusIqd = Number(game.store_offer_bonus_iqd || 0);
            const storeOfferTotal = result.final_iqd + bonusIqd;

            return json({
              matched: true,
              priced: true,
              trade_enabled: true,
              game,
              quote: {
                ...result,
                store_offer_bonus_iqd: bonusIqd,
                store_offer_total_iqd: storeOfferTotal,
              },
            });
          }

          /* ---------------- user actions ----------------------------------- */
          if (["cancel", "user_cancel", "accept", "accept_offer"].includes(action)) {
            const user = await requireUser(request);
            const tradeId = String(data["trade_id"] || "");
            const trade = await d1First<TradeRecord>(
              `SELECT * FROM disc_trades WHERE id = ? AND user_id = ?`,
              tradeId,
              user.id,
            );
            if (!trade) return json({ error: "غير مسموح" }, { status: 403 });
            const current = normalizeTradeStatus(trade.status);
            const accepting = action === "accept" || action === "accept_offer";
            if (
              accepting
                ? current !== "awaiting_customer_approval"
                : ![
                    "awaiting_pricing",
                    "priced",
                    "awaiting_customer_approval",
                    "customer_approved",
                    "awaiting_receipt",
                  ].includes(current)
            ) {
              return json({ error: "لم يعد هذا الإجراء متاحاً." }, { status: 409 });
            }
            if (data["expected_at"] && data["expected_at"] !== trade.updated_at) return stale();
            const next = accepting ? "customer_approved" : "cancelled";
            const saved = await saveTrade(trade, next, user.id, {
              note: accepting ? "وافق العميل على العرض" : "ملغاة من قبل العميل",
            });
            return saved ? json({ success: true }) : stale();
          }

          /* ---------------- admin transitions ------------------------------ */
          if (action === "admin_update") {
            const admin = await requireAdmin(request);
            const tradeId = String(data["trade_id"] || "");
            const trade = await d1First<TradeRecord>(
              `SELECT id, status, updated_at, status_history, user_id, valuation_iqd, final_iqd, admin_valuation_iqd, approved_iqd, payout_credited, preferred_trade, payout_type, selections FROM disc_trades WHERE id = ?`,
              tradeId,
            );
            if (!trade) return json({ error: "طلب المقايضة غير موجود" }, { status: 404 });
            if (data["expected_at"] && data["expected_at"] !== trade.updated_at) return stale();
            const actor = String((admin as { email?: string }).email ?? "admin");
            const current = normalizeTradeStatus(trade.status);
            const next = String(data["status"] || current) as TradeStatus;
            if (
              !TRADE_STATUSES.includes(next) ||
              !canTransition(current, next, true) ||
              (next === "customer_approved" && current !== next) ||
              ["completed", "rejected", "cancelled"].includes(current)
            ) {
              return json({ error: "لا يمكن الانتقال إلى هذه المرحلة." }, { status: 400 });
            }

            // Only an explicit reply is member-visible. Never send old private admin notes.
            const publicReply =
              data["public_reply"] == null ? undefined : String(data["public_reply"]).trim();
            if ((publicReply?.length || 0) > 1000 || (next === "rejected" && !publicReply))
              return json({ error: "تحقق من نص الرد واكتب سبب الرفض." }, { status: 400 });
            const editable = current === "awaiting_pricing" || current === "priced";
            const input = data["approved_iqd"] ?? data["admin_valuation_iqd"];
            const approved = input == null ? undefined : Number(input);
            if (approved !== undefined && (!Number.isSafeInteger(approved) || approved < 1))
              return json({ error: "أدخل سعراً صحيحاً أكبر من صفر." }, { status: 400 });
            if (
              !editable &&
              approved !== undefined &&
              approved !== Number(trade.approved_iqd ?? trade.admin_valuation_iqd)
            )
              return json({ error: "لا يمكن تعديل السعر بعد تقديم العرض." }, { status: 409 });

            if (next === "completed" && !trade.payout_credited) {
              const creditAmount = Number(
                data["approved_iqd"] ??
                  trade.approved_iqd ??
                  trade.admin_valuation_iqd ??
                  trade.final_iqd ??
                  trade.valuation_iqd ??
                  0,
              );
              if (!Number.isSafeInteger(creditAmount) || creditAmount <= 0)
                return json({ error: "لا يمكن إكمال المقايضة دون سعر معتمد." }, { status: 400 });

              const selectedMethod = payoutMethodOf(trade.selections);
              const legacyMethod = trade.payout_type === "cash" ? "cash" : "store_credit";
              const payoutMethod =
                selectedMethod ??
                (trade.preferred_trade === "offline_game" || trade.payout_type === "offline_game"
                  ? "offline_game"
                  : trade.preferred_trade === "cash"
                    ? "cash"
                    : legacyMethod);

              if (payoutMethod === "offline_game") {
                const target = exchangeGameOf(trade.selections);
                if (!target || data["delivery_confirmed"] !== true)
                  return json(
                    { error: "أكّد تسليم اللعبة المطلوبة للعميل أولاً." },
                    { status: 400 },
                  );
                const saved = await saveTrade(trade, next, actor, {
                  publicReply,
                  note: `تسليم لعبة أوفلاين ${target.title}`,
                  settlement: (eventId, stamp) => [
                    {
                      sql: `UPDATE disc_trades SET payout_credited = 1, payout_type = 'offline_game', payout_amount_credited = 0, payout_credited_at = ?
                            WHERE id = ? AND EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
                      params: [stamp, trade.id, eventId],
                    },
                  ],
                });
                if (!saved) return stale();
                await notify(
                  tradeId,
                  next,
                  `تم تأكيد تسليم لعبة أوفلاين مقابل قرصك · ${target.title}`,
                  trade.user_id,
                );
              } else if (creditAmount > 0 && payoutMethod === "cash") {
                const saved = await saveTrade(trade, next, actor, {
                  publicReply,
                  note: "تسوية نقدية",
                  settlement: (eventId, stamp) => [
                    {
                      sql: `UPDATE disc_trades SET payout_credited = 1, payout_credited_at = ?, payout_amount_credited = ?, payout_type = 'cash' WHERE id = ? AND (payout_credited IS NULL OR payout_credited = 0)
                          AND EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
                      params: [stamp, creditAmount, trade.id, eventId],
                    },
                  ],
                });
                if (!saved) return stale();
                await notify(
                  tradeId,
                  "cash",
                  `اكتملت مقايضتك. المبلغ ${creditAmount.toLocaleString()} د.ع يُسلَّم نقداً حسب اختيارك، وليس رصيداً في المحفظة.`,
                  trade.user_id,
                );
                try {
                  const { sendAdminNotification } =
                    await import("@/lib/telegram-notifications.server");
                  await sendAdminNotification(
                      "wallet",
                    `💵 مقايضة مكتملة بالدفع النقدي\nالمبلغ: ${creditAmount.toLocaleString()} د.ع\nرقم الطلب: ${trade.id.slice(-6)}\nسلّم المبلغ نقداً — لم يُضف أي رصيد للمحفظة.`,
                  );
                } catch (err) {
                  console.error("[trade:cash_payout_notify_failed]", err);
                }
              } else if (creditAmount > 0) {
                const saved = await saveTrade(trade, next, actor, {
                  publicReply,
                  note: "تم الدفع تلقائياً",
                  settlement: (eventId, stamp) => [
                    {
                      sql: `INSERT INTO wallet_transactions (id, user_id, amount, kind, description, order_id, created_at, reference_type, reference_id)
                                SELECT ?, ?, ?, 'disc_trade_payout', ?, ?, ?, 'disc_trade', ?
                                WHERE EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
                      params: [
                        randomId("wtx"),
                        trade.user_id,
                        creditAmount,
                        `استحقاق مقايضة شريط ألعاب #${trade.id.slice(-6)}`,
                        trade.id,
                        stamp,
                        trade.id,
                        eventId,
                      ],
                    },
                    {
                      sql: `UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + ? WHERE id = ? AND EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
                      params: [creditAmount, trade.user_id, eventId],
                    },
                    {
                      sql: `UPDATE disc_trades SET payout_credited = 1, payout_credited_at = ?, payout_amount_credited = ?, payout_type = 'store_credit'
                              WHERE id = ? AND EXISTS (SELECT 1 FROM delivery_events WHERE id = ?)`,
                      params: [stamp, creditAmount, trade.id, eventId],
                    },
                  ],
                });
                if (!saved) return stale();
                await notify(
                  tradeId,
                  "credited",
                  `تم إيداع رصيد المقايضة (${creditAmount.toLocaleString()} د.ع) في محفظتك بنجاح!`,
                  trade.user_id,
                );
              }
              return json({ success: true });
            }

            const amount = approved ?? trade.approved_iqd ?? trade.admin_valuation_iqd;
            if (
              ["priced", "awaiting_customer_approval"].includes(next) &&
              next !== current &&
              !amount
            )
              return json({ error: "أدخل السعر واعتمده قبل إرسال العرض." }, { status: 400 });
            if (next === "awaiting_customer_approval" && next !== current) {
              const target = exchangeGameOf(trade.selections);
              if (
                target &&
                !offlineExchangeGame(
                  (await getStore()).products.find((item) => String(item.id) === target.id),
                )
              )
                return json(
                  { error: "اللعبة الأوفلاين لم تعد متاحة. راجع الطلب مع العميل." },
                  { status: 409 },
                );
            }
            const saved = await saveTrade(trade, next, actor, {
              publicReply,
              approved: editable ? approved : undefined,
            });
            if (!saved) return stale();
            if (
              next !== current ||
              (publicReply && publicReply !== tradeReply(trade.status_history))
            ) {
              await notify(
                tradeId,
                next,
                next === "awaiting_customer_approval"
                  ? "وصلك عرض على قرصك، وننتظر موافقتك."
                  : `تحديث المقايضة · ${TRADE_STATUS_LABEL_AR[next]}`,
                trade.user_id,
              );
            }
            return json({ success: true });
          }

          /* ---------------- submit ----------------------------------------- */
          const user = await requireUser(request);
          const gameName = String(data["game_name"] || "").trim();
          // A missing field is a bad request, not a server fault; throwing here
          // reached the caller as an opaque 500 with a `server_error` body.
          if (!gameName) return json({ error: "اسم اللعبة مطلوب" }, { status: 400 });

          const isCustom = data["is_custom"] === true || data["game_id"] === "custom";
          let gameId = isCustom ? "" : String(data["game_id"] || "");
          if (!gameId && !isCustom) {
            const match = await matchGame(gameName);
            gameId = match?.game_id ?? "";
          }
          const game = gameId ? await getGame(gameId) : undefined;

          if (game && game.trade_enabled === 0) {
            return json(
              {
                error: "المقايضة غير متاحة لهذه اللعبة حالياً",
                trade_enabled: false,
              },
              { status: 400 },
            );
          }

          if (action !== "submit" || !cfg || data["accepted"] !== true) {
            return json({ error: "وافق على شروط الاستبدال لإرسال الطلب." }, { status: 400 });
          }
          if (
            gameName.length > 180 ||
            String(data["notes"] || "").length > 1000 ||
            (!isCustom && !game)
          ) {
            return json({ error: "تحقق من اسم اللعبة والملاحظات." }, { status: 400 });
          }

          const answers = parseSelections(data["selections"]);
          const payout = payoutMethodOf(answers);
          if (
            (payout !== "store_credit" && payout !== "offline_game") ||
            payout !== data["payout_type"]
          )
            return json({ error: "اختر رصيد المحفظة أو لعبة أوفلاين." }, { status: 400 });

          const images = Array.isArray(data["images"])
            ? (data["images"] as { url?: unknown }[])
            : [];
          const photos = images.map((item) => (typeof item?.url === "string" ? item.url : ""));
          if (
            (cfg.photos_required && photos.length === 0) ||
            photos.length > tradePhotoLimit(cfg.photos_max) ||
            photos.some(
              (url) =>
                !url.startsWith("/api/files/uploads/") ||
                !isOwnUploadUrl(url, user.id) ||
                isVideoUploadUrl(url),
            )
          ) {
            return json({ error: "تحقق من صور القرص وعددها وأعد المحاولة." }, { status: 400 });
          }

          const rules = (await listTradeRules()) as unknown as TradeRule[];
          const selections = conditionAnswers(rules, answers);
          if (!selections) return json({ error: "أكمل تقييم حالة القرص." }, { status: 400 });
          selections.payout_method = payout;
          if (payout === "offline_game") {
            const id = String(data["offline_game_id"] || "");
            const target =
              id &&
              offlineExchangeGame(
                (await getStore()).products.find((entry) => String(entry.id) === id),
              );
            if (!target)
              return json({ error: "اختر لعبة أوفلاين متاحة من المتجر." }, { status: 400 });
            selections.offline_game_id = target.id;
            selections.offline_game_title = target.title;
          }
          const base = !isCustom && game ? Number(game?.trade_value_iqd || 0) : 0;
          const bonusIqd = !isCustom && game ? Number(game?.store_offer_bonus_iqd || 0) : 0;
          const quote = base ? computeTradeValue(base, selections, rules) : null;
          const storeOfferTotal = quote ? quote.final_iqd + bonusIqd : null;
          const platform = String(game?.platform || data["platform"] || "Nintendo Switch").slice(
            0,
            80,
          );

          /*
            Which of the two pricing flows this request follows, decided here and
            recorded on the row rather than inferred later from whether a number
            happens to be null.

            An automatic quote is only possible when the catalogue knows the
            game's trade value — a custom entry, or a game with no trade value
            set, genuinely has to be priced by a person. Saying so on the record
            is what lets the card show "تسعير يدوي" and
            "بانتظار التسعير اليدوي" instead of a bare "غير مسعر".
          */
          const pricingMode = quote ? "auto" : "manual";
          const initialStatus = initialTradeStatus(pricingMode);

          const tradeId = randomId("trade");
          const stamp = now();
          // Save the whole gallery with the request, including the primary photo.
          await d1Batch(
            [
              {
                sql: `INSERT INTO disc_trades
                (id, user_id, game_id, game_name, platform, condition, notes, photo_url, preferred_trade,
                 selections, base_iqd, final_iqd, valuation_iqd, store_offer_bonus_iqd, store_offer_total_iqd,
                 pricing_mode, priced_at, status, status_history, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                params: [
                  tradeId,
                  user.id,
                  gameId || null,
                  game?.title ?? gameName,
                  platform,
                  selections.cartridge_condition || "unspecified",
                  data["notes"] ? String(data["notes"]) : null,
                  photos[0] ?? null,
                  payout,
                  JSON.stringify(selections),
                  quote?.base_iqd ?? null,
                  quote?.final_iqd ?? null,
                  null,
                  bonusIqd,
                  storeOfferTotal,
                  pricingMode,
                  quote ? stamp : null,
                  initialStatus,
                  JSON.stringify([{ status: initialStatus, at: stamp, actor: user.id }]),
                  stamp,
                  stamp,
                ],
              },
              ...photos.map((url, index) => ({
                sql: `INSERT INTO disc_trade_images (id, trade_id, kind, url, created_at) VALUES (?,?,?,?,?)`,
                params: [randomId("dti"), tradeId, index === 0 ? "primary" : "detail", url, stamp],
              })),
            ],
            { atomic: true },
          );

          /*
            Through the outbox, keyed on the trade id. A trade the admin is
            never told about is a customer waiting on a price that nobody knows
            to set, so this send is retried rather than lost to one timeout.
          */
          try {
            const tradePayload = {
              tradeId,
              gameName: game?.title ?? gameName,
              platform,
              finalIqd: quote?.final_iqd,
              isCustom,
              user: { id: user.id, name: user.name, phone: user.phone },
            };
            const { enqueueNotification } = await import("@/lib/notification-outbox.server");
            await enqueueNotification(
              {
                type: "telegram_admin_disc_trade",
                payload: tradePayload,
                dedupeKey: `disc_trade:${tradeId}`,
              },
              async () => {
                const { notifyAdminDiscTrade } =
                  await import("@/lib/telegram-notifications.server");
                return notifyAdminDiscTrade(tradePayload);
              },
            );
          } catch (err) {
            console.warn("Failed to notify admin on disc trade", err);
          }

          return json({ success: true, id: tradeId, quote, is_custom: isCustom });
        }),
    },
  },
});
