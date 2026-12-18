/**
 * The reads behind «مشترياتي».
 *
 * Two questions, both asked only about the signed-in member's own orders:
 *
 * - `listMemberPurchases` — a page of their orders, newest first, flattened
 *   to one item per line. Every statement is bounded: the orders by `LIMIT`
 *   on the `orders_user_idx` index, the delivery rows and open issues by the
 *   ids of that one page, the catalogue titles by the distinct products on
 *   it. It never returns account data — only whether some exists.
 *
 * - `readPurchaseAccount` — the account data handed over for ONE line, read
 *   from the same place the order chat shows it: the `item_credentials` cards
 *   staff (or the delivery tool) posted in that order's conversation. The
 *   access rule is the chat's own for an order: the order must belong to the
 *   member asking (see `GET /api/chat`, "isOrderOwner"). Nothing is decrypted
 *   here and nothing new is revealed: a member sees exactly what their order
 *   chat already shows them, without scrolling for it.
 */
import { d1All, d1Ready, getOrder, isOrderReadable, listOrdersByUser } from "./db.server";
import { readMessageRow } from "./chat-message-row";
import { displayablePassword, hasProtectedLegacyPassword, cleanFieldValue } from "./account-cards";
import {
  decodePurchaseCursor,
  encodePurchaseCursor,
  purchaseItemsOf,
  type CatalogueLite,
  type DeliveryRowLite,
  type OpenIssueLite,
  type PurchaseAccountCard,
  type PurchaseAccountResponse,
  type PurchasesPage,
} from "./purchases";
import type { Order } from "./types";

/** Orders on one page. Small: a member's history is a handful of orders. */
export const DEFAULT_PURCHASE_PAGE = 20;
/** The most orders one request may ask for — and so the largest IN list below. */
export const MAX_PURCHASE_PAGE = 30;
/** Distinct products whose catalogue title is looked up for one page. */
export const MAX_CATALOGUE_LOOKUPS = 60;
/** Delivery slots read for one page (30 orders, a few slots each). */
const MAX_DELIVERY_ROWS = 600;
/** Account cards read from one order conversation. */
export const MAX_ACCOUNT_CARDS = 40;

