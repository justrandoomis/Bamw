/**
 * Replying to a customer from Telegram.
 *
 * An admin reads a support card in the Chat topic and answers it the way anyone
 * answers a message in Telegram: by replying to it. That reply becomes a
 * message in the customer's conversation on the site, and appears there without
 * a refresh.
 *
 * The rule that makes this safe is the one that makes it useful: **a reply, and
 * nothing else.** `reply_to_message.message_id` is the only thing in an update
 * that says which customer is being answered. A message typed into the topic
 * without replying to anything has no addressee, so it goes nowhere at all —
 * not to a guess, not to the last customer, not to everyone. Admins talk to
 * each other in that topic and none of it should reach a customer.
 *
 * Three more rules:
 *
 *   - **Only an operator.** Being in the group is not authority; the sender's
 *     own Telegram id has to be an operator's.
 *   - **Only the bound group.** A reply in some other group the bot is in is
 *     not an instruction from this shop.
 *   - **Once.** Telegram retries an update whenever the webhook is slow to
 *     answer 200, which is exactly when the handler is slow because it is
 *     doing the work. The update id is claimed before the message is written
 *     — and released if the write fails, so the retry Telegram sends is not
 *     thrown away as a "duplicate" of a reply that never arrived.
 */

import { appendMessageOnce, getThread } from "./db.server";
import { d1First, d1Run } from "./d1.server";
import { isAdminGroupMessage, isAdminPrivateMessage } from "./telegram-admin.server";
import { boundGroupId } from "./telegram-bindings.server";
import { env } from "./env.server";

export interface SupportLink {
  telegramChatId: string;
  telegramMessageId: number;
  conversationId: string;
  userId: string;
  orderId?: string;
}

export type ReplyOutcome =
  | "posted"
  | "not_a_reply"
  | "not_an_admin"
  | "not_the_admin_group"
  | "unknown_message"
  | "empty"
  | "duplicate";

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

/** Remember which conversation a support card in the group is about. */
export async function rememberSupportLink(link: SupportLink): Promise<void> {
  await d1Run(
    `INSERT INTO telegram_support_links
       (telegram_chat_id, telegram_message_id, conversation_id, user_id, order_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(telegram_chat_id, telegram_message_id) DO UPDATE SET
       conversation_id = excluded.conversation_id,
       user_id = excluded.user_id,
       order_id = excluded.order_id`,
    link.telegramChatId,
    link.telegramMessageId,
    link.conversationId,
    link.userId,
    link.orderId ?? null,
    new Date().toISOString(),
  );
}

/** The conversation a group message belongs to, or null. */
export async function readSupportLink(
  chatId: string | number,
  messageId: number,
): Promise<SupportLink | null> {
  const row = await d1First<Record<string, unknown>>(
    `SELECT * FROM telegram_support_links
      WHERE telegram_chat_id = ? AND telegram_message_id = ? LIMIT 1`,
    String(chatId),
    messageId,
  );
  if (!row?.["conversation_id"]) return null;
  return {
    telegramChatId: text(row["telegram_chat_id"]),
    telegramMessageId: Number(row["telegram_message_id"]),
    conversationId: text(row["conversation_id"]),
    userId: text(row["user_id"]),
    ...(row["order_id"] ? { orderId: text(row["order_id"]) } : {}),
  };
}

/**
 * Claim an update id, returning false if it was already claimed.
 *
 * The INSERT is the claim: a primary key collision is another delivery of the
 * same update, and losing that race means someone else is already handling it.
 * Checking first and inserting after would leave a window wide enough for two
 * retries to both pass the check.
 */
