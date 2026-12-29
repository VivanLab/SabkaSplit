-- SabkaSplit Cashbook (ss-v1.12.44 local, NO DEPLOY yet).
-- Cash book ek hidden list kind hai: members/invite/list-chat existing
-- system se chalte hain, par split home/balances me cash book kabhi nahi
-- aata. Cash entries alag table me hain taaki split maths untouched rahe.
ALTER TABLE lists ADD COLUMN kind TEXT NOT NULL DEFAULT 'split';
ALTER TABLE lists ADD COLUMN opening_balance_paise INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_lists_kind ON lists(kind);

CREATE TABLE IF NOT EXISTS cash_entries (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('in','out')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  mode TEXT NOT NULL DEFAULT 'cash' CHECK (mode IN ('cash','online')),
  note TEXT NOT NULL DEFAULT '',
  entry_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_cash_entries_list ON cash_entries(list_id, entry_date DESC, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_entries_client_uuid
  ON cash_entries(client_uuid) WHERE client_uuid IS NOT NULL;

CREATE TABLE IF NOT EXISTS cash_entry_photos (
  entry_id TEXT PRIMARY KEY REFERENCES cash_entries(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  data BLOB NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cash_entry_photos_list ON cash_entry_photos(list_id);