function parseOrder(doc: string): Order | null {
  try {
    const parsed = JSON.parse(doc) as Order;
    return parsed && isOrderReadable(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One page of the member's orders, newest first, after `cursor`. */
async function readOrderPage(
  userId: string,
  cursor: { createdAt: string; orderId: string } | null,
  limit: number,
): Promise<Order[]> {
  if (!(await d1Ready())) {
    // Local storage without D1: the member's own orders, then the same window.
    const all = await listOrdersByUser(userId, 200);
    const after = cursor
      ? all.filter(
          (o) =>
            o.createdAt < cursor.createdAt ||
            (o.createdAt === cursor.createdAt && o.id < cursor.orderId),
        )
      : all;
    return after.slice(0, limit);
  }
  const rows = cursor
    ? await d1All<{ doc: string }>(
        `SELECT doc FROM orders
          WHERE user_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
          ORDER BY created_at DESC, id DESC LIMIT ?`,
        userId,
        cursor.createdAt,
        cursor.createdAt,
        cursor.orderId,
        limit,
      )
    : await d1All<{ doc: string }>(
        `SELECT doc FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
        userId,
        limit,
      );
  return rows
    .map((row) => parseOrder(row.doc))
    .filter((order): order is Order => Boolean(order) && order!.userId === userId);
}

/** The delivery slots of the orders on this page. Missing table → none. */
export async function readDeliveryRows(orderIds: string[]): Promise<Map<string, DeliveryRowLite[]>> {
  const byOrder = new Map<string, DeliveryRowLite[]>();
  const ids = orderIds.slice(0, MAX_PURCHASE_PAGE);
  if (ids.length === 0) return byOrder;
  try {
    const rows = await d1All<{
      id: string;
      order_id: string;
      order_item_id: string | null;
      status: string;
    }>(
      `SELECT id, order_id, order_item_id, status FROM order_delivery_items
        WHERE order_id IN (${ids.map(() => "?").join(",")}) AND archived_at IS NULL
        LIMIT ${MAX_DELIVERY_ROWS}`,
      ...ids,
    );
    for (const row of rows) {
      const list = byOrder.get(row.order_id) ?? [];
      list.push({ deliveryItemId: row.id, orderItemId: row.order_item_id, status: row.status });
      byOrder.set(row.order_id, list);
    }
  } catch (error) {
    console.warn("[purchases:delivery_rows_unavailable]", String(error));
  }
  return byOrder;
}

/** The problems the member reported on this page's orders that are still open. */
export async function readOpenIssues(orderIds: string[]): Promise<Map<string, OpenIssueLite[]>> {
  const byOrder = new Map<string, OpenIssueLite[]>();
  const issueIds = orderIds.slice(0, MAX_PURCHASE_PAGE);
  if (issueIds.length === 0) return byOrder;
  try {
    const rows = await d1All<{ order_id: string; delivery_item_id: string | null }>(
      `SELECT order_id, delivery_item_id FROM order_delivery_issues
        WHERE order_id IN (${issueIds.map(() => "?").join(",")}) AND status = 'open'
        LIMIT 200`,
      ...issueIds,
    );
    for (const row of rows) {
      const list = byOrder.get(row.order_id) ?? [];
      list.push({ deliveryItemId: row.delivery_item_id ?? null });
      byOrder.set(row.order_id, list);
    }
  } catch (error) {
    console.warn("[purchases:issues_unavailable]", String(error));
  }
  return byOrder;
}

/** English title, console and picture from the catalogue projection. */
async function readCatalogue(productIds: string[]): Promise<Map<string, CatalogueLite>> {
  const byId = new Map<string, CatalogueLite>();
  const lookups = [...new Set(productIds.filter(Boolean))].slice(0, MAX_CATALOGUE_LOOKUPS);
  if (lookups.length === 0) return byId;
  try {
    const rows = await d1All<{
      id: string;
      title_en: string | null;
      platform: string | null;
      image: string | null;
    }>(
      `SELECT id, title_en, platform, image FROM product_index
        WHERE id IN (${lookups.map(() => "?").join(",")})`,
      ...lookups,
    );
    for (const row of rows) {
      byId.set(String(row.id), {
        ...(row.title_en ? { titleEn: String(row.title_en) } : {}),
        ...(row.platform ? { platform: String(row.platform) } : {}),
        ...(row.image ? { image: String(row.image) } : {}),
      });
    }
  } catch (error) {
    // The projection may not exist yet on a fresh database; the order's own snapshot is enough.
    console.warn("[purchases:catalogue_unavailable]", String(error));
  }
  return byId;
}

/**
 * A page of the member's purchased items.
 *
 * Cancelled orders are left out: nothing on them was bought. They stay on the
 * orders tab, which is where a member looks for one.
 */
export async function listMemberPurchases(
  userId: string,
  options: { before?: string | null; limit?: number } = {},
): Promise<PurchasesPage> {
  const limit = Math.min(
    Math.max(Math.floor(Number(options.limit) || DEFAULT_PURCHASE_PAGE), 1),
    MAX_PURCHASE_PAGE,
  );
  const cursor = decodePurchaseCursor(options.before);
  // One more than the page, to know whether there is a next one.
  const fetched = await readOrderPage(userId, cursor, limit + 1);
  const orders = fetched.slice(0, limit);
  const hasMore = fetched.length > limit;
  const last = orders[orders.length - 1];

  const bought = orders.filter((order) => order.status !== "cancelled");
  const ids = bought.map((order) => order.id);
  const [rows, issues, catalogue] = await Promise.all([
    readDeliveryRows(ids),
    readOpenIssues(ids),
    readCatalogue(
      bought.flatMap((order) => (order.items ?? []).map((item) => String(item.productId ?? ""))),
    ),
  ]);

  const items = bought.flatMap((order) =>
    purchaseItemsOf(order, rows.get(order.id) ?? [], issues.get(order.id) ?? [], catalogue),
  );
  return {
    items,
    nextCursor: hasMore && last ? encodePurchaseCursor(last.createdAt, last.id) : null,
  };
}

/* ------------------------------------------------------------ account data */

export class PurchaseNotFound extends Error {
  constructor() {
    super("not_found");
  }
}

/** The account cards posted for one line in its order's conversation. */
async function readCredentialCards(
  threadId: string,
): Promise<{ id: string; createdAt: string; body: Record<string, unknown> }[]> {
  if (!threadId) return [];
  const rows = await d1All<{ id: string; doc: string }>(
    `SELECT id, doc FROM messages
      WHERE thread_id = ? AND json_extract(doc, '$.kind') = 'item_credentials'
      ORDER BY created_at DESC LIMIT ${MAX_ACCOUNT_CARDS}`,
    threadId,
  );
  return rows.map((row) => {
    const message = readMessageRow({ doc: row.doc, rowId: row.id, threadId });
    return { id: message.id, createdAt: message.createdAt, body: message.body ?? {} };
  });
}

function cardFor(entry: {
  id: string;
  createdAt: string;
  body: Record<string, unknown>;
}): PurchaseAccountCard | null {
  const body = entry.body;
  const accountUser =
    cleanFieldValue(body["accountUser"]) ??
    cleanFieldValue(body["account_user"]) ??
    cleanFieldValue(body["email"]) ??
    undefined;
  const password = displayablePassword(body) ?? undefined;
  const code = cleanFieldValue(body["code"]) ?? undefined;
  const pin = cleanFieldValue(body["pin"]) ?? undefined;
  const title = cleanFieldValue(body["title"]) ?? undefined;
  const protectedPassword = !password && hasProtectedLegacyPassword(body);
  if (!accountUser && !password && !code && !protectedPassword) return null;
  return {
    id: entry.id,
    sentAt: entry.createdAt,
    ...(title ? { title } : {}),
    ...(accountUser ? { accountUser } : {}),
    ...(password ? { password } : {}),
    ...(code ? { code } : {}),
    ...(pin ? { pin } : {}),
    ...(protectedPassword ? { protectedPassword: true } : {}),
  };
}

/**
 * The account data the member was handed for one order line, newest first.
 *
 * Throws {@link PurchaseNotFound} for an order that is not the member's own —
 * including an admin's request for someone else's order: this is the store
 * surface, and staff read customers' deliveries in the admin inbox.
 */
export async function readPurchaseAccount(
  userId: string,
  orderId: string,
  itemId: string,
): Promise<PurchaseAccountResponse> {
  const order = orderId ? await getOrder(orderId) : undefined;
  if (!order || order.userId !== userId) throw new PurchaseNotFound();
  const item = (order.items ?? []).find((entry) => entry.id === itemId);
  if (!item) throw new PurchaseNotFound();

  const all = await readCredentialCards(order.threadId);
  const items = order.items ?? [];
  const onlyLine = items.length === 1;
  const cards = all
    .filter((entry) => {
      const cardItemId = cleanFieldValue(entry.body["itemId"]);
      if (cardItemId) return cardItemId === item.id;
      // A card from before cards named their line: the title says which, or the order has one line.
      const cardTitle = cleanFieldValue(entry.body["title"]);
      return onlyLine || (cardTitle !== null && cardTitle === String(item.title ?? "").trim());
    })
    .map(cardFor)
    .filter((card): card is PurchaseAccountCard => card !== null);

  const legacyUser = cleanFieldValue(item.deliveryEmail);
  return {
    cards,
    ...(cards.length === 0 && legacyUser && item.credsSentAt
      ? {
          legacy: {
            accountUser: legacyUser,
            passwordAvailable: Boolean(item.deliveryPasswordEnc),
          },
        }
      : {}),
  };
}
