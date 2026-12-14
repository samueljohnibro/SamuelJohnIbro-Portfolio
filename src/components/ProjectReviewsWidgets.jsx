import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildProjectDirectUrl,
  buildProjectReviewUrl,
  composeBatchProjectShareMessages,
  formatMailtoUrl,
  formatRemainingSeconds,
  formatReviewDate,
  formatWhatsappUrl,
} from '../data/reviewsMeta.js'
import { useManageableReviews } from '../hooks/useManageableReviews.js'
import { ReviewAuthorAvatar } from './ReviewAuthorAvatar.jsx'
import { StarDisplay } from './StarRating.jsx'
import { useConfirmDialog } from './confirmDialogContext.js'

export function ProjectCommentAvatar({
  review,
  size = 'sm',
  className = '',
  onPopoverVisibilityChange,
}) {
  return (
    <ReviewAuthorAvatar
      review={review}
      size={size}
      className={className}
      onPopoverVisibilityChange={onPopoverVisibilityChange}
    />
  )
}

export function ProjectShareModal({ project, onClose, onReviewProject }) {
  const [namesInput, setNamesInput] = useState('')
  const [activeTab, setActiveTab] = useState('0')
  const [toastMsg, setToastMsg] = useState('')
  const modalRef = useRef(null)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const reviewUrl = buildProjectReviewUrl(origin, project.id)
  const directUrl = project.liveUrl || buildProjectDirectUrl(origin, project.id)

  const messages = useMemo(() => {
    return composeBatchProjectShareMessages({
      names: namesInput,
      projectTitle: project.title,
      projectUrl: directUrl,
      reviewUrl,
      portfolioProjectUrl: buildProjectDirectUrl(origin, project.id),
      senderName: 'Samuel John-Ibro',
    })
  }, [namesInput, project.title, directUrl, reviewUrl, origin, project.id])

  const copyWithFeedback = (text, label = 'Copied to clipboard!') => {
    if (!text) return
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setToastMsg(label)
        setTimeout(() => setToastMsg(''), 2600)
      })
      .catch(() => {})
  }

  const copyAllMessages = () => {
    const combined = messages
      .map((m, i) => {
        const recipient = m.recipientName || `Recipient ${i + 1}`
        return `=== For ${recipient} ===\n${m.shareMessage}`
      })
      .join('\n\n' + '='.repeat(32) + '\n\n')
    copyWithFeedback(
      combined,
      `Copied all ${messages.length} personalized messages!`
    )
  }

  const selectedIndex =
    activeTab === 'all'
      ? 0
      : Math.min(Number(activeTab) || 0, messages.length - 1)
  const currentMsg = messages[selectedIndex] || messages[0]

  return (
    <div
      className="modal-backdrop review-modal-backdrop is-open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-container review-modal project-share-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className="modal-kicker">PROJECT REVIEW INVITATION</span>
            <h3 id="share-modal-title">Share {project.title} for Reviews</h3>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close share dialog"
          >
            ✕
          </button>
        </div>

        <div className="modal-body review-modal-body project-share-modal-body">
          <div className="review-project-welcome-banner">
            <strong>Welcome! Share your review for {project.title}</strong>
            <span>
              Invite clients, peers, or collaborators you worked with to share their review for <strong>{project.title}</strong>. Each person gets a personalized message with a direct link straight to this project&apos;s review section — no login required.
            </span>
            <div className="review-welcome-project-links">
              {project.liveUrl && (
                <a
                  href={project.liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="review-welcome-project-link"
                >
                  Open live project ↗
                </a>
              )}
              <span className="project-status status-live">{project.status}</span>
            </div>
          </div>

          <div className="project-share-field">
            <label
              className="project-share-label"
              htmlFor="project-share-collaborators-input"
            >
              <span>Clients / Collaborators You Worked With (Names)</span>
              <span className="project-share-hint-inline">
                Enter names (separated by commas or new lines). A personalized welcoming message will be generated for each!
              </span>
            </label>
            <textarea
              id="project-share-collaborators-input"
              className="review-textarea project-share-textarea"
              rows={2}
              value={namesInput}
              onChange={(e) => {
                setNamesInput(e.target.value)
                setActiveTab('0')
              }}
              placeholder="e.g. Alex Vance, Sandra Day, John Doe"
            />
          </div>

          {messages.length > 1 && (
            <div
              className="project-share-tabs"
              role="tablist"
              aria-label="Personalized recipients"
            >
              <button
                type="button"
                className={`project-share-tab${activeTab === 'all' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('all')}
              >
                All Recipients ({messages.length})
              </button>
              {messages.map((m, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`project-share-tab${activeTab === String(idx) ? ' is-active' : ''}`}
                  onClick={() => setActiveTab(String(idx))}
                >
                  {m.recipientName || `Recipient ${idx + 1}`}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'all' && messages.length > 1 ? (
            <div className="project-share-all-stack">
              <div className="project-share-all-toolbar">
                <span>{messages.length} personalized messages ready to send:</span>
                <button
                  type="button"
                  className="primary-button project-share-btn"
                  onClick={copyAllMessages}
                >
                  Copy All {messages.length} Messages
                </button>
              </div>

              <div className="project-share-cards-grid">
                {messages.map((msg, idx) => (
                  <div key={idx} className="project-share-card">
                    <div className="project-share-card-head">
                      <strong>{msg.recipientName}</strong>
                      <span className="project-share-card-sub">Personalized message</span>
                    </div>
                    <pre className="project-share-code-preview">{msg.shareMessage}</pre>
                    <div className="project-share-card-actions">
                      <button
                        type="button"
                        className="project-review-action"
                        onClick={() =>
                          copyWithFeedback(
                            msg.shareMessage,
                            `Copied message for ${msg.recipientName}!`
                          )
                        }
                      >
                        Copy Message
                      </button>
                      <a
                        href={formatWhatsappUrl({ message: msg.shareMessage })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="project-review-action is-subtle"
                      >
                        WhatsApp ↗
                      </a>
                      <a
                        href={formatMailtoUrl({
                          subject: msg.subject,
                          body: msg.shareMessage,
                        })}
                        className="project-review-action is-subtle"
                      >
                        Email ↗
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="project-share-single-view">
              <div className="project-share-field">
                <div className="project-share-label">
                  <span>
                    {currentMsg.recipientName
                      ? `Welcoming Message for ${currentMsg.recipientName}`
                      : 'Welcoming Review Invitation Message'}
                  </span>
                  <span className="project-share-hint-inline">
                    Ready to copy or send straight to your client
                  </span>
                </div>
                <textarea
                  className="review-textarea project-share-msg-preview"
                  rows={6}
                  readOnly
                  value={currentMsg.shareMessage}
                />
              </div>

              <div className="project-share-actions-row">
                <button
                  type="button"
                  className="primary-button project-share-main-btn"
                  onClick={() =>
                    copyWithFeedback(
                      currentMsg.shareMessage,
                      `Copied welcome message for ${currentMsg.recipientName || project.title}!`
                    )
                  }
                >
                  Copy Message &amp; Link
                </button>

                {typeof navigator !== 'undefined' &&
                  typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        navigator
                          .share({
                            title: currentMsg.subject,
                            text: currentMsg.shareMessage,
                            url: currentMsg.reviewUrl,
                          })
                          .catch(() => {})
                      }}
                    >
                      Share via Device...
                    </button>
                  )}

                <a
                  href={formatWhatsappUrl({ message: currentMsg.shareMessage })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-button"
                >
                  WhatsApp ↗
                </a>

                <a
                  href={formatMailtoUrl({
                    subject: currentMsg.subject,
                    body: currentMsg.shareMessage,
                  })}
                  className="secondary-button"
                >
                  Email ↗
                </a>
              </div>
            </div>
          )}

          <div className="project-share-links-group">
            <div className="project-share-field">
              <label
                className="project-share-label"
                htmlFor={`direct-review-link-${project.id}`}
              >
                Direct Review Section Link for {project.title}
              </label>
              <div className="project-share-link-input-row">
                <input
                  id={`direct-review-link-${project.id}`}
                  type="text"
                  className="review-input"
                  readOnly
                  value={reviewUrl}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    copyWithFeedback(reviewUrl, 'Copied project review link!')
                  }
                >
                  Copy
                </button>
              </div>
            </div>

            <div className="project-share-field">
              <label
                className="project-share-label"
                htmlFor={`direct-project-link-${project.id}`}
              >
                Direct Project Page Link
              </label>
              <div className="project-share-link-input-row">
                <input
                  id={`direct-project-link-${project.id}`}
                  type="text"
                  className="review-input"
                  readOnly
                  value={directUrl}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    copyWithFeedback(directUrl, 'Copied direct project link!')
                  }
                >
                  Copy
                </button>
              </div>
            </div>
          </div>

          <div className="project-share-bottom-bar">
            <button
              type="button"
              className="project-review-action project-write-review-cta"
              onClick={() => {
                onClose()
                onReviewProject?.(project.id)
              }}
            >
              <span className="project-write-review-icon" aria-hidden="true">
                ★
              </span>
              <span>Write Review Yourself</span>
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
            >
              Done
            </button>
          </div>

          {toastMsg && (
            <div className="project-share-toast" role="status">
              ✓ {toastMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function ProjectReviewList({
  projectReviews = [],
  manageableById = {},
  deletingReviewId = null,
  onEditReview,
  onDeleteReview,
  compact = false,
  listClassName = 'project-comment-list',
}) {
  const { confirmDialog } = useConfirmDialog()
  return (
    <ul className={listClassName}>
      {projectReviews.map((review) => {
        const manageInfo = manageableById[review.id] || null
        const isDeleting = deletingReviewId === review.id
        return (
          <li
            key={review.id}
            className={`project-comment-item${compact ? ' is-compact' : ''}`}
          >
            <div className="project-comment-header">
              <ProjectCommentAvatar review={review} size="sm" />
              <div className="project-comment-author">
                <div className="project-comment-name-row">
                  <strong>{review.reviewerName}</strong>
                  {review.verified && (
                    <span
                      className="project-comment-verified"
                      title={review.verifiedLabel || 'Verified'}
                    >
                      ✓ {review.verifiedLabel || 'Verified'}
                    </span>
                  )}
                </div>
                {(review.reviewerRole || review.relationship) && (
                  <span className="project-comment-role">
                    {[review.reviewerRole, review.relationship]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
              <div className="project-comment-meta">
                <StarDisplay rating={review.rating} size="sm" />
                <time dateTime={review.createdAt}>
                  {formatReviewDate(review.createdAt)}
                </time>
              </div>
            </div>

            <p className={`project-comment-body${compact ? ' is-clamped' : ''}`}>
              {review.comment}
            </p>

            {compact && review.ownerReply && (
              <span className="project-comment-reply-pill">
                ↳ Samuel replied
              </span>
            )}

            {manageInfo && (
              <div className="review-client-manage-bar project-comment-manage-bar">
                <span className="review-countdown-pill">
                  <span className="countdown-pulse" aria-hidden="true" />
                  <span>
                    Editable{' '}
                    <strong>
                      {formatRemainingSeconds(manageInfo.remainingSec)}
                    </strong>
                  </span>
                </span>

                <div className="review-client-btns">
                  <button
                    type="button"
                    className="review-client-btn review-btn-edit"
                    onClick={(e) =>
                      onEditReview?.(
                        review,
                        manageInfo.editToken,
                        e.currentTarget
                      )
                    }
                    disabled={isDeleting}
                  >
                    ✎ Edit
                  </button>
                  <button
                    type="button"
                    className="review-client-btn review-btn-delete"
                    onClick={async () => {
                      const confirmed = await confirmDialog({
                        kicker: 'Delete Review',
                        title: 'Delete your review?',
                        message:
                          'This permanently removes your review from the portfolio.',
                        confirmLabel: isDeleting
                          ? 'Deleting...'
                          : 'Delete Review',
                        cancelLabel: 'Keep Review',
                        tone: 'danger',
                      })
                      if (confirmed) {
                        await onDeleteReview?.(review, manageInfo.editToken)
                      }
                    }}
                    disabled={isDeleting}
                  >
                    {isDeleting ? 'Deleting...' : '🗑 Delete'}
                  </button>
                </div>
              </div>
            )}

            {!compact && review.ownerReply && (
              <div className="project-comment-reply">
                <div className="project-comment-reply-head">
                  <span>↳ Samuel John-Ibro</span>
                  {review.ownerReplyAt && (
                    <time dateTime={review.ownerReplyAt}>
                      {formatReviewDate(review.ownerReplyAt)}
                    </time>
                  )}
                </div>
                <p>{review.ownerReply}</p>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function orderProjectReviews(projectReviews = []) {
  if (!Array.isArray(projectReviews) || projectReviews.length <= 1) {
    return projectReviews || []
  }
  const featured = projectReviews.filter((r) => r?.featured)
  const regular = projectReviews.filter((r) => !r?.featured)
  return [...featured, ...regular]
}

export function ProjectShowcaseReviewsSheet({
  id,
  project,
  projectReviews = [],
  reviewCount = 0,
  averageRating = 0,
  onClose,
  onViewProjectReviews,
  onReviewProject,
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
}) {
  const sheetRef = useRef(null)
  const scrollRef = useRef(null)
  const [scrollHints, setScrollHints] = useState({
    hasMoreAbove: false,
    hasMoreBelow: false,
  })

  const orderedReviews = useMemo(
    () => orderProjectReviews(projectReviews),
    [projectReviews]
  )
  const manageableById = useManageableReviews(orderedReviews)

  const updateScrollHints = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const hasMoreAbove = el.scrollTop > 8
    const hasMoreBelow = el.scrollTop + el.clientHeight < el.scrollHeight - 8
    setScrollHints((prev) =>
      prev.hasMoreAbove === hasMoreAbove && prev.hasMoreBelow === hasMoreBelow
        ? prev
        : { hasMoreAbove, hasMoreBelow }
    )
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof window === 'undefined') return undefined
    const rafId = window.requestAnimationFrame(updateScrollHints)
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(updateScrollHints)
      observer.observe(el)
      if (el.firstElementChild) observer.observe(el.firstElementChild)
    }
    window.addEventListener('resize', updateScrollHints)
    return () => {
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', updateScrollHints)
    }
  }, [orderedReviews.length, updateScrollHints])

  useEffect(() => {
    const sheet = sheetRef.current
    const scroller = scrollRef.current
    if (!sheet || !scroller) return undefined

    const handleWheel = (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1
      if (!canScroll) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (!scroller.contains(event.target)) {
        scroller.scrollTop += event.deltaY
        event.preventDefault()
        event.stopPropagation()
        return
      }

      const atTop = scroller.scrollTop <= 0
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault()
      }
      event.stopPropagation()
    }

    let touchStartY = null

    const handleTouchStart = (event) => {
      if (event.touches.length > 1) {
        touchStartY = null
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (event.touches.length === 1) {
        touchStartY = event.touches[0].clientY
      }
    }

    const handleTouchMove = (event) => {
      if (event.touches.length > 1) {
        touchStartY = null
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (touchStartY === null || event.touches.length !== 1) return
      const currentY = event.touches[0].clientY
      const deltaY = touchStartY - currentY
      touchStartY = currentY

      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1
      if (!canScroll || !scroller.contains(event.target)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      const atTop = scroller.scrollTop <= 0
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      if ((deltaY < 0 && atTop) || (deltaY > 0 && atBottom)) {
        event.preventDefault()
      }
      event.stopPropagation()
    }

    const handleTouchEnd = () => {
      touchStartY = null
    }

    sheet.addEventListener('wheel', handleWheel, { passive: false })
    sheet.addEventListener('touchstart', handleTouchStart, { passive: false })
    sheet.addEventListener('touchmove', handleTouchMove, { passive: false })
    sheet.addEventListener('touchend', handleTouchEnd, { passive: true })
    sheet.addEventListener('touchcancel', handleTouchEnd, { passive: true })
    return () => {
      sheet.removeEventListener('wheel', handleWheel)
      sheet.removeEventListener('touchstart', handleTouchStart)
      sheet.removeEventListener('touchmove', handleTouchMove)
      sheet.removeEventListener('touchend', handleTouchEnd)
      sheet.removeEventListener('touchcancel', handleTouchEnd)
    }
  }, [])

  return (
    <div
      ref={sheetRef}
      id={id}
      className="project-deck-reviews-sheet"
      role="region"
      aria-label={`Reviews and comments for ${project.title}`}
    >
      <div className="project-deck-reviews-head">
        <div className="project-deck-reviews-heading">
          <div className="project-deck-reviews-title-row">
            <span className="project-comments-title">
              Project Reviews ({orderedReviews.length})
            </span>
            {reviewCount > 0 && (
              <span className="project-deck-reviews-rating-chip">
                ★ {averageRating.toFixed(1)}
              </span>
            )}
          </div>
          <span className="project-deck-reviews-sub">{project.title}</span>
        </div>

        <div className="project-deck-reviews-controls">
          {orderedReviews.length > 0 && (
            <button
              type="button"
              className="project-comments-jump"
              onClick={() => onViewProjectReviews?.(project.id)}
            >
              All in Reviews ↓
            </button>
          )}
          <button
            type="button"
            className="project-review-action project-write-review-cta"
            onClick={(e) => onReviewProject?.(project.id, e.currentTarget)}
            aria-label={`Write a review for ${project.title}`}
          >
            <span className="project-write-review-icon" aria-hidden="true">
              ★
            </span>
            <span>Write Review</span>
          </button>
          <button
            type="button"
            className="project-deck-reviews-close"
            onClick={onClose}
            aria-label={`Hide reviews for ${project.title}`}
          >
            <span>Show project</span>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className={`project-deck-reviews-scroll${scrollHints.hasMoreAbove ? ' has-more-above' : ''}${scrollHints.hasMoreBelow ? ' has-more-below' : ''}`}
        onScroll={updateScrollHints}
        tabIndex={0}
        aria-label={`Scrollable list of ${orderedReviews.length} reviews for ${project.title}`}
      >
        {orderedReviews.length === 0 ? (
          <div className="project-comments-empty is-showcase-empty">
            <p>
              No reviews for {project.title} yet. Be the first to share your
              experience!
            </p>
            <button
              type="button"
              className="project-review-action project-write-review-cta"
              onClick={(e) => onReviewProject?.(project.id, e.currentTarget)}
              aria-label={`Write the first review for ${project.title}`}
            >
              <span className="project-write-review-icon" aria-hidden="true">
                ★
              </span>
              <span>Write First Review</span>
            </button>
          </div>
        ) : (
          <ProjectReviewList
            projectReviews={orderedReviews}
            manageableById={manageableById}
            deletingReviewId={deletingReviewId}
            onEditReview={onEditReview}
            onDeleteReview={onDeleteReview}
            listClassName={`project-comment-list is-showcase-sheet${orderedReviews.length > 1 ? ' is-two-col' : ''}`}
          />
        )}
      </div>

      {scrollHints.hasMoreBelow && (
        <div className="project-deck-reviews-scroll-hint" aria-hidden="true">
          <span>Scroll for more reviews ↓</span>
        </div>
      )}
    </div>
  )
}

export function ProjectReviewsIntegration({
  project,
  projectReviews = [],
  reviewCount = 0,
  averageRating = 0,
  isReviewsExpanded = false,
  layout = 'grid',
  useShowcaseOverlay = false,
  drawerIdPrefix = 'project-comments',
  onToggleProjectReviews,
  onViewProjectReviews,
  onReviewProject,
  onShareProject,
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
}) {
  const commentsDrawerId = `${drawerIdPrefix}-${project.id}`
  const orderedReviews = useMemo(
    () => orderProjectReviews(projectReviews),
    [projectReviews]
  )

  const manageableById = useManageableReviews(orderedReviews)

  const isOverlayShowcase = layout === 'showcase' && useShowcaseOverlay
  const featuredTeaser = orderedReviews[0] || null
  const previewLimit = 1
  const previewReviews = orderedReviews.slice(0, previewLimit)
  const hasMoreOrLong =
    orderedReviews.length > previewLimit ||
    previewReviews.some(
      (r) => (r.comment?.length || 0) > 140 || Boolean(r.ownerReply)
    )

  return (
    <>
      <div
        className={`project-review-bar${layout === 'showcase' ? ' is-showcase' : ''}`}
      >
        <div className="project-review-bar-primary">
          {reviewCount > 0 ? (
            <button
              type="button"
              className={`project-review-pill${isReviewsExpanded ? ' is-expanded' : ''}`}
              onClick={() => onToggleProjectReviews?.(project.id)}
              aria-expanded={isReviewsExpanded}
              aria-controls={commentsDrawerId}
              aria-label={`${isReviewsExpanded ? 'Hide' : 'Expand'} ${reviewCount} reviews for ${project.title}, rated ${averageRating.toFixed(1)} out of 5`}
            >
              <span className="project-review-star" aria-hidden="true">
                ★
              </span>
              <span>
                {averageRating.toFixed(1)} ({reviewCount}{' '}
                {reviewCount === 1 ? 'review' : 'reviews'})
              </span>
              <span className="project-review-caret" aria-hidden="true">
                {isReviewsExpanded ? '▴' : '▾'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className={`project-review-action is-subtle${isReviewsExpanded ? ' is-expanded' : ''}`}
              onClick={() => onToggleProjectReviews?.(project.id)}
              aria-expanded={isReviewsExpanded}
              aria-controls={commentsDrawerId}
            >
              <span>0 comments</span>
              <span className="project-review-caret" aria-hidden="true">
                {isReviewsExpanded ? '▴' : '▾'}
              </span>
            </button>
          )}
        </div>

        {isOverlayShowcase && !isReviewsExpanded && featuredTeaser && (
          <button
            type="button"
            className="project-review-teaser"
            onClick={() => onToggleProjectReviews?.(project.id)}
            aria-expanded={false}
            aria-controls={commentsDrawerId}
            title={`Read ${orderedReviews.length === 1 ? 'review' : `all ${orderedReviews.length} reviews`} for ${project.title}`}
          >
            <span className="project-review-teaser-quote">
              &ldquo;{featuredTeaser.comment}&rdquo;
            </span>
            <span className="project-review-teaser-author">
              — {featuredTeaser.reviewerName}
            </span>
            <span className="project-review-teaser-cta">
              {orderedReviews.length > 1
                ? `View all ${orderedReviews.length} ▴`
                : 'Read ▴'}
            </span>
          </button>
        )}

        <div className="project-review-bar-actions">
          <button
            type="button"
            className="project-review-action project-write-review-cta"
            onClick={(e) => onReviewProject?.(project.id, e.currentTarget)}
            aria-label={`Write a review for ${project.title}`}
          >
            <span className="project-write-review-icon" aria-hidden="true">
              ★
            </span>
            <span>Write Review</span>
          </button>

          <button
            type="button"
            className="project-review-action is-subtle project-review-share-action"
            onClick={() => onShareProject?.(project)}
            title={`Share review invitation for ${project.title}`}
          >
            <span aria-hidden="true">↗</span>
            <span>Share</span>
          </button>
        </div>
      </div>

      {!isOverlayShowcase && orderedReviews.length > 0 && !isReviewsExpanded && (
        <div
          className={`project-inline-reviews${layout === 'showcase' ? ' is-showcase' : ''}`}
        >
          <ProjectReviewList
            projectReviews={previewReviews}
            manageableById={manageableById}
            deletingReviewId={deletingReviewId}
            onEditReview={onEditReview}
            onDeleteReview={onDeleteReview}
            compact
            listClassName="project-inline-review-list"
          />

          {hasMoreOrLong && (
            <button
              type="button"
              className="project-inline-reviews-more"
              onClick={() => onToggleProjectReviews?.(project.id)}
              aria-expanded={false}
              aria-controls={commentsDrawerId}
            >
              {orderedReviews.length > previewLimit
                ? `View all ${orderedReviews.length} reviews ▾`
                : 'Read full review ▾'}
            </button>
          )}
        </div>
      )}

      {!isOverlayShowcase && isReviewsExpanded && (
        <div
          id={commentsDrawerId}
          className="project-comments-drawer"
          role="region"
          aria-label={`Reviews and comments for ${project.title}`}
        >
          <div className="project-comments-head">
            <span className="project-comments-title">
              Project Reviews ({orderedReviews.length})
            </span>
            <div className="project-comments-head-actions">
              {orderedReviews.length > 0 && (
                <button
                  type="button"
                  className="project-comments-jump"
                  onClick={() => onViewProjectReviews?.(project.id)}
                >
                  All in Reviews ↓
                </button>
              )}
              <button
                type="button"
                className="project-comments-jump"
                onClick={() => onToggleProjectReviews?.(project.id)}
              >
                Show less ▴
              </button>
            </div>
          </div>

          {orderedReviews.length === 0 ? (
            <div className="project-comments-empty">
              <p>
                No reviews for {project.title} yet. Be the first to share your
                experience!
              </p>
              <button
                type="button"
                className="project-review-action project-write-review-cta"
                onClick={(e) => onReviewProject?.(project.id, e.currentTarget)}
                aria-label={`Write the first review for ${project.title}`}
              >
                <span className="project-write-review-icon" aria-hidden="true">
                  ★
                </span>
                <span>Write First Review</span>
              </button>
            </div>
          ) : (
            <ProjectReviewList
              projectReviews={orderedReviews}
              manageableById={manageableById}
              deletingReviewId={deletingReviewId}
              onEditReview={onEditReview}
              onDeleteReview={onDeleteReview}
            />
          )}
        </div>
      )}
    </>
  )
}
