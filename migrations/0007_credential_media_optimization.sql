-- Migration 0007: Credential Media Compression Metadata & Dual-Tier Progressive Visuals

ALTER TABLE credential_documents ADD COLUMN original_byte_size INTEGER NOT NULL DEFAULT 0;
ALTER TABLE credential_documents ADD COLUMN original_sha256 TEXT NOT NULL DEFAULT '';
ALTER TABLE credential_documents ADD COLUMN preview_image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE credential_documents ADD COLUMN thumbnail_url TEXT NOT NULL DEFAULT '';
ALTER TABLE credential_documents ADD COLUMN is_compressed INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_cred_docs_orig_sha256
  ON credential_documents (original_sha256);
