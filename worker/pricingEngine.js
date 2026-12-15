/**
 * Self-Learning Market & Resource Dynamic Pricing Engine.
 *
 * Compiles 4 real signals for every service:
 *  1. Business Resource Register (allocated + shared operating costs, FX-normalized, zero double counting)
 *  2. Labor, Overhead & Payment-Fee Floor (guarantees profitable break-even)
 *  3. Current Market Pricing Benchmarks (live FX + AI market research when configured + calibrated baselines)
 *  4. Continuous Demand & Conversion Learning Signals (views, enquiries, parsed quote budgets, paid orders, capacity)
 *
 * Historical orders remain 100% immutable via their locked pricing_snapshot_json.
 */

import { detectVisitorLocaleFromRequest } from '../src/data/geoCurrency.js'
import {
  BUSINESS_RESOURCES_SEED,
  SERVICE_CATEGORIES_SEED,
  SERVICES_CATALOG_SEED,
} from '../src/data/servicesCatalogSeed.js'
import {
  DEFAULT_FX_RATES,
  SUPPORTED_CURRENCY_CODES,
  convertMinorMoney,
  roundToFriendlyMinorPrice,
} from '../src/data/servicesMeta.js'
import { executeStructuredAiWithFailover, getSanitizedAiStatusForAdmin } from './ai.js'
import { computePricingIntelligence, ensureResourcesSchema } from './resources.js'
import { recordAuditLog, requirePermission } from './security.js'
import {
  cleanSingleLine,
  jsonResponse,
  normalizeCurrency,
  parseJsonObjectSafe,
  readJsonBody,
} from './shared.js'

const PRICING_CONFIG_KEY = 'pricing_engine_config_v1'
const FX_CACHE_KEY = 'fx_rates_cache_v2'
const CATALOG_SEEDED_KEY = 'services_catalog_seeded_v3'

export const DEFAULT_PRICING_ENGINE_CONFIG = {
  autoSyncEnabled: true,
  autoSyncOnResourceChange: false,
  strategy: 'balanced', // 'competitive' | 'balanced' | 'premium'
  marketWeight: 0.62,
  maxStepChangePct: 18,
  paymentFeeGrossUpPct: 3.5,
  syncIntervalHours: 24,
  lastSyncAt: '',
  lastAiResearchAt: '',
}

const VALID_STRATEGIES = new Set(['competitive', 'balanced', 'premium'])
const ALLOWED_PUBLIC_SIGNALS = new Set(['view', 'configurator_open'])
const inFlightBackgroundSync = new WeakMap()

export async function ensurePricingEngineSchema(db) {
  if (!db) return

  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS pricing_learning_signals (
        id TEXT PRIMARY KEY,
        service_id TEXT NOT NULL,
        signal_type TEXT NOT NULL,
        observed_amount_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        weight REAL NOT NULL DEFAULT 1.0,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_pricing_signals_service_created ON pricing_learning_signals (service_id, created_at DESC)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS pricing_sync_runs (
        id TEXT PRIMARY KEY,
        trigger_source TEXT NOT NULL DEFAULT 'manual',
        ai_used INTEGER NOT NULL DEFAULT 0,
        ai_provider TEXT NOT NULL DEFAULT '',
        fx_source TEXT NOT NULL DEFAULT '',
        services_evaluated INTEGER NOT NULL DEFAULT 0,
        services_updated INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_pricing_sync_runs_created ON pricing_sync_runs (created_at DESC)'
    ),
  ])

  const { results: svcCols } = await db.prepare('PRAGMA table_info(services)').all()
  const existingSvcCols = new Set((svcCols || []).map((c) => c.name))
  const svcMigrations = [
    ['auto_pricing_enabled', 'INTEGER NOT NULL DEFAULT 0'],
    ['market_benchmark_low_minor', 'INTEGER NOT NULL DEFAULT 0'],
    ['market_benchmark_median_minor', 'INTEGER NOT NULL DEFAULT 0'],
    ['market_benchmark_high_minor', 'INTEGER NOT NULL DEFAULT 0'],
    ['market_benchmark_currency', "TEXT NOT NULL DEFAULT 'USD'"],
    ['market_source', "TEXT NOT NULL DEFAULT ''"],
    ['market_rationale', "TEXT NOT NULL DEFAULT ''"],
    ['market_updated_at', "TEXT NOT NULL DEFAULT ''"],
    ['learning_multiplier', 'REAL NOT NULL DEFAULT 1.0'],
    ['compiled_price_minor', 'INTEGER NOT NULL DEFAULT 0'],
    ['pricing_compiled_at', "TEXT NOT NULL DEFAULT ''"],
    ['plain_english_summary', "TEXT NOT NULL DEFAULT ''"],
  ]
  for (const [col, def] of svcMigrations) {
    if (!existingSvcCols.has(col)) {
      await db.prepare(`ALTER TABLE services ADD COLUMN ${col} ${def}`).run()
    }
  }

  const { results: pkgCols } = await db.prepare('PRAGMA table_info(service_packages)').all()
  const existingPkgCols = new Set((pkgCols || []).map((c) => c.name))
  if (!existingPkgCols.has('price_multiplier')) {
    await db
      .prepare('ALTER TABLE service_packages ADD COLUMN price_multiplier REAL NOT NULL DEFAULT 0')
      .run()
  }
}

export async function readPricingEngineConfig(db) {
  if (!db) return { ...DEFAULT_PRICING_ENGINE_CONFIG }
  const row = await db
    .prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind(PRICING_CONFIG_KEY)
    .first()
    .catch(() => null)
  const stored = row?.value ? parseJsonObjectSafe(row.value, {}) : {}
  return {
    autoSyncEnabled:
      typeof stored.autoSyncEnabled === 'boolean'
        ? stored.autoSyncEnabled
        : DEFAULT_PRICING_ENGINE_CONFIG.autoSyncEnabled,
    autoSyncOnResourceChange:
      typeof stored.autoSyncOnResourceChange === 'boolean'
        ? stored.autoSyncOnResourceChange
        : DEFAULT_PRICING_ENGINE_CONFIG.autoSyncOnResourceChange,
    strategy: VALID_STRATEGIES.has(stored.strategy)
      ? stored.strategy
      : DEFAULT_PRICING_ENGINE_CONFIG.strategy,
    marketWeight: Number.isFinite(Number(stored.marketWeight))
      ? Math.max(0, Math.min(0.95, Number(stored.marketWeight)))
      : DEFAULT_PRICING_ENGINE_CONFIG.marketWeight,
    maxStepChangePct: Number.isFinite(Number(stored.maxStepChangePct))
      ? Math.max(5, Math.min(50, Number(stored.maxStepChangePct)))
      : DEFAULT_PRICING_ENGINE_CONFIG.maxStepChangePct,
    paymentFeeGrossUpPct: Number.isFinite(Number(stored.paymentFeeGrossUpPct))
      ? Math.max(0, Math.min(15, Number(stored.paymentFeeGrossUpPct)))
      : DEFAULT_PRICING_ENGINE_CONFIG.paymentFeeGrossUpPct,
    syncIntervalHours: Number.isFinite(Number(stored.syncIntervalHours))
      ? Math.max(1, Math.min(168, Math.round(Number(stored.syncIntervalHours))))
      : DEFAULT_PRICING_ENGINE_CONFIG.syncIntervalHours,
    lastSyncAt: cleanSingleLine(stored.lastSyncAt, 40),
    lastAiResearchAt: cleanSingleLine(stored.lastAiResearchAt, 40),
  }
}

