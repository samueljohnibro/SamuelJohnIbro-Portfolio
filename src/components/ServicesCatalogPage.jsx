import { useMemo, useState } from 'react'
import { ServiceCard } from './ServicesSection.jsx'
import { SpaceBackground } from './SpaceBackground.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'

export function ServicesCatalogPage({
  services = [],
  categories = [],
  brandName = 'Samuel John-Ibro',
  footerLeftText = '',
  footerRightText = 'Built by chomkaTECH™',
  onNavigate,
}) {
  const [activeCategory, setActiveCategory] = useState('all')
  const [search, setSearch] = useState('')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return services.filter((svc) => {
      if (activeCategory !== 'all' && svc.categorySlug !== activeCategory && svc.categoryId !== activeCategory) {
        return false
      }
      if (!q) return true
      return [
        svc.title,
        svc.tagline,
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
            ← Back to Portfolio
          </a>
          <span aria-hidden="true">/</span>
          <span>Services</span>
        </nav>

        <header className="subpage-hero" data-reveal="up">
          <p className="section-label">SERVICES</p>
          <h1>Software, Cloud &amp; AI Services</h1>
          <p className="subpage-intro">
            Explore web development, mobile apps, cloud architecture, AI
            features, and QA testing by {brandName}. Compare packages, book a
            call, or request a custom quote.
          </p>
        </header>

        <div className="catalog-toolbar" role="region" aria-label="Filter services" data-reveal="soft">
          <div className="catalog-chips">
            <button
              type="button"
              className={`catalog-chip-btn${activeCategory === 'all' ? ' is-active' : ''}`}
              onClick={() => setActiveCategory('all')}
            >
              All ({services.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`catalog-chip-btn${activeCategory === cat.slug ? ' is-active' : ''}`}
                onClick={() => setActiveCategory(cat.slug)}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <label className="sr-only" htmlFor="services-catalog-search">
            Search services
          </label>
          <input
            id="services-catalog-search"
            type="search"
            className="catalog-search-input"
            placeholder="Search services, deliverables, skills..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filtered.length === 0 ? (
          <div className="experience-empty-card" data-reveal="up">
            <span className="experience-empty-kicker">NO MATCHING SERVICES</span>
            <h3>
              {services.length === 0
                ? 'No published services yet'
                : 'No services match your filter'}
            </h3>
            <p>
              {services.length === 0
                ? 'New service packages are on the way. In the meantime, reach out directly to talk about your project.'
                : 'Try clearing your search query or switching category filters.'}
            </p>
          </div>
        ) : (
          <div className="services-grid">
            {filtered.map((svc) => (
              <ServiceCard key={svc.id} service={svc} onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </main>

      <SiteFooter
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        brandName={brandName}
        navLinks={[
          { id: 'f-home', label: 'Portfolio', href: '/' },
          { id: 'f-services', label: 'Services', href: '/services' },
          { id: 'f-cred', label: 'Credentials', href: '/#credentials' },
          { id: 'f-contact', label: 'Contact', href: '/#contact' },
        ]}
      />
    </div>
  )
}
