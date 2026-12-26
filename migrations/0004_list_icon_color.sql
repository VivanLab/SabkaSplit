-- List icon (emoji) + colour chosen in the New list sheet.
-- Nullable: old lists fall back to the default icon/colour in the UI.
ALTER TABLE lists ADD COLUMN icon TEXT;
ALTER TABLE lists ADD COLUMN color TEXT;
