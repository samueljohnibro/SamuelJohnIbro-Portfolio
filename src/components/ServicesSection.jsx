import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildDefaultOptionSelections,
  flattenActiveOptionSteps,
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
import { ServiceCardCarousel } from './ServiceCardCarousel.jsx'
import { ServiceCheckoutModal } from './ServiceCheckoutModal.jsx'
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

function formatSignedDeltaLabel(deltaMinor, baseCur, displayCur, fxRates) {
  const val = Number(deltaMinor || 0)
  if (val === 0) return 'Included'
  const sign = val < 0 ? '-' : '+'
  const absConverted =
    baseCur === displayCur
      ? Math.abs(val)
      : convertMinorMoney(Math.abs(val), baseCur, displayCur, fxRates, {
          friendlyRound: true,
        })
  return `${sign}${formatMinorMoney(absConverted, displayCur)}`
}

function createDefaultConfigForService(service) {
  const packages = Array.isArray(service?.packages) ? service.packages : []
  const optionTree = getServiceOptionTree(service)
  return {
    packageId: packages.find((p) => p.isRecommended)?.id || packages[0]?.id || '',
    options: buildDefaultOptionSelections(optionTree),
    addons: {},
  }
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
  // Sequence phases: 'category' -> 'service' -> 'customize' (1 question at a time) -> 'summary'
  const [phase, setPhase] = useState('category')
  const [categoryIdx, setCategoryIdx] = useState(0)
  const [serviceIdx, setServiceIdx] = useState(0)
  const [searchJumpNonce, setSearchJumpNonce] = useState(0)
  const [customStepIdx, setCustomStepIdx] = useState(0)
  const [multiBrowseIdxByStep, setMultiBrowseIdxByStep] = useState({})
  const [configByServiceId, setConfigByServiceId] = useState({})
  const [serviceDetailsOpen, setServiceDetailsOpen] = useState(false)
  const [allDetailsExpanded, setAllDetailsExpanded] = useState(false)

  // Optional collapsed quick search
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef(null)
  const sectionRef = useRef(null)
  const wizardRef = useRef(null)
  const prevStepKeyRef = useRef('category:0')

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

  useEffect(() => {
    onModalOpenChange?.(modalState.open)
  }, [modalState.open, onModalOpenChange])

  // Keep the active question calmly framed from top to bottom whenever the user moves
  // to another question, without ever jumping on initial page load or if already in full view.
  const activeStepKey = `${phase}:${customStepIdx}`
  useEffect(() => {
    if (prevStepKeyRef.current === activeStepKey) return
    prevStepKeyRef.current = activeStepKey
    if (typeof window === 'undefined') return

    const frame = requestAnimationFrame(() => {
      const wizardEl = wizardRef.current
      const sectionEl = sectionRef.current
      if (!wizardEl || !sectionEl) return

      const navEl = document.querySelector('.navbar, .site-nav, header[role="banner"]')
      const navHeight = navEl ? Math.ceil(navEl.getBoundingClientRect().height) : 72
      const topClearance = navHeight + 8
      const availableHeight = Math.max(320, window.innerHeight - topClearance - 8)

      const wRect = wizardEl.getBoundingClientRect()
      const sRect = sectionEl.getBoundingClientRect()
      const isWizardFullyVisible =
        wRect.top >= topClearance - 4 && wRect.bottom <= window.innerHeight - 4

      if (isWizardFullyVisible) return

      let targetScrollY
      if (sRect.height <= availableHeight + 24) {
        targetScrollY = window.scrollY + sRect.top - topClearance
      } else {
        targetScrollY = window.scrollY + wRect.top - topClearance
      }
      window.scrollTo({
        top: Math.max(0, Math.round(targetScrollY)),
        behavior: 'smooth',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [activeStepKey])

  // Derive active categories with at least 1 published service
  const activeCategories = useMemo(() => {
    const counts = new Map()
    for (const svc of services) {
      const slug = svc.categorySlug || svc.categoryId || ''
      if (slug) counts.set(slug, (counts.get(slug) || 0) + 1)
    }

    const source =
      Array.isArray(categories) && categories.length > 0
        ? categories
        : Array.from(
            new Map(
              services
                .filter((s) => s.categorySlug || s.categoryId)
                .map((s) => [
                  s.categorySlug || s.categoryId,
                  {
                    id: s.categoryId || s.categorySlug,
                    slug: s.categorySlug || s.categoryId,
                    name: s.categoryName || 'Services',
                    description: '',
                    icon: '✦',
                  },
                ])
            ).values()
          )

    return source
      .map((cat) => {
        const key = cat.slug || cat.id
        return { ...cat, key, serviceCount: counts.get(key) || 0 }
      })
      .filter((c) => c.serviceCount > 0)
  }, [categories, services])

  const safeCategoryIdx =
    activeCategories.length > 0
      ? Math.max(0, Math.min(activeCategories.length - 1, categoryIdx))
      : 0
  const currentCategory = activeCategories[safeCategoryIdx] || null

  const servicesInCategory = useMemo(() => {
    if (!currentCategory) return services
    return services.filter(
      (s) =>
        s.categorySlug === currentCategory.slug ||
        s.categoryId === currentCategory.id
    )
  }, [services, currentCategory])

  const safeServiceIdx =
    servicesInCategory.length > 0
      ? Math.max(0, Math.min(servicesInCategory.length - 1, serviceIdx))
      : 0
  const activeService = servicesInCategory[safeServiceIdx] || services[0] || null

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    return services
      .filter((svc) =>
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
      .slice(0, 6)
  }, [services, searchQuery])

  if (servicesSection?.visible === false) {
    return null
  }

  // Active service configuration (recommended defaults pre-selected!)
  const activeConfig = activeService
    ? configByServiceId[activeService.id] || createDefaultConfigForService(activeService)
    : { packageId: '', options: {}, addons: {} }

  const packages = Array.isArray(activeService?.packages) ? activeService.packages : []
  const addons = Array.isArray(activeService?.addons) ? activeService.addons : []
  const optionTree = getServiceOptionTree(activeService)
  const baseCur = activeService?.currency || 'USD'
  const activeCur = String(displayCurrency || baseCur).toUpperCase()

  const selectedPackage =
    packages.find((p) => p.id === activeConfig.packageId) ||
    packages.find((p) => p.isRecommended) ||
    packages[0] ||
    null

  const compatibleAddons = addons.filter(
    (a) =>
      !a.compatiblePackageIds?.length ||
      !selectedPackage ||
      a.compatiblePackageIds.includes(selectedPackage.id)
  )

  const baseUnitMinor = selectedPackage
    ? Number(selectedPackage.priceMinor || 0)
    : Number(activeService?.basePriceMinor || activeService?.minPriceMinor || 0)

  const resolvedTree = resolveActiveOptionNodes(
    optionTree,
    activeConfig.options,
    baseUnitMinor,
    baseCur
  )

  const chosenAddonsList = compatibleAddons
    .filter((a) => a.isRequired || activeConfig.addons?.[a.id])
    .map((a) => ({
      addon: a,
      quantity: Number(activeConfig.addons?.[a.id]?.quantity || 1),
    }))

  const rawBreakdown = activeService
    ? computeServiceOrderBreakdown({
        service: activeService,
        selectedPackage,
        selectedAddons: chosenAddonsList,
        selectedOptions: activeConfig.options,
        quantity: 1,
      })
    : { currency: activeCur, subtotalMinor: 0, optionTotalMinor: 0, addonTotalMinor: 0, taxMinor: 0, totalMinor: 0, depositDueMinor: 0 }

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
    activeService?.depositType === 'percent' && Number(activeService.depositValue || 0) > 0
      ? Math.round((displayTotalMinor * Math.min(100, Number(activeService.depositValue))) / 100)
      : activeService?.depositType === 'fixed' && Number(activeService.depositValue || 0) > 0
        ? Math.min(displayTotalMinor, cvt(activeService.depositValue))
        : displayTotalMinor

  const hasDepositOption = Boolean(
    activeService?.depositType &&
      activeService.depositType !== 'none' &&
      displayDepositMinor > 0 &&
      displayDepositMinor < displayTotalMinor
  )

  // Dynamic sequential steps for Customize mode (1 question per screen, active branches only!)
  const customSteps = []
  if (packages.length > 1) {
    customSteps.push({
      kind: 'package',
      id: 'step-package',
      title: 'Pick your level',
      subtitle: 'Our recommended level is already picked — or slide left & right to switch.',
    })
  }
  const flattenedOptionSteps = flattenActiveOptionSteps(resolvedTree.activeGroups)
  for (const st of flattenedOptionSteps) {
    customSteps.push({
      ...st,
      title: st.group.label,
      subtitle:
        st.group.mode === 'multi'
          ? 'Tap any extras you want to include, or skip straight ahead.'
          : 'Slide left or right to pick what fits best.',
    })
  }
  if (compatibleAddons.length > 0) {
    customSteps.push({
      kind: 'addons',
      id: 'step-addons',
      title: 'Want any extra add-ons?',
      subtitle: 'Totally optional — tap a card to add or remove it.',
    })
  }

  const safeCustomIdx =
    customSteps.length > 0
      ? Math.max(0, Math.min(customSteps.length - 1, customStepIdx))
      : 0
  const activeCustomStep = customSteps[safeCustomIdx] || null

  const updateActiveServiceConfig = (updater) => {
    if (!activeService) return
    setConfigByServiceId((prev) => {
      const current = prev[activeService.id] || createDefaultConfigForService(activeService)
      return {
        ...prev,
        [activeService.id]: updater(current),
      }
    })
  }

  const handleSelectPackage = (pkg) => {
    updateActiveServiceConfig((cur) => ({ ...cur, packageId: pkg.id }))
  }

  const handleSelectSingleOption = (groupId, choiceId) => {
    updateActiveServiceConfig((cur) => ({
      ...cur,
      options: { ...cur.options, [groupId]: choiceId },
    }))
  }

  const handleToggleMultiOption = (groupId, choiceId) => {
    updateActiveServiceConfig((cur) => {
      const existing = Array.isArray(cur.options?.[groupId]) ? cur.options[groupId] : []
      const nextList = existing.includes(choiceId)
        ? existing.filter((id) => id !== choiceId)
        : [...existing, choiceId]
      return {
        ...cur,
        options: { ...cur.options, [groupId]: nextList },
      }
    })
  }

  const handleToggleAddon = (addon) => {
    if (addon.isRequired) return
    updateActiveServiceConfig((cur) => {
      const nextAddons = { ...(cur.addons || {}) }
      if (nextAddons[addon.id]) delete nextAddons[addon.id]
      else nextAddons[addon.id] = { quantity: 1 }
      return { ...cur, addons: nextAddons }
    })
  }

  const handleJumpToSearchResult = (svc) => {
    const catIdx = activeCategories.findIndex(
      (c) => c.slug === svc.categorySlug || c.id === svc.categoryId
    )
    if (catIdx >= 0) {
      setCategoryIdx(catIdx)
      const list = services.filter(
        (s) =>
          s.categorySlug === activeCategories[catIdx].slug ||
          s.categoryId === activeCategories[catIdx].id
      )
      const idx = list.findIndex((s) => s.id === svc.id)
      setServiceIdx(Math.max(0, idx))
    }
    setSearchOpen(false)
    setSearchQuery('')
    setServiceDetailsOpen(false)
    setSearchJumpNonce((n) => n + 1)
    setPhase('service')
  }

  const openCheckout = (mode = 'order', startAtDetails = true) => {
    if (!activeService) return
    setModalState({
      open: true,
      service: activeService,
      mode,
      startAtDetails: mode === 'order' ? startAtDetails : false,
      initialPackageId: selectedPackage?.id || '',
      initialOptions: activeConfig.options,
      initialAddons: activeConfig.addons,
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
          'Tell me what you need in plain English and I will reply with a clear price and easy way to pay.',
      },
      mode: 'quote',
      startAtDetails: false,
      initialPackageId: '',
      initialOptions: null,
      initialAddons: null,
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

  const handleAdvanceCustom = () => {
    if (safeCustomIdx + 1 < customSteps.length) {
      setCustomStepIdx(safeCustomIdx + 1)
    } else {
      setPhase('summary')
    }
  }

  const handleBackCustom = () => {
    if (safeCustomIdx > 0) {
      setCustomStepIdx(safeCustomIdx - 1)
    } else {
      setPhase('service')
    }
  }

  const isServiceUnavailable = activeService?.availabilityStatus === 'unavailable'
  const payAmountLabel =
    displayTotalMinor > 0
      ? formatMinorMoney(
          hasDepositOption ? displayDepositMinor : displayTotalMinor,
          activeCur
        )
      : ''

  // Build compact live customizable-detail chips shown right on Step 2 in default state
  // so every user immediately sees WHICH details exist and can tap any one to customize!
  const inlineCustomizableItems = customSteps.map((step, stepIndex) => {
    if (step.kind === 'package') {
      return {
        id: step.id,
        label: 'Scale & Level',
        value: selectedPackage?.name || 'Standard',
        sub: packages.length >= 5 ? 'Micro → Grand Enterprise' : `${packages.length} tiers`,
        stepIndex,
      }
    }
    if (step.kind === 'addons') {
      return {
        id: step.id,
        label: 'Extra Add-ons',
        value:
          chosenAddonsList.length > 0
            ? `${chosenAddonsList.length} added`
            : `Optional (${compatibleAddons.length})`,
        sub: '',
        stepIndex,
      }
    }
    const g = step.group
    const picked = (g.choices || []).filter((c) => g.activeChoiceIds.includes(c.id))
    let valueLabel = 'Optional'
    if (g.mode === 'multi') {
      valueLabel =
        picked.length === 0
          ? `Optional (${(g.choices || []).length})`
          : picked.length === 1
            ? picked[0].label
            : `${picked.length} selected`
    } else if (picked[0]) {
      valueLabel = picked[0].label
    }
    return {
      id: step.id,
      label: g.label,
      value: valueLabel,
      sub: step.parentChoiceLabel ? `↳ ${step.parentChoiceLabel}` : '',
      stepIndex,
    }
  })

  const DEFAULT_INLINE_CHIPS = 4
  const visibleInlineItems = allDetailsExpanded
    ? inlineCustomizableItems
    : inlineCustomizableItems.slice(0, DEFAULT_INLINE_CHIPS)
  const hiddenInlineCount = Math.max(
    0,
    inlineCustomizableItems.length - visibleInlineItems.length
  )

  return (
    <section
      ref={sectionRef}
      id="services"
      className="section services-section"
      aria-labelledby="services-heading"
    >
      <SectionHeader
        label={servicesSection?.label || 'SERVICES'}
        heading={servicesSection?.heading || 'Elite engineering & studio services.'}
        headingId="services-heading"
        intro={
          'Built directly by Samuel John-Ibro (chomkaTECH™) — AWS-Certified Cloud Architect, Principal Full-Stack & Mobile Builder, AI/Media Engineer, Security Specialist & Music Producer. From 24-hour micro-wins to mission-critical enterprise platforms, with live market-allocated smart pricing.'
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
                          : cur.label}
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
          <p>Loading services &amp; live local prices…</p>
        </div>
      ) : services.length === 0 ? (
        <div className="services-empty-state">
          <p>No published services yet. Publish services from the Admin Dashboard to show them here.</p>
        </div>
      ) : (
        <div ref={wizardRef} className="fifa-wizard-shell" data-reveal="up">
          {/* Calm Top Breadcrumb & Quick-Search Bar */}
          <div className="fifa-topbar">
            <nav className="fifa-breadcrumb" aria-label="Service selection progress">
              <button
                type="button"
                className={`fifa-crumb${phase === 'category' ? ' is-current' : ' is-done'}`}
                onClick={() => {
                  setPhase('category')
                  setServiceDetailsOpen(false)
                }}
              >
                <span>1</span> Area
                {phase !== 'category' && currentCategory ? `: ${currentCategory.name}` : ''}
              </button>

              {phase !== 'category' && (
                <>
                  <span className="fifa-crumb-sep" aria-hidden="true">›</span>
                  <button
                    type="button"
                    className={`fifa-crumb${phase === 'service' ? ' is-current' : ' is-done'}`}
                    onClick={() => {
                      setPhase('service')
                      setServiceDetailsOpen(false)
                    }}
                  >
                    <span>2</span> Service
                  </button>
                </>
              )}

              {(phase === 'customize' || phase === 'summary') && (
                <>
                  <span className="fifa-crumb-sep" aria-hidden="true">›</span>
                  <button
                    type="button"
                    className={`fifa-crumb${phase === 'customize' ? ' is-current' : ' is-done'}`}
                    onClick={() => setPhase('customize')}
                  >
                    <span>3</span>{' '}
                    {phase === 'customize'
                      ? `Detail ${safeCustomIdx + 1}/${customSteps.length}`
                      : 'Customized'}
                  </button>
                </>
              )}

              {phase === 'summary' && (
                <>
                  <span className="fifa-crumb-sep" aria-hidden="true">›</span>
                  <span className="fifa-crumb is-current">
                    <span>✓</span> Ready
                  </span>
                </>
              )}
            </nav>

            <div className="fifa-topbar-right">
              {phase !== 'category' && displayTotalMinor > 0 && (
                <div className="fifa-live-pill" title="Live market-adjusted total in your currency">
                  <span>Est.</span>
                  <strong>{formatMinorMoney(displayTotalMinor, activeCur)}</strong>
                </div>
              )}
              <button
                type="button"
                className={`fifa-search-toggle${searchOpen ? ' is-open' : ''}`}
                aria-expanded={searchOpen}
                onClick={() => {
                  const next = !searchOpen
                  setSearchOpen(next)
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 20)
                }}
              >
                {searchOpen ? '✕ Close' : '🔍 Find'}
              </button>
            </div>
          </div>

          {/* Optional Collapsible Quick-Jump Search Bar */}
          {searchOpen && (
            <div className="fifa-quick-search-bar">
              <input
                ref={searchInputRef}
                type="search"
                className="fifa-quick-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type what you want (e.g. website, phone app, AI, beats, AWS, tutoring...)"
                aria-label="Search all services"
              />
              {searchQuery.trim() && (
                <div className="fifa-quick-search-results">
                  {searchMatches.length === 0 ? (
                    <div className="fifa-search-empty">
                      <span>No exact match for &ldquo;{searchQuery}&rdquo;.</span>
                      <button
                        type="button"
                        className="fifa-inline-link"
                        onClick={() => {
                          setSearchOpen(false)
                          openCustomQuoteModal()
                        }}
                      >
                        Request it custom →
                      </button>
                    </div>
                  ) : (
                    searchMatches.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        className="fifa-search-hit"
                        onClick={() => handleJumpToSearchResult(svc)}
                      >
                        <span>
                          <strong>{svc.title}</strong>
                          <small>{svc.categoryName}</small>
                        </span>
                        <span className="fifa-search-hit-price">
                          {describeServicePrice(svc, activeCur, fxRates)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================= PHASE 1: PICK A CATEGORY (1 QUESTION) ================= */}
          {phase === 'category' && currentCategory && (
            <div key="stage-category" className="fifa-step-body fifa-step-enter">
              <div className="fifa-question-head">
                <span className="fifa-step-kicker">Step 1 of 2</span>
                <h3 className="fifa-question-title">What would you like help with?</h3>
                <p className="fifa-question-sub">
                  Swipe or slide left &amp; right to browse, then tap the card to continue.
                </p>
              </div>

              <ServiceCardCarousel
                key="carousel-category"
                items={activeCategories}
                activeIndex={safeCategoryIdx}
                ariaLabel="Choose a service category"
                onChangeIndex={(nextIdx) => {
                  setCategoryIdx(nextIdx)
                  setServiceIdx(0)
                }}
                onActivateCenter={() => {
                  setServiceIdx(0)
                  setPhase('service')
                }}
                renderCard={(cat, { isActive }) => (
                  <div className={`fifa-option-card${isActive ? ' is-active' : ''}`}>
                    <div className="fifa-card-icon" aria-hidden="true">
                      {cat.icon || '✦'}
                    </div>
                    <h4 className="fifa-card-title">{cat.name}</h4>
                    {cat.description && (
                      <p className="fifa-card-desc">{cat.description}</p>
                    )}
                    <div className="fifa-card-footer-tag">
                      <span>{cat.serviceCount} services</span>
                    </div>
                  </div>
                )}
              />

              <div className="fifa-action-bar is-centered">
                <button
                  type="button"
                  className="primary-button fifa-primary-cta"
                  onClick={() => {
                    setServiceIdx(0)
                    setPhase('service')
                  }}
                >
                  Choose {currentCategory.name} →
                </button>
              </div>
            </div>
          )}

          {/* ================= PHASE 2: PICK A SERVICE (QUICK START OR CUSTOMIZE!) ================= */}
          {phase === 'service' && activeService && (
            <div
              key={`stage-service-${currentCategory?.key || 'all'}-${searchJumpNonce}`}
              className="fifa-step-body fifa-step-enter"
            >
              <div className="fifa-question-head">
                <span className="fifa-step-kicker">
                  Step 2 of 2 · {currentCategory?.icon} {currentCategory?.name}
                </span>
                <h3 className="fifa-question-title">Which service fits best?</h3>
                <p className="fifa-question-sub">
                  Recommended defaults are ready below — tap any detail to scale from a{' '}
                  <strong>Quick Micro Win</strong> up to <strong>Grand Enterprise</strong>, or pay right away.
                </p>
              </div>

              <ServiceCardCarousel
                key={`carousel-service-${currentCategory?.key || 'all'}-${searchJumpNonce}`}
                items={servicesInCategory}
                activeIndex={safeServiceIdx}
                ariaLabel="Choose a service"
                onChangeIndex={(nextIdx) => {
                  setServiceIdx(nextIdx)
                  setServiceDetailsOpen(false)
                  setAllDetailsExpanded(false)
                }}
                renderCard={(svc, { isActive }) => {
                  const isCurSvc = svc.id === activeService.id
                  const priceLabel = isCurSvc && displayTotalMinor > 0
                    ? formatMinorMoney(displayTotalMinor, activeCur)
                    : describeServicePrice(svc, activeCur, fxRates)
                  const svcMinMinor = Number(svc.minPriceMinor || 0)
                  const svcMaxMinor = Number(svc.maxPriceMinor || 0)
                  const hasRange = svcMinMinor > 0 && svcMaxMinor > svcMinMinor
                  return (
                    <div className={`fifa-option-card is-service-card${isActive ? ' is-active' : ''}`}>
                      <div className="fifa-card-top-badges">
                        <span className="fifa-pill-soft">
                          {svc.deliveryTimeLabel ? `⏱ ${svc.deliveryTimeLabel}` : 'Ready to start'}
                        </span>
                        <span className="fifa-pill-price">{priceLabel}</span>
                      </div>
                      <h4 className="fifa-card-title">{svc.title}</h4>
                      <p className="fifa-card-desc">
                        {svc.plainEnglishSummary || svc.shortDescription || svc.tagline}
                      </p>
                      {isActive && (
                        <div className="fifa-card-default-note">
                          <span>
                            {hasRange ? (
                              <>
                                Flexible scale:{' '}
                                <strong>
                                  {formatMinorMoney(
                                    convertSignedMinor(svcMinMinor, svc.currency || 'USD', activeCur, fxRates),
                                    activeCur
                                  )}
                                  {' – '}
                                  {formatMinorMoney(
                                    convertSignedMinor(svcMaxMinor, svc.currency || 'USD', activeCur, fxRates),
                                    activeCur
                                  )}
                                </strong>
                              </>
                            ) : (
                              <>
                                Default ready: <strong>{selectedPackage?.name || 'Standard'}</strong>
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            className="fifa-inline-link"
                            onClick={(e) => {
                              e.stopPropagation()
                              setServiceDetailsOpen((o) => !o)
                            }}
                          >
                            {serviceDetailsOpen ? 'Hide info ▴' : 'What’s included ▾'}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                }}
              />

              {/* Optional On-Demand Deliverables Preview (collapsed by default) */}
              {serviceDetailsOpen && (
                <div className="fifa-details-peek">
                  {(selectedPackage?.deliverables?.length > 0 ||
                    activeService.deliverables?.length > 0) && (
                    <ul>
                      {(selectedPackage?.deliverables?.length
                        ? selectedPackage.deliverables
                        : activeService.deliverables
                      )
                        .slice(0, 5)
                        .map((item, idx) => (
                          <li key={idx}>✓ {item}</li>
                        ))}
                    </ul>
                  )}
                  <p className="fifa-details-peek-meta">
                    Principal-level direct delivery by Samuel John-Ibro · Smart market &amp; resource allocated pricing ({activeCur})
                  </p>
                </div>
              )}

              {/* DEFAULT-VISIBLE COMPACT EXPANDABLE CUSTOMIZABLE DETAILS STRIP
                  Shows every customizable detail immediately so users know exactly what can be tweaked! */}
              {inlineCustomizableItems.length > 0 && (
                <div className="fifa-inline-customizer" role="region" aria-label="Customizable service details">
                  <div className="fifa-inline-customizer-head">
                    <span className="fifa-inline-customizer-title">
                      Customize any detail <small>(or keep defaults &amp; pay now)</small>
                    </span>
                    {inlineCustomizableItems.length > DEFAULT_INLINE_CHIPS && (
                      <button
                        type="button"
                        className="fifa-inline-link"
                        aria-expanded={allDetailsExpanded}
                        onClick={() => setAllDetailsExpanded((v) => !v)}
                      >
                        {allDetailsExpanded
                          ? 'Show fewer ▴'
                          : `+ ${hiddenInlineCount} more detail${hiddenInlineCount > 1 ? 's' : ''} ▾`}
                      </button>
                    )}
                  </div>

                  <div className="fifa-inline-detail-chips">
                    {visibleInlineItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="fifa-inline-detail-chip"
                        onClick={() => {
                          setCustomStepIdx(item.stepIndex)
                          setServiceDetailsOpen(false)
                          setPhase('customize')
                        }}
                      >
                        <span className="fifa-inline-chip-label">
                          {item.label}
                          {item.sub ? <em> {item.sub}</em> : null}
                        </span>
                        <span className="fifa-inline-chip-val-row">
                          <strong>{item.value}</strong>
                          <span className="fifa-inline-chip-edit" aria-hidden="true">✎</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* CLEAN ACTION BAR: Back | Quick Start & Pay */}
              <div className="fifa-action-bar">
                <button
                  type="button"
                  className="fifa-back-btn"
                  onClick={() => {
                    setPhase('category')
                    setServiceDetailsOpen(false)
                    setAllDetailsExpanded(false)
                  }}
                >
                  ← Back
                </button>

                <div className="fifa-dual-actions">
                  <button
                    type="button"
                    className="primary-button fifa-primary-cta"
                    disabled={isServiceUnavailable}
                    onClick={() => openCheckout('order', true)}
                  >
                    {isServiceUnavailable
                      ? 'Unavailable'
                      : `Quick Start & Pay${payAmountLabel ? ` (${payAmountLabel})` : ''} →`}
                  </button>
                </div>
              </div>

              <div className="fifa-quiet-links">
                <button
                  type="button"
                  className="fifa-inline-link"
                  onClick={() => openCheckout('quote', false)}
                >
                  Ask for a Free Quote
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  className="fifa-inline-link"
                  onClick={() => openCheckout('call', false)}
                >
                  Book a Quick Call
                </button>
              </div>
            </div>
          )}

          {/* ================= PHASE 3: SEQUENTIAL CUSTOMIZATION (1 QUESTION AT A TIME) ================= */}
          {phase === 'customize' && activeService && activeCustomStep && (
            <div
              key={`stage-custom-${activeService.id}-${activeCustomStep.id}`}
              className="fifa-step-body fifa-step-enter"
            >
              <div className="fifa-question-head">
                <div className="fifa-step-kicker-row">
                  <span className="fifa-step-kicker">
                    {activeService.title} · Question {safeCustomIdx + 1} of {customSteps.length}
                  </span>
                  {activeCustomStep.parentChoiceLabel && (
                    <span className="fifa-branch-context">
                      ↳ For &ldquo;{activeCustomStep.parentChoiceLabel}&rdquo;
                    </span>
                  )}
                </div>
                <h3 className="fifa-question-title">{activeCustomStep.title}</h3>
                <p className="fifa-question-sub">{activeCustomStep.subtitle}</p>
              </div>

              {/* 3A. PACKAGE LEVEL CARDS */}
              {activeCustomStep.kind === 'package' && (
                <ServiceCardCarousel
                  key={`carousel-pkg-${activeService.id}`}
                  items={packages}
                  activeIndex={Math.max(
                    0,
                    packages.findIndex((p) => p.id === selectedPackage?.id)
                  )}
                  ariaLabel="Pick your package level"
                  onChangeIndex={(idx) => {
                    const pkg = packages[idx]
                    if (pkg) handleSelectPackage(pkg)
                  }}
                  onActivateCenter={handleAdvanceCustom}
                  renderCard={(pkg, { isActive }) => {
                    const pkgDisplay = convertSignedMinor(
                      pkg.priceMinor,
                      pkg.currency || baseCur,
                      activeCur,
                      fxRates
                    )
                    return (
                      <div className={`fifa-option-card${isActive ? ' is-active' : ''}`}>
                        <div className="fifa-card-top-badges">
                          {pkg.isRecommended ? (
                            <span className="fifa-pill-gold">★ Recommended</span>
                          ) : (
                            <span className="fifa-pill-soft">
                              {pkg.deliveryTimeLabel || 'Option'}
                            </span>
                          )}
                          <span className="fifa-pill-price">
                            {formatMinorMoney(pkgDisplay, activeCur)}
                          </span>
                        </div>
                        <h4 className="fifa-card-title">{pkg.name}</h4>
                        {pkg.description && (
                          <p className="fifa-card-desc">{pkg.description}</p>
                        )}
                        {Array.isArray(pkg.features) && pkg.features.length > 0 && (
                          <ul className="fifa-card-mini-list">
                            {pkg.features.slice(0, 3).map((f, i) => (
                              <li key={i}>✓ {f}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )
                  }}
                />
              )}

              {/* 3B. NESTED OPTION GROUP CARDS (Single-select or Multi-select) */}
              {activeCustomStep.kind === 'option' && (() => {
                const group = activeCustomStep.group
                const isMulti = group.mode === 'multi'
                const choices = group.choices || []
                const activeChoiceIdx = isMulti
                  ? Math.max(
                      0,
                      Math.min(choices.length - 1, multiBrowseIdxByStep[activeCustomStep.id] || 0)
                    )
                  : Math.max(
                      0,
                      choices.findIndex((c) => group.activeChoiceIds.includes(c.id))
                    )
                const selectedMultiCount = isMulti ? group.activeChoiceIds.length : 0

                return (
                  <>
                    <ServiceCardCarousel
                      key={`carousel-opt-${activeService.id}-${activeCustomStep.id}`}
                      items={choices}
                      activeIndex={activeChoiceIdx}
                      ariaLabel={group.label}
                      onChangeIndex={(idx) => {
                        const ch = choices[idx]
                        if (!ch) return
                        if (isMulti) {
                          setMultiBrowseIdxByStep((prev) => ({
                            ...prev,
                            [activeCustomStep.id]: idx,
                          }))
                        } else {
                          handleSelectSingleOption(group.id, ch.id)
                        }
                      }}
                      onActivateCenter={(ch) => {
                        if (!ch) return
                        if (isMulti) {
                          handleToggleMultiOption(group.id, ch.id)
                        } else {
                          handleAdvanceCustom()
                        }
                      }}
                      renderCard={(choice, { isActive }) => {
                        const isPicked = group.activeChoiceIds.includes(choice.id)
                        const deltaText = formatSignedDeltaLabel(
                          choice.computedDeltaMinor,
                          baseCur,
                          activeCur,
                          fxRates
                        )
                        return (
                          <div
                            className={`fifa-option-card${isActive ? ' is-active' : ''}${isMulti && isPicked ? ' is-picked-multi' : ''}`}
                          >
                            <div className="fifa-card-top-badges">
                              {choice.defaultSelected && !isMulti ? (
                                <span className="fifa-pill-gold">Default</span>
                              ) : isMulti ? (
                                <span className={isPicked ? 'fifa-pill-gold' : 'fifa-pill-soft'}>
                                  {isPicked ? '✓ Added' : 'Optional'}
                                </span>
                              ) : (
                                <span className="fifa-pill-soft">Choice</span>
                              )}
                              <span className="fifa-pill-price">{deltaText}</span>
                            </div>

                            <h4 className="fifa-card-title">{choice.label}</h4>
                            {choice.note && (
                              <p className="fifa-card-desc">{choice.note}</p>
                            )}

                            <div className="fifa-card-footer-tag">
                              {isMulti ? (
                                <span className="fifa-multi-toggle-hint">
                                  {isPicked ? 'Tap card to remove' : 'Tap card to add +'}
                                </span>
                              ) : choice.hasChildren ? (
                                <span className="fifa-branch-hint">
                                  Unlocks tailored follow-up ›
                                </span>
                              ) : (
                                <span>Ready to continue</span>
                              )}
                            </div>
                          </div>
                        )
                      }}
                    />
                    {isMulti && selectedMultiCount > 0 && (
                      <p className="fifa-multi-status">
                        {selectedMultiCount} extra{selectedMultiCount > 1 ? 's' : ''} added so far
                      </p>
                    )}
                  </>
                )
              })()}

              {/* 3C. OPTIONAL SERVICE ADD-ONS CARDS */}
              {activeCustomStep.kind === 'addons' && (() => {
                const browseIdx = Math.max(
                  0,
                  Math.min(
                    compatibleAddons.length - 1,
                    multiBrowseIdxByStep['step-addons'] || 0
                  )
                )
                return (
                  <>
                    <ServiceCardCarousel
                      key={`carousel-addons-${activeService.id}`}
                      items={compatibleAddons}
                      activeIndex={browseIdx}
                      ariaLabel="Optional service add-ons"
                      onChangeIndex={(idx) =>
                        setMultiBrowseIdxByStep((prev) => ({
                          ...prev,
                          'step-addons': idx,
                        }))
                      }
                      onActivateCenter={(addon) => {
                        if (addon) handleToggleAddon(addon)
                      }}
                      renderCard={(addon, { isActive }) => {
                        const isAdded = Boolean(addon.isRequired || activeConfig.addons?.[addon.id])
                        const priceText =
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
                          <div
                            className={`fifa-option-card${isActive ? ' is-active' : ''}${isAdded ? ' is-picked-multi' : ''}`}
                          >
                            <div className="fifa-card-top-badges">
                              <span className={isAdded ? 'fifa-pill-gold' : 'fifa-pill-soft'}>
                                {addon.isRequired
                                  ? 'Required'
                                  : isAdded
                                    ? '✓ Added'
                                    : 'Optional'}
                              </span>
                              <span className="fifa-pill-price">{priceText}</span>
                            </div>
                            <h4 className="fifa-card-title">{addon.name}</h4>
                            {addon.description && (
                              <p className="fifa-card-desc">{addon.description}</p>
                            )}
                            <div className="fifa-card-footer-tag">
                              <span className="fifa-multi-toggle-hint">
                                {addon.isRequired
                                  ? 'Included automatically'
                                  : isAdded
                                    ? 'Tap card to remove'
                                    : 'Tap card to add +'}
                              </span>
                            </div>
                          </div>
                        )
                      }}
                    />
                    {chosenAddonsList.length > 0 && (
                      <p className="fifa-multi-status">
                        {chosenAddonsList.length} add-on{chosenAddonsList.length > 1 ? 's' : ''} added
                      </p>
                    )}
                  </>
                )
              })()}

              {/* Calm Bottom Navigation Bar: Back | Skip & Pay Now | Next */}
              <div className="fifa-action-bar">
                <button
                  type="button"
                  className="fifa-back-btn"
                  onClick={handleBackCustom}
                >
                  ← Back
                </button>

                <div className="fifa-dual-actions">
                  <button
                    type="button"
                    className="secondary-button fifa-skip-pay-btn"
                    disabled={isServiceUnavailable}
                    onClick={() => openCheckout('order', true)}
                  >
                    Skip &amp; Pay Now{payAmountLabel ? ` (${payAmountLabel})` : ''}
                  </button>
                  <button
                    type="button"
                    className="primary-button fifa-primary-cta"
                    onClick={handleAdvanceCustom}
                  >
                    {safeCustomIdx + 1 < customSteps.length ? 'Next →' : 'Review Setup →'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================= PHASE 4: READY TO KICK OFF SUMMARY ================= */}
          {phase === 'summary' && activeService && (
            <div key={`stage-summary-${activeService.id}`} className="fifa-step-body fifa-step-enter">
              <div className="fifa-question-head">
                <span className="fifa-step-kicker">All set!</span>
                <h3 className="fifa-question-title">{activeService.title}</h3>
                <p className="fifa-question-sub">
                  Tap any choice below if you want to tweak it, or continue straight to payment.
                </p>
              </div>

              <div className="fifa-summary-card">
                <div className="fifa-summary-chips">
                  {selectedPackage && (
                    <button
                      type="button"
                      className="fifa-summary-chip"
                      onClick={() => {
                        setCustomStepIdx(0)
                        setPhase('customize')
                      }}
                    >
                      <small>Level</small>
                      <strong>{selectedPackage.name}</strong>
                    </button>
                  )}

                  {resolvedTree.selectedDetails.map((detail) => {
                    const targetStepIdx = customSteps.findIndex(
                      (s) => s.kind === 'option' && s.group?.id === detail.groupId
                    )
                    return (
                      <button
                        key={`${detail.groupId}-${detail.choiceId}`}
                        type="button"
                        className="fifa-summary-chip"
                        onClick={() => {
                          if (targetStepIdx >= 0) {
                            setCustomStepIdx(targetStepIdx)
                            setPhase('customize')
                          }
                        }}
                      >
                        <small>{detail.groupLabel}</small>
                        <strong>{detail.choiceLabel}</strong>
                      </button>
                    )
                  })}

                  {chosenAddonsList.map(({ addon }) => {
                    const addonIdx = customSteps.findIndex((s) => s.kind === 'addons')
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        className="fifa-summary-chip"
                        onClick={() => {
                          if (addonIdx >= 0) {
                            setCustomStepIdx(addonIdx)
                            setPhase('customize')
                          }
                        }}
                      >
                        <small>Add-on</small>
                        <strong>{addon.name}</strong>
                      </button>
                    )
                  })}
                </div>

                <div className="fifa-summary-total-row">
                  <div>
                    <span className="fifa-summary-total-label">
                      Your Total ({activeCur})
                    </span>
                    <strong className="fifa-summary-total-value">
                      {formatMinorMoney(displayTotalMinor, activeCur)}
                    </strong>
                    {hasDepositOption && (
                      <span className="fifa-summary-deposit">
                        or {formatMinorMoney(displayDepositMinor, activeCur)} deposit today
                      </span>
                    )}
                  </div>
                  <div className="fifa-summary-eta">
                    {selectedPackage?.deliveryTimeLabel || activeService.deliveryTimeLabel
                      ? `⏱ Ready in ${selectedPackage?.deliveryTimeLabel || activeService.deliveryTimeLabel}`
                      : 'Live market-adjusted price'}
                  </div>
                </div>
              </div>

              <div className="fifa-action-bar">
                <button
                  type="button"
                  className="fifa-back-btn"
                  onClick={() => {
                    if (customSteps.length > 0) {
                      setCustomStepIdx(customSteps.length - 1)
                      setPhase('customize')
                    } else {
                      setPhase('service')
                    }
                  }}
                >
                  ← Tweak Details
                </button>

                <div className="fifa-dual-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => openCheckout('quote', false)}
                  >
                    Free Quote
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => openCheckout('call', false)}
                  >
                    Book Call
                  </button>
                  <button
                    type="button"
                    className="primary-button fifa-primary-cta"
                    disabled={isServiceUnavailable}
                    onClick={() => openCheckout('order', true)}
                  >
                    {isServiceUnavailable
                      ? 'Unavailable'
                      : `Pay Now${payAmountLabel ? ` (${payAmountLabel})` : ''} →`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtle Principal Authority & Smart-Pricing Strip at the Base of the Dock */}
          <div
            className="fifa-authority-strip"
            aria-label="Engineering credentials and pricing guarantee"
          >
            <span>✦ Direct Principal Engineer Delivery</span>
            <span>⚡ Micro Tasks → Grand Enterprise Scale</span>
            <span>📊 Live Resource &amp; Market Smart Pricing</span>
            <span>🌍 Every Payment Method Accepted</span>
          </div>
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
