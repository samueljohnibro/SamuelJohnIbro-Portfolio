import {
  WORLD_CURRENCIES,
  WORLD_DEFAULT_FX_RATES,
  ZERO_DECIMAL_CURRENCIES,
} from './geoCurrency.js'
import { getServiceOptionTree, resolveActiveOptionNodes } from './serviceOptionTrees.js'

export { ZERO_DECIMAL_CURRENCIES }

export const SERVICE_JOURNEY_TYPES = [
  { value: 'direct_purchase', label: 'Direct Purchase' },
  { value: 'quote_request', label: 'Request Quotation' },
  { value: 'consultation', label: 'Book Consultation' },
  { value: 'enquiry', label: 'Custom Project Enquiry' },
  { value: 'external_link', label: 'External Checkout / Payment Link' },
]

export const VALID_JOURNEY_TYPES = new Set(SERVICE_JOURNEY_TYPES.map((j) => j.value))

export const PRICING_MODELS = [
  { value: 'fixed', label: 'Fixed Price' },
  { value: 'starting_from', label: 'Starting-From Price' },
  { value: 'hourly', label: 'Hourly Rate' },
  { value: 'daily', label: 'Daily Rate' },
  { value: 'package', label: 'Package Pricing' },
  { value: 'custom_quote', label: 'Custom Quotation' },
  { value: 'recurring', label: 'Recurring Subscription / Retainer' },
  { value: 'deposit', label: 'Deposit-Based Pricing' },
  { value: 'milestone', label: 'Milestone-Based Pricing' },
  { value: 'manual_agreement', label: 'Manually Agreed Price' },
  { value: 'external_link', label: 'External Checkout / Payment Link' },
]

export const VALID_PRICING_MODELS = new Set(PRICING_MODELS.map((p) => p.value))

export const PAYMENT_ARRANGEMENTS = [
  { value: 'full', label: 'Pay Full Amount Now' },
  { value: 'deposit', label: 'Pay Deposit Now, Balance Later' },
  { value: 'milestone', label: 'Pay Step-by-Step (Milestones)' },
  { value: 'installment', label: 'Installment Plan' },
  { value: 'recurring', label: 'Monthly Retainer' },
  { value: 'manual_transfer', label: 'Direct Bank / Wallet Transfer' },
  { value: 'manual_agreement', label: 'Invoice / Custom Arrangement' },
  { value: 'external_link', label: 'External Payment Link' },
]

export const VALID_PAYMENT_ARRANGEMENTS = new Set(PAYMENT_ARRANGEMENTS.map((p) => p.value))

export const SUPPORTED_CURRENCIES = WORLD_CURRENCIES

export const SUPPORTED_CURRENCY_CODES = new Set(SUPPORTED_CURRENCIES.map((c) => c.code))

/**
 * Fallback USD-base exchange rates used only when live FX API has not been cached yet.
 * Live rates for all supported world currencies are refreshed from open.er-api.com and cached in D1.
 */
export const DEFAULT_FX_RATES = WORLD_DEFAULT_FX_RATES

export const AVAILABILITY_STATUSES = [
  { value: 'available', label: 'Available' },
  { value: 'limited', label: 'Limited Availability' },
  { value: 'waitlist', label: 'Waitlist Only' },
  { value: 'unavailable', label: 'Currently Unavailable' },
]

export const VALID_AVAILABILITY_STATUSES = new Set(AVAILABILITY_STATUSES.map((a) => a.value))

export const ORDER_STATUSES = [
  'pending',
  'awaiting_quotation',
  'quotation_sent',
  'awaiting_payment',
  'payment_partially_received',
  'confirmed',
  'in_progress',
  'awaiting_customer_input',
  'in_review',
  'completed',
  'cancelled',
  'refunded',
]

export const VALID_ORDER_STATUSES = new Set(ORDER_STATUSES)

