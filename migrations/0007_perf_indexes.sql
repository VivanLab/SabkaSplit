-- v1.11.8 performance indexes (additive only, no data change).
CREATE INDEX IF NOT EXISTS idx_list_members_user ON list_members(user_id, list_id);
CREATE INDEX IF NOT EXISTS idx_entry_splits_member ON entry_splits(member_id, entry_id);
CREATE INDEX IF NOT EXISTS idx_entries_payer ON entries(payer_id, list_id);
CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC);
