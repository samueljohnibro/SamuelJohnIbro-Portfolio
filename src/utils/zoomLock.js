export const LOCKED_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no'

const ZOOM_KEY_VALUES = new Set(['+', '=', '-', '_', 'Add', 'Subtract'])
const ZOOM_KEY_CODES = new Set([
  'Equal',
  'Minus',
  'NumpadAdd',
  'NumpadSubtract',
])

const INTERACTIVE_TOUCH_SELECTOR = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'label',
  'summary',
  '[contenteditable]',
  '[role="button"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
].join(', ')

const DOUBLE_TAP_WINDOW_MS = 320
const DOUBLE_TAP_RADIUS_PX = 48
const TAP_MAX_DRIFT_PX = 14

const activeCleanups = new WeakMap()

export function isZoomKeyboardShortcut(event) {
  if (!event || (!event.ctrlKey && !event.metaKey) || event.altKey) {
    return false
  }
  const key = typeof event.key === 'string' ? event.key : ''
  const code = typeof event.code === 'string' ? event.code : ''
  return ZOOM_KEY_VALUES.has(key) || ZOOM_KEY_CODES.has(code)
}

export function isWheelZoomEvent(event) {
  return Boolean(event && (event.ctrlKey || event.metaKey))
}

export function isMultiTouchZoomEvent(event) {
  if (!event) return false
  if (event.touches && event.touches.length > 1) {
    return true
  }
  if (
    typeof event.scale === 'number' &&
    Number.isFinite(event.scale) &&
    event.scale !== 1
  ) {
    return true
  }
  return false
}

export function isInteractiveTouchTarget(target) {
  if (!target || typeof target !== 'object') return false
  const element =
    typeof target.closest === 'function'
      ? target
      : target.parentElement && typeof target.parentElement.closest === 'function'
        ? target.parentElement
        : null
  if (!element) return false
  return Boolean(element.closest(INTERACTIVE_TOUCH_SELECTOR))
}

export function ensureLockedViewportMeta(doc) {
  if (!doc || typeof doc.querySelector !== 'function') return null
  let meta = doc.querySelector('meta[name="viewport"]')
  if (!meta && doc.head && typeof doc.createElement === 'function') {
    meta = doc.createElement('meta')
    meta.setAttribute('name', 'viewport')
    doc.head.appendChild(meta)
  }
  if (meta && meta.getAttribute('content') !== LOCKED_VIEWPORT_CONTENT) {
    meta.setAttribute('content', LOCKED_VIEWPORT_CONTENT)
  }
  return meta
}

/**
 * Installs document- and window-level zoom guards so the site never zooms in
 * across desktop PCs (Ctrl/Cmd+wheel, laptop trackpad pinch, Ctrl/Cmd +/-),
 * touchscreens, tablets, and mobile browsers (pinch, Safari gestures,
 * double-tap smart zoom, and visualViewport scale drift).
 */
