import { useEffect, useMemo, useRef, useState } from 'react'
import { GUIDED_SERVICE_GOALS } from '../data/servicesCatalogSeed.js'
import {
  buildDefaultOptionSelections,
  getServiceOptionTree,
  resolveActiveOptionNodes,
} from '../data/serviceOptionTrees.js'
import {
  DEFAULT_FX_RATES,
  computeServiceOrderBreakdown,
  convertMinorMoney,
  describeServicePrice,
  formatMinorMoney,
} from '../data/servicesMeta.js'
import { useAutoVisitorCurrency } from '../hooks/useAutoVisitorCurrency.js'
import { ServiceCheckoutModal } from './ServiceCheckoutModal.jsx'
import { ServiceOptionTreePicker } from './ServiceOptionTreePicker.jsx'
import { SectionHeader } from './ui/SectionHeader.jsx'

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
            {isUnavailable ? 'Unavailable' : 'Customize & Pay →'}
          </button>
        </div>
      </div>
    </article>
  )
}

function convertSignedMinor(minor, fromCur, toCur, fxRates) {
  const val = Number(minor || 0)
  if (val === 0 || fromCur === toCur) return val
  const sign = val < 0 ? -1 : 1
  return (
    sign *
    convertMinorMoney(Math.abs(val), fromCur, toCur, fxRates, {
      friendlyRound: true,
    })
  )
}

