import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  computeFrameDeltaSec,
  prepareCanvasFrame,
} from '../src/utils/spaceCanvasLifecycle.js'
import {
  computeRevealSchedule,
  isRectInViewport,
  sortRevealCandidates,
} from '../src/utils/viewportReveal.js'

describe('SpaceBackground canvas lifecycle hardening', () => {
  it('resets transform, clears full physical buffer, and restores DPR scaling per frame', () => {
    const calls = []
    const ctx = {
      globalAlpha: 0.4,
      globalCompositeOperation: 'lighter',
      isContextLost: () => false,
      setTransform: vi.fn((...args) => calls.push(['setTransform', ...args])),
      clearRect: vi.fn((...args) => calls.push(['clearRect', ...args])),
      setLineDash: vi.fn((dash) => calls.push(['setLineDash', ...dash])),
    }
    const canvas = { width: 2880, height: 1620 }

    const ok = prepareCanvasFrame(ctx, canvas, 1920, 1080, 1.5)
    expect(ok).toBe(true)
    expect(calls[0]).toEqual(['setTransform', 1, 0, 0, 1, 0, 0])
    expect(calls[1]).toEqual(['clearRect', 0, 0, 2880, 1620])
    expect(calls[2]).toEqual(['setTransform', 1.5, 0, 0, 1.5, 0, 0])
    expect(calls[3]).toEqual(['setLineDash'])
    expect(ctx.globalAlpha).toBe(1)
    expect(ctx.globalCompositeOperation).toBe('source-over')
  })

  it('aborts cleanly when canvas dimensions are zero or GPU context is lost', () => {
    const lostCtx = {
      isContextLost: () => true,
      setTransform: vi.fn(),
      clearRect: vi.fn(),
    }
    expect(prepareCanvasFrame(lostCtx, { width: 100, height: 100 }, 100, 100, 1)).toBe(
      false
    )
    expect(lostCtx.setTransform).not.toHaveBeenCalled()

    const validCtx = {
      isContextLost: () => false,
      setTransform: vi.fn(),
      clearRect: vi.fn(),
    }
    expect(prepareCanvasFrame(validCtx, { width: 0, height: 100 }, 0, 100, 1)).toBe(
      false
    )
    expect(validCtx.clearRect).not.toHaveBeenCalled()
  })

  it('clamps wake-from-background frame deltas so animations never jump or smear', () => {
    const resumeStep = computeFrameDeltaSec(190000, 10000)
    expect(resumeStep.dtSec).toBeCloseTo(1 / 60, 5)
    expect(resumeStep.nextClockMs).toBe(190000)

    const slowStep = computeFrameDeltaSec(10120, 10000)
    expect(slowStep.dtSec).toBe(0.05)

    const quantizedStep = computeFrameDeltaSec(10000, 10040)
    expect(quantizedStep.dtSec).toBeCloseTo(1 / 60, 5)
    expect(quantizedStep.nextClockMs).toBeCloseTo(10040 + 1000 / 60, 4)
  })
})

describe('Priority-first viewport & ordered scroll reveal scheduler', () => {
  it('identifies active viewport elements cleanly vs offscreen elements', () => {
    expect(
      isRectInViewport({ top: 40, bottom: 260, width: 400, height: 220 }, 900)
    ).toBe(true)
    expect(
      isRectInViewport({ top: 1050, bottom: 1350, width: 400, height: 300 }, 900)
    ).toBe(false)
    expect(
      isRectInViewport({ top: -400, bottom: -50, width: 400, height: 350 }, 900)
    ).toBe(false)
    expect(
      isRectInViewport({ top: 200, bottom: 200, width: 0, height: 0 }, 900)
    ).toBe(false)
  })

  it('orders navbar first, then top-to-bottom rows left-to-right, capping stagger delays', () => {
    const candidates = [
      { element: 'telemetry-card', top: 184, left: 680, priority: 0, order: 4 },
      { element: 'hero-cta', top: 440, left: 48, priority: 0, order: 5 },
      { element: 'hero-eyebrow', top: 112, left: 48, priority: 0, order: 1 },
      { element: 'navbar', top: 14, left: 24, priority: 10, order: 0 },
      { element: 'hero-headline', top: 180, left: 48, priority: 0, order: 3 },
      { element: 'hero-identity', top: 140, left: 48, priority: 0, order: 2 },
    ]

    const sorted = sortRevealCandidates(candidates, { rowBandPx: 28 })
    expect(sorted.map((item) => item.element)).toEqual([
      'navbar',
      'hero-eyebrow',
      'hero-identity',
      'hero-headline',
      'telemetry-card',
      'hero-cta',
    ])

    const scheduled = computeRevealSchedule(sorted, {
      baseDelayMs: 40,
      stepMs: 78,
      maxDelayMs: 360,
    })
    expect(scheduled.map((item) => item.delayMs)).toEqual([
      40,
      118,
      196,
      274,
      352,
      360,
    ])
  })
})

describe('HeroSection unstoppable typewriter animation guard', () => {
  it('never disables or stops the hero typing loop via reduced-motion, scroll-exit, or tab-hidden guards', () => {
    const heroSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/sections/HeroSection.jsx'),
      'utf8'
    )
    const codeOnly = heroSource
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
    expect(codeOnly).not.toMatch(/prefers-reduced-motion/i)
    expect(codeOnly).not.toMatch(/new\s+IntersectionObserver/)
    expect(codeOnly).not.toMatch(/if\s*\(\s*document\.hidden\s*\)\s*\{[\s\S]{0,120}clearTypewriterTimer/)
    expect(codeOnly).toMatch(/restartTypingRef\.current\?\.\(\)/)
    expect(codeOnly).toMatch(/TYPEWRITER_RESTART_DELAY/)
  })
})
