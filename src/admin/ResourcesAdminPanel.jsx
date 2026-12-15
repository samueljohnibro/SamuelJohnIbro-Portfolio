import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatMinorMoney } from '../data/servicesMeta.js'

const RESOURCE_CATEGORIES = [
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

function broadcastServicesUpdated() {
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel('sji-portfolio-updates')
    ch.postMessage({ type: 'services-updated' })
    ch.close()
  }
}

export function ResourcesAdminPanel({ onNotify }) {
  const [resources, setResources] = useState([])
  const [allocations, setAllocations] = useState([])
  const [intelligence, setIntelligence] = useState({ summary: {}, recommendations: [] })
  const [services, setServices] = useState([])
  const [pricingStatus, setPricingStatus] = useState(null)
  const [engineCfg, setEngineCfg] = useState({
    autoSyncEnabled: true,
    autoSyncOnResourceChange: false,
    strategy: 'balanced',
    marketWeight: 0.62,
    maxStepChangePct: 18,
    paymentFeeGrossUpPct: 3.5,
    syncIntervalHours: 24,
  })
  const [syncBusy, setSyncBusy] = useState(false)
  const [lastSyncResult, setLastSyncResult] = useState(null)

  const [categoryFilter, setCategoryFilter] = useState('all')
  const [resourceSearch, setResourceSearch] = useState('')
  const [editingResourceId, setEditingResourceId] = useState('')
  const [editCostMajor, setEditCostMajor] = useState('')

  const [form, setForm] = useState({
    name: '',
    description: '',
    category: 'software_subscription',
    provider: '',
    costMajor: '',
    currency: 'USD',
    billingFrequency: 'monthly',
    renewalDate: '',
    isGeneralOperating: true,
    notes: '',
  })
  const [allocForm, setAllocForm] = useState({
    resourceId: '',
    serviceId: '',
    allocationMethod: 'percentage',
    allocationPercent: 50,
    fixedAmountMajor: 0,
  })
  const [marginForm, setMarginForm] = useState({
    serviceId: '__default__',
    targetMarginPercent: 44,
    overheadBufferPercent: 15,
    estimatedHours: 10,
    hourlyLaborRateMajor: 25,
  })

  const loadData = useCallback(async () => {
    try {
      const [resData, svcData, pricingRes] = await Promise.all([
        fetch('/api/admin/resources', { cache: 'no-store' }),
        fetch('/api/admin/services', { cache: 'no-store' }),
        fetch('/api/admin/pricing/status', { cache: 'no-store' }),
      ])
      if (resData.ok) {
        const d = await resData.json()
        setResources(d.resources || [])
        setAllocations(d.allocations || [])
        setIntelligence(d.intelligence || { summary: {}, recommendations: [] })
      }
      if (svcData.ok) {
        setServices((await svcData.json()).services || [])
      }
      if (pricingRes.ok) {
        const p = await pricingRes.json()
        setPricingStatus(p)
        if (p?.config) {
          setEngineCfg((prev) => ({ ...prev, ...p.config }))
        }
      }
    } catch (err) {
      onNotify?.(err.message, 'error')
    }
  }, [onNotify])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadData()
    })
    return () => {
      active = false
    }
  }, [loadData])

  const filteredResources = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase()
    return resources.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false
      if (!q) return true
      return [r.name, r.provider, r.description, r.category].join(' ').toLowerCase().includes(q)
    })
  }, [resources, categoryFilter, resourceSearch])

  const handleSaveEngineConfig = async (e) => {
    e.preventDefault()
    setSyncBusy(true)
    try {
      const res = await fetch('/api/admin/pricing/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(engineCfg),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save pricing engine rules.')
      onNotify?.('Dynamic market pricing rules saved.', 'success')
      await loadData()
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const handleRunMarketSync = async ({ runAiResearch = true, targetServiceIds = null } = {}) => {
    setSyncBusy(true)
    try {
      const res = await fetch('/api/admin/pricing/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runAiResearch,
          refreshFx: true,
          applyPrices: true,
          ignoreStepClamp: Boolean(targetServiceIds),
          ...(targetServiceIds ? { targetServiceIds } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Pricing compilation failed.')
      setLastSyncResult(data)
      broadcastServicesUpdated()
      onNotify?.(
        `Compiled ${data.servicesEvaluated} services (${data.servicesUpdated} live prices updated${data.aiResearch?.aiUsed ? ` via ${data.aiResearch.provider}` : ''}).`,
        'success'
      )
      await loadData()
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const handleSeedDefaults = async () => {
    setSyncBusy(true)
    try {
      const res = await fetch('/api/admin/pricing/seed-defaults', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not sync default resources & services.')
      broadcastServicesUpdated()
      onNotify?.('Synced all default services & business resources without overwriting custom edits.', 'success')
      await loadData()
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const handleCreateResource = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) {
      onNotify?.('Please enter a resource name.', 'error')
      return
    }
    const res = await fetch('/api/admin/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...form,
        costMinor: Math.round((Number(form.costMajor) || 0) * 100),
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      onNotify?.(data.error || 'Could not create resource.', 'error')
      return
    }
    setForm({
      name: '',
      description: '',
      category: 'software_subscription',
      provider: '',
      costMajor: '',
      currency: 'USD',
      billingFrequency: 'monthly',
      renewalDate: '',
      isGeneralOperating: true,
      notes: '',
    })
    onNotify?.('Resource recorded. Click "Recompile Prices Now" whenever you want live prices updated.', 'success')
    await loadData()
  }

  const handleQuickUpdateResource = async (resourceId, patch) => {
    const res = await fetch(`/api/admin/resources/${encodeURIComponent(resourceId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (res.ok) {
      setEditingResourceId('')
      onNotify?.('Resource updated.', 'success')
      await loadData()
    }
  }

  const handleSaveAllocation = async (e) => {
    e.preventDefault()
    if (!allocForm.resourceId || !allocForm.serviceId) return
    const res = await fetch('/api/admin/resources/allocations', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...allocForm,
        fixedAmountMinor: Math.round((Number(allocForm.fixedAmountMajor) || 0) * 100),
      }),
    })
    if (res.ok) {
      onNotify?.('Resource allocation saved.', 'success')
      await loadData()
    }
  }

  const handleSaveMarginConfig = async (e) => {
    e.preventDefault()
    const res = await fetch('/api/admin/resources/margin-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...marginForm,
        hourlyLaborRateMinor: Math.round((Number(marginForm.hourlyLaborRateMajor) || 0) * 100),
      }),
    })
    if (res.ok) {
      onNotify?.('Delivery hours & margin assumptions updated.', 'success')
      await loadData()
    }
  }

  const totalSignals = Object.values(pricingStatus?.signalCounts || {}).reduce(
    (sum, v) => sum + Number(v || 0),
    0
  )

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Business Resource Register &amp; Self-Learning Market Pricing</h2>
          <p>
            Every tool, cloud service, AI API, hardware asset, utility, and operating cost lives
            here. The Dynamic Pricing Engine compiles your resources, labor margins, live FX, AI
            market benchmarks, and real buyer demand to keep service prices accurate automatically.
          </p>
        </div>
        <div className="admin-item-actions" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={syncBusy}
            onClick={handleSeedDefaults}
          >
            Sync Missing Defaults
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-gold"
            disabled={syncBusy}
            onClick={() => handleRunMarketSync({ runAiResearch: true })}
          >
            {syncBusy ? 'Compiling Market & Resources...' : '⚡ Sync Market & Recompile All Prices'}
          </button>
        </div>
      </div>

      {/* Live Summary Telemetry */}
      <div className="admin-alert admin-alert-info" style={{ marginBottom: 16 }}>
        Active Resources: <strong>{intelligence.summary?.activeResourceCount || 0}</strong> ({resources.length} total) ·
        Monthly Recurring:{' '}
        <strong>{formatMinorMoney(intelligence.summary?.totalMonthlyRecurringMinor || 0, 'USD')}</strong> ·
        One-time Capital:{' '}
        <strong>{formatMinorMoney(intelligence.summary?.totalOneTimeCapitalMinor || 0, 'USD')}</strong> ·
        Learning Signals: <strong>{totalSignals}</strong> ·
        Live FX ({pricingStatus?.fx?.source || 'baseline'}):{' '}
        <strong>
          $1 = ₦{Math.round(pricingStatus?.fx?.rates?.NGN || 1550)} / £
          {(pricingStatus?.fx?.rates?.GBP || 0.79).toFixed(2)} / €
          {(pricingStatus?.fx?.rates?.EUR || 0.92).toFixed(2)}
        </strong>
      </div>

      {lastSyncResult && (
        <div className="admin-alert admin-alert-success" style={{ marginBottom: 16 }}>
          <strong>
            Last Run: Compiled {lastSyncResult.servicesEvaluated} services ({lastSyncResult.servicesUpdated}{' '}
            prices updated)
          </strong>{' '}
          · FX: {lastSyncResult.fx?.source || 'baseline'} · AI Market Research:{' '}
          {lastSyncResult.aiResearch?.aiUsed
            ? `${lastSyncResult.aiResearch.provider} (${lastSyncResult.aiResearch.updatedCount} benchmarks refreshed)`
            : lastSyncResult.aiResearch?.error || 'Calibrated baselines + live resource costs'}
        </div>
      )}

      {/* Dynamic Market Pricing Engine Controls */}
      <form className="admin-item-card" style={{ marginBottom: 18 }} onSubmit={handleSaveEngineConfig} noValidate>
        <div className="admin-item-head">
          <div>
            <strong>Self-Learning Market Pricing Engine</strong>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Runs automatically every day via Cloudflare Cron + stale refresh · AI Research:{' '}
              {pricingStatus?.ai?.configured
                ? `Connected (${pricingStatus.ai.provider} / ${pricingStatus.ai.model})`
                : 'Add Gemini or OpenAI key in AI API Keys for live AI market research'}
              {pricingStatus?.config?.lastSyncAt
                ? ` · Last Sync: ${new Date(pricingStatus.config.lastSyncAt).toLocaleString()}`
                : ''}
            </div>
          </div>
          <button type="submit" className="admin-btn admin-btn-sm admin-btn-primary" disabled={syncBusy}>
            Save Engine Rules
          </button>
        </div>

        <div className="admin-grid-3" style={{ marginTop: 12 }}>
          <div className="admin-field">
            <label className="admin-field-label">Market Positioning Strategy</label>
            <select
              className="admin-select"
              value={engineCfg.strategy}
              onChange={(e) => setEngineCfg((c) => ({ ...c, strategy: e.target.value }))}
            >
              <option value="competitive">Competitive (Faster bookings)</option>
              <option value="balanced">Balanced (Market Median)</option>
              <option value="premium">Premium (High-margin specialist)</option>
            </select>
          </div>
          <div className="admin-field">
            <label className="admin-field-label">
              Market vs Resource Cost Blend ({Math.round(engineCfg.marketWeight * 100)}% market)
            </label>
            <input
              type="number"
              min="0"
              max="0.95"
              step="0.05"
              className="admin-input"
              value={engineCfg.marketWeight}
              onChange={(e) => setEngineCfg((c) => ({ ...c, marketWeight: Number(e.target.value) }))}
            />
          </div>
          <div className="admin-field">
            <label className="admin-field-label">Max Auto-Adjustment Per Cycle (%)</label>
            <input
              type="number"
              min="5"
              max="50"
              className="admin-input"
              value={engineCfg.maxStepChangePct}
              onChange={(e) =>
                setEngineCfg((c) => ({ ...c, maxStepChangePct: Number(e.target.value) }))
              }
            />
          </div>
        </div>

        <div className="admin-grid-3" style={{ marginTop: 10 }}>
          <div className="admin-field">
            <label className="admin-field-label">Payment Gateway Fee Buffer (%)</label>
            <input
              type="number"
              min="0"
              max="15"
              step="0.5"
              className="admin-input"
              value={engineCfg.paymentFeeGrossUpPct}
              onChange={(e) =>
                setEngineCfg((c) => ({ ...c, paymentFeeGrossUpPct: Number(e.target.value) }))
              }
            />
          </div>
          <div className="admin-field">
            <label className="admin-field-label">Auto-Refresh Interval (Hours)</label>
            <input
              type="number"
              min="1"
              max="168"
              className="admin-input"
              value={engineCfg.syncIntervalHours}
              onChange={(e) =>
                setEngineCfg((c) => ({ ...c, syncIntervalHours: Number(e.target.value) }))
              }
            />
          </div>
          <div className="admin-field" style={{ justifyContent: 'flex-end' }}>
            <label className="admin-switch-row">
              <input
                type="checkbox"
                checked={engineCfg.autoSyncEnabled}
                onChange={(e) =>
                  setEngineCfg((c) => ({ ...c, autoSyncEnabled: e.target.checked }))
                }
              />
              Enable Scheduled Auto-Updating Prices
            </label>
          </div>
        </div>
      </form>

      <div className="admin-grid-2" style={{ alignItems: 'start' }}>
        {/* Left Column: Resource Register */}
        <div className="admin-stack">
          <form className="admin-item-card" onSubmit={handleCreateResource} noValidate>
            <strong>Add Business Resource / Expense</strong>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  required
                  placeholder="Resource name (e.g. Cloudflare / IDE / Domain)"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
                <select
                  className="admin-select"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                >
                  {RESOURCE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-grid-3">
                <input
                  type="number"
                  step="0.01"
                  className="admin-input"
                  placeholder="Cost (e.g. 20.00)"
                  value={form.costMajor}
                  onChange={(e) => setForm((f) => ({ ...f, costMajor: e.target.value }))}
                />
                <input
                  className="admin-input"
                  placeholder="Currency"
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                />
                <select
                  className="admin-select"
                  value={form.billingFrequency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, billingFrequency: e.target.value }))
                  }
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="one_time">One-time (Amortized)</option>
                  <option value="usage_based">Usage-based</option>
                </select>
              </div>
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  placeholder="Provider (e.g. AWS, Cloudflare, Figma)"
                  value={form.provider}
                  onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value }))}
                />
                <input
                  type="date"
                  className="admin-input"
                  value={form.renewalDate}
                  onChange={(e) => setForm((f) => ({ ...f, renewalDate: e.target.value }))}
                />
              </div>
              <input
                className="admin-input"
                placeholder="Short description of how this resource supports services"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
              <label className="admin-switch-row">
                <input
                  type="checkbox"
                  checked={form.isGeneralOperating}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, isGeneralOperating: e.target.checked }))
                  }
                />
                Shared general operating cost (if not allocated to specific services)
              </label>
              <button type="submit" className="admin-btn admin-btn-sm admin-btn-gold">
                + Record Resource
              </button>
            </div>
          </form>

          {/* Resource Filter Bar */}
          <div className="admin-item-card">
            <div className="admin-grid-2">
              <input
                type="search"
                className="admin-input"
                placeholder={`Filter ${resources.length} resources...`}
                value={resourceSearch}
                onChange={(e) => setResourceSearch(e.target.value)}
              />
              <select
                className="admin-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories ({resources.length})</option>
                {RESOURCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace(/_/g, ' ')} ({resources.filter((r) => r.category === c).length})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="admin-stack" style={{ maxHeight: 760, overflowY: 'auto', paddingRight: 4 }}>
            {filteredResources.map((r) => (
              <div key={r.id} className="admin-item-card">
                <div className="admin-item-head">
                  <div style={{ flex: 1 }}>
                    <strong>
                      {r.name}{' '}
                      {r.status !== 'active' && (
                        <span className="admin-chip" style={{ marginLeft: 6 }}>
                          {r.status}
                        </span>
                      )}
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 2 }}>
                      {r.category.replace(/_/g, ' ')}
                      {r.provider ? ` · ${r.provider}` : ''} ·{' '}
                      <strong>{formatMinorMoney(r.costMinor, r.currency)}</strong> ({r.billingFrequency}) ·
                      Monthly eq: {formatMinorMoney(r.monthlyEquivalentMinor, r.currency)}
                    </div>
                    {r.description && (
                      <div style={{ fontSize: '0.76rem', color: '#bdbdbd', marginTop: 4 }}>
                        {r.description}
                      </div>
                    )}
                  </div>
                  <div className="admin-item-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => {
                        setEditingResourceId(editingResourceId === r.id ? '' : r.id)
                        setEditCostMajor(String((r.costMinor || 0) / 100))
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() =>
                        handleQuickUpdateResource(r.id, {
                          status: r.status === 'active' ? 'paused' : 'active',
                        })
                      }
                    >
                      {r.status === 'active' ? 'Pause' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-danger"
                      onClick={async () => {
                        await fetch(`/api/admin/resources/${r.id}`, { method: 'DELETE' })
                        await loadData()
                      }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                {editingResourceId === r.id && (
                  <div className="admin-inline-add" style={{ marginTop: 10 }}>
                    <input
                      type="number"
                      step="0.01"
                      className="admin-input"
                      value={editCostMajor}
                      onChange={(e) => setEditCostMajor(e.target.value)}
                      placeholder="New cost"
                    />
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-primary"
                      onClick={() =>
                        handleQuickUpdateResource(r.id, {
                          costMinor: Math.round((Number(editCostMajor) || 0) * 100),
                          costChangeNote: 'Admin updated resource cost',
                        })
                      }
                    >
                      Save Cost
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Allocations, Assumptions & Compiled Pricing Intelligence */}
        <div className="admin-stack">
          <form className="admin-item-card" onSubmit={handleSaveAllocation} noValidate>
            <strong>Allocate Resource to Service</strong>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <div className="admin-grid-2">
                <select
                  className="admin-select"
                  value={allocForm.resourceId}
                  onChange={(e) =>
                    setAllocForm((a) => ({ ...a, resourceId: e.target.value }))
                  }
                >
                  <option value="">Select Resource...</option>
                  {resources.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <select
                  className="admin-select"
                  value={allocForm.serviceId}
                  onChange={(e) =>
                    setAllocForm((a) => ({ ...a, serviceId: e.target.value }))
                  }
                >
                  <option value="">Select Service...</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-grid-2">
                <select
                  className="admin-select"
                  value={allocForm.allocationMethod}
                  onChange={(e) =>
                    setAllocForm((a) => ({ ...a, allocationMethod: e.target.value }))
                  }
                >
                  <option value="direct">Direct (100%)</option>
                  <option value="percentage">Percentage (%)</option>
                  <option value="equal">Equal Split</option>
                  <option value="usage">Usage-based</option>
                  <option value="manual">Manual Fixed Amount</option>
                </select>
                <input
                  type="number"
                  className="admin-input"
                  placeholder="% or fixed major amount"
                  value={
                    allocForm.allocationMethod === 'manual'
                      ? allocForm.fixedAmountMajor
                      : allocForm.allocationPercent
                  }
                  onChange={(e) =>
                    setAllocForm((a) =>
                      a.allocationMethod === 'manual'
                        ? { ...a, fixedAmountMajor: Number(e.target.value) }
                        : { ...a, allocationPercent: Number(e.target.value) }
                    )
                  }
                />
              </div>
              <button type="submit" className="admin-btn admin-btn-sm admin-btn-primary">
                Save Allocation ({allocations.length} mapped)
              </button>
            </div>
          </form>

          <form className="admin-item-card" onSubmit={handleSaveMarginConfig} noValidate>
            <strong>Labor Hours, Rate &amp; Margin Assumptions</strong>
            <div className="admin-grid-2" style={{ marginTop: 10 }}>
              <select
                className="admin-select"
                value={marginForm.serviceId}
                onChange={(e) =>
                  setMarginForm((m) => ({ ...m, serviceId: e.target.value }))
                }
              >
                <option value="__default__">Default (All Services)</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <input
                type="number"
                className="admin-input"
                placeholder="Target margin %"
                value={marginForm.targetMarginPercent}
                onChange={(e) =>
                  setMarginForm((m) => ({
                    ...m,
                    targetMarginPercent: Number(e.target.value),
                  }))
                }
              />
            </div>
            <div className="admin-grid-2" style={{ marginTop: 8 }}>
              <input
                type="number"
                className="admin-input"
                placeholder="Estimated hours"
                value={marginForm.estimatedHours}
                onChange={(e) =>
                  setMarginForm((m) => ({ ...m, estimatedHours: Number(e.target.value) }))
                }
              />
              <input
                type="number"
                className="admin-input"
                placeholder="Hourly rate ($)"
                value={marginForm.hourlyLaborRateMajor}
                onChange={(e) =>
                  setMarginForm((m) => ({
                    ...m,
                    hourlyLaborRateMajor: Number(e.target.value),
                  }))
                }
              />
            </div>
            <button
              type="submit"
              className="admin-btn admin-btn-sm admin-btn-gold"
              style={{ marginTop: 10 }}
            >
              Update Delivery Assumptions
            </button>
          </form>

          {/* Compiled Dynamic Pricing Intelligence */}
          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>Compiled Service Prices (Resources + Market + Learning)</strong>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={syncBusy}
                onClick={() => handleRunMarketSync({ runAiResearch: false })}
              >
                Recompile From Resources
              </button>
            </div>
            {(intelligence.recommendations || []).length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginTop: 8 }}>
                No services found yet. Click &ldquo;Sync Missing Defaults&rdquo; above to load all 31
                services &amp; 32 resources.
              </p>
            ) : (
              <div
                className="admin-stack"
                style={{ marginTop: 10, maxHeight: 540, overflowY: 'auto', paddingRight: 4 }}
              >
                {intelligence.recommendations.map((rec) => {
                  const learningPct = Number(((Number(rec.learningMultiplier || 1) - 1) * 100).toFixed(1))
                  return (
                    <div
                      key={rec.serviceId}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        border: '1px solid rgba(163, 163, 163, 0.16)',
                      }}
                    >
                      <div className="admin-item-head">
                        <strong style={{ fontSize: '0.86rem' }}>{rec.serviceTitle}</strong>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <span className="admin-chip">
                            {rec.autoPricingEnabled ? 'Auto-Price ON' : 'Manual'}
                          </span>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={syncBusy}
                            onClick={() =>
                              handleRunMarketSync({
                                runAiResearch: false,
                                targetServiceIds: [rec.serviceId],
                              })
                            }
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 4, lineHeight: 1.55 }}>
                        Live Price:{' '}
                        <strong style={{ color: '#f3d085' }}>
                          {formatMinorMoney(rec.publishedBasePriceMinor, rec.publishedCurrency)}
                        </strong>{' '}
                        · Compiled:{' '}
                        <strong style={{ color: '#86efac' }}>
                          {formatMinorMoney(
                            rec.compiledPriceMinor || rec.suggestedMinimumPriceMinor,
                            rec.publishedCurrency
                          )}
                        </strong>{' '}
                        · Cost Floor:{' '}
                        {formatMinorMoney(rec.suggestedMinimumPriceMinor, rec.publishedCurrency)}
                        <br />
                        Market Range:{' '}
                        {rec.marketMedianMinor > 0
                          ? `${formatMinorMoney(rec.marketLowMinor, 'USD')} – ${formatMinorMoney(rec.marketMedianMinor, 'USD')} – ${formatMinorMoney(rec.marketHighMinor, 'USD')}`
                          : 'Not researched yet'}{' '}
                        · Demand Learning:{' '}
                        <strong>
                          {learningPct >= 0 ? `+${learningPct}%` : `${learningPct}%`}
                        </strong>
                        {rec.estimatedGrossMarginPercent !== null &&
                          ` · Est. Margin: ${rec.estimatedGrossMarginPercent}%`}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Sync Runs History */}
          {(pricingStatus?.recentRuns || []).length > 0 && (
            <div className="admin-item-card">
              <strong>Recent Pricing Sync Runs</strong>
              <div className="admin-stack" style={{ marginTop: 8 }}>
                {pricingStatus.recentRuns.slice(0, 6).map((run) => (
                  <div
                    key={run.id}
                    style={{
                      fontSize: '0.76rem',
                      color: 'var(--muted)',
                      borderBottom: '1px solid rgba(163,163,163,0.1)',
                      paddingBottom: 6,
                    }}
                  >
                    <strong style={{ color: '#f5f5f5' }}>{run.triggerSource}</strong> ·{' '}
                    {run.servicesUpdated}/{run.servicesEvaluated} updated · FX: {run.fxSource} ·{' '}
                    {run.aiUsed ? `AI: ${run.aiProvider}` : 'Baseline + Resources'} ·{' '}
                    {new Date(run.createdAt).toLocaleString()}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
