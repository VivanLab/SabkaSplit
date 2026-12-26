-- Inactive-account cleanup (tk-v1.12.8 queued, NOT applied live yet).
-- Existing accounts get the migration time as last_active_at on purpose:
-- activity before this column existed was not tracked, so nobody may be
-- deleted based on an old created_at alone. The 2-year clock for existing
-- users starts when this migration is applied; new activity updates it.
ALTER TABLE users ADD COLUMN last_active_at INTEGER;
UPDATE users SET last_active_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
 WHERE last_active_at IS NULL;
CREATE INDEX idx_users_last_active ON users(last_active_at);
