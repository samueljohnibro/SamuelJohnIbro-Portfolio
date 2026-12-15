import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  buildDefaultOptionSelections,
  getServiceOptionTree,
  resolveActiveOptionNodes,
} from '../data/serviceOptionTrees.js'
import {
  DEFAULT_FX_RATES,
  SUPPORTED_CURRENCIES,
  computeServiceOrderBreakdown,
  convertMinorMoney,
  formatMinorMoney,
} from '../data/servicesMeta.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { ServiceOptionTreePicker } from './ServiceOptionTreePicker.jsx'

const PAYMENT_METHOD_CARDS = [
  {
    id: 'card_wallet',
    icon: '💳',
    title: 'Card / Apple Pay / Google Pay',
    subtitle: 'Visa, Mastercard, Verve, Amex, Apple Pay & Google Pay',
    kind: 'online_card',
  },
  {
    id: 'manual_bank',
    icon: '🏦',
    title: 'Bank Transfer / Wire / Wise',
    subtitle: 'Local NGN bank transfer, USD/GBP/EUR wire, Wise or Payoneer',
    kind: 'direct',
  },
  {
    id: 'mobile_money',
    icon: '📱',
    title: 'Mobile Money & Wallets',
    subtitle: 'OPay, PalmPay, Moniepoint, M-Pesa, MTN MoMo, Cash App, Zelle',
    kind: 'hybrid_mobile',
  },
  {
    id: 'paypal_group',
    icon: '🅿️',
    title: 'PayPal / Venmo / Pay Later',
    subtitle: 'Pay with PayPal balance, Venmo, Pay Later, or PayPal.me',
    kind: 'hybrid_paypal',
  },
  {
    id: 'crypto_group',
    icon: '🪙',
    title: 'Cryptocurrency / Stablecoins',
    subtitle: 'USDT (TRC20), USDC, Bitcoin (BTC), Ethereum (ETH), Solana',
    kind: 'hybrid_crypto',
  },
  {
    id: 'manual_agreement',
    icon: '📄',
    title: 'Invoice / Pay Later / Custom',
    subtitle: 'Reserve now & get an official invoice or flexible payment plan',
    kind: 'direct',
  },
]

function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false)
  if (!value) return null
  const handleCopy = () => {
    navigator.clipboard?.writeText(String(value)).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }
  return (
    <div className="checkout-copy-row">
      <div className="checkout-copy-info">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <button type="button" className="checkout-copy-btn" onClick={handleCopy}>
        {copied ? 'Copied ✓' : 'Copy'}
      </button>
    </div>
  )
}

