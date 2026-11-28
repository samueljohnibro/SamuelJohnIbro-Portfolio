import { useEffect } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function getFocusableElements(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => {
      if (!(el instanceof HTMLElement)) return false
      if (el.hasAttribute('hidden')) return false
      const style = window.getComputedStyle(el)
      return style.display !== 'none' && style.visibility !== 'hidden'
    }
  )
}

/**
 * Trap keyboard focus inside an open dialog, support Escape-to-close,
 * and restore focus to the previously active element on unmount/close.
 */
export function useModalFocusTrap({
  isOpen = true,
  containerRef,
  initialFocusRef = null,
  onClose,
}) {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    const focusInitial = () => {
      const target = initialFocusRef?.current || containerRef?.current
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true })
        return
      }
      const focusables = getFocusableElements(containerRef?.current)
      if (focusables.length > 0) {
        focusables[0].focus({ preventScroll: true })
      }
    }

    const frameId = window.requestAnimationFrame(focusInitial)

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (typeof onClose === 'function') {
          event.stopPropagation()
          onClose()
        }
        return
      }

      if (event.key !== 'Tab') return
      const container = containerRef?.current
      if (!container) return

      const focusables = getFocusableElements(container)
      if (focusables.length === 0) {
        event.preventDefault()
        if (typeof container.focus === 'function') {
          container.focus({ preventScroll: true })
        }
        return
      }

      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement

      if (!container.contains(active)) {
        event.preventDefault()
        first.focus({ preventScroll: true })
        return
      }

      if (event.shiftKey) {
        if (active === first || active === container) {
          event.preventDefault()
          last.focus({ preventScroll: true })
        }
      } else if (active === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(frameId)
      document.removeEventListener('keydown', handleKeyDown)
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        typeof previouslyFocused.focus === 'function'
      ) {
        window.requestAnimationFrame(() => {
          previouslyFocused.focus({ preventScroll: true })
        })
      }
    }
  }, [isOpen, containerRef, initialFocusRef, onClose])
}
