import { createFileRoute } from "@tanstack/react-router";
import { randomId } from "@/lib/crypto.server";
import { d1All, d1First, d1RunChanges, ensureSchema, getD1 } from "@/lib/d1.server";
import { body, guard, json } from "@/lib/http.server";
import { getSessionUser, requireAdmin, requireUser } from "@/lib/session.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import type { ProductRequest } from "@/lib/types";
import { listedTitles, requestProductPath, requestTitleKey } from "@/lib/request-game-match";
import { isProductPurchasable } from "@/lib/purchasable";
import { toProductRequest, type ProductRequestRow } from "@/lib/product-requests";
import { redactProductRequestForMember } from "@/lib/redaction";

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/**
 * A request's state in the customer's words. The message used to print the
 * stored identifier — «الحالة الجديدة: sourcing».
 */
const REQUEST_STATUS_TEXT: Record<string, string> = {
  submitted: "استلمنا طلبك.",
  under_review: "طلبك قيد المراجعة.",
  accepted: "قُبل طلبك، وسنبدأ بالبحث عنها.",
  sourcing: "نبحث عن اللعبة الآن.",
  available: "اللعبة متوفرة.",
  added: "أُضيفت اللعبة إلى المتجر، ويمكنك شراؤها الآن.",
  rejected: "تعذّر توفير هذه اللعبة.",
  cancelled: "أُلغي الطلب.",
};

