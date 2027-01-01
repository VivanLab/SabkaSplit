-- Full app lock (local ss-v1.12.81): optional 4-digit PIN for the whole
-- app, independent of the Safe Chat PIN. PBKDF2 hash only. NULL = off.
-- Clients only see app_lock true/false; hash never returned by API.
ALTER TABLE users ADD COLUMN app_pin_hash TEXT;
