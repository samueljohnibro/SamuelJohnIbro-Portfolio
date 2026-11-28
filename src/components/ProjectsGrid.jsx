import { useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import { formatReviewDate, getReviewerInitials } from '../data/reviewsMeta.js'
import { useMasonryGrid } from '../hooks/useMasonryGrid.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import { StarDisplay } from './StarRating.jsx'

function ProjectCommentAvatar({ review }) {
  const [failedUrl, setFailedUrl] = useState('')
  const showImage = Boolean(review?.avatarUrl && failedUrl !== review.avatarUrl)
  const initials = getReviewerInitials(review?.reviewerName)

  return (
    <div className="project-comment-avatar" aria-hidden="true">
      {showImage ? (
        <img
          src={review.avatarUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(review.avatarUrl)}
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  )
}

export function ProjectsGrid({
  projects,
  isPreviewModalOpen,
  onOpenPreview,
  showReviewsIntegration = true,
  reviews = [],
  reviewsByTarget = {},
  expandedReviewProjects = {},
  onToggleProjectReviews,
  onViewProjectReviews,
  onReviewProject,
  experiencesByProject = {},
  onSelectExperience,
}) {
  const gridRef = useRef(null)

  const reviewsGroupedByProject = useMemo(() => {
    const map = {}
    for (const review of reviews || []) {
      if (!review || review.targetType !== 'project' || !review.targetId) continue
      if (!map[review.targetId]) map[review.targetId] = []
      map[review.targetId].push(review)
    }
    return map
  }, [reviews])

  useMasonryGrid({
    gridRef,
    cardSelector: ':scope > .project-card',
    gapCssVar: '--projects-gap',
    defaultGap: 18,
    items: projects,
  })

  return (
    <div ref={gridRef} className="projects-grid">
      {projects.map((project) => {
        const liveUrl = project.liveUrl || project.url || null
        const isLive = isProjectLive(project)
        const showPreview = Boolean(liveUrl) && project.showPreview !== false
        const reviewStats = reviewsByTarget?.[project.id] || null
        const projectReviews = reviewsGroupedByProject[project.id] || []
        const reviewCount = projectReviews.length || reviewStats?.count || 0
        const averageRating =
          reviewStats?.average ||
          (projectReviews.length > 0
            ? Number(
                (
                  projectReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
                  projectReviews.length
                ).toFixed(1)
              )
            : 0)
        const isReviewsExpanded = Boolean(expandedReviewProjects?.[project.id])
        const commentsDrawerId = `project-comments-${project.id}`
        const linkedExperiences = Array.isArray(experiencesByProject?.[project.id])
          ? experiencesByProject[project.id]
          : []

        return (
          <article
            key={project.id}
            id={`project-${project.id}`}
            className={`project-card${isLive ? ' is-live-project' : ' is-dev-project'}`}
          >
            <div className="project-top">
              <p className="project-number">{project.number}</p>

              <span
                className={`project-status${isLive ? ' status-live' : ''}`}
              >
                {project.status}
              </span>
            </div>

            <ProjectLogo item={project} fallbackUrl={liveUrl || ''} />

            <h3>{project.title}</h3>

            {showPreview ? (
              <ProjectSitePreview
                title={project.title}
                url={liveUrl}
                isPaused={isPreviewModalOpen}
                onExpand={(triggerEl) =>
                  onOpenPreview({ ...project, liveUrl, isLive }, triggerEl)
                }
              />
            ) : (
              !isLive && (
                <div className="project-blueprint-stage" aria-hidden="true">
                  <div className="project-blueprint-grid" />
                  <div className="project-blueprint-meta">
                    <span className="project-blueprint-pill">
                      <span className="project-blueprint-dot" />
                      <span>{project.status || 'IN DEVELOPMENT'}</span>
                    </span>
                    <span className="project-blueprint-caption">
                      {project.developmentNote || 'Architecture & engineering build'}
                    </span>
                  </div>
                </div>
              )
            )}

            <p>{project.description}</p>

            {Array.isArray(project.tags) && project.tags.length > 0 && (
              <div className="project-tags">
                {project.tags.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            )}

            {linkedExperiences.length > 0 && (
              <div className="project-experience-links" aria-label="Related professional experience">
                <span className="project-experience-caption">Experience</span>
                <div className="project-experience-chips">
                  {linkedExperiences.map((exp) => (
                    <button
                      key={exp.id}
                      type="button"
                      className="project-experience-chip"
                      onClick={() => onSelectExperience?.(exp.id)}
                      title={`Jump to ${exp.title}${exp.organization ? ` at ${exp.organization}` : ''}`}
                    >
                      <span>{exp.title}</span>
                      {exp.organization && (
                        <span className="project-experience-org">
                          · {exp.organization}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {liveUrl ? (
              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fixroom-live-link"
                aria-label={
                  project.liveAriaLabel || `Open ${project.title} live project`
                }
              >
                <span>{project.liveLabel || 'VIEW LIVE PROJECT'}</span>

                <span className="fixroom-live-arrow" aria-hidden="true">
                  ↗
                </span>
              </a>
            ) : (
              project.developmentNote && (
                <p className="project-development-note">
                  {project.developmentNote}
                </p>
              )
            )}

            {showReviewsIntegration && (
              <>
                <div className="project-review-bar">
                  {reviewCount > 0 ? (
                    <>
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

                      <button
                        type="button"
                        className="project-review-action"
                        onClick={(e) =>
                          onReviewProject?.(project.id, e.currentTarget)
                        }
                      >
                        + Review
                      </button>
                    </>
                  ) : (
                    <>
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

                      <button
                        type="button"
                        className="project-review-action is-subtle"
                        onClick={(e) =>
                          onReviewProject?.(project.id, e.currentTarget)
                        }
                      >
                        <span aria-hidden="true">☆</span>
                        <span>Rate &amp; review</span>
                      </button>
                    </>
                  )}
                </div>

                {isReviewsExpanded && (
                  <div
                    id={commentsDrawerId}
                    className="project-comments-drawer"
                    role="region"
                    aria-label={`Reviews and comments for ${project.title}`}
                  >
                    <div className="project-comments-head">
                      <span className="project-comments-title">
                        Project Comments ({projectReviews.length})
                      </span>
                      {projectReviews.length > 0 && (
                        <button
                          type="button"
                          className="project-comments-jump"
                          onClick={() => onViewProjectReviews?.(project.id)}
                        >
                          All in Reviews ↓
                        </button>
                      )}
                    </div>

                    {projectReviews.length === 0 ? (
                      <div className="project-comments-empty">
                        <p>
                          No reviews for {project.title} yet. Be the first to
                          share your experience!
                        </p>
                        <button
                          type="button"
                          className="project-review-action"
                          onClick={(e) =>
                            onReviewProject?.(project.id, e.currentTarget)
                          }
                        >
                          + Write First Review
                        </button>
                      </div>
                    ) : (
                      <ul className="project-comment-list">
                        {projectReviews.map((review) => (
                          <li key={review.id} className="project-comment-item">
                            <div className="project-comment-header">
                              <ProjectCommentAvatar review={review} />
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

                            <p className="project-comment-body">{review.comment}</p>

                            {Array.isArray(review.profiles) &&
                              review.profiles.length > 0 && (
                                <div className="project-comment-profiles">
                                  {review.profiles.map((prof, pIdx) => (
                                    <a
                                      key={`${review.id}-cp-${pIdx}`}
                                      href={prof.url}
                                      target="_blank"
                                      rel="noopener noreferrer nofollow ugc"
                                      className="project-comment-profile-chip"
                                    >
                                      {prof.label || prof.display} ↗
                                    </a>
                                  ))}
                                </div>
                              )}

                            {review.ownerReply && (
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
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}