export async function savePricingEngineConfig(db, patch = {}) {
  const current = await readPricingEngineConfig(db)
  const next = {
    ...current,
    ...(typeof patch.autoSyncEnabled === 'boolean'
      ? { autoSyncEnabled: patch.autoSyncEnabled }
      : {}),
    ...(typeof patch.autoSyncOnResourceChange === 'boolean'
      ? { autoSyncOnResourceChange: patch.autoSyncOnResourceChange }
      : {}),
    ...(VALID_STRATEGIES.has(patch.strategy) ? { strategy: patch.strategy } : {}),
    ...(patch.marketWeight !== undefined && Number.isFinite(Number(patch.marketWeight))
      ? { marketWeight: Math.max(0, Math.min(0.95, Number(patch.marketWeight))) }
      : {}),
    ...(patch.maxStepChangePct !== undefined && Number.isFinite(Number(patch.maxStepChangePct))
      ? { maxStepChangePct: Math.max(5, Math.min(50, Number(patch.maxStepChangePct))) }
      : {}),
    ...(patch.paymentFeeGrossUpPct !== undefined &&
    Number.isFinite(Number(patch.paymentFeeGrossUpPct))
      ? { paymentFeeGrossUpPct: Math.max(0, Math.min(15, Number(patch.paymentFeeGrossUpPct))) }
      : {}),
    ...(patch.syncIntervalHours !== undefined && Number.isFinite(Number(patch.syncIntervalHours))
      ? { syncIntervalHours: Math.max(1, Math.min(168, Math.round(Number(patch.syncIntervalHours)))) }
      : {}),
    ...(typeof patch.lastSyncAt === 'string' ? { lastSyncAt: patch.lastSyncAt } : {}),
    ...(typeof patch.lastAiResearchAt === 'string'
      ? { lastAiResearchAt: patch.lastAiResearchAt }
      : {}),
  }
  const now = new Date().toISOString()
  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(PRICING_CONFIG_KEY, JSON.stringify(next), now)
    .run()
  return next
}

/**
 * Fetch live USD exchange rates from free open.er-api.com and cache in D1 for 12 hours.
 * Gracefully falls back to cached or baseline rates when offline or in test environments.
 */
