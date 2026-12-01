-- Migration 0003: Relational Credentials, Archive Ingestion & 3-Profile AI Workflow

CREATE TABLE IF NOT EXISTS credential_import_batches (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL DEFAULT 'single',
  source_filename TEXT NOT NULL DEFAULT '',
  total_files INTEGER NOT NULL DEFAULT 0,
  accepted_files INTEGER NOT NULL DEFAULT 0,
  duplicate_files INTEGER NOT NULL DEFAULT 0,
  ignored_files INTEGER NOT NULL DEFAULT 0,
  failed_files INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credential_documents (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL DEFAULT '',
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  page_count INTEGER NOT NULL DEFAULT 0,
  extracted_text TEXT NOT NULL DEFAULT '',
  extraction_method TEXT NOT NULL DEFAULT 'none',
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  extraction_error TEXT NOT NULL DEFAULT '',
  is_duplicate INTEGER NOT NULL DEFAULT 0,
  duplicate_of_document_id TEXT NOT NULL DEFAULT '',
  duplicate_reason TEXT NOT NULL DEFAULT 'none',
  batch_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cred_docs_sha256
  ON credential_documents (sha256);

CREATE INDEX IF NOT EXISTS idx_cred_docs_batch
  ON credential_documents (batch_id, created_at DESC);

CREATE TABLE IF NOT EXISTS credentials (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  official_title TEXT NOT NULL,
  public_title TEXT NOT NULL DEFAULT '',
  issuing_organization TEXT NOT NULL DEFAULT '',
  issuer_url TEXT NOT NULL DEFAULT '',
  credential_type TEXT NOT NULL DEFAULT 'course_completion',
  category TEXT NOT NULL DEFAULT '',
  subject_area TEXT NOT NULL DEFAULT '',
  programme_name TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL DEFAULT '',
  completion_date TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL DEFAULT '',
  date_precision TEXT NOT NULL DEFAULT 'unknown',
  certificate_number TEXT NOT NULL DEFAULT '',
  credential_id TEXT NOT NULL DEFAULT '',
  verification_url TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  verification_notes TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  full_description TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  learning_outcomes_json TEXT NOT NULL DEFAULT '[]',
  skills_json TEXT NOT NULL DEFAULT '[]',
  technologies_json TEXT NOT NULL DEFAULT '[]',
  professional_relevance TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  related_project_ids_json TEXT NOT NULL DEFAULT '[]',
  document_id TEXT NOT NULL DEFAULT '',
  preview_image_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  document_visibility TEXT NOT NULL DEFAULT 'private',
  selected_profile TEXT NOT NULL DEFAULT 'manual',
  publication_status TEXT NOT NULL DEFAULT 'draft',
  is_visible INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  social_description TEXT NOT NULL DEFAULT '',
  legacy_shape TEXT NOT NULL DEFAULT 'auto',
  legacy_attach_label TEXT NOT NULL DEFAULT '',
  deleted_at TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_credentials_pub_vis_del
  ON credentials (publication_status, is_visible, deleted_at, display_order);

CREATE INDEX IF NOT EXISTS idx_credentials_type_cat
  ON credentials (credential_type, category);

CREATE TABLE IF NOT EXISTS credential_ai_profiles (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  profile_json TEXT NOT NULL DEFAULT '{}',
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT 'v1',
  token_usage_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  error_message TEXT NOT NULL DEFAULT '',
  generated_at TEXT NOT NULL,
  UNIQUE (credential_id, profile_key),
  FOREIGN KEY (credential_id) REFERENCES credentials(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cred_ai_profiles_cred
  ON credential_ai_profiles (credential_id, profile_key);

CREATE TABLE IF NOT EXISTS credential_revisions (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  FOREIGN KEY (credential_id) REFERENCES credentials(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cred_revisions_cred
  ON credential_revisions (credential_id, created_at DESC);
