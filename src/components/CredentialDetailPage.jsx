import {
  formatCredentialDate,
  getCredentialTypeMeta,
  isCredentialExpired,
} from '../data/credentialsMeta.js'
import { SpaceBackground } from './SpaceBackground.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'

export function CredentialDetailPage({
  credential,
  allProjects = [],
  brandName = 'Samuel John-Ibro',
  footerLeftText = '',
  footerRightText = 'Built by chomkaTECH™',
  onNavigate,
}) {
  const go = (path) => (e) => {
    if (onNavigate) {
      e.preventDefault()
      onNavigate(path)
    }
  }

  if (!credential) {
    return (
      <div className="portfolio-app">
        <SpaceBackground />
        <main className="subpage-shell">
          <div className="experience-empty-card">
            <span className="experience-empty-kicker">404 — NOT FOUND</span>
            <h1>Credential not found</h1>
            <p>This credential is private, unpublished, or does not exist.</p>
            <a href="/credentials" className="primary-button" onClick={go('/credentials')}>
              Browse Credentials →
            </a>
          </div>
        </main>
      </div>
    )
  }

  const typeMeta = getCredentialTypeMeta(credential.credentialType)
  const expired = isCredentialExpired(credential)
  const issueFormatted = formatCredentialDate(
    credential.issueDate || credential.completionDate,
    credential.datePrecision
  )
  const expiryFormatted = formatCredentialDate(
    credential.expiryDate,
    credential.datePrecision
  )
  const linkedProjects = allProjects.filter((p) =>
    (credential.relatedProjectIds || []).includes(p.id)
  )

  return (
    <div className="portfolio-app">
      <SpaceBackground />
      <main id="main-content" className="subpage-shell">
        <nav className="subpage-breadcrumb" aria-label="Breadcrumb">
          <a href="/" onClick={go('/')}>
            Portfolio
          </a>
          <span aria-hidden="true">/</span>
          <a href="/credentials" onClick={go('/credentials')}>
            Credentials
          </a>
          <span aria-hidden="true">/</span>
          <span>{credential.publicTitle || credential.officialTitle}</span>
        </nav>

        <header className="subpage-hero">
          <p className="section-label">{typeMeta.label}</p>
          <h1>{credential.publicTitle || credential.officialTitle}</h1>
          {credential.officialTitle &&
            credential.publicTitle &&
            credential.officialTitle !== credential.publicTitle && (
              <p style={{ color: 'var(--muted)', marginTop: 8, fontSize: '0.88rem' }}>
                Official Document Title: <strong>{credential.officialTitle}</strong>
              </p>
            )}

          <div className="credential-meta-row" style={{ marginTop: 18 }}>
            {credential.issuingOrganization && (
              <span className="credential-meta-chip">
                Issuer: {credential.issuingOrganization}
              </span>
            )}
            {issueFormatted && (
              <span className="credential-meta-chip">Issued: {issueFormatted}</span>
            )}
            {expiryFormatted && (
              <span className={`credential-meta-chip${expired ? ' is-expired' : ''}`}>
                {expired ? `Expired: ${expiryFormatted}` : `Expires: ${expiryFormatted}`}
              </span>
            )}
            {credential.verificationStatus === 'verified' && !expired && (
              <span className="credential-meta-chip is-verified">Verified Record</span>
            )}
            {credential.credentialId && (
              <span className="credential-meta-chip">
                ID: {credential.credentialId}
              </span>
            )}
          </div>
        </header>

        <div className="service-detail-grid">
          <div>
            <section className="detail-panel">
              <h2>Credential Overview</h2>
              <p style={{ color: '#d4d4d4', lineHeight: 1.75, whiteSpace: 'pre-line' }}>
                {credential.fullDescription ||
                  credential.shortDescription ||
                  credential.summary}
              </p>
              {credential.professionalRelevance && (
                <div style={{ marginTop: 18 }}>
                  <h3>Professional Relevance</h3>
                  <p style={{ color: 'var(--muted)', lineHeight: 1.7 }}>
                    {credential.professionalRelevance}
                  </p>
                </div>
              )}
            </section>

            {credential.learningOutcomes?.length > 0 && (
              <section className="detail-panel">
                <h3>Supported Learning Outcomes</h3>
                <ul className="detail-list">
                  {credential.learningOutcomes.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
              </section>
            )}

            {(credential.skills?.length > 0 || credential.technologies?.length > 0) && (
              <section className="detail-panel">
                <h3>Skills &amp; Subject Areas</h3>
                <div className="catalog-chips">
                  {[...(credential.skills || []), ...(credential.technologies || [])].map(
                    (s, i) => (
                      <span key={`${s}-${i}`} className="credential-meta-chip">
                        {s}
                      </span>
                    )
                  )}
                </div>
              </section>
            )}

            {linkedProjects.length > 0 && (
              <section className="detail-panel">
                <h3>Related Portfolio Projects</h3>
                <ul className="detail-list">
                  {linkedProjects.map((p) => (
                    <li key={p.id}>
                      <a href={`/#project-${p.id}`} style={{ color: 'var(--accent)' }}>
                        {p.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="detail-panel">
            <h3>Verification &amp; Source Document</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {credential.verificationUrl && (
                <a
                  href={credential.verificationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-button"
                >
                  Verify Credential Externally ↗
                </a>
              )}

              {credential.issuerUrl && (
                <a
                  href={credential.issuerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-button"
                >
                  Visit Issuing Organization ↗
                </a>
              )}

              {credential.documentVisibility === 'private' ? (
                <div className="commerce-alert commerce-alert-info">
                  Original PDF certificate is stored privately in the owner&apos;s
                  archive and is not publicly downloadable.
                </div>
              ) : credential.attachment?.src ? (
                <>
                  {credential.attachment.type === 'pdf' ? (
                    <iframe
                      src={
                        credential.documentVisibility === 'public_preview'
                          ? `${credential.attachment.src}#toolbar=0`
                          : credential.attachment.src
                      }
                      title={`${credential.title} certificate preview`}
                      style={{
                        width: '100%',
                        height: 440,
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        background: '#111',
                      }}
                    />
                  ) : (
                    <img
                      src={credential.attachment.src}
                      alt={`${credential.title} certificate`}
                      style={{ borderRadius: 10, width: '100%' }}
                    />
                  )}
                  {credential.documentVisibility === 'public_download' && (
                    <a
                      href={credential.attachment.src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="secondary-button"
                    >
                      Open Original Document ↗
                    </a>
                  )}
                </>
              ) : (
                <p style={{ color: 'var(--muted)', fontSize: '0.84rem' }}>
                  No public document preview attached to this record.
                </p>
              )}
            </div>
          </aside>
        </div>
      </main>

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
