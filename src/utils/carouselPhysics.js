/**
 * Pure sliding & swipe physics helpers for the FIFA-style ServiceCardCarousel.
 */

/**
 * Compute shortest signed step delta from `fromIndex` to `toIndex` on a circular list.
 */
export function computeShortestCircularDelta(fromIndex, toIndex, count) {
  if (count <= 1) return 0
  const from = ((fromIndex % count) + count) % count
  const to = ((toIndex % count) + count) % count
  if (from === to) return 0
  const forward = (to - from + count) % count
  const backward = forward - count
  return Math.abs(forward) <= Math.abs(backward) ? forward : backward
}

/**
 * Determine how many slides to advance on finger/pointer release using both drag distance and flick velocity.
 */
export function resolveSwipeStepDelta({
  dxPx = 0,
  elapsedMs = 100,
  pitchPx = 360,
  count = 1,
  currentIndex = 0,
}) {
  if (count <= 1 || pitchPx <= 0) return 0
  const safeElapsed = Math.max(16, Number(elapsedMs) || 100)
  const vx = dxPx / safeElapsed // px per ms; negative = swiping left (next)
  const ratio = -dxPx / pitchPx

  let rawSteps = 0
  if (Math.abs(ratio) >= 0.2) {
    rawSteps = Math.round(ratio)
    if (rawSteps === 0) rawSteps = ratio > 0 ? 1 : -1
  } else if (Math.abs(vx) >= 0.25 && Math.abs(dxPx) >= 12) {
    rawSteps = dxPx < 0 ? 1 : -1
  }

  // Keep multi-card swipes smooth and controlled
  rawSteps = Math.max(-2, Math.min(2, rawSteps))

  // Non-wrapping 2-item carousel clamps cleanly to [0, 1]
  if (count === 2) {
    const clampedTarget = Math.max(0, Math.min(1, currentIndex + rawSteps))
    return clampedTarget - currentIndex
  }

  return rawSteps
}

/**
 * Continuous scale, opacity, and stacking depth for any slide at signed `dist` from center.
 */
export function computeSlideVisuals(dist) {
  const absDist = Math.abs(dist)
  const scale = Number(Math.max(0.76, 1 - Math.min(absDist, 1.6) * 0.13).toFixed(4))
  let opacity = 0
  if (absDist <= 1) {
    opacity = Number((1 - absDist * 0.5).toFixed(4))
  } else if (absDist < 1.85) {
    opacity = Number(Math.max(0, 0.5 * (1 - (absDist - 1) / 0.85)).toFixed(4))
  }
  const zIndex = Math.max(1, Math.round(10 - Math.min(absDist, 4) * 2))
  return { scale, opacity, zIndex }
}
