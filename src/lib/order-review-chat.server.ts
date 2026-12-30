import { d1All, d1First, d1Run, getD1 } from "./d1.server";
import { appendMessage } from "./db.server";
import type { ReviewReward } from "./review-reward.server";
import type { Thread } from "./types";

interface ReviewUpdate {
  userId: string;
  orderId: string;
  groupId: string;
  status: "awaiting_admin" | "approved" | "rejected";
  now: string;
  reward?: ReviewReward | null;
  weeklyLimitReached?: boolean;
  rejectionReason?: string;
}

function reviewText(update: ReviewUpdate): string {
  if (update.status === "awaiting_admin")
    return "تم إرسال تقييم جميع منتجات الطلب بانتظار موافقة الإدارة.";
  if (update.status === "rejected") {
    return `لم يُقبل تقييمك. السبب هو ${update.rejectionReason}. عدّل التقييم وأعد إرساله من هنا.`;
  }
  if (update.weeklyLimitReached) {
    return "شكراً لتقييمك! تم نشره. استلمت كود الخصم لهذا الأسبوع، ننتظرك الأسبوع القادم مع طلب جديد.";
  }
  return update.reward
    ? "شكراً لتقييمك! تم نشره، وهديتنا لك كود خصم ١٬٠٠٠ د.ع صالح لمرة واحدة لمدة ٧ أيام."
    : "شكراً لتقييمك! تم نشره على جميع منتجات الطلب.";
}

/** Never take a thread id from the client or send private proof in a chat preview. */
export async function sendReviewUpdate(update: ReviewUpdate): Promise<void> {
  const { orderId, userId, groupId, status, now } = update;
  try {
    const linked = await d1First<{ id: string }>(
      `SELECT t.id FROM threads t JOIN orders o ON o.id = t.order_id AND o.user_id = t.user_id
       WHERE t.order_id = ? AND t.user_id = ?
       ORDER BY (t.id = json_extract(o.doc, '$.threadId')) DESC, t.last_message_at DESC LIMIT 1`,
      orderId,
      userId,
    );
    if (!linked?.id) throw new Error("ORDER_THREAD_NOT_FOUND");
    const text = reviewText(update);
    const pending = status === "awaiting_admin";
    await appendMessage(linked.id, {
      senderRole: pending ? "user" : "system",
      kind: "review_submitted",
      clientMessageId: `review-${groupId}-${status}`,
      createdAt: now,
      body: {
        type: "review_submitted",
        orderId,
        groupId,
        status,
        text,
        reward: update.reward ?? null,
        weeklyLimitReached: Boolean(update.weeklyLimitReached),
        rejectionReason: update.rejectionReason ?? null,
      },
    });
    // Leave closed orders closed and avoid overwriting concurrent queue/read state.
    await d1Run(
      `UPDATE threads SET last_message_at = ?,
         doc = json_set(doc, '$.lastMessageAt', ?, '$.lastMessagePreview', ?)
       WHERE id = ? AND order_id = ? AND user_id = ? AND last_message_at <= ?`,
      now,
      now,
      text,
      linked.id,
      orderId,
      userId,
      now,
    );
  } catch (error) {
    // Both chat cards can recover their state (including a code) via the
    // order-specific reads even if broadcasting or writing the message failed.
    console.warn("[review:chat_failed]", { orderId, error });
  }
}

/** Include pending reviews even on older, closed chats outside the normal inbox window. */
export async function pendingReviewThreads(): Promise<Thread[]> {
  if (!getD1()) return [];
  const { ensureReviewsSchema } = await import("./reviews.server");
  await ensureReviewsSchema();
  const rows = await d1All<{ doc: string }>(
    `SELECT t.doc FROM (
       SELECT DISTINCT order_id, user_id FROM product_reviews
       WHERE status = 'awaiting_admin' AND review_group_id IS NOT NULL
     ) pending JOIN threads t
       ON t.order_id = pending.order_id AND t.user_id = pending.user_id
     WHERE json_valid(t.doc)`,
  );
  return rows.map(({ doc }) => JSON.parse(doc) as Thread);
}
