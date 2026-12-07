import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { DEFAULT_PORTFOLIO, resolveHeadlineParts } from '../../data/defaultPortfolio.js'
import { renderRichText } from '../../utils/richText.jsx'
import { getSkillLogoUrl, shuffleArray } from '../../data/skillLogos.js'

const TYPEWRITER_SPEED = 55
const TYPEWRITER_RESTART_DELAY = 7000

/**
 * Measure exact visual line-break boundaries and heights for the full headline
 * inside its live CSS box so words type onto their final line without jumping.
 */
function measureHeroLineLayout(measureEl, fullText) {
  if (!measureEl || !fullText || typeof window === 'undefined') {
    return null
  }

  const totalRect = measureEl.getBoundingClientRect()
  if (totalRect.width <= 0 || totalRect.height <= 0) {
    return null
  }

  const computed = window.getComputedStyle(measureEl)
  const fontSize = parseFloat(computed.fontSize) || 16
  const parsedLineHeight = parseFloat(computed.lineHeight)
  const lineHeightPx = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : fontSize * 0.97
  const lineBreakThreshold = Math.max(8, lineHeightPx * 0.45)

  const walker = document.createTreeWalker(measureEl, NodeFilter.SHOW_TEXT)
  const textRuns = []
  let cursor = 0
  let currentNode = walker.nextNode()
  while (currentNode) {
    const len = currentNode.textContent ? currentNode.textContent.length : 0
    if (len > 0) {
      textRuns.push({ node: currentNode, start: cursor, end: cursor + len })
      cursor += len
    }
    currentNode = walker.nextNode()
  }

  if (textRuns.length === 0 || cursor !== fullText.length) {
    return null
  }

  const range = document.createRange()
  const lineStarts = []
  let currentLineTop = null
  let runIndex = 0

  for (let i = 0; i < fullText.length; i += 1) {
    if (/\s/.test(fullText[i])) continue

    while (runIndex < textRuns.length && i >= textRuns[runIndex].end) {
      runIndex += 1
    }
    const run = textRuns[runIndex]
    if (!run) break

    const localOffset = i - run.start
    range.setStart(run.node, localOffset)
    range.setEnd(run.node, localOffset + 1)
    const rect = range.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue

    if (currentLineTop === null) {
      lineStarts.push(0)
      currentLineTop = rect.top
    } else if (rect.top - currentLineTop > lineBreakThreshold) {
      lineStarts.push(i)
      currentLineTop = rect.top
    }
  }

  if (lineStarts.length === 0) {
    return null
  }

  const lines = lineStarts.map((start, idx) => ({
    start,
    end: idx + 1 < lineStarts.length ? lineStarts[idx + 1] : fullText.length,
  }))
  const perLineHeight = totalRect.height / lines.length
  const heights = lines.map((_, idx) =>
    idx + 1 === lines.length ? totalRect.height : perLineHeight * (idx + 1)
  )

  return { lines, heights }
}

function sliceLineHeadlineParts(
  activeText,
  lineStart,
  lineEnd,
  beforeEnd,
  accentEnd
) {
  const clampedEnd = Math.min(activeText.length, lineEnd)
  if (clampedEnd <= lineStart) {
    return { before: '', accent: '', after: '' }
  }

  const sliceRange = (rangeStart, rangeEnd) => {
    const start = Math.max(lineStart, rangeStart)
    const end = Math.min(clampedEnd, rangeEnd)
    return end > start ? activeText.slice(start, end) : ''
  }

  return {
    before: sliceRange(0, beforeEnd),
    accent: sliceRange(beforeEnd, accentEnd),
    after: sliceRange(accentEnd, clampedEnd),
  }
}

function renderHeadlineParts(parts) {
  return (
    <>
      {parts.before && (
        <span className="hero-primary-text">{parts.before}</span>
      )}
      {parts.accent && (
        <span className="hero-accent-text">{parts.accent}</span>
      )}
      {parts.after && (
        <span className="hero-primary-text">{parts.after}</span>
      )}
    </>
  )
}

function areHeroLineLayoutsEqual(a, b) {
  if (a === b) return true
  if (!a || !b) return false
  if (a.text !== b.text || a.accent !== b.accent) return false
  if (a.lines.length !== b.lines.length) return false
  for (let i = 0; i < a.lines.length; i += 1) {
    if (
      a.lines[i].start !== b.lines[i].start ||
      a.lines[i].end !== b.lines[i].end ||
      Math.abs(a.heights[i] - b.heights[i]) > 0.25
    ) {
      return false
    }
  }
  return true
}

