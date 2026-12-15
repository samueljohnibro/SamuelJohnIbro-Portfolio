import { useCallback, useEffect, useRef, useState } from 'react'
import {
  formatCredentialDate,
  getCredentialTypeMeta,
  isCredentialExpired,
} from '../data/credentialsMeta.js'
import { getCachedPdfPreview, renderPdfUrlFirstPage } from '../utils/pdfRender.js'
import { ProgressiveCredentialImage } from './ProgressiveCredentialImage.jsx'
import {
  VALID_CREDENTIAL_SHAPES,
  classifyImageAspect,
  detectTransparentBadge,
  resolveCredentialVisualSources,
} from './credentialMedia.js'

function CredentialCard({ cred, onOpenCredential }) {
  const [measured, setMeasured] = useState(null)
  const [pdfRender, setPdfRender] = useState(null)
  const [shouldRenderPdf, setShouldRenderPdf] = useState(null)
  const [failedVisualSrc, setFailedVisualSrc] = useState('')
  const cardRef = useRef(null)

  const {
    attach,
    isPdf,
    highSrc,
    lowSrc,
    hasProgressiveImage,
    needsPdfJsFallback,
  } = resolveCredentialVisualSources(cred)
  const attachSrc = attach?.src || ''
  const visualIdentitySrc = highSrc || lowSrc || attachSrc

  const cachedPdf =
    needsPdfJsFallback && attachSrc ? getCachedPdfPreview(attachSrc, 480) : null
  const resolvedPdf =
    needsPdfJsFallback && attachSrc
      ? pdfRender?.src === attachSrc
        ? pdfRender
        : cachedPdf
          ? {
              src: attachSrc,
              dataUrl: cachedPdf.dataUrl,
              ...classifyImageAspect(
                cachedPdf.naturalWidth,
                cachedPdf.naturalHeight
              ),
              failed: false,
            }
          : null
      : null

  useEffect(() => {
    if (!needsPdfJsFallback || !attachSrc || cachedPdf || typeof window === 'undefined') {
      return undefined
    }
    const el = cardRef.current
    if (!el || typeof IntersectionObserver !== 'function') {
      const id = window.setTimeout(() => {
        setShouldRenderPdf({ src: attachSrc, ready: true })
      }, 0)
      return () => window.clearTimeout(id)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldRenderPdf({ src: attachSrc, ready: true })
          observer.disconnect()
        }
      },
      { rootMargin: '420px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [attachSrc, cachedPdf, needsPdfJsFallback])

  const canRenderPdfNow = Boolean(
    needsPdfJsFallback &&
      attachSrc &&
      (cachedPdf || (shouldRenderPdf?.src === attachSrc && shouldRenderPdf.ready))
  )

  useEffect(() => {
    if (!canRenderPdfNow || typeof window === 'undefined') return undefined
    let active = true

    renderPdfUrlFirstPage(attachSrc, { maxWidth: 480 })
      .then((rendered) => {
        if (!active) return
        const { ratio, autoShape } = classifyImageAspect(
          rendered.naturalWidth,
          rendered.naturalHeight
        )
        setPdfRender({
          src: attachSrc,
          dataUrl: rendered.dataUrl,
          ratio,
          autoShape,
          failed: false,
        })
      })
      .catch(() => {
        if (!active) return
        setPdfRender({ src: attachSrc, dataUrl: '', failed: true })
      })

    return () => {
      active = false
    }
  }, [attachSrc, canRenderPdfNow])

  const configuredShape =
    !isPdf && VALID_CREDENTIAL_SHAPES.has(attach?.shape) ? attach.shape : null
  const activeMetrics =
    hasProgressiveImage && visualIdentitySrc && measured?.src === visualIdentitySrc
      ? measured
      : null
  const isAutoPending = Boolean(
    hasProgressiveImage && !isPdf && !configuredShape && !activeMetrics
  )

  let effectiveShape = 'square'
  if (attach) {
    if (needsPdfJsFallback) {
      effectiveShape = resolvedPdf?.autoShape || (resolvedPdf?.failed ? 'pdf' : 'landscape')
    } else if (isPdf) {
      effectiveShape = activeMetrics?.autoShape || 'landscape'
    } else if (
      configuredShape &&
      configuredShape !== 'badge' &&
      configuredShape !== 'circle'
    ) {
      effectiveShape = configuredShape
    } else if (activeMetrics?.autoShape) {
      effectiveShape = activeMetrics.autoShape
    }
  }

  const isTransparentSurface = Boolean(
    attach &&
      !isPdf &&
      (attach.shape === 'badge' ||
        attach.shape === 'circle' ||
        activeMetrics?.isTransparentBadge)
  )
  const surfaceClass =
    needsPdfJsFallback && resolvedPdf?.failed
      ? 'is-pdf'
      : isTransparentSurface
        ? 'is-transparent'
        : 'is-opaque'

  const cardClassName = attach
    ? `credential-card has-attachment has-attachment-${effectiveShape} ${surfaceClass}`
    : 'credential-card'

  const activeRatio = needsPdfJsFallback ? resolvedPdf?.ratio : activeMetrics?.ratio
  const attachmentStyle = activeRatio
    ? { '--attach-ratio': String(activeRatio) }
    : undefined

  const inspectImage = useCallback(
    (imgEl) => {
      if (!visualIdentitySrc || !imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) {
        return
      }
      const { naturalWidth, naturalHeight } = imgEl
      const { ratio, autoShape } = classifyImageAspect(
        naturalWidth,
        naturalHeight
      )
      const isTransparentBadge = isPdf ? false : detectTransparentBadge(imgEl)
      setMeasured((prev) => {
        if (
          prev?.src === visualIdentitySrc &&
          prev.ratio === ratio &&
          prev.autoShape === autoShape &&
          prev.isTransparentBadge === isTransparentBadge
        ) {
          return prev
        }
        return { src: visualIdentitySrc, ratio, autoShape, isTransparentBadge }
      })
    },
    [isPdf, visualIdentitySrc]
  )

  const displayTitle = cred.title || cred.publicTitle || cred.officialTitle
  const typeMeta = cred.credentialType ? getCredentialTypeMeta(cred.credentialType) : null
  const issueFormatted = formatCredentialDate(
    cred.issueDate || cred.completionDate,
    cred.datePrecision
  )
  const expired = isCredentialExpired(cred)

  const copyBlock = (
    <div className="credential-card-copy">
      {(cred.label || typeMeta) && (
        <p className="credential-label">{cred.label || typeMeta?.badgeLabel}</p>
      )}
      <h3>{displayTitle}</h3>
      {(cred.institution || cred.issuingOrganization) && (
        <p className="credential-institution">
          {cred.institution || cred.issuingOrganization}
        </p>
      )}
      {(issueFormatted || cred.verificationStatus === 'verified' || expired) && (
        <div className="credential-meta-row">
          {issueFormatted && (
            <span className="credential-meta-chip">{issueFormatted}</span>
          )}
          {cred.verificationStatus === 'verified' && !expired && (
            <span className="credential-meta-chip is-verified">Verified</span>
          )}
          {expired && (
            <span className="credential-meta-chip is-expired">Expired</span>
          )}
        </div>
      )}
      {(cred.description || cred.shortDescription) && (
        <p className="credential-description">
          {cred.description || cred.shortDescription}
        </p>
      )}
      <div className="credential-card-footer">
        <button
          type="button"
          className="credential-detail-link"
          onClick={(e) => onOpenCredential(cred, e.currentTarget)}
        >
          View Details →
        </button>
        {cred.verificationUrl && (
          <a
            href={cred.verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="credential-detail-link"
          >
            Verify ↗
          </a>
        )}
      </div>
    </div>
  )

  return (
    <article
      ref={cardRef}
      id={cred.slug ? `credential-${cred.slug}` : undefined}
      className={cardClassName}
      data-reveal="up"
    >
      {attach ? (
        <div className="credential-card-layout">
          {copyBlock}

          <div
            className={`credential-attachment is-${effectiveShape} ${surfaceClass}${isAutoPending ? ' is-auto-pending' : ''}`}
            style={attachmentStyle}
          >
            {needsPdfJsFallback ? (
              resolvedPdf?.dataUrl ? (
                <button
                  type="button"
                  className="credential-media-btn"
                  onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                  aria-label={`Inspect ${displayTitle} certificate`}
                >
                  <img
                    src={resolvedPdf.dataUrl}
                    alt={`${displayTitle} certificate`}
                    className="credential-media-img"
                    decoding="async"
                  />
                </button>
              ) : resolvedPdf?.failed ? (
                <button
                  type="button"
                  className="credential-pdf-card"
                  onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                  aria-label={`Preview ${displayTitle} certificate`}
                >
                  <span className="credential-pdf-top">
                    <span className="credential-pdf-badge">CERT</span>
                    <span className="credential-pdf-expand" aria-hidden="true">
                      ⤢
                    </span>
                  </span>
                  <span className="credential-pdf-meta">
                    <strong>View Certificate</strong>
                    <span>Preview</span>
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="credential-media-btn"
                  onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                  aria-label={`Loading ${displayTitle} certificate preview`}
                >
                  <span className="credential-media-skeleton" aria-hidden="true" />
                </button>
              )
            ) : failedVisualSrc === visualIdentitySrc ? (
              <button
                type="button"
                className="credential-pdf-card"
                onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                aria-label={`Inspect ${displayTitle} credential`}
              >
                <span className="credential-pdf-top">
                  <span className="credential-pdf-badge">
                    {isPdf ? 'CERT' : 'CRED'}
                  </span>
                  <span className="credential-pdf-expand" aria-hidden="true">
                    ⤢
                  </span>
                </span>
                <span className="credential-pdf-meta">
                  <strong>{isPdf ? 'View Certificate' : 'View Credential'}</strong>
                  <span>Details</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="credential-media-btn"
                onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                aria-label={
                  isPdf
                    ? `Inspect ${displayTitle} certificate`
                    : `Inspect ${displayTitle} visual`
                }
              >
                <ProgressiveCredentialImage
                  key={visualIdentitySrc}
                  lowSrc={lowSrc}
                  highSrc={highSrc}
                  alt={
                    isPdf
                      ? `${displayTitle} certificate`
                      : `${displayTitle} badge or certificate`
                  }
                  className="credential-media-img"
                  onImageReady={inspectImage}
                  onImageError={() => setFailedVisualSrc(visualIdentitySrc)}
                />
              </button>
            )}
          </div>
        </div>
      ) : (
        copyBlock
      )}
    </article>
  )
}

export function CredentialsGrid({ credentials, onOpenCredential }) {
  return (
    <div className="credentials-grid">
      {credentials.map((cred) => (
        <CredentialCard
          key={cred.id}
          cred={cred}
          onOpenCredential={onOpenCredential}
        />
      ))}
    </div>
  )
}
