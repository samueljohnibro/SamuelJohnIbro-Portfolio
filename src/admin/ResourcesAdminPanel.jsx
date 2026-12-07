import { useCallback, useEffect, useState } from 'react'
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

export function ResourcesAdminPanel({ onNotify }) {
  const [resources, setResources] = useState([])
  const [allocations, setAllocations] = useState([])
  const [intelligence, setIntelligence] = useState({ summary: {}, recommendations: [] })
  const [services, setServices] = useState([])
  const [form, setForm] = useState({
    name: '',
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
    targetMarginPercent: 40,
    overheadBufferPercent: 15,
    estimatedHours: 0,
    hourlyLaborRateMajor: 0,
  })

  const loadData = useCallback(async () => {
    try {
      const [resData, svcData] = await Promise.all([
        fetch('/api/admin/resources', { cache: 'no-store' }),
        fetch('/api/admin/services', { cache: 'no-store' }),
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
      category: 'software_subscription',
      provider: '',
      costMajor: '',
      currency: 'USD',
      billingFrequency: 'monthly',
      renewalDate: '',
      isGeneralOperating: true,
      notes: '',
    })
    onNotify?.('Resource recorded.', 'success')
    await loadData()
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
      onNotify?.('Pricing intelligence assumptions updated.', 'success')
      await loadData()
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Business Resource Register &amp; Pricing Intelligence</h2>
          <p>
            Private internal register of subscriptions, hosting, domains, APIs,
            equipment, and contractors. Costs inform pricing recommendations and
            never silently modify published service prices or historical orders.
          </p>
        </div>
      </div>

      <div className="admin-alert admin-alert-info" style={{ marginBottom: 16 }}>
        Active Resources: <strong>{intelligence.summary?.activeResourceCount || 0}</strong> ·
        Est. Monthly Recurring:{' '}
        <strong>{formatMinorMoney(intelligence.summary?.totalMonthlyRecurringMinor || 0, 'USD')}</strong>{' '}
        · One-time Capital:{' '}
        <strong>{formatMinorMoney(intelligence.summary?.totalOneTimeCapitalMinor || 0, 'USD')}</strong>
      </div>

      <div className="admin-grid-2" style={{ alignItems: 'start' }}>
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
                  <option value="one_time">One-time</option>
                  <option value="usage_based">Usage-based</option>
                </select>
              </div>
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  placeholder="Provider (optional)"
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
              <label className="admin-switch-row">
                <input
                  type="checkbox"
                  checked={form.isGeneralOperating}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, isGeneralOperating: e.target.checked }))
                  }
                />
                Shared general operating cost (if not explicitly allocated)
              </label>
              <button type="submit" className="admin-btn admin-btn-sm admin-btn-gold">
                + Record Resource
              </button>
            </div>
          </form>

          {resources.map((r) => (
            <div key={r.id} className="admin-item-card">
              <div className="admin-item-head">
                <div>
                  <strong>{r.name}</strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                    {r.category.replace(/_/g, ' ')} ·{' '}
                    {formatMinorMoney(r.costMinor, r.currency)} ({r.billingFrequency}) ·
                    Monthly eq: {formatMinorMoney(r.monthlyEquivalentMinor, r.currency)}
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-danger"
                  onClick={async () => {
                    await fetch(`/api/admin/resources/${r.id}`, { method: 'DELETE' })
                    await loadData()
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>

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
                Save Allocation ({allocations.length} total)
              </button>
            </div>
          </form>

          <form className="admin-item-card" onSubmit={handleSaveMarginConfig} noValidate>
            <strong>Margin &amp; Overhead Assumptions</strong>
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
                placeholder="Hourly rate (major)"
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
              Update Assumptions
            </button>
          </form>

          {/* Pricing Recommendations */}
          <div className="admin-item-card">
            <strong>Pricing Intelligence Recommendations (Read-Only Advisory)</strong>
            {(intelligence.recommendations || []).length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginTop: 8 }}>
                Create services in the Services tab to view per-service cost &amp;
                margin guidance.
              </p>
            ) : (
              <div className="admin-stack" style={{ marginTop: 10 }}>
                {intelligence.recommendations.map((rec) => (
                  <div
                    key={rec.serviceId}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      border: '1px solid rgba(163, 163, 163, 0.16)',
                    }}
                  >
                    <strong>{rec.serviceTitle}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 4 }}>
                      Published: {formatMinorMoney(rec.publishedBasePriceMinor, rec.publishedCurrency)} ·
                      Est. Delivery Cost:{' '}
                      {formatMinorMoney(rec.estimatedDeliveryCostMinor, rec.publishedCurrency)} ·
                      Suggested Min:{' '}
                      <span style={{ color: '#f3d085' }}>
                        {formatMinorMoney(rec.suggestedMinimumPriceMinor, rec.publishedCurrency)}
                      </span>{' '}
                      – {formatMinorMoney(rec.suggestedRangeMaxMinor, rec.publishedCurrency)}
                      {rec.estimatedGrossMarginPercent !== null &&
                        ` · Est. Gross Margin: ${rec.estimatedGrossMarginPercent}%`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
