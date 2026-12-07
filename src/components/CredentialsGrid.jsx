import { useCallback, useEffect, useRef, useState } from 'react'
import {
  formatCredentialDate,
  getCredentialTypeMeta,
  isCredentialExpired,
} from '../data/credentialsMeta.js'
import { useMasonryGrid } from '../hooks/useMasonryGrid.js'
import { getCachedPdfPreview, renderPdfUrlFirstPage } from '../utils/pdfRender.js'
import {
  VALID_CREDENTIAL_SHAPES,
  classifyImageAspect,
  detectTransparentBadge,
} from './credentialMedia.js'

function CredentialCard({ cred, onOpenCredential, onMediaLayout }) {
  const [measured, setMeasured] = useState(null)
  const [pdfRender, setPdfRender] = useState(null)
  const [shouldRenderPdf, setShouldRenderPdf] = useState(null)
  const cardRef = useRef(null)
  const imgRef = useRef(null)

  const attach = cred.attachment?.src ? cred.attachment : null
  const attachSrc = attach?.src || ''
  const isPdf = attach?.type === 'pdf'

  const cachedPdf = isPdf && attachSrc ? getCachedPdfPreview(attachSrc, 480) : null
  const resolvedPdf =
    isPdf && attachSrc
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
    if (!isPdf || !attachSrc || cachedPdf || typeof window === 'undefined') {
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
  }, [attachSrc, cachedPdf, isPdf])

  const canRenderPdfNow = Boolean(
    isPdf &&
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
        onMediaLayout?.()
      })
      .catch(() => {
        if (!active) return
        setPdfRender({ src: attachSrc, dataUrl: '', failed: true })
        onMediaLayout?.()
      })

    return () => {
      active = false
    }
  }, [attachSrc, canRenderPdfNow, onMediaLayout])

  const configuredShape =
    !isPdf && VALID_CREDENTIAL_SHAPES.has(attach?.shape) ? attach.shape : null
  const activeMetrics =
    !isPdf && attachSrc && measured?.src === attachSrc ? measured : null
  const isAutoPending = !isPdf && !configuredShape && !activeMetrics

  let effectiveShape = 'square'
  if (attach) {
    if (isPdf) {
      effectiveShape = resolvedPdf?.autoShape || (resolvedPdf?.failed ? 'pdf' : 'landscape')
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
    isPdf && resolvedPdf?.failed
      ? 'is-pdf'
      : isTransparentSurface
        ? 'is-transparent'
        : 'is-opaque'

  const cardClassName = attach
    ? `credential-card has-attachment has-attachment-${effectiveShape} ${surfaceClass}`
    : 'credential-card'

  const activeRatio = isPdf ? resolvedPdf?.ratio : activeMetrics?.ratio
  const attachmentStyle = activeRatio
    ? { '--attach-ratio': String(activeRatio) }
    : undefined

  const inspectImage = useCallback(
    (imgEl) => {
      if (!attachSrc || !imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) {
        return
      }
      const { naturalWidth, naturalHeight } = imgEl
      const { ratio, autoShape } = classifyImageAspect(
        naturalWidth,
        naturalHeight
      )
      const isTransparentBadge = detectTransparentBadge(imgEl)
      setMeasured((prev) => {
        if (
          prev?.src === attachSrc &&
          prev.ratio === ratio &&
          prev.autoShape === autoShape &&
          prev.isTransparentBadge === isTransparentBadge
        ) {
          return prev
        }
        return { src: attachSrc, ratio, autoShape, isTransparentBadge }
      })
      onMediaLayout?.()
    },
    [attachSrc, onMediaLayout]
  )

  useEffect(() => {
    if (isPdf || !attachSrc || typeof window === 'undefined') return undefined
    const frameId = window.requestAnimationFrame(() => {
      const imgEl = imgRef.current
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        inspectImage(imgEl)
      }
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [attachSrc, inspectImage, isPdf])

  const handleImageLoad = (event) => {
    inspectImage(event.currentTarget)
  }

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
            {isPdf ? (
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
                    onLoad={() => onMediaLayout?.()}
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
            ) : (
              <button
                type="button"
                className="credential-media-btn"
                onClick={(e) => onOpenCredential(cred, e.currentTarget)}
                aria-label={`Inspect ${displayTitle} visual`}
              >
                <img
                  ref={imgRef}
                  key={attach.src}
                  src={attach.src}
                  alt={`${displayTitle} badge or certificate`}
                  className="credential-media-img"
                  loading="lazy"
                  decoding="async"
                  onLoad={handleImageLoad}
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
  const gridRef = useRef(null)

  const measureAndPosition = useMasonryGrid({
    gridRef,
    cardSelector: ':scope > .credential-card',
    gapCssVar: '--credentials-gap',
    defaultGap: 16,
    items: credentials,
  })

  return (
    <div ref={gridRef} className="credentials-grid">
      {credentials.map((cred) => (
        <CredentialCard
          key={cred.id}
          cred={cred}
          onOpenCredential={onOpenCredential}
          onMediaLayout={measureAndPosition}
        />
      ))}
    </div>
  )
}