export async function getLiveFxRates(env, { forceRefresh = false, allowNetwork = true } = {}) {
  const db = env?.DB || null
  let cached = null
  if (db) {
    const row = await db
      .prepare('SELECT value FROM internal_config WHERE key = ?')
      .bind(FX_CACHE_KEY)
      .first()
      .catch(() => null)
    if (row?.value) {
      cached = parseJsonObjectSafe(row.value, null)
    }
  }

  const twelveHoursMs = 12 * 60 * 60 * 1000
  const cachedFresh =
    cached?.rates &&
    cached?.updatedAt &&
    Date.now() - Date.parse(cached.updatedAt) < twelveHoursMs

  if (!forceRefresh && cachedFresh) {
    return {
      base: 'USD',
      rates: { ...DEFAULT_FX_RATES, ...cached.rates },
      source: cached.source || 'cached',
      updatedAt: cached.updatedAt,
    }
  }

  if (allowNetwork && typeof fetch === 'function') {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timer = controller ? setTimeout(() => controller.abort(), 4500) : null
      const res = await fetch('https://open.er-api.com/v6/latest/USD', {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      }).finally(() => {
        if (timer) clearTimeout(timer)
      })
      if (res.ok) {
        const body = await res.json().catch(() => null)
        if (body?.result === 'success' && body?.rates && typeof body.rates === 'object') {
          const filtered = { USD: 1 }
          for (const code of SUPPORTED_CURRENCY_CODES) {
            const r = Number(body.rates[code])
            if (Number.isFinite(r) && r > 0) {
              filtered[code] = Number(r.toFixed(4))
            } else {
              filtered[code] = DEFAULT_FX_RATES[code]
            }
          }
          const payload = {
            base: 'USD',
            rates: filtered,
            source: 'open.er-api.com',
            updatedAt: new Date().toISOString(),
          }
          if (db) {
            await db
              .prepare(
                `INSERT INTO internal_config (key, value, updated_at)
                 VALUES (?, ?, ?)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
              )
              .bind(FX_CACHE_KEY, JSON.stringify(payload), payload.updatedAt)
              .run()
              .catch(() => null)
          }
          return payload
        }
      }
    } catch {
      // Fall back cleanly to cached or baseline rates
    }
  }

  if (cached?.rates) {
    return {
      base: 'USD',
      rates: { ...DEFAULT_FX_RATES, ...cached.rates },
      source: cached.source || 'cached',
      updatedAt: cached.updatedAt || '',
    }
  }

  return {
    base: 'USD',
    rates: { ...DEFAULT_FX_RATES },
    source: 'baseline',
    updatedAt: '',
  }
}

/**
 * Parse a free-text client budget string (e.g. "$500 - $1,000", "₦400,000", "£300")
 * into USD minor units so real client quote budgets feed the learning loop.
 */
export function parseBudgetTextToUsdMinor(rawText = '', fxRates = DEFAULT_FX_RATES) {
  const text = String(rawText || '').trim()
  if (!text) return 0

  let currency = 'USD'
  if (/₦|\bngn\b|\bnaira\b/i.test(text)) currency = 'NGN'
  else if (/£|\bgbp\b|\bpound/i.test(text)) currency = 'GBP'
  else if (/€|\beur\b|\beuro/i.test(text)) currency = 'EUR'
  else if (/c\$|\bcad\b/i.test(text)) currency = 'CAD'
  else if (/₵|\bghs\b/i.test(text)) currency = 'GHS'
  else if (/ksh|\bkes\b/i.test(text)) currency = 'KES'
  else if (/\bzar\b/i.test(text)) currency = 'ZAR'

  const matches = Array.from(text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?/g))
  const amounts = matches
    .map((m) => {
      const base = Number(m[1].replace(/,/g, ''))
      if (!Number.isFinite(base) || base <= 0) return 0
      const suffix = (m[2] || '').toLowerCase()
      if (suffix === 'k') return base * 1000
      if (suffix === 'm') return base * 1000000
      return base
    })
    .filter((v) => v > 0)

  if (amounts.length === 0) return 0
  const avgMajor =
    amounts.length >= 2 ? (amounts[0] + amounts[1]) / 2 : amounts[0]
  const rawMinor = Math.round(avgMajor * 100)
  return convertMinorMoney(rawMinor, currency, 'USD', fxRates, { friendlyRound: false })
}

export async function recordPricingLearningSignal(
  db,
  {
    serviceId,
    signalType,
    observedAmountMinor = 0,
    currency = 'USD',
    weight = 1.0,
    metadata = {},
  }
) {
  if (!db || !serviceId || !signalType) return false
  try {
    await db
      .prepare(
        `INSERT INTO pricing_learning_signals (
          id, service_id, signal_type, observed_amount_minor, currency, weight, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        cleanSingleLine(serviceId, 64),
        cleanSingleLine(signalType, 40),
        Math.max(0, Math.round(Number(observedAmountMinor || 0))),
        normalizeCurrency(currency),
        Math.max(0.1, Math.min(5, Number(weight || 1))),
        JSON.stringify(metadata || {}),
        new Date().toISOString()
      )
      .run()
    return true
  } catch {
    return false
  }
}

/**
 * Pure deterministic self-learning multiplier from recent behavioral & revenue signals.
 * Bounded to [0.88, 1.22] with Bayesian shrinkage so prices adapt smoothly without noise.
 */
export function computeLearningMultiplier({
  signals = [],
  currentPriceMinor = 0,
  openOrdersCount = 0,
  nowMs = Date.now(),
}) {
  const counts = {
    views: 0,
    enquiries: 0,
    ordersCreated: 0,
    ordersPaid: 0,
    quotesAccepted: 0,
    quotesDeclined: 0,
    budgetSamples: 0,
  }

  let weightedViews = 0
  let weightedConversions = 0
  let weightedDeclines = 0
  let observedAmountWeightedSum = 0
  let observedAmountWeightTotal = 0

  for (const sig of signals || []) {
    const createdMs = Date.parse(sig.created_at || '')
    const ageDays = Number.isFinite(createdMs)
      ? Math.max(0, (nowMs - createdMs) / (24 * 60 * 60 * 1000))
      : 0
    if (ageDays > 90) continue

    const decay = ageDays <= 14 ? 1.0 : ageDays <= 45 ? 0.72 : 0.42
    const w = Math.max(0.1, Number(sig.weight || 1)) * decay
    const type = sig.signal_type

    if (type === 'view' || type === 'configurator_open') {
      counts.views += 1
      weightedViews += w
    } else if (type === 'enquiry') {
      counts.enquiries += 1
      weightedConversions += w * 0.35
    } else if (type === 'order_created') {
      counts.ordersCreated += 1
      weightedConversions += w * 0.85
    } else if (type === 'order_paid') {
      counts.ordersPaid += 1
      weightedConversions += w * 1.4
    } else if (type === 'quote_accepted') {
      counts.quotesAccepted += 1
      weightedConversions += w * 1.1
    } else if (type === 'quote_declined') {
      counts.quotesDeclined += 1
      weightedDeclines += w * 1.1
    }

    const obs = Number(sig.observed_amount_minor || 0)
    if (
      obs > 0 &&
      (type === 'order_paid' ||
        type === 'order_created' ||
        type === 'quote_accepted' ||
        type === 'quote_budget')
    ) {
      counts.budgetSamples += 1
      const priceWeight = type === 'order_paid' ? w * 1.5 : type === 'quote_accepted' ? w * 1.2 : w * 0.7
      observedAmountWeightedSum += obs * priceWeight
      observedAmountWeightTotal += priceWeight
    }
  }

  let delta = 0
  const reasons = []

  // 1. Demand & conversion momentum (Bayesian smoothed)
  if (weightedConversions > 0 || weightedDeclines > 0 || weightedViews >= 10) {
    const convRate = (weightedConversions + 0.5) / (Math.max(weightedViews, weightedConversions) + 12)
    if (counts.ordersPaid >= 2 || weightedConversions >= 2.5) {
      const momentumBoost = Math.min(0.12, (convRate - 0.05) * 0.75 + Math.min(0.05, counts.ordersPaid * 0.015))
      if (momentumBoost > 0.005) {
        delta += momentumBoost
        reasons.push(`+${(momentumBoost * 100).toFixed(1)}% booking demand`)
      }
    } else if (weightedDeclines >= 1.5 || (weightedViews >= 18 && weightedConversions < 0.5)) {
      const soften = -Math.min(0.08, weightedDeclines * 0.025 + (weightedViews >= 18 ? 0.03 : 0))
      delta += soften
      reasons.push(`${(soften * 100).toFixed(1)}% conversion calibration`)
    }
  }

  // 2. Observed willingness-to-pay / accepted quote calibration
  if (currentPriceMinor > 0 && observedAmountWeightTotal > 0) {
    const avgObserved = observedAmountWeightedSum / observedAmountWeightTotal
    const rawRatio = avgObserved / currentPriceMinor
    const clampedRatio = Math.max(0.75, Math.min(1.35, rawRatio))
    // Bayesian shrinkage toward 1.0 so small samples never overreact
    const confidence = observedAmountWeightTotal / (observedAmountWeightTotal + 4)
    const wtpShift = (clampedRatio - 1) * confidence * 0.45
    if (Math.abs(wtpShift) >= 0.008) {
      delta += wtpShift
      reasons.push(
        `${wtpShift > 0 ? '+' : ''}${(wtpShift * 100).toFixed(1)}% observed client budgets`
      )
    }
  }

  // 3. Workload capacity utilization factor
  if (openOrdersCount >= 5) {
    const capacityShift = Math.min(0.08, (openOrdersCount - 4) * 0.015)
    delta += capacityShift
    reasons.push(`+${(capacityShift * 100).toFixed(1)}% active workload capacity`)
  }

  const multiplier = Number(Math.max(0.88, Math.min(1.22, 1 + delta)).toFixed(4))
  return {
    multiplier,
    deltaPct: Number(((multiplier - 1) * 100).toFixed(1)),
    reason: reasons.length > 0 ? reasons.join(', ') : 'Baseline (learning from live demand)',
    signalCounts: counts,
  }
}

/**
 * Use the configured Dual-AI Failover provider (Gemini / OpenAI / Cloudflare AI) to evaluate
 * current freelance & boutique-studio market pricing ranges for active services.
 */
export async function researchMarketBenchmarksWithAi(env, services = []) {
  if (!env || !Array.isArray(services) || services.length === 0) {
    return { ok: false, aiUsed: false, updatedCount: 0, provider: '', model: '', error: '' }
  }

  const aiStatus = await getSanitizedAiStatusForAdmin(env).catch(() => ({ configured: false }))
  if (!aiStatus?.configured) {
    return {
      ok: false,
      aiUsed: false,
      updatedCount: 0,
      provider: '',
      model: '',
      error: 'AI provider not configured; using calibrated market baselines + live FX + resource costs.',
    }
  }

  const chunks = []
  const chunkSize = 16
  for (let i = 0; i < services.length; i += chunkSize) {
    chunks.push(services.slice(i, i + chunkSize))
  }

  const now = new Date().toISOString()
  const year = new Date().getUTCFullYear()
  let updatedCount = 0
  let winningProvider = ''
  let winningModel = ''
  const errors = []

  const systemPrompt = `You are a real-world software engineering, cloud, AI, design, training, and audio studio market-pricing analyst (${year}).
Given a list of client services offered by an independent full-stack software engineer, AWS Certified Cloud Practitioner, QA engineer, and music producer (chomkaTECH™), estimate realistic current ${year} global freelance / boutique-studio market pricing in USD (whole dollars) for the STANDARD / recommended scope of each service.
Return STRICT valid JSON only:
{
  "benchmarks": [
    {
      "slug": "exact-service-slug",
      "lowUsd": 300,
      "medianUsd": 650,
      "highUsd": 1400,
      "rationale": "Concise 1-line market rate explanation"
    }
  ]
}`

  for (const batch of chunks) {
    const brief = batch.map((s) => ({
      slug: s.slug,
      title: s.title,
      shortDescription: s.short_description || s.shortDescription || '',
      delivery: s.delivery_time_label || s.deliveryTimeLabel || '',
      currentMedianUsd: Math.round(
        Number(s.market_benchmark_median_minor || s.base_price_minor || 50000) / 100
      ),
    }))

    const res = await executeStructuredAiWithFailover(env, {
      systemPrompt,
      userPrompt: `Estimate current ${year} independent/boutique-studio market pricing in USD for each service below:\n${JSON.stringify(brief)}`,
    })

    if (!res.ok) {
      errors.push(res.error || 'AI market research batch failed.')
      continue
    }

    winningProvider = res.provider || winningProvider
    winningModel = res.model || winningModel
    const rows = Array.isArray(res.rawJson?.benchmarks) ? res.rawJson.benchmarks : []
    const svcBySlug = new Map(batch.map((s) => [s.slug, s]))

    const stmts = []
    for (const item of rows) {
      const svc = svcBySlug.get(String(item?.slug || '').trim())
      if (!svc) continue

      const lowUsd = Number(item.lowUsd)
      const medUsd = Number(item.medianUsd)
      const highUsd = Number(item.highUsd)
      if (!Number.isFinite(medUsd) || medUsd < 20 || medUsd > 50000) continue

      // Sanity guardrail relative to existing benchmark so AI glitches cannot explode or crash prices
      const priorMedMinor = Number(svc.market_benchmark_median_minor || svc.base_price_minor || 0)
      let safeMedMinor = Math.round(medUsd * 100)
      if (priorMedMinor > 0) {
        safeMedMinor = Math.max(
          Math.round(priorMedMinor * 0.45),
          Math.min(Math.round(priorMedMinor * 2.5), safeMedMinor)
        )
      }
      const safeLowMinor =
        Number.isFinite(lowUsd) && lowUsd > 0 && lowUsd <= medUsd
          ? Math.min(safeMedMinor, Math.round(lowUsd * 100))
          : Math.round(safeMedMinor * 0.5)
      const safeHighMinor =
        Number.isFinite(highUsd) && highUsd >= medUsd
          ? Math.max(safeMedMinor, Math.round(highUsd * 100))
          : Math.round(safeMedMinor * 2.0)

      stmts.push(
        env.DB.prepare(
          `UPDATE services SET
            market_benchmark_low_minor = ?,
            market_benchmark_median_minor = ?,
            market_benchmark_high_minor = ?,
            market_benchmark_currency = 'USD',
            market_source = ?,
            market_rationale = ?,
            market_updated_at = ?
           WHERE id = ?`
        ).bind(
          safeLowMinor,
          safeMedMinor,
          safeHighMinor,
          `ai:${res.provider}:${res.model}`,
          cleanSingleLine(item.rationale, 220) || 'AI market benchmark update',
          now,
          svc.id
        )
      )
      updatedCount += 1
    }

    if (stmts.length > 0) {
      await env.DB.batch(stmts)
    }
  }

  return {
    ok: updatedCount > 0,
    aiUsed: Boolean(winningProvider),
    updatedCount,
    provider: winningProvider,
    model: winningModel,
    error: errors.join(' | '),
  }
}

/**
 * Compile all active resources + labor/margin floors + market benchmarks + demand learning signals
 * into transparent, up-to-date prices for every service and its packages.
 */
export async function compileDynamicServicePrices(
  db,
  env = null,
  {
    triggerSource = 'manual',
    runAiResearch = false,
    refreshFx = true,
    applyPrices = true,
    ignoreStepClamp = false,
    targetServiceIds = null,
    actorId = 'pricing-engine',
  } = {}
) {
  if (!db) return { ok: false, error: 'Database unavailable.' }
  await ensureResourcesSchema(db)
  await ensurePricingEngineSchema(db)

  const config = await readPricingEngineConfig(db)
  const fx = await getLiveFxRates(env || { DB: db }, {
    forceRefresh: refreshFx && triggerSource !== 'seed',
    allowNetwork: refreshFx && triggerSource !== 'seed',
  })

  // Load current services first so optional AI research runs on live services
  const { results: initialServices } = await db
    .prepare("SELECT * FROM services WHERE deleted_at = '' ORDER BY display_order ASC")
    .all()

  let aiResearch = { ok: false, aiUsed: false, updatedCount: 0, provider: '', model: '', error: '' }
  if (runAiResearch && env) {
    aiResearch = await researchMarketBenchmarksWithAi(env, initialServices || [])
  }

  const [
    { results: services },
    { results: packages },
    { results: resources },
    { results: allocations },
    { results: marginConfigs },
    { results: signals },
    openOrdersRow,
  ] = await Promise.all([
    db.prepare("SELECT * FROM services WHERE deleted_at = '' ORDER BY display_order ASC").all(),
    db.prepare('SELECT * FROM service_packages ORDER BY display_order ASC').all(),
    db.prepare('SELECT * FROM business_resources').all(),
    db.prepare('SELECT * FROM resource_allocations').all(),
    db.prepare('SELECT * FROM pricing_margin_configs').all(),
    db
      .prepare('SELECT * FROM pricing_learning_signals ORDER BY created_at DESC LIMIT 3000')
      .all(),
    db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM service_orders WHERE order_status IN ('confirmed', 'in_progress', 'in_review')"
      )
      .first()
      .catch(() => ({ cnt: 0 })),
  ])

  const openOrdersCount = Number(openOrdersRow?.cnt || 0)

  // Normalize all active resource costs to USD minor units via live FX rates before allocating
  const fxNormalizedResources = (resources || []).map((r) => ({
    ...r,
    cost_minor: convertMinorMoney(r.cost_minor, r.currency || 'USD', 'USD', fx.rates, {
      friendlyRound: false,
    }),
    currency: 'USD',
  }))

  const resourceIntel = computePricingIntelligence({
    services: services || [],
    resources: fxNormalizedResources,
    allocations: allocations || [],
    marginConfigs: marginConfigs || [],
  })
  const intelByService = new Map(
    (resourceIntel.recommendations || []).map((r) => [r.serviceId, r])
  )

  const pkgsByService = new Map()
  for (const pkg of packages || []) {
    if (!pkgsByService.has(pkg.service_id)) pkgsByService.set(pkg.service_id, [])
    pkgsByService.get(pkg.service_id).push(pkg)
  }

  const signalsByService = new Map()
  for (const sig of signals || []) {
    if (!signalsByService.has(sig.service_id)) signalsByService.set(sig.service_id, [])
    signalsByService.get(sig.service_id).push(sig)
  }

  const targetSet =
    Array.isArray(targetServiceIds) && targetServiceIds.length > 0
      ? new Set(targetServiceIds)
      : null

  const now = new Date().toISOString()
  const changes = []
  const evaluated = []
  const writeStmts = []
  const feeDivisor = Math.max(0.75, 1 - Number(config.paymentFeeGrossUpPct || 3.5) / 100)

  for (const svc of services || []) {
    const svcCurrency = normalizeCurrency(svc.currency || 'USD')
    const rec = intelByService.get(svc.id)
    const rawFloorUsd = Math.round(Number(rec?.suggestedMinimumPriceMinor || 0) / feeDivisor)
    const costFloorSvcMinor = convertMinorMoney(rawFloorUsd, 'USD', svcCurrency, fx.rates, {
      friendlyRound: false,
    })

    // Resolve market benchmark in service currency
    const bmCurrency = normalizeCurrency(svc.market_benchmark_currency || 'USD')
    const bmLow = convertMinorMoney(
      svc.market_benchmark_low_minor || 0,
      bmCurrency,
      svcCurrency,
      fx.rates,
      { friendlyRound: false }
    )
    const bmMed = convertMinorMoney(
      svc.market_benchmark_median_minor || 0,
      bmCurrency,
      svcCurrency,
      fx.rates,
      { friendlyRound: false }
    )
    const bmHigh = convertMinorMoney(
      svc.market_benchmark_high_minor || 0,
      bmCurrency,
      svcCurrency,
      fx.rates,
      { friendlyRound: false }
    )

    let marketPositionMinor = bmMed
    if (bmMed > 0) {
      if (config.strategy === 'competitive' && bmLow > 0) {
        marketPositionMinor = Math.round(bmLow + 0.35 * Math.max(0, bmMed - bmLow))
      } else if (config.strategy === 'premium' && bmHigh > bmMed) {
        marketPositionMinor = Math.round(bmMed + 0.45 * (bmHigh - bmMed))
      }
    }

    const currentBaseMinor = Number(svc.base_price_minor || 0)
    const learning = computeLearningMultiplier({
      signals: signalsByService.get(svc.id) || [],
      currentPriceMinor: currentBaseMinor > 0 ? currentBaseMinor : marketPositionMinor || costFloorSvcMinor,
      openOrdersCount,
    })

    const marketTargetMinor =
      marketPositionMinor > 0
        ? Math.round(marketPositionMinor * learning.multiplier)
        : 0

    let rawCompiledMinor
    if (marketTargetMinor > 0 && costFloorSvcMinor > 0) {
      const blended = Math.round(
        costFloorSvcMinor * (1 - config.marketWeight) + marketTargetMinor * config.marketWeight
      )
      // Profitability guardrail: never price below resource+labor+margin+fee floor
      rawCompiledMinor = Math.max(costFloorSvcMinor, blended)
    } else if (marketTargetMinor > 0) {
      rawCompiledMinor = marketTargetMinor
    } else if (costFloorSvcMinor > 0) {
      rawCompiledMinor = costFloorSvcMinor
    } else {
      rawCompiledMinor = currentBaseMinor
    }

    // Step-change guardrail for smooth automated adjustments
    if (!ignoreStepClamp && currentBaseMinor > 0 && rawCompiledMinor > 0) {
      const maxDelta = config.maxStepChangePct / 100
      const minAllowed = Math.round(currentBaseMinor * (1 - maxDelta))
      const maxAllowed = Math.round(currentBaseMinor * (1 + maxDelta))
      rawCompiledMinor = Math.max(minAllowed, Math.min(maxAllowed, rawCompiledMinor))
    }

    const compiledPriceMinor = roundToFriendlyMinorPrice(rawCompiledMinor, svcCurrency)
    const svcPackages = pkgsByService.get(svc.id) || []

    const computedPackages = svcPackages.map((pkg, idx) => {
      const fallbackMult =
        idx === 0 && svcPackages.length >= 2
          ? 0.55
          : pkg.is_recommended || idx === 1
            ? 1.0
            : 1.75
      const inferredMult =
        Number(pkg.price_multiplier || 0) > 0
          ? Number(pkg.price_multiplier)
          : currentBaseMinor > 0 && Number(pkg.price_minor || 0) > 0
            ? Number((Number(pkg.price_minor) / currentBaseMinor).toFixed(3))
            : fallbackMult
      const pkgCur = normalizeCurrency(pkg.currency || svcCurrency)
      const proportionalFloorMinor =
        costFloorSvcMinor > 0 ? Math.round(costFloorSvcMinor * inferredMult) : 0
      const rawTierTarget = Math.max(
        proportionalFloorMinor,
        Math.round(compiledPriceMinor * inferredMult)
      )
      const nextPkgPrice = roundToFriendlyMinorPrice(rawTierTarget, pkgCur)
      return {
        id: pkg.id,
        name: pkg.name,
        oldPriceMinor: Number(pkg.price_minor || 0),
        newPriceMinor: nextPkgPrice,
        priceMultiplier: inferredMult,
      }
    })

    const nextMinMinor =
      computedPackages.length > 0
        ? Math.min(...computedPackages.map((p) => p.newPriceMinor).filter((v) => v > 0))
        : roundToFriendlyMinorPrice(Math.round(compiledPriceMinor * 0.6), svcCurrency)
    const nextMaxMinor =
      computedPackages.length > 0
        ? Math.max(...computedPackages.map((p) => p.newPriceMinor))
        : roundToFriendlyMinorPrice(Math.round(compiledPriceMinor * 1.75), svcCurrency)

    const isTargeted = targetSet ? targetSet.has(svc.id) : Boolean(svc.auto_pricing_enabled)
    const shouldApply = applyPrices && isTargeted && compiledPriceMinor > 0

    evaluated.push({
      serviceId: svc.id,
      slug: svc.slug,
      title: svc.title,
      currency: svcCurrency,
      autoPricingEnabled: Boolean(svc.auto_pricing_enabled),
      currentBasePriceMinor: currentBaseMinor,
      compiledPriceMinor,
      costFloorMinor: costFloorSvcMinor,
      marketLowMinor: bmLow,
      marketMedianMinor: bmMed,
      marketHighMinor: bmHigh,
      marketSource: svc.market_source || 'baseline',
      marketRationale: svc.market_rationale || '',
      learningMultiplier: learning.multiplier,
      learningDeltaPct: learning.deltaPct,
      learningReason: learning.reason,
      applied: shouldApply,
    })

    // Always persist compiled advisory + learning multiplier
    if (shouldApply) {
      writeStmts.push(
        db
          .prepare(
            `UPDATE services SET
              base_price_minor = ?,
              min_price_minor = ?,
              max_price_minor = ?,
              compiled_price_minor = ?,
              learning_multiplier = ?,
              pricing_compiled_at = ?,
              updated_at = ?
             WHERE id = ?`
          )
          .bind(
            compiledPriceMinor,
            nextMinMinor || compiledPriceMinor,
            nextMaxMinor || compiledPriceMinor,
            compiledPriceMinor,
            learning.multiplier,
            now,
            now,
            svc.id
          )
      )

      for (const cp of computedPackages) {
        if (cp.newPriceMinor > 0 && cp.newPriceMinor !== cp.oldPriceMinor) {
          writeStmts.push(
            db
              .prepare(
                'UPDATE service_packages SET price_minor = ?, price_multiplier = ?, updated_at = ? WHERE id = ?'
              )
              .bind(cp.newPriceMinor, cp.priceMultiplier, now, cp.id)
          )
        }
      }

      if (compiledPriceMinor !== currentBaseMinor) {
        changes.push({
          serviceId: svc.id,
          title: svc.title,
          currency: svcCurrency,
          fromMinor: currentBaseMinor,
          toMinor: compiledPriceMinor,
          learningReason: learning.reason,
        })
        writeStmts.push(
          db
            .prepare(
              `INSERT INTO service_price_history (
                id, service_id, pricing_model, currency, base_price_minor, min_price_minor, max_price_minor, note, actor_id, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              crypto.randomUUID().replace(/-/g, ''),
              svc.id,
              svc.pricing_model,
              svcCurrency,
              compiledPriceMinor,
              nextMinMinor || compiledPriceMinor,
              nextMaxMinor || compiledPriceMinor,
              `Auto-compiled (${triggerSource}): resources + market (${config.strategy}) + learning (${learning.deltaPct >= 0 ? '+' : ''}${learning.deltaPct}%)`,
              actorId,
              now
            )
        )
      }
    } else {
      writeStmts.push(
        db
          .prepare(
            `UPDATE services SET
              compiled_price_minor = ?,
              learning_multiplier = ?,
              pricing_compiled_at = ?
             WHERE id = ?`
          )
          .bind(compiledPriceMinor, learning.multiplier, now, svc.id)
      )
    }
  }

  // Execute batch writes in safe chunks of 60 statements (D1 batch best practice)
  const BATCH_SIZE = 60
  for (let i = 0; i < writeStmts.length; i += BATCH_SIZE) {
    await db.batch(writeStmts.slice(i, i + BATCH_SIZE))
  }

  const runId = crypto.randomUUID().replace(/-/g, '')
  const runSummary = {
    strategy: config.strategy,
    marketWeight: config.marketWeight,
    openOrdersCount,
    aiProvider: aiResearch.provider || '',
    aiModel: aiResearch.model || '',
    aiBenchmarksUpdated: aiResearch.updatedCount || 0,
    aiNote: aiResearch.error || '',
    changes: changes.slice(0, 40),
  }

  await db
    .prepare(
      `INSERT INTO pricing_sync_runs (
        id, trigger_source, ai_used, ai_provider, fx_source, services_evaluated, services_updated, summary_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      runId,
      cleanSingleLine(triggerSource, 40),
      aiResearch.aiUsed ? 1 : 0,
      cleanSingleLine(aiResearch.provider, 40),
      cleanSingleLine(fx.source, 60),
      evaluated.length,
      changes.length,
      JSON.stringify(runSummary),
      now
    )
    .run()

  await savePricingEngineConfig(db, {
    lastSyncAt: now,
    ...(aiResearch.aiUsed ? { lastAiResearchAt: now } : {}),
  })

  return {
    ok: true,
    runId,
    triggerSource,
    syncedAt: now,
    fx,
    aiResearch,
    servicesEvaluated: evaluated.length,
    servicesUpdated: changes.length,
    changes,
    evaluated,
  }
}

/**
 * Idempotently seeds all 8 categories, 31 comprehensive services (covering every skill),
 * 32 business resources, smart allocations, margin configs, and default consultation hours
 * ONCE via INSERT OR IGNORE — never overwriting any custom records already in D1.
 */
export async function seedComprehensiveServicesAndResourcesIfNeeded(
  db,
  { forceMerge = false } = {}
) {
  if (!db) return { seeded: false }
  await ensureResourcesSchema(db)
  await ensurePricingEngineSchema(db)

  if (!forceMerge) {
    const flag = await db
      .prepare('SELECT value FROM internal_config WHERE key = ?')
      .bind(CATALOG_SEEDED_KEY)
      .first()
      .catch(() => null)
    if (flag?.value) {
      return { seeded: false, alreadySeeded: true }
    }
  }

  const now = new Date().toISOString()
  const stmts = []

  // 1. Seed Categories
  for (const cat of SERVICE_CATEGORIES_SEED) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO service_categories (
            id, slug, name, description, icon, display_order, is_visible, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            description = excluded.description,
            updated_at = excluded.updated_at`
        )
        .bind(
          cat.id,
          cat.slug,
          cat.name,
          cat.description,
          cat.icon,
          cat.displayOrder,
          now,
          now
        )
    )
  }

  // 2. Seed Services, Packages, Add-ons & Margin Configs
  const servicesByCategory = new Map()
  for (const svc of SERVICES_CATALOG_SEED) {
    if (!servicesByCategory.has(svc.categoryId)) {
      servicesByCategory.set(svc.categoryId, [])
    }
    servicesByCategory.get(svc.categoryId).push(svc.id)

    const initialBase = roundToFriendlyMinorPrice(svc.marketMedianMinor, 'USD')
    const pkgPrices = (svc.packages || []).map((p) =>
      roundToFriendlyMinorPrice(Math.round(initialBase * p.priceMultiplier), 'USD')
    )
    const minMinor = pkgPrices.length > 0 ? Math.min(...pkgPrices) : initialBase
    const maxMinor = pkgPrices.length > 0 ? Math.max(...pkgPrices) : initialBase

    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO services (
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
            auto_pricing_enabled, market_benchmark_low_minor, market_benchmark_median_minor,
            market_benchmark_high_minor, market_benchmark_currency, market_source,
            market_rationale, market_updated_at, learning_multiplier, compiled_price_minor,
            pricing_compiled_at, plain_english_summary
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '[]', ?, ?, '[]', '[]', '',
            ?, ?, ?, ?, 'USD', ?, ?, ?, '', '', ?, ?, '[]', 0, '', 1,
            'Prices automatically stay aligned with live market rates & resources.',
            'Pay in full, start with a deposit, or request a custom quote — all payment methods accepted.',
            '', ?, ?, 'available', '', 45, 'Select & Pay', '', '',
            'published', 1, ?, ?, ?, ?, ?,
            1, ?, ?, ?, 'USD', 'market_baseline_2026',
            'Calibrated to 2026 independent software, cloud, AI & studio market rates.',
            ?, 1.0, ?, ?, ?
          )`
        )
        .bind(
          svc.id,
          svc.slug,
          svc.categoryId,
          svc.title,
          svc.tagline,
          svc.shortDescription,
          svc.detailedDescription,
          JSON.stringify(svc.benefits || []),
          JSON.stringify(svc.deliverables || []),
          JSON.stringify(svc.clientRequirements || []),
          JSON.stringify(svc.faqs || []),
          JSON.stringify(svc.relatedProjectIds || []),
          JSON.stringify(svc.relatedSkillNames || []),
          svc.journeyType || 'direct_purchase',
          JSON.stringify(svc.supportedJourneys || ['direct_purchase', 'quote_request', 'consultation']),
          svc.pricingModel || 'package',
          JSON.stringify(['package', 'fixed', 'deposit', 'milestone', 'custom_quote']),
          initialBase,
          minMinor,
          maxMinor,
          svc.depositType || 'percent',
          Number(svc.depositValue ?? 50),
          svc.deliveryTimeLabel || '5–10 days',
          svc.revisionsLabel || '2–3 rounds',
          svc.featured ? 1 : 0,
          Number(svc.displayOrder || 0),
          now,
          now,
          now,
          svc.marketLowMinor,
          svc.marketMedianMinor,
          svc.marketHighMinor,
          now,
          initialBase,
          now,
          svc.plainEnglishSummary || svc.shortDescription || ''
        )
    )

    for (const pkg of svc.packages || []) {
      const pPrice = roundToFriendlyMinorPrice(
        Math.round(initialBase * Number(pkg.priceMultiplier || 1)),
        'USD'
      )
      stmts.push(
        db
          .prepare(
            `INSERT INTO service_packages (
              id, service_id, name, slug, description, features_json, deliverables_json,
              delivery_time_label, revisions_label, currency, price_minor,
              is_available, is_recommended, display_order, created_at, updated_at, price_multiplier
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, 1, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              display_order = excluded.display_order,
              price_multiplier = CASE
                WHEN service_packages.price_multiplier <= 0 THEN excluded.price_multiplier
                ELSE service_packages.price_multiplier
              END`
          )
          .bind(
            pkg.id,
            svc.id,
            pkg.name,
            pkg.slug,
            pkg.description,
            JSON.stringify(pkg.features || []),
            JSON.stringify(pkg.deliverables || pkg.features || []),
            pkg.deliveryTimeLabel || '',
            pkg.revisionsLabel || '',
            pPrice,
            pkg.isRecommended ? 1 : 0,
            pkg.displayOrder || 0,
            now,
            now,
            Number(pkg.priceMultiplier || 1)
          )
      )
    }

    for (const addon of svc.addons || []) {
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO service_addons (
              id, service_id, name, description, pricing_model, currency, price_minor,
              is_required, allow_quantity, max_quantity, compatible_package_ids_json,
              is_available, display_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'USD', ?, 0, 0, 10, '[]', 1, ?, ?, ?)`
          )
          .bind(
            addon.id,
            svc.id,
            addon.name,
            addon.description,
            addon.pricingModel || 'fixed',
            Number(addon.priceMinor || 0),
            addon.displayOrder || 0,
            now,
            now
          )
      )
    }

    if (svc.marginConfig) {
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO pricing_margin_configs (
              id, service_id, target_margin_percent, overhead_buffer_percent,
              estimated_hours, hourly_labor_rate_minor, currency, notes, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'USD', 'Seeded skill-tier delivery & margin profile', ?)`
          )
          .bind(
            `mc-${svc.id}`,
            svc.id,
            svc.marginConfig.targetMarginPercent ?? 44,
            svc.marginConfig.overheadBufferPercent ?? 15,
            svc.marginConfig.estimatedHours ?? 10,
            svc.marginConfig.hourlyLaborRateMinor ?? 2500,
            now
          )
      )
    }
  }

  // 3. Seed All 32 Business Resources & Smart Service Allocations
  for (const res of BUSINESS_RESOURCES_SEED) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO business_resources (
            id, name, description, category, provider, cost_minor, currency,
            billing_frequency, cost_type, start_date, renewal_date, expiry_date,
            status, notes, receipt_media_id, is_general_operating, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'active', '', '', ?, ?, ?)`
        )
        .bind(
          res.id,
          res.name,
          res.description,
          res.category,
          res.provider,
          res.costMinor,
          res.currency || 'USD',
          res.billingFrequency || 'monthly',
          res.costType || 'recurring',
          now.slice(0, 10),
          res.isGeneralOperating ? 1 : 0,
          now,
          now
        )
    )

    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO resource_cost_history (
            id, resource_id, cost_minor, currency, billing_frequency, effective_date, note, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'Default business resource baseline recorded', ?)`
        )
        .bind(
          `rch-${res.id}`,
          res.id,
          res.costMinor,
          res.currency || 'USD',
          res.billingFrequency || 'monthly',
          now.slice(0, 10),
          now
        )
    )

    if (Array.isArray(res.allocCategoryIds) && res.allocCategoryIds.length > 0) {
      const targetSvcIds = res.allocCategoryIds.flatMap(
        (catId) => servicesByCategory.get(catId) || []
      )
      for (const targetSvcId of targetSvcIds) {
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO resource_allocations (
                id, resource_id, service_id, allocation_method, allocation_percent,
                fixed_amount_minor, usage_units, notes, created_at, updated_at
              ) VALUES (?, ?, ?, 'equal', 0, 0, 0, 'Auto-mapped by service category', ?, ?)`
            )
            .bind(`alloc-${res.id}-${targetSvcId}`, res.id, targetSvcId, now, now)
        )
      }
    }
  }

  // Execute in safe chunks of 60 statements
  const CHUNK = 60
  for (let i = 0; i < stmts.length; i += CHUNK) {
    await db.batch(stmts.slice(i, i + CHUNK))
  }

  // 4. Seed default consultation availability windows (Mon–Fri 09:00–17:00 UTC) ONLY if table is empty
  const existingAvail = await db
    .prepare('SELECT COUNT(*) AS cnt FROM service_availability_rules')
    .first()
    .catch(() => ({ cnt: 0 }))
  if (Number(existingAvail?.cnt || 0) === 0) {
    const availStmts = [1, 2, 3, 4, 5].map((weekday) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO service_availability_rules (
            id, service_id, weekday, specific_date, start_time, end_time,
            timezone, slot_duration_min, is_blocked, is_active, created_at, updated_at
          ) VALUES (?, '', ?, '', '09:00', '17:00', 'UTC', 45, 0, 1, ?, ?)`
        )
        .bind(`avail-default-wd-${weekday}`, weekday, now, now)
    )
    await db.batch(availStmts)
  }

  // 5. Compile prices immediately from seeded resources + labor + market benchmarks
  await compileDynamicServicePrices(db, null, {
    triggerSource: 'seed',
    runAiResearch: false,
    refreshFx: false,
    applyPrices: true,
    ignoreStepClamp: true,
    actorId: 'system-seed',
  })

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES (?, '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`
    )
    .bind(CATALOG_SEEDED_KEY, now)
    .run()

  return {
    seeded: true,
    categoriesCount: SERVICE_CATEGORIES_SEED.length,
    servicesCount: SERVICES_CATALOG_SEED.length,
    resourcesCount: BUSINESS_RESOURCES_SEED.length,
  }
}

/**
 * Non-blocking stale background pricing refresh when visitors load services.
 */
export function maybeTriggerBackgroundPricingSync(env, ctx) {
  const db = env?.DB
  if (!db || !ctx || typeof ctx.waitUntil !== 'function') return
  if (inFlightBackgroundSync.get(db)) return

  const task = (async () => {
    try {
      const cfg = await readPricingEngineConfig(db)
      if (!cfg.autoSyncEnabled) return
      const lastMs = cfg.lastSyncAt ? Date.parse(cfg.lastSyncAt) : 0
      const intervalMs = Math.max(1, Number(cfg.syncIntervalHours || 24)) * 60 * 60 * 1000
      if (lastMs && Date.now() - lastMs < intervalMs) return

      await compileDynamicServicePrices(db, env, {
        triggerSource: 'stale_refresh',
        runAiResearch: true,
        refreshFx: true,
        applyPrices: true,
      })
    } catch {
      // Never impact public page latency or throw unhandled rejections
    } finally {
      inFlightBackgroundSync.delete(db)
    }
  })()

  inFlightBackgroundSync.set(db, task)
  ctx.waitUntil(task)
}

/**
 * Entry point for Cloudflare Workers Cron Trigger (`scheduled`).
 */
export async function runScheduledPricingSync(env) {
  if (!env?.DB) return { ok: false, error: 'DB binding missing.' }
  await ensureResourcesSchema(env.DB)
  await ensurePricingEngineSchema(env.DB)
  const cfg = await readPricingEngineConfig(env.DB)
  if (!cfg.autoSyncEnabled) {
    return { ok: true, skipped: true, reason: 'autoSyncEnabled is false' }
  }
  return compileDynamicServicePrices(env.DB, env, {
    triggerSource: 'cron',
    runAiResearch: true,
    refreshFx: true,
    applyPrices: true,
    actorId: 'cron-scheduler',
  })
}

/**
 * Public pricing metadata, edge visitor geolocation -> currency detection & learning signal routes.
 * Always served with `Cache-Control: private, no-store` so visitor geolocation never leaks across users.
 */
export async function handlePublicPricingRoutes(request, env, url) {
  const path = url.pathname
  if (
    path !== '/api/services/pricing-meta' &&
    path !== '/api/visitor/locale' &&
    path !== '/api/services/signal'
  ) {
    return null
  }
  await ensurePricingEngineSchema(env.DB)

  if (
    (path === '/api/services/pricing-meta' || path === '/api/visitor/locale') &&
    request.method === 'GET'
  ) {
    const visitor = detectVisitorLocaleFromRequest(request)
    const [fx, config] = await Promise.all([
      getLiveFxRates(env, { allowNetwork: true }),
      readPricingEngineConfig(env.DB),
    ])
    return jsonResponse(
      {
        visitor,
        fx,
        pricingEngine: {
          autoSyncEnabled: config.autoSyncEnabled,
          strategy: config.strategy,
          lastSyncAt: config.lastSyncAt,
        },
      },
      200,
      {
        'Cache-Control': 'private, no-store, max-age=0',
        Vary: 'CF-IPCountry, Accept-Language',
      }
    )
  }

  if (path === '/api/services/signal' && request.method === 'POST') {
    const parsed = await readJsonBody(request, 8 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const serviceId = cleanSingleLine(parsed.data?.serviceId, 64)
    const signalType = cleanSingleLine(parsed.data?.signalType, 40)
    if (!serviceId || !ALLOWED_PUBLIC_SIGNALS.has(signalType)) {
      return jsonResponse({ error: 'Invalid signal payload.' }, 400)
    }
    const exists = await env.DB.prepare(
      "SELECT id FROM services WHERE id = ? AND publication_status = 'published' AND deleted_at = ''"
    )
      .bind(serviceId)
      .first()
    if (!exists) return jsonResponse({ ok: false }, 404)

    await recordPricingLearningSignal(env.DB, {
      serviceId,
      signalType,
      weight: signalType === 'configurator_open' ? 1.2 : 0.6,
    })
    return jsonResponse({ ok: true })
  }

  return null
}

/**
 * Admin Pricing Engine routes: status, config update, market sync + compile, seed/restore defaults.
 */
export async function handleAdminPricingRoutes(
  request,
  env,
  url,
  ctx,
  session,
  { purgePublicEdgeCache } = {}
) {
  const path = url.pathname
  if (!path.startsWith('/api/admin/pricing')) return null

  await ensureResourcesSchema(env.DB)
  await ensurePricingEngineSchema(env.DB)

  if (path === '/api/admin/pricing/status' && request.method === 'GET') {
    const denied = requirePermission(session, 'resources:read')
    if (denied) return denied

    const [config, fx, aiStatus, { results: runs }, { results: signalCounts }] = await Promise.all([
      readPricingEngineConfig(env.DB),
      getLiveFxRates(env, { allowNetwork: false }),
      getSanitizedAiStatusForAdmin(env).catch(() => ({ configured: false })),
      env.DB.prepare('SELECT * FROM pricing_sync_runs ORDER BY created_at DESC LIMIT 15').all(),
      env.DB.prepare(
        `SELECT signal_type, COUNT(*) AS cnt FROM pricing_learning_signals GROUP BY signal_type`
      ).all(),
    ])

    return jsonResponse({
      config,
      fx,
      ai: {
        configured: Boolean(aiStatus?.configured),
        provider: aiStatus?.provider || 'none',
        model: aiStatus?.model || '',
      },
      signalCounts: Object.fromEntries(
        (signalCounts || []).map((r) => [r.signal_type, Number(r.cnt || 0)])
      ),
      recentRuns: (runs || []).map((r) => ({
        id: r.id,
        triggerSource: r.trigger_source,
        aiUsed: Boolean(r.ai_used),
        aiProvider: r.ai_provider,
        fxSource: r.fx_source,
        servicesEvaluated: Number(r.services_evaluated || 0),
        servicesUpdated: Number(r.services_updated || 0),
        summary: parseJsonObjectSafe(r.summary_json, {}),
        createdAt: r.created_at,
      })),
    })
  }

  if (path === '/api/admin/pricing/config' && request.method === 'PUT') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const config = await savePricingEngineConfig(env.DB, parsed.data || {})
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'pricing_engine.config',
      entityType: 'pricing_engine',
      summary: `Updated pricing engine config (strategy=${config.strategy}, autoSync=${config.autoSyncEnabled})`,
    })
    return jsonResponse({ ok: true, config })
  }

  if (path === '/api/admin/pricing/sync' && request.method === 'POST') {
    const denied = requirePermission(session, 'resources:write')
    if (denied) return denied
    const parsed = await readJsonBody(request).catch(() => ({ ok: true, data: {} }))
    const body = parsed?.ok ? parsed.data || {} : {}

    const result = await compileDynamicServicePrices(env.DB, env, {
      triggerSource: 'manual',
      runAiResearch: body.runAiResearch !== false,
      refreshFx: body.refreshFx !== false,
      applyPrices: body.applyPrices !== false,
      ignoreStepClamp: Boolean(body.ignoreStepClamp),
      targetServiceIds: Array.isArray(body.targetServiceIds) ? body.targetServiceIds : null,
      actorId: session?.sub || 'owner',
    })

    if (result.servicesUpdated > 0 && typeof purgePublicEdgeCache === 'function') {
      purgePublicEdgeCache(url.origin, env, ctx)
    }

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'pricing_engine.sync',
      entityType: 'pricing_engine',
      entityId: result.runId || '',
      summary: `Compiled prices for ${result.servicesEvaluated} services (${result.servicesUpdated} updated, AI=${Boolean(result.aiResearch?.aiUsed)})`,
    })
    return jsonResponse(result)
  }

  if (path === '/api/admin/pricing/seed-defaults' && request.method === 'POST') {
    const denied = requirePermission(session, 'services:write')
    if (denied) return denied

    const res = await seedComprehensiveServicesAndResourcesIfNeeded(env.DB, {
      forceMerge: true,
    })
    if (typeof purgePublicEdgeCache === 'function') {
      purgePublicEdgeCache(url.origin, env, ctx)
    }
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'catalog.seed_defaults',
      entityType: 'services',
      summary: `Synced default comprehensive services & resources catalogue (${res.servicesCount || 0} services, ${res.resourcesCount || 0} resources)`,
    })
    return jsonResponse({ ok: true, ...res })
  }

  return null
}
