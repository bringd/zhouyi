-- Community post soft delete (plan section 1.1 / work order P0-1).
-- Additive only: no data is removed, and the column must never be
-- dropped, so a code rollback leaves withdrawn posts hidden.
ALTER TABLE shared_posts
  ADD COLUMN deleted_at TEXT NULL;