function FocusedServiceStudio({
  service,
  displayCurrency,
  fxRates,
  onStartCheckout,
}) {
  const packages = Array.isArray(service.packages) ? service.packages : []
  const addons = Array.isArray(service.addons) ? service.addons : []
  const optionTree = getServiceOptionTree(service)

  const [selectedPackageId, setSelectedPackageId] = useState(
    () => packages.find((p) => p.isRecommended)?.id || packages[0]?.id || ''
  )
  const [optionSelections, setOptionSelections] = useState(() =>
    buildDefaultOptionSelections(optionTree)
  )
  const [selectedAddons, setSelectedAddons] = useState({})
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [addonsOpen, setAddonsOpen] = useState(false)

  const baseCur = service.currency || 'USD'
  const activeCur = String(displayCurrency || baseCur).toUpperCase()
  const selectedPackage = packages.find((p) => p.id === selectedPackageId) || null
  const compatibleAddons = addons.filter(
    (a) =>
      !a.compatiblePackageIds?.length ||
      !selectedPackage ||
      a.compatiblePackageIds.includes(selectedPackage.id)
  )

  const baseUnitMinor = selectedPackage
    ? Number(selectedPackage.priceMinor || 0)
    : Number(service.basePriceMinor || service.minPriceMinor || 0)

  const resolvedTree = resolveActiveOptionNodes(
    optionTree,
    optionSelections,
    baseUnitMinor,
    baseCur
  )

  const chosenAddonsList = compatibleAddons
    .filter((a) => a.isRequired || selectedAddons[a.id])
    .map((a) => ({ addon: a, quantity: Number(selectedAddons[a.id]?.quantity || 1) }))

  const rawBreakdown = computeServiceOrderBreakdown({
    service,
    selectedPackage,
    selectedAddons: chosenAddonsList,
    selectedOptions: optionSelections,
    quantity: 1,
  })

  const cvt = (m) => convertSignedMinor(m, rawBreakdown.currency, activeCur, fxRates)
  const displayTotalMinor =
    rawBreakdown.currency === activeCur
      ? rawBreakdown.totalMinor
      : Math.max(
          0,
          cvt(rawBreakdown.subtotalMinor) +
            cvt(rawBreakdown.optionTotalMinor) +
            cvt(rawBreakdown.addonTotalMinor) +
            (rawBreakdown.taxMinor > 0 ? cvt(rawBreakdown.taxMinor) : 0)
        )

  const displayDepositMinor =
    service.depositType === 'percent' && Number(service.depositValue || 0) > 0
      ? Math.round((displayTotalMinor * Math.min(100, Number(service.depositValue))) / 100)
      : service.depositType === 'fixed' && Number(service.depositValue || 0) > 0
        ? Math.min(displayTotalMinor, cvt(service.depositValue))
        : displayTotalMinor

  const hasDepositOption =
    service.depositType &&
    service.depositType !== 'none' &&
    displayDepositMinor > 0 &&
    displayDepositMinor < displayTotalMinor

  const handleSelectOption = (groupId, choiceId, isMulti) => {
    setOptionSelections((prev) => {
      const next = { ...prev }
      if (isMulti) {
        const current = Array.isArray(prev[groupId]) ? prev[groupId] : []
        next[groupId] = current.includes(choiceId)
          ? current.filter((id) => id !== choiceId)
          : [...current, choiceId]
      } else {
        next[groupId] = choiceId
      }
      return next
    })
  }

  const handleToggleAddon = (addon) => {
    if (addon.isRequired) return
    setSelectedAddons((prev) => {
      const next = { ...prev }
      if (next[addon.id]) delete next[addon.id]
      else next[addon.id] = { quantity: 1 }
      return next
    })
  }

  const isUnavailable = service.availabilityStatus === 'unavailable'
  const selectedAddonCount = chosenAddonsList.length
  const summaryParts = [
    selectedPackage?.name,
    ...resolvedTree.selectedDetails.map((d) => d.choiceLabel),
    ...chosenAddonsList.map((a) => a.addon.name),
  ].filter(Boolean)

  const triggerCheckout = (mode, startAtDetails = false) => {
    onStartCheckout({
      service,
      mode,
      startAtDetails,
      initialPackageId: selectedPackage?.id || '',
      initialOptions: optionSelections,
      initialAddons: selectedAddons,
    })
  }

  return (
    <div className="svc-spotlight-body">
      {/* Focused Service Compact Header */}
      <div className="svc-spotlight-head">
        <div className="svc-spotlight-title-col">
          <div className="svc-spotlight-meta-row">
            <span className="service-category-pill">
              {service.categoryName || 'Service'}
            </span>
            {(selectedPackage?.deliveryTimeLabel || service.deliveryTimeLabel) && (
              <span className="svc-spotlight-eta">
                ⏱ {selectedPackage?.deliveryTimeLabel || service.deliveryTimeLabel}
              </span>
            )}
            {service.autoPricingEnabled && (
              <span className="svc-live-market-dot" title="Price updates dynamically with market rates & real resource costs">
                ● Live market pricing
              </span>
            )}
          </div>
          <h3 className="svc-spotlight-title">{service.title}</h3>
          <p className="svc-spotlight-summary">
            {service.plainEnglishSummary || service.shortDescription || service.tagline}
          </p>
        </div>

        <button
          type="button"
          className={`svc-details-toggle-btn${detailsOpen ? ' is-open' : ''}`}
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((o) => !o)}
        >
          {detailsOpen ? 'Hide details ▴' : 'More details ▾'}
        </button>
      </div>

      {/* On-Demand Expandable Details (collapsed by default to keep space minimal) */}
      {detailsOpen && (
        <div className="svc-spotlight-details-drawer">
          {service.detailedDescription && (
            <p className="svc-details-long">{service.detailedDescription}</p>
          )}
          <div className="svc-details-columns">
            {(selectedPackage?.deliverables?.length > 0 || service.deliverables?.length > 0) && (
              <div>
                <strong>What you get</strong>
                <ul>
                  {(selectedPackage?.deliverables?.length
                    ? selectedPackage.deliverables
                    : service.deliverables
                  ).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <strong>Good to know</strong>
              <ul>
                {(selectedPackage?.revisionsLabel || service.revisionsLabel) && (
                  <li>
                    Revisions: {selectedPackage?.revisionsLabel || service.revisionsLabel}
                  </li>
                )}
                {service.relatedSkillNames?.length > 0 && (
                  <li>Tools & skills: {service.relatedSkillNames.slice(0, 6).join(', ')}</li>
                )}
                <li>
                  All payment types accepted: Cards, Apple/Google Pay, Bank Transfer, Mobile Money, PayPal, Crypto & Invoice.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Compact Inline Configurator: Tier + Nested Cascading Options + Collapsible Extras */}
      <div className="svc-builder-stack">
        {packages.length > 0 && (
          <div className="svc-tier-block">
            <div className="svc-opt-group-head">
              <span className="svc-opt-group-label">Scope / Package</span>
              {selectedPackage?.description && (
                <span className="svc-tier-active-note">{selectedPackage.description}</span>
              )}
            </div>
            <div className="svc-tier-pills" role="radiogroup" aria-label="Choose package scope">
              {packages.map((pkg) => {
                const isSelected = pkg.id === selectedPackage?.id
                const pkgDisplayMinor = convertSignedMinor(
                  pkg.priceMinor,
                  pkg.currency || baseCur,
                  activeCur,
                  fxRates
                )
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`svc-tier-pill${isSelected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedPackageId(pkg.id)}
                  >
                    <span className="svc-tier-pill-top">
                      <strong>{pkg.name}</strong>
                      {pkg.isRecommended && <span className="svc-tier-star">Popular</span>}
                    </span>
                    <span className="svc-tier-pill-price">
                      {formatMinorMoney(pkgDisplayMinor, activeCur)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Nested Cascading Options (Option -> Sub-option -> Sub-sub-option where needed) */}
        <ServiceOptionTreePicker
          activeGroups={resolvedTree.activeGroups}
          baseCurrency={baseCur}
          displayCurrency={activeCur}
          fxRates={fxRates}
          onSelectChoice={handleSelectOption}
        />

        {/* Collapsible Optional Add-ons (keeps UI ultra-clean unless opened) */}
        {compatibleAddons.length > 0 && (
          <div className="svc-addons-accordion">
            <button
              type="button"
              className={`svc-addons-toggle${addonsOpen || selectedAddonCount > 0 ? ' is-active' : ''}`}
              aria-expanded={addonsOpen}
              onClick={() => setAddonsOpen((o) => !o)}
            >
              <span>
                {addonsOpen ? '▾' : '+'} Optional add-ons ({compatibleAddons.length})
              </span>
              {selectedAddonCount > 0 && (
                <span className="svc-addons-badge">{selectedAddonCount} added</span>
              )}
            </button>

            {addonsOpen && (
              <div className="svc-addons-chips">
                {compatibleAddons.map((addon) => {
                  const checked = Boolean(addon.isRequired || selectedAddons[addon.id])
                  const addonPriceLabel =
                    addon.pricingModel === 'percentage'
                      ? `+${(Number(addon.priceMinor || 0) / 100).toFixed(0)}%`
                      : `+${formatMinorMoney(
                          convertSignedMinor(
                            addon.priceMinor,
                            addon.currency || baseCur,
                            activeCur,
                            fxRates
                          ),
                          activeCur
                        )}`
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className={`svc-opt-pill${checked ? ' is-selected' : ''}`}
                      onClick={() => handleToggleAddon(addon)}
                    >
                      <span className="svc-opt-pill-main">
                        <span className="svc-opt-check" aria-hidden="true">
                          {checked ? '✓' : '+'}
                        </span>
                        <span className="svc-opt-pill-label">{addon.name}</span>
                      </span>
                      <span className="svc-opt-pill-delta">{addonPriceLabel}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Action Footer: Live Total + Breadcrumb Trail + 1-Click Pay / Quote / Call */}
      <div className="svc-spotlight-footer">
        <div className="svc-spotlight-total-col">
          <div className="svc-spotlight-price-line">
            <span className="svc-spotlight-total-label">Estimated Total</span>
            <strong className="svc-spotlight-total-amount">
              {displayTotalMinor > 0
                ? formatMinorMoney(displayTotalMinor, activeCur)
                : describeServicePrice(service, activeCur, fxRates)}
            </strong>
            {hasDepositOption && (
              <span className="svc-spotlight-deposit-note">
                or {formatMinorMoney(displayDepositMinor, activeCur)} deposit
              </span>
            )}
          </div>
          {summaryParts.length > 0 && (
            <p className="svc-spotlight-trail" title={summaryParts.join(' · ')}>
              {summaryParts.join(' · ')}
            </p>
          )}
        </div>

        <div className="svc-spotlight-actions">
          <button
            type="button"
            className="svc-subtle-action-btn"
            onClick={() => triggerCheckout('quote', false)}
          >
            Free Quote
          </button>
          <button
            type="button"
            className="svc-subtle-action-btn"
            onClick={() => triggerCheckout('call', false)}
          >
            Book Call
          </button>
          <button
            type="button"
            className="primary-button svc-pay-cta"
            disabled={isUnavailable}
            onClick={() => triggerCheckout('order', true)}
          >
            {isUnavailable
              ? 'Unavailable'
              : `Continue to Pay ${
                  displayTotalMinor > 0
                    ? `(${formatMinorMoney(
                        hasDepositOption ? displayDepositMinor : displayTotalMinor,
                        activeCur
                      )})`
                    : ''
                } →`}
          </button>
        </div>
      </div>
    </div>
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
  const [focusedServiceId, setFocusedServiceId] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [helperOpen, setHelperOpen] = useState(false)
  const [search, setSearch] = useState('')
  const {
    currency: displayCurrency,
    autoCurrency,
    isManualOverride,
    locationLabel,
    fxRates,
    orderedCurrencies,
    setManualCurrency: setDisplayCurrency,
    resetToAutoCurrency,
  } = useAutoVisitorCurrency({ initialFxRates })

  const [modalState, setModalState] = useState({
    open: false,
    service: null,
    mode: 'order',
    startAtDetails: false,
    initialPackageId: '',
    initialOptions: null,
    initialAddons: null,
  })

  const pickerWrapRef = useRef(null)
  const searchInputRef = useRef(null)

  useEffect(() => {
    onModalOpenChange?.(modalState.open)
  }, [modalState.open, onModalOpenChange])

  // Close floating combobox on outside click or Escape
  useEffect(() => {
    if (!pickerOpen) return undefined
    const handlePointerDown = (e) => {
      if (pickerWrapRef.current && !pickerWrapRef.current.contains(e.target)) {
        setPickerOpen(false)
      }
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setPickerOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pickerOpen])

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

  const categoryIconMap = useMemo(() => {
    const m = new Map()
    for (const c of resolvedCategories) {
      if (c.slug) m.set(c.slug, c.icon || '')
      if (c.id) m.set(c.id, c.icon || '')
    }
    return m
  }, [resolvedCategories])

  const countsByCategory = useMemo(() => {
    const map = new Map()
    for (const svc of services) {
      const slug = svc.categorySlug || svc.categoryId || ''
      if (slug) map.set(slug, (map.get(slug) || 0) + 1)
    }
    return map
  }, [services])

  const categoryServices = useMemo(() => {
    if (activeCategory === 'all') return services
    return services.filter(
      (svc) => svc.categorySlug === activeCategory || svc.categoryId === activeCategory
    )
  }, [services, activeCategory])

  const searchableServices = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return categoryServices
    return services.filter((svc) =>
      [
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
    )
  }, [categoryServices, services, search])

  const focusedService = useMemo(() => {
    if (services.length === 0) return null
    const exact = categoryServices.find((s) => s.id === focusedServiceId)
    if (exact) return exact
    const anyExact = services.find((s) => s.id === focusedServiceId)
    if (anyExact && activeCategory === 'all') return anyExact
    return categoryServices[0] || services[0]
  }, [services, categoryServices, focusedServiceId, activeCategory])

  if (servicesSection?.visible === false) {
    return null
  }

  const focusedIndex = focusedService
    ? Math.max(
        0,
        categoryServices.findIndex((s) => s.id === focusedService.id)
      )
    : 0

  const handleCategoryChange = (nextCategory) => {
    setActiveCategory(nextCategory)
    setSearch('')
    const matching =
      nextCategory === 'all'
        ? services
        : services.filter(
            (s) => s.categorySlug === nextCategory || s.categoryId === nextCategory
          )
    if (matching[0]) {
      setFocusedServiceId(matching[0].id)
    }
  }

  const handlePickService = (svc) => {
    setFocusedServiceId(svc.id)
    setPickerOpen(false)
    setHelperOpen(false)
    setSearch('')
  }

  const handleStepService = (delta) => {
    if (categoryServices.length <= 1) return
    const nextIdx = (focusedIndex + delta + categoryServices.length) % categoryServices.length
    setFocusedServiceId(categoryServices[nextIdx].id)
  }

  const handlePickGuidedGoal = (goal) => {
    handleCategoryChange(goal.categorySlug)
    setHelperOpen(false)
    setPickerOpen(true)
    setTimeout(() => searchInputRef.current?.focus(), 20)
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
      startAtDetails: false,
      initialPackageId: '',
      initialOptions: null,
      initialAddons: null,
    })
  }

  const handleStartCheckout = ({
    service,
    mode = 'order',
    startAtDetails = false,
    initialPackageId = '',
    initialOptions = null,
    initialAddons = null,
  }) => {
    setModalState({
      open: true,
      service,
      mode,
      startAtDetails,
      initialPackageId,
      initialOptions,
      initialAddons,
    })
  }

  const closeServiceModal = () => {
    setModalState({
      open: false,
      service: null,
      mode: 'order',
      startAtDetails: false,
      initialPackageId: '',
      initialOptions: null,
      initialAddons: null,
    })
  }

  const focusedIcon = focusedService
    ? categoryIconMap.get(focusedService.categorySlug || focusedService.categoryId) || '✦'
    : '✦'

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
          'Pick a service, choose the exact details you want, and pay right here — compact, clear, and zero extra pages.'
        }
        aside={
          services.length > 0 ? (
            <div className="services-header-aside">
              <div className="services-currency-picker">
                <label htmlFor="services-currency-select">
                  {locationLabel ? `📍 ${locationLabel}` : 'Currency'}
                </label>
                <div className="services-currency-control-row">
                  <select
                    id="services-currency-select"
                    className="services-currency-select"
                    value={displayCurrency}
                    onChange={(e) => setDisplayCurrency(e.target.value)}
                    aria-label="Choose display currency"
                  >
                    {orderedCurrencies.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.code === autoCurrency && locationLabel
                          ? `${cur.label} · Auto`
                          : `${cur.label} — ${cur.name}`}
                      </option>
                    ))}
                  </select>
                  {isManualOverride && (
                    <button
                      type="button"
                      className="svc-currency-auto-reset"
                      title={`Switch back to auto-detected local currency (${autoCurrency})`}
                      onClick={resetToAutoCurrency}
                    >
                      Auto ({autoCurrency})
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="secondary-button svc-compact-custom-btn"
                onClick={openCustomQuoteModal}
              >
                Custom Request
              </button>
            </div>
          ) : null
        }
      />

      {loading ? (
        <div className="services-empty-state">
          <p>Loading services & live market prices…</p>
        </div>
      ) : services.length === 0 ? (
        <div className="services-empty-state">
          <p>No published services yet. Publish services from the Admin Dashboard to show them here.</p>
        </div>
      ) : (
        <div className="svc-compact-dock" data-reveal="up">
          {/* Compact 1-Row Smart Picker Bar (Category + Searchable Service Dropdown + Helper + Stepper) */}
          <div className="svc-picker-bar">
            <div className="svc-picker-field svc-picker-category">
              <label htmlFor="svc-category-dropdown">Category</label>
              <select
                id="svc-category-dropdown"
                className="svc-picker-select"
                value={activeCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
              >
                <option value="all">All Categories ({services.length})</option>
                {resolvedCategories.map((cat) => {
                  const key = cat.slug || cat.id
                  const count = countsByCategory.get(key) || 0
                  if (count === 0) return null
                  return (
                    <option key={cat.id || key} value={key}>
                      {cat.icon ? `${cat.icon} ` : ''}
                      {cat.name} ({count})
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="svc-picker-field svc-picker-combobox" ref={pickerWrapRef}>
              <label htmlFor="svc-service-combobox-btn">
                Service ({categoryServices.length} available)
              </label>
              <button
                id="svc-service-combobox-btn"
                type="button"
                className={`svc-combobox-trigger${pickerOpen ? ' is-open' : ''}`}
                aria-expanded={pickerOpen}
                aria-haspopup="listbox"
                onClick={() => {
                  const next = !pickerOpen
                  setPickerOpen(next)
                  setHelperOpen(false)
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 20)
                }}
              >
                <span className="svc-combobox-current">
                  <span className="svc-combobox-icon" aria-hidden="true">
                    {focusedIcon}
                  </span>
                  <span className="svc-combobox-title">{focusedService?.title}</span>
                </span>
                <span className="svc-combobox-right">
                  <span className="svc-combobox-price">
                    {describeServicePrice(focusedService, displayCurrency, fxRates)}
                  </span>
                  <span className="svc-combobox-caret" aria-hidden="true">
                    {pickerOpen ? '▴' : '▾'}
                  </span>
                </span>
              </button>

              {pickerOpen && (
                <div className="svc-combobox-popover" role="listbox" aria-label="Choose a service">
                  <div className="svc-combobox-search-row">
                    <input
                      ref={searchInputRef}
                      type="search"
                      className="svc-combobox-search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Type to search all 31 services (website, app, AI, beats, AWS...)"
                      aria-label="Search services"
                    />
                    {search && (
                      <button
                        type="button"
                        className="svc-combobox-clear"
                        onClick={() => setSearch('')}
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="svc-combobox-list">
                    {searchableServices.length === 0 ? (
                      <div className="svc-combobox-empty">
                        <p>No matching service for &ldquo;{search}&rdquo;.</p>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setPickerOpen(false)
                            openCustomQuoteModal()
                          }}
                        >
                          Request it as a Custom Service
                        </button>
                      </div>
                    ) : (
                      searchableServices.map((svc) => {
                        const isFocused = svc.id === focusedService?.id
                        const icon =
                          categoryIconMap.get(svc.categorySlug || svc.categoryId) || '✦'
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            role="option"
                            aria-selected={isFocused}
                            className={`svc-combobox-option${isFocused ? ' is-selected' : ''}`}
                            onClick={() => handlePickService(svc)}
                          >
                            <div className="svc-combobox-opt-left">
                              <span className="svc-combobox-opt-icon" aria-hidden="true">
                                {icon}
                              </span>
                              <div className="svc-combobox-opt-text">
                                <strong>{svc.title}</strong>
                                <span>
                                  {svc.categoryName} ·{' '}
                                  {svc.tagline || svc.plainEnglishSummary || svc.shortDescription}
                                </span>
                              </div>
                            </div>
                            <span className="svc-combobox-opt-price">
                              {describeServicePrice(svc, displayCurrency, fxRates)}
                            </span>
                          </button>
                        )
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="svc-picker-quick-controls">
              <button
                type="button"
                className={`svc-helper-pill${helperOpen ? ' is-open' : ''}`}
                aria-expanded={helperOpen}
                onClick={() => {
                  setHelperOpen((o) => !o)
                  setPickerOpen(false)
                }}
              >
                {helperOpen ? 'Close guide' : 'Not sure?'}
              </button>
              <div className="svc-stepper-pair" aria-label="Browse services">
                <button
                  type="button"
                  className="svc-step-btn"
                  aria-label="Previous service"
                  disabled={categoryServices.length <= 1}
                  onClick={() => handleStepService(-1)}
                >
                  ‹
                </button>
                <span className="svc-step-counter">
                  {focusedIndex + 1}/{categoryServices.length}
                </span>
                <button
                  type="button"
                  className="svc-step-btn"
                  aria-label="Next service"
                  disabled={categoryServices.length <= 1}
                  onClick={() => handleStepService(1)}
                >
                  ›
                </button>
              </div>
            </div>
          </div>

          {/* Optional Compact Guided Goal Strip (collapsed by default -> zero extra vertical space) */}
          {helperOpen && (
            <div className="svc-compact-goal-bar">
              <p className="svc-compact-goal-prompt">
                Pick what sounds closest to what you want — I will narrow the list for you:
              </p>
              <div className="svc-compact-goal-grid">
                {GUIDED_SERVICE_GOALS.map((goal) => (
                  <button
                    key={goal.id}
                    type="button"
                    className="svc-compact-goal-chip"
                    onClick={() => handlePickGuidedGoal(goal)}
                  >
                    <span aria-hidden="true">{goal.icon}</span>
                    <span>{goal.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Focused Service Interactive Configurator */}
          {focusedService && (
            <FocusedServiceStudio
              key={focusedService.id}
              service={focusedService}
              displayCurrency={displayCurrency}
              fxRates={fxRates}
              onStartCheckout={handleStartCheckout}
            />
          )}
        </div>
      )}

      {modalState.open && modalState.service && (
        <ServiceCheckoutModal
          service={modalState.service}
          initialMode={modalState.mode}
          startAtDetails={modalState.startAtDetails}
          initialPackageId={modalState.initialPackageId}
          initialOptions={modalState.initialOptions}
          initialAddons={modalState.initialAddons}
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