export function installZoomLock(
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null
) {
  if (!win || !doc) {
    return () => {}
  }

  const existingCleanup = activeCleanups.get(win)
  if (typeof existingCleanup === 'function') {
    existingCleanup()
  }

  ensureLockedViewportMeta(doc)

  let activeTapStart = null
  let lastTap = { time: 0, x: 0, y: 0 }

  const handleWheel = (event) => {
    if (isWheelZoomEvent(event)) {
      event.preventDefault()
    }
  }

  const handleKeyDown = (event) => {
    if (isZoomKeyboardShortcut(event)) {
      event.preventDefault()
    }
  }

  const handleGesture = (event) => {
    event.preventDefault()
  }

  const handleTouchStart = (event) => {
    if (isMultiTouchZoomEvent(event)) {
      activeTapStart = null
      event.preventDefault()
      return
    }
    if (event.touches && event.touches.length === 1) {
      const touch = event.touches[0]
      activeTapStart = {
        x: touch.clientX ?? 0,
        y: touch.clientY ?? 0,
      }
    } else {
      activeTapStart = null
    }
  }

  const handleTouchMove = (event) => {
    if (isMultiTouchZoomEvent(event)) {
      activeTapStart = null
      event.preventDefault()
      return
    }
    if (activeTapStart && event.touches && event.touches.length === 1) {
      const touch = event.touches[0]
      const dx = (touch.clientX ?? 0) - activeTapStart.x
      const dy = (touch.clientY ?? 0) - activeTapStart.y
      if (dx * dx + dy * dy > TAP_MAX_DRIFT_PX * TAP_MAX_DRIFT_PX) {
        activeTapStart = null
      }
    }
  }

  const handleTouchEnd = (event) => {
    const startPoint = activeTapStart
    activeTapStart = null

    if (
      !startPoint ||
      (event.touches && event.touches.length > 0) ||
      !event.changedTouches ||
      event.changedTouches.length !== 1
    ) {
      return
    }

    const touch = event.changedTouches[0]
    const x = touch.clientX ?? 0
    const y = touch.clientY ?? 0
    const driftX = x - startPoint.x
    const driftY = y - startPoint.y
    if (driftX * driftX + driftY * driftY > TAP_MAX_DRIFT_PX * TAP_MAX_DRIFT_PX) {
      return
    }

    const now = typeof event.timeStamp === 'number' && event.timeStamp > 0
      ? event.timeStamp
      : Date.now()
    const elapsed = now - lastTap.time
    const dx = x - lastTap.x
    const dy = y - lastTap.y
    const withinRadius =
      dx * dx + dy * dy <= DOUBLE_TAP_RADIUS_PX * DOUBLE_TAP_RADIUS_PX

    if (
      elapsed > 0 &&
      elapsed <= DOUBLE_TAP_WINDOW_MS &&
      withinRadius &&
      !isInteractiveTouchTarget(event.target)
    ) {
      event.preventDefault()
      lastTap = { time: 0, x: 0, y: 0 }
      return
    }

    lastTap = { time: now, x, y }
  }

  const handleTouchCancel = () => {
    activeTapStart = null
  }

  const recoverViewportScale = () => {
    const vv = win.visualViewport
    if (!vv || typeof vv.scale !== 'number' || vv.scale <= 1.01) {
      return
    }
    const meta = ensureLockedViewportMeta(doc)
    if (meta) {
      // Force WebKit/iOS Safari to re-parse the viewport and snap scale back to 1.0
      meta.setAttribute(
        'content',
        'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no'
      )
      meta.setAttribute('content', LOCKED_VIEWPORT_CONTENT)
    }
  }

  win.addEventListener('wheel', handleWheel, { passive: false, capture: true })
  win.addEventListener('keydown', handleKeyDown, { capture: true })
  doc.addEventListener('gesturestart', handleGesture, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('gesturechange', handleGesture, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('gestureend', handleGesture, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('touchstart', handleTouchStart, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('touchmove', handleTouchMove, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('touchend', handleTouchEnd, {
    passive: false,
    capture: true,
  })
  doc.addEventListener('touchcancel', handleTouchCancel, {
    passive: true,
    capture: true,
  })
  doc.addEventListener('focusout', recoverViewportScale, { capture: true })

  const cleanup = () => {
    win.removeEventListener('wheel', handleWheel, { capture: true })
    win.removeEventListener('keydown', handleKeyDown, { capture: true })
    doc.removeEventListener('gesturestart', handleGesture, { capture: true })
    doc.removeEventListener('gesturechange', handleGesture, { capture: true })
    doc.removeEventListener('gestureend', handleGesture, { capture: true })
    doc.removeEventListener('touchstart', handleTouchStart, { capture: true })
    doc.removeEventListener('touchmove', handleTouchMove, { capture: true })
    doc.removeEventListener('touchend', handleTouchEnd, { capture: true })
    doc.removeEventListener('touchcancel', handleTouchCancel, { capture: true })
    doc.removeEventListener('focusout', recoverViewportScale, { capture: true })
    if (activeCleanups.get(win) === cleanup) {
      activeCleanups.delete(win)
    }
  }

  activeCleanups.set(win, cleanup)
  return cleanup
}
