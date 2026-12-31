-- CSV import (ss-v1.12.66 local, NO DEPLOY yet).
-- One batch row per confirmed import. Entries/settlements keep the batch id
-- and a stable row hash so the same file/row cannot be saved twice into the
-- same list, and a whole import can be undone while it is still untouched.
CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  file_name TEXT NOT NULL DEFAULT '',
  file_hash TEXT NOT NULL,
  source_format TEXT NOT NULL DEFAULT 'Generic CSV',
  row_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  undone_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_import_batches_active_file
  ON import_batches(list_id, file_hash) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_import_batches_user
  ON import_batches(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_batches_list
  ON import_batches(list_id, created_at DESC);

ALTER TABLE entries ADD COLUMN import_batch_id TEXT
  REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE entries ADD COLUMN import_row_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_import_row
  ON entries(list_id, import_row_hash) WHERE import_row_hash IS NOT NULL;

ALTER TABLE settlements ADD COLUMN import_batch_id TEXT
  REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE settlements ADD COLUMN import_row_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_settlements_import_row
  ON settlements(list_id, import_row_hash) WHERE import_row_hash IS NOT NULL;
