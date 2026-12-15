/**
 * Services Commerce Engine: Categories, Services, Packages, Add-ons, Availability,
 * Enquiries/Quotations, Consultation Scheduling, Guest Orders & Secure Token Tracking.
 */

import { detectVisitorLocaleFromRequest } from '../src/data/geoCurrency.js'
import { isSafeMediaOrLinkUrl } from '../src/data/defaultPortfolio.js'
import {
  formatSelectedOptionsSummary,
  getServiceOptionTree,
  resolveActiveOptionNodes,
} from '../src/data/serviceOptionTrees.js'
import {
  SUPPORTED_CURRENCY_CODES,
  VALID_AVAILABILITY_STATUSES,
  VALID_JOURNEY_TYPES,
  VALID_ORDER_STATUSES,
  VALID_PAYMENT_ARRANGEMENTS,
  VALID_PRICING_MODELS,
  canTransitionOrderStatus,
  computeServiceOrderBreakdown,
  convertMinorMoney,
} from '../src/data/servicesMeta.js'
import {
  buildConsultationEmail,
  buildEnquiryConfirmationEmail,
  buildOrderCreatedEmail,
  buildOrderStatusUpdateEmail,
  sendTransactionalEmail,
} from './email.js'
import {
  ensurePricingEngineSchema,
  getLiveFxRates,
  maybeTriggerBackgroundPricingSync,
  parseBudgetTextToUsdMinor,
  readPricingEngineConfig,
  recordPricingLearningSignal,
} from './pricingEngine.js'
import { recordAuditLog, requirePermission } from './security.js'
import {
  cleanMultiline,
  cleanSingleLine,
  cleanStringList,
  createUniqueTableSlug,
  generateRandomToken,
  generateReferenceCode,
  getClientIpHash,
  isValidEmail,
  jsonResponse,
  normalizeCurrency,
  parseJsonArraySafe,
  parseJsonObjectSafe,
  readJsonBody,
  sha256Hex,
} from './shared.js'

const VALID_PUB_STATUSES = new Set(['draft', 'published', 'archived'])

