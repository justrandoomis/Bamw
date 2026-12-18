CREATE TABLE IF NOT EXISTS delivery_guarantees (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  late_at TEXT,
  warned_at TEXT,
  notified_at TEXT,
  choice TEXT CHECK (choice IN ('cancel','keep')),
  refunded_iqd REAL,
  refund_tx_id TEXT,
  decided_at TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS delivery_guarantees_unsettled_idx
  ON delivery_guarantees (decided_at) WHERE decided_at IS NOT NULL AND settled_at IS NULL;
CREATE INDEX IF NOT EXISTS guarantee_payment_order ON wallet_transactions(order_id,user_id,created_at)
WHERE kind='payment' AND amount < 0;

-- Start coverage at migration time even before the first order list is opened.
INSERT OR IGNORE INTO store_kv(key,value,updated_at)
SELECT 'delivery_guarantee_periods',json_array(json_object('from',stamp,'to',NULL)),stamp
FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS stamp);
CREATE INDEX IF NOT EXISTS guarantee_legacy_refund ON wallet_transactions(user_id,order_id,reference_id)
WHERE kind IN ('refund','order_refund');
