/**
 * Private Business Resource Register, Cost History, Service Allocations & Pricing Intelligence.
 * Strictly admin-only. Never modifies published service prices or historical orders automatically.
 */

import { recordAuditLog, requirePermission } from './security.js'
import {
  cleanMultiline,
  cleanSingleLine,
  isValidIsoDate,
  jsonResponse,
  normalizeCurrency,
  readJsonBody,
} from './shared.js'

export const RESOURCE_CATEGORIES = [
  'software_subscription',
  'hosting',
  'domain',
  'api',
  'equipment',
  'hardware',
  'contractor',
  'operational_service',
  'marketing',
  'other',
]

export const VALID_RESOURCE_CATEGORIES = new Set(RESOURCE_CATEGORIES)
export const VALID_BILLING_FREQUENCIES = new Set([
  'one_time',
  'monthly',
  'quarterly',
  'annual',
  'usage_based',
])
export const VALID_ALLOCATION_METHODS = new Set([
  'direct',
  'percentage',
  'equal',
  'usage',
  'manual',
])

export async function ensureResourcesSchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS business_resources (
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
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS resource_cost_history (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL,
        cost_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        billing_frequency TEXT NOT NULL DEFAULT 'monthly',
        effective_date TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS resource_allocations (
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
        UNIQUE (resource_id, service_id)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS pricing_margin_configs (
        id TEXT PRIMARY KEY,
        service_id TEXT UNIQUE NOT NULL,
        target_margin_percent REAL NOT NULL DEFAULT 40,
        overhead_buffer_percent REAL NOT NULL DEFAULT 15,
        estimated_hours REAL NOT NULL DEFAULT 0,
        hourly_labor_rate_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      )`
    ),
  ])
}

export function normalizeMonthlyCostMinor(costMinor, billingFrequency) {
  const c = Math.max(0, Number(costMinor || 0))
  switch (billingFrequency) {
    case 'monthly':
      return c
    case 'quarterly':
      return Math.round(c / 3)
    case 'annual':
      return Math.round(c / 12)
    case 'one_time':
      // Amortize one-time equipment/tool over 12 months for monthly run-rate estimate
      return Math.round(c / 12)
    case 'usage_based':
    default:
      return c
  }
}

/**
 * Compute transparent, non-mutating pricing intelligence per service without double-counting.
 */
export function computePricingIntelligence({
  services = [],
  resources = [],
  allocations = [],
  marginConfigs = [],
}) {
  const activeResources = resources.filter((r) => r.status === 'active')
  const activeServices = services.filter((s) => !s.deleted_at)
  const serviceCount = Math.max(1, activeServices.length)

  const configByService = new Map(marginConfigs.map((m) => [m.service_id, m]))
  const defaultConfig = configByService.get('__default__') || {
    target_margin_percent: 40,
    overhead_buffer_percent: 15,
    estimated_hours: 0,
    hourly_labor_rate_minor: 0,
    currency: 'USD',
  }

  // Group allocations by resource to ensure shared percentage/equal allocations never double-count > 100%
  const allocsByResource = new Map()
  for (const a of allocations) {
    if (!allocsByResource.has(a.resource_id)) allocsByResource.set(a.resource_id, [])
    allocsByResource.get(a.resource_id).push(a)
  }

  const perServiceBreakdown = new Map(
    activeServices.map((s) => [
      s.id,
      {
        directMonthlyMinor: 0,
        allocatedOperatingMonthlyMinor: 0,
        oneTimeAmortizedMonthlyMinor: 0,
        breakdownItems: [],
      },
    ])
  )

  let totalMonthlyRecurringMinor = 0
  let totalOneTimeCapitalMinor = 0

  for (const res of activeResources) {
    const monthlyMinor = normalizeMonthlyCostMinor(res.cost_minor, res.billing_frequency)
    if (res.billing_frequency === 'one_time') {
      totalOneTimeCapitalMinor += Number(res.cost_minor || 0)
    } else {
      totalMonthlyRecurringMinor += monthlyMinor
    }

    const resAllocs = allocsByResource.get(res.id) || []
    if (resAllocs.length > 0) {
      const totalUsage = resAllocs.reduce((sum, a) => sum + Math.max(0, Number(a.usage_units || 0)), 0)
      const totalPct = resAllocs.reduce((sum, a) => sum + Math.max(0, Number(a.allocation_percent || 0)), 0)
      const pctScale = totalPct > 100 ? 100 / totalPct : 1

      for (const alloc of resAllocs) {
        const bucket = perServiceBreakdown.get(alloc.service_id)
        if (!bucket) continue

        let shareMinor
        if (alloc.allocation_method === 'direct') {
          shareMinor = monthlyMinor
        } else if (alloc.allocation_method === 'equal') {
          shareMinor = Math.round(monthlyMinor / resAllocs.length)
        } else if (alloc.allocation_method === 'usage' && totalUsage > 0) {
          shareMinor = Math.round((monthlyMinor * Number(alloc.usage_units || 0)) / totalUsage)
        } else if (alloc.allocation_method === 'manual') {
          shareMinor = Math.max(0, Number(alloc.fixed_amount_minor || 0))
        } else {
          // percentage
          const effectivePct = (Math.max(0, Number(alloc.allocation_percent || 0)) * pctScale) / 100
          shareMinor = Math.round(monthlyMinor * effectivePct)
        }

        if (alloc.allocation_method === 'direct') {
          bucket.directMonthlyMinor += shareMinor
        } else {
          bucket.allocatedOperatingMonthlyMinor += shareMinor
        }
        if (res.billing_frequency === 'one_time') {
          bucket.oneTimeAmortizedMonthlyMinor += shareMinor
        }
        bucket.breakdownItems.push({
          resourceId: res.id,
          resourceName: res.name,
          category: res.category,
          currency: res.currency,
          method: alloc.allocation_method,
          allocatedMonthlyMinor: shareMinor,
        })
      }
    } else if (res.is_general_operating) {
      // Unallocated general operating expense distributed equally across active services without double counting
      const equalShare = Math.round(monthlyMinor / serviceCount)
      for (const svc of activeServices) {
        const bucket = perServiceBreakdown.get(svc.id)
        bucket.allocatedOperatingMonthlyMinor += equalShare
        bucket.breakdownItems.push({
          resourceId: res.id,
          resourceName: res.name,
          category: res.category,
          currency: res.currency,
          method: 'general_equal',
          allocatedMonthlyMinor: equalShare,
        })
      }
    }
  }

  const recommendations = activeServices.map((svc) => {
    const bucket = perServiceBreakdown.get(svc.id)
    const cfg = configByService.get(svc.id) || defaultConfig
    const targetMarginPct = Math.min(90, Math.max(5, Number(cfg.target_margin_percent ?? 40)))
    const overheadBufferPct = Math.min(100, Math.max(0, Number(cfg.overhead_buffer_percent ?? 15)))
    const laborEstimateMinor = Math.round(
      Math.max(0, Number(cfg.estimated_hours || 0)) *
        Math.max(0, Number(cfg.hourly_labor_rate_minor || 0))
    )

    const resourceSubtotalMinor =
      bucket.directMonthlyMinor + bucket.allocatedOperatingMonthlyMinor
    const baseDeliveryCostMinor = resourceSubtotalMinor + laborEstimateMinor
    const estimatedDeliveryCostMinor = Math.round(
      baseDeliveryCostMinor * (1 + overheadBufferPct / 100)
    )

    const marginDivisor = Math.max(0.1, 1 - targetMarginPct / 100)
    const suggestedMinimumPriceMinor = Math.round(estimatedDeliveryCostMinor / marginDivisor)
    const suggestedRangeMaxMinor = Math.round(suggestedMinimumPriceMinor * 1.35)

    const publishedBaseMinor = Number(svc.base_price_minor || svc.min_price_minor || 0)
    const estimatedGrossMarginPercent =
      publishedBaseMinor > 0
        ? Number(
            (((publishedBaseMinor - estimatedDeliveryCostMinor) / publishedBaseMinor) * 100).toFixed(1)
          )
        : null

    return {
      serviceId: svc.id,
      serviceTitle: svc.title,
      publishedCurrency: svc.currency || 'USD',
      publishedBasePriceMinor: publishedBaseMinor,
      pricingModel: svc.pricing_model,
      directMonthlyCostMinor: bucket.directMonthlyMinor,
      allocatedOperatingMonthlyMinor: bucket.allocatedOperatingMonthlyMinor,
      oneTimeAmortizedMonthlyMinor: bucket.oneTimeAmortizedMonthlyMinor,
      laborEstimateMinor,
      estimatedDeliveryCostMinor,
      suggestedMinimumPriceMinor,
      suggestedRangeMaxMinor,
      estimatedGrossMarginPercent,
      assumptions: {
        targetMarginPercent: targetMarginPct,
        overheadBufferPercent: overheadBufferPct,
        estimatedHours: Number(cfg.estimated_hours || 0),
        hourlyLaborRateMinor: Number(cfg.hourly_labor_rate_minor || 0),
        isEstimate: true,
        autoMutatesPublishedPrice: false,
      },
      allocatedResources: bucket.breakdownItems,
    }
  })

  return {
    summary: {
      activeResourceCount: activeResources.length,
      totalMonthlyRecurringMinor,
      totalOneTimeCapitalMinor,
      note: 'Costs and margin recommendations are internal decision aids; published prices and historical orders are never altered automatically.',
    },
    recommendations,
  }
}

export async function handleAdminResourceRoutes(request, env, url, session) {
  const path = url.pathname
  if (!path.startsWith('/api/admin/resources')) return null

  await ensureResourcesSchema(env.DB)

  if (path === '/api/admin/resources' && request.method === 'GET') {
    const denied = requirePermission(session, 'resources:read')
    if (denied) return denied

    const [
      { results: resources },
      { results: history },
      { results: allocations },
      { results: marginConfigs },
      { results: services },
    ] = await Promise.all([
      env.DB.prepare('SELECT * FROM business_resources ORDER BY created_at DESC').all(),
      env.DB.prepare('SELECT * FROM resource_cost_history ORDER BY created_at DESC LIMIT 200').all(),
      env.DB.prepare('SELECT * FROM resource_allocations').all(),
      env.DB.prepare('SELECT * FROM pricing_margin_configs').all(),
      env.DB.prepare(
        `SELECT id, title, slug, pricing_model, currency, base_price_minor, min_price_minor,
                max_price_minor, deleted_at, auto_pricing_enabled,
                market_benchmark_low_minor, market_benchmark_median_minor,
                market_benchmark_high_minor, market_benchmark_currency,
                market_source, market_rationale, market_updated_at,
                learning_multiplier, compiled_price_minor, pricing_compiled_at
         FROM services WHERE deleted_at = '' ORDER BY display_order ASC`
      ).all(),
    ])

    const intelligence = computePricingIntelligence({
      services: services || [],
      resources: resources || [],
      allocations: allocations || [],
      marginConfigs: marginConfigs || [],
    })

    const svcById = new Map((services || []).map((s) => [s.id, s]))
    intelligence.recommendations = (intelligence.recommendations || []).map((rec) => {
      const s = svcById.get(rec.serviceId)
      return {
        ...rec,
        slug: s?.slug || '',
        autoPricingEnabled: Boolean(s?.auto_pricing_enabled),
        marketLowMinor: Number(s?.market_benchmark_low_minor || 0),
        marketMedianMinor: Number(s?.market_benchmark_median_minor || 0),
        marketHighMinor: Number(s?.market_benchmark_high_minor || 0),
        marketCurrency: s?.market_benchmark_currency || 'USD',
        marketSource: s?.market_source || '',
        marketRationale: s?.market_rationale || '',
        marketUpdatedAt: s?.market_updated_at || '',
        learningMultiplier: Number(s?.learning_multiplier || 1),
        compiledPriceMinor: Number(s?.compiled_price_minor || 0),
        pricingCompiledAt: s?.pricing_compiled_at || '',
      }
    })

    return jsonResponse({
      resources: (resources || []).map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        category: r.category,
        provider: r.provider,
        costMinor: Number(r.cost_minor || 0),
        currency: r.currency,
        billingFrequency: r.billing_frequency,
        costType: r.cost_type,
        startDate: r.start_date,
        renewalDate: r.renewal_date,
        expiryDate: r.expiry_date,
        status: r.status,
        notes: r.notes,
        receiptMediaId: r.receipt_media_id,
        isGeneralOperating: Boolean(r.is_general_operating),
        monthlyEquivalentMinor: normalizeMonthlyCostMinor(r.cost_minor, r.billing_frequency),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      costHistory: history || [],
      allocations: (allocations || []).map((a) => ({
        id: a.id,
        resourceId: a.resource_id,
        serviceId: a.service_id,
        allocationMethod: a.allocation_method,
        allocationPercent: Number(a.allocation_percent || 0),
        fixedAmountMinor: Number(a.fixed_amount_minor || 0),
        usageUnits: Number(a.usage_units || 0),
        notes: a.notes,
      })),
      marginConfigs: marginConfigs || [],
      intelligence,
    })
  }

  if (path === '/api/admin/resources' && request.method === 'POST') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const name = cleanSingleLine(body?.name, 140)
    if (!name) return jsonResponse({ error: 'Resource name is required.' }, 400)
    const category = VALID_RESOURCE_CATEGORIES.has(body?.category)
      ? body.category
      : 'software_subscription'
    const billingFrequency = VALID_BILLING_FREQUENCIES.has(body?.billingFrequency)
      ? body.billingFrequency
      : 'monthly'
    const costType = ['fixed', 'recurring', 'variable'].includes(body?.costType)
      ? body.costType
      : billingFrequency === 'one_time'
        ? 'fixed'
        : billingFrequency === 'usage_based'
          ? 'variable'
          : 'recurring'
    const costMinor = Math.max(0, Math.round(Number(body?.costMinor || 0)))
    const currency = normalizeCurrency(body?.currency)
    for (const d of [body?.startDate, body?.renewalDate, body?.expiryDate]) {
      if (d && !isValidIsoDate(d)) {
        return jsonResponse({ error: 'Dates must follow YYYY-MM-DD format.' }, 400)
      }
    }

    const id = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO business_resources (
          id, name, description, category, provider, cost_minor, currency,
          billing_frequency, cost_type, start_date, renewal_date, expiry_date,
          status, notes, receipt_media_id, is_general_operating, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        name,
        cleanMultiline(body?.description, 1000),
        category,
        cleanSingleLine(body?.provider, 120),
        costMinor,
        currency,
        billingFrequency,
        costType,
        cleanSingleLine(body?.startDate, 20),
        cleanSingleLine(body?.renewalDate, 20),
        cleanSingleLine(body?.expiryDate, 20),
        ['active', 'paused', 'cancelled', 'expired'].includes(body?.status)
          ? body.status
          : 'active',
        cleanMultiline(body?.notes, 2000),
        cleanSingleLine(body?.receiptMediaId, 64),
        body?.isGeneralOperating ? 1 : 0,
        now,
        now
      ),
      env.DB.prepare(
        `INSERT INTO resource_cost_history (
          id, resource_id, cost_minor, currency, billing_frequency, effective_date, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'Initial cost recorded', ?)`
      ).bind(
        crypto.randomUUID().replace(/-/g, ''),
        id,
        costMinor,
        currency,
        billingFrequency,
        cleanSingleLine(body?.startDate, 20) || now.slice(0, 10),
        now
      ),
    ])

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'resource.create',
      entityType: 'business_resource',
      entityId: id,
      summary: `Recorded resource "${name}" (${currency} ${(costMinor / 100).toFixed(2)} / ${billingFrequency})`,
    })
    return jsonResponse({ ok: true, id }, 201)
  }

  // Resource allocation upsert
  if (path === '/api/admin/resources/allocations' && request.method === 'PUT') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const resourceId = cleanSingleLine(body?.resourceId, 64)
    const serviceId = cleanSingleLine(body?.serviceId, 64)
    const method = VALID_ALLOCATION_METHODS.has(body?.allocationMethod)
      ? body.allocationMethod
      : 'percentage'
    if (!resourceId || !serviceId) {
      return jsonResponse({ error: 'resourceId and serviceId are required.' }, 400)
    }

    const now = new Date().toISOString()
    await env.DB.prepare(
      `INSERT INTO resource_allocations (
        id, resource_id, service_id, allocation_method, allocation_percent,
        fixed_amount_minor, usage_units, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(resource_id, service_id) DO UPDATE SET
        allocation_method = excluded.allocation_method,
        allocation_percent = excluded.allocation_percent,
        fixed_amount_minor = excluded.fixed_amount_minor,
        usage_units = excluded.usage_units,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        resourceId,
        serviceId,
        method,
        Math.max(0, Math.min(100, Number(body?.allocationPercent || 0))),
        Math.max(0, Math.round(Number(body?.fixedAmountMinor || 0))),
        Math.max(0, Number(body?.usageUnits || 0)),
        cleanSingleLine(body?.notes, 300),
        now,
        now
      )
      .run()

    return jsonResponse({ ok: true })
  }

  const allocDelMatch = path.match(/^\/api\/admin\/resources\/allocations\/([a-zA-Z0-9-]+)$/)
  if (allocDelMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM resource_allocations WHERE id = ?')
      .bind(allocDelMatch[1])
      .run()
    return jsonResponse({ ok: true })
  }

  // Margin assumption config per service
  if (path === '/api/admin/resources/margin-config' && request.method === 'PUT') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const serviceId = cleanSingleLine(body?.serviceId, 64) || '__default__'
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO pricing_margin_configs (
        id, service_id, target_margin_percent, overhead_buffer_percent,
        estimated_hours, hourly_labor_rate_minor, currency, notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(service_id) DO UPDATE SET
        target_margin_percent = excluded.target_margin_percent,
        overhead_buffer_percent = excluded.overhead_buffer_percent,
        estimated_hours = excluded.estimated_hours,
        hourly_labor_rate_minor = excluded.hourly_labor_rate_minor,
        currency = excluded.currency,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        serviceId,
        Math.min(90, Math.max(5, Number(body?.targetMarginPercent ?? 40))),
        Math.min(100, Math.max(0, Number(body?.overheadBufferPercent ?? 15))),
        Math.max(0, Number(body?.estimatedHours || 0)),
        Math.max(0, Math.round(Number(body?.hourlyLaborRateMinor || 0))),
        normalizeCurrency(body?.currency),
        cleanSingleLine(body?.notes, 400),
        now
      )
      .run()

    return jsonResponse({ ok: true })
  }

  const resMatch = path.match(/^\/api\/admin\/resources\/([a-zA-Z0-9-]+)$/)
  if (resMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    const existing = await env.DB.prepare('SELECT * FROM business_resources WHERE id = ?')
      .bind(resMatch[1])
      .first()
    if (!existing) return jsonResponse({ error: 'Resource not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data
    const now = new Date().toISOString()

    const nextCostMinor =
      body?.costMinor !== undefined
        ? Math.max(0, Math.round(Number(body.costMinor || 0)))
        : existing.cost_minor
    const nextFreq = VALID_BILLING_FREQUENCIES.has(body?.billingFrequency)
      ? body.billingFrequency
      : existing.billing_frequency
    const nextCur = body?.currency ? normalizeCurrency(body.currency) : existing.currency

    await env.DB.prepare(
      `UPDATE business_resources SET
        name = ?, description = ?, category = ?, provider = ?,
        cost_minor = ?, currency = ?, billing_frequency = ?,
        renewal_date = ?, expiry_date = ?, status = ?, notes = ?,
        is_general_operating = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        cleanSingleLine(body?.name ?? existing.name, 140),
        cleanMultiline(body?.description ?? existing.description, 1000),
        VALID_RESOURCE_CATEGORIES.has(body?.category) ? body.category : existing.category,
        cleanSingleLine(body?.provider ?? existing.provider, 120),
        nextCostMinor,
        nextCur,
        nextFreq,
        cleanSingleLine(body?.renewalDate ?? existing.renewal_date, 20),
        cleanSingleLine(body?.expiryDate ?? existing.expiry_date, 20),
        ['active', 'paused', 'cancelled', 'expired'].includes(body?.status)
          ? body.status
          : existing.status,
        cleanMultiline(body?.notes ?? existing.notes, 2000),
        typeof body?.isGeneralOperating === 'boolean'
          ? body.isGeneralOperating
            ? 1
            : 0
          : existing.is_general_operating,
        now,
        existing.id
      )
      .run()

    if (
      nextCostMinor !== existing.cost_minor ||
      nextCur !== existing.currency ||
      nextFreq !== existing.billing_frequency
    ) {
      await env.DB.prepare(
        `INSERT INTO resource_cost_history (
          id, resource_id, cost_minor, currency, billing_frequency, effective_date, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID().replace(/-/g, ''),
          existing.id,
          nextCostMinor,
          nextCur,
          nextFreq,
          now.slice(0, 10),
          cleanSingleLine(body?.costChangeNote, 160) || 'Cost updated',
          now
        )
        .run()
    }

    return jsonResponse({ ok: true })
  }

  if (resMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    await env.DB.prepare('DELETE FROM business_resources WHERE id = ?').bind(resMatch[1]).run()
    return jsonResponse({ ok: true })
  }

  return null
}
