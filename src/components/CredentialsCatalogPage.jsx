import { useMemo, useState } from 'react'
import { CREDENTIAL_TYPES } from '../data/credentialsMeta.js'
import { CredentialsGrid } from './CredentialsGrid.jsx'
import { CredentialModal } from './CredentialModal.jsx'
import { SpaceBackground } from './SpaceBackground.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'

export function CredentialsCatalogPage({
  credentials = [],
  brandName = 'Samuel John-Ibro',
  footerLeftText = '',
  footerRightText = 'Built by chomkaTECH™',
  onNavigate,
}) {
  const [selectedType, setSelectedType] = useState('all')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [expandedCredential, setExpandedCredential] = useState(null)

  const categories = useMemo(
    () => [...new Set(credentials.map((c) => c.category).filter(Boolean))],
    [credentials]
  )

  const availableTypes = useMemo(() => {
    const present = new Set(credentials.map((c) => c.credentialType).filter(Boolean))
    return CREDENTIAL_TYPES.filter((t) => present.has(t.value))
  }, [credentials])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return credentials.filter((c) => {
      if (selectedType !== 'all' && c.credentialType !== selectedType) return false
      if (selectedCategory !== 'all' && c.category !== selectedCategory) return false
      if (!q) return true
      return [
        c.title,
        c.officialTitle,
        c.institution,
        c.category,
        c.description,
        ...(c.skills || []),
        ...(c.tags || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [credentials, selectedType, selectedCategory, search])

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
        <nav className="subpage-breadcrumb" aria-label="Breadcrumb">
          <a href="/" onClick={go('/')}>
            ← Back to Portfolio
          </a>
          <span aria-hidden="true">/</span>
          <span>Credentials</span>
        </nav>

        <header className="subpage-hero">
          <p className="section-label">VERIFIED CREDENTIALS DIRECTORY</p>
          <h1>Certifications, Degrees &amp; Training</h1>
          <p className="subpage-intro">
            Published academic degrees, AWS and industry certifications, course
            completions, and technical training records earned by {brandName}
            —clearly distinguishing credential types, issuers, dates, and
            verification links.
          </p>
        </header>

        <div className="catalog-toolbar" role="region" aria-label="Filter credentials">
          <div className="catalog-chips">
            <button
              type="button"
              className={`catalog-chip-btn${selectedType === 'all' ? ' is-active' : ''}`}
              onClick={() => setSelectedType('all')}
            >
              All Types ({credentials.length})
            </button>
            {availableTypes.map((t) => (
              <button
                key={t.value}
                type="button"
                className={`catalog-chip-btn${selectedType === t.value ? ' is-active' : ''}`}
                onClick={() => setSelectedType(t.value)}
              >
                {t.label}
              </button>
            ))}
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`catalog-chip-btn${selectedCategory === cat ? ' is-active' : ''}`}
                onClick={() =>
                  setSelectedCategory((prev) => (prev === cat ? 'all' : cat))
                }
              >
                {cat}
              </button>
            ))}
          </div>

          <label className="sr-only" htmlFor="credentials-catalog-search">
            Search credentials
          </label>
          <input
            id="credentials-catalog-search"
            type="search"
            className="catalog-search-input"
            placeholder="Search credentials, issuers, skills..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filtered.length === 0 ? (
          <div className="experience-empty-card">
            <span className="experience-empty-kicker">CREDENTIALS</span>
            <h3>No matching published credentials</h3>
            <p>
              Try clearing your filters or search query. Only verified and
              explicitly published credentials are listed here.
            </p>
          </div>
        ) : (
          <CredentialsGrid
            credentials={filtered}
            onOpenCredential={(cred) => setExpandedCredential(cred)}
            onNavigate={onNavigate}
          />
        )}
      </main>

      {expandedCredential && (
        <CredentialModal
          key={expandedCredential.id}
          credential={expandedCredential}
          onClose={() => setExpandedCredential(null)}
        />
      )}

      <SiteFooter
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        brandName={brandName}
        navLinks={[
          { id: 'f-home', label: 'Portfolio', href: '/' },
          { id: 'f-services', label: 'Services', href: '/services' },
          { id: 'f-cred', label: 'Credentials', href: '/credentials' },
        ]}
      />
    </div>
  )
}
