import { useEffect, useRef, useState } from 'react'
import {
  computeShortestCircularDelta,
  computeSlideVisuals,
  resolveSwipeStepDelta,
} from '../utils/carouselPhysics.js'

function measureSlidePitchPx(viewportEl) {
  if (!viewportEl) return 380
  const w = viewportEl.clientWidth || 380
  if (w < 680) {
    return Math.max(210, Math.round(w * 0.74)) + 12
  }
  return Math.min(430, Math.round(w * 0.62)) + 18
}

/**
 * FIFA Quick-Match style Always-Sliding Interactive Coverflow Carousel.
 *
 * - Continuous GPU-accelerated sliding track (infinite seamless wrap for 3+ items,
 *   tactile rubber-band spring for 2 items).
 * - Responds 1:1 to finger swiping from ANY touch position on mobile, tablets,
 *   touchscreen desktops/laptops, stylus, mouse drag, horizontal trackpad swipe,
 *   keyboard arrows, arrow buttons, peeking side cards, and pagination dots.
 * - Always animates smoothly on every device.
 */
export function ServiceCardCarousel({
  items = [],
  activeIndex = 0,
  onChangeIndex,
  onActivateCenter,
  renderCard,
  ariaLabel = 'Choose an option',
}) {
  const count = Array.isArray(items) ? items.length : 0
  const initialSafeIdx = count > 0 ? Math.max(0, Math.min(count - 1, Number(activeIndex) || 0)) : 0

  const [virtualIndex, setVirtualIndex] = useState(initialSafeIdx)
  const [dragPx, setDragPx] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [pitchPx, setPitchPx] = useState(380)

  const stageRef = useRef(null)
  const viewportRef = useRef(null)
  const gestureRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    startTime: 0,
    lockedAxis: null, // 'x' | 'y' | null
    pitch: 380,
  })
  const suppressClickRef = useRef(false)
  const wheelLockUntilRef = useRef(0)

  // Track responsive viewport width so 1:1 finger drag maps accurately to card pitch
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return undefined
    const syncPitch = () => {
      const measured = measureSlidePitchPx(el)
      setPitchPx((prev) => (Math.abs(prev - measured) > 2 ? measured : prev))
    }
    const frameId =
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncPitch) : null
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(syncPitch)
      observer.observe(el)
    }
    window.addEventListener('resize', syncPitch)
    return () => {
      if (frameId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frameId)
      }
      observer?.disconnect()
      window.removeEventListener('resize', syncPitch)
    }
  }, [])

  // Lock vertical page scrolling on mobile/touchscreen desktops the instant horizontal swiping starts
  useEffect(() => {
    const stageEl = stageRef.current
    if (!stageEl || count <= 1) return undefined

    let touchOriginX = 0
    let touchOriginY = 0
    let touchLockedAxis = null

    const onTouchStart = (e) => {
      const t = e.touches?.[0]
      if (!t) return
      touchOriginX = t.clientX
      touchOriginY = t.clientY
      touchLockedAxis = null
    }

    const onTouchMove = (e) => {
      const t = e.touches?.[0]
      if (!t) return
      if (gestureRef.current.lockedAxis === 'x' || touchLockedAxis === 'x') {
        if (e.cancelable) e.preventDefault()
        return
      }
      if (touchLockedAxis === 'y') return

      const absX = Math.abs(t.clientX - touchOriginX)
      const absY = Math.abs(t.clientY - touchOriginY)
      if (absX < 5 && absY < 5) return
      if (absX >= absY * 0.75) {
        touchLockedAxis = 'x'
        if (e.cancelable) e.preventDefault()
      } else if (absY > absX * 1.4) {
        touchLockedAxis = 'y'
      }
    }

    const onTouchEnd = () => {
      touchLockedAxis = null
    }

    stageEl.addEventListener('touchstart', onTouchStart, { passive: true })
    stageEl.addEventListener('touchmove', onTouchMove, { passive: false })
    stageEl.addEventListener('touchend', onTouchEnd, { passive: true })
    stageEl.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      stageEl.removeEventListener('touchstart', onTouchStart)
      stageEl.removeEventListener('touchmove', onTouchMove)
      stageEl.removeEventListener('touchend', onTouchEnd)
      stageEl.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [count])

  if (count === 0) return null

  const canWrap = count >= 3
  const currentWrappedIdx = canWrap
    ? ((virtualIndex % count) + count) % count
    : Math.max(0, Math.min(count - 1, virtualIndex))

  const canGoPrev = canWrap || currentWrappedIdx > 0
  const canGoNext = canWrap || currentWrappedIdx < count - 1

  const slideBy = (delta) => {
    if (!delta || count <= 1) return
    let nextVirtual = virtualIndex + delta
    if (!canWrap) {
      nextVirtual = Math.max(0, Math.min(count - 1, nextVirtual))
    }
    if (nextVirtual === virtualIndex) return
    setVirtualIndex(nextVirtual)
    const nextItemIdx = canWrap
      ? ((nextVirtual % count) + count) % count
      : nextVirtual
    onChangeIndex?.(nextItemIdx)
  }

  const slideToIndex = (targetIdx) => {
    if (count <= 1) return
    const safeTarget = Math.max(0, Math.min(count - 1, targetIdx))
    if (safeTarget === currentWrappedIdx) return
    const delta = canWrap
      ? computeShortestCircularDelta(currentWrappedIdx, safeTarget, count)
      : safeTarget - currentWrappedIdx
    slideBy(delta)
  }

  const applyRubberBand = (rawDx) => {
    if (canWrap) return rawDx
    if (currentWrappedIdx === 0 && rawDx > 0) return rawDx * 0.28
    if (currentWrappedIdx === count - 1 && rawDx < 0) return rawDx * 0.28
    return rawDx
  }

  // Unified Pointer Events: handles mobile touch, touchscreen desktop/laptop, stylus & mouse drag
  // from ANY touch position on the carousel viewport!
  const handlePointerDown = (e) => {
    if (count <= 1) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target instanceof Element && e.target.closest('.fifa-nav-arrow')) return

    const livePitch = measureSlidePitchPx(viewportRef.current)
    gestureRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      startTime: performance.now(),
      lockedAxis: null,
      pitch: livePitch,
    }
    suppressClickRef.current = false
  }

  const handlePointerMove = (e) => {
    const g = gestureRef.current
    if (!g.active || g.pointerId !== e.pointerId) return

    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    g.lastX = e.clientX

    if (!g.lockedAxis) {
      const absX = Math.abs(dx)
      const absY = Math.abs(dy)
      if (absX < 5 && absY < 5) return
      if (absY > absX * 1.4) {
        // Deliberate vertical page scroll — yield immediately
        g.lockedAxis = 'y'
        g.active = false
        return
      }
      g.lockedAxis = 'x'
      suppressClickRef.current = true
      setIsDragging(true)
      try {
        e.currentTarget?.setPointerCapture?.(e.pointerId)
      } catch {
        // ignore if pointer capture isn't supported
      }
    }

    if (g.lockedAxis === 'x') {
      setDragPx(applyRubberBand(dx))
    }
  }

  const finishPointerGesture = (e) => {
    const g = gestureRef.current
    if (!g.active || g.pointerId !== e.pointerId) return

    const wasHorizontal = g.lockedAxis === 'x'
    const dx = (e.clientX ?? g.lastX) - g.startX
    const elapsedMs = performance.now() - g.startTime
    const livePitch = g.pitch || pitchPx

    g.active = false
    g.lockedAxis = null
    g.pointerId = null

    try {
      if (e.currentTarget?.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // ignore
    }

    if (wasHorizontal) {
      const stepDelta = resolveSwipeStepDelta({
        dxPx: dx,
        elapsedMs,
        pitchPx: livePitch,
        count,
        currentIndex: currentWrappedIdx,
      })
      setIsDragging(false)
      setDragPx(0)
      if (stepDelta !== 0) {
        slideBy(stepDelta)
      }
      // Prevent trailing synthetic click from triggering card selection after a swipe
      setTimeout(() => {
        suppressClickRef.current = false
      }, 60)
    } else {
      setIsDragging(false)
      setDragPx(0)
    }
  }

  // Smooth horizontal two-finger trackpad / precision touchpad support
  const handleWheel = (e) => {
    if (count <= 1) return
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 18) return
    const now = performance.now()
    if (now < wheelLockUntilRef.current) return
    wheelLockUntilRef.current = now + 340
    slideBy(e.deltaX > 0 ? 1 : -1)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      if (canGoPrev) slideBy(-1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (canGoNext) slideBy(1)
    }
  }

  // Build visible + pre-staged virtual slots around virtualIndex so both single swipes
  // AND multi-step dot clicks always slide physically without teleporting.
  const renderedSlots = []
  if (count === 1) {
    renderedSlots.push(0)
  } else if (count === 2) {
    renderedSlots.push(0, 1)
  } else {
    const halfSpan = Math.max(2, Math.min(4, Math.ceil(count / 2)))
    for (let offset = -halfSpan; offset <= halfSpan; offset++) {
      renderedSlots.push(virtualIndex + offset)
    }
  }

  const dragSlots = pitchPx > 0 ? -dragPx / pitchPx : 0

  return (
    <div
      className={`fifa-carousel${isDragging ? ' is-dragging' : ''}`}
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={stageRef}
        className="fifa-carousel-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerGesture}
        onPointerCancel={finishPointerGesture}
        onWheel={handleWheel}
      >
        {count > 1 && (
          <button
            type="button"
            className="fifa-nav-arrow fifa-nav-prev"
            aria-label="Previous option"
            disabled={!canGoPrev}
            onClick={() => slideBy(-1)}
          >
            ‹
          </button>
        )}

        {/* Full-Width Interactive Touch & Drag Viewport */}
        <div
          ref={viewportRef}
          className={`fifa-carousel-viewport${count === 1 ? ' is-single' : ''}${isDragging ? ' is-dragging' : ''}`}
        >
          {/* Invisible in-flow CSS Grid sizer guarantees the viewport is ALWAYS tall enough
              for the tallest card in this carousel with zero top/bottom clipping and zero vertical jump. */}
          <div className="fifa-height-sizer" aria-hidden="true" inert>
            {items.map((item, idx) => (
              <div key={item?.id || item?.slug || idx} className="fifa-height-sizer-cell">
                {renderCard(item, {
                  position: 'center',
                  isActive: true,
                  index: idx,
                })}
              </div>
            ))}
          </div>

          {renderedSlots.map((slot) => {
            const itemIdx = canWrap ? ((slot % count) + count) % count : slot
            const item = items[itemIdx]
            const relFromTarget = slot - virtualIndex
            const liveDist = relFromTarget - dragSlots
            const { scale, opacity, zIndex } = computeSlideVisuals(liveDist)
            const isCenter = slot === virtualIndex
            const position = isCenter ? 'center' : relFromTarget < 0 ? 'prev' : 'next'
            const isFarOffstage = Math.abs(relFromTarget) >= 2 && !isDragging

            return (
              <div
                key={slot}
                className={`fifa-slide-item is-${position}${isCenter ? ' is-center' : ' is-side'}${isDragging ? ' is-dragging' : ''}`}
                style={{
                  transform: `translate3d(calc(${relFromTarget} * (var(--fifa-card-w) + var(--fifa-card-gap)) + ${dragPx}px), 0, 0) scale(${scale})`,
                  opacity,
                  zIndex,
                  pointerEvents: isFarOffstage ? 'none' : 'auto',
                }}
                aria-hidden={!isCenter && Math.abs(relFromTarget) > 1}
                onClick={(e) => {
                  if (suppressClickRef.current) {
                    e.preventDefault()
                    e.stopPropagation()
                    return
                  }
                  if (isCenter) {
                    onActivateCenter?.(item, itemIdx)
                  } else if (relFromTarget < 0) {
                    slideBy(-1)
                  } else {
                    slideBy(1)
                  }
                }}
              >
                {renderCard(item, {
                  position,
                  isActive: isCenter,
                  index: itemIdx,
                })}
              </div>
            )
          })}
        </div>

        {count > 1 && (
          <button
            type="button"
            className="fifa-nav-arrow fifa-nav-next"
            aria-label="Next option"
            disabled={!canGoNext}
            onClick={() => slideBy(1)}
          >
            ›
          </button>
        )}
      </div>

      {count > 1 && (
        <div className="fifa-carousel-dots-row">
          <div className="fifa-carousel-dots" role="tablist" aria-label="Choose slide">
            {items.map((item, idx) => (
              <button
                key={item?.id || item?.slug || idx}
                type="button"
                role="tab"
                aria-selected={idx === currentWrappedIdx}
                aria-label={`Option ${idx + 1} of ${count}`}
                className={`fifa-dot${idx === currentWrappedIdx ? ' is-active' : ''}`}
                onClick={() => slideToIndex(idx)}
              />
            ))}
          </div>
          <span className="fifa-carousel-counter">
            {currentWrappedIdx + 1} of {count}
          </span>
        </div>
      )}
    </div>
  )
}