export const ORDER_STATUS_TRANSITIONS = {
  pending: new Set(['awaiting_quotation', 'awaiting_payment', 'confirmed', 'cancelled']),
  awaiting_quotation: new Set(['quotation_sent', 'cancelled']),
  quotation_sent: new Set(['awaiting_payment', 'confirmed', 'cancelled']),
  awaiting_payment: new Set(['payment_partially_received', 'confirmed', 'cancelled']),
  payment_partially_received: new Set(['confirmed', 'in_progress', 'cancelled', 'refunded']),
  confirmed: new Set(['in_progress', 'awaiting_customer_input', 'cancelled', 'refunded']),
  in_progress: new Set(['awaiting_customer_input', 'in_review', 'completed', 'cancelled', 'refunded']),
  awaiting_customer_input: new Set(['in_progress', 'in_review', 'cancelled']),
  in_review: new Set(['in_progress', 'completed', 'refunded']),
  completed: new Set(['refunded']),
  cancelled: new Set([]),
  refunded: new Set([]),
}

export function canTransitionOrderStatus(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true
  const allowed = ORDER_STATUS_TRANSITIONS[fromStatus]
  return Boolean(allowed && allowed.has(toStatus))
}

/**
 * Round a major-unit price to clean, human-friendly market numbers across all world currencies
 * (e.g. $45, £120, €350, ¥18,500, ₹9,500, ₦75,000, Rp 2,500,000) so dynamic pricing never shows awkward cents.
 */
export function roundToFriendlyMinorPrice(rawMinor, currency = 'USD') {
  const cur = String(currency || 'USD').toUpperCase()
  const rawMajor = Math.max(0, Number(rawMinor || 0) / 100)
  if (rawMajor <= 0) return 0

  let step
  if (cur === 'NGN') {
    if (rawMajor < 50000) step = 1000
    else if (rawMajor < 250000) step = 5000
    else if (rawMajor < 1000000) step = 10000
    else step = 25000
  } else if (cur === 'KES') {
    if (rawMajor < 10000) step = 500
    else if (rawMajor < 100000) step = 1000
    else step = 5000
  } else if (cur === 'IDR' || cur === 'VND') {
    if (rawMajor < 500000) step = 10000
    else if (rawMajor < 5000000) step = 50000
    else step = 100000
  } else if (
    ZERO_DECIMAL_CURRENCIES.has(cur) ||
    cur === 'ARS' ||
    cur === 'PKR' ||
    cur === 'LKR'
  ) {
    if (rawMajor < 5000) step = 100
    else if (rawMajor < 50000) step = 500
    else if (rawMajor < 250000) step = 1000
    else if (rawMajor < 1000000) step = 5000
    else step = 10000
  } else if (rawMajor >= 50000) {
    step = rawMajor >= 250000 ? 5000 : 1000
  } else if (rawMajor >= 10000) {
    step = 250
  } else if (rawMajor >= 2000) {
    step = 50
  } else if (rawMajor >= 500) {
    step = 25
  } else if (rawMajor >= 100) {
    step = 10
  } else if (rawMajor >= 15) {
    step = 5
  } else {
    step = 1
  }

  return Math.max(step, Math.round(rawMajor / step) * step) * 100
}

/**
 * Convert minor units between currencies using USD-based FX rates.
 */
export function convertMinorMoney(
  amountMinor,
  fromCurrency = 'USD',
  toCurrency = 'USD',
  fxRates = DEFAULT_FX_RATES,
  { friendlyRound = false } = {}
) {
  const from = String(fromCurrency || 'USD').toUpperCase()
  const to = String(toCurrency || 'USD').toUpperCase()
  const val = Number(amountMinor || 0)
  if (val <= 0 || from === to) return Math.max(0, Math.round(val))

  const rates = { ...DEFAULT_FX_RATES, ...(fxRates || {}) }
  const fromRate = Number(rates[from]) || 1
  const toRate = Number(rates[to]) || 1
  const converted = Math.round((val / fromRate) * toRate)
  return friendlyRound ? roundToFriendlyMinorPrice(converted, to) : converted
}

