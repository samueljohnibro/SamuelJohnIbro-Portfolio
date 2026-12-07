import { useEffect, useState } from 'react'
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

  useEffect(() => {
    if (!trackingToken) {
      return
    }
    let active = true
    fetch(`/api/orders/track/${encodeURIComponent(trackingToken)}`, {
      cache: 'no-store',
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || 'Could not load order.')
        return data
      })
      .then((data) => {
        if (active) setOrder(data.order)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [trackingToken])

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
          <span>Order Tracking</span>
        </nav>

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
                            {p.provider} · {formatMinorMoney(p.amountMinor, p.currency)} ({p.status})
                          </strong>
                          {p.instructionsText && <span>{p.instructionsText}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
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
          { id: 'f-services', label: 'Services', href: '/services' },
        ]}
      />
    </div>
  )
}
