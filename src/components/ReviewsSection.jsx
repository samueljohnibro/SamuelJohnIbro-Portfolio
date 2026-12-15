import { useMemo, useState } from 'react'
import {
  formatRemainingSeconds,
  formatReviewDate,
} from '../data/reviewsMeta.js'
import { useManageableReviews } from '../hooks/useManageableReviews.js'
import {
  DEFAULT_COLLAPSED_REVIEWS_LIMIT,
  getVisibleReviewsWindow,
} from '../utils/reviewDisplay.js'
import { ReviewAuthorAvatar } from './ReviewAuthorAvatar.jsx'
import { StarDisplay } from './StarRating.jsx'
import { useConfirmDialog } from './confirmDialogContext.js'

export function ReviewsSection({
  sectionConfig,
  projects = [],
  reviews = [],
  summary,
  activeFilter = 'all',
  onChangeFilter,
  onOpenWriteReview,
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
  actionFeedback = null,
  onDismissFeedback,
  loading = false,
}) {
  const [sortBy, setSortBy] = useState('featured')
  const [ratingFilter, setRatingFilter] = useState(null)
  const [expandedScopeKey, setExpandedScopeKey] = useState(null)
  const { confirmDialog } = useConfirmDialog()
  const manageableById = useManageableReviews(reviews)
  const filterScopeKey = `${activeFilter}|${ratingFilter ?? 'any'}|${sortBy}`
  const reviewsExpanded = expandedScopeKey === filterScopeKey

  const totalCount = Number(summary?.totalCount || 0)
  const averageRating = Number(summary?.averageRating || 0)
  const verifiedCount = Number(summary?.verifiedCount || 0)
  const distribution = summary?.distribution || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  const byTarget = summary?.byTarget || {}

  const filteredReviews = useMemo(() => {
    const base = reviews.filter((review) => {
      if (activeFilter === 'overall') {
        if (review.targetType !== 'overall' && review.targetId !== 'overall') {
          return false
        }
      } else if (activeFilter !== 'all') {
        if (review.targetId !== activeFilter) {
          return false
        }
      }

      if (ratingFilter !== null && Number(review.rating) !== ratingFilter) {
        return false
      }
      return true
    })

    const sorted = [...base]
    sorted.sort((a, b) => {
      if (sortBy === 'featured') {
        if (Boolean(a.featured) !== Boolean(b.featured)) {
          return a.featured ? -1 : 1
        }
      } else if (sortBy === 'highest') {
        if (Number(a.rating) !== Number(b.rating)) {
          return Number(b.rating) - Number(a.rating)
        }
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })
    return sorted
  }, [reviews, activeFilter, ratingFilter, sortBy])

  const reviewsWindow = useMemo(
    () =>
      getVisibleReviewsWindow(filteredReviews, {
        expanded: reviewsExpanded,
        collapsedLimit: DEFAULT_COLLAPSED_REVIEWS_LIMIT,
      }),
    [filteredReviews, reviewsExpanded]
  )

  const activeFilterProject =
    activeFilter !== 'all' && activeFilter !== 'overall'
      ? projects.find((p) => p.id === activeFilter) || null
      : null

  const writeTarget = activeFilterProject ? activeFilterProject.id : 'overall'

  return (
    <section
      id="reviews"
      className="section reviews-section"
      aria-labelledby="reviews-heading"
    >
      <p className="section-label" data-reveal="up" data-reveal-order="1">
        {sectionConfig?.label || '07 — REVIEWS'}
      </p>
      <h2 id="reviews-heading" data-reveal="up" data-reveal-order="2">
        {sectionConfig?.heading || 'What people say.'}
      </h2>

      {sectionConfig?.intro && (
        <p className="reviews-section-intro" data-reveal="up" data-reveal-order="3">
          {sectionConfig.intro}
        </p>
      )}

      <div className="reviews-overview-card" data-reveal="up">
        <div className="reviews-score-block">
          <div className="reviews-score-number-row">
            <span className="reviews-score-big">
              {totalCount > 0 ? averageRating.toFixed(1) : '—'}
            </span>
            <span className="reviews-score-denom">/ 5.0</span>
          </div>

          <StarDisplay
            rating={averageRating}
            size="lg"
            label={
              totalCount > 0
                ? `Average rating ${averageRating.toFixed(1)} out of 5 across ${totalCount} reviews`
                : 'No ratings submitted yet'
            }
          />

          <p className="reviews-score-meta">
            {totalCount > 0 ? (
              <>
                Based on <strong>{totalCount}</strong>{' '}
                {totalCount === 1 ? 'review' : 'reviews'}
                {verifiedCount > 0 && ` · ${verifiedCount} verified`}
              </>
            ) : (
              'Open for collaborator, client & user feedback'
            )}
          </p>
        </div>

        <div className="reviews-distribution" aria-label="Rating distribution">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = Number(distribution[star] || 0)
            const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0
            const isSelected = ratingFilter === star
            return (
              <button
                key={star}
                type="button"
                className={`reviews-dist-row${isSelected ? ' is-selected' : ''}`}
                disabled={count === 0 && !isSelected}
                onClick={() =>
                  setRatingFilter((prev) => (prev === star ? null : star))
                }
                aria-pressed={isSelected}
                aria-label={`Filter by ${star} star reviews (${count})`}
              >
                <span className="reviews-dist-label">{star} ★</span>
                <span className="reviews-dist-bar">
                  <span
                    className="reviews-dist-fill"
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="reviews-dist-count">{count}</span>
              </button>
            )
          })}
        </div>

        <div className="reviews-cta-block">
          <button
            type="button"
            className="primary-button reviews-write-btn"
            onClick={(e) => onOpenWriteReview(writeTarget, e.currentTarget)}
          >
            <span>★ Write a Review</span>
          </button>
          <p className="reviews-cta-hint">
            No sign-up needed. Leave a quick rating and tag your profile so
            visitors can see who you are.
          </p>
        </div>
      </div>

      <div className="reviews-toolbar" data-reveal="soft">
        <div
          className="reviews-filter-pills"
          role="tablist"
          aria-label="Filter reviews by scope"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'all'}
            className={`reviews-filter-pill${activeFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => onChangeFilter('all')}
          >
            <span>All</span>
            <span className="reviews-pill-count">{totalCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'overall'}
            className={`reviews-filter-pill${activeFilter === 'overall' ? ' is-active' : ''}`}
            onClick={() => onChangeFilter('overall')}
          >
            <span>Overall · Samuel</span>
            <span className="reviews-pill-count">
              {byTarget.overall?.count || 0}
            </span>
          </button>

          {projects.map((project) => {
            const stats = byTarget[project.id]
            return (
              <button
                key={project.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === project.id}
                className={`reviews-filter-pill${activeFilter === project.id ? ' is-active' : ''}`}
                onClick={() => onChangeFilter(project.id)}
              >
                <span>{project.title}</span>
                {stats?.count > 0 ? (
                  <span className="reviews-pill-count">
                    ★ {stats.average.toFixed(1)} · {stats.count}
                  </span>
                ) : (
                  <span className="reviews-pill-count">0</span>
                )}
              </button>
            )
          })}
        </div>

        <div className="reviews-sort-controls">
          {ratingFilter !== null && (
            <button
              type="button"
              className="reviews-clear-star-chip"
              onClick={() => setRatingFilter(null)}
            >
              <span>{ratingFilter}★ only</span>
              <span aria-hidden="true">✕</span>
            </button>
          )}

          <label htmlFor="reviews-sort-select" className="sr-only">
            Sort reviews
          </label>
          <select
            id="reviews-sort-select"
            className="reviews-sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="featured">Featured &amp; Newest</option>
            <option value="newest">Newest First</option>
            <option value="highest">Highest Rated</option>
          </select>
        </div>
      </div>

      {actionFeedback?.text && (
        <div
          className={`reviews-action-feedback${actionFeedback.type === 'error' ? ' is-error' : ' is-success'}`}
          role={actionFeedback.type === 'error' ? 'alert' : 'status'}
        >
          <span>{actionFeedback.text}</span>
          {onDismissFeedback && (
            <button
              type="button"
              className="reviews-action-feedback-close"
              onClick={onDismissFeedback}
              aria-label="Dismiss message"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="reviews-empty-card" data-reveal="up">
          <p className="reviews-empty-title">Loading reviews...</p>
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="reviews-empty-card" data-reveal="up">
          <div className="reviews-empty-stars" aria-hidden="true">
            ★★★★★
          </div>
          <h3>
            {totalCount === 0
              ? 'Be the first to leave a review'
              : activeFilterProject
                ? `No reviews for ${activeFilterProject.title} yet`
                : 'No reviews match this filter'}
          </h3>
          <p>
            {totalCount === 0
              ? 'Worked with me, attended my AWS cloud training, or tried one of my apps? Drop a quick review and tag your profile.'
              : 'Share your experience or clear the active filter to browse other reviews.'}
          </p>
          <div className="reviews-empty-actions">
            <button
              type="button"
              className="primary-button"
              onClick={(e) => onOpenWriteReview(writeTarget, e.currentTarget)}
            >
              {activeFilterProject
                ? `Review ${activeFilterProject.title} ★`
                : 'Write a Review ★'}
            </button>
            {(activeFilter !== 'all' || ratingFilter !== null) && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  onChangeFilter('all')
                  setRatingFilter(null)
                }}
              >
                Show All Reviews
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div id="reviews-cards-grid" className="reviews-grid">
            {reviewsWindow.visibleItems.map((review) => {
            const isOverall =
              review.targetType === 'overall' || review.targetId === 'overall'
            const paragraphs = String(review.comment || '')
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean)
            const manageInfo = manageableById[review.id] || null
            const isDeleting = deletingReviewId === review.id

            return (
              <article
                key={review.id}
                className={`review-card${review.featured ? ' is-featured' : ''}`}
                data-reveal="up"
              >
                <div className="review-card-top">
                  <div className="review-card-badges">
                    <button
                      type="button"
                      className={`review-scope-badge${isOverall ? ' is-overall' : ' is-project'}`}
                      onClick={() =>
                        onChangeFilter(isOverall ? 'overall' : review.targetId)
                      }
                      title={`Filter reviews for ${review.targetTitle}`}
                    >
                      {isOverall ? 'Overall · Samuel' : `Project · ${review.targetTitle}`}
                    </button>

                    {review.verified && (
                      <span className="review-verified-badge">
                        <span aria-hidden="true">✓</span>
                        <span>{review.verifiedLabel || 'Verified'}</span>
                      </span>
                    )}

                    {review.featured && (
                      <span className="review-featured-badge">★ Featured</span>
                    )}
                  </div>

                  <div className="review-card-rating-meta">
                    <StarDisplay rating={review.rating} size="sm" />
                    <time
                      dateTime={review.createdAt}
                      className="review-card-date"
                    >
                      {formatReviewDate(review.createdAt)}
                    </time>
                  </div>
                </div>

                <blockquote className="review-card-quote">
                  {paragraphs.map((para, pIdx) => (
                    <p key={pIdx}>{para}</p>
                  ))}
                </blockquote>

                <div className="review-card-author-block">
                  <div className="review-author-row">
                    <ReviewAuthorAvatar review={review} size="md" />

                    <div className="review-author-meta">
                      <div className="review-author-name-line">
                        <strong>{review.reviewerName}</strong>
                        {review.relationship && (
                          <span className="review-relationship-tag">
                            {review.relationship}
                          </span>
                        )}
                      </div>
                      {review.reviewerRole && (
                        <p className="review-author-role">
                          {review.reviewerRole}
                        </p>
                      )}
                    </div>
                  </div>

                  {manageInfo && (
                    <div className="review-client-manage-bar">
                      <span className="review-countdown-pill">
                        <span className="countdown-pulse" aria-hidden="true" />
                        <span>
                          Editable for{' '}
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
                </div>

                {review.ownerReply && (
                  <div className="review-owner-reply">
                    <div className="review-owner-reply-head">
                      <span>Reply from Samuel John-Ibro</span>
                      {review.ownerReplyAt && (
                        <time dateTime={review.ownerReplyAt}>
                          {formatReviewDate(review.ownerReplyAt)}
                        </time>
                      )}
                    </div>
                    <p>{review.ownerReply}</p>
                  </div>
                )}
              </article>
            )
          })}
          </div>

          {reviewsWindow.hasOverflow && (
            <div className="reviews-expand-bar" data-reveal="soft">
              <span className="reviews-expand-status">
                Showing {reviewsWindow.visibleItems.length} of{' '}
                {reviewsWindow.totalCount} reviews
              </span>
              <button
                type="button"
                className="secondary-button reviews-expand-btn"
                aria-expanded={reviewsWindow.isExpanded}
                aria-controls="reviews-cards-grid"
                onClick={() => {
                  const nextExpanded = !reviewsWindow.isExpanded
                  setExpandedScopeKey(nextExpanded ? filterScopeKey : null)
                  if (!nextExpanded && typeof document !== 'undefined') {
                    document
                      .getElementById('reviews')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                }}
              >
                <span>
                  {reviewsWindow.isExpanded
                    ? `Hide list (Show ${reviewsWindow.collapsedLimit})`
                    : `Expand list (+${reviewsWindow.hiddenCount} more)`}
                </span>
                <span aria-hidden="true">
                  {reviewsWindow.isExpanded ? '↑' : '↓'}
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