export function ServiceCheckoutModal({
  service,
  initialMode = 'order', // 'order' | 'quote' | 'call'
  startAtDetails = false,
  initialPackageId = '',
  initialOptions = null,
  initialAddons = null,
  displayCurrency = 'USD',
  onChangeCurrency,
  fxRates = DEFAULT_FX_RATES,
  onClose,
  onNavigate,
}) {
  const modalRef = useRef(null)
  const closeBtnRef = useRef(null)
  const receiptInputRef = useRef(null)

  useModalFocusTrap({
    isOpen: Boolean(service),
    containerRef: modalRef,
    initialFocusRef: closeBtnRef,
    onClose,
  })

  const packages = useMemo(() => service?.packages || [], [service])
  const addons = useMemo(() => service?.addons || [], [service])
  const optionTree = getServiceOptionTree(service)
  const isCustomGeneralQuote = !service?.id

  const [mode, setMode] = useState(() => (isCustomGeneralQuote ? 'quote' : initialMode))
  const [step, setStep] = useState(() =>
    !isCustomGeneralQuote && initialMode === 'order' && startAtDetails ? 2 : 1
  ) // 1 = Option, 2 = Details, 3 = Payment, 4 = Done / Instructions
  const [showFullDetails, setShowFullDetails] = useState(false)

  const [selectedPackageId, setSelectedPackageId] = useState(
    () =>
      initialPackageId ||
      packages.find((p) => p.isRecommended)?.id ||
      packages[0]?.id ||
      ''
  )
  const [selectedOptions, setSelectedOptions] = useState(() =>
    initialOptions && typeof initialOptions === 'object'
      ? { ...buildDefaultOptionSelections(optionTree), ...initialOptions }
      : buildDefaultOptionSelections(optionTree)
  )
  const [selectedAddons, setSelectedAddons] = useState(() =>
    initialAddons && typeof initialAddons === 'object' ? { ...initialAddons } : {}
  )
  const [quantity, setQuantity] = useState(1)
  const [paymentArrangement, setPaymentArrangement] = useState(() =>
    service?.depositType && service.depositType !== 'none' ? 'deposit' : 'full'
  )
  const [selectedMethodCard, setSelectedMethodCard] = useState('manual_bank')
  const [selectedOnlineGateway, setSelectedOnlineGateway] = useState('')
  const [providersData, setProvidersData] = useState({ providers: {}, directProfiles: {} })

  // Customer info
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [company, setCompany] = useState('')
  const [customerNotes, setCustomerNotes] = useState('')
  const [budgetRange, setBudgetRange] = useState('')
  const [preferredTimeline, setPreferredTimeline] = useState('')
  const [consentAccepted, setConsentAccepted] = useState(true)

  // Consultation booking
  const [consultDate, setConsultDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    // Skip weekend by default
    if (d.getDay() === 0) d.setDate(d.getDate() + 1)
    if (d.getDay() === 6) d.setDate(d.getDate() + 2)
    return d.toISOString().slice(0, 10)
  })
  const [availSlots, setAvailSlots] = useState([])
  const [availLoading, setAvailLoading] = useState(false)
  const [selectedSlotTime, setSelectedSlotTime] = useState('')

  // Submission & Order result
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [createdOrder, setCreatedOrder] = useState(null)
  const [createdPayment, setCreatedPayment] = useState(null)

  // Post-order payment proof submission
  const [proofRef, setProofRef] = useState('')
  const [proofNote, setProofNote] = useState('')
  const [proofFile, setProofFile] = useState(null) // { name, type, base64 }
  const [proofBusy, setProofBusy] = useState(false)
  const [proofSubmitted, setProofSubmitted] = useState(false)

  const baseCur = service?.currency || 'USD'
  const activeCur = String(displayCurrency || baseCur).toUpperCase()

  const toDisplayMinor = (minor, fromCur = baseCur) =>
    fromCur === activeCur
      ? Number(minor || 0)
      : convertMinorMoney(minor, fromCur, activeCur, fxRates, { friendlyRound: true })

  // Load live payment providers & direct payout profiles + record learning signal
  useEffect(() => {
    let active = true
    fetch('/api/payments/providers', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return
        const providers = data.providers || {}
        setProvidersData({
          providers,
          directProfiles: data.directProfiles || {},
        })
        // Auto-select best instant card gateway if configured
        const activeCardGateways = ['paystack', 'stripe', 'flutterwave'].filter(
          (g) => providers[g]?.configured
        )
        if (activeCardGateways.length > 0) {
          setSelectedMethodCard('card_wallet')
          const preferred =
            activeCur === 'NGN' && providers.paystack?.configured
              ? 'paystack'
              : providers.stripe?.configured
                ? 'stripe'
                : activeCardGateways[0]
          setSelectedOnlineGateway(preferred)
        }
      })
      .catch(() => {})

    if (service?.id) {
      fetch('/api/services/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: service.id, signalType: 'configurator_open' }),
      }).catch(() => {})
    }

    return () => {
      active = false
    }
  }, [service?.id, activeCur])

  // Load consultation slots when in Call mode
  useEffect(() => {
    if (mode !== 'call' || !service?.slug || !consultDate) return undefined
    let active = true
    Promise.resolve().then(() => {
      if (active) setAvailLoading(true)
    })
    fetch(
      `/api/services/${encodeURIComponent(service.slug)}/availability?date=${encodeURIComponent(consultDate)}`,
      { cache: 'no-store' }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!active) return
        setAvailSlots(res?.slots || [])
        setSelectedSlotTime((res?.slots || [])[0]?.startTime || '')
      })
      .catch(() => {
        if (active) setAvailSlots([])
      })
      .finally(() => {
        if (active) setAvailLoading(false)
      })
    return () => {
      active = false
    }
  }, [mode, service?.slug, consultDate])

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

  const baseUnitForOptions = selectedPackage
    ? Number(selectedPackage.priceMinor || 0) * Math.max(1, quantity)
    : Number(service?.basePriceMinor || service?.minPriceMinor || 0) * Math.max(1, quantity)

  const resolvedOptionTree = resolveActiveOptionNodes(
    optionTree,
    selectedOptions,
    baseUnitForOptions,
    baseCur
  )

  const displayBreakdown = (() => {
    if (!service) {
      return {
        currency: activeCur,
        subtotalMinor: 0,
        optionTotalMinor: 0,
        addonTotalMinor: 0,
        taxMinor: 0,
        totalMinor: 0,
        depositDueMinor: 0,
      }
    }
    const chosen = compatibleAddons
      .filter((a) => a.isRequired || selectedAddons[a.id])
      .map((a) => ({ addon: a, quantity: Number(selectedAddons[a.id]?.quantity || 1) }))
    const raw = computeServiceOrderBreakdown({
      service,
      selectedPackage,
      selectedAddons: chosen,
      selectedOptions,
      quantity,
    })
    if (raw.currency === activeCur) return raw

    const cvtSigned = (m) => {
      const val = Number(m || 0)
      if (val === 0) return 0
      const sign = val < 0 ? -1 : 1
      return (
        sign *
        convertMinorMoney(Math.abs(val), raw.currency, activeCur, fxRates, {
          friendlyRound: true,
        })
      )
    }
    const subtotalMinor = cvtSigned(raw.subtotalMinor)
    const optionTotalMinor = cvtSigned(raw.optionTotalMinor)
    const addonTotalMinor = cvtSigned(raw.addonTotalMinor)
    const taxMinor = raw.taxMinor > 0 ? cvtSigned(raw.taxMinor) : 0
    const totalMinor = Math.max(0, subtotalMinor + optionTotalMinor + addonTotalMinor + taxMinor)
    const depositDueMinor =
      service.depositType === 'percent' && Number(service.depositValue || 0) > 0
        ? Math.round((totalMinor * Math.min(100, Number(service.depositValue))) / 100)
        : service.depositType === 'fixed' && Number(service.depositValue || 0) > 0
          ? Math.min(totalMinor, cvtSigned(service.depositValue))
          : totalMinor

    return {
      currency: activeCur,
      subtotalMinor,
      optionTotalMinor,
      addonTotalMinor,
      taxMinor,
      totalMinor,
      depositDueMinor,
    }
  })()

  const amountDueTodayMinor =
    paymentArrangement === 'deposit' && displayBreakdown.depositDueMinor > 0
      ? displayBreakdown.depositDueMinor
      : displayBreakdown.totalMinor

  const activeCardGateways = ['stripe', 'paystack', 'flutterwave'].filter(
    (k) => providersData.providers?.[k]?.configured
  )

  const resolvedProviderKey = (() => {
    const p = providersData.providers || {}
    if (selectedMethodCard === 'card_wallet') {
      if (selectedOnlineGateway && p[selectedOnlineGateway]?.configured) {
        return selectedOnlineGateway
      }
      if (['NGN', 'GHS', 'KES', 'ZAR', 'XOF'].includes(activeCur) && p.paystack?.configured) {
        return 'paystack'
      }
      if (
        ['NGN', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF', 'EGP', 'ZMW'].includes(activeCur) &&
        p.flutterwave?.configured
      ) {
        return 'flutterwave'
      }
      if (p.stripe?.configured) return 'stripe'
      if (p.flutterwave?.configured) return 'flutterwave'
      if (p.paystack?.configured) return 'paystack'
      return ''
    }
    if (selectedMethodCard === 'mobile_money') {
      if (
        p.flutterwave?.configured &&
        ['NGN', 'KES', 'GHS', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF', 'ZMW'].includes(activeCur)
      ) {
        return 'flutterwave'
      }
      if (p.paystack?.configured && ['NGN', 'GHS', 'KES', 'ZAR', 'XOF'].includes(activeCur)) {
        return 'paystack'
      }
      return 'mobile_money'
    }
    if (selectedMethodCard === 'paypal_group') {
      return p.paypal?.configured ? 'paypal' : 'paypal_direct'
    }
    if (selectedMethodCard === 'crypto_group') {
      if (p.coinbase_commerce?.configured) return 'coinbase_commerce'
      if (p.nowpayments?.configured) return 'nowpayments'
      return 'crypto_direct'
    }
    if (selectedMethodCard === 'manual_bank') return 'manual_bank'
    return 'manual_agreement'
  })()

  const isInstantRedirectProvider = [
    'stripe',
    'paystack',
    'flutterwave',
    'paypal',
    'coinbase_commerce',
    'nowpayments',
  ].includes(resolvedProviderKey)

  const handleSelectOption = (groupId, choiceId, isMulti) => {
    setSelectedOptions((prev) => {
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
    setSelectedAddons((prev) => {
      const next = { ...prev }
      if (next[addon.id]) delete next[addon.id]
      else next[addon.id] = { quantity: 1 }
      return next
    })
  }

  const handleContinueToStep2 = () => {
    setFeedback(null)
    setStep(2)
  }

  const handleContinueToStep3 = (e) => {
    e.preventDefault()
    setFeedback(null)
    if (customerName.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Please type your full name so we know who to contact.' })
      return
    }
    if (!customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter a valid email address for your receipt.' })
      return
    }
    if (!consentAccepted) {
      setFeedback({ type: 'error', text: 'Please tick the box to confirm your chosen option.' })
      return
    }
    setStep(3)
  }

  const handlePlaceOrderAndPay = async () => {
    setFeedback(null)
    if (!resolvedProviderKey) {
      setFeedback({
        type: 'info',
        text: 'Instant online card checkout is still being activated. Please pick Bank Transfer, Mobile Money, PayPal, Crypto, or Invoice right below to complete your order now!',
      })
      return
    }

    setSubmitting(true)
    try {
      const addonIds = compatibleAddons
        .filter((a) => a.isRequired || selectedAddons[a.id])
        .map((a) => ({
          id: a.id,
          quantity: Number(selectedAddons[a.id]?.quantity || 1),
        }))

      const orderRes = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service.id,
          packageId: selectedPackage?.id || '',
          addons: addonIds,
          selectedOptions,
          quantity,
          displayCurrency: activeCur,
          paymentArrangement,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          customerCompany: company.trim(),
          customerNotes: customerNotes.trim(),
          consentAccepted: true,
        }),
      })
      const orderPayload = await orderRes.json().catch(() => ({}))
      if (!orderRes.ok) {
        throw new Error(orderPayload.error || 'Could not create your order. Please try again.')
      }

      const order = orderPayload.order
      setCreatedOrder(order)

      if (order?.totalMinor > 0) {
        const payRes = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderReference: order.orderReference,
            trackingToken: order.trackingToken,
            provider: resolvedProviderKey,
          }),
        })
        const payData = await payRes.json().catch(() => ({}))
        if (payRes.ok && payData?.payment?.checkoutUrl) {
          window.location.assign(payData.payment.checkoutUrl)
          return
        }
        if (payRes.ok && payData?.payment) {
          setCreatedPayment(payData.payment)
        } else if (!payRes.ok) {
          setFeedback({
            type: 'info',
            text: `Order ${order.orderReference} is saved! ${payData.error || 'Use the direct transfer or invoice options below.'}`,
          })
        }
      }

      setStep(4)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleReceiptFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) {
      setProofFile(null)
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Receipt file must be 4 MB or smaller.' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setProofFile({
        name: file.name,
        type: file.type || 'image/png',
        base64: String(reader.result || ''),
      })
    }
    reader.readAsDataURL(file)
  }

  const handleSubmitProof = async (e) => {
    e.preventDefault()
    if (!createdOrder?.trackingToken) return
    if (!proofRef.trim() && !proofFile) {
      setFeedback({
        type: 'error',
        text: 'Please enter your transfer reference / transaction hash or attach a receipt screenshot.',
      })
      return
    }
    setProofBusy(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/payments/submit-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackingToken: createdOrder.trackingToken,
          paymentId: createdPayment?.id || '',
          transferReference: proofRef.trim(),
          senderNote: proofNote.trim(),
          receiptBase64: proofFile?.base64 || '',
          receiptFilename: proofFile?.name || '',
          receiptMimeType: proofFile?.type || '',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not submit payment proof.')
      setProofSubmitted(true)
      setFeedback({
        type: 'success',
        text: 'Payment proof received! Samuel will verify your payment and confirm your order shortly.',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setProofBusy(false)
    }
  }

  const handleSubmitQuote = async (e) => {
    e.preventDefault()
    setFeedback(null)
    if (customerName.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Please enter your full name.' })
      return
    }
    if (!customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter a valid email address.' })
      return
    }
    if (customerNotes.trim().length < 15) {
      setFeedback({
        type: 'error',
        text: 'Please tell us briefly what you want built or fixed (at least 15 characters).',
      })
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch('/api/services/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enquiryType: 'quote',
          serviceId: service?.id || '',
          packageId: selectedPackage?.id || '',
          addonIds: Object.keys(selectedAddons),
          selectedOptions,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          company: company.trim(),
          projectDescription: customerNotes.trim(),
          budgetRange: budgetRange.trim(),
          preferredTimeline: preferredTimeline.trim(),
          consentAccepted: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send quote request.')
      setFeedback({
        type: 'success',
        text: `Got it! Your request code is ${data.enquiry?.referenceCode}. Samuel will reply to ${customerEmail.trim()} soon.`,
      })
      setCustomerNotes('')
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleBookCall = async (e) => {
    e.preventDefault()
    setFeedback(null)
    if (!consultDate || !selectedSlotTime) {
      setFeedback({ type: 'error', text: 'Please pick a day and an available time slot.' })
      return
    }
    if (customerName.trim().length < 2 || !customerEmail.trim().includes('@')) {
      setFeedback({ type: 'error', text: 'Please enter your name and valid email.' })
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch('/api/services/consultations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service?.id || '',
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          scheduledDate: consultDate,
          startTime: selectedSlotTime,
          topic: service?.title || 'Service Consultation',
          notes: customerNotes.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not book this time slot.')
      setFeedback({
        type: 'success',
        text: `Call booked (${data.consultation?.referenceCode}) for ${data.consultation?.scheduledDate} at ${data.consultation?.startTime} (${data.consultation?.timezone}).`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  if (!service) return null

  const directProfiles = createdPayment?.directProfiles || providersData.directProfiles || {}
  const bankP = directProfiles.bankTransfer || {}
  const mobileP = directProfiles.mobileMoney || {}
  const cryptoP = directProfiles.cryptoDirect || {}
  const paypalP = directProfiles.paypalDirect || {}
  const invoiceP = directProfiles.invoiceAgreement || {}

  const modalNode = (
    <div
      className="service-checkout-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        ref={modalRef}
        className="service-checkout-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-modal-title"
        tabIndex={-1}
      >
        {/* Modal Header */}
        <header className="checkout-modal-head">
          <div className="checkout-modal-title-group">
            <span className="service-category-pill">
              {service.categoryName || 'CUSTOM SERVICE REQUEST'}
            </span>
            <h2 id="checkout-modal-title">{service.title || 'Request a Custom Service'}</h2>
          </div>

          <div className="checkout-head-controls">
            {onChangeCurrency && (
              <label className="checkout-currency-inline">
                <span className="sr-only">Display currency</span>
                <select
                  className="checkout-currency-select"
                  value={activeCur}
                  onChange={(e) => onChangeCurrency(e.target.value)}
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label} — {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              className="checkout-close-btn"
              onClick={onClose}
              aria-label="Close service modal"
            >
              ✕
            </button>
          </div>
        </header>

        {/* Simple Mode Switcher (Hidden once order is completed on Step 4) */}
        {!isCustomGeneralQuote && step < 4 && (
          <div className="checkout-mode-bar" role="tablist" aria-label="How would you like to proceed?">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'order'}
              className={`checkout-mode-tab${mode === 'order' ? ' is-active' : ''}`}
              onClick={() => {
                setMode('order')
                setFeedback(null)
              }}
            >
              🛒 Choose &amp; Pay Now
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'quote'}
              className={`checkout-mode-tab${mode === 'quote' ? ' is-active' : ''}`}
              onClick={() => {
                setMode('quote')
                setFeedback(null)
              }}
            >
              💬 Ask for a Free Quote
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'call'}
              className={`checkout-mode-tab${mode === 'call' ? ' is-active' : ''}`}
              onClick={() => {
                setMode('call')
                setFeedback(null)
              }}
            >
              📅 Book a Quick Call
            </button>
          </div>
        )}

        {/* Friendly 3-Step Indicator for Direct Order */}
        {mode === 'order' && !isCustomGeneralQuote && (
          <ol className="checkout-stepper" aria-label="Checkout progress">
            {[
              { n: 1, label: '1. Pick Option' },
              { n: 2, label: '2. Your Info' },
              { n: 3, label: '3. Choose Payment' },
              { n: 4, label: '4. Done' },
            ].map((s) => (
              <li
                key={s.n}
                className={`checkout-step-item${step === s.n ? ' is-current' : ''}${step > s.n ? ' is-done' : ''}`}
              >
                <button
                  type="button"
                  disabled={step === 4 || s.n > step}
                  onClick={() => {
                    if (s.n < step && step < 4) {
                      setStep(s.n)
                      setFeedback(null)
                    }
                  }}
                >
                  {step > s.n ? '✓ ' : ''}
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        )}

        <div className="checkout-modal-body">
          {feedback && (
            <div
              className={`commerce-alert commerce-alert-${feedback.type}`}
              role="status"
              style={{ marginBottom: 14 }}
            >
              {feedback.text}
            </div>
          )}

          {/* ================= MODE: ORDER — STEP 1 (PICK OPTION) ================= */}
          {mode === 'order' && step === 1 && (
            <div className="checkout-step-pane">
              <div className="checkout-plain-intro">
                <p>{service.plainEnglishSummary || service.shortDescription || service.tagline}</p>
                {(service.deliverables?.length > 0 || service.faqs?.length > 0) && (
                  <button
                    type="button"
                    className="checkout-details-toggle"
                    onClick={() => setShowFullDetails((v) => !v)}
                  >
                    {showFullDetails ? 'Hide details ▲' : 'What is included & FAQs ▼'}
                  </button>
                )}
                {showFullDetails && (
                  <div className="checkout-details-box">
                    {service.deliverables?.length > 0 && (
                      <>
                        <strong>What you receive:</strong>
                        <ul>
                          {service.deliverables.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    {service.faqs?.length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        {service.faqs.map((faq, i) => (
                          <p key={i} style={{ marginTop: 6 }}>
                            <strong style={{ color: '#f5f5f5' }}>{faq.question}</strong> — {faq.answer}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {packages.length > 0 && (
                <div>
                  <h3 className="checkout-subhead">Tap the option that fits you best:</h3>
                  <div className="checkout-packages-grid">
                    {packages.map((pkg) => {
                      const isSel = selectedPackage?.id === pkg.id
                      const pkgDisplayPrice = toDisplayMinor(pkg.priceMinor, pkg.currency || baseCur)
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          className={`checkout-pkg-card${isSel ? ' is-selected' : ''}`}
                          onClick={() => setSelectedPackageId(pkg.id)}
                        >
                          <div className="checkout-pkg-top">
                            <span className="checkout-pkg-radio" aria-hidden="true">
                              {isSel ? '●' : '○'}
                            </span>
                            <div className="checkout-pkg-name-wrap">
                              <strong>{pkg.name}</strong>
                              {pkg.isRecommended && (
                                <span className="checkout-popular-badge">Most Popular</span>
                              )}
                            </div>
                            <span className="checkout-pkg-price">
                              {formatMinorMoney(pkgDisplayPrice, activeCur)}
                            </span>
                          </div>
                          {pkg.description && (
                            <p className="checkout-pkg-desc">{pkg.description}</p>
                          )}
                          {Array.isArray(pkg.features) && pkg.features.length > 0 && (
                            <ul className="checkout-pkg-features">
                              {pkg.features.slice(0, 4).map((f, idx) => (
                                <li key={idx}>✓ {f}</li>
                              ))}
                            </ul>
                          )}
                          {pkg.deliveryTimeLabel && (
                            <span className="checkout-pkg-delivery">
                              ⏱ Ready in: {pkg.deliveryTimeLabel}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {(service.pricingModel === 'hourly' || service.pricingModel === 'daily') && (
                <div className="commerce-field" style={{ marginTop: 12 }}>
                  <label htmlFor="modal-qty">
                    How many {service.pricingModel === 'hourly' ? 'hours' : 'days'}?
                  </label>
                  <input
                    id="modal-qty"
                    type="number"
                    min="1"
                    max="100"
                    className="commerce-input"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              )}

              {resolvedOptionTree.activeGroups.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <h3 className="checkout-subhead">Customize the exact details you want:</h3>
                  <ServiceOptionTreePicker
                    activeGroups={resolvedOptionTree.activeGroups}
                    baseCurrency={baseCur}
                    displayCurrency={activeCur}
                    fxRates={fxRates}
                    onSelectChoice={handleSelectOption}
                  />
                </div>
              )}

              {compatibleAddons.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <h3 className="checkout-subhead">Optional extras (tap any you want):</h3>
                  {compatibleAddons.map((addon) => {
                    const checked = addon.isRequired || Boolean(selectedAddons[addon.id])
                    const addonDisplayPrice =
                      addon.pricingModel === 'percentage'
                        ? `+${(addon.priceMinor / 100).toFixed(0)}%`
                        : `+${formatMinorMoney(
                            toDisplayMinor(addon.priceMinor, addon.currency || baseCur),
                            activeCur
                          )}`
                    return (
                      <label key={addon.id} className={`checkout-addon-row${checked ? ' is-checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={addon.isRequired}
                          onChange={() => handleToggleAddon(addon)}
                        />
                        <span className="checkout-addon-copy">
                          <strong>{addon.name}</strong>
                          {addon.description && <small>{addon.description}</small>}
                        </span>
                        <span className="checkout-addon-price">{addonDisplayPrice}</span>
                      </label>
                    )
                  })}
                </div>
              )}

              <div className="checkout-sticky-footer">
                <div className="checkout-footer-total">
                  <span>Estimated Total ({activeCur})</span>
                  <strong>{formatMinorMoney(displayBreakdown.totalMinor, activeCur)}</strong>
                </div>
                <button
                  type="button"
                  className="primary-button checkout-big-cta"
                  onClick={handleContinueToStep2}
                >
                  Next: Your Details →
                </button>
              </div>
            </div>
          )}

          {/* ================= MODE: ORDER — STEP 2 (YOUR INFO) ================= */}
          {mode === 'order' && step === 2 && (
            <form className="commerce-form" onSubmit={handleContinueToStep3} noValidate>
              <div className="checkout-selection-recap">
                <div className="checkout-selection-recap-copy">
                  <strong>
                    {selectedPackage ? `${selectedPackage.name} · ` : ''}
                    {formatMinorMoney(displayBreakdown.totalMinor, activeCur)}
                  </strong>
                  {resolvedOptionTree.summaryText && (
                    <span>{resolvedOptionTree.summaryText}</span>
                  )}
                </div>
                <button
                  type="button"
                  className="checkout-details-toggle"
                  style={{ marginTop: 0 }}
                  onClick={() => {
                    setStep(1)
                    setFeedback(null)
                  }}
                >
                  Change options
                </button>
              </div>

              <p className="checkout-helper-note">
                Just tell us where to send your confirmation and updates. Takes 30 seconds.
              </p>

              <div className="commerce-row-2">
                <div className="commerce-field">
                  <label htmlFor="m-name">Your Full Name *</label>
                  <input
                    id="m-name"
                    required
                    className="commerce-input"
                    placeholder="e.g. Chidi Okafor"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div className="commerce-field">
                  <label htmlFor="m-email">Your Email Address *</label>
                  <input
                    id="m-email"
                    type="email"
                    required
                    className="commerce-input"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="commerce-row-2">
                <div className="commerce-field">
                  <label htmlFor="m-phone">Phone / WhatsApp (Optional)</label>
                  <input
                    id="m-phone"
                    type="tel"
                    className="commerce-input"
                    placeholder="+234 ... or +1 ..."
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
                <div className="commerce-field">
                  <label htmlFor="m-company">Business / Brand Name (Optional)</label>
                  <input
                    id="m-company"
                    className="commerce-input"
                    placeholder="Optional"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                  />
                </div>
              </div>

              <div className="commerce-field">
                <label htmlFor="m-notes">Tell me briefly what you want (Optional)</label>
                <textarea
                  id="m-notes"
                  className="commerce-textarea"
                  rows={2}
                  placeholder="A few words about your project, links, or deadline..."
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                />
              </div>

              <div>
                <h3 className="checkout-subhead">How would you like to split payment?</h3>
                <div className="checkout-split-grid">
                  <button
                    type="button"
                    className={`checkout-split-card${paymentArrangement === 'full' ? ' is-selected' : ''}`}
                    onClick={() => setPaymentArrangement('full')}
                  >
                    <strong>Pay Full Amount Now</strong>
                    <span>{formatMinorMoney(displayBreakdown.totalMinor, activeCur)} today</span>
                  </button>

                  {service.depositType !== 'none' &&
                    displayBreakdown.depositDueMinor < displayBreakdown.totalMinor && (
                      <button
                        type="button"
                        className={`checkout-split-card${paymentArrangement === 'deposit' ? ' is-selected' : ''}`}
                        onClick={() => setPaymentArrangement('deposit')}
                      >
                        <strong>Start with {service.depositValue || 50}% Deposit</strong>
                        <span>
                          {formatMinorMoney(displayBreakdown.depositDueMinor, activeCur)} now · rest on delivery
                        </span>
                      </button>
                    )}

                  <button
                    type="button"
                    className={`checkout-split-card${paymentArrangement === 'milestone' ? ' is-selected' : ''}`}
                    onClick={() => setPaymentArrangement('milestone')}
                  >
                    <strong>Pay in Stages / Invoice</strong>
                    <span>Flexible milestones or company invoice</span>
                  </button>
                </div>
              </div>

              <label className="checkout-consent-row">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                />
                <span>
                  I confirm my chosen option ({selectedPackage?.name || service.title}) and total of{' '}
                  <strong>{formatMinorMoney(displayBreakdown.totalMinor, activeCur)}</strong>.
                </span>
              </label>

              <div className="checkout-sticky-footer">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setStep(1)
                    setFeedback(null)
                  }}
                >
                  ← Back
                </button>
                <button type="submit" className="primary-button checkout-big-cta">
                  Next: Choose How to Pay →
                </button>
              </div>
            </form>
          )}

          {/* ================= MODE: ORDER — STEP 3 (CHOOSE PAYMENT) ================= */}
          {mode === 'order' && step === 3 && (
            <div className="checkout-step-pane">
              <div className="commerce-summary-box" style={{ marginBottom: 16 }}>
                <div className="commerce-summary-line">
                  <span>
                    {service.title}
                    {selectedPackage ? ` — ${selectedPackage.name}` : ''}
                  </span>
                  <span>{formatMinorMoney(displayBreakdown.subtotalMinor, activeCur)}</span>
                </div>
                {resolvedOptionTree.selectedDetails.length > 0 && (
                  <div className="commerce-summary-line">
                    <span>
                      Tailored Options ({resolvedOptionTree.summaryText})
                    </span>
                    <span>
                      {displayBreakdown.optionTotalMinor === 0
                        ? 'Included'
                        : `${displayBreakdown.optionTotalMinor < 0 ? '-' : '+'}${formatMinorMoney(
                            Math.abs(displayBreakdown.optionTotalMinor),
                            activeCur
                          )}`}
                    </span>
                  </div>
                )}
                {displayBreakdown.addonTotalMinor > 0 && (
                  <div className="commerce-summary-line">
                    <span>Selected Extras</span>
                    <span>{formatMinorMoney(displayBreakdown.addonTotalMinor, activeCur)}</span>
                  </div>
                )}
                <div className="commerce-summary-line commerce-summary-total">
                  <span>
                    {paymentArrangement === 'deposit' ? 'Deposit Due Today' : 'Total Due Today'}
                  </span>
                  <span>{formatMinorMoney(amountDueTodayMinor, activeCur)}</span>
                </div>
              </div>

              <h3 className="checkout-subhead">
                Pick whichever way is easiest for you to pay:
              </h3>

              <div className="checkout-methods-grid">
                {PAYMENT_METHOD_CARDS.map((card) => {
                  const isSelected = selectedMethodCard === card.id
                  const isOnlineCardUnavailable =
                    card.id === 'card_wallet' && activeCardGateways.length === 0
                  return (
                    <button
                      key={card.id}
                      type="button"
                      className={`checkout-method-card${isSelected ? ' is-selected' : ''}${isOnlineCardUnavailable ? ' is-pending-setup' : ''}`}
                      onClick={() => {
                        setSelectedMethodCard(card.id)
                        setFeedback(null)
                      }}
                    >
                      <span className="checkout-method-icon" aria-hidden="true">
                        {card.icon}
                      </span>
                      <div className="checkout-method-text">
                        <strong>{card.title}</strong>
                        <span>{card.subtitle}</span>
                        {isOnlineCardUnavailable && (
                          <small className="checkout-method-tag">
                            Instant gateway activating — use Transfer/Wallet/Crypto/Invoice
                          </small>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* If multiple instant card gateways are active, allow quick selection */}
              {selectedMethodCard === 'card_wallet' && activeCardGateways.length > 1 && (
                <div className="checkout-gateway-picker">
                  <span>Choose checkout processor:</span>
                  <div className="catalog-chips">
                    {activeCardGateways.map((gw) => (
                      <button
                        key={gw}
                        type="button"
                        className={`catalog-chip-btn${resolvedProviderKey === gw ? ' is-active' : ''}`}
                        onClick={() => setSelectedOnlineGateway(gw)}
                      >
                        {gw === 'stripe'
                          ? 'Stripe (Global Card / Apple Pay / Google Pay)'
                          : gw === 'paystack'
                            ? 'Paystack (NGN / Card / Bank / USSD)'
                            : 'Flutterwave (Africa & Global)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="checkout-payment-hint">
                {isInstantRedirectProvider
                  ? `🔒 Clicking below opens secure ${resolvedProviderKey.replace('_', ' ')} checkout for ${formatMinorMoney(amountDueTodayMinor, activeCur)}.`
                  : resolvedProviderKey
                    ? '✓ Clicking below reserves your order immediately and shows simple 1-tap copy payment details right here.'
                    : 'ℹ️ Select Bank Transfer, Mobile Money, PayPal, Crypto, or Invoice above to finish right now.'}
              </p>

              <div className="checkout-sticky-footer">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={submitting}
                  onClick={() => {
                    setStep(2)
                    setFeedback(null)
                  }}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  className="primary-button checkout-big-cta"
                  disabled={submitting}
                  onClick={handlePlaceOrderAndPay}
                >
                  {submitting
                    ? 'Setting up payment...'
                    : isInstantRedirectProvider
                      ? `Pay ${formatMinorMoney(amountDueTodayMinor, activeCur)} Now →`
                      : `Confirm Order & Show Payment Details →`}
                </button>
              </div>
            </div>
          )}

          {/* ================= MODE: ORDER — STEP 4 (CONFIRMATION & PROOF) ================= */}
          {mode === 'order' && step === 4 && createdOrder && (
            <div className="checkout-step-pane">
              <div className="commerce-alert commerce-alert-success" style={{ marginBottom: 14 }}>
                <strong>🎉 Order Confirmed — {createdOrder.orderReference}</strong>
                <div style={{ marginTop: 4 }}>
                  Your price of{' '}
                  <strong>{formatMinorMoney(createdOrder.totalMinor, createdOrder.currency)}</strong>{' '}
                  is locked in! Follow the simple payment step below to start right away.
                </div>
              </div>

              <div className="checkout-pay-details-card">
                <h3 className="checkout-subhead">Payment Details (Tap &ldquo;Copy&rdquo; to avoid typos)</h3>
                <CopyRow label="Order Reference (Put in Narration/Note)" value={createdOrder.orderReference} />
                <CopyRow
                  label="Amount Due Now"
                  value={formatMinorMoney(
                    createdPayment?.amountMinor || amountDueTodayMinor,
                    createdOrder.currency
                  )}
                />

                {createdPayment?.provider === 'manual_bank' && (
                  <>
                    <CopyRow label="Bank Name" value={bankP.localBankName} />
                    <CopyRow label="Account Name" value={bankP.localAccountName} />
                    <CopyRow label="Account Number" value={bankP.localAccountNumber} />
                    <CopyRow label="International Wire / Domiciliary" value={bankP.intlBankDetails} />
                    <CopyRow label="Wise / Payoneer" value={bankP.wiseOrPayoneer} />
                  </>
                )}

                {createdPayment?.provider === 'mobile_money' && (
                  <>
                    <CopyRow label="OPay / PalmPay" value={mobileP.opayOrPalmpay} />
                    <CopyRow label="Moniepoint / Kuda" value={mobileP.moniepointOrKuda} />
                    <CopyRow label="M-Pesa / MTN MoMo" value={mobileP.mpesaOrMomo} />
                    <CopyRow label="Cash App / Zelle / Venmo" value={mobileP.cashAppOrZelle} />
                  </>
                )}

                {createdPayment?.provider === 'crypto_direct' && (
                  <>
                    <CopyRow label="USDT (TRC20)" value={cryptoP.usdtTrc20} />
                    <CopyRow label="USDC (ERC20 / Solana)" value={cryptoP.usdcSolOrErc20} />
                    <CopyRow label="Bitcoin (BTC)" value={cryptoP.btcAddress} />
                    <CopyRow label="Ethereum (ETH)" value={cryptoP.ethAddress} />
                    <CopyRow label="Solana (SOL)" value={cryptoP.solAddress} />
                  </>
                )}

                {createdPayment?.provider === 'paypal_direct' && (
                  <>
                    <CopyRow label="PayPal.me Link" value={paypalP.paypalMeUrl} />
                    <CopyRow label="PayPal Email" value={paypalP.paypalEmail} />
                  </>
                )}

                {createdPayment?.instructionsText && (
                  <p className="checkout-instructions-text">{createdPayment.instructionsText}</p>
                )}
              </div>

              {/* Customer Proof of Payment Form */}
              {!proofSubmitted ? (
                <form className="checkout-proof-box" onSubmit={handleSubmitProof} noValidate>
                  <h3 className="checkout-subhead">Already sent the payment? Let us know here:</h3>
                  <div className="commerce-row-2">
                    <div className="commerce-field">
                      <label htmlFor="proof-ref">Transfer Reference / Transaction Hash</label>
                      <input
                        id="proof-ref"
                        className="commerce-input"
                        placeholder="e.g. NIP ref, Wise ID, or Crypto Tx hash"
                        value={proofRef}
                        onChange={(e) => setProofRef(e.target.value)}
                      />
                    </div>
                    <div className="commerce-field">
                      <label htmlFor="proof-note">Sender Name / Bank (Optional)</label>
                      <input
                        id="proof-note"
                        className="commerce-input"
                        placeholder="e.g. Sent from GTBank / OPay"
                        value={proofNote}
                        onChange={(e) => setProofNote(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="commerce-field" style={{ marginTop: 10 }}>
                    <label htmlFor="proof-file">Upload Receipt Screenshot / PDF (Optional, max 4MB)</label>
                    <input
                      ref={receiptInputRef}
                      id="proof-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      className="commerce-input"
                      onChange={handleReceiptFileChange}
                    />
                  </div>
                  <button
                    type="submit"
                    className="primary-button"
                    style={{ marginTop: 12, width: '100%' }}
                    disabled={proofBusy}
                  >
                    {proofBusy ? 'Sending Proof...' : '✓ I Have Sent Payment — Verify Now'}
                  </button>
                </form>
              ) : (
                <div className="commerce-alert commerce-alert-success" style={{ marginTop: 12 }}>
                  ✓ Your payment proof is attached to <strong>{createdOrder.orderReference}</strong>!
                </div>
              )}

              <div className="checkout-tracking-bar">
                <CopyRow label="Your Private Order Tracking Link" value={createdOrder.trackingUrl} />
                <div className="checkout-tracking-actions">
                  {onNavigate && (
                    <a
                      href={`/orders/${createdOrder.trackingToken}`}
                      className="secondary-button"
                      onClick={(e) => {
                        e.preventDefault()
                        onClose?.()
                        onNavigate(`/orders/${createdOrder.trackingToken}`)
                      }}
                    >
                      Track Order Live →
                    </a>
                  )}
                  <a
                    href={`mailto:${invoiceP.supportEmail || 'samueljohnibrotech@gmail.com'}?subject=${encodeURIComponent(`Order ${createdOrder.orderReference}`)}`}
                    className="secondary-button"
                  >
                    Email Samuel for Help
                  </a>
                  <button type="button" className="primary-button" onClick={onClose}>
                    Done — Return to Site
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================= MODE: FREE QUOTE ================= */}
          {mode === 'quote' && (
            <form className="commerce-form" onSubmit={handleSubmitQuote} noValidate>
              <p className="checkout-helper-note">
                Not sure about exact scope or want a custom price? Tell me what you have in mind — no
                commitment and completely free.
              </p>
              <div className="commerce-row-2">
                <div className="commerce-field">
                  <label htmlFor="q-name">Your Full Name *</label>
                  <input
                    id="q-name"
                    required
                    className="commerce-input"
                    placeholder="Your name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div className="commerce-field">
                  <label htmlFor="q-email">Your Email *</label>
                  <input
                    id="q-email"
                    type="email"
                    required
                    className="commerce-input"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="commerce-row-2">
                <div className="commerce-field">
                  <label htmlFor="q-phone">Phone / WhatsApp (Optional)</label>
                  <input
                    id="q-phone"
                    type="tel"
                    className="commerce-input"
                    placeholder="+234 ... or +1 ..."
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
                <div className="commerce-field">
                  <label htmlFor="q-budget">Rough Budget (Optional)</label>
                  <input
                    id="q-budget"
                    className="commerce-input"
                    placeholder={`e.g. $300 - $800 or ₦400,000`}
                    value={budgetRange}
                    onChange={(e) => setBudgetRange(e.target.value)}
                  />
                </div>
              </div>
              <div className="commerce-field">
                <label htmlFor="q-timeline">When do you need it? (Optional)</label>
                <input
                  id="q-timeline"
                  className="commerce-input"
                  placeholder="e.g. This week, within 2 weeks, flexible"
                  value={preferredTimeline}
                  onChange={(e) => setPreferredTimeline(e.target.value)}
                />
              </div>
              <div className="commerce-field">
                <label htmlFor="q-desc">Tell me what you need *</label>
                <textarea
                  id="q-desc"
                  required
                  className="commerce-textarea"
                  rows={4}
                  placeholder="Describe your idea, business, or problem in plain words..."
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="primary-button checkout-big-cta"
                disabled={submitting}
              >
                {submitting ? 'Sending...' : 'Send Free Quote Request →'}
              </button>
            </form>
          )}

          {/* ================= MODE: BOOK A CALL ================= */}
          {mode === 'call' && (
            <form className="commerce-form" onSubmit={handleBookCall} noValidate>
              <p className="checkout-helper-note">
                Pick a convenient day and time for a friendly {service.consultationDurationMin || 45}
                -minute call to talk through your needs.
              </p>
              <div className="commerce-field">
                <label htmlFor="c-date">1. Pick a Date *</label>
                <input
                  id="c-date"
                  type="date"
                  required
                  className="commerce-input"
                  value={consultDate}
                  onChange={(e) => setConsultDate(e.target.value)}
                />
              </div>
              <div className="commerce-field">
                <label>2. Tap an Available Time Slot (UTC) *</label>
                {availLoading ? (
                  <p style={{ color: 'var(--muted)', fontSize: '0.84rem' }}>Checking open times...</p>
                ) : availSlots.length === 0 ? (
                  <p style={{ color: 'var(--muted)', fontSize: '0.84rem' }}>
                    No open slots on this day (try a weekday Mon–Fri, or switch to &ldquo;Ask for a Free
                    Quote&rdquo; above).
                  </p>
                ) : (
                  <div className="slot-grid">
                    {availSlots.map((slot) => (
                      <button
                        key={slot.slotKey}
                        type="button"
                        className={`slot-btn${selectedSlotTime === slot.startTime ? ' is-selected' : ''}`}
                        onClick={() => setSelectedSlotTime(slot.startTime)}
                      >
                        {slot.startTime} – {slot.endTime}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="commerce-row-2">
                <div className="commerce-field">
                  <label htmlFor="c-name">Your Full Name *</label>
                  <input
                    id="c-name"
                    required
                    className="commerce-input"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div className="commerce-field">
                  <label htmlFor="c-email">Your Email *</label>
                  <input
                    id="c-email"
                    type="email"
                    required
                    className="commerce-input"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="commerce-field">
                <label htmlFor="c-phone">Phone / WhatsApp (Optional)</label>
                <input
                  id="c-phone"
                  type="tel"
                  className="commerce-input"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="primary-button checkout-big-cta"
                disabled={submitting || !selectedSlotTime}
              >
                {submitting ? 'Booking...' : 'Confirm Call Booking →'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body)
  }
  return modalNode
}
