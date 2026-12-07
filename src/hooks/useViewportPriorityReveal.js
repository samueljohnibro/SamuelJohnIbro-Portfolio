import { useEffect } from 'react'
import {
  computeRevealSchedule,
  isRectInViewport,
  sortRevealCandidates,
} from '../utils/viewportReveal.js'

/**
 * Coordinates priority-first viewport entry & ordered scroll reveal for all
 * `[data-reveal]` elements under `rootRef`.
 *
 * - Above/current-viewport elements appear immediately in a gentle top-to-bottom,
 *   left-to-right cascade.
 * - Offscreen sections stay hidden until scrolled near/into view, then arrive
 *   softly in visual order.
 * - Dynamic DOM additions (filter switches, "Expand list", Grid/Showcase toggle)
 *   are automatically observed via MutationObserver.
 */
export function useViewportPriorityReveal(
  rootRef,
  { enabled = true, routeKey = '/' } = {}
) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined
    }

    if (window.__SJI_REVEAL_FAILSAFE__) {
      window.clearTimeout(window.__SJI_REVEAL_FAILSAFE__)
      window.__SJI_REVEAL_FAILSAFE__ = null
    }

    const rootEl = rootRef?.current
    const docEl = document.documentElement

    const markAllDone = () => {
      if (!rootEl) return
      rootEl.querySelectorAll('[data-reveal]').forEach((el) => {
        el.style.removeProperty('--reveal-delay')
        el.classList.add('is-revealed', 'is-reveal-done')
      })
    }

    if (!enabled || typeof IntersectionObserver !== 'function') {
      docEl.classList.remove('reveal-armed', 'reveal-ready')
      markAllDone()
      return undefined
    }

    if (!rootEl) {
      docEl.classList.remove('reveal-armed')
      return undefined
    }

    docEl.classList.add('reveal-armed', 'reveal-ready')

    let isDisposed = false
    let initialPassRaf = null
    let waveFlushRaf = null
    let scrollSweepRaf = null
    const pendingWave = new Set()
    const cleanupTimers = new Set()

    let intersectionObserver = null

    const scheduleDoneCleanup = (el, delayMs) => {
      const finalize = () => {
        if (isDisposed) return
        el.classList.add('is-reveal-done')
        el.style.removeProperty('--reveal-delay')
      }

      const onAnimationEnd = (event) => {
        if (event.target !== el) return
        el.removeEventListener('animationend', onAnimationEnd)
        finalize()
      }

      el.addEventListener('animationend', onAnimationEnd)

      const fallbackId = window.setTimeout(() => {
        cleanupTimers.delete(fallbackId)
        el.removeEventListener('animationend', onAnimationEnd)
        finalize()
      }, delayMs + 820)
      cleanupTimers.add(fallbackId)
    }

    const revealBatch = (elements, scheduleOptions) => {
      if (isDisposed || !elements || elements.length === 0) return

      const candidates = []
      const seen = new Set()

      for (const el of elements) {
        if (!el || seen.has(el) || el.classList.contains('is-revealed')) continue
        seen.add(el)
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 && rect.height <= 0) continue

        candidates.push({
          element: el,
          top: rect.top,
          left: rect.left,
          priority: Number(el.dataset.revealPriority || 0),
          order: Number(el.dataset.revealOrder || 0),
        })
      }

      if (candidates.length === 0) return

      const sorted = sortRevealCandidates(candidates, { rowBandPx: 28 })
      const scheduled = computeRevealSchedule(sorted, scheduleOptions)

      for (const { element, delayMs } of scheduled) {
        if (intersectionObserver) {
          intersectionObserver.unobserve(element)
        }
        element.style.setProperty('--reveal-delay', `${delayMs}ms`)
        element.classList.add('is-revealed')
        scheduleDoneCleanup(element, delayMs)
      }
    }

    const flushWave = () => {
      waveFlushRaf = null
      if (isDisposed || pendingWave.size === 0) return
      const batch = Array.from(pendingWave)
      pendingWave.clear()
      revealBatch(batch, {
        baseDelayMs: 0,
        stepMs: 72,
        maxDelayMs: 360,
      })
    }

    const enqueueWaveElement = (el) => {
      if (isDisposed || !el || el.classList.contains('is-revealed')) return
      pendingWave.add(el)
      if (waveFlushRaf === null) {
        waveFlushRaf = window.requestAnimationFrame(flushWave)
      }
    }

    intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (isDisposed) return
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            enqueueWaveElement(entry.target)
          }
        }
      },
      {
        rootMargin: '0px 0px -4% 0px',
        threshold: [0.01, 0.08],
      }
    )

    const sweepVisibleElements = (scheduleOptions = { baseDelayMs: 0, stepMs: 72, maxDelayMs: 360 }) => {
      if (isDisposed) return
      const vh = window.innerHeight || document.documentElement.clientHeight || 0
      const unrevealed = Array.from(
        rootEl.querySelectorAll('[data-reveal]:not(.is-revealed)')
      )
      if (unrevealed.length === 0) return

      const visibleNow = []
      for (const el of unrevealed) {
        const rect = el.getBoundingClientRect()
        if (
          isRectInViewport(rect, vh, {
            topMarginPx: 12,
            bottomVisibleRatio: 0.99,
          })
        ) {
          visibleNow.push(el)
        }
      }

      if (visibleNow.length > 0) {
        revealBatch(visibleNow, scheduleOptions)
      }
    }

    const scheduleScrollSweep = () => {
      if (isDisposed || scrollSweepRaf !== null) return
      scrollSweepRaf = window.requestAnimationFrame(() => {
        scrollSweepRaf = null
        sweepVisibleElements({ baseDelayMs: 0, stepMs: 72, maxDelayMs: 360 })
      })
    }

    const registerNewNodes = (nodes) => {
      if (isDisposed) return
      const vh = window.innerHeight || document.documentElement.clientHeight || 0
      const collected = []

      nodes.forEach((node) => {
        if (!node || node.nodeType !== 1) return
        if (node.matches?.('[data-reveal]:not(.is-revealed)')) {
          collected.push(node)
        }
        node.querySelectorAll?.('[data-reveal]:not(.is-revealed)').forEach((child) => {
          collected.push(child)
        })
      })

      for (const el of collected) {
        if (el.classList.contains('is-revealed')) continue
        const rect = el.getBoundingClientRect()
        if (
          isRectInViewport(rect, vh, {
            topMarginPx: 12,
            bottomVisibleRatio: 1.0,
          })
        ) {
          enqueueWaveElement(el)
        } else {
          intersectionObserver?.observe(el)
        }
      }
    }

    const mutationObserver =
      typeof MutationObserver === 'function'
        ? new MutationObserver((mutations) => {
            if (isDisposed) return
            const addedNodes = []
            for (const m of mutations) {
              if (m.addedNodes && m.addedNodes.length > 0) {
                addedNodes.push(...m.addedNodes)
              }
            }
            if (addedNodes.length > 0) {
              registerNewNodes(addedNodes)
            }
          })
        : null

    initialPassRaf = window.requestAnimationFrame(() => {
      initialPassRaf = null
      if (isDisposed) return

      const vh = window.innerHeight || document.documentElement.clientHeight || 0
      const allReveal = Array.from(
        rootEl.querySelectorAll('[data-reveal]:not(.is-revealed)')
      )
      const inCurrentViewport = []
      const deferred = []

      for (const el of allReveal) {
        const rect = el.getBoundingClientRect()
        if (
          isRectInViewport(rect, vh, {
            topMarginPx: 20,
            bottomVisibleRatio: 1.02,
          })
        ) {
          inCurrentViewport.push(el)
        } else {
          deferred.push(el)
        }
      }

      if (inCurrentViewport.length > 0) {
        revealBatch(inCurrentViewport, {
          baseDelayMs: 40,
          stepMs: 78,
          maxDelayMs: 460,
        })
      }

      for (const el of deferred) {
        intersectionObserver?.observe(el)
      }

      mutationObserver?.observe(rootEl, { childList: true, subtree: true })
    })

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        scheduleScrollSweep()
      }
    }

    window.addEventListener('scroll', scheduleScrollSweep, { passive: true })
    window.addEventListener('resize', scheduleScrollSweep)
    window.addEventListener('hashchange', scheduleScrollSweep)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      if (initialPassRaf !== null) window.cancelAnimationFrame(initialPassRaf)
      if (waveFlushRaf !== null) window.cancelAnimationFrame(waveFlushRaf)
      if (scrollSweepRaf !== null) window.cancelAnimationFrame(scrollSweepRaf)
      pendingWave.clear()
      for (const id of cleanupTimers) {
        window.clearTimeout(id)
      }
      cleanupTimers.clear()
      intersectionObserver?.disconnect()
      mutationObserver?.disconnect()
      window.removeEventListener('scroll', scheduleScrollSweep)
      window.removeEventListener('resize', scheduleScrollSweep)
      window.removeEventListener('hashchange', scheduleScrollSweep)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [enabled, rootRef, routeKey])
}
