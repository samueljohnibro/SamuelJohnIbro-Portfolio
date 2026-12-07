import { useMemo, useRef, useState } from 'react'
import { isProjectLive } from '../data/defaultPortfolio.js'
import { getProjectReviewMeta } from '../data/reviewsMeta.js'
import { useMasonryGrid } from '../hooks/useMasonryGrid.js'
import { ProjectLogo } from './ProjectLogo.jsx'
import { ProjectSitePreview } from './ProjectPreview.jsx'
import {
  ProjectReviewsIntegration,
  ProjectShareModal,
} from './ProjectReviewsWidgets.jsx'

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
  onEditReview,
  onDeleteReview,
  deletingReviewId = null,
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
        const previewImage = project.previewImage || ''
        const isLive = isProjectLive(project)
        const showPreview =
          Boolean(liveUrl || previewImage) && project.showPreview !== false
        const { projectReviews, reviewCount, averageRating } = getProjectReviewMeta(
          project.id,
          reviewsGroupedByProject[project.id] || [],
          reviewsByTarget
        )
        const isReviewsExpanded = Boolean(expandedReviewProjects?.[project.id])
        const linkedExperiences = Array.isArray(experiencesByProject?.[project.id])
          ? experiencesByProject[project.id]
          : []

        return (
          <article
            key={project.id}
            id={`project-${project.id}`}
            className={`project-card${isLive ? ' is-live-project' : ' is-dev-project'}`}
            data-reveal="up"
          >
            <div className="project-top">
              <p className="project-number">{project.number}</p>

              <span className={`project-status${isLive ? ' status-live' : ''}`}>
                {project.status}
              </span>
            </div>

            <ProjectLogo item={project} fallbackUrl={liveUrl || ''} />

            <h3>{project.title}</h3>

            {project.tagline && (
              <p className="project-tagline">{project.tagline}</p>
            )}

            {showPreview ? (
              <ProjectSitePreview
                title={project.title}
                url={liveUrl}
                previewImage={previewImage}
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
              <div
                className="project-experience-links"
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
              <ProjectReviewsIntegration
                project={project}
                projectReviews={projectReviews}
                reviewCount={reviewCount}
                averageRating={averageRating}
                isReviewsExpanded={isReviewsExpanded}
                layout="grid"
                drawerIdPrefix="project-comments"
                onToggleProjectReviews={onToggleProjectReviews}
                onViewProjectReviews={onViewProjectReviews}
                onReviewProject={onReviewProject}
                onShareProject={setShareModalProject}
                onEditReview={onEditReview}
                onDeleteReview={onDeleteReview}
                deletingReviewId={deletingReviewId}
              />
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
