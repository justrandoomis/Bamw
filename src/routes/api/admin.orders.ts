import { createFileRoute } from "@tanstack/react-router";
import {
  appendMessage,
  createAuditLog,
  createNotification,
  getOrder,
  listOrders,
  saveOrder,
  saveThread,
  getThread,
  deleteOrder,
  cleanupExpiredCancelledOrders,
  d1All,
  d1Batch,
  d1Execute,
  d1Ready,
  d1Run,
  randomId,
} from "@/lib/db.server";
import { body, guard, json } from "@/lib/http.server";
import { evaluateOrderAutoCompletion } from "@/lib/orders.server";
import { completeOrder, withDeliveryDeadline } from "@/lib/order-completion.server";
import {
  completeDigitalOrderAndNext,
  completeDigitalOrderManually,
  ensureDigitalOrderQueueEntry,
  getDeliveryOrderState,
  mapUnmatchedDeliveryItem,
  resolveDeliveryIssue,
  saveDeliveryDraft,
  saveQuickPaste,
  sendDeliveryCredentials,
  sendDeliveryOtp,
  sendDigitalDeliveryCode,
} from "@/lib/order-delivery-items.server";
import { requireAdmin } from "@/lib/session.server";
import type { Order, OrderItem, OrderStatus, PaymentStatus } from "@/lib/types";
import { redactOrder } from "./orders";

/*
  This module is behind the admin guard from end to end, and the profit chain
  on the dashboard is computed from the cost snapshot on each order line. The
  audience is stated once here rather than repeated at each call, so it reads
  as a property of the route rather than a flag somebody remembered to pass.
*/
const ADMIN_VIEWER = { isAdmin: true } as const;

type Action =
  | "stage_account_batch"
  | "release_next_account"
  | "batch_status"
  | "set_payment"
  | "set_status"
  | "cancel_order"
  | "delete_order"
  | "direct_send_credentials"
  | "stage_credentials"
  | "send_credentials"
  | "send_verification_code"
  | "begin_preparation"
  | "delivery_quick_paste"
  | "save_delivery_draft"
  | "map_delivery_item"
  | "send_delivery_credentials"
  | "send_delivery_otp"
  | "send_delivery_code"
  | "send_instructions"
  | "mark_logged_in"
  | "mark_shipped"
  | "mark_delivered"
  | "resolve_delivery_issue"
  | "complete_digital_and_next"
  /* The second door, for an order delivered outside the tool. */
  | "complete_digital_manual"
  | "complete_order"
  | "send_discount";

interface AdminOrderBody {
  orderId?: string;
  threadId?: string;
  action?: Action;
  itemId?: string;
  deliveryItemId?: string;
  issueOpenedAt?: string;
  sourceDeliveryItemId?: string;
  targetDeliveryItemId?: string;
  email?: string;
  password?: string;
  code?: string;
  pin?: string;
  rawText?: string;
  /** Manual completion: why the order is being closed without the tool. */
  reason?: string;
  /** Manual completion: the order's own code, typed by the admin. */
  confirmText?: string;
  text?: string;
  /** `send_instructions`: which published guide's steps to send. */
  guideId?: string;
  title?: string;
  clientMessageId?: string;
  /** Bulk-prepared accounts for one order line. */
  accounts?: { email?: string; password?: string }[];
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
}

function patchItem(order: Order, itemId: string, patch: Partial<OrderItem>): Order {
  return {
    ...order,
    items: order.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    updatedAt: new Date().toISOString(),
  };
}

