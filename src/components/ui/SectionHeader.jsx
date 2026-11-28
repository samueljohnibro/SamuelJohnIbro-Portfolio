import { renderRichText } from '../../utils/richText.jsx'

export function SectionHeader({
  label,
  heading,
  headingId,
  intro = '',
  introClassName = 'section-intro',
  aside = null,
}) {
  return (
    <div className={`section-header${aside ? ' has-aside' : ''}`}>
      <div className="section-header-main">
        {label && <p className="section-label">{label}</p>}
        {heading && <h2 id={headingId}>{heading}</h2>}
        {intro && <p className={introClassName}>{renderRichText(intro)}</p>}
      </div>
      {aside && <div className="section-header-aside">{aside}</div>}
    </div>
  )
}
