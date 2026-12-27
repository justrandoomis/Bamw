import { appendMessageOnce, d1Batch, getStoreSettings, getThread } from "./db.server";
import { d1First } from "./d1.server";
import { resolveUsdIqdRate } from "./exchange-rate";
import { walletAmountIqd, walletAmountText, type StaffAdjustment } from "./wallet-money";

/** Called only after requireAdmin. A chat credit must go to that thread's member. */
export async function applyStaffAdjustment(
  data: StaffAdjustment,
  admin: { id: string; name?: string },
) {
  if (
    !data.userId ||
    typeof data.operationId !== "string" ||
    !/^[a-zA-Z0-9_-]{16,80}$/.test(data.operationId) ||
    (data.threadId != null && (!data.threadId || data.amount <= 0))
  )
    return { error: "invalid_adjustment" } as const;

  const rate = data.currency === "USD" ? resolveUsdIqdRate(await getStoreSettings()) : 1;
  const iqd = walletAmountIqd(data.amount, data.currency, rate);
  if (!iqd) return { error: "invalid_amount" } as const;
  if (data.expectedIqd !== iqd) return { error: "rate_changed" } as const;
  if (data.threadId) {
    const thread = await getThread(data.threadId);
    if (!thread || thread.userId !== data.userId || thread.status !== "open") {
      return { error: "wrong_thread" } as const;
    }
  }

  const id = `wtx_staff_${admin.id}_${data.operationId}`;
  const referenceId = `${id}:${data.threadId ?? "manual"}`;
  const amountText = walletAmountText(Math.abs(data.amount), data.currency, Math.abs(iqd));
  const label = data.threadId ? "تعبئة من المحادثة" : iqd > 0 ? "إضافة إدارية" : "خصم إداري";
  const note = typeof data.description === "string" ? data.description.trim().slice(0, 300) : "";
  const description = [label, amountText, note].filter(Boolean).join(" · ");
  // Insert the ledger row and update only on a fresh insert, in the same D1 transaction.
  // The same operation ID can be retried after a timeout without a second credit.
  const result = await d1Batch(
    [
      {
        sql: `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, created_at, reference_type, reference_id)
            SELECT ?, u.id, 'admin_adjustment', ?, ?, '', ?, 'staff_adjustment', ?
            FROM users u LEFT JOIN threads t ON t.id = ? AND t.user_id = u.id
            WHERE u.id = ? AND COALESCE(u.wallet_balance, 0) + ? >= 0
              AND (? IS NULL OR t.id IS NOT NULL)
            ON CONFLICT(id) DO NOTHING`,
        params: [
          id,
          iqd,
          description,
          new Date().toISOString(),
          referenceId,
          data.threadId ?? null,
          data.userId,
          iqd,
          data.threadId ?? null,
        ],
      },
      {
        sql: "UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + ? WHERE id = ? AND changes() = 1",
        params: [iqd, data.userId],
      },
    ],
    { atomic: true },
  );
  const duplicate = Number(result[0]?.meta?.changes) !== 1;
  if (duplicate) {
    const prior = await d1First<{
      user_id: string;
      amount: number;
      description: string;
      reference_id: string;
    }>(
      "SELECT user_id, amount, description, reference_id FROM wallet_transactions WHERE id = ?",
      id,
    );
    if (!prior) return { error: iqd < 0 ? "insufficient_balance" : "user_not_found" } as const;
    if (
      prior.user_id !== data.userId ||
      prior.amount !== iqd ||
      prior.description !== description ||
      prior.reference_id !== referenceId
    )
      return { error: "operation_mismatch" } as const;
  }
  let noticeSent = false;
  if (data.threadId) {
    try {
      await appendMessageOnce(data.threadId, {
        senderRole: "admin",
        senderName: admin.name || "الإدارة",
        kind: "text",
        clientMessageId: id,
        body: { text: `تمت إضافة ${amountText} إلى محفظتك.`, walletCreditIqd: iqd },
      });
      noticeSent = true;
    } catch {
      // The ledger has committed. Never ask the operator to repeat a successful credit.
      console.warn("[wallet:chat_notice_failed]", id);
    }
  }
  const user = await d1First<{ wallet_balance: number }>(
    "SELECT wallet_balance FROM users WHERE id = ?",
    data.userId,
  ).catch(() => null);
  return {
    success: true,
    duplicate,
    noticeSent,
    adjustedIqd: iqd,
    balance: user?.wallet_balance,
  } as const;
}
