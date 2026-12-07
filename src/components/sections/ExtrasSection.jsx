import { renderRichText } from '../../utils/richText.jsx'
import { ProjectLogo } from '../ProjectLogo.jsx'
import { ProjectSitePreview } from '../ProjectPreview.jsx'
import { SectionHeader } from '../ui/SectionHeader.jsx'

export function ExtrasSection({
  extrasSection,
  extras = [],
  isPreviewModalOpen = false,
  onOpenPreview,
}) {
  if (extrasSection?.visible === false) {
    return null
  }

  return (
    <section
      id="extras"
      className="section extras-section"
      aria-labelledby="extras-heading"
    >
      <SectionHeader
        label={extrasSection?.label}
        heading={extrasSection?.heading}
        headingId="extras-heading"
        intro={extrasSection?.intro}
        aside={
          <div className="section-meta-badge">
            <span>CREATIVE EXTENSION</span>
            <strong>chomkaMUSIC™ · silachomka</strong>
          </div>
        }
      />

      <div className="extras-grid">
        {extras.map((extra, index) => {
          const ctaUrl = extra.ctaHref || extra.liveUrl
          const showPreview =
            Boolean(extra.liveUrl) && extra.showPreview !== false

          return (
            <article key={extra.id} className="extra-card" data-reveal="up">
              <div className="extra-top">
                <p className="extra-number">
                  {String(index + 1).padStart(2, '0')}
                </p>

                {extra.status && (
                  <span
                    className={`project-status${extra.isLive ? ' status-live' : ''}`}
                  >
                    {extra.status}
                  </span>
                )}
              </div>

              <ProjectLogo
                item={extra}
                fallbackUrl={extra.liveUrl || ctaUrl || ''}
              />

              <div className="extra-header-info">
                <h3>{extra.title}</h3>
                {extra.subtitle && (
                  <p className="extra-subtitle">{extra.subtitle}</p>
                )}
              </div>

              {showPreview && (
                <ProjectSitePreview
                  title={extra.title}
                  url={extra.liveUrl}
                  previewImage={extra.previewImage || ''}
                  isPaused={isPreviewModalOpen}
                  onExpand={(triggerEl) =>
                    onOpenPreview(
                      {
                        id: extra.id,
                        title: extra.title,
                        description: extra.description,
                        tags: extra.tags,
                        previewImage: extra.previewImage || '',
                        liveUrl: extra.liveUrl,
                        isLive: Boolean(extra.isLive),
                      },
                      triggerEl
                    )
                  }
                />
              )}

              <p>{renderRichText(extra.description)}</p>

              {Array.isArray(extra.tags) && extra.tags.length > 0 && (
                <div className="project-tags">
                  {extra.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              )}

              {ctaUrl && (
                <a
                  href={ctaUrl}
                  target="_blank"
                  rel="me noopener noreferrer"
                  className="extra-live-link"
                  aria-label={
                    extra.ctaAriaLabel || `Open ${extra.title} in a new tab`
                  }
                >
                  <span>{extra.ctaLabel || 'VISIT SITE'}</span>
                  <span className="extra-live-arrow" aria-hidden="true">
                    ↗
                  </span>
                </a>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
