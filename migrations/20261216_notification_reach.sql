-- Which Telegram chats refuse us, and two indexes for finding out cheaply who a
-- notification can reach.
--
-- `telegram_unreachable` holds a chat whose owner blocked the bot (or deleted
-- their Telegram), so their notices go to the browser instead and the site
-- stops calling Telegram «on». src/lib/telegram-reach.server.ts creates the
-- same table itself on first use, and treats everybody as reachable until it
-- exists, so applying this file late — or never — is safe.
CREATE TABLE IF NOT EXISTS telegram_unreachable (
  chat_id TEXT PRIMARY KEY,
  reason TEXT,
  at TEXT NOT NULL
);

-- `getUserTelegramChatId` falls back to the member's phone when no link is
-- filed under their id — which is every member who never linked Telegram, on
-- every notice. Without this that fallback reads the whole table.
CREATE INDEX IF NOT EXISTS telegram_links_phone_idx
  ON telegram_links (telegram_phone);
