-- Optional WhatsApp mobile number for settlement reminders.
-- Stored normalized as +<country code><number>; visible only to shared-list members.
ALTER TABLE users ADD COLUMN mobile_number TEXT;
