-- Migration 0006: Track whether reviewer avatar was uploaded manually or resolved from tagged profile
ALTER TABLE reviews ADD COLUMN avatar_source TEXT NOT NULL DEFAULT '';
