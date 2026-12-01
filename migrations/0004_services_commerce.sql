-- Migration 0004: Services Commerce Catalogue, Pricing, Enquiries, Consultations & Orders

CREATE TABLE IF NOT EXISTS service_categories (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  category_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  detailed_description TEXT NOT NULL DEFAULT '',
  benefits_json TEXT NOT NULL DEFAULT '[]',
  deliverables_json TEXT NOT NULL DEFAULT '[]',
  scope_of_work TEXT NOT NULL DEFAULT '',
  client_requirements_json TEXT NOT NULL DEFAULT '[]',
  faqs_json TEXT NOT NULL DEFAULT '[]',
  related_service_ids_json TEXT NOT NULL DEFAULT '[]',
  related_project_ids_json TEXT NOT NULL DEFAULT '[]',
  related_skill_names_json TEXT NOT NULL DEFAULT '[]',
  related_credential_ids_json TEXT NOT NULL DEFAULT '[]',
  media_json TEXT NOT NULL DEFAULT '[]',
  hero_image_url TEXT NOT NULL DEFAULT '',
  journey_type TEXT NOT NULL DEFAULT 'quote_request',
  supported_journeys_json TEXT NOT NULL DEFAULT '["quote_request"]',
  pricing_model TEXT NOT NULL DEFAULT 'custom_quote',
  supported_pricing_models_json TEXT NOT NULL DEFAULT '["custom_quote"]',
  currency TEXT NOT NULL DEFAULT 'USD',
  base_price_minor INTEGER NOT NULL DEFAULT 0,
  min_price_minor INTEGER NOT NULL DEFAULT 0,
  max_price_minor INTEGER NOT NULL DEFAULT 0,
  billing_unit TEXT NOT NULL DEFAULT '',
  billing_interval TEXT NOT NULL DEFAULT '',
  deposit_type TEXT NOT NULL DEFAULT 'none',
  deposit_value INTEGER NOT NULL DEFAULT 0,
  milestones_template_json TEXT NOT NULL DEFAULT '[]',
  tax_rate_bps INTEGER NOT NULL DEFAULT 0,
  tax_label TEXT NOT NULL DEFAULT '',
  price_visible INTEGER NOT NULL DEFAULT 1,
  price_validity_note TEXT NOT NULL DEFAULT '',
  pricing_notes TEXT NOT NULL DEFAULT '',
  external_checkout_url TEXT NOT NULL DEFAULT '',
  delivery_time_label TEXT NOT NULL DEFAULT '',
  revisions_label TEXT NOT NULL DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'available',
  availability_note TEXT NOT NULL DEFAULT '',
  consultation_duration_min INTEGER NOT NULL DEFAULT 45,
  cta_label TEXT NOT NULL DEFAULT '',
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  publication_status TEXT NOT NULL DEFAULT 'draft',
  is_visible INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_services_pub_vis_del
  ON services (publication_status, is_visible, deleted_at, display_order);

CREATE INDEX IF NOT EXISTS idx_services_category
  ON services (category_id, display_order);

CREATE TABLE IF NOT EXISTS service_price_history (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL,
  pricing_model TEXT NOT NULL,
  currency TEXT NOT NULL,
  base_price_minor INTEGER NOT NULL DEFAULT 0,
  min_price_minor INTEGER NOT NULL DEFAULT 0,
  max_price_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_revisions (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_packages (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '[]',
  deliverables_json TEXT NOT NULL DEFAULT '[]',
  delivery_time_label TEXT NOT NULL DEFAULT '',
  revisions_label TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'USD',
  price_minor INTEGER NOT NULL DEFAULT 0,
  is_available INTEGER NOT NULL DEFAULT 1,
  is_recommended INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_service_packages_service
  ON service_packages (service_id, display_order);

CREATE TABLE IF NOT EXISTS service_addons (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  pricing_model TEXT NOT NULL DEFAULT 'fixed',
  currency TEXT NOT NULL DEFAULT 'USD',
  price_minor INTEGER NOT NULL DEFAULT 0,
  is_required INTEGER NOT NULL DEFAULT 0,
  allow_quantity INTEGER NOT NULL DEFAULT 0,
  max_quantity INTEGER NOT NULL DEFAULT 10,
  compatible_package_ids_json TEXT NOT NULL DEFAULT '[]',
  is_available INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_service_addons_service
  ON service_addons (service_id, display_order);

CREATE TABLE IF NOT EXISTS service_availability_rules (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL DEFAULT '',
  weekday INTEGER NOT NULL DEFAULT -1,
  specific_date TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  slot_duration_min INTEGER NOT NULL DEFAULT 45,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_enquiries (
  id TEXT PRIMARY KEY,
  reference_code TEXT UNIQUE NOT NULL,
  enquiry_type TEXT NOT NULL DEFAULT 'quote',
  service_id TEXT NOT NULL DEFAULT '',
  package_id TEXT NOT NULL DEFAULT '',
  addon_ids_json TEXT NOT NULL DEFAULT '[]',
  customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  project_description TEXT NOT NULL,
  requirements_text TEXT NOT NULL DEFAULT '',
  budget_range TEXT NOT NULL DEFAULT '',
  preferred_timeline TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  consent_accepted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  quoted_amount_minor INTEGER NOT NULL DEFAULT 0,
  quoted_currency TEXT NOT NULL DEFAULT 'USD',
  admin_notes TEXT NOT NULL DEFAULT '',
  customer_response_note TEXT NOT NULL DEFAULT '',
  converted_order_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_service_enquiries_status
  ON service_enquiries (status, created_at DESC);

CREATE TABLE IF NOT EXISTS consultations (
  id TEXT PRIMARY KEY,
  reference_code TEXT UNIQUE NOT NULL,
  service_id TEXT NOT NULL DEFAULT '',
  enquiry_id TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  consultation_type TEXT NOT NULL DEFAULT 'discovery',
  scheduled_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  slot_key TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  meeting_url TEXT NOT NULL DEFAULT '',
  cancellation_reason TEXT NOT NULL DEFAULT '',
  reschedule_policy_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_consultations_active_slot
  ON consultations (slot_key)
  WHERE slot_key != '' AND status IN ('pending', 'confirmed', 'rescheduled');

CREATE TABLE IF NOT EXISTS service_orders (
  id TEXT PRIMARY KEY,
  order_reference TEXT UNIQUE NOT NULL,
  tracking_token_hash TEXT UNIQUE NOT NULL,
  customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_company TEXT NOT NULL DEFAULT '',
  service_id TEXT NOT NULL DEFAULT '',
  package_id TEXT NOT NULL DEFAULT '',
  enquiry_id TEXT NOT NULL DEFAULT '',
  pricing_snapshot_json TEXT NOT NULL DEFAULT '{}',
  currency TEXT NOT NULL DEFAULT 'USD',
  subtotal_minor INTEGER NOT NULL DEFAULT 0,
  addon_total_minor INTEGER NOT NULL DEFAULT 0,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  tax_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0,
  deposit_due_minor INTEGER NOT NULL DEFAULT 0,
  amount_paid_minor INTEGER NOT NULL DEFAULT 0,
  payment_arrangement TEXT NOT NULL DEFAULT 'full',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  order_status TEXT NOT NULL DEFAULT 'pending',
  delivery_expectations TEXT NOT NULL DEFAULT '',
  customer_notes TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  next_required_action TEXT NOT NULL DEFAULT '',
  consent_accepted INTEGER NOT NULL DEFAULT 0,
  token_expires_at TEXT NOT NULL DEFAULT '',
  token_revoked_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_service_orders_status
  ON service_orders (order_status, payment_status, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'service',
  source_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_minor INTEGER NOT NULL DEFAULT 0,
  line_total_minor INTEGER NOT NULL DEFAULT 0,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT '',
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'system',
  actor_id TEXT NOT NULL DEFAULT '',
  public_note TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_milestones (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);
