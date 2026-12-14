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
import {
  collectUniqueToolkitLogos,
  shuffleWithSeed,
} from '../../data/skillLogos.js'
import { isHeroHeadlineInView } from '../../utils/viewportReveal.js'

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
  const isTypingActiveRef = useRef(false)
  const heroSectionRef = useRef(null)
  const heroHeadlineStageRef = useRef(null)
  const heroMeasureRef = useRef(null)

  const clearTypewriterTimer = useCallback(() => {
    if (typewriterTimerRef.current) {
      window.clearTimeout(typewriterTimerRef.current)
      typewriterTimerRef.current = null
    }
  }, [])

  const isHeroCurrentlyInView = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return false
    }
    const heroEl = heroSectionRef.current
    const headlineEl = heroHeadlineStageRef.current
    if (!heroEl && !headlineEl) return false
    return isHeroHeadlineInView(
      heroEl ? heroEl.getBoundingClientRect() : null,
      headlineEl ? headlineEl.getBoundingClientRect() : null,
      window.innerHeight || document.documentElement?.clientHeight || 0,
      { isDocumentHidden: Boolean(document.hidden) }
    )
  }, [])

  const stopTyping = useCallback(() => {
    clearTypewriterTimer()
    isTypingActiveRef.current = false
    setTypedCount(null)
  }, [clearTypewriterTimer])

  // Continuous typewriter loop while viewing the hero section (never blocked by
  // reduced-motion settings; immediately stops if the user scrolls past the hero).
  const restartTyping = useCallback(() => {
    clearTypewriterTimer()
    if (typeof window === 'undefined' || !heroText || !isHeroCurrentlyInView()) {
      isTypingActiveRef.current = false
      setTypedCount(null)
      return
    }
    isTypingActiveRef.current = true
    setTypedCount(0)

    let currentCount = 0
    const typeNextCharacter = () => {
      if (!isTypingActiveRef.current || !isHeroCurrentlyInView()) {
        stopTyping()
        return
      }
      currentCount += 1
      setTypedCount(currentCount)

      if (currentCount < heroText.length) {
        typewriterTimerRef.current = window.setTimeout(
          typeNextCharacter,
          TYPEWRITER_SPEED
        )
      } else {
        typewriterTimerRef.current = window.setTimeout(() => {
          if (isTypingActiveRef.current && isHeroCurrentlyInView()) {
            restartTypingRef.current?.()
          } else {
            stopTyping()
          }
        }, TYPEWRITER_RESTART_DELAY)
      }
    }

    typewriterTimerRef.current = window.setTimeout(
      typeNextCharacter,
      TYPEWRITER_SPEED
    )
  }, [clearTypewriterTimer, heroText, isHeroCurrentlyInView, stopTyping])

  useEffect(() => {
    restartTypingRef.current = restartTyping
  }, [restartTyping])

  useEffect(() => {
    const heroElement = heroSectionRef.current
    const headlineElement = heroHeadlineStageRef.current
    if ((!heroElement && !headlineElement) || typeof window === 'undefined' || !heroText) {
      return undefined
    }

    const syncVisibility = () => {
      const visible = isHeroCurrentlyInView()
      if (visible) {
        if (!isTypingActiveRef.current || !typewriterTimerRef.current) {
          restartTypingRef.current?.()
        }
      } else if (isTypingActiveRef.current || typewriterTimerRef.current) {
        stopTyping()
      }
    }

    // Evaluate immediately on mount so typing starts right away when viewing the hero
    // and stays completely stopped if the user landed below the hero (e.g. #projects).
    const initialId = window.setTimeout(syncVisibility, 0)

    let observer = null
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(syncVisibility, {
        threshold: [0, 0.05],
      })
      if (headlineElement) observer.observe(headlineElement)
      if (heroElement) observer.observe(heroElement)
    }

    let scrollRafId = null
    const handleScrollOrResize = () => {
      if (scrollRafId !== null) return
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null
        syncVisibility()
      })
    }

    window.addEventListener('scroll', handleScrollOrResize, { passive: true })
    window.addEventListener('resize', handleScrollOrResize, { passive: true })
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('pageshow', syncVisibility)

    return () => {
      window.clearTimeout(initialId)
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId)
      }
      window.removeEventListener('scroll', handleScrollOrResize)
      window.removeEventListener('resize', handleScrollOrResize)
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('pageshow', syncVisibility)
      observer?.disconnect()
      isTypingActiveRef.current = false
      clearTypewriterTimer()
    }
  }, [clearTypewriterTimer, heroText, isHeroCurrentlyInView, stopTyping])

  useEffect(() => {
    if (restartSignal > 0 && typeof window !== 'undefined') {
      const id = window.setTimeout(() => {
        if (isHeroCurrentlyInView()) {
          restartTypingRef.current?.()
        }
      }, 60)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [isHeroCurrentlyInView, restartSignal])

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

  // Reserve the full measured headline height so typing never shifts or bounces
  // any content below the headline (description, CTAs, or lower page sections).
  const fullHeadlineHeight =
    activeLineLayout && activeLineLayout.heights.length > 0
      ? activeLineLayout.heights[activeLineLayout.heights.length - 1]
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

  // Collect all visible skill names for screen readers (case-insensitively deduplicated).
  const capabilityNames = useMemo(() => {
    const names = []
    const seen = new Set()
    for (const group of skills || []) {
      if (!group || group.visible === false) continue
      for (const skill of group.items || []) {
        const clean = typeof skill === 'string' ? skill.trim() : ''
        const key = clean.toLowerCase()
        if (clean && !seen.has(key)) {
          seen.add(key)
          names.push(clean)
        }
      }
    }
    return names
  }, [skills])

  // Collect strictly unique visual logos (deduplicated by logo slug & URL so
  // different skills sharing the same icon — e.g. Cloudflare & Cloudflare D1,
  // SQL & PostgreSQL — never repeat a logo in the Core Toolkit strip).
  const uniqueToolkitLogos = useMemo(
    () => collectUniqueToolkitLogos(skills),
    [skills]
  )

  // Defer random shuffle seed until after hydration so SSR HTML matches cleanly,
  // while staying stable across typewriter ticks and reacting to live skill updates.
  const [toolkitShuffleSeed, setToolkitShuffleSeed] = useState(null)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const timerId = window.setTimeout(() => {
      setToolkitShuffleSeed(
        (prev) => prev ?? (Math.floor(Math.random() * 0x7fffffff) || 1)
      )
    }, 0)
    return () => window.clearTimeout(timerId)
  }, [])

  const toolkitLogos = useMemo(
    () =>
      toolkitShuffleSeed === null
        ? uniqueToolkitLogos
        : shuffleWithSeed(uniqueToolkitLogos, toolkitShuffleSeed),
    [uniqueToolkitLogos, toolkitShuffleSeed]
  )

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

          <div
            ref={heroHeadlineStageRef}
            className="hero-headline-stage"
            data-reveal="up"
            data-reveal-order="3"
            style={
              fullHeadlineHeight !== null
                ? { minHeight: `${Math.ceil(fullHeadlineHeight)}px` }
                : undefined
            }
          >
            <div
              className="hero-measure"
              aria-hidden="true"
              ref={heroMeasureRef}
            >
              {renderHeadlineParts(headlineSplit)}
            </div>

            <h1 aria-label={heroText}>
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

      {toolkitLogos.length > 0 && (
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
              {[0, 1, 2, 3].flatMap((copyIdx) =>
                toolkitLogos.map((logo) => (
                  <span
                    key={`${logo.slug}-${copyIdx}`}
                    className="hero-stack-logo-item"
                  >
                    <img
                      src={logo.url}
                      alt=""
                      decoding="async"
                      draggable="false"
                      onError={(e) => {
                        // Silently hide logos the CDN doesn't serve
                        e.currentTarget.parentElement.style.display = 'none'
                      }}
                    />
                  </span>
                ))
              )}
            </div>
          </div>
          {/* Screen-reader-only list of technologies */}
          <ul className="sr-only">
            {capabilityNames.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
