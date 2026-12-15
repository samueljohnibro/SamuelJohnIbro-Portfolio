import { useCallback, useEffect, useState } from 'react'
import { formatMinorMoney } from '../data/servicesMeta.js'
import { SpaceBackground } from './SpaceBackground.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'

export function OrderTrackingPage({
  trackingToken = '',
  brandName = 'Samuel John-Ibro',
  footerLeftText = '',
  footerRightText = 'Built by chomkaTECH™',
  onNavigate,
}) {
  const [loading, setLoading] = useState(() => Boolean(trackingToken))
  const [error, setError] = useState(() => (trackingToken ? '' : 'Missing order tracking token.'))
  const [order, setOrder] = useState(null)
  const [returnNotice, setReturnNotice] = useState(null)
  const [proofRef, setProofRef] = useState('')
  const [proofNote, setProofNote] = useState('')
  const [proofBusy, setProofBusy] = useState(false)
  const [proofMessage, setProofMessage] = useState(null)

  const loadOrder = useCallback(async () => {
    if (!trackingToken) return
    try {
      const r = await fetch(`/api/orders/track/${encodeURIComponent(trackingToken)}`, {
        cache: 'no-store',
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || 'Could not load order.')
      setOrder(data.order)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [trackingToken])

  useEffect(() => {
    if (!trackingToken) return undefined
    let active = true

    const init = async () => {
      // If returning from Stripe / Paystack / Flutterwave / PayPal checkout, verify server-side
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search)
        const provider = params.get('payment_provider') || ''
        const ref =
          params.get('session_id') ||
          params.get('reference') ||
          params.get('transaction_id') ||
          params.get('token') ||
          ''
        if (provider && ref) {
          try {
            const vRes = await fetch('/api/payments/verify-return', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ trackingToken, provider, reference: ref }),
            })
            const vData = await vRes.json().catch(() => ({}))
            if (active) {
              if (vRes.ok && vData.verified) {
                setReturnNotice({
                  type: 'success',
                  text: 'Payment verified and confirmed! Your order is now active.',
                })
              } else {
                setReturnNotice({
                  type: 'info',
                  text: vData.error || 'Checking your payment status with the gateway...',
                })
              }
            }
          } catch {
            // Keep loading normal order details
          }
        } else if (params.get('payment') === 'cancelled') {
          if (active) {
            setReturnNotice({
              type: 'info',
              text: 'Online checkout was cancelled. Your order is still saved — you can pay anytime.',
            })
          }
        }
      }

      if (active) await loadOrder()
    }

    void init()
    return () => {
      active = false
    }
  }, [trackingToken, loadOrder])

  const handleProofSubmit = async (e) => {
    e.preventDefault()
    if (!proofRef.trim()) {
      setProofMessage({ type: 'error', text: 'Please enter your transfer reference or transaction hash.' })
      return
    }
    setProofBusy(true)
    setProofMessage(null)
    try {
      const res = await fetch('/api/payments/submit-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackingToken,
          transferReference: proofRef.trim(),
          senderNote: proofNote.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not submit payment proof.')
      setProofRef('')
      setProofNote('')
      setProofMessage({
        type: 'success',
        text: 'Payment proof recorded! Samuel will verify and confirm shortly.',
      })
      await loadOrder()
    } catch (err) {
      setProofMessage({ type: 'error', text: err.message })
    } finally {
      setProofBusy(false)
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
          <a href="/#services" onClick={go('/')}>
            Services
          </a>
          <span aria-hidden="true">/</span>
          <span>Order Tracking</span>
        </nav>

        {returnNotice && (
          <div className={`commerce-alert commerce-alert-${returnNotice.type}`} style={{ marginBottom: 18 }}>
            {returnNotice.text}
          </div>
        )}

        {loading ? (
          <div className="experience-empty-card" data-reveal="up">
            <p>Loading private order status...</p>
          </div>
        ) : error ? (
          <div className="commerce-alert commerce-alert-error" role="alert" data-reveal="up">
            {error}
          </div>
        ) : order ? (
          <>
            <header className="subpage-hero" data-reveal="up">
              <p className="section-label">PRIVATE ORDER TRACKING</p>
              <h1>Order {order.orderReference}</h1>
              <p className="subpage-intro">
                Status:{' '}
                <strong style={{ color: '#f3d085', textTransform: 'capitalize' }}>
                  {order.orderStatus.replace(/_/g, ' ')}
                </strong>{' '}
                · Payment:{' '}
                <strong style={{ color: '#f3d085', textTransform: 'capitalize' }}>
                  {order.paymentStatus.replace(/_/g, ' ')}
                </strong>
              </p>
            </header>

            <div className="service-detail-grid">
              <div>
                <section className="detail-panel" data-reveal="up">
                  <h2>Order Summary (Locked Price Snapshot)</h2>
                  <p style={{ color: 'var(--muted)', fontSize: '0.86rem', marginBottom: 14 }}>
                    Customer: {order.customerName} · Ordered{' '}
                    {new Date(order.createdAt).toLocaleDateString()}
                  </p>
                  <div className="commerce-summary-box">
                    {order.items?.map((item) => (
                      <div key={item.id} className="commerce-summary-line">
                        <span>
                          {item.title} × {item.quantity}
                        </span>
                        <span>{formatMinorMoney(item.lineTotalMinor, order.currency)}</span>
                      </div>
                    ))}
                    {order.taxMinor > 0 && (
                      <div className="commerce-summary-line">
                        <span>Tax</span>
                        <span>{formatMinorMoney(order.taxMinor, order.currency)}</span>
                      </div>
                    )}
                    <div className="commerce-summary-line commerce-summary-total">
                      <span>Agreed Total</span>
                      <span>{formatMinorMoney(order.totalMinor, order.currency)}</span>
                    </div>
                    <div className="commerce-summary-line">
                      <span>Amount Paid</span>
                      <span>{formatMinorMoney(order.amountPaidMinor, order.currency)}</span>
                    </div>
                  </div>
                  {Array.isArray(order.pricingSnapshot?.selectedOptions) &&
                    order.pricingSnapshot.selectedOptions.length > 0 && (
                      <div style={{ marginTop: 14 }}>
                        <strong style={{ display: 'block', fontSize: '0.8rem', color: '#f3d085', marginBottom: 6 }}>
                          Selected Service Options
                        </strong>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', color: '#d4d4d4', lineHeight: 1.6 }}>
                          {order.pricingSnapshot.selectedOptions.map((opt, idx) => (
                            <li key={`${opt.groupId}-${opt.choiceId}-${idx}`}>
                              {opt.groupLabel}: <strong>{opt.choiceLabel}</strong>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </section>

                {order.milestones?.length > 0 && (
                  <section className="detail-panel" data-reveal="up">
                    <h3>Milestones</h3>
                    <ul className="order-timeline">
                      {order.milestones.map((m) => (
                        <li key={m.id} className="order-timeline-item">
                          <strong>
                            {m.title} — {formatMinorMoney(m.amountMinor, m.currency)} ({m.status})
                          </strong>
                          {m.description && <span>{m.description}</span>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="detail-panel" data-reveal="up">
                  <h3>Status History</h3>
                  <ul className="order-timeline">
                    {order.history?.map((h) => (
                      <li key={h.id} className="order-timeline-item">
                        <strong>{h.toStatus.replace(/_/g, ' ')}</strong>
                        <span>
                          {new Date(h.createdAt).toLocaleString()}
                          {h.note ? ` — ${h.note}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <aside className="detail-panel">
                <h3>Next Steps &amp; Payment</h3>
                {order.nextRequiredAction && (
                  <div className="commerce-alert commerce-alert-info" style={{ marginBottom: 14 }}>
                    <strong>Next Required Action:</strong> {order.nextRequiredAction}
                  </div>
                )}
                {order.deliveryExpectations && (
                  <p style={{ color: '#d4d4d4', fontSize: '0.88rem', marginBottom: 14 }}>
                    <strong>Delivery Expectation:</strong> {order.deliveryExpectations}
                  </p>
                )}
                {order.payments?.length > 0 && (
                  <div>
                    <h4 style={{ fontSize: '0.9rem', marginBottom: 8 }}>Payment Records</h4>
                    <ul className="order-timeline">
                      {order.payments.map((p) => (
                        <li key={p.id} className="order-timeline-item">
                          <strong>
                            {p.provider.replace(/_/g, ' ')} ·{' '}
                            {formatMinorMoney(p.amountMinor, p.currency)} ({p.status})
                          </strong>
                          {p.providerReference && <span>Ref: {p.providerReference}</span>}
                          {p.instructionsText && (
                            <span style={{ display: 'block', whiteSpace: 'pre-line', marginTop: 4 }}>
                              {p.instructionsText}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {order.paymentStatus !== 'paid' && order.payments?.length > 0 && (
                  <form
                    className="commerce-form"
                    style={{ marginTop: 18 }}
                    onSubmit={handleProofSubmit}
                    noValidate
                  >
                    <h4 style={{ fontSize: '0.9rem', margin: 0 }}>
                      Submit Payment Reference / Proof
                    </h4>
                    <div className="commerce-field">
                      <label htmlFor="track-proof-ref">Transfer Reference or Crypto Tx Hash</label>
                      <input
                        id="track-proof-ref"
                        className="commerce-input"
                        value={proofRef}
                        onChange={(e) => setProofRef(e.target.value)}
                        placeholder="Paste transfer reference..."
                      />
                    </div>
                    <div className="commerce-field">
                      <label htmlFor="track-proof-note">Note (Optional)</label>
                      <input
                        id="track-proof-note"
                        className="commerce-input"
                        value={proofNote}
                        onChange={(e) => setProofNote(e.target.value)}
                        placeholder="Bank / wallet used"
                      />
                    </div>
                    {proofMessage && (
                      <div className={`commerce-alert commerce-alert-${proofMessage.type}`}>
                        {proofMessage.text}
                      </div>
                    )}
                    <button type="submit" className="primary-button" disabled={proofBusy}>
                      {proofBusy ? 'Submitting...' : 'Submit Payment Proof'}
                    </button>
                  </form>
                )}
              </aside>
            </div>
          </>
        ) : null}
      </main>

      <SiteFooter
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        brandName={brandName}
        navLinks={[
          { id: 'f-home', label: 'Portfolio', href: '/' },
          { id: 'f-services', label: 'Services', href: '/#services' },
        ]}
      />
    </div>
  )
}
