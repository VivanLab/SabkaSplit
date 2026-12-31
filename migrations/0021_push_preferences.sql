-- Push notification master preference (ss-v1.12.66 local, NO DEPLOY yet).
-- Default ON for every existing and future account. Individual list/DM
-- choices reuse chat_mutes/dm_mutes (the existing Safe Chat mute), so there
-- is one system only: no mute row = ON, muted row = explicit OFF.
ALTER TABLE users ADD COLUMN push_notifications_enabled INTEGER NOT NULL DEFAULT 1;
