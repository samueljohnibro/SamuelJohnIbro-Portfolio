import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SHOWCASE_DESKTOP_STEP_SPAN,
  SHOWCASE_MOBILE_STEP_SPAN,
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
    expect(metrics.stickyTop).toBe(110)
    expect(metrics.stickyTop + 540).toBeLessThan(900)
  })

  it('keeps sticky scroll-to-switch active on mobile portrait viewports with safe navbar clearance', () => {
    const mobilePortrait = computeShowcaseRunwayMetrics({
      viewportWidth: 390,
      viewportHeight: 844,
      navbarBottom: 64,
      stickyHeight: 510,
      total: 6,
    })
    expect(mobilePortrait.isSticky).toBe(true)
    expect(mobilePortrait.stepSpan).toBe(SHOWCASE_MOBILE_STEP_SPAN)
    expect(mobilePortrait.stickyTop).toBeGreaterThanOrEqual(74)
    expect(mobilePortrait.stickyTop + 510).toBeLessThan(844)
    expect(mobilePortrait.minHeight).toBeGreaterThan(510 + 5 * SHOWCASE_MOBILE_STEP_SPAN)

    const smallPhone = computeShowcaseRunwayMetrics({
      viewportWidth: 375,
      viewportHeight: 667,
      navbarBottom: 62,
      stickyHeight: 465,
      total: 6,
    })
    expect(smallPhone.isSticky).toBe(true)
    expect(smallPhone.stickyTop).toBeGreaterThanOrEqual(74)
    expect(smallPhone.stickyTop + 465).toBeLessThan(667)
  })

  it('disables sticky scroll-trapping only on ultra-short viewports (< 480px tall) or single project', () => {
    const phoneLandscape = computeShowcaseRunwayMetrics({
      viewportWidth: 844,
      viewportHeight: 390,
      navbarBottom: 64,
      stickyHeight: 420,
      total: 6,
    })
    expect(phoneLandscape.isSticky).toBe(false)
    expect(phoneLandscape.minHeight).toBeNull()

    expect(shouldUseStickyShowcaseDeck({ viewportHeight: 576, total: 6 })).toBe(true)
    expect(shouldUseStickyShowcaseDeck({ viewportHeight: 667, total: 6 })).toBe(true)
    expect(shouldUseStickyShowcaseDeck({ viewportHeight: 844, total: 6 })).toBe(true)
    expect(shouldUseStickyShowcaseDeck({ viewportHeight: 720, total: 1 })).toBe(false)
    expect(shouldUseStickyShowcaseDeck({ viewportHeight: 420, total: 6 })).toBe(false)
  })

  it('maps scroll positions to project indices and round-trips target scroll positions accurately on desktop and mobile', () => {
    const total = 6
    for (const [stickyTop, stepSpan] of [
      [92, SHOWCASE_DESKTOP_STEP_SPAN],
      [96, SHOWCASE_MOBILE_STEP_SPAN],
    ]) {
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
    }
  })

  it('computes safe fallback navbar clearance when DOM measurement is unavailable', () => {
    expect(getShowcaseNavbarClearance({ viewportWidth: 1280, navbarBottom: null })).toBe(88)
    expect(getShowcaseNavbarClearance({ viewportWidth: 390, navbarBottom: null })).toBe(74)
    expect(getShowcaseNavbarClearance({ viewportWidth: 1280, navbarBottom: 82 })).toBe(94)
    expect(getShowcaseNavbarClearance({ viewportWidth: 390, navbarBottom: 68 })).toBe(78)
  })
})

describe('Projects section Write Review CTA prominence', () => {
  it('replaces "+ Review" with a prominent "Write Review" CTA across project cards, showcase sheet, and preview modal', () => {
    const widgetsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ProjectReviewsWidgets.jsx'),
      'utf8'
    )
    const previewSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ProjectPreview.jsx'),
      'utf8'
    )
    const cssSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.css'),
      'utf8'
    )

    expect(widgetsSource).not.toMatch(/\+\s*Review\b/)
    expect(previewSource).not.toMatch(/\+\s*Review\b/)
    expect(widgetsSource).toMatch(/project-write-review-cta/)
    expect(widgetsSource).toMatch(/<span>Write Review<\/span>/)
    expect(previewSource).toMatch(/project-write-review-cta/)
    expect(previewSource).toMatch(/<span>Write Review<\/span>/)

    expect(cssSource).toMatch(/\.project-review-action\.project-write-review-cta\s*\{/)
    expect(cssSource).toMatch(/@keyframes\s+writeReviewGlowPulse/)
    expect(cssSource).toMatch(/@keyframes\s+writeReviewShimmer/)
  })
})
