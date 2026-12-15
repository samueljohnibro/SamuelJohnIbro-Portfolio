import { useCallback, useRef, useState } from 'react'
import {
  normalizeAssetUrl,
  useImageBrokenCheck,
} from '../../utils/imageFallback.js'
import { renderRichText } from '../../utils/richText.jsx'

const DEFAULT_ABOUT_PORTRAIT_FALLBACK = '/assets/samuel-profile.png'

export function AboutSection({
  about,
  brandName,
  organizationName,
  credentials = [],
  location = '',
}) {
  const [aboutWebpFailed, setAboutWebpFailed] = useState(false)
  const [failedPrimaryUrl, setFailedPrimaryUrl] = useState('')
  const [fallbackFailed, setFallbackFailed] = useState(false)
  const imgRef = useRef(null)

  const rawImageSrc = normalizeAssetUrl(about?.image?.src || '')
  const isDefaultPortrait = rawImageSrc === DEFAULT_ABOUT_PORTRAIT_FALLBACK
  const usePictureWebp = Boolean(isDefaultPortrait && !aboutWebpFailed)
  const effectiveSrc = !rawImageSrc
    ? ''
    : failedPrimaryUrl === rawImageSrc
      ? !isDefaultPortrait && !fallbackFailed
        ? DEFAULT_ABOUT_PORTRAIT_FALLBACK
        : ''
      : rawImageSrc

  const handleImageBroken = useCallback(() => {
    if (usePictureWebp) {
      setAboutWebpFailed(true)
      return
    }
    if (effectiveSrc && effectiveSrc === rawImageSrc && failedPrimaryUrl !== rawImageSrc) {
      setFailedPrimaryUrl(rawImageSrc)
      return
    }
    if (effectiveSrc === DEFAULT_ABOUT_PORTRAIT_FALLBACK) {
      setFallbackFailed(true)
    }
  }, [effectiveSrc, failedPrimaryUrl, rawImageSrc, usePictureWebp])

  useImageBrokenCheck(
    imgRef,
    usePictureWebp ? '/assets/samuel-profile.webp' : effectiveSrc,
    handleImageBroken
  )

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
      detail: 'Software & digital products',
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

  const portraitAlt =
    about.image?.alt ||
    `${brandName} — Software Engineer & Founder of chomkaTECH™`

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

        {effectiveSrc && (
          <div className="about-image" data-reveal="soft">
            {usePictureWebp ? (
              <picture>
                <source
                  srcSet="/assets/samuel-profile.webp"
                  type="image/webp"
                />
                <img
                  ref={imgRef}
                  src={DEFAULT_ABOUT_PORTRAIT_FALLBACK}
                  alt={portraitAlt}
                  width={720}
                  height={779}
                  loading="lazy"
                  decoding="async"
                  onError={handleImageBroken}
                />
              </picture>
            ) : (
              <img
                ref={imgRef}
                src={effectiveSrc}
                alt={portraitAlt}
                width={
                  effectiveSrc === DEFAULT_ABOUT_PORTRAIT_FALLBACK
                    ? 720
                    : undefined
                }
                height={
                  effectiveSrc === DEFAULT_ABOUT_PORTRAIT_FALLBACK
                    ? 779
                    : undefined
                }
                loading="lazy"
                decoding="async"
                onError={handleImageBroken}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
