import { describe, expect, it } from 'vitest'
import {
  SHOWCASE_DESKTOP_STEP_SPAN,
  computeShowcaseRunwayMetrics,
  computeShowcaseScrollIndex,
  computeShowcaseTargetScrollY,
  getShowcaseNavbarClearance,
  shouldUseStickyShowcaseDeck,
} from '../src/utils/projectsShowcaseLayout.js'

describe('Projects Showcase Layout & Sticky Clearance', () => {
  it('always clears the floating navbar on desktop landscape viewports even when card is tall', () => {
    const metrics = computeShowcaseRunwayMetrics({
      viewportWidth: 1280,
      viewportHeight: 720,
      navbarBottom: 74,
      stickyHeight: 700,
      total: 6,
    })

    expect(metrics.isSticky).toBe(true)
    expect(metrics.stickyTop).toBeGreaterThanOrEqual(86)
    expect(metrics.stickyTop).toBeGreaterThan(74)
    expect(metrics.stepSpan).toBe(SHOWCASE_DESKTOP_STEP_SPAN)
    expect(metrics.minHeight).toBeGreaterThan(700 + 5 * SHOWCASE_DESKTOP_STEP_SPAN)
  })

  it('gently centers the showcase deck below the navbar when viewport has extra height', () => {
    const metrics = computeShowcaseRunwayMetrics({
      viewportWidth: 1440,
      viewportHeight: 900,
      navbarBottom: 74,
      stickyHeight: 540,
      total: 6,
    })

    expect(metrics.isSticky).toBe(true)
    expect(metrics.navbarClearance).toBe(88)
    expect(metrics.stickyTop).toBe(108)
    expect(metrics.stickyTop + 540).toBeLessThan(900)
  })

  it('disables sticky scroll-trapping on mobile portrait and cramped phone landscape viewports', () => {
    const mobilePortrait = computeShowcaseRunwayMetrics({
      viewportWidth: 390,
      viewportHeight: 844,
      navbarBottom: 66,
      stickyHeight: 880,
      total: 6,
    })
    expect(mobilePortrait.isSticky).toBe(false)
    expect(mobilePortrait.minHeight).toBeNull()
    expect(mobilePortrait.stickyTop).toBeGreaterThanOrEqual(76)

    const phoneLandscape = computeShowcaseRunwayMetrics({
      viewportWidth: 844,
      viewportHeight: 390,
      navbarBottom: 64,
      stickyHeight: 500,
      total: 6,
    })
    expect(phoneLandscape.isSticky).toBe(false)
    expect(phoneLandscape.minHeight).toBeNull()
  })

  it('keeps sticky scroll-switching active on standard desktop landscape dimensions', () => {
    expect(
      shouldUseStickyShowcaseDeck({ viewportWidth: 1024, viewportHeight: 576, total: 6 })
    ).toBe(true)
    expect(
      shouldUseStickyShowcaseDeck({ viewportWidth: 1280, viewportHeight: 720, total: 6 })
    ).toBe(true)
    expect(
      shouldUseStickyShowcaseDeck({ viewportWidth: 1280, viewportHeight: 720, total: 1 })
    ).toBe(false)
    expect(
      shouldUseStickyShowcaseDeck({ viewportWidth: 980, viewportHeight: 1024, total: 6 })
    ).toBe(false)
    expect(
      shouldUseStickyShowcaseDeck({ viewportWidth: 768, viewportHeight: 1024, total: 6 })
    ).toBe(false)
  })

  it('maps scroll positions to project indices and round-trips target scroll positions accurately', () => {
    const total = 6
    const stickyTop = 92
    const stepSpan = SHOWCASE_DESKTOP_STEP_SPAN
    const runwayPageTop = 2400

    for (let idx = 0; idx < total; idx += 1) {
      const targetScrollY = computeShowcaseTargetScrollY({
        scrollY: 1800,
        runwayTop: runwayPageTop - 1800,
        stickyTop,
        stepSpan,
        index: idx,
        isSticky: true,
      })

      const runwayTopAtTarget = runwayPageTop - targetScrollY
      const resolvedIdx = computeShowcaseScrollIndex({
        runwayTop: runwayTopAtTarget,
        stickyTop,
        stepSpan,
        total,
      })
      expect(resolvedIdx).toBe(idx)
    }
  })

  it('computes safe fallback navbar clearance when DOM measurement is unavailable', () => {
    expect(getShowcaseNavbarClearance({ viewportWidth: 1280, navbarBottom: null })).toBe(88)
    expect(getShowcaseNavbarClearance({ viewportWidth: 390, navbarBottom: null })).toBe(76)
    expect(getShowcaseNavbarClearance({ viewportWidth: 1280, navbarBottom: 82 })).toBe(94)
  })
})
