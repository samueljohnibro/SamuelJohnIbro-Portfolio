/**
 * Compute a safe animation step duration across normal rAF ticks,
 * privacy-quantized timers, and window-switch/sleep resume gaps.
 */
export function computeFrameDeltaSec(
  nowMs,
  previousClockMs,
  { maxDeltaSec = 0.05, defaultDeltaSec = 1 / 60 } = {}
) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : 0
  const safePrev = Number.isFinite(previousClockMs) ? previousClockMs : safeNow

  let dtSec
  let nextClockMs

  if (safeNow > safePrev) {
    const rawGapSec = (safeNow - safePrev) / 1000
    dtSec = rawGapSec <= 0.25 ? rawGapSec : defaultDeltaSec
    nextClockMs = safeNow
  } else if (safePrev - safeNow < 160) {
    dtSec = defaultDeltaSec
    nextClockMs = safePrev + defaultDeltaSec * 1000
  } else {
    dtSec = 0.004
    nextClockMs = safeNow
  }

  return {
    dtSec: Math.min(maxDeltaSec, Math.max(0.001, dtSec)),
    nextClockMs,
  }
}

/**
 * Reset the CanvasRenderingContext2D matrix and clear the entire physical
 * backing store before re-applying DPR scaling so DPI/GPU context resets
 * can never leave trailing lines or white smears across frames.
 */
export function prepareCanvasFrame(ctx, canvas, width, height, dpr) {
  if (!ctx || !canvas) return false
  if (width <= 0 || height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
    return false
  }
  if (typeof ctx.isContextLost === 'function' && ctx.isContextLost()) {
    return false
  }

  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([])
  }

  return true
}