export function formatMinorMoney(amountMinor, currency = 'USD') {
  const cur = String(currency || 'USD').toUpperCase()
  const isZeroDecimal = ZERO_DECIMAL_CURRENCIES.has(cur)
  const val = isZeroDecimal
    ? Math.round(Number(amountMinor || 0) / 100)
    : Number(amountMinor || 0) / 100
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: isZeroDecimal || Number(amountMinor || 0) % 100 === 0 ? 0 : 2,
      maximumFractionDigits: isZeroDecimal ? 0 : 2,
    }).format(val)
  } catch {
    return `${cur} ${isZeroDecimal ? Math.round(val).toLocaleString('en-US') : val.toFixed(2)}`
  }
}

export function formatConvertedMoney(
  amountMinor,
  fromCurrency = 'USD',
  displayCurrency = 'USD',
  fxRates = DEFAULT_FX_RATES,
  { friendlyRound = true } = {}
) {
  const converted = convertMinorMoney(amountMinor, fromCurrency, displayCurrency, fxRates, {
    friendlyRound,
  })
  return formatMinorMoney(converted, displayCurrency)
}

export function describeServicePrice(service, displayCurrency = null, fxRates = DEFAULT_FX_RATES) {
  if (!service) return 'Custom quote'
  if (service.priceVisible === false) return 'Contact for pricing'
  const baseCur = service.currency || 'USD'
  const cur = displayCurrency ? String(displayCurrency).toUpperCase() : baseCur
  const fmt = (minor) =>
    cur === baseCur
      ? formatMinorMoney(minor, baseCur)
      : formatConvertedMoney(minor, baseCur, cur, fxRates, { friendlyRound: true })

  const activePackages = Array.isArray(service.packages) ? service.packages : []
  const pkgMin =
    activePackages.length > 0
      ? Math.min(...activePackages.map((p) => Number(p.priceMinor || 0)).filter((v) => v > 0))
      : 0
  const effectiveMin =
    Number(service.minPriceMinor || 0) > 0
      ? Number(service.minPriceMinor)
      : pkgMin > 0
        ? pkgMin
        : Number(service.basePriceMinor || 0)

  switch (service.pricingModel) {
    case 'fixed':
      return service.basePriceMinor > 0 ? fmt(service.basePriceMinor) : 'Fixed (TBD)'
    case 'starting_from':
      return effectiveMin > 0 ? `From ${fmt(effectiveMin)}` : 'Starting-from pricing'
    case 'hourly':
      return service.basePriceMinor > 0 ? `${fmt(service.basePriceMinor)} / hr` : 'Hourly rate'
    case 'daily':
      return service.basePriceMinor > 0 ? `${fmt(service.basePriceMinor)} / day` : 'Daily rate'
    case 'package':
      return effectiveMin > 0
        ? `Starts at ${fmt(effectiveMin)}`
        : service.basePriceMinor > 0
          ? `Starts at ${fmt(service.basePriceMinor)}`
          : 'Flexible options'
    case 'recurring':
      return service.basePriceMinor > 0
        ? `${fmt(service.basePriceMinor)} / ${service.billingInterval || 'month'}`
        : 'Monthly plan'
    case 'deposit':
      return service.basePriceMinor > 0
        ? `${fmt(service.basePriceMinor)} (deposit option)`
        : 'Deposit-based'
    case 'milestone':
      return service.basePriceMinor > 0
        ? `${fmt(service.basePriceMinor)} (milestones)`
        : 'Milestone-based'
    case 'manual_agreement':
      return 'Custom agreement'
    case 'external_link':
      return service.basePriceMinor > 0 ? fmt(service.basePriceMinor) : 'External checkout'
    case 'custom_quote':
    default:
      return service.minPriceMinor > 0 && service.maxPriceMinor > service.minPriceMinor
        ? `${fmt(service.minPriceMinor)} – ${fmt(service.maxPriceMinor)}`
        : 'Custom quotation'
  }
}

/**
 * Pure deterministic checkout price calculator in minor units.
 */
