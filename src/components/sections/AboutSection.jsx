import { useState } from 'react'
import { renderRichText } from '../../utils/richText.jsx'

export function AboutSection({
  about,
  brandName,
  organizationName,
  credentials = [],
  location = '',
}) {
  const [aboutWebpFailed, setAboutWebpFailed] = useState(false)

  if (about?.visible === false) {
    return null
  }

  const degreeCred = (credentials || []).find(
    (c) =>
      c &&
      c.visible !== false &&
      String(c.label || '').toUpperCase().includes('DEGREE')
  )
  const certCred = (credentials || []).find(
    (c) =>
      c &&
      c.visible !== false &&
      String(c.label || '').toUpperCase().includes('CERT')
  )

  const highlights = [
    organizationName && {
      label: 'COMPANY',
      value: organizationName,
      detail: 'Product & digital engineering',
    },
    degreeCred && {
      label: degreeCred.label || 'EDUCATION',
      value: degreeCred.title,
      detail: degreeCred.institution || '',
    },
    certCred && {
      label: certCred.label || 'CLOUD',
      value: certCred.title,
      detail: certCred.institution || '',
    },
    location && {
      label: 'BASE',
      value: location,
      detail: 'Verified location',
    },
  ].filter(Boolean)

  return (
    <section
      id="about"
      className="section about-section"
      aria-labelledby="about-heading"
    >
      <p className="section-label" data-reveal="up" data-reveal-order="1">
        {about.label}
      </p>

      <div className="about-content">
        <div className="about-text">
          <h2 id="about-heading" data-reveal="up" data-reveal-order="2">
            {about.heading}
          </h2>

          {(about.paragraphs || []).map((paragraph, idx) => (
            <p key={idx} data-reveal="up">
              {renderRichText(paragraph)}
            </p>
          ))}

          {highlights.length > 0 && (
            <div className="about-highlights" aria-label="Verified profile highlights">
              {highlights.map((item) => (
                <div
                  key={item.label}
                  className="about-highlight-card"
                  data-reveal="up"
                >
                  <span className="about-highlight-label">{item.label}</span>
                  <strong className="about-highlight-value">{item.value}</strong>
                  {item.detail && (
                    <span className="about-highlight-detail">{item.detail}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {about.image?.src && (
          <div className="about-image" data-reveal="soft">
            {about.image.src === '/assets/samuel-profile.png' &&
            !aboutWebpFailed ? (
              <picture>
                <source
                  srcSet="/assets/samuel-profile.webp"
                  type="image/webp"
                />
                <img
                  src={about.image.src}
                  alt={
                    about.image.alt ||
                    `${brandName} — Software Engineer & Founder of chomkaTECH™`
                  }
                  width={720}
                  height={779}
                  loading="lazy"
                  decoding="async"
                  onError={() => setAboutWebpFailed(true)}
                />
              </picture>
            ) : (
              <img
                src={about.image.src}
                alt={
                  about.image.alt ||
                  `${brandName} — Software Engineer & Founder of chomkaTECH™`
                }
                width={
                  about.image.src === '/assets/samuel-profile.png'
                    ? 720
                    : undefined
                }
                height={
                  about.image.src === '/assets/samuel-profile.png'
                    ? 779
                    : undefined
                }
                loading="lazy"
                decoding="async"
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
