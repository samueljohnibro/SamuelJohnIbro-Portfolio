-- Migration: Experience Management System (Relational D1 Schema)
-- Tables: experiences, experience_breaks, experience_projects, experience_revisions

CREATE TABLE IF NOT EXISTS experiences (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  organization_logo_url TEXT NOT NULL DEFAULT '',
  organization_url TEXT NOT NULL DEFAULT '',
  engagement_type TEXT NOT NULL DEFAULT 'employment_full_time',
  engagement_label TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL DEFAULT 'past',
  location TEXT NOT NULL DEFAULT '',
  work_mode TEXT NOT NULL DEFAULT 'unspecified',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  is_current INTEGER NOT NULL DEFAULT 0,
  expected_start_date TEXT NOT NULL DEFAULT '',
  target_date TEXT NOT NULL DEFAULT '',
  planned_status_label TEXT NOT NULL DEFAULT '',
  date_display_override TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  detailed_description TEXT NOT NULL DEFAULT '',
  responsibilities_json TEXT NOT NULL DEFAULT '[]',
  achievements_json TEXT NOT NULL DEFAULT '[]',
  skills_json TEXT NOT NULL DEFAULT '[]',
  media_json TEXT NOT NULL DEFAULT '[]',
  links_json TEXT NOT NULL DEFAULT '[]',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  publication_status TEXT NOT NULL DEFAULT 'draft',
  deleted_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_experiences_pub_vis_del
  ON experiences (publication_status, is_visible, deleted_at, display_order);

CREATE INDEX IF NOT EXISTS idx_experiences_classification
  ON experiences (classification, display_order);

CREATE TABLE IF NOT EXISTS experience_breaks (
  id TEXT PRIMARY KEY,
  experience_id TEXT NOT NULL,
  label TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  is_visible INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (experience_id) REFERENCES experiences(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_experience_breaks_exp
  ON experience_breaks (experience_id, display_order);

CREATE TABLE IF NOT EXISTS experience_projects (
  experience_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  role_note TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (experience_id, project_id),
  FOREIGN KEY (experience_id) REFERENCES experiences(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_experience_projects_proj
  ON experience_projects (project_id, display_order);

CREATE TABLE IF NOT EXISTS experience_revisions (
  id TEXT PRIMARY KEY,
  experience_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_experience_revisions_exp
  ON experience_revisions (experience_id, created_at DESC);
