import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useConfirmDialog } from '../components/confirmDialogContext.js'
import {
  readAdminPanelState,
  writeAdminPanelState,
} from './adminLocationState.js'
import {
  AVAILABILITY_STATUSES,
  ORDER_STATUSES,
  PRICING_MODELS,
  SERVICE_JOURNEY_TYPES,
  formatMinorMoney,
} from '../data/servicesMeta.js'
import { PaymentSetupPanel } from './PaymentSetupPanel.jsx'

export function ServicesAdminPanel({
  sectionConfig,
  onChangeSectionConfig,
  onNotify,
}) {
  const [initialSavedSvcState] = useState(() =>
    readAdminPanelState('services', {
      subTab: 'catalogue',
      selectedServiceId: '',
    })
  )
  const [subTab, setSubTab] = useState(
    () => initialSavedSvcState.subTab || 'catalogue'
  )
  const [categories, setCategories] = useState([])
  const [services, setServices] = useState([])
  const [availabilityRules, setAvailabilityRules] = useState([])
  const [enquiries, setEnquiries] = useState([])
  const [consultations, setConsultations] = useState([])
  const [orders, setOrders] = useState([])
  const [paymentsData, setPaymentsData] = useState({ providers: {}, payments: [], events: [] })
  const [selectedServiceId, setSelectedServiceId] = useState(
    () => initialSavedSvcState.selectedServiceId || ''
  )
  const [serviceForm, setServiceForm] = useState(null)
  const selectedServiceIdRef = useRef(selectedServiceId)
  const serviceFormRef = useRef(serviceForm)
  const editServiceRef = useRef(null)
  useEffect(() => {
    selectedServiceIdRef.current = selectedServiceId
  }, [selectedServiceId])
  useEffect(() => {
    serviceFormRef.current = serviceForm
  }, [serviceForm])
  useEffect(() => {
    writeAdminPanelState('services', { subTab, selectedServiceId })
  }, [subTab, selectedServiceId])
  const [newCatName, setNewCatName] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [svcSearch, setSvcSearch] = useState('')
  const [newPkg, setNewPkg] = useState({ name: '', priceMajor: '', description: '', deliveryTimeLabel: '' })
  const [newAddon, setNewAddon] = useState({ name: '', priceMajor: '', description: '' })
  const [newRule, setNewRule] = useState({ weekday: '1', startTime: '09:00', endTime: '17:00', timezone: 'UTC', slotDurationMin: 45 })
  const [busy, setBusy] = useState(false)
  const { confirmDialog } = useConfirmDialog()

  const loadAll = useCallback(async () => {
    try {
      const [svcRes, enqRes, conRes, ordRes, payRes] = await Promise.all([
        fetch('/api/admin/services', { cache: 'no-store' }),
        fetch('/api/admin/enquiries', { cache: 'no-store' }),
        fetch('/api/admin/consultations', { cache: 'no-store' }),
        fetch('/api/admin/orders', { cache: 'no-store' }),
        fetch('/api/admin/payments', { cache: 'no-store' }),
      ])
      if (svcRes.ok) {
        const d = await svcRes.json()
        const loadedServices = d.services || []
        setCategories(d.categories || [])
        setServices(loadedServices)
        setAvailabilityRules(d.availabilityRules || [])
        if (selectedServiceIdRef.current && !serviceFormRef.current) {
          const matched = loadedServices.find(
            (s) => s.id === selectedServiceIdRef.current
          )
          if (matched) {
            editServiceRef.current?.(matched)
          } else {
            setSelectedServiceId('')
          }
        }
      }
      if (enqRes.ok) setEnquiries((await enqRes.json()).enquiries || [])
      if (conRes.ok) setConsultations((await conRes.json()).consultations || [])
      if (ordRes.ok) setOrders((await ordRes.json()).orders || [])
      if (payRes.ok) setPaymentsData(await payRes.json())
    } catch (err) {
      onNotify?.(err.message || 'Failed to load services data.', 'error')
    }
  }, [onNotify])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadAll()
    })
    return () => {
      active = false
    }
  }, [loadAll])

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || null,
    [services, selectedServiceId]
  )

  const filteredServices = useMemo(() => {
    const q = svcSearch.trim().toLowerCase()
    return services.filter((s) => {
      if (catFilter !== 'all' && s.categoryId !== catFilter) return false
      if (!q) return true
      return [s.title, s.tagline, s.categoryName, ...(s.relatedSkillNames || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [services, catFilter, svcSearch])

  const broadcastServices = () => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('sji-portfolio-updates')
      ch.postMessage({ type: 'services-updated' })
      ch.close()
    }
  }

  const editService = useCallback((svc) => {
    setSelectedServiceId(svc.id)
    setServiceForm({
      ...svc,
      basePriceMajor: svc.basePriceMinor ? String(svc.basePriceMinor / 100) : '0',
      minPriceMajor: svc.minPriceMinor ? String(svc.minPriceMinor / 100) : '0',
      maxPriceMajor: svc.maxPriceMinor ? String(svc.maxPriceMinor / 100) : '0',
      deliverablesText: (svc.deliverables || []).join('\n'),
      benefitsText: (svc.benefits || []).join('\n'),
      requirementsText: (svc.clientRequirements || []).join('\n'),
      skillsText: (svc.relatedSkillNames || []).join(', '),
    })
  }, [])

  useEffect(() => {
    editServiceRef.current = editService
  }, [editService])

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/services/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCatName }),
      })
      if (!res.ok) throw new Error('Could not create category.')
      setNewCatName('')
      await loadAll()
      onNotify?.('Category created.', 'success')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateService = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'New Service Draft',
          journeyType: 'quote_request',
          pricingModel: 'custom_quote',
          publicationStatus: 'draft',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to create service.')
      await loadAll()
      if (data.service) editService(data.service)
      onNotify?.('Created draft service.', 'success')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveService = async () => {
    if (!serviceForm) return
    setBusy(true)
    try {
      const payload = {
        ...serviceForm,
        basePriceMinor: Math.round((Number(serviceForm.basePriceMajor) || 0) * 100),
        minPriceMinor: Math.round((Number(serviceForm.minPriceMajor) || 0) * 100),
        maxPriceMinor: Math.round((Number(serviceForm.maxPriceMajor) || 0) * 100),
        deliverables: serviceForm.deliverablesText.split('\n').map((s) => s.trim()).filter(Boolean),
        benefits: serviceForm.benefitsText.split('\n').map((s) => s.trim()).filter(Boolean),
        clientRequirements: serviceForm.requirementsText.split('\n').map((s) => s.trim()).filter(Boolean),
        relatedSkillNames: serviceForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      }
      const res = await fetch(`/api/admin/services/${encodeURIComponent(serviceForm.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to save service.')
      await loadAll()
      broadcastServices()
      if (data.service) editService(data.service)
      onNotify?.('Saved service.', 'success')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleAddPackage = async () => {
    if (!selectedService || !newPkg.name.trim()) return
    const res = await fetch(
      `/api/admin/services/${encodeURIComponent(selectedService.id)}/packages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newPkg.name,
          description: newPkg.description,
          deliveryTimeLabel: newPkg.deliveryTimeLabel,
          currency: serviceForm?.currency || 'USD',
          priceMinor: Math.round((Number(newPkg.priceMajor) || 0) * 100),
        }),
      }
    )
    if (res.ok) {
      setNewPkg({ name: '', priceMajor: '', description: '', deliveryTimeLabel: '' })
      await loadAll()
      onNotify?.('Package added.', 'success')
    }
  }

  const handleAddAddon = async () => {
    if (!selectedService || !newAddon.name.trim()) return
    const res = await fetch(
      `/api/admin/services/${encodeURIComponent(selectedService.id)}/addons`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newAddon.name,
          description: newAddon.description,
          currency: serviceForm?.currency || 'USD',
          priceMinor: Math.round((Number(newAddon.priceMajor) || 0) * 100),
        }),
      }
    )
    if (res.ok) {
      setNewAddon({ name: '', priceMajor: '', description: '' })
      await loadAll()
      onNotify?.('Add-on added.', 'success')
    }
  }

  const handleAiAssist = async () => {
    if (!serviceForm) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType: 'service_description',
          context: {
            title: serviceForm.title,
            tagline: serviceForm.tagline,
            deliverables: serviceForm.deliverablesText,
            skills: serviceForm.skillsText,
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'AI assist unavailable.')
      setServiceForm((f) => ({
        ...f,
        shortDescription: data.draft?.shortDescription || f.shortDescription,
        detailedDescription: data.draft?.detailedDescription || f.detailedDescription,
        seoTitle: data.draft?.seoTitle || f.seoTitle,
        seoDescription: data.draft?.seoDescription || f.seoDescription,
      }))
      onNotify?.('Drafted copy via AI. Review carefully before saving.', 'info')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Services Commerce, Orders &amp; Payments</h2>
          <p>
            Configure categories, flexible pricing models, packages, add-ons,
            consultation availability, quotations, guest orders, and server-side
            payment verification.
          </p>
        </div>
        <div className="admin-item-actions" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const res = await fetch('/api/admin/pricing/seed-defaults', { method: 'POST' })
                if (!res.ok) throw new Error('Could not sync default services.')
                await loadAll()
                broadcastServices()
                onNotify?.('Synced all default services & resources.', 'success')
              } catch (err) {
                onNotify?.(err.message, 'error')
              } finally {
                setBusy(false)
              }
            }}
          >
            Sync Full Default Catalogue
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const res = await fetch('/api/admin/pricing/sync', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ runAiResearch: true, refreshFx: true, applyPrices: true }),
                })
                const d = await res.json().catch(() => ({}))
                if (!res.ok) throw new Error(d.error || 'Could not compile prices.')
                await loadAll()
                broadcastServices()
                onNotify?.(
                  `Market pricing compiled (${d.servicesUpdated || 0} updated).`,
                  'success'
                )
              } catch (err) {
                onNotify?.(err.message, 'error')
              } finally {
                setBusy(false)
              }
            }}
          >
            ⚡ Sync Market Prices
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-gold"
            disabled={busy}
            onClick={handleCreateService}
          >
            + New Service
          </button>
        </div>
      </div>

      {sectionConfig && onChangeSectionConfig && (
        <div className="admin-item-card" style={{ marginBottom: 16 }}>
          <div className="admin-grid-3">
            <div className="admin-field">
              <label className="admin-field-label">Homepage Section Label</label>
              <input
                className="admin-input"
                value={sectionConfig.label || ''}
                onChange={(e) =>
                  onChangeSectionConfig({ ...sectionConfig, label: e.target.value })
                }
              />
            </div>
            <div className="admin-field">
              <label className="admin-field-label">Homepage Heading</label>
              <input
                className="admin-input"
                value={sectionConfig.heading || ''}
                onChange={(e) =>
                  onChangeSectionConfig({ ...sectionConfig, heading: e.target.value })
                }
              />
            </div>
            <div className="admin-field" style={{ justifyContent: 'flex-end' }}>
              <label className="admin-switch-row">
                <input
                  type="checkbox"
                  checked={sectionConfig.visible !== false}
                  onChange={(e) =>
                    onChangeSectionConfig({ ...sectionConfig, visible: e.target.checked })
                  }
                />
                Show Services Section on Homepage
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="admin-chip-list" style={{ marginBottom: 18 }}>
        {[
          { id: 'catalogue', label: `Catalogue (${services.length})` },
          { id: 'payments-setup', label: 'Payments Setup (All Types)' },
          { id: 'availability', label: `Availability (${availabilityRules.length})` },
          { id: 'enquiries', label: `Quotes & Enquiries (${enquiries.length})` },
          { id: 'consultations', label: `Consultations (${consultations.length})` },
          { id: 'orders', label: `Orders & Payments (${orders.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`admin-btn admin-btn-sm${subTab === t.id ? ' admin-btn-gold' : ''}`}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'catalogue' && (
        <div className="admin-grid-2" style={{ alignItems: 'start' }}>
          <div className="admin-stack">
            <div className="admin-item-card">
              <strong style={{ fontSize: '0.88rem' }}>Service Categories</strong>
              <div className="admin-inline-add" style={{ marginTop: 8 }}>
                <input
                  className="admin-input"
                  placeholder="New category name..."
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                />
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-gold"
                  onClick={handleCreateCategory}
                >
                  Add
                </button>
              </div>
              <div className="admin-chip-list" style={{ marginTop: 10 }}>
                {categories.map((cat) => (
                  <span key={cat.id} className="admin-chip">
                    {cat.name}
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/admin/services/categories/${cat.id}`, {
                          method: 'DELETE',
                        })
                        await loadAll()
                      }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="admin-item-card">
              <div className="admin-grid-2">
                <input
                  type="search"
                  className="admin-input"
                  placeholder={`Search ${services.length} services...`}
                  value={svcSearch}
                  onChange={(e) => setSvcSearch(e.target.value)}
                />
                <select
                  className="admin-select"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                >
                  <option value="all">All Categories ({services.length})</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({services.filter((s) => s.categoryId === c.id).length})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="admin-stack" style={{ maxHeight: 740, overflowY: 'auto', paddingRight: 4 }}>
              {filteredServices.map((svc) => (
                <div
                  key={svc.id}
                  className="admin-item-card"
                  style={{
                    borderColor: selectedServiceId === svc.id ? 'var(--accent)' : undefined,
                    cursor: 'pointer',
                  }}
                  onClick={() => editService(svc)}
                >
                  <div className="admin-item-head">
                    <div>
                      <strong>{svc.title}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                        {svc.categoryName || 'Uncategorized'} · {formatMinorMoney(svc.basePriceMinor, svc.currency)}
                        {svc.autoPricingEnabled ? ' · ⚡ Auto Market Price' : ' · Manual Price'}
                      </div>
                    </div>
                    <span className="admin-chip">{svc.publicationStatus}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {serviceForm ? (
            <div className="admin-item-card">
              <div className="admin-item-head">
                <strong>Edit Service: {serviceForm.title}</strong>
                <div className="admin-item-actions">
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    disabled={busy}
                    onClick={handleAiAssist}
                  >
                    AI Draft Copy
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-primary"
                    disabled={busy}
                    onClick={handleSaveService}
                  >
                    Save Service
                  </button>
                </div>
              </div>

              <div className="admin-stack">
                <div className="admin-grid-2">
                  <div className="admin-field">
                    <label className="admin-field-label">Title *</label>
                    <input
                      className="admin-input"
                      value={serviceForm.title}
                      onChange={(e) => setServiceForm((f) => ({ ...f, title: e.target.value }))}
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Category</label>
                    <select
                      className="admin-select"
                      value={serviceForm.categoryId || ''}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, categoryId: e.target.value }))
                      }
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="admin-grid-3">
                  <div className="admin-field">
                    <label className="admin-field-label">Primary Journey</label>
                    <select
                      className="admin-select"
                      value={serviceForm.journeyType}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, journeyType: e.target.value }))
                      }
                    >
                      {SERVICE_JOURNEY_TYPES.map((j) => (
                        <option key={j.value} value={j.value}>
                          {j.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Pricing Model</label>
                    <select
                      className="admin-select"
                      value={serviceForm.pricingModel}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, pricingModel: e.target.value }))
                      }
                    >
                      {PRICING_MODELS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Publication Status</label>
                    <select
                      className="admin-select"
                      value={serviceForm.publicationStatus}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, publicationStatus: e.target.value }))
                      }
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>

                <div className="admin-grid-3">
                  <div className="admin-field">
                    <label className="admin-field-label">Currency</label>
                    <input
                      className="admin-input"
                      value={serviceForm.currency || 'USD'}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, currency: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Base Price (major units)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="admin-input"
                      value={serviceForm.basePriceMajor}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, basePriceMajor: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Availability</label>
                    <select
                      className="admin-select"
                      value={serviceForm.availabilityStatus}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, availabilityStatus: e.target.value }))
                      }
                    >
                      {AVAILABILITY_STATUSES.map((a) => (
                        <option key={a.value} value={a.value}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="admin-grid-2">
                  <div className="admin-field">
                    <label className="admin-field-label">Delivery Expectation</label>
                    <input
                      className="admin-input"
                      value={serviceForm.deliveryTimeLabel || ''}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, deliveryTimeLabel: e.target.value }))
                      }
                      placeholder="e.g. 5–7 business days"
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">External Checkout URL (optional)</label>
                    <input
                      className="admin-input"
                      value={serviceForm.externalCheckoutUrl || ''}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, externalCheckoutUrl: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="admin-field">
                  <label className="admin-switch-row">
                    <input
                      type="checkbox"
                      checked={Boolean(serviceForm.autoPricingEnabled)}
                      onChange={(e) =>
                        setServiceForm((f) => ({
                          ...f,
                          autoPricingEnabled: e.target.checked,
                        }))
                      }
                    />
                    Auto-update price dynamically from Resources, Market Benchmarks &amp; Demand Learning
                  </label>
                </div>

                <div className="admin-field">
                  <label className="admin-field-label">
                    Plain-English Summary (Shown to non-technical visitors)
                  </label>
                  <textarea
                    className="admin-textarea"
                    rows={2}
                    value={serviceForm.plainEnglishSummary || ''}
                    onChange={(e) =>
                      setServiceForm((f) => ({ ...f, plainEnglishSummary: e.target.value }))
                    }
                    placeholder="Simple explanation anyone can understand without tech jargon..."
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field-label">Short Description</label>
                  <textarea
                    className="admin-textarea"
                    rows={2}
                    value={serviceForm.shortDescription || ''}
                    onChange={(e) =>
                      setServiceForm((f) => ({ ...f, shortDescription: e.target.value }))
                    }
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field-label">Detailed Description</label>
                  <textarea
                    className="admin-textarea"
                    rows={4}
                    value={serviceForm.detailedDescription || ''}
                    onChange={(e) =>
                      setServiceForm((f) => ({ ...f, detailedDescription: e.target.value }))
                    }
                  />
                </div>

                <div className="admin-grid-2">
                  <div className="admin-field">
                    <label className="admin-field-label">Deliverables (one per line)</label>
                    <textarea
                      className="admin-textarea"
                      rows={3}
                      value={serviceForm.deliverablesText || ''}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, deliverablesText: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Related Skills (comma-separated)</label>
                    <textarea
                      className="admin-textarea"
                      rows={3}
                      value={serviceForm.skillsText || ''}
                      onChange={(e) =>
                        setServiceForm((f) => ({ ...f, skillsText: e.target.value }))
                      }
                    />
                  </div>
                </div>

                {/* Packages */}
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                  <strong>Packages ({selectedService?.packages?.length || 0})</strong>
                  {(selectedService?.packages || []).map((pkg) => (
                    <div key={pkg.id} className="admin-inline-add" style={{ marginTop: 6 }}>
                      <span style={{ flex: 1, fontSize: '0.82rem' }}>
                        {pkg.name} — {formatMinorMoney(pkg.priceMinor, pkg.currency)}
                      </span>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        onClick={async () => {
                          await fetch(`/api/admin/services/packages/${pkg.id}`, {
                            method: 'DELETE',
                          })
                          await loadAll()
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="admin-grid-3" style={{ marginTop: 8 }}>
                    <input
                      className="admin-input"
                      placeholder="Package name"
                      value={newPkg.name}
                      onChange={(e) => setNewPkg((p) => ({ ...p, name: e.target.value }))}
                    />
                    <input
                      type="number"
                      className="admin-input"
                      placeholder="Price"
                      value={newPkg.priceMajor}
                      onChange={(e) => setNewPkg((p) => ({ ...p, priceMajor: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      onClick={handleAddPackage}
                    >
                      + Add Package
                    </button>
                  </div>
                </div>

                {/* Add-ons */}
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                  <strong>Add-ons ({selectedService?.addons?.length || 0})</strong>
                  {(selectedService?.addons || []).map((a) => (
                    <div key={a.id} className="admin-inline-add" style={{ marginTop: 6 }}>
                      <span style={{ flex: 1, fontSize: '0.82rem' }}>
                        {a.name} — {formatMinorMoney(a.priceMinor, a.currency)}
                      </span>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        onClick={async () => {
                          await fetch(`/api/admin/services/addons/${a.id}`, {
                            method: 'DELETE',
                          })
                          await loadAll()
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="admin-grid-3" style={{ marginTop: 8 }}>
                    <input
                      className="admin-input"
                      placeholder="Add-on name"
                      value={newAddon.name}
                      onChange={(e) => setNewAddon((a) => ({ ...a, name: e.target.value }))}
                    />
                    <input
                      type="number"
                      className="admin-input"
                      placeholder="Price"
                      value={newAddon.priceMajor}
                      onChange={(e) => setNewAddon((a) => ({ ...a, priceMajor: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      onClick={handleAddAddon}
                    >
                      + Add Add-on
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="admin-item-card">
              <p style={{ color: 'var(--muted)' }}>
                Select or create a service to configure pricing models, packages,
                add-ons, and publication status.
              </p>
            </div>
          )}
        </div>
      )}

      {subTab === 'payments-setup' && <PaymentSetupPanel onNotify={onNotify} />}

      {subTab === 'availability' && (
        <div className="admin-stack">
          <div className="admin-item-card">
            <strong>Add Consultation Availability Window</strong>
            <div className="admin-grid-3" style={{ marginTop: 10 }}>
              <select
                className="admin-select"
                value={newRule.weekday}
                onChange={(e) => setNewRule((r) => ({ ...r, weekday: e.target.value }))}
              >
                {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
                  (d, idx) => (
                    <option key={d} value={idx}>
                      {d}
                    </option>
                  )
                )}
              </select>
              <input
                type="time"
                className="admin-input"
                value={newRule.startTime}
                onChange={(e) => setNewRule((r) => ({ ...r, startTime: e.target.value }))}
              />
              <input
                type="time"
                className="admin-input"
                value={newRule.endTime}
                onChange={(e) => setNewRule((r) => ({ ...r, endTime: e.target.value }))}
              />
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-gold"
              style={{ marginTop: 10 }}
              onClick={async () => {
                await fetch('/api/admin/services/availability', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(newRule),
                })
                await loadAll()
                onNotify?.('Availability rule added.', 'success')
              }}
            >
              + Add Availability Window
            </button>
          </div>
          {availabilityRules.map((r) => (
            <div key={r.id} className="admin-item-card">
              <div className="admin-item-head">
                <span>
                  {r.specificDate || `Weekday ${r.weekday}`} · {r.startTime} – {r.endTime} (
                  {r.timezone}) · {r.slotDurationMin}m slots
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-danger"
                  onClick={async () => {
                    await fetch(`/api/admin/services/availability/${r.id}`, {
                      method: 'DELETE',
                    })
                    await loadAll()
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'enquiries' && (
        <div className="admin-stack">
          {enquiries.length === 0 ? (
            <div className="admin-alert admin-alert-info">No enquiries or quote requests yet.</div>
          ) : (
            enquiries.map((e) => (
              <div key={e.id} className="admin-item-card">
                <div className="admin-item-head">
                  <div>
                    <strong>
                      {e.referenceCode} — {e.customerName} ({e.customerEmail})
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {e.enquiryType} · Budget: {e.budgetRange || 'N/A'} · Timeline:{' '}
                      {e.preferredTimeline || 'N/A'}
                    </div>
                  </div>
                  <select
                    className="admin-select"
                    style={{ maxWidth: 160 }}
                    value={e.status}
                    onChange={async (ev) => {
                      await fetch(`/api/admin/enquiries/${e.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ status: ev.target.value }),
                      })
                      await loadAll()
                    }}
                  >
                    {['new', 'reviewing', 'quoted', 'scheduled', 'converted', 'declined', 'archived'].map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <p style={{ fontSize: '0.84rem', color: '#d4d4d4', marginTop: 8 }}>
                  {e.projectDescription}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'consultations' && (
        <div className="admin-stack">
          {consultations.length === 0 ? (
            <div className="admin-alert admin-alert-info">No consultation bookings yet.</div>
          ) : (
            consultations.map((c) => (
              <div key={c.id} className="admin-item-card">
                <div className="admin-item-head">
                  <div>
                    <strong>
                      {c.referenceCode} — {c.customerName} ({c.scheduledDate} {c.startTime}–{c.endTime}{' '}
                      {c.timezone})
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {c.customerEmail} · Topic: {c.topic}
                    </div>
                  </div>
                  <select
                    className="admin-select"
                    style={{ maxWidth: 160 }}
                    value={c.status}
                    onChange={async (ev) => {
                      await fetch(`/api/admin/consultations/${c.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ status: ev.target.value, notifyCustomer: true }),
                      })
                      await loadAll()
                    }}
                  >
                    {['pending', 'confirmed', 'rescheduled', 'completed', 'cancelled'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'orders' && (
        <div className="admin-stack">
          <div className="admin-item-card">
            <strong>Payment Gateways Status</strong>
            <div className="admin-chip-list" style={{ marginTop: 8 }}>
              {Object.entries(paymentsData.providers || {}).map(([name, info]) => (
                <span key={name} className="admin-chip">
                  {name}: {info.configured ? 'Configured' : 'Awaiting Secrets'}
                </span>
              ))}
            </div>
          </div>

          {orders.map((ord) => (
            <div key={ord.id} className="admin-item-card">
              <div className="admin-item-head">
                <div>
                  <strong>
                    {ord.orderReference} — {ord.customerName} ({ord.customerEmail})
                  </strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                    Total: {formatMinorMoney(ord.totalMinor, ord.currency)} · Paid:{' '}
                    {formatMinorMoney(ord.amountPaidMinor, ord.currency)} · Payment:{' '}
                    {ord.paymentStatus}
                  </div>
                  {Array.isArray(ord.pricingSnapshot?.selectedOptions) &&
                    ord.pricingSnapshot.selectedOptions.length > 0 && (
                      <div style={{ fontSize: '0.75rem', color: '#e6c880', marginTop: 4 }}>
                        Options:{' '}
                        {ord.pricingSnapshot.selectedOptions
                          .map((opt) => `${opt.groupLabel}: ${opt.choiceLabel}`)
                          .join(' · ')}
                      </div>
                    )}
                </div>
                <select
                  className="admin-select"
                  style={{ maxWidth: 190 }}
                  value={ord.orderStatus}
                  onChange={async (ev) => {
                    const res = await fetch(`/api/admin/orders/${ord.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ orderStatus: ev.target.value, notifyCustomer: true }),
                    })
                    const d = await res.json().catch(() => ({}))
                    if (!res.ok) onNotify?.(d.error || 'Transition denied.', 'error')
                    else await loadAll()
                  }}
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              {ord.payments?.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  {ord.payments.map((p) => (
                    <div key={p.id} className="admin-inline-add" style={{ marginTop: 4 }}>
                      <span style={{ flex: 1, fontSize: '0.78rem' }}>
                        {p.provider} · {formatMinorMoney(p.amountMinor, p.currency)} ·{' '}
                        {p.status} {p.verifiedServerSide ? '✓ Verified' : '(Unverified)'}
                        {p.providerReference ? ` · Ref: ${p.providerReference}` : ''}
                        {p.rawMetadata?.customerSenderNote
                          ? ` · Note: ${p.rawMetadata.customerSenderNote}`
                          : ''}
                        {p.receiptMediaId ? ' · 📎 Receipt attached' : ''}
                      </span>
                      {p.status !== 'succeeded' && p.status !== 'refunded' && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-primary"
                          onClick={async () => {
                            await fetch(`/api/admin/payments/${p.id}/verify`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ amountMinor: p.amountMinor, currency: p.currency }),
                            })
                            await loadAll()
                            onNotify?.('Payment verified server-side.', 'success')
                          }}
                        >
                          Verify Payment
                        </button>
                      )}
                      {p.status === 'succeeded' && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={async () => {
                            const confirmed = await confirmDialog({
                              kicker: 'Record Refund',
                              title: 'Record full refund for this payment?',
                              message:
                                'This marks the payment as refunded in your orders ledger and updates the order status.',
                              confirmLabel: 'Record Full Refund',
                              cancelLabel: 'Cancel',
                              tone: 'danger',
                            })
                            if (!confirmed) return
                            const res = await fetch(`/api/admin/payments/${p.id}/refund`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ reason: 'Admin recorded refund' }),
                            })
                            const payload = await res.json().catch(() => ({}))
                            if (!res.ok) {
                              onNotify?.(payload.error || 'Could not record refund.', 'error')
                              return
                            }
                            await loadAll()
                            onNotify?.('Refund recorded in ledger.', 'success')
                          }}
                        >
                          Refund
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
