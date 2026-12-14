import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  LOCKED_VIEWPORT_CONTENT,
  ensureLockedViewportMeta,
  installZoomLock,
  isMultiTouchZoomEvent,
  isWheelZoomEvent,
  isZoomKeyboardShortcut,
} from '../src/utils/zoomLock.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function createMockEventTarget() {
  const listeners = new Map()
  return {
    addEventListener(type, fn, options) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push({ fn, options })
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type)
      if (!list) return
      const idx = list.findIndex((entry) => entry.fn === fn)
      if (idx !== -1) list.splice(idx, 1)
    },
    dispatch(type, eventProps = {}) {
      let prevented = false
      const event = {
        type,
        defaultPrevented: false,
        preventDefault() {
          prevented = true
          this.defaultPrevented = true
        },
        ...eventProps,
      }
      for (const entry of [...(listeners.get(type) || [])]) {
        entry.fn(event)
      }
      return { event, prevented }
    },
    listenerCount(type) {
      return (listeners.get(type) || []).length
    },
  }
}

function createMockEnv({ initialViewportContent = 'width=device-width, initial-scale=1.0', scale = 1 } = {}) {
  const attrs = new Map([
    ['name', 'viewport'],
    ['content', initialViewportContent],
  ])
  const setCalls = []
  const metaEl = {
    getAttribute(key) {
      return attrs.get(key) ?? null
    },
    setAttribute(key, val) {
      attrs.set(key, String(val))
      setCalls.push({ key, val: String(val) })
    },
  }

  const win = {
    ...createMockEventTarget(),
    visualViewport: { scale },
  }

  const doc = {
    ...createMockEventTarget(),
    head: {
      appendChild() {},
    },
    querySelector(sel) {
      if (sel === 'meta[name="viewport"]') return metaEl
      return null
    },
    createElement() {
      return metaEl
    },
  }

  return { win, doc, metaEl, setCalls }
}

function createMockElement(tagName, interactive = false) {
  return {
    tagName: tagName.toUpperCase(),
    closest(selector) {
      if (!interactive) return null
      return selector.toLowerCase().includes(tagName.toLowerCase()) ? this : null
    },
  }
}