export async function ensureServicesSchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_categories (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '',
        display_order INTEGER NOT NULL DEFAULT 0,
        is_visible INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS services (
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
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_services_pub_vis_del ON services (publication_status, is_visible, deleted_at, display_order)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_price_history (
        id TEXT PRIMARY KEY,
        service_id TEXT NOT NULL,
        pricing_model TEXT NOT NULL,
        currency TEXT NOT NULL,
        base_price_minor INTEGER NOT NULL DEFAULT 0,
        min_price_minor INTEGER NOT NULL DEFAULT 0,
        max_price_minor INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        actor_id TEXT NOT NULL DEFAULT 'owner',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_revisions (
        id TEXT PRIMARY KEY,
        service_id TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '',
        actor_id TEXT NOT NULL DEFAULT 'owner',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_packages (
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
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_addons (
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
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_availability_rules (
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
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        company TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_enquiries (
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
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS consultations (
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
      )`
    ),
    db.prepare(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_consultations_active_slot
       ON consultations (slot_key)
       WHERE slot_key != '' AND status IN ('pending', 'confirmed', 'rescheduled')`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS service_orders (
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
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS order_items (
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
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS order_status_history (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        from_status TEXT NOT NULL DEFAULT '',
        to_status TEXT NOT NULL,
        actor_type TEXT NOT NULL DEFAULT 'system',
        actor_id TEXT NOT NULL DEFAULT '',
        public_note TEXT NOT NULL DEFAULT '',
        internal_note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS order_milestones (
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
        updated_at TEXT NOT NULL
      )`
    ),
  ])
  await ensurePricingEngineSchema(db)
}

function serializePackage(row) {
  return {
    id: row.id,
    serviceId: row.service_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    features: parseJsonArraySafe(row.features_json),
    deliverables: parseJsonArraySafe(row.deliverables_json),
    deliveryTimeLabel: row.delivery_time_label,
    revisionsLabel: row.revisions_label,
    currency: row.currency,
    priceMinor: Number(row.price_minor || 0),
    priceMultiplier: Number(row.price_multiplier || 0),
    isAvailable: Boolean(row.is_available),
    isRecommended: Boolean(row.is_recommended),
    displayOrder: Number(row.display_order || 0),
  }
}

function serializeAddon(row) {
  return {
    id: row.id,
    serviceId: row.service_id,
    name: row.name,
    description: row.description,
    pricingModel: row.pricing_model,
    currency: row.currency,
    priceMinor: Number(row.price_minor || 0),
    isRequired: Boolean(row.is_required),
    allowQuantity: Boolean(row.allow_quantity),
    maxQuantity: Number(row.max_quantity || 10),
    compatiblePackageIds: parseJsonArraySafe(row.compatible_package_ids_json),
    isAvailable: Boolean(row.is_available),
    displayOrder: Number(row.display_order || 0),
  }
}

function serializeService(
  row,
  { category = null, packages = [], addons = [], admin = false } = {}
) {
  const base = {
    id: row.id,
    slug: row.slug,
    categoryId: row.category_id || '',
    categoryName: category?.name || '',
    categorySlug: category?.slug || '',
    title: row.title,
    tagline: row.tagline || '',
    plainEnglishSummary: row.plain_english_summary || '',
    shortDescription: row.short_description || '',
    detailedDescription: row.detailed_description || '',
    benefits: parseJsonArraySafe(row.benefits_json),
    deliverables: parseJsonArraySafe(row.deliverables_json),
    scopeOfWork: row.scope_of_work || '',
    clientRequirements: parseJsonArraySafe(row.client_requirements_json),
    faqs: parseJsonArraySafe(row.faqs_json),
    relatedServiceIds: parseJsonArraySafe(row.related_service_ids_json),
    relatedProjectIds: parseJsonArraySafe(row.related_project_ids_json),
    relatedSkillNames: parseJsonArraySafe(row.related_skill_names_json),
    relatedCredentialIds: parseJsonArraySafe(row.related_credential_ids_json),
    media: parseJsonArraySafe(row.media_json),
    heroImageUrl: row.hero_image_url || '',
    journeyType: row.journey_type || 'quote_request',
    supportedJourneys: parseJsonArraySafe(row.supported_journeys_json),
    pricingModel: row.pricing_model || 'custom_quote',
    supportedPricingModels: parseJsonArraySafe(row.supported_pricing_models_json),
    currency: row.currency || 'USD',
    basePriceMinor: Number(row.base_price_minor || 0),
    minPriceMinor: Number(row.min_price_minor || 0),
    maxPriceMinor: Number(row.max_price_minor || 0),
    billingUnit: row.billing_unit || '',
    billingInterval: row.billing_interval || '',
    depositType: row.deposit_type || 'none',
    depositValue: Number(row.deposit_value || 0),
    milestonesTemplate: parseJsonArraySafe(row.milestones_template_json),
    taxRateBps: Number(row.tax_rate_bps || 0),
    taxLabel: row.tax_label || '',
    priceVisible: Boolean(row.price_visible),
    priceValidityNote: row.price_validity_note || '',
    pricingNotes: row.pricing_notes || '',
    externalCheckoutUrl: row.external_checkout_url || '',
    deliveryTimeLabel: row.delivery_time_label || '',
    revisionsLabel: row.revisions_label || '',
    availabilityStatus: row.availability_status || 'available',
    availabilityNote: row.availability_note || '',
    consultationDurationMin: Number(row.consultation_duration_min || 45),
    ctaLabel: row.cta_label || '',
    seoTitle: row.seo_title || '',
    seoDescription: row.seo_description || '',
    featured: Boolean(row.is_featured),
    displayOrder: Number(row.display_order || 0),
    packages: admin ? packages : packages.filter((p) => p.isAvailable),
    addons: admin ? addons : addons.filter((a) => a.isAvailable),
    optionGroups: getServiceOptionTree({ id: row.id, slug: row.slug }),
    autoPricingEnabled: Boolean(row.auto_pricing_enabled),
    pricingCompiledAt: row.pricing_compiled_at || '',
    publishedAt: row.published_at || '',
    updatedAt: row.updated_at || '',
  }

  if (!admin) return base
  return {
    ...base,
    marketBenchmarkLowMinor: Number(row.market_benchmark_low_minor || 0),
    marketBenchmarkMedianMinor: Number(row.market_benchmark_median_minor || 0),
    marketBenchmarkHighMinor: Number(row.market_benchmark_high_minor || 0),
    marketBenchmarkCurrency: row.market_benchmark_currency || 'USD',
    marketSource: row.market_source || '',
    marketRationale: row.market_rationale || '',
    marketUpdatedAt: row.market_updated_at || '',
    learningMultiplier: Number(row.learning_multiplier || 1),
    compiledPriceMinor: Number(row.compiled_price_minor || 0),
    publicationStatus: row.publication_status || 'draft',
    visible: Boolean(row.is_visible),
    deletedAt: row.deleted_at || '',
    createdAt: row.created_at || '',
  }
}

export async function readPublicServices(db, filters = {}) {
  if (!db) return { categories: [], services: [] }
  await ensureServicesSchema(db)

  const [{ results: catRows }, { results: svcRows }, { results: pkgRows }, { results: addonRows }] =
    await Promise.all([
      db.prepare('SELECT * FROM service_categories WHERE is_visible = 1 ORDER BY display_order ASC, name ASC').all(),
      db
        .prepare(
          `SELECT * FROM services
           WHERE publication_status = 'published' AND is_visible = 1 AND deleted_at = ''
           ORDER BY is_featured DESC, display_order ASC, created_at DESC`
        )
        .all(),
      db.prepare('SELECT * FROM service_packages WHERE is_available = 1 ORDER BY display_order ASC').all(),
      db.prepare('SELECT * FROM service_addons WHERE is_available = 1 ORDER BY display_order ASC').all(),
    ])

  const catMap = new Map((catRows || []).map((c) => [c.id, c]))
  const pkgsBySvc = new Map()
  for (const p of pkgRows || []) {
    if (!pkgsBySvc.has(p.service_id)) pkgsBySvc.set(p.service_id, [])
    pkgsBySvc.get(p.service_id).push(serializePackage(p))
  }
  const addonsBySvc = new Map()
  for (const a of addonRows || []) {
    if (!addonsBySvc.has(a.service_id)) addonsBySvc.set(a.service_id, [])
    addonsBySvc.get(a.service_id).push(serializeAddon(a))
  }

  let services = (svcRows || []).map((s) =>
    serializeService(s, {
      category: catMap.get(s.category_id) || null,
      packages: pkgsBySvc.get(s.id) || [],
      addons: addonsBySvc.get(s.id) || [],
      admin: false,
    })
  )

  if (filters.featuredOnly) {
    const featured = services.filter((s) => s.featured)
    services = featured.length > 0 ? featured : services.slice(0, 6)
  }
  if (filters.category) {
    const catLower = filters.category.toLowerCase()
    services = services.filter(
      (s) => s.categorySlug.toLowerCase() === catLower || s.categoryId === filters.category
    )
  }
  if (filters.q) {
    const q = filters.q.toLowerCase()
    services = services.filter((s) =>
      [s.title, s.tagline, s.shortDescription, s.categoryName, ...(s.deliverables || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
  }

  return {
    categories: (catRows || []).map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      icon: c.icon,
    })),
    services,
  }
}

export async function readPublicServiceBySlug(db, slug) {
  if (!db || !slug) return null
  await ensureServicesSchema(db)
  const row = await db
    .prepare(
      `SELECT * FROM services
       WHERE slug = ? AND publication_status = 'published' AND is_visible = 1 AND deleted_at = ''`
    )
    .bind(slug)
    .first()
  if (!row) return null

  const [cat, { results: pkgRows }, { results: addonRows }] = await Promise.all([
    row.category_id
      ? db.prepare('SELECT * FROM service_categories WHERE id = ?').bind(row.category_id).first()
      : Promise.resolve(null),
    db
      .prepare('SELECT * FROM service_packages WHERE service_id = ? AND is_available = 1 ORDER BY display_order ASC')
      .bind(row.id)
      .all(),
    db
      .prepare('SELECT * FROM service_addons WHERE service_id = ? AND is_available = 1 ORDER BY display_order ASC')
      .bind(row.id)
      .all(),
  ])

  return serializeService(row, {
    category: cat,
    packages: (pkgRows || []).map(serializePackage),
    addons: (addonRows || []).map(serializeAddon),
    admin: false,
  })
}

async function upsertGuestCustomer(db, { name, email, phone = '', company = '', country = '' }) {
  const cleanEmail = cleanSingleLine(email, 160).toLowerCase()
  const existing = await db
    .prepare('SELECT * FROM customers WHERE LOWER(email) = ?')
    .bind(cleanEmail)
    .first()
  const now = new Date().toISOString()
  if (existing) {
    await db
      .prepare(
        `UPDATE customers
         SET name = ?, phone = COALESCE(NULLIF(?, ''), phone),
             company = COALESCE(NULLIF(?, ''), company),
             country = COALESCE(NULLIF(?, ''), country),
             updated_at = ?
         WHERE id = ?`
      )
      .bind(
        cleanSingleLine(name, 120),
        cleanSingleLine(phone, 40),
        cleanSingleLine(company, 120),
        cleanSingleLine(country, 80),
        now,
        existing.id
      )
      .run()
    return existing.id
  }

  const id = crypto.randomUUID().replace(/-/g, '')
  await db
    .prepare(
      `INSERT INTO customers (id, name, email, phone, company, country, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)`
    )
    .bind(
      id,
      cleanSingleLine(name, 120),
      cleanEmail,
      cleanSingleLine(phone, 40),
      cleanSingleLine(company, 120),
      cleanSingleLine(country, 80),
      now,
      now
    )
    .run()
  return id
}

function validateAndComputeSlotsForDate(rules, dateStr, durationMin, bookedKeys) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return []
  const parsed = new Date(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return []
  const weekday = parsed.getUTCDay()

  const activeRules = (rules || []).filter((r) => r.is_active)
  const blocked = activeRules.some(
    (r) => r.is_blocked && (r.specific_date === dateStr || r.weekday === weekday)
  )
  if (blocked) return []

  const matchingRules = activeRules.filter(
    (r) => !r.is_blocked && (r.specific_date === dateStr || (r.specific_date === '' && r.weekday === weekday))
  )

  const slots = []
  const toMinutes = (hhmm) => {
    const [h, m] = String(hhmm || '').split(':').map(Number)
    if (!Number.isInteger(h) || !Number.isInteger(m)) return null
    return h * 60 + m
  }
  const fromMinutes = (mins) =>
    `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`

  for (const rule of matchingRules) {
    const startM = toMinutes(rule.start_time)
    const endM = toMinutes(rule.end_time)
    const step = Math.max(15, Number(rule.slot_duration_min || durationMin || 45))
    if (startM === null || endM === null || endM <= startM) continue
    for (let t = startM; t + step <= endM; t += step) {
      const startTime = fromMinutes(t)
      const endTime = fromMinutes(t + step)
      const slotKey = `${dateStr}|${startTime}|${rule.timezone || 'UTC'}`
      if (!bookedKeys.has(slotKey)) {
        slots.push({
          date: dateStr,
          startTime,
          endTime,
          timezone: rule.timezone || 'UTC',
          slotKey,
        })
      }
    }
  }

  return slots
}

export async function handlePublicServiceRoutes(request, env, url, ctx = null) {
  const path = url.pathname
  if (
    !path.startsWith('/api/services') &&
    !path.startsWith('/api/orders')
  ) {
    return null
  }

  await ensureServicesSchema(env.DB)

  if (path === '/api/services' && request.method === 'GET') {
    const visitor = detectVisitorLocaleFromRequest(request)
    const [res, fx, pricingCfg] = await Promise.all([
      readPublicServices(env.DB, {
        featuredOnly: url.searchParams.get('featured') === '1',
        category: cleanSingleLine(url.searchParams.get('category'), 80),
        q: cleanSingleLine(url.searchParams.get('q'), 100),
      }),
      getLiveFxRates(env, { allowNetwork: false }),
      readPricingEngineConfig(env.DB),
    ])
    maybeTriggerBackgroundPricingSync(env, ctx)
    return jsonResponse(
      {
        ...res,
        visitor,
        fx,
        pricingMeta: {
          autoSyncEnabled: pricingCfg.autoSyncEnabled,
          lastSyncAt: pricingCfg.lastSyncAt,
        },
      },
      200,
      {
        'Cache-Control': 'private, no-store, max-age=0',
        Vary: 'CF-IPCountry, Accept-Language',
      }
    )
  }

  // Availability check for consultations
  const availMatch = path.match(/^\/api\/services\/([a-z0-9-]+)\/availability$/)
  if (availMatch && request.method === 'GET') {
    const service = await readPublicServiceBySlug(env.DB, availMatch[1])
    if (!service) return jsonResponse({ error: 'Service not found.' }, 404)

    const dateStr = cleanSingleLine(url.searchParams.get('date'), 20)
    const [{ results: rules }, { results: booked }] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM service_availability_rules
         WHERE is_active = 1 AND (service_id = '' OR service_id = ?)`
      )
        .bind(service.id)
        .all(),
      env.DB.prepare(
        `SELECT slot_key FROM consultations
         WHERE status IN ('pending', 'confirmed', 'rescheduled')`
      ).all(),
    ])

    const bookedKeys = new Set((booked || []).map((b) => b.slot_key))
    const slots = dateStr
      ? validateAndComputeSlotsForDate(
          rules || [],
          dateStr,
          service.consultationDurationMin,
          bookedKeys
        )
      : []

    return jsonResponse({
      configured: (rules || []).some((r) => !r.is_blocked),
      rulesCount: (rules || []).length,
      date: dateStr,
      slots,
    })
  }

  const slugMatch = path.match(/^\/api\/services\/([a-z0-9-]+)$/)
  if (slugMatch && request.method === 'GET') {
    const service = await readPublicServiceBySlug(env.DB, slugMatch[1])
    if (!service) return jsonResponse({ error: 'Service not found.' }, 404)
    return jsonResponse({ service })
  }

  // Public Quotation / Project Enquiry submission
  if (path === '/api/services/enquiries' && request.method === 'POST') {
    const parsed = await readJsonBody(request, 256 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    if (typeof body?.trap === 'string' && body.trap.trim()) {
      return jsonResponse({ error: 'Invalid submission.' }, 400)
    }

    const customerName = cleanSingleLine(body?.customerName, 120)
    const customerEmail = cleanSingleLine(body?.customerEmail, 160).toLowerCase()
    const projectDescription = cleanMultiline(body?.projectDescription, 4000)
    if (customerName.length < 2) {
      return jsonResponse({ error: 'Please provide your full name.' }, 400)
    }
    if (!isValidEmail(customerEmail)) {
      return jsonResponse({ error: 'Please provide a valid email address.' }, 400)
    }
    if (projectDescription.length < 15) {
      return jsonResponse(
        { error: 'Please describe your project or request (at least 15 characters).' },
        400
      )
    }
    if (body?.consentAccepted !== true) {
      return jsonResponse({ error: 'Please confirm consent before submitting.' }, 400)
    }

    const serviceId = cleanSingleLine(body?.serviceId, 64)
    let serviceTitle = 'General Service Enquiry'
    let matchedSvc = null
    if (serviceId) {
      const svc = await env.DB.prepare(
        `SELECT id, slug, title FROM services
         WHERE id = ? AND publication_status = 'published' AND is_visible = 1 AND deleted_at = ''`
      )
        .bind(serviceId)
        .first()
      if (!svc) return jsonResponse({ error: 'Selected service is unavailable.' }, 400)
      serviceTitle = svc.title
      matchedSvc = svc
    }

    let formattedOptionsNote = ''
    if (matchedSvc && body?.selectedOptions && typeof body.selectedOptions === 'object') {
      const tree = getServiceOptionTree(matchedSvc)
      const resolved = resolveActiveOptionNodes(tree, body.selectedOptions, 0, 'USD')
      formattedOptionsNote = formatSelectedOptionsSummary(resolved.selectedDetails)
    }
    const rawRequirements = cleanMultiline(body?.requirementsText, 2400)
    const combinedRequirements = [
      formattedOptionsNote ? `Selected Options:\n${formattedOptionsNote}` : '',
      rawRequirements,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3000)

    const packageId = cleanSingleLine(body?.packageId, 64)
    if (packageId && serviceId) {
      const pkg = await env.DB.prepare(
        'SELECT id FROM service_packages WHERE id = ? AND service_id = ? AND is_available = 1'
      )
        .bind(packageId, serviceId)
        .first()
      if (!pkg) return jsonResponse({ error: 'Selected package is invalid for this service.' }, 400)
    }

    const enquiryType = ['quote', 'enquiry', 'consultation'].includes(body?.enquiryType)
      ? body.enquiryType
      : 'quote'

    const customerId = await upsertGuestCustomer(env.DB, {
      name: customerName,
      email: customerEmail,
      phone: body?.customerPhone,
      company: body?.company,
    })

    const id = crypto.randomUUID().replace(/-/g, '')
    const referenceCode = generateReferenceCode('ENQ', 7)
    const ipHash = await getClientIpHash(request, 'sji-enquiry')
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO service_enquiries (
        id, reference_code, enquiry_type, service_id, package_id, addon_ids_json,
        customer_id, customer_name, customer_email, customer_phone, company,
        project_description, requirements_text, budget_range, preferred_timeline,
        attachments_json, consent_accepted, status, ip_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, 'new', ?, ?, ?)`
    )
      .bind(
        id,
        referenceCode,
        enquiryType,
        serviceId,
        packageId,
        JSON.stringify(cleanStringList(body?.addonIds, 20, 64)),
        customerId,
        customerName,
        customerEmail,
        cleanSingleLine(body?.customerPhone, 40),
        cleanSingleLine(body?.company, 120),
        projectDescription,
        combinedRequirements,
        cleanSingleLine(body?.budgetRange, 80),
        cleanSingleLine(body?.preferredTimeline, 100),
        ipHash,
        now,
        now
      )
      .run()

    if (serviceId) {
      const fx = await getLiveFxRates(env, { allowNetwork: false })
      const parsedBudgetUsd = parseBudgetTextToUsdMinor(body?.budgetRange, fx.rates)
      await recordPricingLearningSignal(env.DB, {
        serviceId,
        signalType: parsedBudgetUsd > 0 ? 'quote_budget' : 'enquiry',
        observedAmountMinor: parsedBudgetUsd,
        currency: 'USD',
        weight: parsedBudgetUsd > 0 ? 0.9 : 0.6,
        metadata: { enquiryType, referenceCode },
      })
    }

    const emailContent = buildEnquiryConfirmationEmail({
      customerName,
      referenceCode,
      serviceTitle,
      enquiryType,
    })
    const emailResult = await sendTransactionalEmail(env, {
      to: customerEmail,
      subject: emailContent.subject,
      text: emailContent.text,
      templateKey: 'enquiry_confirmation',
      entityType: 'service_enquiry',
      entityId: id,
    })

    return jsonResponse(
      {
        ok: true,
        enquiry: {
          id,
          referenceCode,
          enquiryType,
          serviceTitle,
          status: 'new',
          createdAt: now,
        },
        emailSent: emailResult.sent,
      },
      201
    )
  }

  // Consultation booking with server-side availability + UNIQUE slot lock
  if (path === '/api/services/consultations' && request.method === 'POST') {
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const customerName = cleanSingleLine(body?.customerName, 120)
    const customerEmail = cleanSingleLine(body?.customerEmail, 160).toLowerCase()
    const scheduledDate = cleanSingleLine(body?.scheduledDate, 20)
    const startTime = cleanSingleLine(body?.startTime, 10)
    const serviceId = cleanSingleLine(body?.serviceId, 64)

    if (customerName.length < 2 || !isValidEmail(customerEmail)) {
      return jsonResponse({ error: 'Valid name and email are required.' }, 400)
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) || !/^\d{2}:\d{2}$/.test(startTime)) {
      return jsonResponse({ error: 'Valid date (YYYY-MM-DD) and time (HH:MM) are required.' }, 400)
    }

    let svc = null
    if (serviceId) {
      svc = await env.DB.prepare(
        `SELECT * FROM services WHERE id = ? AND publication_status = 'published' AND is_visible = 1 AND deleted_at = ''`
      )
        .bind(serviceId)
        .first()
      if (!svc) return jsonResponse({ error: 'Service not found.' }, 404)
    }

    const [{ results: rules }, { results: booked }] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM service_availability_rules
         WHERE is_active = 1 AND (service_id = '' OR service_id = ?)`
      )
        .bind(serviceId)
        .all(),
      env.DB.prepare(
        `SELECT slot_key FROM consultations
         WHERE status IN ('pending', 'confirmed', 'rescheduled')`
      ).all(),
    ])

    const bookedKeys = new Set((booked || []).map((b) => b.slot_key))
    const validSlots = validateAndComputeSlotsForDate(
      rules || [],
      scheduledDate,
      svc?.consultation_duration_min || 45,
      bookedKeys
    )
    const matchedSlot = validSlots.find((s) => s.startTime === startTime)
    if (!matchedSlot) {
      return jsonResponse(
        { error: 'Selected consultation slot is unavailable or already booked.' },
        409
      )
    }

    const customerId = await upsertGuestCustomer(env.DB, {
      name: customerName,
      email: customerEmail,
      phone: body?.customerPhone,
    })

    const id = crypto.randomUUID().replace(/-/g, '')
    const referenceCode = generateReferenceCode('CON', 7)
    const now = new Date().toISOString()

    try {
      await env.DB.prepare(
        `INSERT INTO consultations (
          id, reference_code, service_id, customer_id, customer_name, customer_email,
          customer_phone, consultation_type, scheduled_date, start_time, end_time,
          timezone, slot_key, topic, notes, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
        .bind(
          id,
          referenceCode,
          serviceId,
          customerId,
          customerName,
          customerEmail,
          cleanSingleLine(body?.customerPhone, 40),
          cleanSingleLine(body?.consultationType, 60) || 'discovery',
          matchedSlot.date,
          matchedSlot.startTime,
          matchedSlot.endTime,
          matchedSlot.timezone,
          matchedSlot.slotKey,
          cleanSingleLine(body?.topic, 200),
          cleanMultiline(body?.notes, 2000),
          now,
          now
        )
        .run()
    } catch {
      return jsonResponse({ error: 'This time slot was just booked by someone else.' }, 409)
    }

    const emailBody = buildConsultationEmail({
      customerName,
      referenceCode,
      serviceTitle: svc?.title || 'Consultation',
      scheduledDate: matchedSlot.date,
      startTime: matchedSlot.startTime,
      endTime: matchedSlot.endTime,
      timezone: matchedSlot.timezone,
      status: 'scheduled (pending confirmation)',
    })
    const emailResult = await sendTransactionalEmail(env, {
      to: customerEmail,
      subject: emailBody.subject,
      text: emailBody.text,
      templateKey: 'consultation_booked',
      entityType: 'consultation',
      entityId: id,
    })

    return jsonResponse(
      {
        ok: true,
        consultation: {
          id,
          referenceCode,
          scheduledDate: matchedSlot.date,
          startTime: matchedSlot.startTime,
          endTime: matchedSlot.endTime,
          timezone: matchedSlot.timezone,
          status: 'pending',
        },
        emailSent: emailResult.sent,
      },
      201
    )
  }

  // Guest direct checkout -> immutable order snapshot + private tracking token
  if (path === '/api/orders' && request.method === 'POST') {
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const serviceId = cleanSingleLine(body?.serviceId, 64)
    const packageId = cleanSingleLine(body?.packageId, 64)
    const customerName = cleanSingleLine(body?.customerName, 120)
    const customerEmail = cleanSingleLine(body?.customerEmail, 160).toLowerCase()

    if (!serviceId) return jsonResponse({ error: 'Service ID is required.' }, 400)
    if (customerName.length < 2 || !isValidEmail(customerEmail)) {
      return jsonResponse({ error: 'Valid customer name and email are required.' }, 400)
    }
    if (body?.consentAccepted !== true) {
      return jsonResponse({ error: 'Order terms consent is required.' }, 400)
    }

    const serviceRow = await env.DB.prepare(
      `SELECT * FROM services
       WHERE id = ? AND publication_status = 'published' AND is_visible = 1 AND deleted_at = ''`
    )
      .bind(serviceId)
      .first()
    if (!serviceRow) return jsonResponse({ error: 'Service not found or unpublished.' }, 404)

    const supportedJourneys = parseJsonArraySafe(serviceRow.supported_journeys_json)
    const allowsDirect =
      serviceRow.journey_type === 'direct_purchase' ||
      supportedJourneys.includes('direct_purchase')
    if (!allowsDirect) {
      return jsonResponse(
        {
          error:
            'This service uses quotation or consultation rather than direct online checkout.',
        },
        400
      )
    }
    if (serviceRow.availability_status === 'unavailable') {
      return jsonResponse({ error: 'This service is currently unavailable.' }, 400)
    }

    const [{ results: pkgRows }, { results: addonRows }] = await Promise.all([
      env.DB
        .prepare('SELECT * FROM service_packages WHERE service_id = ? AND is_available = 1')
        .bind(serviceId)
        .all(),
      env.DB
        .prepare('SELECT * FROM service_addons WHERE service_id = ? AND is_available = 1')
        .bind(serviceId)
        .all(),
    ])

    const availablePackages = (pkgRows || []).map(serializePackage)
    const availableAddons = (addonRows || []).map(serializeAddon)

    let selectedPackage = null
    if (packageId) {
      selectedPackage = availablePackages.find((p) => p.id === packageId) || null
      if (!selectedPackage) {
        return jsonResponse({ error: 'Selected package is not available for this service.' }, 400)
      }
    } else if (availablePackages.length > 0 && serviceRow.pricing_model === 'package') {
      return jsonResponse({ error: 'Please select a package for this service.' }, 400)
    }

    // Validate requested add-ons and package compatibility
    const requestedAddons = Array.isArray(body?.addons) ? body.addons : []
    const validatedAddons = []
    for (const reqAddon of requestedAddons) {
      const addonId = cleanSingleLine(reqAddon?.id || reqAddon, 64)
      const matched = availableAddons.find((a) => a.id === addonId)
      if (!matched) {
        return jsonResponse({ error: `Invalid or unavailable add-on (${addonId}).` }, 400)
      }
      if (
        matched.compatiblePackageIds.length > 0 &&
        selectedPackage &&
        !matched.compatiblePackageIds.includes(selectedPackage.id)
      ) {
        return jsonResponse(
          { error: `Add-on "${matched.name}" is not compatible with "${selectedPackage.name}".` },
          400
        )
      }
      validatedAddons.push({ addon: matched, quantity: reqAddon?.quantity || 1 })
    }
    // Enforce required add-ons
    for (const req of availableAddons) {
      if (
        req.isRequired &&
        (req.compatiblePackageIds.length === 0 ||
          !selectedPackage ||
          req.compatiblePackageIds.includes(selectedPackage.id)) &&
        !validatedAddons.some((v) => v.addon.id === req.id)
      ) {
        validatedAddons.push({ addon: req, quantity: 1 })
      }
    }

    const serviceObj = serializeService(serviceRow, {
      packages: availablePackages,
      addons: availableAddons,
    })

    const selectedOptionsPayload =
      body?.selectedOptions && typeof body.selectedOptions === 'object' && !Array.isArray(body.selectedOptions)
        ? body.selectedOptions
        : null

    const baseBreakdown = computeServiceOrderBreakdown({
      service: serviceObj,
      selectedPackage,
      selectedAddons: validatedAddons,
      selectedOptions: selectedOptionsPayload,
      quantity: body?.quantity || 1,
    })

    // Optional deterministic multi-currency conversion using server-cached live FX rates
    const reqDisplayCur = cleanSingleLine(body?.displayCurrency, 8).toUpperCase()
    let breakdown = baseBreakdown
    let fxSnapshot = null
    if (
      reqDisplayCur &&
      SUPPORTED_CURRENCY_CODES.has(reqDisplayCur) &&
      reqDisplayCur !== normalizeCurrency(baseBreakdown.currency)
    ) {
      const fx = await getLiveFxRates(env, { allowNetwork: false })
      const fromCur = normalizeCurrency(baseBreakdown.currency)
      const cvt = (minor) => {
        const val = Number(minor || 0)
        if (val === 0) return 0
        const sign = val < 0 ? -1 : 1
        return (
          sign *
          convertMinorMoney(Math.abs(val), fromCur, reqDisplayCur, fx.rates, {
            friendlyRound: true,
          })
        )
      }
      const convertedItems = baseBreakdown.items.map((item) => {
        const lineTotal = cvt(item.lineTotalMinor)
        const unitPrice = item.quantity > 0 ? Math.round(lineTotal / item.quantity) : lineTotal
        return {
          ...item,
          unitPriceMinor: unitPrice,
          lineTotalMinor: lineTotal,
        }
      })
      const convertedSubtotal = convertedItems
        .filter((i) => i.itemType === 'package' || i.itemType === 'service')
        .reduce((s, i) => s + i.lineTotalMinor, 0)
      const convertedOptionTotal = convertedItems
        .filter((i) => i.itemType === 'option')
        .reduce((s, i) => s + i.lineTotalMinor, 0)
      const convertedAddon = convertedItems
        .filter((i) => i.itemType === 'addon')
        .reduce((s, i) => s + i.lineTotalMinor, 0)
      const convertedDiscount = cvt(baseBreakdown.discountMinor)
      const taxable = Math.max(
        0,
        convertedSubtotal + convertedOptionTotal + convertedAddon - convertedDiscount
      )
      const taxBps = Math.max(0, Number(serviceObj.taxRateBps || 0))
      const convertedTax = taxBps > 0 ? Math.round((taxable * taxBps) / 10000) : 0
      const convertedTotal = taxable + convertedTax
      let convertedDeposit = convertedTotal
      if (serviceObj.depositType === 'fixed' && Number(serviceObj.depositValue || 0) > 0) {
        convertedDeposit = Math.min(convertedTotal, cvt(serviceObj.depositValue))
      } else if (serviceObj.depositType === 'percent' && Number(serviceObj.depositValue || 0) > 0) {
        convertedDeposit = Math.min(
          convertedTotal,
          Math.round((convertedTotal * Math.min(100, Number(serviceObj.depositValue))) / 100)
        )
      }
      breakdown = {
        currency: reqDisplayCur,
        subtotalMinor: convertedSubtotal,
        optionTotalMinor: convertedOptionTotal,
        addonTotalMinor: convertedAddon,
        discountMinor: convertedDiscount,
        taxMinor: convertedTax,
        totalMinor: convertedTotal,
        depositDueMinor: convertedDeposit,
        items: convertedItems,
        selectedOptionDetails: (baseBreakdown.selectedOptionDetails || []).map((d) => ({
          ...d,
          deltaMinor: cvt(d.deltaMinor),
        })),
      }
      fxSnapshot = {
        fromCurrency: fromCur,
        toCurrency: reqDisplayCur,
        rate: Number(((fx.rates[reqDisplayCur] || 1) / (fx.rates[fromCur] || 1)).toFixed(4)),
        source: fx.source,
        updatedAt: fx.updatedAt,
      }
    }

    const requestedArrangement = VALID_PAYMENT_ARRANGEMENTS.has(body?.paymentArrangement)
      ? body.paymentArrangement
      : serviceObj.depositType !== 'none'
        ? 'deposit'
        : 'full'

    const customerId = await upsertGuestCustomer(env.DB, {
      name: customerName,
      email: customerEmail,
      phone: body?.customerPhone,
      company: body?.customerCompany,
    })

    const orderId = crypto.randomUUID().replace(/-/g, '')
    const orderReference = generateReferenceCode('ORD', 8)
    const rawTrackingToken = generateRandomToken(32)
    const trackingTokenHash = await sha256Hex(rawTrackingToken)
    const now = new Date().toISOString()
    const tokenExpiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString()

    const pricingSnapshot = {
      serviceTitle: serviceObj.title,
      serviceSlug: serviceObj.slug,
      pricingModel: serviceObj.pricingModel,
      packageName: selectedPackage?.name || null,
      selectedOptions: breakdown.selectedOptionDetails || [],
      optionTotalMinor: Number(breakdown.optionTotalMinor || 0),
      currency: breakdown.currency,
      baseCurrency: baseBreakdown.currency,
      baseCurrencyTotalMinor: baseBreakdown.totalMinor,
      fxSnapshot,
      subtotalMinor: breakdown.subtotalMinor,
      addonTotalMinor: breakdown.addonTotalMinor,
      taxRateBps: serviceObj.taxRateBps,
      taxLabel: serviceObj.taxLabel,
      taxMinor: breakdown.taxMinor,
      totalMinor: breakdown.totalMinor,
      depositDueMinor: breakdown.depositDueMinor,
      capturedAt: now,
    }

    const initialOrderStatus =
      breakdown.totalMinor > 0 ? 'awaiting_payment' : 'confirmed'

    const stmts = [
      env.DB.prepare(
        `INSERT INTO service_orders (
          id, order_reference, tracking_token_hash, customer_id,
          customer_name, customer_email, customer_phone, customer_company,
          service_id, package_id, enquiry_id, pricing_snapshot_json,
          currency, subtotal_minor, addon_total_minor, discount_minor,
          tax_minor, total_minor, deposit_due_minor, amount_paid_minor,
          payment_arrangement, payment_status, order_status,
          delivery_expectations, customer_notes, next_required_action,
          consent_accepted, token_expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'unpaid', ?, ?, ?, ?, 1, ?, ?, ?)`
      ).bind(
        orderId,
        orderReference,
        trackingTokenHash,
        customerId,
        customerName,
        customerEmail,
        cleanSingleLine(body?.customerPhone, 40),
        cleanSingleLine(body?.customerCompany, 120),
        serviceObj.id,
        selectedPackage?.id || '',
        JSON.stringify(pricingSnapshot),
        breakdown.currency,
        breakdown.subtotalMinor,
        breakdown.addonTotalMinor,
        breakdown.discountMinor,
        breakdown.taxMinor,
        breakdown.totalMinor,
        breakdown.depositDueMinor,
        requestedArrangement,
        initialOrderStatus,
        selectedPackage?.deliveryTimeLabel || serviceObj.deliveryTimeLabel || '',
        cleanMultiline(body?.customerNotes, 2000),
        initialOrderStatus === 'awaiting_payment'
          ? 'Complete payment using your selected payment method.'
          : 'Order confirmed; kickoff details will follow.',
        tokenExpiresAt,
        now,
        now
      ),
      ...breakdown.items.map((item) =>
        env.DB.prepare(
          `INSERT INTO order_items (
            id, order_id, item_type, source_id, title, description,
            quantity, unit_price_minor, line_total_minor, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID().replace(/-/g, ''),
          orderId,
          item.itemType,
          item.sourceId,
          item.title,
          item.description,
          item.quantity,
          item.unitPriceMinor,
          item.lineTotalMinor,
          now
        )
      ),
      env.DB.prepare(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_type, actor_id, public_note, created_at
        ) VALUES (?, ?, '', ?, 'customer', ?, 'Order placed via guest checkout', ?)`
      ).bind(
        crypto.randomUUID().replace(/-/g, ''),
        orderId,
        initialOrderStatus,
        customerEmail,
        now
      ),
    ]

    if (Array.isArray(serviceObj.milestonesTemplate) && serviceObj.milestonesTemplate.length > 0) {
      serviceObj.milestonesTemplate.forEach((m, idx) => {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO order_milestones (
              id, order_id, title, description, amount_minor, currency, status, display_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
          ).bind(
            crypto.randomUUID().replace(/-/g, ''),
            orderId,
            cleanSingleLine(m.title, 120) || `Milestone ${idx + 1}`,
            cleanMultiline(m.description, 500),
            Math.max(0, Number(m.amountMinor || 0)),
            breakdown.currency,
            idx,
            now,
            now
          )
        )
      })
    }

    await env.DB.batch(stmts)

    // Record booking demand signal for self-learning pricing engine
    await recordPricingLearningSignal(env.DB, {
      serviceId: serviceObj.id,
      signalType: 'order_created',
      observedAmountMinor: baseBreakdown.totalMinor,
      currency: baseBreakdown.currency,
      weight: 1.0,
      metadata: { orderReference, displayCurrency: breakdown.currency },
    })

    const trackingUrl = `${url.origin}/orders/${rawTrackingToken}`
    const emailPayload = buildOrderCreatedEmail({
      customerName,
      orderReference,
      serviceTitle: pricingSnapshot.packageName
        ? `${pricingSnapshot.serviceTitle} (${pricingSnapshot.packageName})`
        : pricingSnapshot.serviceTitle,
      totalMinor: breakdown.totalMinor,
      currency: breakdown.currency,
      trackingUrl,
      paymentArrangement: requestedArrangement,
    })
    const emailRes = await sendTransactionalEmail(env, {
      to: customerEmail,
      subject: emailPayload.subject,
      text: emailPayload.text,
      templateKey: 'order_created',
      entityType: 'service_order',
      entityId: orderId,
    })

    return jsonResponse(
      {
        ok: true,
        order: {
          id: orderId,
          orderReference,
          orderStatus: initialOrderStatus,
          paymentStatus: 'unpaid',
          currency: breakdown.currency,
          totalMinor: breakdown.totalMinor,
          depositDueMinor: breakdown.depositDueMinor,
          trackingToken: rawTrackingToken,
          trackingUrl,
        },
        emailSent: emailRes.sent,
      },
      201
    )
  }

  // Private token-based customer order tracking (never exposes internal_notes!)
  const trackMatch = path.match(/^\/api\/orders\/track\/([A-Za-z0-9_-]{24,128})$/)
  if (trackMatch && request.method === 'GET') {
    const tokenHash = await sha256Hex(trackMatch[1])
    const order = await env.DB.prepare(
      'SELECT * FROM service_orders WHERE tracking_token_hash = ?'
    )
      .bind(tokenHash)
      .first()

    if (!order) {
      return jsonResponse({ error: 'Order tracking link not found.' }, 404)
    }
    if (order.token_revoked_at) {
      return jsonResponse({ error: 'This tracking link has been revoked.' }, 403)
    }
    if (order.token_expires_at && order.token_expires_at <= new Date().toISOString()) {
      return jsonResponse({ error: 'This tracking link has expired.' }, 403)
    }

    const [{ results: items }, { results: history }, { results: milestones }, { results: payments }] =
      await Promise.all([
        env.DB.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(order.id).all(),
        env.DB.prepare(
          'SELECT id, from_status, to_status, public_note, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at DESC'
        )
          .bind(order.id)
          .all(),
        env.DB.prepare(
          'SELECT id, title, description, amount_minor, currency, due_date, status FROM order_milestones WHERE order_id = ? ORDER BY display_order ASC'
        )
          .bind(order.id)
          .all(),
        env.DB.prepare(
          'SELECT id, provider, provider_reference, amount_minor, currency, payment_kind, status, instructions_text, receipt_media_id, paid_at, created_at FROM order_payments WHERE order_id = ? ORDER BY created_at DESC'
        )
          .bind(order.id)
          .all(),
      ])

    return jsonResponse({
      order: {
        orderReference: order.order_reference,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
        customerName: order.customer_name,
        pricingSnapshot: parseJsonObjectSafe(order.pricing_snapshot_json),
        currency: order.currency,
        subtotalMinor: Number(order.subtotal_minor || 0),
        addonTotalMinor: Number(order.addon_total_minor || 0),
        discountMinor: Number(order.discount_minor || 0),
        taxMinor: Number(order.tax_minor || 0),
        totalMinor: Number(order.total_minor || 0),
        depositDueMinor: Number(order.deposit_due_minor || 0),
        amountPaidMinor: Number(order.amount_paid_minor || 0),
        paymentArrangement: order.payment_arrangement,
        paymentStatus: order.payment_status,
        orderStatus: order.order_status,
        deliveryExpectations: order.delivery_expectations,
        customerNotes: order.customer_notes,
        nextRequiredAction: order.next_required_action,
        items: (items || []).map((i) => ({
          id: i.id,
          itemType: i.item_type,
          title: i.title,
          description: i.description,
          quantity: i.quantity,
          unitPriceMinor: Number(i.unit_price_minor || 0),
          lineTotalMinor: Number(i.line_total_minor || 0),
        })),
        milestones: (milestones || []).map((m) => ({
          id: m.id,
          title: m.title,
          description: m.description,
          amountMinor: Number(m.amount_minor || 0),
          currency: m.currency,
          dueDate: m.due_date,
          status: m.status,
        })),
        payments: (payments || []).map((p) => ({
          id: p.id,
          provider: p.provider,
          providerReference: p.provider_reference || '',
          amountMinor: Number(p.amount_minor || 0),
          currency: p.currency,
          paymentKind: p.payment_kind,
          status: p.status,
          instructionsText: p.instructions_text,
          receiptUploaded: Boolean(p.receipt_media_id),
          paidAt: p.paid_at,
          createdAt: p.created_at,
        })),
        history: (history || []).map((h) => ({
          id: h.id,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          note: h.public_note,
          createdAt: h.created_at,
        })),
      },
    })
  }

  return null
}

function validateAdminServicePayload(body) {
  const title = cleanSingleLine(body?.title, 180)
  if (!title) throw new Error('Service title is required.')

  const journeyType = VALID_JOURNEY_TYPES.has(body?.journeyType)
    ? body.journeyType
    : 'quote_request'
  const pricingModel = VALID_PRICING_MODELS.has(body?.pricingModel)
    ? body.pricingModel
    : 'custom_quote'
  const availabilityStatus = VALID_AVAILABILITY_STATUSES.has(body?.availabilityStatus)
    ? body.availabilityStatus
    : 'available'
  const publicationStatus = VALID_PUB_STATUSES.has(body?.publicationStatus)
    ? body.publicationStatus
    : 'draft'

  const heroImageUrl = cleanSingleLine(body?.heroImageUrl, 300)
  if (heroImageUrl && !isSafeMediaOrLinkUrl(heroImageUrl, false)) {
    throw new Error('Hero image URL uses an unsafe protocol.')
  }
  const externalCheckoutUrl = cleanSingleLine(body?.externalCheckoutUrl, 300)
  if (externalCheckoutUrl && !isSafeMediaOrLinkUrl(externalCheckoutUrl, false)) {
    throw new Error('External checkout URL uses an unsafe protocol.')
  }

  return {
    categoryId: cleanSingleLine(body?.categoryId, 64),
    title,
    tagline: cleanSingleLine(body?.tagline, 200),
    plainEnglishSummary: cleanMultiline(body?.plainEnglishSummary, 1000),
    shortDescription: cleanMultiline(body?.shortDescription, 1000),
    detailedDescription: cleanMultiline(body?.detailedDescription, 6000),
    benefits: cleanStringList(body?.benefits, 20, 240),
    deliverables: cleanStringList(body?.deliverables, 25, 240),
    scopeOfWork: cleanMultiline(body?.scopeOfWork, 4000),
    clientRequirements: cleanStringList(body?.clientRequirements, 20, 240),
    faqs: Array.isArray(body?.faqs)
      ? body.faqs
          .filter((f) => f && f.question)
          .slice(0, 20)
          .map((f) => ({
            question: cleanSingleLine(f.question, 220),
            answer: cleanMultiline(f.answer, 1200),
          }))
      : [],
    relatedServiceIds: cleanStringList(body?.relatedServiceIds, 12, 64),
    relatedProjectIds: cleanStringList(body?.relatedProjectIds, 12, 64),
    relatedSkillNames: cleanStringList(body?.relatedSkillNames, 20, 80),
    relatedCredentialIds: cleanStringList(body?.relatedCredentialIds, 12, 64),
    media: Array.isArray(body?.media) ? body.media.slice(0, 12) : [],
    heroImageUrl,
    journeyType,
    supportedJourneys: cleanStringList(
      body?.supportedJourneys?.length ? body.supportedJourneys : [journeyType],
      5,
      40
    ).filter((j) => VALID_JOURNEY_TYPES.has(j)),
    pricingModel,
    supportedPricingModels: cleanStringList(
      body?.supportedPricingModels?.length ? body.supportedPricingModels : [pricingModel],
      11,
      40
    ).filter((p) => VALID_PRICING_MODELS.has(p)),
    currency: normalizeCurrency(body?.currency),
    basePriceMinor: Math.max(0, Math.round(Number(body?.basePriceMinor || 0))),
    minPriceMinor: Math.max(0, Math.round(Number(body?.minPriceMinor || 0))),
    maxPriceMinor: Math.max(0, Math.round(Number(body?.maxPriceMinor || 0))),
    billingUnit: cleanSingleLine(body?.billingUnit, 40),
    billingInterval: cleanSingleLine(body?.billingInterval, 40),
    depositType: ['none', 'fixed', 'percent'].includes(body?.depositType)
      ? body.depositType
      : 'none',
    depositValue: Math.max(0, Math.round(Number(body?.depositValue || 0))),
    milestonesTemplate: Array.isArray(body?.milestonesTemplate)
      ? body.milestonesTemplate.slice(0, 12)
      : [],
    taxRateBps: Math.max(0, Math.min(5000, Math.round(Number(body?.taxRateBps || 0)))),
    taxLabel: cleanSingleLine(body?.taxLabel, 60),
    priceVisible: body?.priceVisible !== false,
    priceValidityNote: cleanSingleLine(body?.priceValidityNote, 200),
    pricingNotes: cleanMultiline(body?.pricingNotes, 1000),
    externalCheckoutUrl,
    deliveryTimeLabel: cleanSingleLine(body?.deliveryTimeLabel, 120),
    revisionsLabel: cleanSingleLine(body?.revisionsLabel, 120),
    availabilityStatus,
    availabilityNote: cleanSingleLine(body?.availabilityNote, 240),
    consultationDurationMin: Math.max(
      15,
      Math.min(240, Math.round(Number(body?.consultationDurationMin || 45)))
    ),
    ctaLabel: cleanSingleLine(body?.ctaLabel, 60),
    seoTitle: cleanSingleLine(body?.seoTitle, 110),
    seoDescription: cleanSingleLine(body?.seoDescription, 200),
    publicationStatus,
    visible: body?.visible !== false,
    featured: Boolean(body?.featured),
    autoPricingEnabled: Boolean(body?.autoPricingEnabled),
    marketBenchmarkLowMinor: Math.max(0, Math.round(Number(body?.marketBenchmarkLowMinor || 0))),
    marketBenchmarkMedianMinor: Math.max(0, Math.round(Number(body?.marketBenchmarkMedianMinor || 0))),
    marketBenchmarkHighMinor: Math.max(0, Math.round(Number(body?.marketBenchmarkHighMinor || 0))),
    displayOrder: Number.isFinite(Number(body?.displayOrder)) ? Number(body.displayOrder) : 0,
  }
}

export async function handleAdminServiceRoutes(
  request,
  env,
  url,
  ctx,
  session,
  { purgePublicEdgeCache }
) {
  const path = url.pathname
  if (
    !path.startsWith('/api/admin/services') &&
    !path.startsWith('/api/admin/orders') &&
    !path.startsWith('/api/admin/customers') &&
    !path.startsWith('/api/admin/enquiries') &&
    !path.startsWith('/api/admin/consultations')
  ) {
    return null
  }

  await ensureServicesSchema(env.DB)

  // Overview list for Admin Services Workspace
  if (path === '/api/admin/services' && request.method === 'GET') {
    const denied = requirePermission(session, 'services:read')
    if (denied) return denied

    const [{ results: cats }, { results: svcs }, { results: pkgs }, { results: addons }, { results: rules }] =
      await Promise.all([
        env.DB.prepare('SELECT * FROM service_categories ORDER BY display_order ASC, name ASC').all(),
        env.DB.prepare('SELECT * FROM services ORDER BY deleted_at ASC, display_order ASC, created_at DESC').all(),
        env.DB.prepare('SELECT * FROM service_packages ORDER BY display_order ASC').all(),
        env.DB.prepare('SELECT * FROM service_addons ORDER BY display_order ASC').all(),
        env.DB.prepare('SELECT * FROM service_availability_rules ORDER BY weekday ASC, start_time ASC').all(),
      ])

    const catMap = new Map((cats || []).map((c) => [c.id, c]))
    const pkgsBySvc = new Map()
    for (const p of pkgs || []) {
      if (!pkgsBySvc.has(p.service_id)) pkgsBySvc.set(p.service_id, [])
      pkgsBySvc.get(p.service_id).push(serializePackage(p))
    }
    const addonsBySvc = new Map()
    for (const a of addons || []) {
      if (!addonsBySvc.has(a.service_id)) addonsBySvc.set(a.service_id, [])
      addonsBySvc.get(a.service_id).push(serializeAddon(a))
    }

    return jsonResponse({
      categories: (cats || []).map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        description: c.description,
        icon: c.icon,
        displayOrder: Number(c.display_order || 0),
        visible: Boolean(c.is_visible),
      })),
      services: (svcs || []).map((s) =>
        serializeService(s, {
          category: catMap.get(s.category_id) || null,
          packages: pkgsBySvc.get(s.id) || [],
          addons: addonsBySvc.get(s.id) || [],
          admin: true,
        })
      ),
      availabilityRules: (rules || []).map((r) => ({
        id: r.id,
        serviceId: r.service_id,
        weekday: r.weekday,
        specificDate: r.specific_date,
        startTime: r.start_time,
        endTime: r.end_time,
        timezone: r.timezone,
        slotDurationMin: Number(r.slot_duration_min || 45),
        isBlocked: Boolean(r.is_blocked),
        isActive: Boolean(r.is_active),
      })),
    })
  }

  // Categories CRUD
  if (path === '/api/admin/services/categories' && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const name = cleanSingleLine(parsed.data?.name, 80)
    if (!name) return jsonResponse({ error: 'Category name is required.' }, 400)
    const id = crypto.randomUUID().replace(/-/g, '')
    const slug = await createUniqueTableSlug(env.DB, 'service_categories', name, '', 'cat')
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO service_categories (id, slug, name, description, icon, display_order, is_visible, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        slug,
        name,
        cleanMultiline(parsed.data?.description, 400),
        cleanSingleLine(parsed.data?.icon, 40),
        Number(parsed.data?.displayOrder || 0),
        parsed.data?.visible !== false ? 1 : 0,
        now,
        now
      )
      .run()

    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, category: { id, slug, name } }, 201)
  }

  const catMatch = path.match(/^\/api\/admin\/services\/categories\/([a-zA-Z0-9-]+)$/)
  if (catMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM service_categories WHERE id = ?').bind(catMatch[1]).run()
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

  // Create Service
  if (path === '/api/admin/services' && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    let data
    try {
      data = validateAdminServicePayload(parsed.data)
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const id = crypto.randomUUID().replace(/-/g, '')
    const slug = await createUniqueTableSlug(
      env.DB,
      'services',
      parsed.data?.slug || data.title,
      '',
      'svc'
    )
    const now = new Date().toISOString()
    const publishedAt = data.publicationStatus === 'published' ? now : ''

    await env.DB.prepare(
      `INSERT INTO services (
        id, slug, category_id, title, tagline, short_description, detailed_description,
        benefits_json, deliverables_json, scope_of_work, client_requirements_json, faqs_json,
        related_service_ids_json, related_project_ids_json, related_skill_names_json,
        related_credential_ids_json, media_json, hero_image_url, journey_type,
        supported_journeys_json, pricing_model, supported_pricing_models_json,
        currency, base_price_minor, min_price_minor, max_price_minor,
        billing_unit, billing_interval, deposit_type, deposit_value,
        milestones_template_json, tax_rate_bps, tax_label, price_visible,
        price_validity_note, pricing_notes, external_checkout_url,
        delivery_time_label, revisions_label, availability_status, availability_note,
        consultation_duration_min, cta_label, seo_title, seo_description,
        publication_status, is_visible, is_featured, display_order,
        published_at, created_at, updated_at,
        plain_english_summary, auto_pricing_enabled,
        market_benchmark_low_minor, market_benchmark_median_minor, market_benchmark_high_minor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        slug,
        data.categoryId,
        data.title,
        data.tagline,
        data.shortDescription,
        data.detailedDescription,
        JSON.stringify(data.benefits),
        JSON.stringify(data.deliverables),
        data.scopeOfWork,
        JSON.stringify(data.clientRequirements),
        JSON.stringify(data.faqs),
        JSON.stringify(data.relatedServiceIds),
        JSON.stringify(data.relatedProjectIds),
        JSON.stringify(data.relatedSkillNames),
        JSON.stringify(data.relatedCredentialIds),
        JSON.stringify(data.media),
        data.heroImageUrl,
        data.journeyType,
        JSON.stringify(data.supportedJourneys),
        data.pricingModel,
        JSON.stringify(data.supportedPricingModels),
        data.currency,
        data.basePriceMinor,
        data.minPriceMinor,
        data.maxPriceMinor,
        data.billingUnit,
        data.billingInterval,
        data.depositType,
        data.depositValue,
        JSON.stringify(data.milestonesTemplate),
        data.taxRateBps,
        data.taxLabel,
        data.priceVisible ? 1 : 0,
        data.priceValidityNote,
        data.pricingNotes,
        data.externalCheckoutUrl,
        data.deliveryTimeLabel,
        data.revisionsLabel,
        data.availabilityStatus,
        data.availabilityNote,
        data.consultationDurationMin,
        data.ctaLabel,
        data.seoTitle,
        data.seoDescription,
        data.publicationStatus,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.displayOrder,
        publishedAt,
        now,
        now,
        data.plainEnglishSummary,
        data.autoPricingEnabled ? 1 : 0,
        data.marketBenchmarkLowMinor,
        data.marketBenchmarkMedianMinor,
        data.marketBenchmarkHighMinor
      )
      .run()

    await env.DB.prepare(
      `INSERT INTO service_price_history (id, service_id, pricing_model, currency, base_price_minor, min_price_minor, max_price_minor, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Initial price configuration', ?, ?)`
    )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        id,
        data.pricingModel,
        data.currency,
        data.basePriceMinor,
        data.minPriceMinor,
        data.maxPriceMinor,
        session?.sub || 'owner',
        now
      )
      .run()

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'service.create',
      entityType: 'service',
      entityId: id,
      summary: `Created service "${data.title}" (${data.publicationStatus})`,
    })
    if (data.publicationStatus === 'published') purgePublicEdgeCache(url.origin, env, ctx)

    const row = await env.DB.prepare('SELECT * FROM services WHERE id = ?').bind(id).first()
    return jsonResponse({ ok: true, service: serializeService(row, { admin: true }) }, 201)
  }

  // Update / Archive Service
  const svcMatch = path.match(/^\/api\/admin\/services\/([a-zA-Z0-9-]+)$/)
  if (svcMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const svcId = svcMatch[1]
    const existing = await env.DB.prepare('SELECT * FROM services WHERE id = ?').bind(svcId).first()
    if (!existing) return jsonResponse({ error: 'Service not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const merged = {
      ...serializeService(existing, { admin: true }),
      ...parsed.data,
    }
    const data = validateAdminServicePayload(merged)
    const now = new Date().toISOString()
    const slug = parsed.data?.slug
      ? await createUniqueTableSlug(env.DB, 'services', parsed.data.slug, svcId, 'svc')
      : existing.slug
    const publishedAt =
      data.publicationStatus === 'published' ? existing.published_at || now : existing.published_at

    await env.DB.prepare(
      `UPDATE services SET
        slug = ?, category_id = ?, title = ?, tagline = ?, short_description = ?, detailed_description = ?,
        benefits_json = ?, deliverables_json = ?, scope_of_work = ?, client_requirements_json = ?, faqs_json = ?,
        related_service_ids_json = ?, related_project_ids_json = ?, related_skill_names_json = ?,
        related_credential_ids_json = ?, media_json = ?, hero_image_url = ?, journey_type = ?,
        supported_journeys_json = ?, pricing_model = ?, supported_pricing_models_json = ?,
        currency = ?, base_price_minor = ?, min_price_minor = ?, max_price_minor = ?,
        billing_unit = ?, billing_interval = ?, deposit_type = ?, deposit_value = ?,
        milestones_template_json = ?, tax_rate_bps = ?, tax_label = ?, price_visible = ?,
        price_validity_note = ?, pricing_notes = ?, external_checkout_url = ?,
        delivery_time_label = ?, revisions_label = ?, availability_status = ?, availability_note = ?,
        consultation_duration_min = ?, cta_label = ?, seo_title = ?, seo_description = ?,
        publication_status = ?, is_visible = ?, is_featured = ?, display_order = ?,
        plain_english_summary = ?, auto_pricing_enabled = ?,
        market_benchmark_low_minor = ?, market_benchmark_median_minor = ?, market_benchmark_high_minor = ?,
        published_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        slug,
        data.categoryId,
        data.title,
        data.tagline,
        data.shortDescription,
        data.detailedDescription,
        JSON.stringify(data.benefits),
        JSON.stringify(data.deliverables),
        data.scopeOfWork,
        JSON.stringify(data.clientRequirements),
        JSON.stringify(data.faqs),
        JSON.stringify(data.relatedServiceIds),
        JSON.stringify(data.relatedProjectIds),
        JSON.stringify(data.relatedSkillNames),
        JSON.stringify(data.relatedCredentialIds),
        JSON.stringify(data.media),
        data.heroImageUrl,
        data.journeyType,
        JSON.stringify(data.supportedJourneys),
        data.pricingModel,
        JSON.stringify(data.supportedPricingModels),
        data.currency,
        data.basePriceMinor,
        data.minPriceMinor,
        data.maxPriceMinor,
        data.billingUnit,
        data.billingInterval,
        data.depositType,
        data.depositValue,
        JSON.stringify(data.milestonesTemplate),
        data.taxRateBps,
        data.taxLabel,
        data.priceVisible ? 1 : 0,
        data.priceValidityNote,
        data.pricingNotes,
        data.externalCheckoutUrl,
        data.deliveryTimeLabel,
        data.revisionsLabel,
        data.availabilityStatus,
        data.availabilityNote,
        data.consultationDurationMin,
        data.ctaLabel,
        data.seoTitle,
        data.seoDescription,
        data.publicationStatus,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.displayOrder,
        data.plainEnglishSummary,
        data.autoPricingEnabled ? 1 : 0,
        data.marketBenchmarkLowMinor,
        data.marketBenchmarkMedianMinor,
        data.marketBenchmarkHighMinor,
        publishedAt,
        now,
        svcId
      )
      .run()

    if (
      existing.base_price_minor !== data.basePriceMinor ||
      existing.min_price_minor !== data.minPriceMinor ||
      existing.max_price_minor !== data.maxPriceMinor ||
      existing.currency !== data.currency ||
      existing.pricing_model !== data.pricingModel
    ) {
      await env.DB.prepare(
        `INSERT INTO service_price_history (id, service_id, pricing_model, currency, base_price_minor, min_price_minor, max_price_minor, note, actor_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID().replace(/-/g, ''),
          svcId,
          data.pricingModel,
          data.currency,
          data.basePriceMinor,
          data.minPriceMinor,
          data.maxPriceMinor,
          cleanSingleLine(parsed.data?.priceChangeNote, 160) || 'Admin price update',
          session?.sub || 'owner',
          now
        )
        .run()
    }

    const updated = await env.DB.prepare('SELECT * FROM services WHERE id = ?').bind(svcId).first()
    await env.DB.prepare(
      `INSERT INTO service_revisions (id, service_id, snapshot_json, change_summary, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        svcId,
        JSON.stringify(serializeService(updated, { admin: true })),
        cleanSingleLine(parsed.data?.changeSummary, 160) || 'Updated service',
        session?.sub || 'owner',
        now
      )
      .run()

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'service.update',
      entityType: 'service',
      entityId: svcId,
      summary: `Updated service "${data.title}" (${data.publicationStatus})`,
    })
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, service: serializeService(updated, { admin: true }) })
  }

  if (svcMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const now = new Date().toISOString()
    await env.DB.prepare(
      `UPDATE services SET deleted_at = ?, publication_status = 'archived', updated_at = ? WHERE id = ?`
    )
      .bind(now, now, svcMatch[1])
      .run()
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

  // Packages CRUD
  const pkgCreateMatch = path.match(/^\/api\/admin\/services\/([a-zA-Z0-9-]+)\/packages$/)
  if (pkgCreateMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const name = cleanSingleLine(parsed.data?.name, 120)
    if (!name) return jsonResponse({ error: 'Package name is required.' }, 400)
    const id = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO service_packages (
        id, service_id, name, slug, description, features_json, deliverables_json,
        delivery_time_label, revisions_label, currency, price_minor,
        is_available, is_recommended, display_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        pkgCreateMatch[1],
        name,
        cleanSingleLine(parsed.data?.slug, 80) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        cleanMultiline(parsed.data?.description, 1000),
        JSON.stringify(cleanStringList(parsed.data?.features, 20, 200)),
        JSON.stringify(cleanStringList(parsed.data?.deliverables, 20, 200)),
        cleanSingleLine(parsed.data?.deliveryTimeLabel, 100),
        cleanSingleLine(parsed.data?.revisionsLabel, 100),
        normalizeCurrency(parsed.data?.currency),
        Math.max(0, Math.round(Number(parsed.data?.priceMinor || 0))),
        parsed.data?.isAvailable !== false ? 1 : 0,
        parsed.data?.isRecommended ? 1 : 0,
        Number(parsed.data?.displayOrder || 0),
        now,
        now
      )
      .run()

    purgePublicEdgeCache(url.origin, env, ctx)
    const row = await env.DB.prepare('SELECT * FROM service_packages WHERE id = ?').bind(id).first()
    return jsonResponse({ ok: true, package: serializePackage(row) }, 201)
  }

  const pkgDeleteMatch = path.match(/^\/api\/admin\/services\/packages\/([a-zA-Z0-9-]+)$/)
  if (pkgDeleteMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM service_packages WHERE id = ?').bind(pkgDeleteMatch[1]).run()
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

  // Add-ons CRUD
  const addonCreateMatch = path.match(/^\/api\/admin\/services\/([a-zA-Z0-9-]+)\/addons$/)
  if (addonCreateMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const name = cleanSingleLine(parsed.data?.name, 120)
    if (!name) return jsonResponse({ error: 'Add-on name is required.' }, 400)
    const id = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO service_addons (
        id, service_id, name, description, pricing_model, currency, price_minor,
        is_required, allow_quantity, max_quantity, compatible_package_ids_json,
        is_available, display_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        addonCreateMatch[1],
        name,
        cleanMultiline(parsed.data?.description, 600),
        ['fixed', 'hourly', 'daily', 'percentage'].includes(parsed.data?.pricingModel)
          ? parsed.data.pricingModel
          : 'fixed',
        normalizeCurrency(parsed.data?.currency),
        Math.max(0, Math.round(Number(parsed.data?.priceMinor || 0))),
        parsed.data?.isRequired ? 1 : 0,
        parsed.data?.allowQuantity ? 1 : 0,
        Math.max(1, Math.min(100, Number(parsed.data?.maxQuantity || 10))),
        JSON.stringify(cleanStringList(parsed.data?.compatiblePackageIds, 20, 64)),
        parsed.data?.isAvailable !== false ? 1 : 0,
        Number(parsed.data?.displayOrder || 0),
        now,
        now
      )
      .run()

    purgePublicEdgeCache(url.origin, env, ctx)
    const row = await env.DB.prepare('SELECT * FROM service_addons WHERE id = ?').bind(id).first()
    return jsonResponse({ ok: true, addon: serializeAddon(row) }, 201)
  }

  const addonDeleteMatch = path.match(/^\/api\/admin\/services\/addons\/([a-zA-Z0-9-]+)$/)
  if (addonDeleteMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM service_addons WHERE id = ?').bind(addonDeleteMatch[1]).run()
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

  // Availability Rules CRUD
  if (path === '/api/admin/services/availability' && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const id = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()
    await env.DB.prepare(
      `INSERT INTO service_availability_rules (
        id, service_id, weekday, specific_date, start_time, end_time,
        timezone, slot_duration_min, is_blocked, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
      .bind(
        id,
        cleanSingleLine(parsed.data?.serviceId, 64),
        Number.isInteger(Number(parsed.data?.weekday)) ? Number(parsed.data.weekday) : -1,
        cleanSingleLine(parsed.data?.specificDate, 20),
        cleanSingleLine(parsed.data?.startTime, 10) || '09:00',
        cleanSingleLine(parsed.data?.endTime, 10) || '17:00',
        cleanSingleLine(parsed.data?.timezone, 60) || 'UTC',
        Math.max(15, Math.min(240, Number(parsed.data?.slotDurationMin || 45))),
        parsed.data?.isBlocked ? 1 : 0,
        now,
        now
      )
      .run()

    return jsonResponse({ ok: true, id }, 201)
  }

  const availDelMatch = path.match(/^\/api\/admin\/services\/availability\/([a-zA-Z0-9-]+)$/)
  if (availDelMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM service_availability_rules WHERE id = ?')
      .bind(availDelMatch[1])
      .run()
    return jsonResponse({ ok: true })
  }

  // Enquiries & Quotations Management
  if (path === '/api/admin/enquiries' && request.method === 'GET') {
    const denied = requirePermission(session, 'orders:read')
    if (denied) return denied
    const { results } = await env.DB.prepare(
      'SELECT * FROM service_enquiries ORDER BY created_at DESC LIMIT 200'
    ).all()
    return jsonResponse({
      enquiries: (results || []).map((e) => ({
        id: e.id,
        referenceCode: e.reference_code,
        enquiryType: e.enquiry_type,
        serviceId: e.service_id,
        packageId: e.package_id,
        customerName: e.customer_name,
        customerEmail: e.customer_email,
        customerPhone: e.customer_phone,
        company: e.company,
        projectDescription: e.project_description,
        requirementsText: e.requirements_text,
        budgetRange: e.budget_range,
        preferredTimeline: e.preferred_timeline,
        status: e.status,
        quotedAmountMinor: Number(e.quoted_amount_minor || 0),
        quotedCurrency: e.quoted_currency,
        adminNotes: e.admin_notes,
        customerResponseNote: e.customer_response_note,
        convertedOrderId: e.converted_order_id,
        createdAt: e.created_at,
        updatedAt: e.updated_at,
      })),
    })
  }

  const enqMatch = path.match(/^\/api\/admin\/enquiries\/([a-zA-Z0-9-]+)$/)
  if (enqMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'orders:write')
    if (denied) return denied
    const existing = await env.DB.prepare('SELECT * FROM service_enquiries WHERE id = ?')
      .bind(enqMatch[1])
      .first()
    if (!existing) return jsonResponse({ error: 'Enquiry not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const now = new Date().toISOString()

    const status = cleanSingleLine(parsed.data?.status, 40) || existing.status
    const quotedAmountMinor =
      parsed.data?.quotedAmountMinor !== undefined
        ? Math.max(0, Math.round(Number(parsed.data.quotedAmountMinor || 0)))
        : existing.quoted_amount_minor
    const quotedCurrency = parsed.data?.quotedCurrency
      ? normalizeCurrency(parsed.data.quotedCurrency)
      : existing.quoted_currency
    const adminNotes =
      typeof parsed.data?.adminNotes === 'string'
        ? cleanMultiline(parsed.data.adminNotes, 3000)
        : existing.admin_notes
    const customerResponseNote =
      typeof parsed.data?.customerResponseNote === 'string'
        ? cleanMultiline(parsed.data.customerResponseNote, 3000)
        : existing.customer_response_note

    await env.DB.prepare(
      `UPDATE service_enquiries
       SET status = ?, quoted_amount_minor = ?, quoted_currency = ?,
           admin_notes = ?, customer_response_note = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        status,
        quotedAmountMinor,
        quotedCurrency,
        adminNotes,
        customerResponseNote,
        now,
        existing.id
      )
      .run()

    if (existing.service_id && (status === 'converted' || status === 'quoted' || status === 'declined')) {
      await recordPricingLearningSignal(env.DB, {
        serviceId: existing.service_id,
        signalType: status === 'declined' ? 'quote_declined' : 'quote_accepted',
        observedAmountMinor: quotedAmountMinor,
        currency: quotedCurrency,
        weight: status === 'converted' ? 1.2 : 0.9,
        metadata: { referenceCode: existing.reference_code, status },
      })
    }

    if (parsed.data?.notifyCustomer && existing.customer_email) {
      await sendTransactionalEmail(env, {
        to: existing.customer_email,
        subject: `Update on your request (${existing.reference_code}) — Samuel John-Ibro`,
        text: [
          `Hi ${existing.customer_name},`,
          '',
          `Status: ${status}`,
          ...(quotedAmountMinor > 0
            ? [`Quoted Amount: ${quotedCurrency} ${(quotedAmountMinor / 100).toFixed(2)}`]
            : []),
          ...(customerResponseNote ? ['', customerResponseNote] : []),
          '',
          'Best regards,',
          'Samuel John-Ibro',
        ].join('\n'),
        templateKey: 'enquiry_update',
        entityType: 'service_enquiry',
        entityId: existing.id,
      })
    }

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'enquiry.update',
      entityType: 'service_enquiry',
      entityId: existing.id,
      summary: `Updated enquiry ${existing.reference_code} -> ${status}`,
    })
    return jsonResponse({ ok: true })
  }

  // Consultations management
  if (path === '/api/admin/consultations' && request.method === 'GET') {
    const denied = requirePermission(session, 'orders:read')
    if (denied) return denied
    const { results } = await env.DB.prepare(
      'SELECT * FROM consultations ORDER BY scheduled_date DESC, start_time DESC LIMIT 200'
    ).all()
    return jsonResponse({
      consultations: (results || []).map((c) => ({
        id: c.id,
        referenceCode: c.reference_code,
        serviceId: c.service_id,
        customerName: c.customer_name,
        customerEmail: c.customer_email,
        customerPhone: c.customer_phone,
        consultationType: c.consultation_type,
        scheduledDate: c.scheduled_date,
        startTime: c.start_time,
        endTime: c.end_time,
        timezone: c.timezone,
        topic: c.topic,
        notes: c.notes,
        status: c.status,
        meetingUrl: c.meeting_url,
        cancellationReason: c.cancellation_reason,
        createdAt: c.created_at,
      })),
    })
  }

  const conMatch = path.match(/^\/api\/admin\/consultations\/([a-zA-Z0-9-]+)$/)
  if (conMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'orders:write')
    if (denied) return denied
    const existing = await env.DB.prepare('SELECT * FROM consultations WHERE id = ?')
      .bind(conMatch[1])
      .first()
    if (!existing) return jsonResponse({ error: 'Consultation not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const now = new Date().toISOString()

    const status = cleanSingleLine(parsed.data?.status, 40) || existing.status
    const meetingUrl =
      typeof parsed.data?.meetingUrl === 'string'
        ? cleanSingleLine(parsed.data.meetingUrl, 300)
        : existing.meeting_url
    const cancellationReason =
      typeof parsed.data?.cancellationReason === 'string'
        ? cleanMultiline(parsed.data.cancellationReason, 400)
        : existing.cancellation_reason

    await env.DB.prepare(
      `UPDATE consultations SET status = ?, meeting_url = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?`
    )
      .bind(status, meetingUrl, cancellationReason, now, existing.id)
      .run()

    if (existing.service_id && (status === 'completed' || status === 'cancelled')) {
      await recordPricingLearningSignal(env.DB, {
        serviceId: existing.service_id,
        signalType: status === 'completed' ? 'consultation_booked' : 'quote_declined',
        weight: status === 'completed' ? 0.8 : 0.5,
        metadata: { referenceCode: existing.reference_code, status },
      })
    }

    if (parsed.data?.notifyCustomer && existing.customer_email) {
      const mail = buildConsultationEmail({
        customerName: existing.customer_name,
        referenceCode: existing.reference_code,
        serviceTitle: existing.topic || 'Consultation',
        scheduledDate: existing.scheduled_date,
        startTime: existing.start_time,
        endTime: existing.end_time,
        timezone: existing.timezone,
        status,
        meetingUrl,
      })
      await sendTransactionalEmail(env, {
        to: existing.customer_email,
        subject: mail.subject,
        text: mail.text,
        templateKey: 'consultation_update',
        entityType: 'consultation',
        entityId: existing.id,
      })
    }

    return jsonResponse({ ok: true })
  }

  // Orders & Customers Management
  if (path === '/api/admin/customers' && request.method === 'GET') {
    const denied = requirePermission(session, 'orders:read')
    if (denied) return denied
    const { results } = await env.DB.prepare(
      'SELECT * FROM customers ORDER BY updated_at DESC LIMIT 250'
    ).all()
    return jsonResponse({ customers: results || [] })
  }

  if (path === '/api/admin/orders' && request.method === 'GET') {
    const denied = requirePermission(session, 'orders:read')
    if (denied) return denied

    const [{ results: orders }, { results: payments }] = await Promise.all([
      env.DB.prepare('SELECT * FROM service_orders ORDER BY created_at DESC LIMIT 200').all(),
      env.DB.prepare('SELECT * FROM order_payments ORDER BY created_at DESC').all(),
    ])

    const paymentsByOrder = new Map()
    for (const p of payments || []) {
      if (!paymentsByOrder.has(p.order_id)) paymentsByOrder.set(p.order_id, [])
      paymentsByOrder.get(p.order_id).push({
        id: p.id,
        provider: p.provider,
        providerReference: p.provider_reference,
        amountMinor: Number(p.amount_minor || 0),
        currency: p.currency,
        paymentKind: p.payment_kind,
        status: p.status,
        verifiedServerSide: Boolean(p.verified_server_side),
        receiptMediaId: p.receipt_media_id || '',
        rawMetadata: parseJsonObjectSafe(p.raw_metadata_json, {}),
        paidAt: p.paid_at,
        createdAt: p.created_at,
      })
    }

    return jsonResponse({
      orders: (orders || []).map((o) => ({
        id: o.id,
        orderReference: o.order_reference,
        customerName: o.customer_name,
        customerEmail: o.customer_email,
        customerPhone: o.customer_phone,
        customerCompany: o.customer_company,
        serviceId: o.service_id,
        pricingSnapshot: parseJsonObjectSafe(o.pricing_snapshot_json),
        currency: o.currency,
        totalMinor: Number(o.total_minor || 0),
        depositDueMinor: Number(o.deposit_due_minor || 0),
        amountPaidMinor: Number(o.amount_paid_minor || 0),
        paymentArrangement: o.payment_arrangement,
        paymentStatus: o.payment_status,
        orderStatus: o.order_status,
        deliveryExpectations: o.delivery_expectations,
        customerNotes: o.customer_notes,
        internalNotes: o.internal_notes,
        nextRequiredAction: o.next_required_action,
        tokenRevokedAt: o.token_revoked_at,
        payments: paymentsByOrder.get(o.id) || [],
        createdAt: o.created_at,
        updatedAt: o.updated_at,
      })),
    })
  }

  const orderUpdateMatch = path.match(/^\/api\/admin\/orders\/([a-zA-Z0-9-]+)$/)
  if (orderUpdateMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'orders:write')
    if (denied) return denied
    const order = await env.DB.prepare('SELECT * FROM service_orders WHERE id = ?')
      .bind(orderUpdateMatch[1])
      .first()
    if (!order) return jsonResponse({ error: 'Order not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data
    const now = new Date().toISOString()

    const nextOrderStatus = body?.orderStatus || order.order_status
    if (!VALID_ORDER_STATUSES.has(nextOrderStatus)) {
      return jsonResponse({ error: 'Invalid order status.' }, 400)
    }
    if (!canTransitionOrderStatus(order.order_status, nextOrderStatus)) {
      return jsonResponse(
        { error: `Transition from "${order.order_status}" to "${nextOrderStatus}" is not permitted.` },
        400
      )
    }

    const internalNotes =
      typeof body?.internalNotes === 'string'
        ? cleanMultiline(body.internalNotes, 3000)
        : order.internal_notes
    const nextAction =
      typeof body?.nextRequiredAction === 'string'
        ? cleanSingleLine(body.nextRequiredAction, 240)
        : order.next_required_action

    let newTrackingToken = ''
    let trackingTokenHash = order.tracking_token_hash
    let tokenRevokedAt = order.token_revoked_at
    if (body?.revokeToken) {
      tokenRevokedAt = now
    } else if (body?.rotateTrackingToken) {
      newTrackingToken = generateRandomToken(32)
      trackingTokenHash = await sha256Hex(newTrackingToken)
      tokenRevokedAt = ''
    }

    await env.DB.prepare(
      `UPDATE service_orders
       SET order_status = ?, internal_notes = ?, next_required_action = ?,
           tracking_token_hash = ?, token_revoked_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        nextOrderStatus,
        internalNotes,
        nextAction,
        trackingTokenHash,
        tokenRevokedAt,
        now,
        order.id
      )
      .run()

    if (nextOrderStatus !== order.order_status || body?.publicNote) {
      await env.DB.prepare(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_type, actor_id, public_note, internal_note, created_at
        ) VALUES (?, ?, ?, ?, 'admin', ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID().replace(/-/g, ''),
          order.id,
          order.order_status,
          nextOrderStatus,
          session?.sub || 'owner',
          cleanMultiline(body?.publicNote, 1000),
          cleanMultiline(body?.internalNote, 1000),
          now
        )
        .run()

      if (body?.notifyCustomer && order.customer_email) {
        const trackingUrl = newTrackingToken
          ? `${url.origin}/orders/${newTrackingToken}`
          : `${url.origin}/services`
        const mail = buildOrderStatusUpdateEmail({
          customerName: order.customer_name,
          orderReference: order.order_reference,
          newStatus: nextOrderStatus,
          publicNote: cleanMultiline(body?.publicNote, 1000),
          trackingUrl,
        })
        await sendTransactionalEmail(env, {
          to: order.customer_email,
          subject: mail.subject,
          text: mail.text,
          templateKey: 'order_status_update',
          entityType: 'service_order',
          entityId: order.id,
        })
      }
    }

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'order.update',
      entityType: 'service_order',
      entityId: order.id,
      summary: `Order ${order.order_reference}: ${order.order_status} -> ${nextOrderStatus}`,
    })

    return jsonResponse({
      ok: true,
      ...(newTrackingToken ? { trackingToken: newTrackingToken } : {}),
    })
  }

  return null
}