export async function claimUpdate(updateId: unknown, kind: string): Promise<boolean> {
  const id = text(updateId).trim();
  /*
    No id, no protection — but also no reason to refuse the work. An update
    without one is not a retry of anything, because a retry is identified by
    the id it repeats.
  */
  if (!id) return true;
  try {
    await d1Run(
      "INSERT INTO telegram_processed_updates (update_id, kind, processed_at) VALUES (?, ?, ?)",
      id,
      kind,
      new Date().toISOString(),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Give a claimed update back, so Telegram's retry can do the work.
 *
 * The claim exists to stop two deliveries of one update both posting. A claim
 * kept after the post failed stops the *only* delivery that could still post
 * it: the admin's reply was lost, and every retry was refused as a duplicate.
 */
export async function releaseUpdate(updateId: unknown): Promise<void> {
  const id = text(updateId).trim();
  if (!id) return;
  try {
    await d1Run("DELETE FROM telegram_processed_updates WHERE update_id = ?", id);
  } catch (err) {
    console.warn("[telegram:release_claim_failed]", err);
  }
}

/** What the admin actually typed, with the caption of an attachment counted. */
export function replyText(message: unknown): string {
  const msg = message as { text?: unknown; caption?: unknown } | undefined;
  const body = text(msg?.text).trim() || text(msg?.caption).trim();
  return body;
}

/**
 * Handle a message in the admin group as a reply to a customer, if it is one.
 *
 * Every refusal is silent. The group is where admins talk to each other, and a
 * bot that answers "this was not a reply" to every remark is a bot somebody
 * removes.
 */
export async function handleAdminGroupReply(
  message: unknown,
  updateId?: unknown,
): Promise<ReplyOutcome> {
  const msg = message as
    | {
        chat?: { id?: unknown; type?: string };
        from?: { id?: unknown; is_bot?: boolean; first_name?: unknown };
        reply_to_message?: { message_id?: unknown };
        text?: unknown;
        caption?: unknown;
      }
    | undefined;

  const repliedTo = Number(msg?.reply_to_message?.message_id);
  if (!Number.isSafeInteger(repliedTo) || repliedTo <= 0) return "not_a_reply";

  const group = await boundGroupId();
  if (!group || String(msg?.chat?.id ?? "") !== group) return "not_the_admin_group";
  if (!isAdminGroupMessage(msg, group)) return "not_an_admin";

  const link = await readSupportLink(group, repliedTo);
  if (!link) return "unknown_message";

  return postAdminReply(msg, updateId, link);
}

/**
 * The same, for a reply in the operator's own private chat with the bot.
 *
 * Order cards now arrive there (telegram-admin-routing.server.ts), and the
 * owner answers a customer the way anyone answers a message: by replying to
 * it. The rules are the group's, translated: a reply and nothing else, only
 * from an operator in their own chat (`isAdminPrivateMessage`), only to a card
 * the shop recorded in that same chat, and once per update.
 */
export async function handleAdminPrivateReply(
  message: unknown,
  updateId?: unknown,
): Promise<ReplyOutcome> {
  const msg = message as
    | {
        chat?: { id?: unknown; type?: string };
        from?: { id?: unknown; is_bot?: boolean; first_name?: unknown };
        reply_to_message?: { message_id?: unknown };
      }
    | undefined;

  const repliedTo = Number(msg?.reply_to_message?.message_id);
  if (!Number.isSafeInteger(repliedTo) || repliedTo <= 0) return "not_a_reply";
  if (!isAdminPrivateMessage(msg)) return "not_an_admin";

  const link = await readSupportLink(String(msg?.chat?.id ?? ""), repliedTo);
  if (!link) return "unknown_message";

  return postAdminReply(msg, updateId, link);
}

/** Deliver an operator's reply into the customer's conversation. */
async function postAdminReply(
  message: unknown,
  updateId: unknown,
  link: SupportLink,
): Promise<ReplyOutcome> {
  const msg = message as { from?: { first_name?: unknown } } | undefined;
  const { attachmentOf } = await import("./telegram-attachments.server");
  const attachment = attachmentOf(msg);
  const body = replyText(msg);

  /* Text or a file. A reply that is neither has nothing to deliver. */
  if (!body && !attachment) return "empty";

  if (!(await claimUpdate(updateId, "support_reply"))) return "duplicate";

  try {
    return await deliverClaimedReply(msg, updateId, link, body, attachment);
  } catch (err) {
    await releaseUpdate(updateId);
    throw err;
  }
}

/** The work a claimed update does. Throws on a failed write, so the claim is released. */
async function deliverClaimedReply(
  msg: { from?: { first_name?: unknown } } | undefined,
  updateId: unknown,
  link: SupportLink,
  body: string,
  attachment: ReturnType<typeof import("./telegram-attachments.server").attachmentOf>,
): Promise<ReplyOutcome> {
  const { storeTelegramAttachment } = await import("./telegram-attachments.server");
  let imageUrl = "";
  if (attachment) {
    const stored = await storeTelegramAttachment({
      fileId: attachment.fileId,
      declaredSize: attachment.declaredSize,
      conversationId: link.conversationId,
      botToken: env("TELEGRAM_BOT_TOKEN") || "",
    });
    if (stored.ok && stored.url) {
      imageUrl = stored.url;
    } else {
      /*
        Logged, not surfaced. The admin is in Telegram and the customer is on
        the site; an error in either place would be a message from the shop
        about the shop's own plumbing. The text still goes through, which is
        the part the customer was waiting for.
      */
      console.warn("[telegram:attachment_refused]", {
        conversationId: link.conversationId,
        refusal: stored.refusal,
      });
      if (!body) return "empty";
    }
  }

  /*
    `appendMessage` broadcasts `message.created` through the realtime durable
    object itself, so the customer's open tab shows the reply without a reload.
    Broadcasting again here would deliver it twice.

    Keyed on the update id: if the claim was released after a failure further
    on and Telegram retries, the message already written is found, not written
    again.
  */
  const updateKey = text(updateId).trim();
  const { message, duplicate } = await appendMessageOnce(link.conversationId, {
    threadId: link.conversationId,
    senderRole: "admin",
    kind: imageUrl ? "image" : "text",
    ...(updateKey ? { clientMessageId: `tg:${updateKey}` } : {}),
    body: {
      ...(body ? { text: body } : {}),
      /*
        The shop's own path, never Telegram's. Telegram's file URL carries the
        bot token in it and expires, so putting one in a customer's
        conversation would leak the bot and then rot.
      */
      ...(imageUrl ? { imageUrl } : {}),
    },
    /*
      Who answered, for the inbox. The member never sees it: every member
      copy shows «فريق بنانا ستور» instead (`redactSenderForMember`).
    */
    senderName: text(msg?.from?.first_name) || "الإدارة",
  });

  /*
    And the conversation knows it was answered — the same rule as a reply
    from the inbox (`recordAdminReply`): off «بانتظاري», the preview and the
    clock moved, a bot thread now a person's. A reply sent from Telegram used
    to reach the customer while the inbox went on showing the thread as
    waiting, with yesterday's last message.

    The reply is written by now, so a failure here is logged and not thrown:
    releasing the claim would only make Telegram's retry find the message
    already there.
  */
  if (!duplicate) {
    try {
      const thread = await getThread(link.conversationId);
      if (thread) {
        const { recordAdminReply } = await import("./chat-queue.server");
        await recordAdminReply(thread, message);
      }
    } catch (err) {
      console.warn("[telegram:support_reply_thread_update_failed]", {
        conversationId: link.conversationId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return "posted";
}