export function HeroSection({
  hero,
  brandName,
  organizationName,
  jobTitle = '',
  location = '',
  skills = [],
  credentials = [],
  liveProjectCount = 0,
  restartSignal = 0,
}) {
  const heroText = hero?.headline || DEFAULT_PORTFOLIO.hero.headline
  const [typedCount, setTypedCount] = useState(null)
  const [heroLineLayout, setHeroLineLayout] = useState(null)

  const typewriterTimerRef = useRef(null)
  const restartTypingRef = useRef(null)
  const hasPlayedInitialRevealRef = useRef(false)
  const heroSectionRef = useRef(null)
  const heroMeasureRef = useRef(null)

  const clearTypewriterTimer = useCallback(() => {
    if (typewriterTimerRef.current) {
      window.clearTimeout(typewriterTimerRef.current)
      typewriterTimerRef.current = null
    }
  }, [])

  const restartTyping = useCallback(() => {
    clearTypewriterTimer()
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setTypedCount(null)
      return
    }
    setTypedCount(0)

    let currentCount = 0
    const typeNextCharacter = () => {
      currentCount += 1
      setTypedCount(currentCount)

      if (currentCount < heroText.length) {
        typewriterTimerRef.current = window.setTimeout(
          typeNextCharacter,
          TYPEWRITER_SPEED
        )
      } else {
        typewriterTimerRef.current = window.setTimeout(() => {
          restartTypingRef.current?.()
        }, TYPEWRITER_RESTART_DELAY)
      }
    }

    typewriterTimerRef.current = window.setTimeout(
      typeNextCharacter,
      TYPEWRITER_SPEED
    )
  }, [clearTypewriterTimer, heroText])

  useEffect(() => {
    restartTypingRef.current = restartTyping
  }, [restartTyping])

  useEffect(() => {
    if (restartSignal > 0) {
      const id = window.setTimeout(() => {
        restartTyping()
      }, 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [restartSignal, restartTyping])

  useEffect(() => {
    const heroElement = heroSectionRef.current
    if (!heroElement || typeof window === 'undefined' || !heroText) {
      return undefined
    }

    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return undefined
    }

    let isHeroVisible = false

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return

        if (entry.isIntersecting) {
          if (isHeroVisible) return
          isHeroVisible = true
          if (!hasPlayedInitialRevealRef.current) {
            hasPlayedInitialRevealRef.current = true
            clearTypewriterTimer()
            typewriterTimerRef.current = window.setTimeout(() => {
              restartTypingRef.current?.()
            }, TYPEWRITER_RESTART_DELAY)
          } else {
            restartTyping()
          }
        } else {
          isHeroVisible = false
          clearTypewriterTimer()
          setTypedCount(null)
        }
      },
      { threshold: 0.05 }
    )

    observer.observe(heroElement)

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTypewriterTimer()
        setTypedCount(null)
      } else if (isHeroVisible) {
        restartTyping()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isHeroVisible = false
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      observer.disconnect()
      clearTypewriterTimer()
    }
  }, [clearTypewriterTimer, heroText, restartTyping])

  const headlineSplit = useMemo(
    () => resolveHeadlineParts(heroText, hero?.accentPhrase),
    [heroText, hero?.accentPhrase]
  )

  useLayoutEffect(() => {
    const measureEl = heroMeasureRef.current
    if (!measureEl || typeof window === 'undefined') {
      return undefined
    }

    let active = true
    const updateLineLayout = () => {
      if (!active) return
      const measured = measureHeroLineLayout(measureEl, heroText)
      if (!measured) return
      const nextLayout = {
        text: heroText,
        accent: hero?.accentPhrase || '',
        ...measured,
      }
      setHeroLineLayout((prev) =>
        areHeroLineLayoutsEqual(prev, nextLayout) ? prev : nextLayout
      )
    }

    let observer = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateLineLayout)
      observer.observe(measureEl)
    }

    Promise.resolve().then(updateLineLayout)

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(updateLineLayout).catch(() => {})
    }

    return () => {
      active = false
      observer?.disconnect()
    }
  }, [heroText, hero?.accentPhrase])

  const isTyping = typedCount !== null
  const activeHeroText = isTyping
    ? heroText.slice(0, Math.min(typedCount, heroText.length))
    : heroText
  const typedLen = activeHeroText.length
  const beforeEnd = headlineSplit.before.length
  const accentEnd = beforeEnd + headlineSplit.accent.length

  const activeLineLayout =
    heroLineLayout &&
    heroLineLayout.text === heroText &&
    heroLineLayout.accent === (hero?.accentPhrase || '')
      ? heroLineLayout
      : null

  let activeLineCount = 1
  if (isTyping && activeLineLayout) {
    for (let i = 1; i < activeLineLayout.lines.length; i += 1) {
      if (typedLen > activeLineLayout.lines[i].start) {
        activeLineCount = i + 1
      } else {
        break
      }
    }
  }

  const heroHeadingHeight =
    isTyping && activeLineLayout
      ? activeLineLayout.heights[activeLineCount - 1]
      : null
  const renderedHeroLines =
    isTyping && activeLineLayout
      ? activeLineLayout.lines
          .slice(0, activeLineCount)
          .map((line) =>
            sliceLineHeadlineParts(
              activeHeroText,
              line.start,
              line.end,
              beforeEnd,
              accentEnd
            )
          )
      : null
  const fallbackHeroParts =
    isTyping && !renderedHeroLines
      ? sliceLineHeadlineParts(activeHeroText, 0, typedLen, beforeEnd, accentEnd)
      : null

  // Collect all visible skill names (unlimited).
  const rawCapabilityItems = useMemo(() => {
    const items = []
    for (const group of skills || []) {
      if (!group || group.visible === false) continue
      for (const skill of group.items || []) {
        if (skill && !items.includes(skill)) {
          items.push(skill)
        }
      }
    }
    return items
  }, [skills])

  // Keep a randomly-shuffled stable copy.
  // useState initializer runs only once (before skills loads from the API),
  // so we keep a ref-guarded effect that shuffles exactly once when items arrive.
  const [capabilityItems, setCapabilityItems] = useState([])
  const didShuffleRef = useRef(false)
  useEffect(() => {
    if (rawCapabilityItems.length > 0 && !didShuffleRef.current) {
      didShuffleRef.current = true
      setCapabilityItems(shuffleArray([...rawCapabilityItems]))
    }
  }, [rawCapabilityItems])

  const primaryCredential = useMemo(
    () => (credentials || []).find((c) => c && c.visible !== false) || null,
    [credentials]
  )

  const secondaryCredential = useMemo(
    () =>
      (credentials || []).find(
        (c) =>
          c &&
          c.visible !== false &&
          c.id !== primaryCredential?.id &&
          String(c.label || '').toUpperCase().includes('CERT')
      ) || null,
    [credentials, primaryCredential]
  )

  return (
    <section
      id="home"
      className="hero-section"
      ref={heroSectionRef}
      aria-label="Introduction"
    >
      <div className="hero-grid">
        <div className="hero-main">
          {hero?.eyebrow && (
            <p className="eyebrow" data-reveal="up" data-reveal-order="1">
              {hero.eyebrow}
            </p>
          )}

          <p className="hero-identity" data-reveal="up" data-reveal-order="2">
            <span>{brandName}</span>
            {organizationName && (
              <>
                <span className="hero-identity-sep" aria-hidden="true">
                  •
                </span>
                <span className="hero-identity-org">{organizationName}</span>
              </>
            )}
          </p>

          <div className="hero-headline-stage" data-reveal="up" data-reveal-order="3">
            <div
              className="hero-measure"
              aria-hidden="true"
              ref={heroMeasureRef}
            >
              {renderHeadlineParts(headlineSplit)}
            </div>

            <h1
              aria-label={heroText}
              className={
                heroHeadingHeight !== null ? 'hero-headline-animated' : undefined
              }
              style={
                heroHeadingHeight !== null
                  ? { height: `${heroHeadingHeight}px` }
                  : undefined
              }
            >
              {!isTyping ? (
                <span className="hero-typewriter">
                  {renderHeadlineParts(headlineSplit)}
                </span>
              ) : (
                <span className="hero-typewriter" aria-hidden="true">
                  {renderedHeroLines
                    ? renderedHeroLines.map((parts, idx) => {
                        const isCurrentLine = idx === renderedHeroLines.length - 1
                        const hasText = Boolean(
                          parts.before || parts.accent || parts.after
                        )
                        return (
                          <span key={idx} className="hero-line">
                            {renderHeadlineParts(parts)}
                            {isCurrentLine && !hasText && '\u200b'}
                            {isCurrentLine && (
                              <span
                                className="hero-cursor-anchor"
                                aria-hidden="true"
                              >
                                <span className="hero-cursor" />
                              </span>
                            )}
                          </span>
                        )
                      })
                    : (
                      <>
                        {renderHeadlineParts(fallbackHeroParts)}
                        {!activeHeroText && '\u200b'}
                        <span className="hero-cursor-anchor" aria-hidden="true">
                          <span className="hero-cursor" />
                        </span>
                      </>
                    )}
                </span>
              )}
            </h1>
          </div>

          {hero?.description && (
            <p className="hero-description" data-reveal="up" data-reveal-order="4">
              {renderRichText(hero.description)}
            </p>
          )}

          <div className="hero-actions" data-reveal="up" data-reveal-order="5">
            {hero?.primaryCta?.label && (
              <a
                href={hero.primaryCta.href || '#projects'}
                target={hero.primaryCta.newTab ? '_blank' : undefined}
                rel={
                  hero.primaryCta.newTab ? 'noopener noreferrer' : undefined
                }
                className="primary-button"
              >
                {hero.primaryCta.label}
              </a>
            )}

            {hero?.secondaryCta?.label && (
              <a
                href={hero.secondaryCta.href || '#contact'}
                target={hero.secondaryCta.newTab ? '_blank' : undefined}
                rel={
                  hero.secondaryCta.newTab ? 'noopener noreferrer' : undefined
                }
                className="secondary-button"
              >
                {hero.secondaryCta.label}
              </a>
            )}
          </div>
        </div>

        <aside
          className="hero-telemetry-card"
          aria-label="Engineering profile summary"
          data-reveal="up"
          data-reveal-order="4"
        >
          <div className="hero-telemetry-top">
            <span className="hero-telemetry-badge">
              <span className="hero-telemetry-dot" aria-hidden="true" />
              <span>PROFILE BRIEF</span>
            </span>
            {liveProjectCount > 0 && (
              <span className="hero-telemetry-count">
                {liveProjectCount} Live {liveProjectCount === 1 ? 'Build' : 'Builds'}
              </span>
            )}
          </div>

          <div className="hero-telemetry-identity">
            <strong>{brandName}</strong>
            {jobTitle && <span>{jobTitle}</span>}
          </div>

          <dl className="hero-telemetry-list">
            {organizationName && (
              <div className="hero-telemetry-row">
                <dt>Venture</dt>
                <dd>{organizationName}</dd>
              </div>
            )}
            {primaryCredential && (
              <div className="hero-telemetry-row">
                <dt>{primaryCredential.label || 'Education'}</dt>
                <dd>
                  {primaryCredential.title}
                  {primaryCredential.institution
                    ? ` · ${primaryCredential.institution}`
                    : ''}
                </dd>
              </div>
            )}
            {secondaryCredential && (
              <div className="hero-telemetry-row">
                <dt>{secondaryCredential.label || 'Credential'}</dt>
                <dd>{secondaryCredential.title}</dd>
              </div>
            )}
            {location && (
              <div className="hero-telemetry-row">
                <dt>Location</dt>
                <dd>{location}</dd>
              </div>
            )}
          </dl>

          <div className="hero-telemetry-footer">
            <a href="#experience" className="hero-telemetry-link">
              <span>Explore timeline</span>
              <span aria-hidden="true">→</span>
            </a>
            <a href="#projects" className="hero-telemetry-link">
              <span>Selected work</span>
              <span aria-hidden="true">↓</span>
            </a>
          </div>
        </aside>
      </div>

      {capabilityItems.length > 0 && (
        <div
          className="hero-stack-strip"
          aria-label="Core technical capabilities"
          data-reveal="soft"
          data-reveal-order="6"
        >
          <span className="hero-stack-label" aria-hidden="true">CORE TOOLKIT</span>
          {/*
            hero-stack-marquee-window: flex:1 + min-width:0 + overflow:hidden
            This is the CRITICAL wrapper — without it the track is a flex
            child and gets squashed to fit the container, making animation invisible.
            The track must be wider than the viewport to scroll; it can only do
            that inside a constrained overflow:hidden parent.
          */}
          <div className="hero-stack-marquee-window" aria-hidden="true">
            {/* 4× copies → seamless loop even with few items on wide viewports */}
            <div className="hero-stack-track">
              {[
                ...capabilityItems,
                ...capabilityItems,
                ...capabilityItems,
                ...capabilityItems,
              ].map((item, idx) => {
                const logoUrl = getSkillLogoUrl(item)
                if (!logoUrl) return null
                return (
                  <span key={`${item}-${idx}`} className="hero-stack-logo-item">
                    <img
                      src={logoUrl}
                      alt=""
                      decoding="async"
                      draggable="false"
                      onError={(e) => {
                        // Silently hide logos the CDN doesn't serve
                        e.currentTarget.parentElement.style.display = 'none'
                      }}
                    />
                  </span>
                )
              })}
            </div>
          </div>
          {/* Screen-reader-only list of technologies */}
          <ul className="sr-only">
            {capabilityItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