export function computeServiceOrderBreakdown({
  service,
  selectedPackage = null,
  selectedAddons = [],
  selectedOptions = null,
  quantity = 1,
  discountMinor = 0,
}) {
  const qty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)))
  const baseCur = selectedPackage?.currency || service?.currency || 'USD'
  const baseUnitMinor = selectedPackage
    ? Number(selectedPackage.priceMinor || 0)
    : Number(service?.basePriceMinor || service?.minPriceMinor || 0)
  const subtotalMinor = baseUnitMinor * qty

  let optionTotalMinor = 0
  let selectedOptionDetails = []
  let optionLineItems = []
  if (selectedOptions && typeof selectedOptions === 'object' && Object.keys(selectedOptions).length > 0) {
    const optionTree = getServiceOptionTree(service)
    const resolved = resolveActiveOptionNodes(optionTree, selectedOptions, subtotalMinor, baseCur)
    optionTotalMinor = resolved.optionTotalMinor
    selectedOptionDetails = resolved.selectedDetails
    optionLineItems = resolved.optionLineItems
  }

  let addonTotalMinor = 0
  const itemLines = [
    {
      itemType: selectedPackage ? 'package' : 'service',
      sourceId: selectedPackage ? selectedPackage.id : service?.id || '',
      title: selectedPackage
        ? `${service?.title || 'Service'} — ${selectedPackage.name}`
        : service?.title || 'Service',
      description: selectedPackage?.description || service?.shortDescription || '',
      quantity: qty,
      unitPriceMinor: baseUnitMinor,
      lineTotalMinor: subtotalMinor,
    },
    ...optionLineItems,
  ]

  for (const entry of selectedAddons) {
    const addon = entry?.addon || entry
    if (!addon) continue
    const addonQty = addon.allowQuantity
      ? Math.max(1, Math.min(addon.maxQuantity || 10, Math.floor(Number(entry.quantity) || 1)))
      : 1
    let unitMinor = Number(addon.priceMinor || 0)
    let lineTotal = unitMinor * addonQty
    if (addon.pricingModel === 'percentage') {
      // priceMinor stores basis points (e.g., 1500 = 15%)
      lineTotal = Math.round(((subtotalMinor + optionTotalMinor) * unitMinor) / 10000)
      unitMinor = lineTotal
    }
    addonTotalMinor += lineTotal
    itemLines.push({
      itemType: 'addon',
      sourceId: addon.id,
      title: addon.name,
      description: addon.description || '',
      quantity: addonQty,
      unitPriceMinor: unitMinor,
      lineTotalMinor: lineTotal,
    })
  }

  const grossBeforeDiscount = Math.max(0, subtotalMinor + optionTotalMinor + addonTotalMinor)
  const cleanDiscount = Math.max(
    0,
    Math.min(grossBeforeDiscount, Math.floor(Number(discountMinor) || 0))
  )
  const taxableMinor = Math.max(0, grossBeforeDiscount - cleanDiscount)
  const taxBps = Math.max(0, Number(service?.taxRateBps || 0))
  const taxMinor = taxBps > 0 ? Math.round((taxableMinor * taxBps) / 10000) : 0
  const totalMinor = taxableMinor + taxMinor

  let depositDueMinor = totalMinor
  if (service?.depositType === 'fixed' && Number(service.depositValue || 0) > 0) {
    depositDueMinor = Math.min(totalMinor, Number(service.depositValue))
  } else if (service?.depositType === 'percent' && Number(service.depositValue || 0) > 0) {
    depositDueMinor = Math.min(
      totalMinor,
      Math.round((totalMinor * Math.min(100, Number(service.depositValue))) / 100)
    )
  }

  return {
    currency: baseCur,
    subtotalMinor,
    optionTotalMinor,
    addonTotalMinor,
    discountMinor: cleanDiscount,
    taxMinor,
    totalMinor,
    depositDueMinor,
    items: itemLines,
    selectedOptionDetails,
  }
}
