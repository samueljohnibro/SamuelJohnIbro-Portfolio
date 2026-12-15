import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useManageableReviews } from '../hooks/useManageableReviews.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import {
  checkUrlEmbeddable,
  doesDeviceSupportLiveFrames,
  getCachedEmbedResult,
} from '../utils/frameSupport.js'
import {
  normalizeAssetUrl,
  useImageBrokenCheck,
} from '../utils/imageFallback.js'
import {
  defaultCryptoRandom,
  drawNextRandomReview,
} from '../utils/reviewDisplay.js'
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
  const cleanUrl = String(url || '').trim()
  const cleanPosterUrl = normalizeAssetUrl(previewImage)
  const [failedPosterUrl, setFailedPosterUrl] = useState('')
  const posterImgRef = useRef(null)
  const hasPoster = Boolean(cleanPosterUrl && failedPosterUrl !== cleanPosterUrl)
  const handlePosterBroken = useCallback(() => {
    if (cleanPosterUrl) setFailedPosterUrl(cleanPosterUrl)
  }, [cleanPosterUrl])
  useImageBrokenCheck(
    posterImgRef,
    hasPoster ? cleanPosterUrl : '',
    handlePosterBroken
  )
  const [deviceBlockedFrames, setDeviceBlockedFrames] = useState(false)
  const framesSupported = !deviceBlockedFrames
  const [shouldLoadFrame, setShouldLoadFrame] = useState(false)
  const [probeState, setProbeState] = useState(null)
  const [frameState, setFrameState] = useState(null)
  const [isInteractive, setIsInteractive] = useState(false)
  const containerRef = useRef(null)
  const settleTimerRef = useRef(null)
  const settleRafRef = useRef(null)

  const cachedProbe = cleanUrl ? getCachedEmbedResult(cleanUrl) : null
  const activeProbe =
    cleanUrl && probeState?.url === cleanUrl
      ? probeState
      : cachedProbe
        ? { url: cleanUrl, ...cachedProbe }
        : null

  const embedAllowed = Boolean(framesSupported && cleanUrl && activeProbe?.embeddable)
  const embedBlocked = Boolean(
    cleanUrl && (deviceBlockedFrames || (activeProbe && !activeProbe.embeddable))
  )
  const hasFrameFailed = Boolean(cleanUrl && frameState?.url === cleanUrl && frameState.failed)
  const isFrameReady = Boolean(
    embedAllowed &&
      !hasFrameFailed &&
      frameState?.url === cleanUrl &&
      frameState.ready
  )
  const shouldMountIframe = Boolean(
    shouldLoadFrame && embedAllowed && !hasFrameFailed && (!isPaused || isFrameReady)
  )
  const isCardInteractive = Boolean(isInteractive && isFrameReady && !isPaused)

  const hostname = getPreviewHostname(cleanUrl || previewImage || title)

  useEffect(() => {
    if (!cleanUrl || !framesSupported) return undefined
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
  }, [cleanUrl, framesSupported])

  useEffect(() => {
    if (!shouldLoadFrame || !cleanUrl || !framesSupported) return undefined
    let active = true

    if (!doesDeviceSupportLiveFrames()) {
      Promise.resolve().then(() => {
        if (active) setDeviceBlockedFrames(true)
      })
      return () => {
        active = false
      }
    }

    checkUrlEmbeddable(cleanUrl).then((res) => {
      if (!active) return
      setProbeState({
        url: cleanUrl,
        embeddable: Boolean(res?.embeddable),
        reason: res?.reason || '',
      })
    })

    return () => {
      active = false
    }
  }, [cleanUrl, framesSupported, shouldLoadFrame])

  useEffect(() => {
    if (!shouldMountIframe || isFrameReady || hasFrameFailed) return undefined
    const timeoutId = window.setTimeout(() => {
      setFrameState({ url: cleanUrl, ready: false, failed: true })
    }, 25000)
    return () => window.clearTimeout(timeoutId)
  }, [cleanUrl, hasFrameFailed, isFrameReady, shouldMountIframe])

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
      if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    }
  }, [])

  const handleIframeLoad = () => {
    if (!cleanUrl) return
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
    if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      settleRafRef.current = window.requestAnimationFrame(() => {
        setFrameState({ url: cleanUrl, ready: true, failed: false })
      })
    }, 550)
  }

  const handleIframeError = () => {
    if (!cleanUrl) return
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
    if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    setFrameState({ url: cleanUrl, ready: false, failed: true })
  }

  const handleExpand = (event) => {
    setIsInteractive(false)
    onExpand(event.currentTarget)
  }

  let hintLabel = 'Interactive preview ⤢'
  if (isFrameReady) {
    hintLabel = 'Live interactive preview ⤢'
  } else if (hasPoster && (embedBlocked || hasFrameFailed)) {
    hintLabel = 'Platform overview ⤢'
  }

  return (
    <div
      ref={containerRef}
      className={`project-preview${isCardInteractive ? ' is-interactive' : ''}`}
    >
      <div className="project-preview-bar">
        <div className="project-preview-meta">
          <div className="project-preview-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          {isFrameReady && (
            <span
              className="project-preview-live-dot"
              title="Live interactive website loaded"
              aria-hidden="true"
            />
          )}
          <span className="project-preview-url" title={cleanUrl || title}>
            {hostname}
          </span>
        </div>

        <div className="project-preview-bar-actions">
          {isFrameReady && (
            <button
              type="button"
              className={`project-preview-interact${isCardInteractive ? ' is-active' : ''}`}
              aria-pressed={isCardInteractive}
              onClick={() => setIsInteractive((prev) => !prev)}
              aria-label={
                isCardInteractive
                  ? `Exit interactive mode for ${title}`
                  : `Interact directly with ${title} live preview`
              }
            >
              <span className="project-preview-interact-dot" aria-hidden="true" />
              <span>{isCardInteractive ? 'Exit Interact' : 'Interact'}</span>
            </button>
          )}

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
      </div>

      <div className="project-preview-viewport">
        {!hasPoster && !isPaused && !isFrameReady && (
          <div className="project-preview-loading" aria-hidden="true">
            Loading live preview...
          </div>
        )}

        <div
          className={`project-preview-frame${isCardInteractive ? ' is-interactive' : ''}`}
        >
          {hasPoster && (
            <img
              ref={posterImgRef}
              src={cleanPosterUrl}
              alt={`${title} platform preview`}
              loading="lazy"
              decoding="async"
              className="project-preview-image"
              onError={handlePosterBroken}
            />
          )}

          {shouldMountIframe && (
            <iframe
              src={cleanUrl}
              title={`${title} site preview`}
              loading="lazy"
              scrolling={isCardInteractive ? 'yes' : 'no'}
              tabIndex={isCardInteractive ? 0 : -1}
              aria-hidden={!isCardInteractive}
              onLoad={handleIframeLoad}
              onError={handleIframeError}
              className={`project-preview-iframe${hasPoster ? ' is-overlay' : ''}${isFrameReady ? ' is-loaded' : ''}`}
            />
          )}
        </div>

        {!isCardInteractive && (
          <button
            type="button"
            className="project-preview-trigger"
            onClick={handleExpand}
            aria-label={`Open interactive preview of ${title}`}
          >
            <span className="project-preview-hint">{hintLabel}</span>
          </button>
        )}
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
const BUBBLE_LAST_FIRST_STORAGE_KEY = 'sji_preview_bubble_last_first_v1'
const lastInitialBubbleIdByProject = new Map()

