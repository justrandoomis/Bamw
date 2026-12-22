CREATE TABLE IF NOT EXISTS order_preparation_starts (order_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, staff_id TEXT NOT NULL);
INSERT OR IGNORE INTO store_kv(key,value,updated_at) SELECT 'preparation_clock_from',stamp,stamp FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS stamp);
