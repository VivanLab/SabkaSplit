-- ss-v1.12.74: cashbook import opening-balance choice ko undo-safe banana.
-- Existing empty book me file/PDF opening set ho to purana opening yahan
-- save hota hai; undo par wahi wapas aata hai.
ALTER TABLE import_batches ADD COLUMN opening_before_paise INTEGER;
ALTER TABLE import_batches ADD COLUMN opening_after_paise INTEGER;
