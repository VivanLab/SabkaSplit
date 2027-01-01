-- ss-v1.12.80 local: import Complete (finalize) — entries check karne ke
-- baad user Undo/recent row hamesha ke liye hata sakta hai. Batch row
-- aur row hashes rehte hain, isliye wahi file dobara import nahi hogi.
ALTER TABLE import_batches ADD COLUMN completed_at INTEGER;
ALTER TABLE import_batches ADD COLUMN completed_by_id TEXT REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_import_batches_completed
  ON import_batches(completed_at);
