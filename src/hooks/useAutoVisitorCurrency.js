import { useCallback, useEffect, useState } from 'react'
import {
  WORLD_CURRENCIES,
  WORLD_DEFAULT_FX_RATES,
  detectBrowserLocaleSync,
} from '../data/geoCurrency.js'
import { SUPPORTED_CURRENCY_CODES } from '../data/servicesMeta.js'

const REFRESH_TTL_MS = 15 * 60 * 1000

let sharedState = {
  autoGeo: null,
  fxRates: WORLD_DEFAULT_FX_RATES,
  manualCurrency: '',
  lastFetchedAt: 0,
  inflight: null,
}

const listeners = new Set()

function notifyListeners() {
  for (const listener of listeners) {
    listener()
  }
}

function chooseBestGeo(serverVisitor, browserGeo) {
  // 1. Cloudflare Edge / CDN IP Geolocation is authoritative for physical location
  if (serverVisitor?.confident && SUPPORTED_CURRENCY_CODES.has(serverVisitor.currency)) {
    return serverVisitor
  }
  // 2. Local browser IANA timezone is highly reliable when running locally without Cloudflare edge
  if (browserGeo?.confident && SUPPORTED_CURRENCY_CODES.has(browserGeo.currency)) {
    return browserGeo
  }
  // 3. Language-region hints (server Accept-Language or browser navigator.languages)
  if (serverVisitor?.country && SUPPORTED_CURRENCY_CODES.has(serverVisitor.currency)) {
    return serverVisitor
  }
  if (browserGeo?.country && SUPPORTED_CURRENCY_CODES.has(browserGeo.currency)) {
    return browserGeo
  }
  return serverVisitor || browserGeo || {
    country: '',
    countryName: '',
    city: '',
    currency: 'USD',
    detectionSource: 'default',
    confident: false,
  }
}

async function fetchEdgeLocaleAndFx({ force = false } = {}) {
  const now = Date.now()
  if (!force && sharedState.lastFetchedAt > 0 && now - sharedState.lastFetchedAt < REFRESH_TTL_MS) {
    return sharedState
  }
  if (sharedState.inflight) return sharedState.inflight

  const browserGeo = detectBrowserLocaleSync()
  if (!sharedState.autoGeo && browserGeo?.currency) {
    sharedState = {
      ...sharedState,
      autoGeo: browserGeo,
    }
    notifyListeners()
  }

  const req = fetch('/api/services/pricing-meta', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return sharedState
      const nextFx = data.fx?.rates
        ? { ...WORLD_DEFAULT_FX_RATES, ...data.fx.rates }
        : sharedState.fxRates
      const nextGeo = chooseBestGeo(data.visitor, browserGeo)
      sharedState = {
        ...sharedState,
        autoGeo: nextGeo,
        fxRates: nextFx,
        lastFetchedAt: Date.now(),
        inflight: null,
      }
      notifyListeners()
      return sharedState
    })
    .catch(() => {
      sharedState = {
        ...sharedState,
        autoGeo: sharedState.autoGeo || browserGeo,
        inflight: null,
      }
      notifyListeners()
      return sharedState
    })

  sharedState = { ...sharedState, inflight: req }
  return req
}

export function formatVisitorLocationLabel(geo) {
  if (!geo) return ''
  if (geo.city && geo.country) return `${geo.city}, ${geo.country}`
  if (geo.countryName) return geo.countryName
  if (geo.country) return geo.country
  return ''
}

/**
 * Automatically detects the visitor's physical location (Cloudflare Edge GeoIP + instant browser timezone fallback)
 * and selects the best local currency with live exchange rates across all 57 supported world currencies.
 */
export function useAutoVisitorCurrency({ initialFxRates = null } = {}) {
  const [, setTick] = useState(0)

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1)
    listeners.add(onChange)

    // Schedule microtask so SSR hydration completes cleanly before switching to detected local currency
    const micro = Promise.resolve().then(() => {
      if (!sharedState.autoGeo) {
        const browserGeo = detectBrowserLocaleSync()
        if (browserGeo?.currency) {
          sharedState = {
            ...sharedState,
            autoGeo: browserGeo,
          }
          notifyListeners()
        }
      }
      fetchEdgeLocaleAndFx({ force: false })
    })

    // Re-verify location when visitor returns to the tab after 15+ minutes (travel / VPN change)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchEdgeLocaleAndFx({ force: false })
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      void micro
      listeners.delete(onChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const autoGeo = sharedState.autoGeo
  const autoCurrency =
    autoGeo?.currency && SUPPORTED_CURRENCY_CODES.has(autoGeo.currency)
      ? autoGeo.currency
      : 'USD'

  const currency =
    sharedState.manualCurrency && SUPPORTED_CURRENCY_CODES.has(sharedState.manualCurrency)
      ? sharedState.manualCurrency
      : autoCurrency

  const isManualOverride = Boolean(
    sharedState.manualCurrency && sharedState.manualCurrency !== autoCurrency
  )

  const fxRates = initialFxRates
    ? { ...WORLD_DEFAULT_FX_RATES, ...sharedState.fxRates, ...initialFxRates }
    : sharedState.fxRates

  const setManualCurrency = useCallback(
    (nextCode) => {
      const clean = String(nextCode || '').trim().toUpperCase()
      if (!SUPPORTED_CURRENCY_CODES.has(clean)) return
      sharedState = {
        ...sharedState,
        manualCurrency: clean === autoCurrency ? '' : clean,
      }
      notifyListeners()
    },
    [autoCurrency]
  )

  const resetToAutoCurrency = useCallback(() => {
    sharedState = {
      ...sharedState,
      manualCurrency: '',
    }
    notifyListeners()
    fetchEdgeLocaleAndFx({ force: true })
  }, [])

  // Order dropdown so the visitor's auto-detected local currency always sits right at the top
  const orderedCurrencies = [
    ...WORLD_CURRENCIES.filter((c) => c.code === autoCurrency),
    ...WORLD_CURRENCIES.filter((c) => c.code !== autoCurrency),
  ]

  return {
    currency,
    autoCurrency,
    isManualOverride,
    visitorGeo: autoGeo,
    locationLabel: formatVisitorLocationLabel(autoGeo),
    fxRates,
    orderedCurrencies,
    setManualCurrency,
    resetToAutoCurrency,
  }
}
