-- Migration 0005: Payment Verification, Webhooks, Refunds & Business Resource Register

CREATE TABLE IF NOT EXISTS order_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  milestone_id TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'manual_agreement',
  provider_reference TEXT NOT NULL DEFAULT '',
  provider_session_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE NOT NULL,
  amount_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  payment_kind TEXT NOT NULL DEFAULT 'full',
  status TEXT NOT NULL DEFAULT 'initiated',
  verified_server_side INTEGER NOT NULL DEFAULT 0,
  verification_method TEXT NOT NULL DEFAULT '',
  instructions_text TEXT NOT NULL DEFAULT '',
  receipt_media_id TEXT NOT NULL DEFAULT '',
  raw_metadata_json TEXT NOT NULL DEFAULT '{}',
  paid_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_order_payments_order
  ON order_payments (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_payments_ref
  ON order_payments (provider, provider_reference);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT '',
  provider_reference TEXT NOT NULL DEFAULT '',
  signature_verified INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}',
  processing_status TEXT NOT NULL DEFAULT 'processed',
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  reason TEXT NOT NULL DEFAULT '',
  provider_refund_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  actor_id TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  FOREIGN KEY (payment_id) REFERENCES order_payments(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS business_resources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'software_subscription',
  provider TEXT NOT NULL DEFAULT '',
  cost_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_frequency TEXT NOT NULL DEFAULT 'monthly',
  cost_type TEXT NOT NULL DEFAULT 'recurring',
  start_date TEXT NOT NULL DEFAULT '',
  renewal_date TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  receipt_media_id TEXT NOT NULL DEFAULT '',
  is_general_operating INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_resources_status
  ON business_resources (status, category);

CREATE TABLE IF NOT EXISTS resource_cost_history (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL,
  cost_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_frequency TEXT NOT NULL DEFAULT 'monthly',
  effective_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (resource_id) REFERENCES business_resources(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS resource_allocations (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  allocation_method TEXT NOT NULL DEFAULT 'percentage',
  allocation_percent REAL NOT NULL DEFAULT 0,
  fixed_amount_minor INTEGER NOT NULL DEFAULT 0,
  usage_units REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (resource_id, service_id),
  FOREIGN KEY (resource_id) REFERENCES business_resources(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pricing_margin_configs (
  id TEXT PRIMARY KEY,
  service_id TEXT UNIQUE NOT NULL,
  target_margin_percent REAL NOT NULL DEFAULT 40,
  overhead_buffer_percent REAL NOT NULL DEFAULT 15,
  estimated_hours REAL NOT NULL DEFAULT 0,
  hourly_labor_rate_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