export const Route = createFileRoute("/api/admin/orders")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          await requireAdmin(request);
          const url = new URL(request.url);
          if (url.searchParams.get("guarantee") === "1") {
            const { guaranteeSummary } = await import("@/lib/delivery-guarantee.server");
            return json({ summary: await guaranteeSummary() });
          }
          const deliveryOrderId = url.searchParams.get("orderId");
          if (deliveryOrderId && url.searchParams.get("deliveryPreview") === "1") {
            // Warm copy targets without reading credentials, repairing the queue
            // or starting the order's preparation clock.
            const items = await d1All<{
              id: string;
              productId: string;
              productTitle: string;
              supplierNameZhCn: string;
            }>(
              `SELECT i.id, i.product_id AS productId, i.product_title AS productTitle,
                      COALESCE(m.supplier_name_zh_cn, '') AS supplierNameZhCn
                 FROM order_items AS i
                 LEFT JOIN product_admin_metadata AS m ON m.product_id = i.product_id
                WHERE i.order_id = ?
                ORDER BY i.created_at, i.id LIMIT 50`,
              deliveryOrderId,
            );
            return json(
              { orderId: deliveryOrderId, items },
              { headers: { "cache-control": "private, no-store" } },
            );
          }
          if (deliveryOrderId && url.searchParams.get("delivery") === "1") {
            try {
              return json(
                { state: await getDeliveryOrderState(deliveryOrderId) },
                { headers: { "cache-control": "private, no-store" } },
              );
            } catch (error) {
              const code = error instanceof Error ? error.message : "DELIVERY_STATE_FAILED";
              console.error("[admin.orders:delivery_state_failed]", {
                orderId: deliveryOrderId,
                code,
              });
              return json(
                {
                  error:
                    code === "DELIVERY_PRODUCT_TITLE_MISSING" ||
                    code === "DELIVERY_PRODUCT_RELATION_MISSING"
                      ? "تعذر تحميل اسم لعبة موثوق من عناصر الطلب. تم تسجيل الخطأ للمراجعة."
                      : "تعذر تحميل بيانات تجهيز الطلب من D1.",
                  code,
                },
                { status: code === "ORDER_NOT_FOUND" ? 404 : 500 },
              );
            }
          }
          // Background auto-cleanup for expired cancelled orders (cancelled >= 7 days ago)
          void cleanupExpiredCancelledOrders().catch((e) =>
            console.warn("[admin.orders:cleanup_warn]", e),
          );
          const orders = await listOrders();
          /* Which open orders are running out of their 24 hours. */
          const { guaranteesFor } = await import("@/lib/delivery-guarantee.server");
          const { isGuaranteeCancellable } = await import("@/lib/delivery-guarantee");
          const guarantees = await guaranteesFor(
            orders.filter((order) => isGuaranteeCancellable(order.status)),
          ).catch((error) => {
            console.error("[admin.orders:guarantees_failed]", error);
            return {};
          });
          return json({ orders: orders.map((row) => redactOrder(row, ADMIN_VIEWER)), guarantees });
        }),
      /** The 24-hour guarantee's switch. Orders already placed keep theirs. */
      PUT: async ({ request }) =>
        guard(async () => {
          const admin = await requireAdmin(request);
          const data = await body<{ on?: unknown }>(request);
          if (typeof data.on !== "boolean") return json({ error: "invalid_value" }, { status: 400 });
          const { guaranteeSummary, setGuaranteeOn } =
            await import("@/lib/delivery-guarantee.server");
          await setGuaranteeOn(data.on);
          await createAuditLog(
            admin.id,
            "delivery_guarantee_switch",
            "settings",
            "delivery_guarantee",
            null,
            { on: data.on },
          );
          return json({ summary: await guaranteeSummary() });
        }),
      DELETE: async ({ request }) =>
        guard(async () => {
          const admin = await requireAdmin(request);
          const url = new URL(request.url);
          let orderId = url.searchParams.get("orderId") || url.searchParams.get("id");
          if (!orderId) {
            const bodyData = (await body<{ orderId?: string; id?: string }>(request).catch(
              () => ({}),
            )) as { orderId?: string; id?: string };
            orderId = bodyData.orderId || bodyData.id || "";
          }
          if (!orderId) return json({ error: "معرّف الطلب مطلوب" }, { status: 400 });

          const order = await getOrder(orderId);
          if (!order) return json({ error: "الطلب غير موجود" }, { status: 404 });

          // Reject deletion if active and paid (must be cancelled/refunded first)
          if (order.paymentStatus === "paid" && order.status !== "cancelled") {
            return json(
              { error: "لا يمكن حذف طلب مدفوع ونشط. يجب إلغاء الطلب واسترجاع الرصيد أولاً." },
              { status: 400 },
            );
          }

          await deleteOrder(orderId);

          // Record audit log
          try {
            await d1Run(
              `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              randomId("aud"),
              admin.id,
              "delete_order",
              "order",
              orderId,
              JSON.stringify({ code: order.code, status: order.status, total: order.total }),
              new Date().toISOString(),
            );
          } catch {
            // Ignore if schema mismatch
          }

          return json({ success: true, message: "تم حذف الطلب وجميع البيانات المرتبطة بنجاح" });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const admin = await requireAdmin(request);
          const adminName = admin.name || "الإدارة";
          const data = await body<AdminOrderBody>(request);
          let order = data.orderId ? await getOrder(data.orderId) : undefined;
          if (!order && data.threadId) {
            const thread = await getThread(data.threadId);
            if (thread?.orderId) {
              order = await getOrder(thread.orderId);
            }
          }
          if (!order) return json({ error: "الطلب غير موجود" }, { status: 404 });
          const now = new Date().toISOString();
          let next: Order = order;
          // Set when a delivery action finished the order, so the response can
          // tell the admin UI where to go next.
          let deliveryCompletion:
            import("@/lib/order-delivery.server").DeliveryCompletion | undefined;

          const preparationOrderId = order.id;
          const recordPreparation = async () => {
            const { beginPreparation } = await import("@/lib/delivery-guarantee.server");
            await beginPreparation(preparationOrderId, admin.id);
          };
          switch (data.action) {
            case "begin_preparation": {
              const state = await getDeliveryOrderState(order);
              await recordPreparation();
              return json({ state }, { headers: { "cache-control": "private, no-store" } });
            }
            case "delivery_quick_paste": {
              if (!data.rawText?.trim()) {
                return json({ error: "نص اللصق السريع مطلوب" }, { status: 400 });
              }
              const result = await saveQuickPaste(order.id, data.rawText);
              await recordPreparation();
              return json({ success: true, ...result });
            }
            case "save_delivery_draft": {
              if (!data.deliveryItemId) {
                return json({ error: "معرف عنصر التسليم مطلوب" }, { status: 400 });
              }
              const state = await saveDeliveryDraft({
                orderId: order.id,
                deliveryItemId: data.deliveryItemId,
                username: String(data.email ?? ""),
                password: String(data.password ?? ""),
              });
              await recordPreparation();
              return json({ success: true, state });
            }
            case "map_delivery_item": {
              if (!data.sourceDeliveryItemId || !data.targetDeliveryItemId) {
                return json({ error: "عنصر المصدر وخانة اللعبة مطلوبان" }, { status: 400 });
              }
              const state = await mapUnmatchedDeliveryItem({
                orderId: order.id,
                sourceDeliveryItemId: data.sourceDeliveryItemId,
                targetDeliveryItemId: data.targetDeliveryItemId,
              });
              await recordPreparation();
              return json({ success: true, state });
            }
            case "send_delivery_credentials": {
              if (!data.deliveryItemId) {
                return json({ error: "معرف عنصر التسليم مطلوب" }, { status: 400 });
              }
              await recordPreparation();
              const result = await sendDeliveryCredentials({
                orderId: order.id,
                deliveryItemId: data.deliveryItemId,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            case "send_delivery_otp": {
              if (!data.deliveryItemId || !data.code?.trim()) {
                return json({ error: "عنصر التسليم وكود OTP مطلوبان" }, { status: 400 });
              }
              await recordPreparation();
              const result = await sendDeliveryOtp({
                orderId: order.id,
                deliveryItemId: data.deliveryItemId,
                code: data.code,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            case "send_delivery_code": {
              if (!data.deliveryItemId || !data.code?.trim()) {
                return json({ error: "عنصر التسليم والكود مطلوبان" }, { status: 400 });
              }
              await recordPreparation();
              const result = await sendDigitalDeliveryCode({
                orderId: order.id,
                deliveryItemId: data.deliveryItemId,
                code: data.code,
                pin: data.pin,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            case "resolve_delivery_issue": {
              if (data.orderId !== order.id || !data.threadId || !data.issueOpenedAt) {
                return json({ error: "حدّث المحادثة للتحقق من بلاغ التسليم." }, { status: 400 });
              }
              try {
                const updated = await resolveDeliveryIssue({
                  orderId: order.id,
                  threadId: data.threadId,
                  issueOpenedAt: data.issueOpenedAt,
                  adminId: admin.id,
                  now,
                });
                return json({ success: true, order: redactOrder(updated, ADMIN_VIEWER) });
              } catch (error) {
                const code = error instanceof Error ? error.message : "";
                if (code === "THREAD_ORDER_MISMATCH" || code === "DELIVERY_ISSUE_CHANGED") {
                  return json(
                    { error: "تغيّر البلاغ أو المحادثة. راجع حالة الطلب قبل المحاولة مجددًا.", code },
                    { status: 409 },
                  );
                }
                console.error("[admin.orders:resolve_delivery_issue]", { orderId: order.id, error });
                return json({ error: "تعذّر حل بلاغ التسليم. حاول مجددًا." }, { status: 500 });
              }
            }
            case "complete_digital_and_next": {
              try {
                const result = await completeDigitalOrderAndNext({
                  orderId: order.id,
                  adminId: admin.id,
                  adminName,
                  threadId: data.threadId,
                  now,
                });
                return json({
                  success: true,
                  order: redactOrder(result.order, ADMIN_VIEWER),
                  state: result.state,
                  orderFinished: true,
                  nextOrder: result.nextOrder,
                });
              } catch (error) {
                const code = error instanceof Error ? error.message : "DIGITAL_COMPLETION_FAILED";
                const message =
                  code === "DELIVERY_ITEMS_NOT_TERMINAL"
                    ? "لا يمكن إكمال الطلب قبل إرسال OTP أو الكود لكل عناصر التسليم."
                    : code === "ORDER_NOT_FULLY_DIGITAL"
                      ? "هذا الإجراء مخصص للطلبات الرقمية الكاملة فقط."
                      : code === "THREAD_ORDER_MISMATCH"
                        ? "المحادثة المفتوحة لا تتبع هذا الطلب. أعد تحميل الصفحة."
                        : code === "ORDER_HAS_OPEN_DELIVERY_ISSUE"
                          ? "اضغط «حل بلاغ التسليم» في المحادثة بعد معالجة مشكلة العميل، ثم أكمل الطلب."
                          : code === "ORDER_ALREADY_CANCELLED"
                            ? "لا يمكن إكمال طلب ملغي."
                            : "تعذر إكمال الطلب الرقمي والانتقال للطلب التالي.";
                return json(
                  { error: message, code },
                  { status: code === "ORDER_NOT_FOUND" ? 404 : 409 },
                );
              }
            }
            case "complete_digital_manual": {
              /*
                The order was delivered by hand — over WhatsApp, or read down
                the phone — so the delivery slots never reached a terminal
                state and the strict button refuses for the rest of the order's
                life. This is the deliberate exception, and it asks for the
                order's own code and a written reason before it will act.
              */
              try {
                const result = await completeDigitalOrderManually({
                  orderId: order.id,
                  adminId: admin.id,
                  adminName,
                  reason: String(data.reason ?? ""),
                  confirmText: String(data.confirmText ?? ""),
                  threadId: data.threadId,
                  now,
                });

                /*
                  Ids only. The reason was redacted before it was stored, and no
                  username, password, delivery code or OTP is recorded here —
                  the audit trail says which slots were forced and from what
                  state, never what was in them.
                */
                try {
                  await d1Run(
                    `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    randomId("aud"),
                    admin.id,
                    "complete_digital_order_manually",
                    "order",
                    order.id,
                    JSON.stringify({
                      code: order.code,
                      previousStatus: order.status,
                      adminName,
                      forced: result.forcedDeliveryItems,
                      archivedUnmapped: result.archivedUnmappedItems,
                    }),
                    now,
                  );
                } catch {
                  // An audit row must never fail the completion it records.
                }

                return json({
                  success: true,
                  order: redactOrder(result.order, ADMIN_VIEWER),
                  state: result.state,
                  orderFinished: true,
                  nextOrder: result.nextOrder,
                  forcedDeliveryItems: result.forcedDeliveryItems,
                  archivedUnmappedItems: result.archivedUnmappedItems,
                });
              } catch (error) {
                const code = error instanceof Error ? error.message : "MANUAL_COMPLETION_FAILED";
                const message =
                  code === "MANUAL_COMPLETION_CONFIRMATION_MISMATCH"
                    ? "اكتب رقم الطلب بالضبط لتأكيد الإكمال اليدوي."
                    : code === "MANUAL_COMPLETION_REASON_REQUIRED"
                      ? "اكتب سبب الإكمال اليدوي (١٠ أحرف على الأقل)."
                      : code === "ORDER_NOT_FULLY_DIGITAL"
                        ? "هذا الإجراء مخصص للطلبات الرقمية الكاملة فقط."
                        : code === "ORDER_HAS_OPEN_DELIVERY_ISSUE"
                          ? "اضغط «حل بلاغ التسليم» في المحادثة بعد معالجة مشكلة العميل، ثم أكمل الطلب."
                          : code === "ORDER_ALREADY_CANCELLED"
                            ? "لا يمكن إكمال طلب ملغي."
                            : code === "THREAD_ORDER_MISMATCH"
                              ? "المحادثة المفتوحة لا تتبع هذا الطلب. أعد تحميل الصفحة."
                              : code === "DELIVERY_ITEMS_NOT_TERMINAL"
                                ? "لا توجد عناصر تسليم لهذا الطلب؛ راجع عناصر الطلب أولاً."
                                : "تعذر إكمال الطلب يدوياً.";
                return json(
                  { error: message, code },
                  { status: code === "ORDER_NOT_FOUND" ? 404 : 409 },
                );
              }
            }
            case "delete_order": {
              if (order.paymentStatus === "paid" && order.status !== "cancelled") {
                return json(
                  { error: "لا يمكن حذف طلب مدفوع ونشط. يجب إلغاء الطلب واسترجاع الرصيد أولاً." },
                  { status: 400 },
                );
              }

              await deleteOrder(order.id);

              try {
                await d1Run(
                  `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                  randomId("aud"),
                  admin.id,
                  "delete_order",
                  "order",
                  order.id,
                  JSON.stringify({ code: order.code, status: order.status, total: order.total }),
                  now,
                );
              } catch {
                // Ignore if schema mismatch
              }

              return json({ success: true, message: "تم حذف الطلب وجميع البيانات المرتبطة بنجاح" });
            }
            case "set_payment": {
              next = { ...order, paymentStatus: data.paymentStatus ?? "paid", updatedAt: now };
              /*
                An order that has now been paid moves its referral reward from
                `eligible` to `pending` — owed, but not yet paid out. The money
                only reaches the referrer when the order is completed.
              */
              if (next.paymentStatus === "paid") {
                try {
                  const { markRewardsPending } = await import("@/lib/referral/rewards.server");
                  await markRewardsPending(order.id);
                  const { notifyReferralPending } =
                    await import("@/lib/referral/notifications.server");
                  if (next.referral) await notifyReferralPending(next);
                } catch (referralErr) {
                  console.warn("[set_payment:referral_pending_err]", referralErr);
                }
              }
              await appendMessage(order.threadId, {
                senderRole: "admin",
                senderName: adminName,
                kind: "system",
                body: {
                  text:
                    next.paymentStatus === "paid"
                      ? "تم تأكيد الدفع ✅ جاري تجهيز طلبك."
                      : next.paymentStatus === "rejected"
                        ? "لم نتمكن من تأكيد الدفع، الرجاء مراجعة الإيصال."
                        : "الإيصال قيد المراجعة.",
                },
              });
              break;
            }
            case "set_status": {
              if (data.status === "completed") {
                const delivery = await getDeliveryOrderState(order);
                if (delivery.progress.total > 0) {
                  return json(
                    {
                      error:
                        "استخدم زر «إكمال الطلب والانتقال للتالي» بعد تسليم جميع العناصر الرقمية.",
                    },
                    { status: 409 },
                  );
                }
                const result = await completeOrder(order, {
                  by: admin.id,
                  role: "ADMIN",
                  note: "تم تغيير حالة الطلب إلى مكتمل من لوحة الإدارة",
                  message: "تم تسليم وإكمال الطلب بنجاح ✅",
                  now,
                });
                next = result.order;
                break;
              }
              if (data.status === "awaiting_customer_confirmation") {
                const delivery = await getDeliveryOrderState(order);
                if (delivery.progress.total > 0) {
                  return json(
                    { error: "طلبات التسليم الرقمي تُغلق من إجراء الإكمال المخصص فقط." },
                    { status: 409 },
                  );
                }
              }
              next = { ...order, status: data.status ?? order.status, updatedAt: now };
              break;
            }
            case "cancel_order": {
              if (order.status === "cancelled") {
                return json({ error: "الطلب ملغي بالفعل" }, { status: 400 });
              }

              // 1. Determine if this order was paid via wallet and calculate refund amount
              let wasPaidByWallet = false;
              let refundAmount = 0;

              if (await d1Ready()) {
                /*
                  This member's own payment, and this order's before any other.

                  An order code is the last six digits of a clock, so it comes
                  round again every seventeen minutes: matching the code alone,
                  across every member, could refund the price of somebody
                  else's order. The code is still tried last, for old rows that
                  carry no order id.
                */
                const payments = await d1All<{ amount: number }>(
                  `SELECT amount FROM wallet_transactions
                   WHERE user_id = ?
                     AND (order_id = ? OR order_id = ?
                       OR (order_id IS NULL AND description LIKE ?))
                     AND (kind = 'payment' OR amount < 0)
                   ORDER BY (order_id IS ?) DESC, created_at ASC LIMIT 1`,
                  order.userId,
                  order.id,
                  order.code,
                  `%${order.code}%`,
                  order.id,
                );

                if (payments.length > 0) {
                  wasPaidByWallet = true;
                  refundAmount = Math.abs(Number(payments[0]?.amount || 0));
                } else if (order.paymentStatus === "paid") {
                  /*
                    MARKED PAID, BUT THE WALLET NEVER PAID IT.

                    This used to credit the member the whole order total. An
                    order can be `paid` without any wallet payment row — an
                    admin pressing «تأكيد الدفع» for cash or ZainCash, or, until
                    the fix in `orders.server.ts`, any order carrying a physical
                    line, which was written `unpaid`, then confirmed by hand.
                    Cancelling it put the full price INTO a wallet that had
                    never been charged: money created out of nothing, repeatable
                    for as long as someone kept ordering and cancelling.

                    The ledger is the evidence. No payment row means the wallet
                    did not pay, so there is nothing for it to get back, and a
                    refund of cash is a separate act someone has to decide to
                    make — the admin wallet adjustment exists for exactly that
                    and records who granted it.
                  */
                  wasPaidByWallet = false;
                  refundAmount = 0;
                  console.warn("[order:cancel_no_wallet_payment]", {
                    orderId: order.id,
                    code: order.code,
                    total: order.total,
                    note: "paid without a wallet payment row — no automatic wallet refund",
                  });
                }
              } else {
                /*
                  The JSON driver has no ledger to consult, so the same rule is
                  applied the only way it can be there: a wallet payment leaves
                  a `paymentReference`, and an order without one was not paid
                  from the wallet.
                */
                wasPaidByWallet =
                  order.paymentStatus === "paid" && Boolean(order.paymentReference);
                refundAmount = wasPaidByWallet ? Number(order.total || 0) : 0;
              }

              // 2. Check Idempotency: has this order already received an order_refund transaction?
              let alreadyRefunded = false;
              if (wasPaidByWallet && (await d1Ready())) {
                const refunds = await d1All<{ id: string }>(
                  `SELECT id FROM wallet_transactions
                   WHERE user_id = ? AND (order_id = ? OR order_id = ? OR reference_id = ? OR (reference_type = 'order_refund' AND reference_id = ?))
                     AND (kind = 'order_refund' OR kind = 'refund')
                   LIMIT 1`,
                  order.userId,
                  order.id,
                  order.code,
                  order.id,
                  order.id,
                );
                alreadyRefunded = refunds.length > 0;
                /*
                  Refunded before — the customer kept a late order for nothing —
                  so this cancel gives nothing back, and must not say it did.
                */
                if (alreadyRefunded) {
                  wasPaidByWallet = false;
                  refundAmount = 0;
                }
              }

              // 3. Execute atomic transaction
              if (wasPaidByWallet && refundAmount > 0 && !alreadyRefunded) {
                if (await d1Ready()) {
                  try {
                    const refundTxId = randomId("wtx");
                    const refundDesc = `استرجاع مبلغ الطلب الملغي #${order.code}`;
                    await d1Batch([
                      {
                        sql: `UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + ? WHERE id = ?`,
                        params: [refundAmount, order.userId],
                      },
                      {
                        sql: `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, reference_type, reference_id, created_at)
                              VALUES (?, ?, 'order_refund', ?, ?, ?, 'order_refund', ?, ?)`,
                        params: [
                          refundTxId,
                          order.userId,
                          refundAmount,
                          refundDesc,
                          order.id,
                          order.id,
                          now,
                        ],
                      },
                      {
                        sql: `UPDATE orders SET status = 'cancelled', payment_status = 'rejected', updated_at = ?, cancelled_at = ? WHERE id = ?`,
                        params: [now, now, order.id],
                      },
                    ], { atomic: true });
                  } catch (refundErr: any) {
                    console.error("[cancel_order:d1_batch_error]", refundErr);
                    return json(
                      {
                        error: `فشل استرجاع المبلغ وإلغاء الطلب: ${refundErr?.message || "خطأ أثناء تحديث قاعدة البيانات"}`,
                      },
                      { status: 500 },
                    );
                  }
                } else {
                  // Non-D1 fallback
                  try {
                    const { updateUser, createWalletTransaction } = await import("@/lib/db.server");
                    await updateUser(order.userId, (u) => ({
                      ...u,
                      walletBalance: (u.walletBalance || 0) + refundAmount,
                    }));
                    await createWalletTransaction({
                      userId: order.userId,
                      kind: "refund",
                      amount: refundAmount,
                      description: `استرجاع مبلغ الطلب الملغي #${order.code}`,
                      orderId: order.id,
                    });
                  } catch (err: any) {
                    return json(
                      { error: `فشل استرجاع المبلغ: ${err?.message || "خطأ غير متوقع"}` },
                      { status: 500 },
                    );
                  }
                }
              } else {
                // Not paid by wallet or already refunded - simply cancel order in DB
                if (await d1Ready()) {
                  try {
                    await d1Execute(
                      `UPDATE orders SET status = 'cancelled', updated_at = ?, cancelled_at = ? WHERE id = ?`,
                      now,
                      now,
                      order.id,
                    );
                  } catch (err: any) {
                    console.warn("[cancel_order:update_orders_err]", err);
                  }
                }
              }

              // 4. Update memory representation and write to JSON/D1 doc
              next = {
                ...order,
                status: "cancelled",
                paymentStatus: wasPaidByWallet ? ("rejected" as any) : order.paymentStatus,
                cancelledAt: now,
                updatedAt: now,
              };

              try {
                await saveOrder(next);
              } catch (saveErr) {
                console.error("[cancel_order:saveOrder_err]", saveErr);
              }

              /* Nor does it keep the bananas it earned at checkout. */
              try {
                const { reverseOrderBananaReward } = await import("@/lib/orders.server");
                await reverseOrderBananaReward(String(order.userId ?? ""), String(order.id));
              } catch (bananaErr) {
                console.error("[cancel_order:banana_reversal_err]", bananaErr);
              }

              /*
                A cancelled order earns nobody a referral reward.

                A reward still waiting is simply refused; one already paid is
                clawed back with its own wallet entry. Both are idempotent, so
                cancelling an order twice cannot debit twice. The refunded and
                paid amounts are passed so a partial refund takes back the same
                share of the reward rather than all of it.
              */
              try {
                const { reverseRewardsForOrder } = await import("@/lib/referral/rewards.server");
                const reversal = await reverseRewardsForOrder({
                  order: { id: order.id, code: order.code },
                  refundedIqd: refundAmount,
                  paidIqd: Number(order.total || 0),
                  reason: "order_cancelled",
                });
                if (reversal.reversed > 0) {
                  const { notifyReferralReversed } =
                    await import("@/lib/referral/notifications.server");
                  await notifyReferralReversed({ id: order.id });
                }
              } catch (referralErr) {
                console.error("[cancel_order:referral_reversal_err]", referralErr);
              }

              // 5. Send system message to order chat
              if (order.threadId) {
                try {
                  await appendMessage(order.threadId, {
                    senderRole: "system",
                    kind: "system",
                    body: {
                      text: wasPaidByWallet
                        ? `تم إلغاء الطلب من قبل الإدارة. تم استرجاع مبلغ (${refundAmount.toLocaleString()} IQD) بالكامل إلى محفظتك بنجاح.`
                        : "تم إلغاء الطلب من قبل الإدارة.",
                    },
                  });
                } catch {
                  // Ignore thread message error
                }
              }

              // 6. In-app user notification
              try {
                // Through the shared helper: this wrote a `link` column the
                // table does not have, so the customer was never told their
                // order had been cancelled and refunded.
                await createNotification(
                  order.userId,
                  "تم إلغاء الطلب واسترجاع المبلغ",
                  wasPaidByWallet
                    ? `تم إلغاء طلبك #${order.code} وإرجاع مبلغ ${refundAmount.toLocaleString()} IQD إلى محفظتك بنجاح.`
                    : `تم إلغاء طلبك #${order.code} من قبل الإدارة.`,
                  `/orders`,
                  "order_cancelled",
                );
              } catch {
                // Ignore notification table errors
              }

              // 7. Audit log & status history
              try {
                await d1Run(
                  `INSERT INTO order_status_history (id, order_id, old_status, new_status, changed_by, note, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                  randomId("osh"),
                  order.id,
                  order.status,
                  "cancelled",
                  admin.id,
                  "إلغاء الطلب من قبل المشرف" +
                    (wasPaidByWallet ? ` مع استرجاع ${refundAmount} IQD` : ""),
                  now,
                );
                await d1Run(
                  `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                  randomId("aud"),
                  admin.id,
                  "cancel_order",
                  "order",
                  order.id,
                  JSON.stringify({
                    code: order.code,
                    refunded: wasPaidByWallet ? refundAmount : 0,
                  }),
                  now,
                );
              } catch {
                // Ignore audit log error
              }

              /*
                Tell the customer their order was cancelled, and their money
                returned.

                This case returns here, hundreds of lines before the
                notification block at the end of the handler, and its own
                thread message is `senderRole: "system"` — which the chat's
                own Telegram push ignores, since that only fires for an admin
                message. So a wallet-paid order could be cancelled and refunded
                with the member told through no channel at all: the money
                simply reappeared, and they found out by opening the app.

                Best-effort and after the refund, like every other notification
                here.
              */
              try {
                const { notifyUserOrderStatus } =
                  await import("@/lib/telegram-notifications.server");
                await notifyUserOrderStatus({
                  userId: order.userId,
                  order: next,
                  statusText: wasPaidByWallet
                    ? `ملغى ❌ — تمت إعادة ${Math.round(refundAmount).toLocaleString()} د.ع إلى محفظتك`
                    : "ملغى ❌",
                });
              } catch (err) {
                console.warn("[admin:cancel_order:notify_failed]", err);
              }

              return json({ order: redactOrder(next, ADMIN_VIEWER), success: true });
            }
            case "direct_send_credentials": {
              if (!data.itemId || !data.email || !data.password) {
                return json(
                  { error: "اسم المستخدم وكلمة المرور ومعرف عنصر الطلب مطلوبة" },
                  { status: 400 },
                );
              }
              const state = await getDeliveryOrderState(order);
              const candidates = state.deliveryItems.filter(
                (entry) =>
                  entry.orderItemId === data.itemId &&
                  ["draft", "ready"].includes(entry.status) &&
                  (!entry.username || entry.username === data.email),
              );
              if (candidates.length !== 1) {
                return json(
                  { error: "اختر delivery_item_id المحدد؛ لا يمكن تخمين خانة الكمية" },
                  { status: 409 },
                );
              }
              await saveDeliveryDraft({
                orderId: order.id,
                deliveryItemId: candidates[0]!.id,
                username: data.email,
                password: data.password,
              });
              await recordPreparation();
              const result = await sendDeliveryCredentials({
                orderId: order.id,
                deliveryItemId: candidates[0]!.id,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            case "stage_credentials": {
              if (!data.itemId || !data.email || !data.password) {
                return json(
                  { error: "اسم المستخدم وكلمة المرور ومعرف عنصر الطلب مطلوبة" },
                  { status: 400 },
                );
              }
              const state = await getDeliveryOrderState(order);
              const candidates = state.deliveryItems.filter(
                (entry) =>
                  entry.orderItemId === data.itemId &&
                  ["draft", "ready"].includes(entry.status) &&
                  (!entry.username || entry.username === data.email),
              );
              if (candidates.length !== 1) {
                return json(
                  { error: "اختر delivery_item_id المحدد؛ لا يمكن تخمين خانة الكمية" },
                  { status: 409 },
                );
              }
              const nextState = await saveDeliveryDraft({
                orderId: order.id,
                deliveryItemId: candidates[0]!.id,
                username: data.email,
                password: data.password,
              });
              await recordPreparation();
              return json({ success: true, state: nextState });
            }
            case "send_credentials": {
              const state = await getDeliveryOrderState(order);
              const candidates = state.deliveryItems.filter(
                (entry) => entry.orderItemId === data.itemId && entry.status === "ready",
              );
              if (candidates.length !== 1) {
                return json(
                  { error: "اختر حسابًا جاهزًا واحدًا عبر delivery_item_id" },
                  { status: 409 },
                );
              }
              await recordPreparation();
              const result = await sendDeliveryCredentials({
                orderId: order.id,
                deliveryItemId: candidates[0]!.id,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            /* ----------------------- batch account prep ----------------------- */
            case "stage_account_batch": {
              return json(
                {
                  error:
                    "تم إيقاف الدفعة المشتركة لهذا المسار؛ استخدم Quick Paste لإنشاء delivery_item مستقل لكل حساب",
                },
                { status: 409 },
              );
            }

            case "release_next_account": {
              return json(
                { error: "إطلاق الحسابات يتم الآن من سجل delivery_item الجاهز فقط" },
                { status: 409 },
              );
            }

            case "batch_status": {
              return json({ state: await getDeliveryOrderState(order) });
            }

            case "send_verification_code": {
              const code = String(data.code ?? "").trim();
              if (!code) {
                return json({ error: "يرجى إدخال كود التحقق (OTP)" }, { status: 400 });
              }
              const state = await getDeliveryOrderState(order);
              let deliveryItemId = data.deliveryItemId;
              if (!deliveryItemId && data.itemId) {
                const candidates = state.deliveryItems.filter(
                  (entry) => entry.orderItemId === data.itemId && entry.status === "proof_received",
                );
                if (candidates.length === 1) deliveryItemId = candidates[0]!.id;
                if (candidates.length > 1) {
                  return json(
                    {
                      error: "يوجد أكثر من حساب لهذا المنتج؛ اختر الحساب المحدد من تبويبات التسليم",
                    },
                    { status: 409 },
                  );
                }
              }
              if (!deliveryItemId) {
                return json(
                  {
                    error:
                      "تعذر تحديد delivery_item_id من إثبات الدخول؛ لن يتم اختيار لعبة عشوائياً",
                  },
                  { status: 400 },
                );
              }
              const result = await sendDeliveryOtp({
                orderId: order.id,
                deliveryItemId,
                code,
                adminId: admin.id,
                adminName,
                threadId: data.threadId,
              });
              return json({ success: true, ...result });
            }
            case "send_instructions": {
              /*
                With `guideId`, the steps come from the guide the shop actually
                publishes — resolved HERE, not sent by the browser.

                The admin used to retype the same fifteen steps into every
                order, and they got shorter as the evening got longer. Now they
                pick a method and the server renders it, so what a member reads
                is what the shop publishes and the message carries a button
                back to that method's own place on /account_guides.

                Resolved server-side for the plain reason that a browser must
                not be able to put arbitrary text in the shop's voice, or link
                a member to a guide that does not exist. Without `guideId` this
                is exactly what it was: the admin's own words.
              */
              let instructionBody: Record<string, unknown> = { text: data.text ?? "" };
              const guideId = String(data.guideId ?? "").trim();
              if (guideId) {
                const { mergeContent } = await import("@/lib/content");
                const { getStoreMeta } = await import("@/lib/db.server");
                const { applyGuideOverrides, shippedGuides } = await import("@/lib/siteGuides");
                const { guideMessageBody } = await import("@/lib/guideMessage");

                const meta = (await getStoreMeta()) as { content?: unknown };
                const guides = applyGuideOverrides(
                  shippedGuides(),
                  mergeContent(meta?.content).guides ?? [],
                );
                const guide = guides.find((item) => item.id === guideId);
                if (!guide) {
                  return json({ error: "الشرح غير موجود أو غير منشور" }, { status: 404 });
                }
                instructionBody = { ...guideMessageBody(guide) };
              }

              await appendMessage(order.threadId, {
                senderRole: "admin",
                senderName: adminName,
                kind: "instructions",
                body: instructionBody,
              });
              break;
            }
            case "mark_logged_in": {
              return json(
                {
                  error:
                    "تسجيل الدخول يُثبت الآن بصورة مرتبطة بـ delivery_item_id، ولا يطلق حسابًا مشتركًا",
                },
                { status: 409 },
              );
            }
            case "mark_shipped": {
              if (!data.itemId) return json({ error: "missing_fields" }, { status: 400 });
              next = patchItem(order, data.itemId, { shippedAt: now });
              next = { ...next, status: "delivering" };
              await appendMessage(order.threadId, {
                senderRole: "admin",
                senderName: adminName,
                kind: "shipping_update",
                body: { text: data.text ?? "تم شحن طلبك 🚚" },
              });
              break;
            }
            case "mark_delivered": {
              if (!data.itemId) return json({ error: "missing_fields" }, { status: 400 });
              next = patchItem(order, data.itemId, { deliveredAt: now });
              await appendMessage(order.threadId, {
                senderRole: "admin",
                senderName: adminName,
                kind: "shipping_update",
                body: { text: data.text ?? "تم تسليم طلبك ✅" },
              });
              break;
            }
            case "complete_order": {
              /*
                A digital order is not the admin's to finish by hand.

                This guard was here, and it was lost to a block comment that
                never closed: one opened above it to delete the old inline
                completion swallowed the guard along with it, and did not end
                until fifty lines later. Everything in between — including this
                — stopped being code, silently, while the file still read as
                though the check were there.

                `completeOrder` does not check delivery state, so nothing
                replaced it. Without it an admin pressing "complete" on an
                order whose OTPs have not all gone out closes it anyway, and
                the customer loses both the items still owed to them and the
                window in which they could have reported a bad one.
              */
              const delivery = await getDeliveryOrderState(order);
              if (delivery.progress.total > 0) {
                return json(
                  {
                    error:
                      "لا يمكن إكمال طلب رقمي يدويًا؛ أرسل OTP لكل العناصر ثم انتظر تأكيد العميل أو الإكمال التلقائي",
                  },
                  { status: 409 },
                );
              }

              /*
                One owner, and idempotent.

                The body that used to sit here wrote `completedAt: now` and
                posted both the completion card and the rating request every
                time it ran, so a double-click sent the customer the same two
                messages twice and moved the completion time. `completeOrder`
                returns the order untouched when it is already finished, and
                writes the status history itself.
              */
              const result = await completeOrder(order, {
                by: admin.id,
                role: "ADMIN",
                note: "تم تأكيد اكتمال الطلب من قبل الإدارة",
                message: data.text || "تم تسليم وإكمال الطلب بنجاح ✅",
                now,
              });
              next = result.order;

              if (result.changed) {
                const thread = await getThread(order.threadId);
                if (thread) await saveThread({ ...thread, status: "closed" });
              }
              break;
            }
            case "send_discount": {
              await appendMessage(order.threadId, {
                senderRole: "admin",
                senderName: adminName,
                kind: "discount_code",
                body: { code: data.code ?? "", text: data.text ?? "كود خصم لطلبك القادم 🎁" },
              });
              break;
            }
            default:
              return json({ error: "الإجراء المطلوب غير معروف" }, { status: 400 });
          }

          next = {
            ...next,
            events: [...(next.events || []), { type: data.action ?? "update", at: now }],
            updatedAt: now,
          };
          await saveOrder(next);
          if (data.action === "set_payment" && next.paymentStatus === "paid") {
            await ensureDigitalOrderQueueEntry(next);
          }

          // Notify customer via Telegram (Safe)
          try {
            const { notifyUserOrderStatus } = await import("@/lib/telegram-notifications.server");
            if (
              data.action === "set_status" ||
              data.action === "complete_order" ||
              data.action === "set_payment"
            ) {
              /*
                Every order status, so no raw English enum can leak.

                The map was missing `pending`, `awaiting_customer_confirmation`
                and `delivery_issue` — all real values of `OrderStatus` — and
                the `|| next.status` fallback printed the identifier itself
                into an Arabic message. It also carried `paid`, which is a
                payment status and not an order one, so that entry could never
                match anything.
              */
              const statusMap: Record<string, string> = {
                pending: "بانتظار المعالجة ⏳",
                processing: "قيد التجهيز ⏳",
                delivering: "جاري التسليم 🚀",
                awaiting_customer_confirmation: "بانتظار تأكيد استلامك ✅",
                delivery_issue: "هناك مشكلة في التسليم — نعمل عليها 🛠️",
                completed: "مكتمل بنجاح 🎉",
                cancelled: "ملغى ❌",
              };

              /*
                `set_payment` changes the PAYMENT status and leaves the order's
                own status untouched, so reporting `next.status` told the
                customer something unrelated to what just happened — a rejected
                receipt was answered with "قيد التجهيز ⏳", which affirmatively
                contradicts it.
              */
              const paymentMap: Record<string, string> = {
                paid: "تم تأكيد الدفع ✅",
                unpaid: "بانتظار الدفع ⏳",
                pending: "بانتظار مراجعة الدفع ⏳",
                rejected: "لم يتم قبول إثبات الدفع ❌",
                refunded: "تمت إعادة المبلغ ↩️",
              };

              const statusText =
                data.action === "set_payment"
                  ? (paymentMap[String(next.paymentStatus)] ?? "تم تحديث حالة الدفع")
                  : (statusMap[next.status] ?? "تم تحديث حالة طلبك");

              await notifyUserOrderStatus({
                userId: next.userId,
                order: next,
                statusText,
              });
            }
          } catch (err) {
            console.warn("Failed to notify user on order update", err);
          }

          return json({
            success: true,
            message: "تمت العملية بنجاح",
            order: redactOrder(next, ADMIN_VIEWER),
          });
        }),
    },
  },
});
