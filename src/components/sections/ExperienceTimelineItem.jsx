import { useCallback, useMemo, useRef, useState } from 'react'
import '../../styles/experience.css'
import {
  formatBreakRange,
  formatExperienceTimelineRange,
  getClassificationMeta,
  getEngagementLabel,
  getWorkModeLabel,
} from '../../data/experienceMeta.js'
import { renderRichText } from '../../utils/richText.jsx'
import { buildFaviconCandidates } from '../../data/defaultPortfolio.js'
import {
  normalizeAssetUrl,
  useImageBrokenCheck,
} from '../../utils/imageFallback.js'
import { FaviconCandidateImg } from '../ProjectLogo.jsx'

function getOrgInitials(name = '') {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 'EX'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase()
}

export function ExperienceTimelineItem({
  experience,
  isExpanded = false,
  onToggle,
  onNavigateProject,
  onOpenProjectPreview,
  onOpenMedia,
  isPreviewMode = false,
}) {
  const [projectSortMode, setProjectSortMode] = useState('curated')
  const [failedOrgLogoUrl, setFailedOrgLogoUrl] = useState('')
  const orgLogoRef = useRef(null)
  const cleanOrgLogoUrl = normalizeAssetUrl(experience?.organizationLogoUrl)
  const showOrgLogo = Boolean(
    cleanOrgLogoUrl && failedOrgLogoUrl !== cleanOrgLogoUrl
  )
  const handleOrgLogoBroken = useCallback(() => {
    if (cleanOrgLogoUrl) setFailedOrgLogoUrl(cleanOrgLogoUrl)
  }, [cleanOrgLogoUrl])
  useImageBrokenCheck(
    orgLogoRef,
    showOrgLogo ? cleanOrgLogoUrl : '',
    handleOrgLogoBroken
  )
  const rawProjects = experience?.projects
  const sortedProjects = useMemo(() => {
    if (!Array.isArray(rawProjects)) return []
    if (projectSortMode === 'alpha') {
      return [...rawProjects].sort((a, b) =>
        (a.title || '').localeCompare(b.title || '')
      )
    }
    if (projectSortMode === 'status') {
      return [...rawProjects].sort((a, b) =>
        (a.status || '').localeCompare(b.status || '')
      )
    }
    return rawProjects
  }, [rawProjects, projectSortMode])

  if (!experience) return null

  const relatedProjects = Array.isArray(experience.projects)
    ? experience.projects
    : []
  const clsMeta = getClassificationMeta(experience.classification)
  const isFuture = clsMeta.isFuture
  const isCurrent = experience.classification === 'current' || experience.isCurrent
  const engagementLabel =
    experience.engagementLabel ||
    getEngagementLabel(experience.engagementType, experience.rawEngagementLabel)
  const workModeLabel = getWorkModeLabel(experience.workMode)
  const dateRange = formatExperienceTimelineRange(experience)
  const visibleBreaks = (experience.breaks || []).filter((b) => b && b.visible !== false)
  const responsibilities = Array.isArray(experience.responsibilities)
    ? experience.responsibilities
    : []
  const achievements = Array.isArray(experience.achievements)
    ? experience.achievements
    : []
  const skills = Array.isArray(experience.skills) ? experience.skills : []
  const media = Array.isArray(experience.media) ? experience.media : []
  const links = Array.isArray(experience.links) ? experience.links : []

  const hasExpandableDetails = Boolean(
    experience.detailedDescription ||
      responsibilities.length > 0 ||
      achievements.length > 0 ||
      skills.length > 0 ||
      visibleBreaks.length > 0 ||
      relatedProjects.length > 0 ||
      media.length > 0 ||
      links.length > 0
  )

  const panelId = `experience-details-${experience.id}`
  const statusLabel = isFuture
    ? experience.plannedStatusLabel || clsMeta.shortLabel
    : isCurrent
      ? 'Current'
      : 'Completed'

  const nodeStateClass = isFuture
    ? 'is-future'
    : isCurrent
      ? 'is-current'
      : 'is-past'

  return (
    <article
      id={isPreviewMode ? undefined : `experience-${experience.id}`}
      className={`experience-item ${nodeStateClass}${isExpanded ? ' is-expanded' : ''}`}
    >
      <div className="experience-rail-col" aria-hidden="true">
        <span className={`experience-node ${nodeStateClass}`} />
        <span className={`experience-rail-line ${nodeStateClass}`} />
      </div>

      <div className="experience-card">
        <div className="experience-card-header">
          <div className="experience-identity">
            <div className="experience-org-mark" aria-hidden="true">
              {showOrgLogo ? (
                <img
                  ref={orgLogoRef}
                  src={cleanOrgLogoUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  onError={handleOrgLogoBroken}
                />
              ) : (
                <span>
                  {getOrgInitials(experience.organization || experience.title)}
                </span>
              )}
            </div>

            <div className="experience-title-block">
              <div className="experience-badges-row">
                <span className={`experience-class-pill ${nodeStateClass}`}>
                  {isCurrent && !isFuture && (
                    <span className="experience-live-dot" aria-hidden="true" />
                  )}
                  <span>{statusLabel}</span>
                </span>

                <span className="experience-type-pill">{engagementLabel}</span>

                {experience.featured && (
                  <span className="experience-featured-pill">★ Key Role</span>
                )}
              </div>

              <h3>{experience.title}</h3>

              {experience.organization && (
                <p className="experience-org-line">
                  {experience.organizationUrl && !isPreviewMode ? (
                    <a
                      href={experience.organizationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="experience-org-link"
                    >
                      <span>{experience.organization}</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <span>{experience.organization}</span>
                  )}
                </p>
              )}
            </div>
          </div>

          <div className="experience-meta-col">
            {dateRange && (
              <span className="experience-date-pill">{dateRange}</span>
            )}
            {(experience.location || workModeLabel) && (
              <span className="experience-location-text">
                {[experience.location, workModeLabel].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
        </div>

        {experience.shortDescription && (
          <p className="experience-short-desc">
            {renderRichText(experience.shortDescription)}
          </p>
        )}

        <div className="experience-compact-footer">
          <div className="experience-summary-chips">
            {visibleBreaks.length > 0 && (
              <span className="experience-summary-chip is-break">
                ⏸ {visibleBreaks.length}{' '}
                {visibleBreaks.length === 1 ? 'documented pause' : 'documented pauses'}
              </span>
            )}
            {relatedProjects.length > 0 && (
              <span className="experience-summary-chip is-project">
                ◈ {relatedProjects.length}{' '}
                {relatedProjects.length === 1 ? 'linked project' : 'linked projects'}
              </span>
            )}
            {!isExpanded && skills.length > 0 && (
              <span className="experience-summary-chip">
                {skills.slice(0, 3).join(' · ')}
                {skills.length > 3 ? ` +${skills.length - 3}` : ''}
              </span>
            )}
          </div>

          {hasExpandableDetails && (
            <button
              type="button"
              className="experience-expand-btn"
              aria-expanded={isExpanded}
              aria-controls={panelId}
              onClick={onToggle}
            >
              <span>{isExpanded ? 'Hide details' : 'View details'}</span>
              <span
                className={`experience-expand-chevron${isExpanded ? ' is-open' : ''}`}
                aria-hidden="true"
              >
                ▾
              </span>
            </button>
          )}
        </div>

        {hasExpandableDetails && (
          <div
            id={panelId}
            className={`experience-expanded-panel${isExpanded ? ' is-open' : ''}`}
            hidden={!isExpanded}
          >
            <div className="experience-expanded-inner">
              {experience.detailedDescription && (
                <div className="experience-detail-block">
                  <h4>Overview</h4>
                  <p className="experience-detailed-copy">
                    {renderRichText(experience.detailedDescription)}
                  </p>
                </div>
              )}

              {(responsibilities.length > 0 || achievements.length > 0) && (
                <div className="experience-lists-grid">
                  {responsibilities.length > 0 && (
                    <div className="experience-detail-block">
                      <h4>Key Responsibilities</h4>
                      <ul className="experience-bullet-list">
                        {responsibilities.map((item, idx) => (
                          <li key={idx}>{renderRichText(item)}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {achievements.length > 0 && (
                    <div className="experience-detail-block">
                      <h4>Highlights &amp; Outcomes</h4>
                      <ul className="experience-bullet-list is-achievements">
                        {achievements.map((item, idx) => (
                          <li key={idx}>{renderRichText(item)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {visibleBreaks.length > 0 && (
                <div className="experience-detail-block">
                  <h4>Recorded Break Periods</h4>
                  <div className="experience-breaks-track">
                    {visibleBreaks.map((brk) => {
                      const brkRange = formatBreakRange(brk)
                      return (
                        <div key={brk.id} className="experience-break-card">
                          <div className="experience-break-rail" aria-hidden="true">
                            <span className="experience-break-dot" />
                            <span className="experience-break-line" />
                          </div>
                          <div className="experience-break-body">
                            <div className="experience-break-head">
                              <span className="experience-break-badge">
                                ⏸ {brk.label}
                              </span>
                              {brkRange && (
                                <span className="experience-break-dates">
                                  {brkRange}
                                </span>
                              )}
                            </div>
                            {brk.explanation && (
                              <p className="experience-break-note">
                                {renderRichText(brk.explanation)}
                              </p>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {sortedProjects.length > 0 && (
                <div className="experience-detail-block">
                  <div className="experience-projects-head-bar">
                    <h4>Related Portfolio Projects ({sortedProjects.length})</h4>
                    {sortedProjects.length > 1 && (
                      <div
                        className="experience-projects-sort-pills"
                        role="radiogroup"
                        aria-label="Arrange project order"
                      >
                        <span className="experience-sort-caption">Order:</span>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={projectSortMode === 'curated'}
                          className={`experience-sort-pill${projectSortMode === 'curated' ? ' is-active' : ''}`}
                          onClick={() => setProjectSortMode('curated')}
                          title="Arranged curated order"
                        >
                          Curated
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={projectSortMode === 'alpha'}
                          className={`experience-sort-pill${projectSortMode === 'alpha' ? ' is-active' : ''}`}
                          onClick={() => setProjectSortMode('alpha')}
                          title="Alphabetical A–Z"
                        >
                          A–Z
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={projectSortMode === 'status'}
                          className={`experience-sort-pill${projectSortMode === 'status' ? ' is-active' : ''}`}
                          onClick={() => setProjectSortMode('status')}
                          title="By project status"
                        >
                          Status
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="experience-projects-grid">
                    {sortedProjects.map((rel) => {
                      // Build ordered candidate list: explicit candidates (admin) or
                      // logoSrc + favicon fallbacks derived from liveUrl (public API).
                      const faviconFallbacks = buildFaviconCandidates(rel.liveUrl || '')
                      const candidates = Array.isArray(rel.logoCandidates) && rel.logoCandidates.length > 0
                        ? rel.logoCandidates
                        : [
                            ...(rel.logoSrc ? [rel.logoSrc] : []),
                            ...faviconFallbacks.filter((c) => c !== rel.logoSrc),
                          ]

                      return (
                      <div key={rel.projectId} className="experience-project-card">
                        <div className="experience-project-head">
                          {candidates.length > 0 && (
                            <FaviconCandidateImg
                              candidates={candidates}
                              alt={rel.logoAlt || rel.title}
                              className="experience-project-logo"
                            />
                          )}
                          <div className="experience-project-meta">
                            <strong>{rel.title}</strong>
                            <span
                              className={`experience-project-status${rel.isLive ? ' is-live' : ''}`}
                            >
                              {rel.status}
                            </span>
                          </div>
                        </div>

                        {rel.roleNote && (
                          <p className="experience-project-role">{rel.roleNote}</p>
                        )}

                        <div className="experience-project-actions">
                          {!isPreviewMode && (
                            <button
                              type="button"
                              className="experience-project-action-btn"
                              onClick={() => onNavigateProject?.(rel.projectId)}
                            >
                              View in Projects ↓
                            </button>
                          )}
                          {rel.liveUrl && !isPreviewMode && (
                            <button
                              type="button"
                              className="experience-project-action-btn is-gold"
                              onClick={(e) =>
                                onOpenProjectPreview?.(
                                  {
                                    id: rel.projectId,
                                    title: rel.title,
                                    liveUrl: rel.liveUrl,
                                    isLive: rel.isLive,
                                  },
                                  e.currentTarget
                                )
                              }
                            >
                              Preview Live ⤢
                            </button>
                          )}
                        </div>
                      </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {skills.length > 0 && (
                <div className="experience-detail-block">
                  <h4>Technologies &amp; Skills</h4>
                  <ul className="experience-skills-chips">
                    {skills.map((skill) => (
                      <li key={skill} className="experience-skill-chip">
                        {skill}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(media.length > 0 || links.length > 0) && (
                <div className="experience-detail-block">
                  <h4>Supporting Media &amp; References</h4>
                  <div className="experience-refs-row">
                    {media.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="experience-ref-pill is-media"
                        disabled={isPreviewMode}
                        onClick={(e) =>
                          onOpenMedia?.(
                            {
                              id: item.id,
                              label: item.type === 'pdf' ? 'DOCUMENT' : 'MEDIA',
                              title: item.caption || experience.title,
                              institution: experience.organization || '',
                              attachment: {
                                src: item.src,
                                type: item.type === 'pdf' ? 'pdf' : 'image',
                                shape: 'auto',
                                label: item.caption || 'View Attachment',
                              },
                            },
                            e.currentTarget
                          )
                        }
                      >
                        <span aria-hidden="true">
                          {item.type === 'pdf' ? '📄' : '🖼'}
                        </span>
                        <span>{item.caption || 'View attachment'}</span>
                      </button>
                    ))}

                    {links.map((link) => (
                      <a
                        key={link.id}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="experience-ref-pill"
                      >
                        <span>{link.label}</span>
                        <span aria-hidden="true">↗</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  )
}
