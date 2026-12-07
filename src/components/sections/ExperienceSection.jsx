import { groupExperiencesForPublic } from '../../data/experienceMeta.js'
import { SectionHeader } from '../ui/SectionHeader.jsx'
import { ExperienceTimelineItem } from './ExperienceTimelineItem.jsx'

export function ExperienceSection({
  experienceSection,
  experiences = [],
  expandedId = null,
  onToggleExpand,
  onNavigateProject,
  onOpenProjectPreview,
  onOpenMedia,
  loading = false,
}) {
  if (experienceSection?.visible === false) {
    return null
  }

  const { confirmed, planned } = groupExperiencesForPublic(experiences)
  const showPlanned = experienceSection?.showPlanned !== false && planned.length > 0
  const hasAny = confirmed.length > 0 || showPlanned

  return (
    <section
      id="experience"
      className="section experience-section"
      aria-labelledby="experience-heading"
    >
      <SectionHeader
        label={experienceSection?.label || '02 — EXPERIENCE'}
        heading={experienceSection?.heading || 'Professional journey.'}
        headingId="experience-heading"
        intro={experienceSection?.intro || ''}
        aside={
          hasAny ? (
            <div className="section-meta-badge">
              <span>TIMELINE</span>
              <strong>
                {confirmed.length}{' '}
                {confirmed.length === 1 ? 'Engagement' : 'Engagements'}
                {showPlanned ? ` · ${planned.length} Planned` : ''}
              </strong>
            </div>
          ) : null
        }
      />

      {loading && !hasAny ? (
        <div className="experience-empty-card" data-reveal="up">
          <p>Loading timeline...</p>
        </div>
      ) : !hasAny ? (
        <div className="experience-empty-card" data-reveal="up">
          <span className="experience-empty-kicker">EXPERIENCE TIMELINE</span>
          <h3>Chronological record ready</h3>
          <p>
            Verified professional roles, freelance work, technical training, and
            upcoming milestones published from Portfolio Studio appear here.
          </p>
        </div>
      ) : (
        <div className="experience-content-stack">
          {confirmed.length > 0 && (
            <div className="experience-timeline" role="list">
              {confirmed.map((exp) => (
                <div key={exp.id} role="listitem" data-reveal="up">
                  <ExperienceTimelineItem
                    experience={exp}
                    isExpanded={expandedId === exp.id}
                    onToggle={() => onToggleExpand?.(exp.id)}
                    onNavigateProject={onNavigateProject}
                    onOpenProjectPreview={onOpenProjectPreview}
                    onOpenMedia={onOpenMedia}
                  />
                </div>
              ))}
            </div>
          )}

          {showPlanned && (
            <div className="experience-roadmap-block">
              <div className="experience-roadmap-head" data-reveal="up">
                <div>
                  <span className="experience-roadmap-kicker">
                    FUTURE DIRECTION
                  </span>
                  <h3>
                    {experienceSection?.plannedHeading || 'Upcoming & Roadmap'}
                  </h3>
                </div>
                <span className="experience-roadmap-disclaimer">
                  Intended milestones &amp; upcoming plans — distinct from confirmed history
                </span>
              </div>

              <div className="experience-timeline is-roadmap" role="list">
                {planned.map((exp) => (
                  <div key={exp.id} role="listitem" data-reveal="up">
                    <ExperienceTimelineItem
                      experience={exp}
                      isExpanded={expandedId === exp.id}
                      onToggle={() => onToggleExpand?.(exp.id)}
                      onNavigateProject={onNavigateProject}
                      onOpenProjectPreview={onOpenProjectPreview}
                      onOpenMedia={onOpenMedia}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
