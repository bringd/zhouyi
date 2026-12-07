-- 0004: record identity clientKey (plan 1.2).
-- Add-only: never DROP COLUMN (plan 0.5).
-- SQLite treats NULLs as distinct inside a UNIQUE index, so legacy rows
-- without a key never conflict with each other or with new rows.
ALTER TABLE records ADD COLUMN client_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_records_user_client_key
  ON records(user_id, client_key);