describe('Site-wide zoom lock (desktop PC, trackpad, keyboard & mobile touch)', () => {
  it('locks viewport meta across all HTML entry points and Worker 404 shell', () => {
    const htmlSources = [
      'index.html',
      'docs/index.html',
      'worker/index.js',
      'src/seo/portfolioSeo.js',
    ]

    for (const relPath of htmlSources) {
      const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8')
      expect(content, `${relPath} must lock minimum/maximum scale`).toContain(
        LOCKED_VIEWPORT_CONTENT
      )
    }
  })

  it('enforces touch-action pan-x pan-y and >= 16px form inputs across all stylesheets', () => {
    const indexCss = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8')
    expect(indexCss).toContain('touch-action: pan-x pan-y;')
    expect(indexCss).toContain('text-size-adjust: 100%;')
    expect(indexCss).toContain('font-size: max(16px, 1rem)')

    const appCss = fs.readFileSync(path.join(ROOT, 'src/App.css'), 'utf8')
    const reviewInputBlock = appCss.slice(
      appCss.indexOf('.review-input,\r\n.review-textarea') !== -1
        ? appCss.indexOf('.review-input,\r\n.review-textarea')
        : appCss.indexOf('.review-input,\n.review-textarea')
    ).slice(0, 420)
    expect(reviewInputBlock).toContain('font-size: 1rem;')

    const platformSelectBlock = appCss.slice(
      appCss.indexOf('.review-profile-platform-select {')
    ).slice(0, 320)
    expect(platformSelectBlock).toContain('font-size: 1rem;')

    const sortSelectBlock = appCss.slice(
      appCss.indexOf('.reviews-sort-select {')
    ).slice(0, 260)
    expect(sortSelectBlock).toContain('font-size: 1rem;')

    const commerceCss = fs.readFileSync(path.join(ROOT, 'src/styles/commerce.css'), 'utf8')
    expect(commerceCss).not.toMatch(/\.catalog-search-input\s*\{[^}]*font-size:\s*0\./)
    expect(commerceCss).not.toMatch(/\.commerce-textarea\s*\{[^}]*font-size:\s*0\./)

    const adminCss = fs.readFileSync(path.join(ROOT, 'src/admin/admin.css'), 'utf8')
    expect(adminCss).not.toMatch(/\.admin-select\s*\{[^}]*font-size:\s*0\./)
  })

  it('blocks desktop PC Ctrl/Cmd+wheel and trackpad pinch zoom while allowing normal scroll', () => {
    const { win, doc, metaEl } = createMockEnv()
    const dispose = installZoomLock(win, doc)

    expect(metaEl.getAttribute('content')).toBe(LOCKED_VIEWPORT_CONTENT)

    expect(win.dispatch('wheel', { ctrlKey: true, deltaY: -40 }).prevented).toBe(true)
    expect(win.dispatch('wheel', { metaKey: true, deltaY: 30 }).prevented).toBe(true)
    expect(win.dispatch('wheel', { ctrlKey: false, metaKey: false, deltaY: 120 }).prevented).toBe(
      false
    )

    expect(isWheelZoomEvent({ ctrlKey: true })).toBe(true)
    expect(isWheelZoomEvent({ ctrlKey: false, metaKey: false })).toBe(false)

    dispose()
    expect(win.listenerCount('wheel')).toBe(0)
  })

  it('blocks keyboard zoom shortcuts without blocking normal typing, copy/paste, AltGr, or Ctrl+0', () => {
    const { win, doc } = createMockEnv()
    const dispose = installZoomLock(win, doc)

    const blocked = [
      { ctrlKey: true, key: '+', code: 'Equal' },
      { ctrlKey: true, key: '=', code: 'Equal' },
      { ctrlKey: true, key: '-', code: 'Minus' },
      { ctrlKey: true, key: '+', code: 'NumpadAdd' },
      { ctrlKey: true, key: '-', code: 'NumpadSubtract' },
      { metaKey: true, key: '+', code: 'Equal' },
      { metaKey: true, key: '-', code: 'Minus' },
    ]
    for (const ev of blocked) {
      expect(isZoomKeyboardShortcut(ev)).toBe(true)
      expect(win.dispatch('keydown', ev).prevented).toBe(true)
    }

    const allowed = [
      { ctrlKey: false, metaKey: false, key: '+', code: 'Equal' },
      { ctrlKey: false, metaKey: false, key: '-', code: 'Minus' },
      { ctrlKey: true, key: 'c', code: 'KeyC' },
      { ctrlKey: true, key: 'v', code: 'KeyV' },
      { ctrlKey: true, key: '0', code: 'Digit0' },
      { ctrlKey: true, altKey: true, key: '+', code: 'Equal' },
    ]
    for (const ev of allowed) {
      expect(isZoomKeyboardShortcut(ev)).toBe(false)
      expect(win.dispatch('keydown', ev).prevented).toBe(false)
    }

    dispose()
  })

  it('blocks Safari gesture events, multi-touch pinch, and non-interactive double-tap zoom', () => {
    const { win, doc } = createMockEnv()
    const dispose = installZoomLock(win, doc)

    expect(doc.dispatch('gesturestart').prevented).toBe(true)
    expect(doc.dispatch('gesturechange').prevented).toBe(true)
    expect(doc.dispatch('gestureend').prevented).toBe(true)

    expect(
      doc.dispatch('touchstart', { touches: [{ clientX: 10, clientY: 10 }, { clientX: 50, clientY: 50 }] })
        .prevented
    ).toBe(true)
    expect(
      doc.dispatch('touchmove', { touches: [{ clientX: 10, clientY: 10 }, { clientX: 70, clientY: 70 }] })
        .prevented
    ).toBe(true)
    expect(
      doc.dispatch('touchmove', { touches: [{ clientX: 10, clientY: 10 }], scale: 1.25 }).prevented
    ).toBe(true)
    expect(isMultiTouchZoomEvent({ touches: [{ clientX: 10, clientY: 10 }], scale: 1 })).toBe(false)

    // Non-interactive rapid double tap is blocked
    const divTarget = createMockElement('div', false)
    doc.dispatch('touchstart', { touches: [{ clientX: 100, clientY: 100 }] })
    expect(
      doc.dispatch('touchend', {
        touches: [],
        changedTouches: [{ clientX: 100, clientY: 100 }],
        timeStamp: 1000,
        target: divTarget,
      }).prevented
    ).toBe(false)

    doc.dispatch('touchstart', { touches: [{ clientX: 104, clientY: 102 }] })
    expect(
      doc.dispatch('touchend', {
        touches: [],
        changedTouches: [{ clientX: 104, clientY: 102 }],
        timeStamp: 1180,
        target: divTarget,
      }).prevented
    ).toBe(true)

    // Interactive rapid double tap (e.g., clicking stars or carousel arrows) is NEVER suppressed
    const buttonTarget = createMockElement('button', true)
    doc.dispatch('touchstart', { touches: [{ clientX: 200, clientY: 200 }] })
    doc.dispatch('touchend', {
      touches: [],
      changedTouches: [{ clientX: 200, clientY: 200 }],
      timeStamp: 2000,
      target: buttonTarget,
    })
    doc.dispatch('touchstart', { touches: [{ clientX: 202, clientY: 201 }] })
    expect(
      doc.dispatch('touchend', {
        touches: [],
        changedTouches: [{ clientX: 202, clientY: 201 }],
        timeStamp: 2150,
        target: buttonTarget,
      }).prevented
    ).toBe(false)

    dispose()
  })

  it('recovers drifted visualViewport scale on focusout and replaces prior lock cleanly', () => {
    const { win, doc, setCalls } = createMockEnv({ scale: 1.25 })
    const disposeFirst = installZoomLock(win, doc)
    const disposeSecond = installZoomLock(win, doc)

    // No duplicate listeners after re-install
    expect(win.listenerCount('wheel')).toBe(1)
    expect(doc.listenerCount('touchmove')).toBe(1)

    const beforeFocusOut = setCalls.length
    doc.dispatch('focusout')
    expect(setCalls.length).toBeGreaterThan(beforeFocusOut)
    expect(setCalls[setCalls.length - 1].val).toBe(LOCKED_VIEWPORT_CONTENT)

    expect(ensureLockedViewportMeta(doc).getAttribute('content')).toBe(LOCKED_VIEWPORT_CONTENT)

    disposeFirst()
    disposeSecond()
    expect(win.listenerCount('wheel')).toBe(0)
    expect(doc.listenerCount('focusout')).toBe(0)
  })
})
