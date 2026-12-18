/**
 * Whether a linked Telegram chat still takes our messages.
 *
 * A member who linked Telegram and later blocked the bot — or deleted their
 * Telegram account — is linked for ever as far as `telegram_links` knows, and
 * every message to them is refused with a 403. Nothing recorded that: the
 * refusal was logged and dropped, the member was never sent to another
 * channel, and the site went on telling them Telegram was on.
 *
 * So the refusal is remembered, per chat, and forgotten the moment the chat
 * speaks to the bot again (which only an unblocked one can do).
 *
 * The table is made on first use, like `push_subscriptions`. Until it exists —
 * and whenever it cannot be read — a chat counts as reachable: sending and
 * being refused costs one request, not sending costs a customer their notice.
 */
import { d1First, d1Run, getD1 } from "./d1.server";

let tableReady = false;

export async function ensureTelegramReachTable(): Promise<void> {
  if (tableReady) return;
  await d1Run(`CREATE TABLE IF NOT EXISTS telegram_unreachable (
    chat_id TEXT PRIMARY KEY,
    reason TEXT,
    at TEXT NOT NULL
  )`);
  tableReady = true;
}

export interface TelegramRefusal {
  ok?: boolean;
  error_code?: number | undefined;
  description?: string | undefined;
}

/**
 * Does this refusal mean the person is gone, rather than that the message was
 * wrong or Telegram is busy?
 *
 * 403 is Telegram's answer for "bot was blocked by the user" and "user is
 * deactivated"; "chat not found" is a 400 and says the same of a chat that no
 * longer exists. Read from Telegram's own `error_code` only: an HTTP 403 from
 * anything in between says nothing about the member.
 */
export function chatIsGone(response: TelegramRefusal): boolean {
  if (response.ok) return false;
  const code = Number(response.error_code ?? 0);
  if (code === 403) return true;
  return code === 400 && /chat not found|user not found/i.test(response.description ?? "");
}

/** Only a person's chat: a group refusing us is a routing problem, not a member's. */
function isPrivateChat(chatId: string | number): boolean {
  const id = Number(chatId);
  return Number.isSafeInteger(id) && id > 0;
}

/** Never throws: it is bookkeeping after a send that already failed. */
export async function noteTelegramRefusal(
  chatId: string | number,
  response: TelegramRefusal,
): Promise<void> {
  if (!isPrivateChat(chatId) || !chatIsGone(response)) return;
  try {
    if (!getD1()) return;
    await ensureTelegramReachTable();
    await d1Run(
      `INSERT INTO telegram_unreachable (chat_id, reason, at) VALUES (?, ?, ?)
       ON CONFLICT(chat_id) DO UPDATE SET reason = excluded.reason, at = excluded.at`,
      String(chatId),
      String(response.description ?? "").slice(0, 120),
      new Date().toISOString(),
    );
  } catch (error) {
    console.warn("[telegram:reach_not_recorded]", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** The chat spoke to the bot: it is open again. Never throws. */
export async function noteTelegramHeard(chatId: string | number | undefined): Promise<void> {
  if (chatId === undefined || !isPrivateChat(chatId)) return;
  try {
    await d1Run(`DELETE FROM telegram_unreachable WHERE chat_id = ?`, String(chatId));
  } catch {
    /* No table yet: nobody is recorded as gone. */
  }
}

export async function telegramChatIsGone(chatId: string | number): Promise<boolean> {
  if (!getD1()) return false;
  try {
    return Boolean(
      await d1First<{ chat_id: string }>(
        `SELECT chat_id FROM telegram_unreachable WHERE chat_id = ?`,
        String(chatId),
      ),
    );
  } catch {
    return false;
  }
}
