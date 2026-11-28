import { useRef } from 'react'
import { useMasonryGrid } from '../../hooks/useMasonryGrid.js'
import { SectionHeader } from '../ui/SectionHeader.jsx'

export function SkillsSection({ skillsSection, skills = [] }) {
  const skillsGridRef = useRef(null)

  useMasonryGrid({
    gridRef: skillsGridRef,
    cardSelector: ':scope > .skill-group-card',
    gapCssVar: '--skills-gap',
    defaultGap: 18,
    items: skills,
  })

  if (skillsSection?.visible === false) {
    return null
  }

  const totalSkills = skills.reduce(
    (sum, group) => sum + (Array.isArray(group.items) ? group.items.length : 0),
    0
  )

  return (
    <section
      id="skills"
      className="section skills-section"
      aria-labelledby="skills-heading"
    >
      <SectionHeader
        label={skillsSection?.label}
        heading={skillsSection?.heading}
        headingId="skills-heading"
        aside={
          totalSkills > 0 ? (
            <div className="section-meta-badge">
              <span>CAPABILITIES</span>
              <strong>
                {skills.length} Domains · {totalSkills} Tools
              </strong>
            </div>
          ) : null
        }
      />

      <div ref={skillsGridRef} className="skills-grid">
        {skills.map((group, idx) => {
          const items = Array.isArray(group.items) ? group.items : []
          return (
            <article key={group.id} className="skill-group-card">
              <div className="skill-group-head">
                <div className="skill-group-title-wrap">
                  <span className="skill-group-index" aria-hidden="true">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <h3>{group.title}</h3>
                </div>
                <span className="skill-group-count">
                  {items.length} {items.length === 1 ? 'skill' : 'skills'}
                </span>
              </div>

              {group.description && (
                <p className="skill-group-desc">{group.description}</p>
              )}

              <ul className="skill-chips-list" aria-label={`${group.title} technologies`}>
                {items.map((skill) => (
                  <li key={skill} className="skill-chip">
                    {skill}
                  </li>
                ))}
              </ul>
            </article>
          )
        })}
      </div>
    </section>
  )
}
