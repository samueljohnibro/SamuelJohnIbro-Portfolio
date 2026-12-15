import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  computeShortestCircularDelta,
  computeSlideVisuals,
  resolveSwipeStepDelta,
} from '../src/utils/carouselPhysics.js'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

describe('Always-Sliding Interactive Service Card Carousel Physics & Touch Guarantees', () => {
  it('computes shortest circular slide direction so wrap-around always glides 1 step smoothly', () => {
    expect(computeShortestCircularDelta(7, 0, 8)).toBe(1)
    expect(computeShortestCircularDelta(0, 7, 8)).toBe(-1)
    expect(computeShortestCircularDelta(2, 5, 8)).toBe(3)
    expect(computeShortestCircularDelta(5, 2, 8)).toBe(-3)
    expect(Math.abs(computeShortestCircularDelta(5, 1, 8))).toBe(4)
    expect(computeShortestCircularDelta(3, 3, 8)).toBe(0)
  })

  it('responds accurately to slow finger drags, quick flicks, multi-card swipes, and 2-card edge clamping', () => {
    // Deliberate drag left > 20% of card width -> advance +1
    expect(
      resolveSwipeStepDelta({ dxPx: -95, elapsedMs: 320, pitchPx: 380, count: 6, currentIndex: 1 })
    ).toBe(1)

    // Deliberate drag right -> go -1
    expect(
      resolveSwipeStepDelta({ dxPx: 95, elapsedMs: 320, pitchPx: 380, count: 6, currentIndex: 1 })
    ).toBe(-1)

    // Short fast flick left (velocity > 0.25 px/ms) -> snappy +1
    expect(
      resolveSwipeStepDelta({ dxPx: -30, elapsedMs: 55, pitchPx: 380, count: 6, currentIndex: 0 })
    ).toBe(1)

    // Tiny wiggle -> springs back to 0
    expect(
      resolveSwipeStepDelta({ dxPx: -8, elapsedMs: 200, pitchPx: 380, count: 6, currentIndex: 2 })
    ).toBe(0)

    // 2-card non-wrapping carousel clamps cleanly to [0, 1]
    expect(
      resolveSwipeStepDelta({ dxPx: 140, elapsedMs: 250, pitchPx: 380, count: 2, currentIndex: 0 })
    ).toBe(0)
    expect(
      resolveSwipeStepDelta({ dxPx: -140, elapsedMs: 250, pitchPx: 380, count: 2, currentIndex: 0 })
    ).toBe(1)
    expect(
      resolveSwipeStepDelta({ dxPx: -140, elapsedMs: 250, pitchPx: 380, count: 2, currentIndex: 1 })
    ).toBe(0)
  })

  it('smoothly interpolates scale, opacity, and z-index continuously as cards glide across center', () => {
    const center = computeSlideVisuals(0)
    const halfway = computeSlideVisuals(0.5)
    const side = computeSlideVisuals(1)
    const offstage = computeSlideVisuals(2)

    expect(center.scale).toBe(1)
    expect(center.opacity).toBe(1)
    expect(center.zIndex).toBeGreaterThan(side.zIndex)

    expect(halfway.scale).toBeLessThan(center.scale)
    expect(halfway.scale).toBeGreaterThan(side.scale)
    expect(halfway.opacity).toBeLessThan(center.opacity)
    expect(halfway.opacity).toBeGreaterThan(side.opacity)

    expect(side.opacity).toBeGreaterThan(0.4)
    expect(offstage.opacity).toBe(0)
  })

  it('guarantees always-on CSS sliding transitions and touch-action pan-y on all devices', () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/commerce.css'), 'utf8')
    const carouselSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/ServiceCardCarousel.jsx'),
      'utf8'
    )

    // Continuous GPU-accelerated sliding transition must exist and never be disabled by prefers-reduced-motion
    expect(css).toMatch(/\.fifa-slide-item\s*\{[\s\S]*?transition:[\s\S]*?transform\s+380ms/)
    expect(css).toMatch(/\.fifa-carousel-stage\s*\{[\s\S]*?touch-action:\s*pan-y/)
    expect(css).toMatch(/\.fifa-carousel-viewport\s*\{[\s\S]*?touch-action:\s*pan-y/)

    // Must not disable fifa-slide-item inside any prefers-reduced-motion block
    const reducedBlocks = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\n\}/g) || []
    for (const block of reducedBlocks) {
      expect(block).not.toContain('.fifa-slide-item')
      expect(block).not.toContain('.fifa-step-enter')
    }

    // Unified Pointer Events attached to full carousel stage for mobile + touchscreen desktop drag
    expect(carouselSrc).toContain('onPointerDown={handlePointerDown}')
    expect(carouselSrc).toContain('onPointerMove={handlePointerMove}')
    expect(carouselSrc).toContain('onPointerUp={finishPointerGesture}')
    expect(carouselSrc).toContain('setPointerCapture')

    // Tall cards must NEVER be clipped top or bottom (in-flow sizer + overflow-y: visible + vertical padding)
    expect(carouselSrc).toContain('fifa-height-sizer')
    expect(css).toMatch(/\.fifa-carousel-viewport\s*\{[\s\S]*?overflow-y:\s*visible/)
    expect(css).toMatch(/\.fifa-height-sizer\s*\{[\s\S]*?display:\s*grid/)

    // Mobile vertical scroll-lock during horizontal card swipe + responsive currency bar + soft section fixation
    const appCss = fs.readFileSync(path.join(ROOT_DIR, 'src/App.css'), 'utf8')
    expect(carouselSrc).toContain("addEventListener('touchmove', onTouchMove, { passive: false })")
    expect(appCss).toMatch(/html\s*\{[\s\S]*?scroll-snap-type:\s*y\s+proximity/)
    expect(appCss).toMatch(/\.section\s*\{[\s\S]*?scroll-snap-align:\s*start/)
    expect(css).toMatch(/\.services-currency-picker\s*\{[\s\S]*?max-width:\s*100%[\s\S]*?overflow:\s*hidden/)
    expect(css).toMatch(/\.fifa-wizard-shell\s*\{[\s\S]*?overflow-anchor:\s*none/)
  })
})
