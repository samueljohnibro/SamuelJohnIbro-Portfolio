import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import { getProjectReviewMeta } from '../data/reviewsMeta.js'
import {
  computeShowcaseRunwayMetrics,
  computeShowcaseScrollIndex,
  computeShowcaseTargetScrollY,
} from '../utils/projectsShowcaseLayout.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import {
  ProjectReviewsIntegration,
  ProjectShareModal,
  ProjectShowcaseReviewsSheet,
} from './ProjectReviewsWidgets.jsx'

function readNavbarBottom() {
  if (typeof document === 'undefined') return null
  const nav = document.querySelector('.navbar')
  if (!nav) return null
  const rect = nav.getBoundingClientRect()
  return rect.height > 0 ? rect.bottom : null
}

/**
 * Interactive stacked deck project showcase:
 * - On desktop landscape viewports, a sticky scroll runway switches projects progressively as the user scrolls
 * - On mobile / compact viewports, uses natural flow without sticky trapping so every card and review stays reachable
 * - Manual tabs, Prev/Next buttons, background deck clicks, keyboard arrows, and swipe stay synced
 * - 2-column front card (info/tags/CTAs + live browser preview or blueprint stage) + review sheet & controls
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
  const [runwayMetrics, setRunwayMetrics] = useState(() =>
    computeShowcaseRunwayMetrics({
      viewportWidth:
        typeof window !== 'undefined' ? window.innerWidth : 1280,
      viewportHeight:
        typeof window !== 'undefined' ? window.innerHeight : 800,
      navbarBottom: null,
      stickyHeight: 560,
      total: projects.length,
    })
  )

  const runwayRef = useRef(null)
  const stickyRef = useRef(null)
  const tabsRef = useRef(null)
  const swipeStartRef = useRef(null)
  const manualLockUntilRef = useRef(0)
  const metricsRef = useRef(runwayMetrics)

  useEffect(() => {
    metricsRef.current = runwayMetrics
  }, [runwayMetrics])

  const total = projects.length
  const safeIndex = total > 0 ? ((selectedIndex % total) + total) % total : 0
  const activeProject = total > 0 ? projects[safeIndex] : null
  const activeProjectId = activeProject?.id || null
  const isActiveOverlayReviewsOpen = Boolean(
    showReviewsIntegration &&
      runwayMetrics.isSticky &&
      activeProjectId &&
      expandedReviewProjects?.[activeProjectId]
  )

  // Horizontally keep the active project tab in view inside the tab rail (without vertical page scroll)
  useEffect(() => {
    const tabsEl = tabsRef.current
    if (!tabsEl) return
    const activeTab = tabsEl.querySelector('.project-deck-tab.is-active')
    if (!activeTab) return
    const targetLeft =
      activeTab.offsetLeft - (tabsEl.clientWidth - activeTab.offsetWidth) / 2
    const maxScrollLeft = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth)
    const clampedLeft = Math.max(0, Math.min(maxScrollLeft, targetLeft))
    if (Math.abs(tabsEl.scrollLeft - clampedLeft) > 6) {
      tabsEl.scrollTo({ left: clampedLeft, behavior: 'smooth' })
    }
  }, [safeIndex, total])

  // Close open desktop showcase reviews sheet on Escape
  useEffect(() => {
    if (!isActiveOverlayReviewsOpen || !activeProjectId || typeof window === 'undefined') {
      return undefined
    }
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      if (
        document.querySelector('.review-modal-backdrop') ||
        document.querySelector('.project-modal-backdrop') ||
        document.querySelector('.site-dialog-backdrop')
      ) {
        return
      }
      event.preventDefault()
      onToggleProjectReviews?.(activeProjectId)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeProjectId, isActiveOverlayReviewsOpen, onToggleProjectReviews])

  useEffect(() => {
    if (!focusedProjectId || total === 0) return undefined
    const idx = projects.findIndex((p) => p.id === focusedProjectId)
    if (idx >= 0) {
      const timer = window.setTimeout(() => {
        manualLockUntilRef.current = performance.now() + 900
        setSelectedIndex(idx)
        const runway = runwayRef.current
        if (runway) {
          const rect = runway.getBoundingClientRect()
          const currentMetrics = metricsRef.current
          const targetScrollY = computeShowcaseTargetScrollY({
            scrollY: window.scrollY,
            runwayTop: rect.top,
            stickyTop: currentMetrics.stickyTop,
            stepSpan: currentMetrics.stepSpan,
            index: idx,
            isSticky: currentMetrics.isSticky,
          })
          window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
        }
      }, 30)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [focusedProjectId, focusedProjectSignal, projects, total])

  // Measure sticky deck height & navbar clearance so showcase never overlaps navbar
  useEffect(() => {
    const stickyEl = stickyRef.current
    if (!stickyEl || typeof window === 'undefined') return undefined

    let rafId = null
    const measure = () => {
      rafId = null
      const stickyHeight = stickyEl.getBoundingClientRect().height
      if (stickyHeight <= 0) return

      const nextMetrics = computeShowcaseRunwayMetrics({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        navbarBottom: readNavbarBottom(),
        stickyHeight,
        total,
      })

      setRunwayMetrics((prev) =>
        prev.isSticky === nextMetrics.isSticky &&
        prev.minHeight === nextMetrics.minHeight &&
        prev.stickyTop === nextMetrics.stickyTop &&
        prev.stepSpan === nextMetrics.stepSpan &&
        prev.availableHeight === nextMetrics.availableHeight &&
        prev.navbarClearance === nextMetrics.navbarClearance
          ? prev
          : nextMetrics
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
      const navEl = document.querySelector('.navbar')
      if (navEl) resizeObserver.observe(navEl)
    }
    window.addEventListener('resize', scheduleMeasure)

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [total])

  // Scroll listener: automatically advance/rewind cards as visitor scrolls through the desktop sticky runway
  useEffect(() => {
    if (total <= 1 || !runwayMetrics.isSticky || typeof window === 'undefined') {
      return undefined
    }

    let rafId = null
    const syncIndexFromScroll = () => {
      rafId = null
      if (performance.now() < manualLockUntilRef.current) return

      const runway = runwayRef.current
      if (!runway) return

      const currentMetrics = metricsRef.current
      if (!currentMetrics.isSticky) return

      const rect = runway.getBoundingClientRect()
      const nextIdx = computeShowcaseScrollIndex({
        runwayTop: rect.top,
        stickyTop: currentMetrics.stickyTop,
        stepSpan: currentMetrics.stepSpan,
        total,
      })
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
  }, [runwayMetrics.isSticky, total])

  const selectCardWithScrollSync = useCallback(
    (nextIdx) => {
      if (total <= 0) return
      const clampedIdx = ((nextIdx % total) + total) % total
      setSelectedIndex(clampedIdx)

      const runway = runwayRef.current
      if (!runway || typeof window === 'undefined') return

      const currentMetrics = metricsRef.current
      const rect = runway.getBoundingClientRect()

      if (currentMetrics.isSticky && total > 1) {
        // Only glide scroll if the runway is active on screen
        const inRunwayZone =
          rect.top <= window.innerHeight && rect.bottom >= 0

        if (inRunwayZone) {
          const targetScrollY = computeShowcaseTargetScrollY({
            scrollY: window.scrollY,
            runwayTop: rect.top,
            stickyTop: currentMetrics.stickyTop,
            stepSpan: currentMetrics.stepSpan,
            index: clampedIdx,
            isSticky: true,
          })
          manualLockUntilRef.current = performance.now() + 750
          window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
        }
      } else if (rect.top < currentMetrics.navbarClearance - 24) {
        // On mobile flow mode, if the user scrolled deep inside a tall card,
        // bring the newly selected project's top cleanly below the navbar.
        const targetScrollY = computeShowcaseTargetScrollY({
          scrollY: window.scrollY,
          runwayTop: rect.top,
          stickyTop: currentMetrics.navbarClearance,
          stepSpan: 0,
          index: clampedIdx,
          isSticky: false,
        })
        window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
      }
    },
    [total]
  )

  const handleToggleShowcaseReviews = useCallback(
    (projectId) => {
      if (!projectId) return
      const willExpand = !expandedReviewProjects?.[projectId]
      onToggleProjectReviews?.(projectId)

      // On desktop sticky mode, if the card is still partially below the fold when opening reviews,
      // gently dock it cleanly at stickyTop so the entire reviews sheet is centered in view.
      if (
        willExpand &&
        metricsRef.current.isSticky &&
        stickyRef.current &&
        runwayRef.current &&
        typeof window !== 'undefined'
      ) {
        const stickyRect = stickyRef.current.getBoundingClientRect()
        const desiredTop = metricsRef.current.stickyTop
        if (stickyRect.top > desiredTop + 28 || stickyRect.bottom > window.innerHeight - 6) {
          const runwayRect = runwayRef.current.getBoundingClientRect()
          const targetScrollY = computeShowcaseTargetScrollY({
            scrollY: window.scrollY,
            runwayTop: runwayRect.top,
            stickyTop: desiredTop,
            stepSpan: metricsRef.current.stepSpan,
            index: safeIndex,
            isSticky: true,
          })
          manualLockUntilRef.current = performance.now() + 750
          window.scrollTo({ top: targetScrollY, behavior: 'smooth' })
        }
      }
    },
    [expandedReviewProjects, onToggleProjectReviews, safeIndex]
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
    if (event.target?.closest?.('.project-deck-reviews-sheet, .project-comments-drawer')) {
      return
    }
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
      className={`project-deck-runway${runwayMetrics.isSticky ? ' is-sticky-mode' : ' is-flow-mode'}`}
      style={
        runwayMetrics.isSticky && runwayMetrics.minHeight
          ? { minHeight: `${runwayMetrics.minHeight}px` }
          : undefined
      }
    >
      <div
        ref={stickyRef}
        className={`project-deck-sticky${runwayMetrics.isSticky ? ' is-sticky-active' : ' is-flow-active'}`}
        style={
          runwayMetrics.isSticky
            ? {
                top: `${runwayMetrics.stickyTop}px`,
                '--deck-sticky-top': `${runwayMetrics.stickyTop}px`,
              }
            : {
                '--deck-sticky-top': `${runwayMetrics.navbarClearance}px`,
              }
        }
      >
        <div
          className="project-deck-shell"
          onKeyDown={handleStageKeyDown}
          role="region"
          aria-label="Interactive project showcase deck"
        >
          <div className="project-deck-toolbar" data-reveal="soft">
            <div
              ref={tabsRef}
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
                <span className="project-deck-counter-word">PROJECT </span>
                <span>{safeIndex + 1}</span>
                <span className="project-deck-counter-of"> OF </span>
                <span className="project-deck-counter-slash" aria-hidden="true">
                  /
                </span>
                <span>{total}</span>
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
              const isOverlayReviewsOpen = Boolean(
                isFront &&
                  showReviewsIntegration &&
                  runwayMetrics.isSticky &&
                  isReviewsExpanded
              )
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
                  className={`project-deck-card ${layerClass}${isLive ? ' is-live-project' : ' is-dev-project'}${isOverlayReviewsOpen ? ' has-reviews-sheet-open' : ''}`}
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
                      <span className="project-deck-meta-pill is-phase-pill">
                        {isLive ? 'PRODUCTION' : 'WORK IN PROGRESS'}
                      </span>
                    </div>
                  </div>

                  {isFront && (
                    <>
                      <div
                        className={`project-deck-main${isOverlayReviewsOpen ? ' has-reviews-open' : ''}`}
                      >
                        <div
                          key={project.id}
                          className={`project-deck-body${isOverlayReviewsOpen ? ' is-under-reviews' : ''}`}
                          aria-hidden={isOverlayReviewsOpen || undefined}
                        >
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

                        {isOverlayReviewsOpen && (
                          <ProjectShowcaseReviewsSheet
                            id={`project-deck-comments-${project.id}`}
                            project={project}
                            projectReviews={projectReviews}
                            reviewCount={reviewCount}
                            averageRating={averageRating}
                            onClose={() => handleToggleShowcaseReviews(project.id)}
                            onViewProjectReviews={onViewProjectReviews}
                            onReviewProject={onReviewProject}
                            onEditReview={onEditReview}
                            onDeleteReview={onDeleteReview}
                            deletingReviewId={deletingReviewId}
                          />
                        )}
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
                            useShowcaseOverlay={runwayMetrics.isSticky}
                            drawerIdPrefix="project-deck-comments"
                            onToggleProjectReviews={handleToggleShowcaseReviews}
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