export const Route = createFileRoute("/api/game-requests")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          if (!getD1()) return json({ requests: [] });
          await ensureSchema();
          const user = await getSessionUser(request);
          if (!user) return json({ requests: [] });

          /*
            Rows are translated, never spread. The columns are snake_case and
            every reader — this screen, the customer's own history, the
            notifications — expects camelCase, so returning `...r` handed them a
            request whose name, date, contact method and status trail were all
            `undefined`. That is the blank game name in the admin list.
          */
          const params = new URL(request.url).searchParams;
          if (user.isAdmin && params.get("pending") === "1") {
            const result = await d1First<{ count: number }>(
              "SELECT COUNT(*) AS count FROM product_requests WHERE status IN ('submitted', 'under_review')",
            );
            return json({ count: result?.count ?? 0 });
          }
          if (user.isAdmin && params.get("mine") !== "1") {
            const rows = await d1All<ProductRequestRow>(
              "SELECT * FROM product_requests ORDER BY created_at DESC",
            );
            return json({ requests: rows.map(toProductRequest) });
          }

          // A customer sees their own requests, without the staff-only note.
          const rows = await d1All<ProductRequestRow>(
            "SELECT * FROM product_requests WHERE user_id = ? ORDER BY created_at DESC",
            user.id,
          );
          return json({
            requests: rows.map((row) => redactProductRequestForMember(toProductRequest(row))),
          });
        }),

      POST: async ({ request }) =>
        guard(async () => {
          if (!getD1()) return json({ error: "DB not ready" }, { status: 500 });
          await ensureSchema();
          const user = await requireUser(request);
          /*
            Eight a day was sized for one kind of request — «please stock this
            game» — which nobody sends eight of. A listing published with a
            name and a price now carries three buttons, on about fifteen
            hundred pages, and a customer browsing the new catalogue can
            legitimately ask about several games in one sitting. Eight would
            have them told to come back tomorrow after three games.

            Still a limit, and still per member per day: it is what stops one
            account filling the admin queue overnight.
          */
          const throttle = await consumeRateLimit(
            request,
            "product-request",
            40,
            24 * 60 * 60,
            user.id,
          );
          if (!throttle.allowed) return rateLimitResponse(throttle.retryAfter);

          const input = await body<Record<string, unknown>>(request);
          const productName = clean(input["productName"], 120).replace(/\s+/g, " ");
          const requestType = clean(input["requestType"], 40) || "game";

          if (productName.length < 2) {
            return json({ error: "اسم المنتج مطلوب" }, { status: 400 });
          }

          if (requestType === "game") {
            const { getStore } = await import("@/lib/db.server");
            const store = await getStore();
            if (store.content?.addGame?.enabled === false) {
              return json({ error: "الخدمة متوقفة مؤقتاً" }, { status: 403 });
            }
            const match = listedTitles(store.products ?? []).get(requestTitleKey(productName))?.[0];
            if (match) {
              return json(
                { error: "اللعبة متوفرة في المتجر", productId: match.id },
                { status: 409 },
              );
            }
          }

          const now = new Date().toISOString();
          const row: ProductRequest = {
            id: randomId("prq"),
            userId: user.id,
            requestType,
            productName,
            gameId: clean(input["gameId"], 60) || undefined,
            platform: clean(input["platform"], 40) || undefined,
            productCategory: clean(input["productCategory"], 40) || undefined,
            referenceUrl: clean(input["referenceUrl"], 400) || undefined,
            notes: clean(input["notes"], 1000) || undefined,
            preferredVersion: clean(input["preferredVersion"], 40) || undefined,
            preferredRegion: clean(input["preferredRegion"], 40) || undefined,
            contactMethod: clean(input["contactMethod"], 80) || user.phone || user.email,
            status: "submitted",
            statusHistory: [{ status: "submitted", timestamp: now }],
            createdAt: now,
            updatedAt: now,
          };

          // One statement so simultaneous submissions cannot both notify staff.
          const inserted = await d1RunChanges(
            `INSERT INTO product_requests (
               id, user_id, request_type, product_name, game_id, platform, product_category,
               reference_url, notes, preferred_version, preferred_region, contact_method,
               status, status_history, created_at, updated_at
             ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE NOT EXISTS (
               SELECT 1 FROM product_requests WHERE user_id = ? AND request_type = ?
                 AND product_name = ? COLLATE NOCASE
                 AND status IN ('submitted', 'under_review', 'accepted', 'sourcing', 'available')
             )`,
            row.id,
            row.userId,
            row.requestType,
            row.productName,
            row.gameId ?? null,
            row.platform ?? null,
            row.productCategory ?? null,
            row.referenceUrl ?? null,
            row.notes ?? null,
            row.preferredVersion ?? null,
            row.preferredRegion ?? null,
            row.contactMethod ?? null,
            row.status,
            JSON.stringify(row.statusHistory),
            row.createdAt,
            row.updatedAt,
            row.userId,
            row.requestType,
            row.productName,
          );
          if (!inserted) {
            return json({ error: "لديك طلب مسبق قيد المراجعة لنفس المنتج" }, { status: 400 });
          }

          /*
            Through the outbox, keyed on the request id: a re-submitted form is
            the same request, and a Telegram failure is retried rather than
            losing the only notice that somebody asked for a game.
          */
          try {
            const requestPayload = {
              request: row,
              user: { id: user.id, name: user.name, phone: user.phone },
            };
            const { enqueueNotification } = await import("@/lib/notification-outbox.server");
            await enqueueNotification(
              {
                type: "telegram_admin_game_request",
                payload: requestPayload,
                dedupeKey: `game_request:${row.id}`,
              },
              async () => {
                const { notifyAdminGameRequest } =
                  await import("@/lib/telegram-notifications.server");
                return notifyAdminGameRequest(requestPayload);
              },
            );
          } catch (e) {
            console.warn("Failed to dispatch admin notification", e);
          }

          return json({ success: true, request: row });
        }),

      PATCH: async ({ request }) =>
        guard(async () => {
          if (!getD1()) return json({ error: "DB not ready" }, { status: 500 });
          await ensureSchema();
          await requireAdmin(request);
          const input = await body<{
            id: string;
            status?: string;
            adminNote?: string;
            userVisibleNote?: string;
            linkedProductId?: string;
            expectedUpdatedAt?: string;
          }>(request);

          const id = clean(input.id, 60);
          if (!id) return json({ error: "invalid_input" }, { status: 400 });

          const existingRow = await d1First<ProductRequestRow>(
            `SELECT * FROM product_requests WHERE id = ?`,
            id,
          );
          if (!existingRow) return json({ error: "not_found" }, { status: 404 });
          /*
            Translated before it is read. Reading camelCase off the raw row made
            every `|| existing.x || null` fall through to null, so accepting a
            request erased the admin note, the customer-visible note and the
            linked product id; the status trail was re-read as `[]` and rewritten
            over the real one; and `existing.userId` being undefined meant the
            customer was never told their request had moved.
          */
          const existing = toProductRequest(existingRow);

          const now = new Date().toISOString();
          const newStatus = clean(input.status, 40) || existing.status;

          /*
            A field that is absent from the request keeps its stored value; a
            field that is present keeps what was sent, empty included. The
            quick-action buttons send only `status` and a customer note, so the
            internal note and the linked product must survive them — but an
            admin who clears the textarea and saves means it, and
            `clean(x) || existing.x` could only ever rewrite the old value,
            leaving a wrong customer-visible message with no way to remove it.
          */
          const patched = (incoming: string | undefined, max: number, current?: string) =>
            incoming === undefined ? (current ?? null) : clean(incoming, max) || null;

          if (!Object.hasOwn(REQUEST_STATUS_TEXT, newStatus)) {
            return json({ error: "حالة الطلب غير صالحة" }, { status: 400 });
          }
          const changed = () =>
            json({ error: "تغيّر الطلب منذ فتحه. راجعه مجدداً." }, { status: 409 });
          if (
            input.expectedUpdatedAt !== undefined &&
            input.expectedUpdatedAt !== existing.updatedAt
          ) {
            return changed();
          }
          const linkedId = patched(input.linkedProductId, 100, existing.linkedProductId);
          const notify =
            newStatus !== existing.status ||
            (newStatus === "added" && linkedId !== (existing.linkedProductId ?? null));
          if (newStatus === "added" && notify) {
            if (!linkedId)
              return json({ error: "اختر لعبة من المتجر قبل إبلاغ الزبون." }, { status: 400 });
            const { getStore } = await import("@/lib/db.server");
            const product = (await getStore()).products?.find(
              (item) => String(item.id) === linkedId,
            );
            if (!isProductPurchasable(product)) {
              return json(
                { error: "اللعبة غير متاحة للشراء. انشرها في المتجر أولاً." },
                { status: 400 },
              );
            }
          }
          const history = [...existing.statusHistory];
          if (newStatus !== existing.status) {
            history.push({
              status: newStatus,
              timestamp: now,
              note: clean(input.userVisibleNote, 500) || undefined,
            });
          }

          const saved = await d1RunChanges(
            `UPDATE product_requests SET 
             status = ?, admin_note = ?, user_visible_note = ?, linked_product_id = ?, status_history = ?, updated_at = ?
             WHERE id = ? AND updated_at = ? AND status = ?`,
            newStatus,
            patched(input.adminNote, 500, existing.adminNote),
            patched(input.userVisibleNote, 500, existing.userVisibleNote),
            linkedId,
            JSON.stringify(history),
            now,
            id,
            existing.updatedAt,
            existing.status,
          );
          if (!saved) return changed();

          // The member hears where their request stands, on whichever channel reaches them.
          if (existing.userId && notify) {
            const product = newStatus === "added" ? linkedId : null;
            const { notifyMember } = await import("@/lib/member-notify.server");
            await notifyMember({
              type: "request_update",
              userId: existing.userId,
              key: `game:${existing.id}:${newStatus}:${now}`,
              title: "تحديث على طلب اللعبة",
              body: [
                existing.productName,
                REQUEST_STATUS_TEXT[newStatus] ?? "تم تحديث حالة طلبك.",
                clean(input.userVisibleNote, 500),
              ]
                .filter(Boolean)
                .join("\n"),
              path: product ? requestProductPath(product) : "/add_game#requests",
              button: product ? "فتح اللعبة" : "متابعة الطلب",
            });
          }

          return json({ success: true });
        }),
    },
  },
});
