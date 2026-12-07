import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  formatCredentialDate,
  getCredentialTypeMeta,
  isCredentialExpired,
} from '../data/credentialsMeta.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { getCachedPdfPreview } from '../utils/pdfRender.js'
import { detectTransparentBadge } from './credentialMedia.js'

export function CredentialModal({
  credential,
  allProjects = [],
  onNavigateProject,
  onClose,
}) {
  const modalRef = useRef(null)
  const closeButtonRef = useRef(null)
  const imgRef = useRef(null)
  const [detectedBadgeSrc, setDetectedBadgeSrc] = useState('')
  const [pdfPreviewState, setPdfPreviewState] = useState(null)

  useModalFocusTrap({
    isOpen: Boolean(credential),
    containerRef: modalRef,
    initialFocusRef: closeButtonRef,
    onClose,
  })

  const attachment = credential?.attachment?.src ? credential.attachment : null
  const isImageAttach = Boolean(attachment && attachment.type !== 'pdf')
  const attachSrc = attachment?.src || ''
  const publicPdfSrc =
    attachment?.type === 'pdf'
      ? attachment.src
      : credential?.publicDocumentUrl || ''
  const allowPdfDownload =
    attachment?.type === 'pdf'
      ? attachment.allowDownload !== false
      : Boolean(credential?.publicDocumentAllowDownload)

  useEffect(() => {
    if (!isImageAttach || !attachSrc || attachment?.shape === 'badge') {
      return undefined
    }
    const frameId = window.requestAnimationFrame(() => {
      const imgEl = imgRef.current
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        if (detectTransparentBadge(imgEl)) {
          setDetectedBadgeSrc(attachSrc)
        }
      }
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [attachSrc, attachment?.shape, isImageAttach])

  useEffect(() => {
    if (!publicPdfSrc || typeof window === 'undefined') return undefined
    let active = true

    import('../utils/pdfRender.js')
      .then(({ renderPdfUrlFirstPage }) =>
        renderPdfUrlFirstPage(publicPdfSrc, { maxWidth: 1200 })
      )
      .then((rendered) => {
        if (!active) return
        setPdfPreviewState({
          src: publicPdfSrc,
          dataUrl: rendered.dataUrl,
          failed: false,
        })
      })
      .catch(() => {
        if (!active) return
        setPdfPreviewState({
          src: publicPdfSrc,
          dataUrl: '',
          failed: true,
        })
      })

    return () => {
      active = false
    }
  }, [publicPdfSrc])

  if (!credential) {
    return null
  }

  const displayTitle =
    credential.title || credential.publicTitle || credential.officialTitle
  const issuer = credential.institution || credential.issuingOrganization || ''
  const typeMeta = credential.credentialType
    ? getCredentialTypeMeta(credential.credentialType)
    : null
  const issueFormatted = formatCredentialDate(
    credential.issueDate || credential.completionDate,
    credential.datePrecision
  )
  const expiryFormatted = formatCredentialDate(
    credential.expiryDate,
    credential.datePrecision
  )
  const expired = isCredentialExpired(credential)
  const skillsAndTech = [
    ...new Set([
      ...(Array.isArray(credential.skills) ? credential.skills : []),
      ...(Array.isArray(credential.technologies) ? credential.technologies : []),
    ]),
  ]
  const learningOutcomes = Array.isArray(credential.learningOutcomes)
    ? credential.learningOutcomes
    : []
  const linkedProjects = Array.isArray(allProjects)
    ? allProjects.filter((p) =>
        (credential.relatedProjectIds || []).includes(p.id)
      )
    : []

  const isFramelessBadge =
    isImageAttach &&
    (attachment.shape === 'badge' ||
      attachment.shape === 'circle' ||
      ((!attachment.shape || attachment.shape === 'auto') &&
        detectedBadgeSrc === attachSrc))

  const overviewText =
    credential.fullDescription ||
    credential.shortDescription ||
    credential.description ||
    credential.summary ||
    ''

  const cachedHighResPdf = publicPdfSrc ? getCachedPdfPreview(publicPdfSrc, 1200) : null
  const cachedCardPdf = publicPdfSrc ? getCachedPdfPreview(publicPdfSrc, 480) : null
  const activePdfState =
    publicPdfSrc && pdfPreviewState?.src === publicPdfSrc ? pdfPreviewState : null
  const resolvedPdfDataUrl =
    activePdfState?.dataUrl ||
    cachedHighResPdf?.dataUrl ||
    cachedCardPdf?.dataUrl ||
    ''
  const pdfCanvasFailed = Boolean(activePdfState?.failed && !resolvedPdfDataUrl)

  const externalAssetHref =
    isImageAttach
      ? attachSrc
      : publicPdfSrc && allowPdfDownload
        ? publicPdfSrc
        : ''

  const modalContent = (
    <div
      className="project-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={modalRef}
        className="project-modal credential-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="credential-modal-title"
        tabIndex={-1}
      >
        <div className="project-modal-header">
          <div className="project-modal-title-group">
            {(credential.label || typeMeta?.badgeLabel) && (
              <span className="project-modal-live-pill">
                {credential.label || typeMeta?.badgeLabel}
              </span>
            )}
            <h3 id="credential-modal-title">{displayTitle}</h3>
            {issuer && <span className="project-modal-url">{issuer}</span>}
          </div>

          <div className="project-modal-actions">
            {credential.verificationUrl && (
              <a
                href={credential.verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="project-modal-open-link"
              >
                <span>Verify</span>
                <span aria-hidden="true">↗</span>
              </a>
            )}
            {externalAssetHref && (
              <a
                href={externalAssetHref}
                target="_blank"
                rel="noopener noreferrer"
                className="project-modal-open-link"
              >
                <span>{isImageAttach ? 'Open visual' : 'Open certificate'}</span>
                <span aria-hidden="true">↗</span>
              </a>
            )}

            <button
              ref={closeButtonRef}
              type="button"
              className="project-modal-close"
              onClick={onClose}
              aria-label="Close credential details"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="project-modal-body credential-modal-body">
          <div className="credential-modal-scroll">
            {isImageAttach && (
              <div className="credential-modal-hero">
                <img
                  ref={imgRef}
                  src={attachSrc}
                  alt={`${displayTitle} certificate or badge`}
                  onLoad={(e) => {
                    if (
                      (!attachment.shape || attachment.shape === 'auto') &&
                      detectTransparentBadge(e.currentTarget)
                    ) {
                      setDetectedBadgeSrc(attachSrc)
                    }
                  }}
                  className={`credential-modal-image${isFramelessBadge ? ' is-badge' : ''}`}
                />
              </div>
            )}

            {publicPdfSrc && !isImageAttach && (
              <div className="credential-modal-hero">
                {resolvedPdfDataUrl ? (
                  <img
                    src={resolvedPdfDataUrl}
                    alt={`${displayTitle} certificate`}
                    className="credential-modal-image"
                  />
                ) : pdfCanvasFailed ? (
                  <iframe
                    src={allowPdfDownload ? publicPdfSrc : `${publicPdfSrc}#toolbar=0`}
                    title={`${displayTitle} certificate`}
                    className="credential-modal-pdf-embed"
                  />
                ) : (
                  <div className="credential-modal-pdf-loading" aria-hidden="true" />
                )}
              </div>
            )}

            <div className="credential-modal-details">
              {credential.officialTitle &&
                credential.publicTitle &&
                credential.officialTitle !== credential.publicTitle && (
                  <p className="credential-modal-official-title">
                    Official Document Title: <strong>{credential.officialTitle}</strong>
                  </p>
                )}

              {(typeMeta ||
                issuer ||
                credential.category ||
                issueFormatted ||
                expiryFormatted ||
                credential.verificationStatus === 'verified' ||
                credential.credentialId) && (
                <div className="credential-meta-row">
                  {typeMeta && (
                    <span className="credential-meta-chip">{typeMeta.label}</span>
                  )}
                  {credential.category && (
                    <span className="credential-meta-chip">{credential.category}</span>
                  )}
                  {issueFormatted && (
                    <span className="credential-meta-chip">
                      Issued {issueFormatted}
                    </span>
                  )}
                  {expiryFormatted && (
                    <span
                      className={`credential-meta-chip${expired ? ' is-expired' : ''}`}
                    >
                      {expired
                        ? `Expired ${expiryFormatted}`
                        : `Expires ${expiryFormatted}`}
                    </span>
                  )}
                  {credential.verificationStatus === 'verified' && !expired && (
                    <span className="credential-meta-chip is-verified">
                      Verified Record
                    </span>
                  )}
                  {credential.credentialId && (
                    <span className="credential-meta-chip">
                      ID: {credential.credentialId}
                    </span>
                  )}
                </div>
              )}

              {overviewText && (
                <section className="credential-modal-section">
                  <h4>Overview</h4>
                  <p className="credential-modal-copy">{overviewText}</p>
                </section>
              )}

              {credential.professionalRelevance && (
                <section className="credential-modal-section">
                  <h4>Professional Relevance</h4>
                  <p className="credential-modal-copy">
                    {credential.professionalRelevance}
                  </p>
                </section>
              )}

              {learningOutcomes.length > 0 && (
                <section className="credential-modal-section">
                  <h4>Key Learning Outcomes</h4>
                  <ul className="detail-list">
                    {learningOutcomes.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>
              )}

              {skillsAndTech.length > 0 && (
                <section className="credential-modal-section">
                  <h4>Skills &amp; Technologies</h4>
                  <div className="credential-meta-row">
                    {skillsAndTech.map((skill, idx) => (
                      <span key={`${skill}-${idx}`} className="credential-meta-chip">
                        {skill}
                      </span>
                    ))}
                  </div>
                </section>
              )}

              {linkedProjects.length > 0 && (
                <section className="credential-modal-section">
                  <h4>Related Portfolio Work</h4>
                  <div className="credential-meta-row">
                    {linkedProjects.map((project) => (
                      <button
                        key={project.id}
                        type="button"
                        className="catalog-chip-btn"
                        onClick={() => {
                          if (onNavigateProject) {
                            onNavigateProject(project.id)
                          } else {
                            onClose()
                          }
                        }}
                      >
                        {project.title} →
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(credential.verificationUrl || credential.issuerUrl) && (
                <div className="credential-modal-cta-row">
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
                </div>
              )}

              {publicPdfSrc && isImageAttach && resolvedPdfDataUrl && (
                <section className="credential-modal-section">
                  <h4>Certificate Document</h4>
                  <img
                    src={resolvedPdfDataUrl}
                    alt={`${displayTitle} certificate document`}
                    className="credential-modal-image"
                  />
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )

  if (typeof document === 'undefined') {
    return modalContent
  }

  return createPortal(modalContent, document.body)
}
