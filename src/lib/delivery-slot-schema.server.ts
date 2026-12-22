// Shared by fulfillment and the order page, which may be opened before staff preparation.
export const DELIVERY_SLOT_TABLE = `CREATE TABLE IF NOT EXISTS order_delivery_items (
    id TEXT PRIMARY KEY, order_id TEXT NOT NULL, order_item_id TEXT, product_id TEXT,
    slot_number INTEGER, kind TEXT NOT NULL DEFAULT 'account',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (
      status IN ('draft','needs_mapping','ready','sent','proof_received','otp_sent','completed')
    ),
    username TEXT, password_enc TEXT, detected_game TEXT, match_confidence REAL,
    source_fingerprint TEXT, sent_at TEXT, proof_received_at TEXT, proof_url TEXT,
    otp_sent_at TEXT, completed_at TEXT, revision INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`;
