-- Travel Khata D1 schema v1. Money = integer paise everywhere.
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,           -- stored lowercased
  password_hash TEXT NOT NULL,          -- pbkdf2$iterations$salt_b64$hash_b64
  recovery_hash TEXT NOT NULL,          -- hash of one-time recovery code (rotated on use)
  upi_id TEXT,
  created_at INTEGER NOT NULL           -- epoch ms
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 of the cookie token; raw token never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- Rate limiting / throttling (login attempts, signup abuse). Free-tier friendly.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,                 -- e.g. login:<ip>:<email>, signup:<ip>
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL         -- epoch ms
);

CREATE TABLE lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id),
  invite_token TEXT NOT NULL UNIQUE,    -- join link token; rotatable
  created_at INTEGER NOT NULL
);

CREATE TABLE list_members (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',  -- owner | member
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  description TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  category TEXT NOT NULL DEFAULT 'other',
  payer_id TEXT NOT NULL REFERENCES users(id),
  entry_date TEXT NOT NULL,             -- YYYY-MM-DD
  split_type TEXT NOT NULL CHECK (split_type IN ('equal','shares','exact','percent')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER                    -- soft delete; history keeps the record
);
CREATE INDEX idx_entries_list ON entries(list_id, entry_date DESC);

CREATE TABLE entry_splits (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES users(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  shares REAL,                          -- input echo for edit screen (shares/percent mode)
  PRIMARY KEY (entry_id, member_id)
);

-- UPI settlement flow: payer marks Paid -> receiver confirms -> counts in balance.
CREATE TABLE settlements (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES users(id),
  to_id TEXT NOT NULL REFERENCES users(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL CHECK (status IN ('paid','confirmed','rejected')),
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
CREATE INDEX idx_settlements_list ON settlements(list_id);

CREATE TABLE history (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,                 -- entry_create|entry_update|entry_delete|settlement_paid|settlement_confirm|settlement_reject|member_join|list_create
  summary TEXT NOT NULL,                -- human-readable, Hinglish
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_history_list ON history(list_id, created_at DESC);
