import { useEffect, useMemo, useState } from 'react'
import { GUIDED_SERVICE_GOALS } from '../data/servicesCatalogSeed.js'
import {
  DEFAULT_FX_RATES,
  SUPPORTED_CURRENCIES,
  describeServicePrice,
} from '../data/servicesMeta.js'
import { ServiceCheckoutModal } from './ServiceCheckoutModal.jsx'
import { SectionHeader } from './ui/SectionHeader.jsx'

const DEFAULT_VISIBLE_SERVICES = 6

export function ServiceCard({
  service,
  displayCurrency = 'USD',
  fxRates = DEFAULT_FX_RATES,
  onSelectService,
}) {
  const deliverables = Array.isArray(service.deliverables)
    ? service.deliverables.slice(0, 3)
    : []
  const isUnavailable = service.availabilityStatus === 'unavailable'
  const summaryText =
    service.plainEnglishSummary || service.shortDescription || service.tagline || ''

  return (
    <article className="service-card" data-reveal="up">
      <div className="service-card-top">
        <span className="service-category-pill">
          {service.categoryName || 'Service'}
        </span>
        <span
          className={`service-availability-pill${isUnavailable ? ' is-unavailable' : ''}`}
        >
          {service.availabilityStatus === 'limited'
            ? 'Limited Slots'
            : service.availabilityStatus === 'waitlist'
              ? 'Waitlist'
              : service.availabilityStatus === 'unavailable'
                ? 'Unavailable'
                : 'Ready to Order'}
        </span>
      </div>

      <div>
        <h3>{service.title}</h3>
        {service.tagline && <p className="service-tagline">{service.tagline}</p>}
      </div>

      {summaryText && <p className="service-card-desc">{summaryText}</p>}

      {deliverables.length > 0 && (
        <ul className="service-deliverables-mini" aria-label="What is included">
          {deliverables.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}

      <div className="service-card-meta">
        <div className="service-price-tag">
          <span>
            {service.deliveryTimeLabel
              ? `Ready in ${service.deliveryTimeLabel}`
              : 'Live Market Price'}
          </span>
          <strong>{describeServicePrice(service, displayCurrency, fxRates)}</strong>
        </div>

        <div className="service-card-actions">
          <button
            type="button"
            className="secondary-button service-card-ask-btn"
            onClick={() => onSelectService?.(service, 'quote')}
          >
            Ask
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={isUnavailable}
            onClick={() => onSelectService?.(service, 'order')}
          >
            {isUnavailable ? 'Unavailable' : 'Select & Pay →'}
          </button>
        </div>
      </div>
    </article>
  )
}

export function ServicesSection({
  servicesSection,
  services = [],
  categories = [],
  fxRates: initialFxRates = null,
  loading = false,
  onNavigate,
  onModalOpenChange,
}) {
  const [activeCategory, setActiveCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [helperOpen, setHelperOpen] = useState(false)
  const [displayCurrency, setDisplayCurrency] = useState('USD')
  const [fetchedFxRates, setFetchedFxRates] = useState(null)
  const fxRates = initialFxRates || fetchedFxRates || DEFAULT_FX_RATES
  const [modalState, setModalState] = useState({
    open: false,
    service: null,
    mode: 'order',
  })

  useEffect(() => {
    if (initialFxRates) return undefined
    let active = true
    fetch('/api/services/pricing-meta', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.fx?.rates) {
          setFetchedFxRates(data.fx.rates)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [initialFxRates])

  useEffect(() => {
    onModalOpenChange?.(modalState.open)
  }, [modalState.open, onModalOpenChange])

  // Derive categories automatically from services if categories prop wasn't passed
  const resolvedCategories = useMemo(() => {
    if (Array.isArray(categories) && categories.length > 0) {
      return categories
    }
    const map = new Map()
    for (const svc of services) {
      if (!svc.categorySlug && !svc.categoryId) continue
      const key = svc.categorySlug || svc.categoryId
      if (!map.has(key)) {
        map.set(key, {
          id: svc.categoryId || key,
          slug: svc.categorySlug || key,
          name: svc.categoryName || 'Services',
          icon: '',
        })
      }
    }
    return Array.from(map.values())
  }, [categories, services])

  const countsByCategory = useMemo(() => {
    const map = new Map()
    for (const svc of services) {
      const slug = svc.categorySlug || svc.categoryId || ''
      if (slug) map.set(slug, (map.get(slug) || 0) + 1)
    }
    return map
  }, [services])

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase()
    return services.filter((svc) => {
      if (
        activeCategory !== 'all' &&
        svc.categorySlug !== activeCategory &&
        svc.categoryId !== activeCategory
      ) {
        return false
      }
      if (!q) return true
      return [
        svc.title,
        svc.tagline,
        svc.plainEnglishSummary,
        svc.shortDescription,
        svc.categoryName,
        ...(svc.deliverables || []),
        ...(svc.relatedSkillNames || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [services, activeCategory, search])

  const isFiltered = activeCategory !== 'all' || search.trim().length > 0
  const displayedServices = useMemo(() => {
    if (isFiltered || showAll) return filteredServices
    const featured = filteredServices.filter((s) => s.featured)
    const rest = filteredServices.filter((s) => !s.featured)
    return [...featured, ...rest].slice(0, DEFAULT_VISIBLE_SERVICES)
  }, [filteredServices, isFiltered, showAll])

  const hiddenCount = Math.max(0, filteredServices.length - displayedServices.length)

  if (servicesSection?.visible === false) {
    return null
  }

  const openServiceModal = (svc, mode = 'order') => {
    setModalState({
      open: true,
      service: svc,
      mode,
    })
  }

  const openCustomQuoteModal = () => {
    setModalState({
      open: true,
      service: {
        id: '',
        slug: '',
        title: 'Custom Service Request',
        categoryName: 'ANY PROJECT OR HELP',
        plainEnglishSummary:
          'Tell me what you need in plain English and I will reply with a clear price and simple way to pay.',
      },
      mode: 'quote',
    })
  }

  const closeServiceModal = () => {
    setModalState({ open: false, service: null, mode: 'order' })
  }

  const handlePickGuidedGoal = (goal) => {
    setActiveCategory(goal.categorySlug)
    setSearch('')
    setShowAll(true)
    setHelperOpen(false)
  }

  return (
    <section
      id="services"
      className="section services-section"
      aria-labelledby="services-heading"
    >
      <SectionHeader
        label={servicesSection?.label || 'SERVICES'}
        heading={servicesSection?.heading || 'Services & solutions.'}
        headingId="services-heading"
        intro={
          servicesSection?.intro ||
          'Pick any service below, choose your option, and pay right here on this page — cards, bank transfer, mobile money, PayPal, crypto, or invoice.'
        }
        aside={
          services.length > 0 ? (
            <div className="services-header-aside">
              <div className="services-currency-picker">
                <label htmlFor="services-currency-select">Currency</label>
                <select
                  id="services-currency-select"
                  className="services-currency-select"
                  value={displayCurrency}
                  onChange={(e) => setDisplayCurrency(e.target.value)}
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="section-meta-badge">
                <span>LIVE MARKET PRICING</span>
                <strong>{services.length} Services Ready</strong>
              </div>
            </div>
          ) : null
        }
      />

      {/* Plain-English 3-Step Reassurance Strip */}
      {services.length > 0 && (
        <div className="services-easy-strip" data-reveal="soft">
          <div className="services-easy-steps">
            <span>
              <strong>1.</strong> Pick what you need
            </span>
            <span aria-hidden="true">→</span>
            <span>
              <strong>2.</strong> Tap an option
            </span>
            <span aria-hidden="true">→</span>
            <span>
              <strong>3.</strong> Pay any way you like (stays on this page)
            </span>
          </div>
          <button
            type="button"
            className={`services-helper-trigger${helperOpen ? ' is-open' : ''}`}
            onClick={() => setHelperOpen((v) => !v)}
          >
            {helperOpen ? 'Hide Helper ▲' : 'Not sure what to pick? Help me choose ✨'}
          </button>
        </div>
      )}

      {/* Guided Goal Matcher for Non-Technical Visitors */}
      {helperOpen && services.length > 0 && (
        <div className="services-guided-box" role="region" aria-label="Guided service picker">
          <p className="services-guided-title">
            Tap what sounds closest to what you want — we will show the exact services for you:
          </p>
          <div className="services-guided-grid">
            {GUIDED_SERVICE_GOALS.map((goal) => (
              <button
                key={goal.id}
                type="button"
                className="services-guided-card"
                onClick={() => handlePickGuidedGoal(goal)}
              >
                <span className="services-guided-icon" aria-hidden="true">
                  {goal.icon}
                </span>
                <div>
                  <strong>{goal.title}</strong>
                  <span>{goal.subtitle}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search & Plain-English Category Filter Bar */}
      {services.length > 0 && (
        <div className="catalog-toolbar services-inline-toolbar" role="region" aria-label="Filter services" data-reveal="soft">
          <div className="catalog-chips">
            <button
              type="button"
              className={`catalog-chip-btn${activeCategory === 'all' ? ' is-active' : ''}`}
              onClick={() => {
                setActiveCategory('all')
              }}
            >
              All ({services.length})
            </button>
            {resolvedCategories.map((cat) => {
              const count = countsByCategory.get(cat.slug) || countsByCategory.get(cat.id) || 0
              if (count === 0) return null
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={`catalog-chip-btn${activeCategory === cat.slug ? ' is-active' : ''}`}
                  onClick={() => setActiveCategory(cat.slug)}
                >
                  {cat.icon ? `${cat.icon} ` : ''}
                  {cat.name} ({count})
                </button>
              )
            })}
          </div>

          <label className="sr-only" htmlFor="services-inline-search">
            Search services
          </label>
          <input
            id="services-inline-search"
            type="search"
            className="catalog-search-input"
            placeholder="Search (e.g. website, app, AI, beat, fix bug)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      {loading && services.length === 0 ? (
        <div className="experience-empty-card" data-reveal="up">
          <p>Loading services &amp; live market prices...</p>
        </div>
      ) : displayedServices.length === 0 ? (
        <div className="experience-empty-card" data-reveal="up">
          <span className="experience-empty-kicker">SERVICES</span>
          <h3>
            {services.length === 0
              ? 'Open for projects & consulting'
              : `No service matched "${search.trim()}"`}
          </h3>
          <p>
            {services.length === 0
              ? 'Have a project in mind? Send a quick custom request and get a clear quote.'
              : 'Try clearing your search or send a quick custom request — we can still help!'}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
            {isFiltered && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setActiveCategory('all')
                  setSearch('')
                }}
              >
                Show all services
              </button>
            )}
            <button
              type="button"
              className="primary-button"
              onClick={openCustomQuoteModal}
            >
              Request Custom Service →
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="services-grid">
            {displayedServices.map((svc) => (
              <ServiceCard
                key={svc.id}
                service={svc}
                displayCurrency={displayCurrency}
                fxRates={fxRates}
                onSelectService={openServiceModal}
              />
            ))}
          </div>

          <div className="section-footer-cta services-footer-bar" data-reveal="up">
            {!isFiltered && filteredServices.length > DEFAULT_VISIBLE_SERVICES ? (
              <button
                type="button"
                className="secondary-button"
                aria-expanded={showAll}
                onClick={() => {
                  const next = !showAll
                  setShowAll(next)
                  if (!next && typeof document !== 'undefined') {
                    document
                      .getElementById('services')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                }}
              >
                {showAll
                  ? `Show fewer services ↑`
                  : `Show all ${filteredServices.length} services (+${hiddenCount} more) ↓`}
              </button>
            ) : (
              <span className="services-showing-count">
                Showing {displayedServices.length} of {services.length} services · All payment types accepted
              </span>
            )}

            <button
              type="button"
              className="primary-button"
              onClick={openCustomQuoteModal}
            >
              Need something custom? Ask here →
            </button>
          </div>
        </>
      )}

      {modalState.open && modalState.service && (
        <ServiceCheckoutModal
          key={`${modalState.service.id || 'custom'}-${modalState.mode}`}
          service={modalState.service}
          initialMode={modalState.mode}
          displayCurrency={displayCurrency}
          onChangeCurrency={setDisplayCurrency}
          fxRates={fxRates}
          onClose={closeServiceModal}
          onNavigate={onNavigate}
        />
      )}
    </section>
  )
}
