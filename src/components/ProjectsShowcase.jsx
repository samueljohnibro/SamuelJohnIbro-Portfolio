import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import { getProjectReviewMeta } from '../data/reviewsMeta.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import {
  ProjectReviewsIntegration,
  ProjectShareModal,
} from './ProjectReviewsWidgets.jsx'

/**
 * Interactive stacked deck project showcase matching the editorial deck composition:
 * - Top numbered tab strip + `PROJECT X OF Y` counter + Prev/Next controls
 * - Layered 3D depth stack of background cards peeking above the active front card
 * - 2-column front card (left info/tags/CTAs + right live browser preview or blueprint stage)
 * - Responsive stacked vertical card layout on tablets/mobile + touch swipe + keyboard arrows
 */
export function ProjectsShowcase({
  projects = [],
  focusedProjectId = null,
  focusedProjectSignal = 0,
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
  const [selectedIndex, setSelectedIndex] = useState(() => {
    if (!focusedProjectId || !projects.length) return 0
    const idx = projects.findIndex((p) => p.id === focusedProjectId)
    return idx >= 0 ? idx : 0
  })
  const [shareModalProject, setShareModalProject] = useState(null)
  const swipeStartRef = useRef(null)
  const total = projects.length

  const safeIndex = total > 0 ? ((selectedIndex % total) + total) % total : 0

  useEffect(() => {
    if (!focusedProjectId || total === 0) return
    const idx = projects.findIndex((p) => p.id === focusedProjectId)
    if (idx >= 0) {
      const timer = window.setTimeout(() => {
        setSelectedIndex(idx)
      }, 0)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [focusedProjectId, focusedProjectSignal, projects, total])

  const reviewsGroupedByProject = useMemo(() => {
    const map = {}
    for (const review of reviews || []) {
      if (!review || review.targetType !== 'project' || !review.targetId) continue
      if (!map[review.targetId]) map[review.targetId] = []
      map[review.targetId].push(review)
    }
    return map
  }, [reviews])

  const goPrev = useCallback(() => {
    if (total <= 1) return
    setSelectedIndex((prev) => (prev - 1 + total) % total)
  }, [total])

  const goNext = useCallback(() => {
    if (total <= 1) return
    setSelectedIndex((prev) => (prev + 1) % total)
  }, [total])

  const handleStageKeyDown = (event) => {
    const tag = event.target?.tagName?.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goPrev()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      goNext()
    }
  }

  const handlePointerDown = (event) => {
    if (event.pointerType !== 'touch') return
    swipeStartRef.current = { x: event.clientX, y: event.clientY }
  }

  const handlePointerUp = (event) => {
    if (!swipeStartRef.current || event.pointerType !== 'touch') return
    const dx = event.clientX - swipeStartRef.current.x
    const dy = event.clientY - swipeStartRef.current.y
    swipeStartRef.current = null
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) goNext()
      else goPrev()
    }
  }

  if (total === 0) return null

  return (
    <div
      className="project-deck-shell"
      onKeyDown={handleStageKeyDown}
      role="region"
      aria-label="Interactive project showcase deck"
    >
      <div className="project-deck-toolbar">
        <div
          className="project-deck-tabs"
          role="tablist"
          aria-label="Select project"
        >
          {projects.map((proj, idx) => {
            const isCurrent = idx === safeIndex
            const projLive = isProjectLive(proj)
            const numLabel = proj.number || String(idx + 1).padStart(2, '0')
            return (
              <button
                key={proj.id}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                className={`project-deck-tab${isCurrent ? ' is-active' : ''}${projLive ? ' is-live' : ''}`}
                onClick={() => setSelectedIndex(idx)}
              >
                <span className="project-deck-tab-dot" aria-hidden="true" />
                <span className="project-deck-tab-num">{numLabel}</span>
                <span className="project-deck-tab-title">{proj.title}</span>
              </button>
            )
          })}
        </div>

        <div className="project-deck-pager">
          <span className="project-deck-counter" aria-live="polite">
            PROJECT {safeIndex + 1} OF {total}
          </span>
          {total > 1 && (
            <div className="project-deck-arrows">
              <button
                type="button"
                className="project-deck-arrow-btn"
                onClick={goPrev}
                aria-label="Previous project"
                title="Previous project (←)"
              >
                ‹
              </button>
              <button
                type="button"
                className="project-deck-arrow-btn"
                onClick={goNext}
                aria-label="Next project"
                title="Next project (→)"
              >
                ›
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        className={`project-deck-stage${total > 1 ? ' has-stack' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        {projects.map((project, idx) => {
          const offset = (idx - safeIndex + total) % total
          const isFront = offset === 0
          const isPeek1 = offset === 1
          const isPeek2 = offset === 2

          // Only render the front card + up to 2 stacked peeking cards behind it
          if (!isFront && !isPeek1 && !isPeek2) return null

          const liveUrl = project.liveUrl || project.url || null
          const isLive = isProjectLive(project)
          const showPreview = Boolean(liveUrl) && project.showPreview !== false
          const numLabel = project.number || String(idx + 1).padStart(2, '0')
          const { projectReviews, reviewCount, averageRating } = getProjectReviewMeta(
            project.id,
            reviewsGroupedByProject[project.id] || [],
            reviewsByTarget
          )
          const isReviewsExpanded = Boolean(expandedReviewProjects?.[project.id])
          const linkedExperiences = Array.isArray(experiencesByProject?.[project.id])
            ? experiencesByProject[project.id]
            : []

          const layerClass = isFront
            ? 'is-front'
            : isPeek1
              ? 'is-back-1'
              : 'is-back-2'

          return (
            <article
              key={project.id}
              id={isFront ? `project-${project.id}` : undefined}
              className={`project-deck-card ${layerClass}${isLive ? ' is-live-project' : ' is-dev-project'}`}
              aria-hidden={!isFront}
              onClick={!isFront ? () => setSelectedIndex(idx) : undefined}
              title={!isFront ? `Switch to ${project.title}` : undefined}
            >
              <div className="project-deck-card-header">
                <div className="project-deck-card-head-left">
                  <span className="project-deck-index">{numLabel}</span>
                  <span className={`project-status${isLive ? ' status-live' : ''}`}>
                    {isLive ? 'LIVE PRODUCTION' : project.status || 'IN DEVELOPMENT'}
                  </span>
                </div>

                <div className="project-deck-card-head-right">
                  {project.date && (
                    <span className="project-deck-meta-pill">{project.date}</span>
                  )}
                  <span className="project-deck-meta-pill">
                    {isLive ? 'PRODUCTION' : 'WORK IN PROGRESS'}
                  </span>
                </div>
              </div>

              {isFront && (
                <>
                  <div key={project.id} className="project-deck-body">
                    <div className="project-deck-info">
                      <div className="project-deck-brand-row">
                        <ProjectLogo
                          item={project}
                          fallbackUrl={liveUrl || ''}
                          className="project-logo project-deck-logo"
                          size={44}
                        />
                        <div className="project-deck-heading-wrap">
                          <span className="project-deck-kicker">
                            {isLive
                              ? 'DEPLOYED WEB APPLICATION'
                              : 'ARCHITECTURE & PRODUCT BUILD'}
                          </span>
                          <h3>{project.title}</h3>
                        </div>
                      </div>

                      <p className="project-deck-description">
                        {project.description}
                      </p>

                      {Array.isArray(project.tags) && project.tags.length > 0 && (
                        <div className="project-tags project-deck-tags">
                          {project.tags.map((tag) => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                      )}

                      {linkedExperiences.length > 0 && (
                        <div
                          className="project-experience-links project-deck-exp-links"
                          aria-label="Related professional experience"
                        >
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

                      <div className="project-deck-cta-row">
                        {showPreview && (
                          <button
                            type="button"
                            className="primary-button project-deck-preview-btn"
                            onClick={(e) =>
                              onOpenPreview(
                                { ...project, liveUrl, isLive },
                                e.currentTarget
                              )
                            }
                          >
                            <span>Interactive Preview</span>
                            <span aria-hidden="true">⤢</span>
                          </button>
                        )}

                        {liveUrl ? (
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="fixroom-live-link project-deck-live-link"
                            aria-label={
                              project.liveAriaLabel ||
                              `Open ${project.title} live project`
                            }
                          >
                            <span>{project.liveLabel || 'VIEW LIVE PROJECT'}</span>
                            <span className="fixroom-live-arrow" aria-hidden="true">
                              ↗
                            </span>
                          </a>
                        ) : (
                          project.developmentNote && (
                            <p className="project-development-note project-deck-dev-note">
                              {project.developmentNote}
                            </p>
                          )
                        )}
                      </div>
                    </div>

                    <div className="project-deck-visual">
                      {showPreview ? (
                        <ProjectSitePreview
                          title={project.title}
                          url={liveUrl}
                          isPaused={isPreviewModalOpen}
                          onExpand={(triggerEl) =>
                            onOpenPreview(
                              { ...project, liveUrl, isLive },
                              triggerEl
                            )
                          }
                        />
                      ) : (
                        <div
                          className="project-blueprint-stage is-showcase"
                          aria-hidden="true"
                        >
                          <div className="project-blueprint-grid" />
                          <div className="project-blueprint-center">
                            <ProjectLogo
                              item={project}
                              fallbackUrl=""
                              className="project-logo project-blueprint-logo"
                              size={56}
                            />
                            <div className="project-blueprint-meta">
                              <span className="project-blueprint-pill">
                                <span className="project-blueprint-dot" />
                                <span>{project.status || 'IN DEVELOPMENT'}</span>
                              </span>
                              <span className="project-blueprint-caption">
                                {project.developmentNote ||
                                  'Architecture & engineering build'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {showReviewsIntegration && (
                    <div className="project-deck-footer">
                      <ProjectReviewsIntegration
                        project={project}
                        projectReviews={projectReviews}
                        reviewCount={reviewCount}
                        averageRating={averageRating}
                        isReviewsExpanded={isReviewsExpanded}
                        drawerIdPrefix="project-deck-comments"
                        onToggleProjectReviews={onToggleProjectReviews}
                        onViewProjectReviews={onViewProjectReviews}
                        onReviewProject={onReviewProject}
                        onShareProject={setShareModalProject}
                      />
                    </div>
                  )}
                </>
              )}
            </article>
          )
        })}
      </div>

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
