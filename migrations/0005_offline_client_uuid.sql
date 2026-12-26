-- Offline entries: client-generated idempotency key. Same UUID resubmitted
-- after reconnect returns the existing entry instead of duplicating it.
ALTER TABLE entries ADD COLUMN client_uuid TEXT;
CREATE UNIQUE INDEX idx_entries_client_uuid ON entries(client_uuid) WHERE client_uuid IS NOT NULL;
