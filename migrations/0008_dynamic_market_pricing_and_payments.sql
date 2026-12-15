-- Migration 0008: Dynamic Market Pricing Intelligence, Demand Learning Signals & Multi-Payment Support

ALTER TABLE services ADD COLUMN auto_pricing_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN market_benchmark_low_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN market_benchmark_median_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN market_benchmark_high_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN market_benchmark_currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE services ADD COLUMN market_source TEXT NOT NULL DEFAULT '';
ALTER TABLE services ADD COLUMN market_rationale TEXT NOT NULL DEFAULT '';
ALTER TABLE services ADD COLUMN market_updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE services ADD COLUMN learning_multiplier REAL NOT NULL DEFAULT 1.0;
ALTER TABLE services ADD COLUMN compiled_price_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN pricing_compiled_at TEXT NOT NULL DEFAULT '';
ALTER TABLE services ADD COLUMN plain_english_summary TEXT NOT NULL DEFAULT '';

ALTER TABLE service_packages ADD COLUMN price_multiplier REAL NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS pricing_learning_signals (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL,
  signal_type TEXT NOT NULL,
  observed_amount_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  weight REAL NOT NULL DEFAULT 1.0,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pricing_signals_service_created
  ON pricing_learning_signals (service_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pricing_sync_runs (
  id TEXT PRIMARY KEY,
  trigger_source TEXT NOT NULL DEFAULT 'manual',
  ai_used INTEGER NOT NULL DEFAULT 0,
  ai_provider TEXT NOT NULL DEFAULT '',
  fx_source TEXT NOT NULL DEFAULT '',
  services_evaluated INTEGER NOT NULL DEFAULT 0,
  services_updated INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pricing_sync_runs_created
  ON pricing_sync_runs (created_at DESC);
