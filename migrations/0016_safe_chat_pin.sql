-- Safe Chat PIN lock (local ss-v1.12.44): optional 4-digit PIN, PBKDF2 hash
-- only (same format as password_hash). NULL = lock off. Never returned by API;
-- clients only see safe_chat_lock true/false.
ALTER TABLE users ADD COLUMN safe_chat_pin_hash TEXT;
