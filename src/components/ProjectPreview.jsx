import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useManageableReviews } from '../hooks/useManageableReviews.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import {
  ProjectCommentAvatar,
  ProjectReviewList,
} from './ProjectReviewsWidgets.jsx'
import { StarDisplay } from './StarRating.jsx'

function getPreviewHostname(url) {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

export function ProjectSitePreview({
  title,
  url,
  previewImage = '',
  isPaused = false,
  onExpand,
}) {
  const [loadedUrl, setLoadedUrl] = useState(null)
  const [shouldLoadFrame, setShouldLoadFrame] = useState(false)
  const containerRef = useRef(null)
  const hasPoster = Boolean(previewImage)
  const isLoaded = hasPoster || (!isPaused && loadedUrl === url)
  const hostname = getPreviewHostname(url || previewImage)

  useEffect(() => {
    if (hasPoster) return undefined
    const el = containerRef.current
    if (!el || typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      const id = setTimeout(() => setShouldLoadFrame(true), 0)
      return () => clearTimeout(id)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoadFrame(true)
          observer.disconnect()
        }
      },
      { rootMargin: '350px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasPoster])

  const handleExpand = (event) => {
    onExpand(event.currentTarget)
  }

  return (
    <div ref={containerRef} className="project-preview">
      <div className="project-preview-bar">
        <div className="project-preview-meta">
          <div className="project-preview-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="project-preview-url" title={url || title}>
            {hostname}
          </span>
        </div>

        <button
          type="button"
          className="project-preview-expand"
          onClick={handleExpand}
          aria-label={`Expand preview for ${title}`}
        >
          <span>Expand</span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M7.5 1.5H10.5V4.5M4.5 10.5H1.5V7.5M10.5 1.5L6.75 5.25M1.5 10.5L5.25 6.75"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      <div className="project-preview-viewport">
        {!hasPoster && !isPaused && !isLoaded && (
          <div className="project-preview-loading" aria-hidden="true">
            Loading live preview...
          </div>
        )}

        <div className="project-preview-frame">
          {hasPoster ? (
            <img
              src={previewImage}
              alt={`${title} platform preview`}
              loading="lazy"
              decoding="async"
              className="project-preview-image"
            />
          ) : (
            !isPaused &&
            shouldLoadFrame && (
              <iframe
                src={url}
                title={`${title} site preview`}
                loading="lazy"
                scrolling="no"
                tabIndex={-1}
                aria-hidden="true"
                onLoad={() => setLoadedUrl(url)}
                className={`project-preview-iframe${isLoaded ? ' is-loaded' : ''}`}
              />
            )
          )}
        </div>

        <button
          type="button"
          className="project-preview-trigger"
          onClick={handleExpand}
          aria-label={`Open interactive preview of ${title}`}
        >
          <span className="project-preview-hint">
            {hasPoster ? 'Platform overview ⤢' : 'Interactive preview ⤢'}
          </span>
        </button>
      </div>
    </div>
  )
}

const BUBBLE_INITIAL_DELAY_MS = 3600
const BUBBLE_VISIBLE_DURATION_MS = 2900
const BUBBLE_FADE_OUT_MS = 680
const BUBBLE_BREAK_MIN_MS = 12000
const BUBBLE_BREAK_JITTER_MS = 6000
const BUBBLE_HOVER_GRACE_MS = 750

/**
 * Periodically surfaces random reviews for the currently expanded project
 * in the middle of the interactive preview viewport as a soft floating bubble.
 */
function ProjectPreviewReviewBubble({ projectReviews = [], onOpenAllReviews }) {
  const [bubble, setBubble] = useState(null)
  const timersRef = useRef([])
  const lastIdRef = useRef(null)
  const hoveredRef = useRef(false)
  const popoverOpenRef = useRef(false)
  const pendingLeaveRef = useRef(false)
  const bubbleKeyRef = useRef(0)

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current = []
  }, [])

  const pickRandomReview = useCallback(() => {
    if (!projectReviews.length) return null
    if (projectReviews.length === 1) return projectReviews[0]
    const pool = projectReviews.filter((r) => r.id !== lastIdRef.current)
    const candidates = pool.length > 0 ? pool : projectReviews
    return candidates[Math.floor(Math.random() * candidates.length)]
  }, [projectReviews])

  const scheduleNextCycleRef = useRef(null)

  const dismissBubble = useCallback(() => {
    clearTimers()
    pendingLeaveRef.current = false
    setBubble((prev) => (prev ? { ...prev, phase: 'leaving' } : null))
    const cleanupId = window.setTimeout(() => {
      setBubble(null)
      const gapMs =
        BUBBLE_BREAK_MIN_MS + Math.floor(Math.random() * BUBBLE_BREAK_JITTER_MS)
      const nextId = window.setTimeout(() => {
        scheduleNextCycleRef.current?.()
      }, gapMs)
      timersRef.current.push(nextId)
    }, BUBBLE_FADE_OUT_MS)
    timersRef.current.push(cleanupId)
  }, [clearTimers])

  const showRandomBubble = useCallback(() => {
    const nextReview = pickRandomReview()
    if (!nextReview) return
    lastIdRef.current = nextReview.id
    bubbleKeyRef.current += 1
    pendingLeaveRef.current = false
    setBubble({
      review: nextReview,
      phase: 'visible',
      key: bubbleKeyRef.current,
    })

    const holdId = window.setTimeout(() => {
      if (hoveredRef.current || popoverOpenRef.current) {
        pendingLeaveRef.current = true
      } else {
        dismissBubble()
      }
    }, BUBBLE_VISIBLE_DURATION_MS)
    timersRef.current.push(holdId)
  }, [dismissBubble, pickRandomReview])

  useEffect(() => {
    scheduleNextCycleRef.current = showRandomBubble
  }, [showRandomBubble])

  useEffect(() => {
    if (typeof window === 'undefined' || projectReviews.length === 0) {
      return undefined
    }

    const initialId = window.setTimeout(() => {
      showRandomBubble()
    }, BUBBLE_INITIAL_DELAY_MS)
    timersRef.current.push(initialId)

    return () => {
      clearTimers()
    }
  }, [clearTimers, projectReviews, showRandomBubble])

  const handleMouseEnter = () => {
    hoveredRef.current = true
  }

  const handleMouseLeave = () => {
    hoveredRef.current = false
    if (pendingLeaveRef.current && !popoverOpenRef.current) {
      pendingLeaveRef.current = false
      const graceId = window.setTimeout(() => {
        if (!hoveredRef.current && !popoverOpenRef.current) {
          dismissBubble()
        }
      }, BUBBLE_HOVER_GRACE_MS)
      timersRef.current.push(graceId)
    }
  }

  const handlePopoverVisibilityChange = useCallback(
    (open) => {
      popoverOpenRef.current = open
      if (!open && pendingLeaveRef.current && !hoveredRef.current) {
        pendingLeaveRef.current = false
        const graceId = window.setTimeout(() => {
          if (!hoveredRef.current && !popoverOpenRef.current) {
            dismissBubble()
          }
        }, BUBBLE_HOVER_GRACE_MS)
        timersRef.current.push(graceId)
      }
    },
    [dismissBubble]
  )

  if (!bubble || !bubble.review) return null

  const { review, phase, key } = bubble
  const metaParts = [review.reviewerRole, review.relationship].filter(Boolean)

  return (
    <div
      className="project-review-bubble-layer"
      aria-live="polite"
      aria-atomic="true"
    >
      <aside
        key={key}
        className={`project-review-bubble is-${phase}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        aria-label={`Review by ${review.reviewerName}`}
      >
        <div className="project-review-bubble-top">
          <span className="project-review-bubble-kicker">
            <span className="project-review-bubble-dot" aria-hidden="true" />
            <span>PROJECT REVIEW</span>
          </span>

          <div className="project-review-bubble-top-right">
            <StarDisplay rating={review.rating} size="sm" />
            <button
              type="button"
              className="project-review-bubble-dismiss"
              onClick={dismissBubble}
              aria-label="Dismiss floating review"
            >
              ✕
            </button>
          </div>
        </div>

        <p className="project-review-bubble-quote">
          &ldquo;{review.comment}&rdquo;
        </p>

        <div className="project-review-bubble-author">
          <ProjectCommentAvatar
            review={review}
            size="xs"
            className="project-review-bubble-avatar"
            onPopoverVisibilityChange={handlePopoverVisibilityChange}
          />
          <div className="project-review-bubble-author-text">
            <div className="project-review-bubble-name-row">
              <strong>{review.reviewerName}</strong>
              {review.verified && (
                <span className="project-comment-verified">
                  ✓ {review.verifiedLabel || 'Verified'}
                </span>
              )}
            </div>
            {metaParts.length > 0 && (
              <span className="project-review-bubble-role">
                {metaParts.join(' · ')}
              </span>
            )}
          </div>
          {onOpenAllReviews && projectReviews.length > 0 && (
            <button
              type="button"
              className="project-review-bubble-all-btn"
              onClick={(e) => {
                e.stopPropagation()
                dismissBubble()
                onOpenAllReviews()
              }}
            >
              All ({projectReviews.length})
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}

export function ProjectPreviewModal({
  project,
  reviews = [],
  onClose,
  onReviewProject,
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
}) {
  const [viewportMode, setViewportMode] = useState('desktop')
  const [loadedId, setLoadedId] = useState(null)
  const [showReviewsPanel, setShowReviewsPanel] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const modalRef = useRef(null)
  const closeButtonRef = useRef(null)
  const hasPoster = Boolean(project.previewImage)
  const isLoaded = hasPoster || loadedId === project.id
  const hostname = getPreviewHostname(project.liveUrl || project.title)

  const projectReviews = useMemo(() => {
    const matched = (reviews || []).filter(
      (review) =>
        review &&
        review.targetType === 'project' &&
        review.targetId === project.id
    )
    if (matched.length <= 1) return matched
    return [
      ...matched.filter((r) => r.featured),
      ...matched.filter((r) => !r.featured),
    ]
  }, [project.id, reviews])

  const averageRating = useMemo(() => {
    if (projectReviews.length === 0) return 0
    const sum = projectReviews.reduce(
      (acc, r) => acc + Number(r.rating || 0),
      0
    )
    return Number((sum / projectReviews.length).toFixed(1))
  }, [projectReviews])

  const manageableById = useManageableReviews(projectReviews)

  useModalFocusTrap({
    isOpen: Boolean(project),
    containerRef: modalRef,
    initialFocusRef: closeButtonRef,
    onClose: () => {
      if (
        typeof document !== 'undefined' &&
        document.querySelector('.review-modal-backdrop')
      ) {
        return
      }
      onClose?.()
    },
  })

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
        className="project-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-modal-title"
        tabIndex={-1}
      >
        <div className="project-modal-header">
          <div className="project-modal-title-group">
            {project.isLive && (
              <span className="project-modal-live-pill">LIVE</span>
            )}
            <h3 id="project-modal-title">{project.title}</h3>
            <span className="project-modal-url" title={project.liveUrl}>
              {hostname}
            </span>
          </div>

          <div className="project-modal-actions">
            <button
              type="button"
              className={`project-modal-reviews-btn${showReviewsPanel ? ' is-active' : ''}`}
              aria-expanded={showReviewsPanel}
              onClick={() => setShowReviewsPanel((prev) => !prev)}
            >
              <span aria-hidden="true">
                {projectReviews.length > 0 ? '★' : '☆'}
              </span>
              <span>
                {projectReviews.length > 0
                  ? `${averageRating.toFixed(1)} (${projectReviews.length})`
                  : 'Reviews'}
              </span>
            </button>

            {!hasPoster && (
              <div
                className="project-modal-viewport-toggle"
                role="group"
                aria-label="Preview viewport size"
              >
                <button
                  type="button"
                  className={viewportMode === 'desktop' ? 'active' : ''}
                  aria-pressed={viewportMode === 'desktop'}
                  onClick={() => setViewportMode('desktop')}
                >
                  Desktop
                </button>
                <button
                  type="button"
                  className={viewportMode === 'mobile' ? 'active' : ''}
                  aria-pressed={viewportMode === 'mobile'}
                  onClick={() => setViewportMode('mobile')}
                >
                  Mobile
                </button>
              </div>
            )}

            {project.liveUrl && (
              <a
                href={project.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="project-modal-open-link"
              >
                <span>Open site</span>
                <span aria-hidden="true">↗</span>
              </a>
            )}

            <button
              ref={closeButtonRef}
              type="button"
              className="project-modal-close"
              onClick={onClose}
              aria-label="Close site preview"
            >
              ✕
            </button>
          </div>
        </div>

        <div
          className={`project-modal-body${!hasPoster && viewportMode === 'mobile' ? ' is-mobile' : ''}${showReviewsPanel ? ' has-reviews-open' : ''}`}
        >
          <div
            className={`project-modal-stage${!hasPoster && viewportMode === 'mobile' ? ' is-mobile' : ''}${hasPoster ? ' is-poster' : ''}`}
          >
            {hasPoster ? (
              <div className="project-modal-poster-stage">
                <div className="project-modal-poster-media">
                  <img
                    src={project.previewImage}
                    alt={`${project.title} platform preview`}
                    className="project-modal-poster-img"
                  />
                </div>
                <div className="project-modal-poster-content">
                  {project.tagline && (
                    <p className="project-modal-poster-tagline">
                      {project.tagline}
                    </p>
                  )}
                  <p className="project-modal-poster-desc">
                    {project.description}
                  </p>
                  {Array.isArray(project.tags) && project.tags.length > 0 && (
                    <div className="project-tags project-modal-poster-tags">
                      {project.tags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                  )}
                  <div className="project-modal-poster-actions">
                    {project.liveUrl && (
                      <a
                        href={project.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="primary-button"
                      >
                        <span>Launch Live Platform</span>
                        <span aria-hidden="true"> ↗</span>
                      </a>
                    )}
                    <span className="project-modal-poster-security-note">
                      Security-isolated platform (<code>X-Frame-Options: DENY</code>) — opens directly in a dedicated tab.
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {!isLoaded && (
                  <div className="project-preview-loading" aria-hidden="true">
                    Loading interactive preview...
                  </div>
                )}
                <iframe
                  src={project.liveUrl}
                  title={`${project.title} interactive site preview`}
                  onLoad={() => setLoadedId(project.id)}
                  className={`project-modal-iframe${isLoaded ? ' is-loaded' : ''}`}
                />
              </>
            )}

            {projectReviews.length > 0 && !showReviewsPanel && (
              <ProjectPreviewReviewBubble
                projectReviews={projectReviews}
                onOpenAllReviews={() => setShowReviewsPanel(true)}
              />
            )}
          </div>

          {showReviewsPanel && (
            <aside
              className="project-modal-reviews-panel"
              aria-label={`Reviews for ${project.title}`}
            >
              <div className="project-modal-reviews-head">
                <div className="project-modal-reviews-heading">
                  <span className="project-comments-title">
                    {project.title} Reviews ({projectReviews.length})
                  </span>
                  {projectReviews.length > 0 && (
                    <span className="project-modal-reviews-avg">
                      ★ {averageRating.toFixed(1)} avg
                    </span>
                  )}
                </div>

                <div className="project-modal-reviews-controls">
                  {onReviewProject && (
                    <button
                      type="button"
                      className="project-review-action"
                      onClick={(e) => onReviewProject(project.id, e.currentTarget)}
                    >
                      + Review
                    </button>
                  )}
                  <button
                    type="button"
                    className="project-modal-close"
                    onClick={() => setShowReviewsPanel(false)}
                    aria-label="Close project reviews panel"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="project-modal-reviews-body">
                {projectReviews.length === 0 ? (
                  <div className="project-comments-empty">
                    <p>
                      No reviews for {project.title} yet. Be the first to share
                      your experience!
                    </p>
                    {onReviewProject && (
                      <button
                        type="button"
                        className="project-review-action"
                        onClick={(e) =>
                          onReviewProject(project.id, e.currentTarget)
                        }
                      >
                        + Write First Review
                      </button>
                    )}
                  </div>
                ) : (
                  <ProjectReviewList
                    projectReviews={projectReviews}
                    manageableById={manageableById}
                    confirmDeleteId={confirmDeleteId}
                    setConfirmDeleteId={setConfirmDeleteId}
                    deletingReviewId={deletingReviewId}
                    onEditReview={onEditReview}
                    onDeleteReview={onDeleteReview}
                  />
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  )

  if (typeof document === 'undefined') {
    return modalContent
  }

  return createPortal(modalContent, document.body)
}
