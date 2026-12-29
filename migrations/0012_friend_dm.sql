-- Friend 1-on-1 DM + blocks (ss-v1.12.36). Accepted friends only.
CREATE TABLE IF NOT EXISTS dm_messages (
  id TEXT PRIMARY KEY,
  user_a TEXT NOT NULL REFERENCES users(id),
  user_b TEXT NOT NULL REFERENCES users(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT,
  body TEXT NOT NULL CHECK (length(body) <= 1000),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  deleted_by TEXT REFERENCES users(id),
  CHECK (user_a < user_b)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_messages_client_uuid ON dm_messages(client_uuid) WHERE client_uuid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dm_messages_pair_created ON dm_messages(user_a, user_b, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS dm_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_created_at INTEGER NOT NULL DEFAULT 0,
  last_read_message_id TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
