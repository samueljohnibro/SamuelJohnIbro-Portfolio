/**
 * Determine whether a DOMRect intersects the active viewport window.
 */
export function isRectInViewport(
  rect,
  viewportHeight,
  { topMarginPx = 20, bottomVisibleRatio = 0.98 } = {}
) {
  if (!rect || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return false
  }
  if (rect.width <= 0 && rect.height <= 0) {
    return false
  }
  return rect.top < viewportHeight * bottomVisibleRatio && rect.bottom > -topMarginPx
}

/**
 * Sort reveal candidates in natural visual reading order:
 * 1. Explicit priority descending (e.g. sticky navbar leads softly)
 * 2. Top row band ascending (top-to-bottom visually)
 * 3. Horizontal position ascending (left-to-right within the same row)
 * 4. Explicit fine-grained order ascending
 */
export function sortRevealCandidates(candidates = [], { rowBandPx = 28 } = {}) {
  const safeBand = Math.max(1, Number(rowBandPx) || 28)
  return [...candidates].sort((a, b) => {
    const prioDiff = Number(b.priority || 0) - Number(a.priority || 0)
    if (prioDiff !== 0) return prioDiff

    const aBand = Math.round(Number(a.top || 0) / safeBand)
    const bBand = Math.round(Number(b.top || 0) / safeBand)
    if (aBand !== bBand) return aBand - bBand

    const leftDiff = Number(a.left || 0) - Number(b.left || 0)
    if (Math.abs(leftDiff) > 4) return leftDiff

    return Number(a.order || 0) - Number(b.order || 0)
  })
}

/**
 * Assign capped progressive stagger delays (in ms) to a sorted candidate batch.
 */
export function computeRevealSchedule(
  sortedCandidates = [],
  { baseDelayMs = 0, stepMs = 75, maxDelayMs = 400 } = {}
) {
  return sortedCandidates.map((item, index) => ({
    ...item,
    delayMs: Math.min(maxDelayMs, Math.max(0, baseDelayMs + index * stepMs)),
  }))
}
