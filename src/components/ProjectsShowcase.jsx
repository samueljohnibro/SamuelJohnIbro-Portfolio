import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import { getProjectReviewMeta } from '../data/reviewsMeta.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import {
  ProjectReviewsIntegration,
  ProjectShareModal,
} from './ProjectReviewsWidgets.jsx'

function getDeckStepSpan() {
  if (typeof window === 'undefined') return 320
  return window.innerWidth <= 768 ? 240 : 320
}

function getPreferredStickyTop() {
  if (typeof window === 'undefined') return 94
  const navHeight = window.innerWidth <= 768 ? 72 : 84
  return navHeight + 14
}

/**
 * Interactive stacked deck project showcase:
 * - Sticky scroll runway switches projects progressively as the user scrolls through the section
 * - Manual tabs, Prev/Next buttons, background deck clicks, keyboard arrows, and swipe stay synced
 * - 2-column front card (info/tags/CTAs + live browser preview or blueprint stage) + review controls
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
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
  experiencesByProject = {},
  onSelectExperience,
}) {
  const [selectedIndex, setSelectedIndex] = useState(() => {
    if (!focusedProjectId || !projects.length) return 0
    const idx = projects.findIndex((p) => p.id === focusedProjectId)
    return idx >= 0 ? idx : 0
  })
  const [shareModalProject, setShareModalProject] = useState(null)
  const [runwayMetrics, setRunwayMetrics] = useState({
    minHeight: null,
    stickyTop: 94,
  })

  const runwayRef = useRef(null)
  const stickyRef = useRef(null)
  const swipeStartRef = useRef(null)
  const manualLockUntilRef = useRef(0)

  const total = projects.length
  const safeIndex = total > 0 ? ((selectedIndex % total) + total) % total : 0

  useEffect(() => {
    if (!focusedProjectId || total === 0) return undefined
    const idx = projects.findIndex((p) => p.id === focusedProjectId)
    if (idx >= 0) {
      const timer = window.setTimeout(() => {
        manualLockUntilRef.current = performance.now() + 900
        setSelectedIndex(idx)
        const runway = runwayRef.current
        if (total > 1 && runway) {
          const rect = runway.getBoundingClientRect()
          const targetScrollY = Math.max(
            0,
            window.scrollY +
              rect.top -
              getPreferredStickyTop() +
              idx * getDeckStepSpan() +
              8
          )
          window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
        }
      }, 30)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [focusedProjectId, focusedProjectSignal, projects, total])

  // Measure sticky deck height so scroll runway tracks exact height + (total - 1) step slices
  useEffect(() => {
    const stickyEl = stickyRef.current
    if (!stickyEl || typeof window === 'undefined') return undefined

    let rafId = null
    const measure = () => {
      rafId = null
      const stickyHeight = stickyEl.getBoundingClientRect().height
      if (stickyHeight <= 0) return

      const preferredTop = getPreferredStickyTop()
      // If card exceeds remaining viewport height (e.g. mobile with open drawer), allow scrolling past cleanly
      const fittedTop = Math.min(
        preferredTop,
        window.innerHeight - stickyHeight - 16
      )
      const stickyTop = Math.max(16, Math.round(fittedTop))

      if (total <= 1) {
        setRunwayMetrics((prev) =>
          prev.minHeight === null && prev.stickyTop === stickyTop
            ? prev
            : { minHeight: null, stickyTop }
        )
        return
      }

      const stepSpan = getDeckStepSpan()
      const endDwell = 160
      const minHeight = Math.ceil(stickyHeight + (total - 1) * stepSpan + endDwell)

      setRunwayMetrics((prev) =>
        prev.minHeight === minHeight && prev.stickyTop === stickyTop
          ? prev
          : { minHeight, stickyTop }
      )
    }

    const scheduleMeasure = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(measure)
    }

    scheduleMeasure()

    let resizeObserver = null
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(scheduleMeasure)
      resizeObserver.observe(stickyEl)
    }
    window.addEventListener('resize', scheduleMeasure)

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [total])

  // Scroll listener: automatically advance/rewind cards as visitor scrolls through the showcase runway
  useEffect(() => {
    if (total <= 1 || typeof window === 'undefined') return undefined

    let rafId = null
    const syncIndexFromScroll = () => {
      rafId = null
      if (performance.now() < manualLockUntilRef.current) return

      const runway = runwayRef.current
      if (!runway) return

      const rect = runway.getBoundingClientRect()
      const preferredTop = getPreferredStickyTop()
      const scrolled = preferredTop - rect.top

      if (scrolled <= 0) {
        setSelectedIndex((prev) => (prev === 0 ? prev : 0))
        return
      }

      const stepSpan = getDeckStepSpan()
      const rawIdx = Math.floor((scrolled + stepSpan * 0.35) / stepSpan)
      const nextIdx = Math.max(0, Math.min(total - 1, rawIdx))
      setSelectedIndex((prev) => (prev === nextIdx ? prev : nextIdx))
    }

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(syncIndexFromScroll)
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScroll)
    }
  }, [total])

  const selectCardWithScrollSync = useCallback(
    (nextIdx) => {
      if (total <= 0) return
      const clampedIdx = ((nextIdx % total) + total) % total
      setSelectedIndex(clampedIdx)

      const runway = runwayRef.current
      if (total <= 1 || !runway || typeof window === 'undefined') return

      const rect = runway.getBoundingClientRect()
      const preferredTop = getPreferredStickyTop()
      const stepSpan = getDeckStepSpan()
      // Only glide scroll if the runway is active on screen (so clicking never unexpectedly jumps far away)
      const inRunwayZone =
        rect.top <= window.innerHeight && rect.bottom >= 0

      if (inRunwayZone) {
        const targetScrollY = Math.max(
          0,
          window.scrollY + rect.top - preferredTop + clampedIdx * stepSpan + 8
        )
        manualLockUntilRef.current = performance.now() + 750
        window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
      }
    },
    [total]
  )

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
    selectCardWithScrollSync(safeIndex - 1)
  }, [safeIndex, selectCardWithScrollSync, total])

  const goNext = useCallback(() => {
    if (total <= 1) return
    selectCardWithScrollSync(safeIndex + 1)
  }, [safeIndex, selectCardWithScrollSync, total])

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
      ref={runwayRef}
      className="project-deck-runway"
      style={
        runwayMetrics.minHeight
          ? { minHeight: `${runwayMetrics.minHeight}px` }
          : undefined
      }
    >
      <div
        ref={stickyRef}
        className="project-deck-sticky"
        style={{ top: `${runwayMetrics.stickyTop}px` }}
      >
        <div
          className="project-deck-shell"
          onKeyDown={handleStageKeyDown}
          role="region"
          aria-label="Interactive project showcase deck"
        >
          <div className="project-deck-toolbar" data-reveal="soft">
            <div
              className="project-deck-tabs"
              role="tablist"
              aria-label="Select project"
            >
              {projects.map((proj, idx) => {
                const isCurrent = idx === safeIndex
                const projLive = isProjectLive(proj)
                const numLabel = proj.number || String(idx + 1).padStart(2, '0')
                const { reviewCount: tabReviewCount, averageRating: tabRating } =
                  getProjectReviewMeta(
                    proj.id,
                    reviewsGroupedByProject[proj.id] || [],
                    reviewsByTarget
                  )
                return (
                  <button
                    key={proj.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    className={`project-deck-tab${isCurrent ? ' is-active' : ''}${projLive ? ' is-live' : ''}`}
                    onClick={() => selectCardWithScrollSync(idx)}
                  >
                    <span className="project-deck-tab-dot" aria-hidden="true" />
                    <span className="project-deck-tab-num">{numLabel}</span>
                    <span className="project-deck-tab-title">{proj.title}</span>
                    {showReviewsIntegration && tabReviewCount > 0 && (
                      <span
                        className="project-deck-tab-rating"
                        aria-label={`${tabRating.toFixed(1)} stars`}
                      >
                        ★ {tabRating.toFixed(1)}
                      </span>
                    )}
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
            data-reveal="up"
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
              const previewImage = project.previewImage || ''
              const isLive = isProjectLive(project)
              const showPreview =
                Boolean(liveUrl || previewImage) && project.showPreview !== false
              const numLabel = project.number || String(idx + 1).padStart(2, '0')
              const { projectReviews, reviewCount, averageRating } =
                getProjectReviewMeta(
                  project.id,
                  reviewsGroupedByProject[project.id] || [],
                  reviewsByTarget
                )
              const isReviewsExpanded = Boolean(expandedReviewProjects?.[project.id])
              const linkedExperiences = Array.isArray(
                experiencesByProject?.[project.id]
              )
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
                  onClick={!isFront ? () => selectCardWithScrollSync(idx) : undefined}
                  title={!isFront ? `Switch to ${project.title}` : undefined}
                >
                  <div className="project-deck-card-header">
                    <div className="project-deck-card-head-left">
                      <span className="project-deck-index">{numLabel}</span>
                      <span
                        className={`project-status${isLive ? ' status-live' : ''}`}
                      >
                        {isLive
                          ? 'LIVE PRODUCTION'
                          : project.status || 'IN DEVELOPMENT'}
                      </span>
                    </div>

                    <div className="project-deck-card-head-right">
                      {project.date && (
                        <span className="project-deck-meta-pill">
                          {project.date}
                        </span>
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

                          {project.tagline && (
                            <p className="project-deck-tagline">
                              {project.tagline}
                            </p>
                          )}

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
                              <span className="project-experience-caption">
                                Experience
                              </span>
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
                                <span>
                                  {project.liveLabel || 'VIEW LIVE PROJECT'}
                                </span>
                                <span
                                  className="fixroom-live-arrow"
                                  aria-hidden="true"
                                >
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
                              previewImage={previewImage}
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
                                    <span>
                                      {project.status || 'IN DEVELOPMENT'}
                                    </span>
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
                            layout="showcase"
                            drawerIdPrefix="project-deck-comments"
                            onToggleProjectReviews={onToggleProjectReviews}
                            onViewProjectReviews={onViewProjectReviews}
                            onReviewProject={onReviewProject}
                            onShareProject={setShareModalProject}
                            onEditReview={onEditReview}
                            onDeleteReview={onDeleteReview}
                            deletingReviewId={deletingReviewId}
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
      </div>
    </div>
  )
}
