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
  { value: 'full', label: 'Full Payment' },
  { value: 'deposit', label: 'Deposit + Balance' },
  { value: 'milestone', label: 'Milestone Payments' },
  { value: 'installment', label: 'Installments' },
  { value: 'recurring', label: 'Recurring Retainer' },
  { value: 'manual_transfer', label: 'Manual Bank Transfer' },
  { value: 'manual_agreement', label: 'Manually Agreed Arrangement' },
  { value: 'external_link', label: 'External Payment Link' },
]

export const VALID_PAYMENT_ARRANGEMENTS = new Set(PAYMENT_ARRANGEMENTS.map((p) => p.value))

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

export function formatMinorMoney(amountMinor, currency = 'USD') {
  const cur = String(currency || 'USD').toUpperCase()
  const val = Number(amountMinor || 0) / 100
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: Number(amountMinor || 0) % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(val)
  } catch {
    return `${cur} ${val.toFixed(2)}`
  }
}

export function describeServicePrice(service) {
  if (!service) return 'Custom quote'
  if (service.priceVisible === false) return 'Contact for pricing'
  const cur = service.currency || 'USD'
  switch (service.pricingModel) {
    case 'fixed':
      return service.basePriceMinor > 0 ? formatMinorMoney(service.basePriceMinor, cur) : 'Fixed (TBD)'
    case 'starting_from':
      return service.minPriceMinor > 0
        ? `From ${formatMinorMoney(service.minPriceMinor, cur)}`
        : service.basePriceMinor > 0
          ? `From ${formatMinorMoney(service.basePriceMinor, cur)}`
          : 'Starting-from pricing'
    case 'hourly':
      return service.basePriceMinor > 0
        ? `${formatMinorMoney(service.basePriceMinor, cur)} / hr`
        : 'Hourly rate'
    case 'daily':
      return service.basePriceMinor > 0
        ? `${formatMinorMoney(service.basePriceMinor, cur)} / day`
        : 'Daily rate'
    case 'package':
      return service.minPriceMinor > 0 && service.maxPriceMinor > service.minPriceMinor
        ? `${formatMinorMoney(service.minPriceMinor, cur)} – ${formatMinorMoney(service.maxPriceMinor, cur)}`
        : service.basePriceMinor > 0
          ? `Packages from ${formatMinorMoney(service.basePriceMinor, cur)}`
          : 'Tiered packages'
    case 'recurring':
      return service.basePriceMinor > 0
        ? `${formatMinorMoney(service.basePriceMinor, cur)} / ${service.billingInterval || 'month'}`
        : 'Recurring retainer'
    case 'deposit':
      return service.basePriceMinor > 0
        ? `${formatMinorMoney(service.basePriceMinor, cur)} (deposit option)`
        : 'Deposit-based'
    case 'milestone':
      return service.basePriceMinor > 0
        ? `${formatMinorMoney(service.basePriceMinor, cur)} (milestones)`
        : 'Milestone-based'
    case 'manual_agreement':
      return 'Manually agreed pricing'
    case 'external_link':
      return service.basePriceMinor > 0
        ? formatMinorMoney(service.basePriceMinor, cur)
        : 'External checkout'
    case 'custom_quote':
    default:
      return service.minPriceMinor > 0 && service.maxPriceMinor > service.minPriceMinor
        ? `Est. ${formatMinorMoney(service.minPriceMinor, cur)} – ${formatMinorMoney(service.maxPriceMinor, cur)}`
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
  quantity = 1,
  discountMinor = 0,
}) {
  const qty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)))
  const baseUnitMinor = selectedPackage
    ? Number(selectedPackage.priceMinor || 0)
    : Number(service?.basePriceMinor || service?.minPriceMinor || 0)
  const subtotalMinor = baseUnitMinor * qty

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
      // priceMinor stores basis points * 100 or percent * 100 (e.g., 1500 = 15%)
      lineTotal = Math.round((subtotalMinor * unitMinor) / 10000)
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

  const cleanDiscount = Math.max(0, Math.min(subtotalMinor + addonTotalMinor, Math.floor(Number(discountMinor) || 0)))
  const taxableMinor = Math.max(0, subtotalMinor + addonTotalMinor - cleanDiscount)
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
    currency: selectedPackage?.currency || service?.currency || 'USD',
    subtotalMinor,
    addonTotalMinor,
    discountMinor: cleanDiscount,
    taxMinor,
    totalMinor,
    depositDueMinor,
    items: itemLines,
  }
}
