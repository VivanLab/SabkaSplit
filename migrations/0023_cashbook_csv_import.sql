-- Cashbook CSV import (ss-v1.12.71 local, NO DEPLOY yet).
-- import_batches ab split + cashbook dono ke liye hai. kind purane batches
-- ko 'split' rakhta hai; status bade cashbook import ko chunked/resumable
-- banata hai ('importing' partial state undo/resume dono ke liye safe hai).
ALTER TABLE import_batches ADD COLUMN kind TEXT NOT NULL DEFAULT 'split';
ALTER TABLE import_batches ADD COLUMN status TEXT NOT NULL DEFAULT 'complete';
CREATE INDEX IF NOT EXISTS idx_import_batches_kind_user
  ON import_batches(kind, user_id, created_at DESC);

ALTER TABLE cash_entries ADD COLUMN import_batch_id TEXT
  REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE cash_entries ADD COLUMN import_row_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_entries_import_row
  ON cash_entries(list_id, import_row_hash) WHERE import_row_hash IS NOT NULL;
