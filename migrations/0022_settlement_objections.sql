-- Settlement objections (ss-v1.12.67 LOCAL, NO DEPLOY yet).
-- New flow: any list member marks a payment settled immediately; any other
-- member can raise an objection, which reopens the disputed amount in
-- balances until it is withdrawn, accepted/reopened, or corrected.
-- Deploy order for a future release: backup D1 first, apply this migration,
-- then deploy the Worker/assets. Old pending-confirmation rows auto-settle
-- here and gain an Activity conversion row; objection rights then apply.
-- The settlements table is rebuilt only to widen the status CHECK and add
-- audit columns. IDs, amounts, import batch/row hashes and timestamps are
-- preserved exactly.

CREATE TABLE settlements_new (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES users(id),
  to_id TEXT NOT NULL REFERENCES users(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL CHECK (status IN ('paid','confirmed','disputed','cancelled','rejected')),
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  import_row_hash TEXT,
  marked_by_id TEXT REFERENCES users(id),
  client_uuid TEXT,
  settled_at INTEGER,
  replaces_settlement_id TEXT REFERENCES settlements_new(id),
  cancelled_at INTEGER,
  cancelled_by_id TEXT REFERENCES users(id),
  cancellation_reason TEXT CHECK (
    cancellation_reason IS NULL OR cancellation_reason IN
      ('accepted_objection','corrected','legacy_not_received')),
  updated_at INTEGER NOT NULL DEFAULT 0
);

INSERT INTO settlements_new (
  id, list_id, from_id, to_id, amount_paise, status, created_at,
  confirmed_at, import_batch_id, import_row_hash, marked_by_id,
  client_uuid, settled_at, replaces_settlement_id, cancelled_at,
  cancelled_by_id, cancellation_reason, updated_at)
SELECT
  s.id, s.list_id, s.from_id, s.to_id, s.amount_paise, s.status,
  s.created_at, s.confirmed_at, s.import_batch_id, s.import_row_hash,
  CASE
    WHEN s.import_batch_id IS NOT NULL THEN
      (SELECT b.user_id FROM import_batches b WHERE b.id = s.import_batch_id)
    ELSE s.from_id
  END,
  NULL,
  CASE WHEN s.status = 'confirmed' THEN COALESCE(s.confirmed_at, s.created_at) END,
  NULL,
  CASE WHEN s.status = 'rejected' THEN COALESCE(s.confirmed_at, s.created_at) END,
  CASE WHEN s.status = 'rejected' THEN s.to_id END,
  CASE WHEN s.status = 'rejected' THEN 'legacy_not_received' END,
  COALESCE(s.confirmed_at, s.created_at)
FROM settlements s;

DROP TABLE settlements;
ALTER TABLE settlements_new RENAME TO settlements;

CREATE INDEX idx_settlements_list ON settlements(list_id);
CREATE INDEX idx_settlements_list_status ON settlements(list_id, status, created_at DESC);
CREATE UNIQUE INDEX idx_settlements_import_row
  ON settlements(list_id, import_row_hash) WHERE import_row_hash IS NOT NULL;
CREATE UNIQUE INDEX idx_settlements_client_uuid
  ON settlements(client_uuid) WHERE client_uuid IS NOT NULL;

CREATE TABLE settlement_objections (
  id TEXT PRIMARY KEY,
  settlement_id TEXT NOT NULL REFERENCES settlements(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  objector_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK (reason IN
    ('payment_not_received','wrong_amount','wrong_person','other')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN
    ('active','withdrawn','resolved_accepted','resolved_corrected')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  withdrawn_at INTEGER,
  resolved_at INTEGER,
  resolved_by_id TEXT REFERENCES users(id)
);
CREATE INDEX idx_settlement_objections_settlement
  ON settlement_objections(settlement_id, status, created_at DESC);
CREATE INDEX idx_settlement_objections_list
  ON settlement_objections(list_id, status, created_at DESC);
CREATE UNIQUE INDEX idx_settlement_objections_one_active
  ON settlement_objections(settlement_id, objector_id) WHERE status = 'active';

-- Activity rows can now point at the exact settlement/objection, so tapping
-- a settlement activity opens its detail instead of guessing from text.
ALTER TABLE history ADD COLUMN settlement_id TEXT;
ALTER TABLE history ADD COLUMN objection_id TEXT;
CREATE INDEX idx_history_settlement ON history(settlement_id, created_at DESC);

-- Convert legacy pending confirmations. The deterministic history id and
-- the status='paid' guard make this conversion safe to reason about and
-- prevent duplicate conversion rows if the statements are inspected/replayed
-- before the status update. Marked-by is the payer for legacy rows (the old
-- flow only allowed the payer to mark), except imported rows use importer.
INSERT OR IGNORE INTO history (
  id, list_id, actor_id, action, summary, created_at, settlement_id, objection_id)
SELECT
  'migration-0022-' || s.id,
  s.list_id,
  COALESCE(s.marked_by_id, s.from_id),
  'settlement_auto_settled',
  COALESCE(marker.name, payer.name) || ' marked ' || payer.name || ' → ' ||
    receiver.name || ' ₹' || printf('%.2f', s.amount_paise / 100.0) ||
    ' as settled automatically',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  s.id,
  NULL
FROM settlements s
JOIN users payer ON payer.id = s.from_id
JOIN users receiver ON receiver.id = s.to_id
LEFT JOIN users marker ON marker.id = s.marked_by_id
WHERE s.status = 'paid';

UPDATE settlements
SET status = 'confirmed',
    confirmed_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000,
    settled_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000,
    updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE status = 'paid';
