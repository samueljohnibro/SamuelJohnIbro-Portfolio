export const STICKY_SHOWCASE_MIN_HEIGHT = 480
export const SHOWCASE_DESKTOP_STEP_SPAN = 320
export const SHOWCASE_MOBILE_STEP_SPAN = 240
export const SHOWCASE_DESKTOP_END_DWELL = 180
export const SHOWCASE_MOBILE_END_DWELL = 140
export const SHOWCASE_BOTTOM_GUTTER = 16

/**
 * Compute minimum safe top offset below the fixed floating navbar.
 * Guarantees the showcase toolbar and active card never tuck behind the navbar.
 */
export function getShowcaseNavbarClearance({
  viewportWidth = 1280,
  navbarBottom = null,
} = {}) {
  const isMobile = viewportWidth <= 768
  const fallback = isMobile ? 74 : 88
  const gap = isMobile ? 10 : 12

  if (
    typeof navbarBottom === 'number' &&
    Number.isFinite(navbarBottom) &&
    navbarBottom > 0
  ) {
    return Math.max(fallback, Math.ceil(navbarBottom + gap))
  }

  return fallback
}

/**
 * Activate the sticky vertical scroll-runway on both desktop and mobile
 * whenever there are multiple projects and enough vertical height for the
 * compact showcase deck to sit cleanly below the navbar.
 * Only falls back to natural flow on ultra-short viewports (< 480px tall,
 * such as a phone rotated horizontally).
 */
export function shouldUseStickyShowcaseDeck({
  viewportHeight = 800,
  total = 0,
} = {}) {
  return total > 1 && viewportHeight >= STICKY_SHOWCASE_MIN_HEIGHT
}

/**
 * Compute runway height, safe sticky top offset, and step span for the
 * interactive project showcase deck across both desktop and mobile.
 */
export function computeShowcaseRunwayMetrics({
  viewportWidth = 1280,
  viewportHeight = 800,
  navbarBottom = null,
  stickyHeight = 520,
  total = 0,
} = {}) {
  const isMobile = viewportWidth <= 768
  const navbarClearance = getShowcaseNavbarClearance({
    viewportWidth,
    navbarBottom,
  })
  const availableHeight = Math.max(
    260,
    Math.floor(viewportHeight - navbarClearance - SHOWCASE_BOTTOM_GUTTER)
  )
  const isSticky = shouldUseStickyShowcaseDeck({
    viewportHeight,
    total,
  })

  if (!isSticky) {
    return {
      isSticky: false,
      minHeight: null,
      stickyTop: navbarClearance,
      stepSpan: 0,
      availableHeight,
      navbarClearance,
    }
  }

  const safeStickyHeight =
    typeof stickyHeight === 'number' &&
    Number.isFinite(stickyHeight) &&
    stickyHeight > 0
      ? stickyHeight
      : Math.min(isMobile ? 510 : 560, availableHeight)

  // Gently center vertically within remaining viewport space below the navbar,
  // while strictly clamping stickyTop >= navbarClearance so it NEVER overlaps.
  const slack = Math.max(0, availableHeight - safeStickyHeight)
  const maxCenterOffset = isMobile ? 28 : 22
  const stickyTop = Math.round(
    navbarClearance + Math.min(maxCenterOffset, slack / 2)
  )
  const stepSpan = isMobile
    ? SHOWCASE_MOBILE_STEP_SPAN
    : SHOWCASE_DESKTOP_STEP_SPAN
  const endDwell = isMobile
    ? SHOWCASE_MOBILE_END_DWELL
    : SHOWCASE_DESKTOP_END_DWELL
  const minHeight = Math.ceil(
    safeStickyHeight + (total - 1) * stepSpan + endDwell
  )

  return {
    isSticky: true,
    minHeight,
    stickyTop,
    stepSpan,
    availableHeight,
    navbarClearance,
  }
}

/**
 * Map current vertical scroll position through the runway to the active card index.
 */
export function computeShowcaseScrollIndex({
  runwayTop = 0,
  stickyTop = 88,
  stepSpan = SHOWCASE_DESKTOP_STEP_SPAN,
  total = 0,
} = {}) {
  if (total <= 1 || stepSpan <= 0) return 0
  const scrolled = stickyTop - runwayTop
  if (scrolled <= 0) return 0
  const rawIdx = Math.floor((scrolled + stepSpan * 0.35) / stepSpan)
  return Math.max(0, Math.min(total - 1, rawIdx))
}

/**
 * Compute target window scrollY when programmatically selecting a card in the deck.
 */
export function computeShowcaseTargetScrollY({
  scrollY = 0,
  runwayTop = 0,
  stickyTop = 88,
  stepSpan = SHOWCASE_DESKTOP_STEP_SPAN,
  index = 0,
  isSticky = true,
} = {}) {
  const safeIndex = Math.max(0, Math.floor(index))
  if (!isSticky || stepSpan <= 0) {
    return Math.max(0, Math.round(scrollY + runwayTop - stickyTop))
  }
  return Math.max(
    0,
    Math.round(scrollY + runwayTop - stickyTop + safeIndex * stepSpan + 8)
  )
}
