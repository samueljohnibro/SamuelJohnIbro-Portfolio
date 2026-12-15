import { useEffect, useMemo, useState } from 'react'
import {
  PAYMENT_ARRANGEMENTS,
  computeServiceOrderBreakdown,
  convertMinorMoney,
  describeServicePrice,
  formatMinorMoney,
} from '../data/servicesMeta.js'
import { useAutoVisitorCurrency } from '../hooks/useAutoVisitorCurrency.js'
import { SpaceBackground } from './SpaceBackground.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'

export function ServiceDetailPage({
  service,
  allProjects = [],
  allCredentials = [],
  brandName = 'Samuel John-Ibro',
  footerLeftText = '',
  footerRightText = 'Built by chomkaTECH™',
  onNavigate,
}) {
  const packages = useMemo(() => service?.packages || [], [service])
  const addons = useMemo(() => service?.addons || [], [service])
  const supportedJourneys = useMemo(() => {
    const raw = Array.isArray(service?.supportedJourneys) && service.supportedJourneys.length > 0
      ? service.supportedJourneys
      : [service?.journeyType || 'quote_request']
    return [...new Set(raw)]
  }, [service])

  const [activeJourney, setActiveJourney] = useState(() => supportedJourneys[0] || 'quote_request')
  const [selectedPackageId, setSelectedPackageId] = useState(
    () => packages.find((p) => p.isRecommended)?.id || packages[0]?.id || ''
  )
  const [selectedAddons, setSelectedAddons] = useState({})
  const [quantity, setQuantity] = useState(1)
  const [paymentArrangement, setPaymentArrangement] = useState(
    service?.depositType && service.depositType !== 'none' ? 'deposit' : 'full'
  )
  const [paymentProvider, setPaymentProvider] = useState('manual_bank')
  const [providersStatus, setProvidersStatus] = useState(null)

  // Shared guest form state
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [company, setCompany] = useState('')
  const [projectDescription, setProjectDescription] = useState('')
  const [requirementsText, setRequirementsText] = useState('')
  const [budgetRange, setBudgetRange] = useState('')
  const [preferredTimeline, setPreferredTimeline] = useState('')
  const [customerNotes, setCustomerNotes] = useState('')
  const [consentAccepted, setConsentAccepted] = useState(false)

  // Consultation booking state
  const [consultDate, setConsultDate] = useState('')
  const [availSlots, setAvailSlots] = useState([])
  const [availConfigured, setAvailConfigured] = useState(true)
  const [selectedSlotTime, setSelectedSlotTime] = useState('')
  const [consultTopic, setConsultTopic] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [createdOrder, setCreatedOrder] = useState(null)
  const {
    currency: displayCurrency,
    autoCurrency,
    locationLabel,
    fxRates,
    orderedCurrencies,
    setManualCurrency: setDisplayCurrency,
  } = useAutoVisitorCurrency()

  useEffect(() => {
    fetch('/api/payments/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (p?.providers) setProvidersStatus(p.providers)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!service?.slug || !consultDate) return
    let active = true
    fetch(
      `/api/services/${encodeURIComponent(service.slug)}/availability?date=${encodeURIComponent(consultDate)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!active || !res) return
        setAvailConfigured(res.configured !== false)
        setAvailSlots(res.slots || [])
        setSelectedSlotTime('')
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [service?.slug, consultDate])

  const selectedPackage = useMemo(
    () => packages.find((p) => p.id === selectedPackageId) || null,
    [packages, selectedPackageId]
  )

  const compatibleAddons = useMemo(
    () =>
      addons.filter(
        (a) =>
          !a.compatiblePackageIds?.length ||
          !selectedPackage ||
          a.compatiblePackageIds.includes(selectedPackage.id)
      ),
    [addons, selectedPackage]
  )

  const breakdown = (() => {
    const chosen = compatibleAddons
      .filter((a) => a.isRequired || selectedAddons[a.id])
      .map((a) => ({ addon: a, quantity: Number(selectedAddons[a.id]?.quantity || 1) }))
    const raw = computeServiceOrderBreakdown({
      service,
      selectedPackage,
      selectedAddons: chosen,
      quantity,
    })
    if (raw.currency === displayCurrency) return raw
    const cvt = (m) =>
      convertMinorMoney(m, raw.currency, displayCurrency, fxRates, { friendlyRound: true })
    const subtotalMinor = cvt(raw.subtotalMinor)
    const addonTotalMinor = cvt(raw.addonTotalMinor)
    const taxMinor = raw.taxMinor > 0 ? cvt(raw.taxMinor) : 0
    const totalMinor = subtotalMinor + addonTotalMinor + taxMinor
    const depositDueMinor =
      service?.depositType === 'percent' && Number(service.depositValue || 0) > 0
        ? Math.round((totalMinor * Math.min(100, Number(service.depositValue))) / 100)
        : service?.depositType === 'fixed' && Number(service.depositValue || 0) > 0
          ? Math.min(totalMinor, cvt(service.depositValue))
          : totalMinor
    return {
      ...raw,
      currency: displayCurrency,
      subtotalMinor,
      addonTotalMinor,
      taxMinor,
      totalMinor,
      depositDueMinor,
    }
  })()

  if (!service) {
    return (
      <div className="portfolio-app">
        <SpaceBackground />
        <main className="subpage-shell">
          <div className="experience-empty-card" data-reveal="up">
            <span className="experience-empty-kicker">404 — NOT FOUND</span>
            <h1>Service not found</h1>
            <p>This service is unavailable or has not been published.</p>
            <a
              href="/services"
              className="primary-button"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault()
                  onNavigate('/services')
                }
              }}
            >
              Browse Services →
            </a>
          </div>
        </main>
        <SiteFooter
          footerLeftText={footerLeftText}
          footerRightText={footerRightText}
          brandName={brandName}
          navLinks={[
            { id: 'f-home', label: 'Portfolio', href: '/' },
            { id: 'f-services', label: 'Services', href: '/services' },
          ]}
        />
      </div>
    )
  }

  const linkedProjects = allProjects.filter((p) =>
    (service.relatedProjectIds || []).includes(p.id)
  )
  const linkedCreds = allCredentials.filter((c) =>
    (service.relatedCredentialIds || []).includes(c.id)
  )

  const handleToggleAddon = (addon) => {
    setSelectedAddons((prev) => {
      const next = { ...prev }
      if (next[addon.id]) {
        delete next[addon.id]
      } else {
        next[addon.id] = { quantity: 1 }
      }
      return next
    })
  }

  const handleSubmitEnquiry = async (e) => {
    e.preventDefault()
    if (!customerName.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your full name.' })
      return
    }
    if (!customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter a valid email address.' })
      return
    }
    if (projectDescription.trim().length < 15) {
      setFeedback({
        type: 'error',
        text: 'Please describe your project goals in at least 15 characters.',
      })
      return
    }
    if (!consentAccepted) {
      setFeedback({
        type: 'error',
        text: 'Please confirm consent before submitting your request.',
      })
      return
    }
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/services/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enquiryType: activeJourney === 'enquiry' ? 'enquiry' : 'quote',
          serviceId: service.id,
          packageId: selectedPackage?.id || '',
          addonIds: Object.keys(selectedAddons),
          customerName,
          customerEmail,
          customerPhone,
          company,
          projectDescription,
          requirementsText,
          budgetRange,
          preferredTimeline,
          consentAccepted,
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Submission failed.')
      setFeedback({
        type: 'success',
        text: `Request recorded under reference ${payload.enquiry?.referenceCode}. ${payload.emailSent ? 'Confirmation email sent.' : 'Keep your reference code for follow-up.'}`,
      })
      setProjectDescription('')
      setRequirementsText('')
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleBookConsultation = async (e) => {
    e.preventDefault()
    if (!consultDate) {
      setFeedback({ type: 'error', text: 'Please select a consultation date.' })
      return
    }
    if (!selectedSlotTime) {
      setFeedback({ type: 'error', text: 'Please choose an available time slot.' })
      return
    }
    if (!customerName.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your full name.' })
      return
    }
    if (!customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter a valid email address.' })
      return
    }
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/services/consultations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service.id,
          customerName,
          customerEmail,
          customerPhone,
          scheduledDate: consultDate,
          startTime: selectedSlotTime,
          topic: consultTopic || service.title,
          notes: projectDescription,
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Could not book slot.')
      setFeedback({
        type: 'success',
        text: `Consultation scheduled (${payload.consultation?.referenceCode}) for ${payload.consultation?.scheduledDate} at ${payload.consultation?.startTime} (${payload.consultation?.timezone}).`,
      })
      setSelectedSlotTime('')
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleDirectCheckout = async (e) => {
    e.preventDefault()
    if (!customerName.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your full name.' })
      return
    }
    if (!customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter a valid email address.' })
      return
    }
    if (!consentAccepted) {
      setFeedback({
        type: 'error',
        text: 'Please confirm the scope and consent checkbox before placing your order.',
      })
      return
    }
    setSubmitting(true)
    setFeedback(null)
    try {
      const addonIds = compatibleAddons
        .filter((a) => a.isRequired || selectedAddons[a.id])
        .map((a) => ({
          id: a.id,
          quantity: Number(selectedAddons[a.id]?.quantity || 1),
        }))

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service.id,
          packageId: selectedPackage?.id || '',
          addons: addonIds,
          quantity,
          displayCurrency,
          paymentArrangement,
          customerName,
          customerEmail,
          customerPhone,
          customerCompany: company,
          customerNotes,
          consentAccepted,
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Could not create order.')

      setCreatedOrder(payload.order)

      // Initiate payment session on the server
      if (payload.order?.totalMinor > 0) {
        const payRes = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderReference: payload.order.orderReference,
            trackingToken: payload.order.trackingToken,
            provider: paymentProvider,
          }),
        })
        const payData = await payRes.json().catch(() => ({}))
        if (payRes.ok && payData?.payment?.checkoutUrl) {
          window.location.assign(payData.payment.checkoutUrl)
          return
        }
        if (!payRes.ok) {
          setFeedback({
            type: 'info',
            text: `Order ${payload.order.orderReference} created, but payment gateway initiation returned: ${payData.error}. Use your private tracking link below.`,
          })
          return
        }
      }

      setFeedback({
        type: 'success',
        text: `Order ${payload.order.orderReference} created! Save your private tracking link below.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const go = (path) => (e) => {
    if (onNavigate) {
      e.preventDefault()
      onNavigate(path)
    }
  }

  return (
    <div className="portfolio-app">
      <SpaceBackground />
      <main id="main-content" className="subpage-shell">
        <nav className="subpage-breadcrumb" aria-label="Breadcrumb" data-reveal="soft">
          <a href="/" onClick={go('/')}>
            Portfolio
          </a>
          <span aria-hidden="true">/</span>
          <a href="/services" onClick={go('/services')}>
            Services
          </a>
          <span aria-hidden="true">/</span>
          <span>{service.title}</span>
        </nav>

        <header className="subpage-hero" data-reveal="up">
          <p className="section-label">
            {service.categoryName || 'SERVICE SPECIFICATION'}
          </p>
          <h1>{service.title}</h1>
          {service.tagline && <p className="subpage-intro">{service.tagline}</p>}
        </header>

        <div className="service-detail-grid">
          <div>
            <section className="detail-panel" data-reveal="up">
              <h2>Overview &amp; Scope</h2>
              <p style={{ color: '#d4d4d4', lineHeight: 1.75, whiteSpace: 'pre-line' }}>
                {service.detailedDescription || service.shortDescription}
              </p>
              {service.scopeOfWork && (
                <div style={{ marginTop: 18 }}>
                  <h3>Scope of Work</h3>
                  <p style={{ color: 'var(--muted)', lineHeight: 1.7, whiteSpace: 'pre-line' }}>
                    {service.scopeOfWork}
                  </p>
                </div>
              )}
            </section>

            {service.deliverables?.length > 0 && (
              <section className="detail-panel" data-reveal="up">
                <h3>Deliverables</h3>
                <ul className="detail-list">
                  {service.deliverables.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </section>
            )}

            {service.benefits?.length > 0 && (
              <section className="detail-panel" data-reveal="up">
                <h3>Key Outcomes &amp; Benefits</h3>
                <ul className="detail-list">
                  {service.benefits.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </section>
            )}

            {service.clientRequirements?.length > 0 && (
              <section className="detail-panel" data-reveal="up">
                <h3>What I Need From You</h3>
                <ul className="detail-list">
                  {service.clientRequirements.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </section>
            )}

            {service.faqs?.length > 0 && (
              <section className="detail-panel" data-reveal="up">
                <h3>Frequently Asked Questions</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {service.faqs.map((faq, i) => (
                    <div key={i}>
                      <strong style={{ color: 'var(--text)', display: 'block' }}>
                        {faq.question}
                      </strong>
                      <p style={{ color: 'var(--muted)', fontSize: '0.88rem', marginTop: 4 }}>
                        {faq.answer}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(linkedProjects.length > 0 ||
              linkedCreds.length > 0 ||
              service.relatedSkillNames?.length > 0) && (
              <section className="detail-panel" data-reveal="up">
                <h3>Related Proof &amp; Capabilities</h3>
                {service.relatedSkillNames?.length > 0 && (
                  <div className="catalog-chips" style={{ marginBottom: 14 }}>
                    {service.relatedSkillNames.map((skill) => (
                      <span key={skill} className="credential-meta-chip">
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
                {linkedProjects.length > 0 && (
                  <p style={{ color: 'var(--muted)', fontSize: '0.86rem', marginBottom: 8 }}>
                    Related Projects:{' '}
                    {linkedProjects.map((p, idx) => (
                      <span key={p.id}>
                        {idx > 0 && ' · '}
                        <a
                          href={`/#project-${p.id}`}
                          style={{ color: 'var(--accent)' }}
                        >
                          {p.title}
                        </a>
                      </span>
                    ))}
                  </p>
                )}
                {linkedCreds.length > 0 && (
                  <p style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>
                    Supporting Credentials:{' '}
                    {linkedCreds.map((c, idx) => (
                      <span key={c.id}>
                        {idx > 0 && ' · '}
                        <a
                          href={`/#credential-${c.slug}`}
                          style={{ color: 'var(--accent)' }}
                        >
                          {c.publicTitle || c.title}
                        </a>
                      </span>
                    ))}
                  </p>
                )}
              </section>
            )}
          </div>

          {/* Interactive Configurator & Customer Journey Panel */}
          <aside className="detail-panel" aria-label="Service configuration and booking">
            <div className="service-card-top" style={{ marginBottom: 12 }}>
              <span className="service-category-pill">
                {describeServicePrice(service, displayCurrency, fxRates)}
              </span>
              <select
                className="services-currency-select"
                aria-label="Choose display currency"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value)}
              >
                {orderedCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code === autoCurrency && locationLabel
                      ? `${c.label} · Auto (${locationLabel})`
                      : `${c.label} — ${c.name}`}
                  </option>
                ))}
              </select>
            </div>

            {service.pricingNotes && (
              <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 12 }}>
                {service.pricingNotes}
              </p>
            )}

            {/* Journey Switcher */}
            {supportedJourneys.length > 1 && (
              <div className="catalog-chips" style={{ marginBottom: 16 }}>
                {supportedJourneys.map((j) => (
                  <button
                    key={j}
                    type="button"
                    className={`catalog-chip-btn${activeJourney === j ? ' is-active' : ''}`}
                    onClick={() => {
                      setActiveJourney(j)
                      setFeedback(null)
                    }}
                  >
                    {j === 'direct_purchase'
                      ? 'Order Directly'
                      : j === 'quote_request'
                        ? 'Request Quote'
                        : j === 'consultation'
                          ? 'Book Consultation'
                          : j === 'external_link'
                            ? 'External Link'
                            : 'Project Enquiry'}
                  </button>
                ))}
              </div>
            )}

            {/* Packages */}
            {packages.length > 0 && (
              <div>
                <h3 style={{ fontSize: '0.92rem' }}>Select Package</h3>
                <div className="package-selector-grid">
                  {packages.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      className={`package-option${selectedPackage?.id === pkg.id ? ' is-selected' : ''}`}
                      onClick={() => setSelectedPackageId(pkg.id)}
                    >
                      <div className="package-option-head">
                        <strong>
                          {pkg.name} {pkg.isRecommended ? '★' : ''}
                        </strong>
                        <span className="package-option-price">
                          {formatMinorMoney(
                            convertMinorMoney(
                              pkg.priceMinor,
                              pkg.currency || service.currency || 'USD',
                              displayCurrency,
                              fxRates,
                              { friendlyRound: true }
                            ),
                            displayCurrency
                          )}
                        </span>
                      </div>
                      {pkg.description && (
                        <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 6 }}>
                          {pkg.description}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Compatible Add-ons */}
            {compatibleAddons.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <h3 style={{ fontSize: '0.92rem' }}>Optional Add-ons</h3>
                {compatibleAddons.map((addon) => {
                  const checked = addon.isRequired || Boolean(selectedAddons[addon.id])
                  return (
                    <div key={addon.id} className="addon-option">
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={addon.isRequired}
                          onChange={() => handleToggleAddon(addon)}
                        />
                        <span>
                          <strong>{addon.name}</strong>
                          {addon.isRequired ? ' (Required)' : ''}
                          {addon.description && (
                            <span
                              style={{
                                display: 'block',
                                fontSize: '0.76rem',
                                color: 'var(--muted)',
                              }}
                            >
                              {addon.description}
                            </span>
                          )}
                        </span>
                      </label>
                      <span style={{ color: '#f3d085', fontWeight: 700, fontSize: '0.82rem' }}>
                        {addon.pricingModel === 'percentage'
                          ? `+${(addon.priceMinor / 100).toFixed(1)}%`
                          : `+${formatMinorMoney(
                              convertMinorMoney(
                                addon.priceMinor,
                                addon.currency || service.currency || 'USD',
                                displayCurrency,
                                fxRates,
                                { friendlyRound: true }
                              ),
                              displayCurrency
                            )}`}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}

            {/* External Link Journey */}
            {activeJourney === 'external_link' && (
              <div style={{ marginTop: 16 }}>
                {service.externalCheckoutUrl ? (
                  <a
                    href={service.externalCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="primary-button"
                    style={{ width: '100%' }}
                  >
                    Continue to External Checkout ↗
                  </a>
                ) : (
                  <div className="commerce-alert commerce-alert-info">
                    External checkout URL has not been configured for this service yet.
                  </div>
                )}
              </div>
            )}

            {/* Direct Purchase Checkout */}
            {activeJourney === 'direct_purchase' && (
              <form className="commerce-form" onSubmit={handleDirectCheckout} noValidate>
                {service.pricingModel === 'hourly' || service.pricingModel === 'daily' ? (
                  <div className="commerce-field">
                    <label htmlFor="order-qty">
                      Quantity ({service.pricingModel === 'hourly' ? 'Hours' : 'Days'})
                    </label>
                    <input
                      id="order-qty"
                      type="number"
                      min="1"
                      max="100"
                      className="commerce-input"
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                ) : null}

                <div className="commerce-summary-box">
                  <div className="commerce-summary-line">
                    <span>Base / Package</span>
                    <span>{formatMinorMoney(breakdown.subtotalMinor, breakdown.currency)}</span>
                  </div>
                  {breakdown.addonTotalMinor > 0 && (
                    <div className="commerce-summary-line">
                      <span>Add-ons</span>
                      <span>{formatMinorMoney(breakdown.addonTotalMinor, breakdown.currency)}</span>
                    </div>
                  )}
                  {breakdown.taxMinor > 0 && (
                    <div className="commerce-summary-line">
                      <span>{service.taxLabel || 'Tax'}</span>
                      <span>{formatMinorMoney(breakdown.taxMinor, breakdown.currency)}</span>
                    </div>
                  )}
                  <div className="commerce-summary-line commerce-summary-total">
                    <span>Agreed Order Total</span>
                    <span>{formatMinorMoney(breakdown.totalMinor, breakdown.currency)}</span>
                  </div>
                </div>

                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="chk-name">Full Name *</label>
                    <input
                      id="chk-name"
                      required
                      className="commerce-input"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="chk-email">Email Address *</label>
                    <input
                      id="chk-email"
                      type="email"
                      required
                      className="commerce-input"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="chk-phone">Phone / WhatsApp (Optional)</label>
                    <input
                      id="chk-phone"
                      type="tel"
                      className="commerce-input"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 ..."
                    />
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="chk-company">Company / Organization (Optional)</label>
                    <input
                      id="chk-company"
                      className="commerce-input"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder="Team or company name"
                    />
                  </div>
                </div>

                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="chk-arr">Payment Arrangement</label>
                    <select
                      id="chk-arr"
                      className="commerce-select"
                      value={paymentArrangement}
                      onChange={(e) => setPaymentArrangement(e.target.value)}
                    >
                      {PAYMENT_ARRANGEMENTS.map((a) => (
                        <option key={a.value} value={a.value}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="chk-prov">Payment Method</label>
                    <select
                      id="chk-prov"
                      className="commerce-select"
                      value={paymentProvider}
                      onChange={(e) => setPaymentProvider(e.target.value)}
                    >
                      <option value="manual_bank">Manual Bank Transfer / Invoice</option>
                      <option value="manual_agreement">Manually Agreed Payment</option>
                      {providersStatus?.paystack?.configured && (
                        <option value="paystack">Paystack (Card / Bank)</option>
                      )}
                      {providersStatus?.stripe?.configured && (
                        <option value="stripe">Stripe Checkout</option>
                      )}
                      {providersStatus?.flutterwave?.configured && (
                        <option value="flutterwave">Flutterwave</option>
                      )}
                    </select>
                  </div>
                </div>

                <div className="commerce-field">
                  <label htmlFor="chk-notes">Project / Order Notes</label>
                  <textarea
                    id="chk-notes"
                    className="commerce-textarea"
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder="Share any context, links, or kickoff notes..."
                  />
                </div>

                <label style={{ display: 'flex', gap: 8, fontSize: '0.8rem', color: '#cfcfcf' }}>
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    required
                  />
                  <span>
                    I confirm the scope and authorize Samuel John-Ibro to process
                    this guest order and send a private tracking link to my email.
                  </span>
                </label>

                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting ? 'Creating Order...' : 'Place Guest Order →'}
                </button>
              </form>
            )}

            {/* Consultation Booking */}
            {activeJourney === 'consultation' && (
              <form className="commerce-form" onSubmit={handleBookConsultation} noValidate>
                <div className="commerce-field">
                  <label htmlFor="con-date">Select Date *</label>
                  <input
                    id="con-date"
                    type="date"
                    required
                    className="commerce-input"
                    value={consultDate}
                    onChange={(e) => setConsultDate(e.target.value)}
                  />
                </div>

                {consultDate && (
                  <div className="commerce-field">
                    <span style={{ fontSize: '0.76rem', color: '#d4d4d4', fontWeight: 600 }}>
                      Available Time Slots
                    </span>
                    {!availConfigured ? (
                      <div className="commerce-alert commerce-alert-info">
                        No consultation hours are currently published. Please submit a
                        custom enquiry instead.
                      </div>
                    ) : availSlots.length === 0 ? (
                      <div className="commerce-alert commerce-alert-info">
                        No open slots on {consultDate}. Try another date.
                      </div>
                    ) : (
                      <div className="slot-grid">
                        {availSlots.map((slot) => (
                          <button
                            key={slot.slotKey}
                            type="button"
                            className={`slot-btn${selectedSlotTime === slot.startTime ? ' is-selected' : ''}`}
                            onClick={() => setSelectedSlotTime(slot.startTime)}
                          >
                            {slot.startTime} ({slot.timezone})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="con-name">Full Name *</label>
                    <input
                      id="con-name"
                      required
                      className="commerce-input"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="con-email">Email *</label>
                    <input
                      id="con-email"
                      type="email"
                      required
                      className="commerce-input"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="commerce-field">
                  <label htmlFor="con-topic">Consultation Topic</label>
                  <input
                    id="con-topic"
                    className="commerce-input"
                    value={consultTopic}
                    onChange={(e) => setConsultTopic(e.target.value)}
                    placeholder={`e.g. ${service.title} architecture review`}
                  />
                </div>

                <button
                  type="submit"
                  className="primary-button"
                  disabled={submitting || !selectedSlotTime}
                >
                  {submitting ? 'Booking...' : 'Confirm Consultation Slot →'}
                </button>
              </form>
            )}

            {/* Quote Request / Custom Enquiry */}
            {(activeJourney === 'quote_request' || activeJourney === 'enquiry') && (
              <form className="commerce-form" onSubmit={handleSubmitEnquiry} noValidate>
                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="enq-name">Full Name *</label>
                    <input
                      id="enq-name"
                      required
                      className="commerce-input"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="enq-email">Email Address *</label>
                    <input
                      id="enq-email"
                      type="email"
                      required
                      className="commerce-input"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="commerce-row-2">
                  <div className="commerce-field">
                    <label htmlFor="enq-budget">Estimated Budget (Optional)</label>
                    <input
                      id="enq-budget"
                      className="commerce-input"
                      value={budgetRange}
                      onChange={(e) => setBudgetRange(e.target.value)}
                      placeholder="e.g. $1,500 – $3,000"
                    />
                  </div>
                  <div className="commerce-field">
                    <label htmlFor="enq-timeline">Preferred Timeline</label>
                    <input
                      id="enq-timeline"
                      className="commerce-input"
                      value={preferredTimeline}
                      onChange={(e) => setPreferredTimeline(e.target.value)}
                      placeholder="e.g. 2–4 weeks"
                    />
                  </div>
                </div>

                <div className="commerce-field">
                  <label htmlFor="enq-desc">Project Description &amp; Goals *</label>
                  <textarea
                    id="enq-desc"
                    required
                    minLength={15}
                    className="commerce-textarea"
                    value={projectDescription}
                    onChange={(e) => setProjectDescription(e.target.value)}
                    placeholder="Describe what you need built, tested, or reviewed..."
                  />
                </div>

                <label style={{ display: 'flex', gap: 8, fontSize: '0.8rem', color: '#cfcfcf' }}>
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    required
                  />
                  <span>
                    I consent to my contact details being stored privately to
                    respond to this {activeJourney === 'quote_request' ? 'quotation request' : 'enquiry'}.
                  </span>
                </label>

                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting
                    ? 'Submitting...'
                    : activeJourney === 'quote_request'
                      ? 'Request Quotation →'
                      : 'Submit Enquiry →'}
                </button>
              </form>
            )}

            {feedback && (
              <div
                className={`commerce-alert commerce-alert-${feedback.type}`}
                role="status"
                style={{ marginTop: 14 }}
              >
                {feedback.text}
              </div>
            )}

            {createdOrder?.trackingToken && (
              <div className="commerce-alert commerce-alert-info" style={{ marginTop: 12 }}>
                <strong>Private Order Tracking Link:</strong>
                <div style={{ marginTop: 6 }}>
                  <a
                    href={`/orders/${createdOrder.trackingToken}`}
                    onClick={go(`/orders/${createdOrder.trackingToken}`)}
                    style={{ color: '#f3d085', fontWeight: 700, wordBreak: 'break-all' }}
                  >
                    Open Order {createdOrder.orderReference} →
                  </a>
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      <SiteFooter
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        brandName={brandName}
        navLinks={[
          { id: 'f-home', label: 'Portfolio', href: '/' },
          { id: 'f-services', label: 'Services', href: '/services' },
          { id: 'f-cred', label: 'Credentials', href: '/#credentials' },
        ]}
      />
    </div>
  )
}