function readPreviousInitialBubbleId(projectId) {
  if (!projectId) return null
  if (lastInitialBubbleIdByProject.has(projectId)) {
    return lastInitialBubbleIdByProject.get(projectId)
  }
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(BUBBLE_LAST_FIRST_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed[projectId] === 'string'
    ) {
      lastInitialBubbleIdByProject.set(projectId, parsed[projectId])
      return parsed[projectId]
    }
  } catch {
    // Ignore storage restriction errors in private contexts
  }
  return null
}

function writePreviousInitialBubbleId(projectId, reviewId) {
  if (!projectId || !reviewId) return
  lastInitialBubbleIdByProject.set(projectId, reviewId)
  if (typeof window === 'undefined') return
  try {
    const raw = window.sessionStorage.getItem(BUBBLE_LAST_FIRST_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    const next = parsed && typeof parsed === 'object' ? { ...parsed } : {}
    next[projectId] = reviewId
    window.sessionStorage.setItem(
      BUBBLE_LAST_FIRST_STORAGE_KEY,
      JSON.stringify(next)
    )
  } catch {
    // Ignore storage restriction errors in private contexts
  }
}

/**
 * Periodically surfaces reviews in a Fisher-Yates randomized order for the
 * currently expanded project in the middle of the interactive preview viewport
 * as a soft floating bubble.
 */
function ProjectPreviewReviewBubble({
  projectReviews = [],
  onDrawNextReview,
  onOpenAllReviews,
}) {
  const [bubble, setBubble] = useState(null)
  const timersRef = useRef([])
  const hoveredRef = useRef(false)
  const popoverOpenRef = useRef(false)
  const pendingLeaveRef = useRef(false)
  const bubbleKeyRef = useRef(0)

  const hasReviews = projectReviews.length > 0

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current = []
  }, [])

  const scheduleNextCycleRef = useRef(null)

  const dismissBubble = useCallback(() => {
    clearTimers()
    pendingLeaveRef.current = false
    setBubble((prev) => (prev ? { ...prev, phase: 'leaving' } : null))
    const cleanupId = window.setTimeout(() => {
      setBubble(null)
      const gapMs =
        BUBBLE_BREAK_MIN_MS +
        Math.floor(defaultCryptoRandom() * BUBBLE_BREAK_JITTER_MS)
      const nextId = window.setTimeout(() => {
        scheduleNextCycleRef.current?.()
      }, gapMs)
      timersRef.current.push(nextId)
    }, BUBBLE_FADE_OUT_MS)
    timersRef.current.push(cleanupId)
  }, [clearTimers])

  const showRandomBubble = useCallback(() => {
    const nextReview = onDrawNextReview?.()
    if (!nextReview) return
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
  }, [dismissBubble, onDrawNextReview])

  useEffect(() => {
    scheduleNextCycleRef.current = showRandomBubble
  }, [showRandomBubble])

  useEffect(() => {
    if (typeof window === 'undefined' || !hasReviews) {
      return undefined
    }

    const initialId = window.setTimeout(() => {
      showRandomBubble()
    }, BUBBLE_INITIAL_DELAY_MS)
    timersRef.current.push(initialId)

    return () => {
      clearTimers()
    }
  }, [clearTimers, hasReviews, showRandomBubble])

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

  const liveReview =
    projectReviews.find((item) => item?.id === bubble.review.id) || bubble.review
  const { phase, key } = bubble
  const metaParts = [liveReview.reviewerRole, liveReview.relationship].filter(
    Boolean
  )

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
        aria-label={`Review by ${liveReview.reviewerName}`}
      >
        <div className="project-review-bubble-top">
          <span className="project-review-bubble-kicker">
            <span className="project-review-bubble-dot" aria-hidden="true" />
            <span>PROJECT REVIEW</span>
          </span>

          <div className="project-review-bubble-top-right">
            <StarDisplay rating={liveReview.rating} size="sm" />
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
          &ldquo;{liveReview.comment}&rdquo;
        </p>

        <div className="project-review-bubble-author">
          <ProjectCommentAvatar
            review={liveReview}
            size="xs"
            className="project-review-bubble-avatar"
            onPopoverVisibilityChange={handlePopoverVisibilityChange}
          />
          <div className="project-review-bubble-author-text">
            <div className="project-review-bubble-name-row">
              <strong>{liveReview.reviewerName}</strong>
              {liveReview.verified && (
                <span className="project-comment-verified">
                  ✓ {liveReview.verifiedLabel || 'Verified'}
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
                clearTimers()
                setBubble(null)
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
  const targetUrl = String(project.liveUrl || '').trim()
  const cleanModalPosterUrl = normalizeAssetUrl(project.previewImage)
  const [failedModalPosterUrl, setFailedModalPosterUrl] = useState('')
  const modalPosterImgRef = useRef(null)
  const hasPoster = Boolean(
    cleanModalPosterUrl && failedModalPosterUrl !== cleanModalPosterUrl
  )
  const handleModalPosterBroken = useCallback(() => {
    if (cleanModalPosterUrl) setFailedModalPosterUrl(cleanModalPosterUrl)
  }, [cleanModalPosterUrl])
  useImageBrokenCheck(
    modalPosterImgRef,
    hasPoster ? cleanModalPosterUrl : '',
    handleModalPosterBroken
  )
  const framesSupported = doesDeviceSupportLiveFrames()

  const [viewportMode, setViewportMode] = useState('desktop')
  const [probeState, setProbeState] = useState(null)
  const [frameState, setFrameState] = useState(null)
  const [showReviewsPanel, setShowReviewsPanel] = useState(false)
  const modalRef = useRef(null)
  const closeButtonRef = useRef(null)
  const settleTimerRef = useRef(null)
  const settleRafRef = useRef(null)
  const bubbleDeckRef = useRef({
    queueIds: [],
    lastShownId: null,
    recordedFirst: false,
  })
  const projectReviewsRef = useRef([])

  const cachedProbe = targetUrl ? getCachedEmbedResult(targetUrl) : null
  const activeProbe =
    targetUrl && probeState?.url === targetUrl
      ? probeState
      : cachedProbe
        ? { url: targetUrl, ...cachedProbe }
        : null

  const embedAllowed = Boolean(framesSupported && targetUrl && activeProbe?.embeddable)
  const embedBlocked = Boolean(
    !targetUrl || !framesSupported || (activeProbe && !activeProbe.embeddable)
  )
  const hasFrameFailed = Boolean(targetUrl && frameState?.url === targetUrl && frameState.failed)
  const isFrameReady = Boolean(
    embedAllowed && !hasFrameFailed && frameState?.url === targetUrl && frameState.ready
  )
  const showPosterOnly = Boolean(hasPoster && (embedBlocked || hasFrameFailed))
  const canRenderInteractiveIframe = Boolean(embedAllowed && !hasFrameFailed && !showPosterOnly)
  const hostname = getPreviewHostname(targetUrl || project.title)

  useEffect(() => {
    if (!targetUrl || !framesSupported) return undefined
    let active = true
    checkUrlEmbeddable(targetUrl).then((res) => {
      if (!active) return
      setProbeState({
        url: targetUrl,
        embeddable: Boolean(res?.embeddable),
        reason: res?.reason || '',
      })
    })
    return () => {
      active = false
    }
  }, [framesSupported, targetUrl])

  useEffect(() => {
    if (!canRenderInteractiveIframe || isFrameReady || hasFrameFailed) return undefined
    const timeoutId = window.setTimeout(() => {
      setFrameState({ url: targetUrl, ready: false, failed: true })
    }, 25000)
    return () => window.clearTimeout(timeoutId)
  }, [canRenderInteractiveIframe, hasFrameFailed, isFrameReady, targetUrl])

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
      if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    }
  }, [])

  const handleModalIframeLoad = () => {
    if (!targetUrl) return
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
    if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      settleRafRef.current = window.requestAnimationFrame(() => {
        setFrameState({ url: targetUrl, ready: true, failed: false })
      })
    }, 450)
  }

  const handleModalIframeError = () => {
    if (!targetUrl) return
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current)
    if (settleRafRef.current) window.cancelAnimationFrame(settleRafRef.current)
    setFrameState({ url: targetUrl, ready: false, failed: true })
  }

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

  useEffect(() => {
    projectReviewsRef.current = projectReviews
  }, [projectReviews])

  const drawNextBubbleReview = useCallback(() => {
    const currentReviews = projectReviewsRef.current || []
    if (!currentReviews.length) return null
    const deck = bubbleDeckRef.current
    const previousInitialId =
      !deck.recordedFirst && !deck.lastShownId
        ? readPreviousInitialBubbleId(project.id)
        : null
    const { review, nextQueueIds, nextLastShownId } = drawNextRandomReview(
      currentReviews,
      {
        queueIds: deck.queueIds,
        lastShownId: deck.lastShownId,
        avoidFirstId: previousInitialId,
      }
    )
    deck.queueIds = nextQueueIds
    deck.lastShownId = nextLastShownId
    if (review && !deck.recordedFirst) {
      deck.recordedFirst = true
      writePreviousInitialBubbleId(project.id, review.id)
    }
    return review
  }, [project.id])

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

            {!showPosterOnly && (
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
          className={`project-modal-body${!showPosterOnly && viewportMode === 'mobile' ? ' is-mobile' : ''}${showReviewsPanel ? ' has-reviews-open' : ''}`}
        >
          <div
            className={`project-modal-stage${!showPosterOnly && viewportMode === 'mobile' ? ' is-mobile' : ''}${showPosterOnly ? ' is-poster' : ''}`}
          >
            {showPosterOnly ? (
              <div className="project-modal-poster-stage">
                {hasPoster && (
                  <div className="project-modal-poster-media">
                    <img
                      ref={modalPosterImgRef}
                      src={cleanModalPosterUrl}
                      alt={`${project.title} platform preview`}
                      className="project-modal-poster-img"
                      onError={handleModalPosterBroken}
                    />
                  </div>
                )}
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
                    {embedAllowed && hasFrameFailed && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setFrameState(null)}
                      >
                        Retry Live Interactive Mode
                      </button>
                    )}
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
                      {activeProbe?.reason === 'x_frame_options_deny' ||
                      activeProbe?.reason === 'csp_frame_ancestors_none' ||
                      activeProbe?.reason === 'csp_frame_ancestors_blocked' ? (
                        <>
                          Security-isolated platform (<code>X-Frame-Options: DENY</code>) — opens directly in a dedicated tab.
                        </>
                      ) : !framesSupported ? (
                        'Data-saver mode active — displaying lightweight snapshot; open live site in a dedicated tab.'
                      ) : (
                        'Showing crisp snapshot preview — opens directly in a dedicated tab.'
                      )}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {hasPoster ? (
                  <div
                    className={`project-modal-loading-poster${isFrameReady ? ' is-hidden' : ''}`}
                    aria-hidden={isFrameReady}
                  >
                    <img
                      ref={modalPosterImgRef}
                      src={cleanModalPosterUrl}
                      alt={`${project.title} platform preview`}
                      className="project-modal-loading-poster-img"
                      onError={handleModalPosterBroken}
                    />
                    {!isFrameReady && (
                      <div className="project-modal-loading-pill">
                        <span className="project-modal-loading-dot" aria-hidden="true" />
                        <span>Loading interactive live site...</span>
                      </div>
                    )}
                  </div>
                ) : (
                  !isFrameReady && (
                    <div className="project-preview-loading" aria-hidden="true">
                      Loading interactive preview...
                    </div>
                  )
                )}
                {canRenderInteractiveIframe && (
                  <iframe
                    src={targetUrl}
                    title={`${project.title} interactive site preview`}
                    onLoad={handleModalIframeLoad}
                    onError={handleModalIframeError}
                    className={`project-modal-iframe${hasPoster ? ' is-overlay' : ''}${isFrameReady ? ' is-loaded' : ''}`}
                  />
                )}
              </>
            )}

            {projectReviews.length > 0 && !showReviewsPanel && (
              <ProjectPreviewReviewBubble
                projectReviews={projectReviews}
                onDrawNextReview={drawNextBubbleReview}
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
                      className="project-review-action project-write-review-cta"
                      onClick={(e) => onReviewProject(project.id, e.currentTarget)}
                      aria-label={`Write a review for ${project.title}`}
                    >
                      <span className="project-write-review-icon" aria-hidden="true">
                        ★
                      </span>
                      <span>Write Review</span>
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
                        className="project-review-action project-write-review-cta"
                        onClick={(e) =>
                          onReviewProject(project.id, e.currentTarget)
                        }
                        aria-label={`Write the first review for ${project.title}`}
                      >
                        <span className="project-write-review-icon" aria-hidden="true">
                          ★
                        </span>
                        <span>Write First Review</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <ProjectReviewList
                    projectReviews={projectReviews}
                    manageableById={manageableById}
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
