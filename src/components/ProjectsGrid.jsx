import { useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import {
  buildProjectDirectUrl,
  buildProjectReviewUrl,
  composeBatchProjectShareMessages,
  formatMailtoUrl,
  formatReviewDate,
  formatWhatsappUrl,
  getReviewerInitials,
} from '../data/reviewsMeta.js'
import { useMasonryGrid } from '../hooks/useMasonryGrid.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import { StarDisplay } from './StarRating.jsx'

function ProjectShareModal({ project, onClose, onReviewProject }) {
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
              className="project-review-action is-subtle"
              onClick={() => {
                onClose()
                onReviewProject?.(project.id)
              }}
            >
              + Rate &amp; Review This Project Yourself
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
  const [shareModalProject, setShareModalProject] = useState(null)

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

                      <button
                        type="button"
                        className="project-review-action project-review-share-action"
                        onClick={() => setShareModalProject(project)}
                        title={`Share review invitation for ${project.title}`}
                      >
                        <span aria-hidden="true">↗</span>
                        <span>Share</span>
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

                      <button
                        type="button"
                        className="project-review-action is-subtle project-review-share-action"
                        onClick={() => setShareModalProject(project)}
                        title={`Share review invitation for ${project.title}`}
                      >
                        <span aria-hidden="true">↗</span>
                        <span>Share</span>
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

      {shareModalProject && (
        <ProjectShareModal
          project={shareModalProject}
          onClose={() => setShareModalProject(null)}
          onReviewProject={onReviewProject}
        />
      )}
    </div>
  )
}
