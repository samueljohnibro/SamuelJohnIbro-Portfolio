import { describeServicePrice, SERVICE_JOURNEY_TYPES } from '../data/servicesMeta.js'
import { SectionHeader } from './ui/SectionHeader.jsx'

function getJourneyCtaLabel(service) {
  if (service?.ctaLabel) return service.ctaLabel
  switch (service?.journeyType) {
    case 'direct_purchase':
      return 'Configure & Order'
    case 'consultation':
      return 'Book Consultation'
    case 'external_link':
      return 'Proceed Externally'
    case 'enquiry':
      return 'Project Enquiry'
    case 'quote_request':
    default:
      return 'Request Quotation'
  }
}

export function ServiceCard({ service, onNavigate }) {
  const deliverables = Array.isArray(service.deliverables)
    ? service.deliverables.slice(0, 3)
    : []
  const journeyLabel =
    SERVICE_JOURNEY_TYPES.find((j) => j.value === service.journeyType)?.label ||
    'Engagement'
  const isUnavailable = service.availabilityStatus === 'unavailable'

  const handleOpen = (e) => {
    if (onNavigate) {
      e.preventDefault()
      onNavigate(`/services/${service.slug}`)
    }
  }

  return (
    <article className="service-card" data-reveal="up">
      <div className="service-card-top">
        <span className="service-category-pill">
          {service.categoryName || journeyLabel}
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
                : 'Available'}
        </span>
      </div>

      <div>
        <h3>{service.title}</h3>
        {service.tagline && <p className="service-tagline">{service.tagline}</p>}
      </div>

      {service.shortDescription && (
        <p className="service-card-desc">{service.shortDescription}</p>
      )}

      {deliverables.length > 0 && (
        <ul className="service-deliverables-mini" aria-label="Key deliverables">
          {deliverables.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}

      <div className="service-card-meta">
        <div className="service-price-tag">
          <span>
            {service.deliveryTimeLabel
              ? `Delivery: ${service.deliveryTimeLabel}`
              : 'Pricing'}
          </span>
          <strong>{describeServicePrice(service)}</strong>
        </div>

        <div className="service-card-actions">
          <a
            href={`/services/${service.slug}`}
            className="primary-button"
            onClick={handleOpen}
          >
            {getJourneyCtaLabel(service)}
          </a>
        </div>
      </div>
    </article>
  )
}

export function ServicesSection({
  servicesSection,
  services = [],
  loading = false,
  onNavigate,
}) {
  if (servicesSection?.visible === false) {
    return null
  }

  const featuredServices = services.filter((s) => s.featured)
  const displayed =
    featuredServices.length > 0 ? featuredServices.slice(0, 4) : services.slice(0, 4)

  return (
    <section
      id="services"
      className="section services-section"
      aria-labelledby="services-heading"
    >
      <SectionHeader
        label={servicesSection?.label || 'SERVICES'}
        heading={servicesSection?.heading || 'Services & engagements.'}
        headingId="services-heading"
        intro={
          servicesSection?.intro ||
          'Flexible engineering, cloud, QA, and advisory engagements—configure packages, request custom quotations, book consultations, or track active orders.'
        }
        aside={
          services.length > 0 ? (
            <div className="section-meta-badge">
              <span>COMMERCE</span>
              <strong>
                {services.length} {services.length === 1 ? 'Service' : 'Services'} Available
              </strong>
            </div>
          ) : null
        }
      />

      {loading && services.length === 0 ? (
        <div className="experience-empty-card" data-reveal="up">
          <p>Loading services catalogue...</p>
        </div>
      ) : displayed.length === 0 ? (
        <div className="experience-empty-card" data-reveal="up">
          <span className="experience-empty-kicker">SERVICES CATALOGUE</span>
          <h3>Engagements &amp; consultations ready</h3>
          <p>
            Published engineering services, configurable packages, consultation
            slots, and quotation workflows configured in Portfolio Studio appear
            here. In the meantime, reach out via{' '}
            <a href="#contact" style={{ color: 'var(--accent)' }}>
              Contact
            </a>
            .
          </p>
        </div>
      ) : (
        <>
          <div className="services-grid">
            {displayed.map((svc) => (
              <ServiceCard key={svc.id} service={svc} onNavigate={onNavigate} />
            ))}
          </div>

          <div className="section-footer-cta" data-reveal="up">
            <a
              href="/services"
              className="secondary-button"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault()
                  onNavigate('/services')
                }
              }}
            >
              <span>Explore full services catalogue</span>
              <span aria-hidden="true" style={{ marginLeft: 8 }}>
                →
              </span>
            </a>
          </div>
        </>
      )}
    </section>
  )
}
