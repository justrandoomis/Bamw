-- Two indexes on what a conversation's stored document says, so the chat's
-- frequent reads stop scanning every thread the shop has ever had.
--
-- `status` and `chatType` live inside `threads.doc` (JSON), not in columns. The
-- every-minute sweep, the queue position a customer sees, and the admin inbox
-- (polled every eight seconds while it is open) all ask for the OPEN threads;
-- the half-hourly cleanup asks for the assistant's own (AUTOMATED_SUPPORT)
-- threads. Each of those was a full table scan, and D1 bills rows read.
--
-- Indexes on EXPRESSIONS, not generated columns, on purpose: SQLite uses an
-- index on an expression whenever a query spells that same expression, so the
-- code that reads these (`listOpenThreads` / `THREAD_STATUS_EXPR` in
-- src/lib/db.server.ts, `processExpiredBotThreads` in
-- src/lib/scheduled-jobs.server.ts) is identical before and after this file is
-- applied — before, it scans as it always did; after, it seeks. No column is
-- added and nothing writes differently, so applying it late, or never, is safe.
--
-- The `json_valid` guard is part of the expression for the reason the queries
-- carry it: `json_extract` raises on a malformed document, and one unreadable
-- row must not fail the index build or every later write to the table. A
-- malformed row indexes as NULL and is never selected — as before.
--
-- If either expression in the code changes, change it here too, or the index
-- silently stops being used (the query still answers correctly, only slower).
CREATE INDEX IF NOT EXISTS threads_status_expr_idx
  ON threads ((CASE WHEN json_valid(doc) THEN json_extract(doc, '$.status') END));

CREATE INDEX IF NOT EXISTS threads_kind_expr_idx
  ON threads ((CASE WHEN json_valid(doc) THEN json_extract(doc, '$.chatType') END), last_message_at);
