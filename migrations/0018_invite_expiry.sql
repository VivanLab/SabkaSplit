-- Invite links expire 72 hours after creation/rotation. Existing links get
-- a fresh 72-hour window from this migration so a deploy does not break a
-- link that was shared just before it.
ALTER TABLE lists ADD COLUMN invite_expires_at INTEGER;
UPDATE lists
SET invite_expires_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 259200000
WHERE invite_expires_at IS NULL;
