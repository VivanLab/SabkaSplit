-- Per-list text chat + in-app unread notifications (local ss-v1.12.34).
-- Text only. Deleted messages keep a tombstone row with body erased.
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT,
  body TEXT NOT NULL CHECK (length(body) <= 1000),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  deleted_by TEXT REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_client_uuid
  ON chat_messages(client_uuid) WHERE client_uuid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_messages_list_created
  ON chat_messages(list_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_sender
  ON chat_messages(sender_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_reads (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_created_at INTEGER NOT NULL DEFAULT 0,
  last_read_message_id TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_reads_user ON chat_reads(user_id);
