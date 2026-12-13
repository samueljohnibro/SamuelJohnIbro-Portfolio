import { useCallback, useEffect, useRef, useState } from 'react'

const DRAG_THRESHOLD_PX = 6

export function CredentialsFilterStrip({
  filters,
  activeFilterKey,
  onSelectFilter,
}) {
  const railRef = useRef(null)
  const dragStateRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false,
  })
  const suppressClickRef = useRef(false)
  const [isDragging, setIsDragging] = useState(false)
  const [scrollEdges, setScrollEdges] = useState({
    canLeft: false,
    canRight: false,
  })

  const syncScrollEdges = useCallback(() => {
    const el = railRef.current
    if (!el) return
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
    const nextLeft = el.scrollLeft > 4
    const nextRight = maxScroll - el.scrollLeft > 4
    setScrollEdges((prev) =>
      prev.canLeft === nextLeft && prev.canRight === nextRight
        ? prev
        : { canLeft: nextLeft, canRight: nextRight }
    )
  }, [])

  const chipSignature = `${filters.allCount}|${filters.typeFilters
    .map((f) => `${f.key}:${f.count}`)
    .join(',')}|${filters.categoryFilters
    .map((f) => `${f.key}:${f.count}`)
    .join(',')}`

  useEffect(() => {
    const el = railRef.current
    if (!el || typeof window === 'undefined') return undefined

    let disposed = false
    let rafId = window.requestAnimationFrame(syncScrollEdges)
    const scheduleSync = () => {
      if (disposed) return
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        syncScrollEdges()
      })
    }

    let resizeObserver = null
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(scheduleSync)
      resizeObserver.observe(el)
    }

    if (document.fonts?.ready) {
      document.fonts.ready.then(scheduleSync).catch(() => {})
    }

    window.addEventListener('resize', scheduleSync)
    return () => {
      disposed = true
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', scheduleSync)
    }
  }, [chipSignature, syncScrollEdges])

  const scrollRailBy = (direction) => {
    const el = railRef.current
    if (!el) return
    const step = Math.max(180, Math.round(el.clientWidth * 0.65))
    el.scrollBy({ left: direction * step, behavior: 'smooth' })
  }

  const handlePointerDown = (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    const el = railRef.current
    if (!el || el.scrollWidth <= el.clientWidth + 2) return

    dragStateRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    }
  }

  const handlePointerMove = (event) => {
    const drag = dragStateRef.current
    if (!drag.active || drag.pointerId !== event.pointerId) return
    const el = railRef.current
    if (!el) return

    const dx = event.clientX - drag.startX
    if (!drag.didDrag && Math.abs(dx) >= DRAG_THRESHOLD_PX) {
      drag.didDrag = true
      suppressClickRef.current = true
      setIsDragging(true)
      try {
        el.setPointerCapture(event.pointerId)
      } catch {
        // Ignore if pointer capture is unsupported
      }
    }

    if (drag.didDrag) {
      el.scrollLeft = drag.startScrollLeft - dx
      syncScrollEdges()
    }
  }

  const handlePointerEnd = (event) => {
    const drag = dragStateRef.current
    if (!drag.active) return
    const el = railRef.current
    const hadDragged = drag.didDrag

    dragStateRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startScrollLeft: 0,
      didDrag: false,
    }
    setIsDragging(false)

    if (el && hadDragged) {
      try {
        if (el.hasPointerCapture?.(event.pointerId)) {
          el.releasePointerCapture(event.pointerId)
        }
      } catch {
        // Ignore pointer capture release errors
      }
      window.requestAnimationFrame(() => {
        suppressClickRef.current = false
      })
    } else {
      suppressClickRef.current = false
    }
  }

  const handleChipClick = (key, event) => {
    if (suppressClickRef.current) {
      event.preventDefault()
      return
    }
    onSelectFilter(key)
    event.currentTarget?.scrollIntoView?.({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    })
  }

  return (
    <div
      className={`credentials-filter-rail${scrollEdges.canLeft ? ' has-left' : ''}${scrollEdges.canRight ? ' has-right' : ''}${isDragging ? ' is-dragging' : ''}`}
    >
      {scrollEdges.canLeft && (
        <button
          type="button"
          className="credentials-filter-nav is-prev"
          onClick={() => scrollRailBy(-1)}
          aria-label="Scroll credential filters left"
        >
          <span aria-hidden="true">‹</span>
        </button>
      )}

      <div
        ref={railRef}
        className="credentials-filter-chips"
        onScroll={syncScrollEdges}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <button
          type="button"
          className={`catalog-chip-btn${activeFilterKey === 'all' ? ' is-active' : ''}`}
          onClick={(e) => handleChipClick('all', e)}
        >
          All ({filters.allCount})
        </button>

        {filters.typeFilters.map((opt) => (
          <button
            key={opt.key}
            type="button"
            className={`catalog-chip-btn${activeFilterKey === opt.key ? ' is-active' : ''}`}
            onClick={(e) =>
              handleChipClick(activeFilterKey === opt.key ? 'all' : opt.key, e)
            }
          >
            {opt.label} ({opt.count})
          </button>
        ))}

        {filters.typeFilters.length > 0 && filters.categoryFilters.length > 0 && (
          <span className="credentials-filter-divider" aria-hidden="true" />
        )}

        {filters.categoryFilters.map((opt) => (
          <button
            key={opt.key}
            type="button"
            className={`catalog-chip-btn${activeFilterKey === opt.key ? ' is-active' : ''}`}
            onClick={(e) =>
              handleChipClick(activeFilterKey === opt.key ? 'all' : opt.key, e)
            }
          >
            {opt.label} ({opt.count})
          </button>
        ))}
      </div>

      {scrollEdges.canRight && (
        <button
          type="button"
          className="credentials-filter-nav is-next"
          onClick={() => scrollRailBy(1)}
          aria-label="Scroll credential filters right"
        >
          <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  )
}
