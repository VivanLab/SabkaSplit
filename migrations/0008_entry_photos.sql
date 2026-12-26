-- SabkaSplit v1.12 (LOCAL ONLY until deploy approval): receipt photos.
-- Phone compresses to <=30KB (AVIF, WebP/JPEG fallback) before upload;
-- bytes stored as BLOB in D1 (R2 not enabled). 30KB/photo ->
-- 500MB free D1 database holds ~16,000 photos before other data.
CREATE TABLE IF NOT EXISTS entry_photos (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  mime TEXT NOT NULL CHECK (mime IN ('image/avif', 'image/webp', 'image/jpeg')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 30720),
  width INTEGER,
  height INTEGER,
  data BLOB NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entry_photos_list ON entry_photos(list_id);
