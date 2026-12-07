import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import {
  ConfirmDialogContext,
  normalizeDialogRequest,
} from './confirmDialogContext.js'

export function ConfirmDialogProvider({ children }) {
  const queueRef = useRef([])
  const activeDialogRef = useRef(null)
  const [activeDialog, setActiveDialog] = useState(null)

  const dialogRef = useRef(null)
  const confirmBtnRef = useRef(null)
  const cancelBtnRef = useRef(null)

  const enqueueDialog = useCallback((input, mode = 'confirm') => {
    const normalized = normalizeDialogRequest(input, mode)
    return new Promise((resolve) => {
      const entry = {
        ...normalized,
        resolve,
      }
      if (!activeDialogRef.current) {
        activeDialogRef.current = entry
        setActiveDialog(entry)
      } else {
        queueRef.current.push(entry)
      }
    })
  }, [])

  const settleActive = useCallback((accepted) => {
    const current = activeDialogRef.current
    if (!current) return

    const next = queueRef.current.shift() || null
    activeDialogRef.current = next
    setActiveDialog(next)

    if (current.mode === 'notice') {
      current.resolve(undefined)
    } else {
      current.resolve(Boolean(accepted))
    }
  }, [])

  useEffect(() => {
    const queue = queueRef.current
    return () => {
      if (activeDialogRef.current) {
        const current = activeDialogRef.current
        activeDialogRef.current = null
        current.resolve(current.mode === 'notice' ? undefined : false)
      }
      while (queue.length > 0) {
        const item = queue.shift()
        item.resolve(item.mode === 'notice' ? undefined : false)
      }
    }
  }, [])

  const isOpen = Boolean(activeDialog)

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined
    const handleCaptureKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (typeof event.stopImmediatePropagation === 'function') {
        event.stopImmediatePropagation()
      }
      settleActive(false)
    }
    window.addEventListener('keydown', handleCaptureKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, true)
    }
  }, [isOpen, settleActive])

  const initialFocusRef =
    activeDialog?.mode === 'confirm' && activeDialog?.tone === 'danger'
      ? cancelBtnRef
      : confirmBtnRef

  useModalFocusTrap({
    isOpen,
    containerRef: dialogRef,
    initialFocusRef,
  })

  const confirmDialog = useCallback(
    (input) => enqueueDialog(input, 'confirm'),
    [enqueueDialog]
  )

  const showNotice = useCallback(
    (input) => enqueueDialog(input, 'notice'),
    [enqueueDialog]
  )

  const contextValue = useMemo(
    () => ({
      confirmDialog,
      showNotice,
    }),
    [confirmDialog, showNotice]
  )

  const modalNode =
    activeDialog && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="site-dialog-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                settleActive(false)
              }
            }}
          >
            <div
              ref={dialogRef}
              className={`site-dialog-card is-tone-${activeDialog.tone}`}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="site-dialog-title"
              aria-describedby={
                activeDialog.message ? 'site-dialog-message' : undefined
              }
              tabIndex={-1}
            >
              <div className="site-dialog-header">
                <span className="site-dialog-kicker">
                  <span className="site-dialog-dot" aria-hidden="true" />
                  <span>{activeDialog.kicker}</span>
                </span>
                <button
                  type="button"
                  className="site-dialog-close"
                  aria-label="Close dialog"
                  onClick={() => settleActive(false)}
                >
                  ✕
                </button>
              </div>

              <h3 id="site-dialog-title" className="site-dialog-title">
                {activeDialog.title}
              </h3>

              {activeDialog.message && (
                <p id="site-dialog-message" className="site-dialog-message">
                  {activeDialog.message}
                </p>
              )}

              {activeDialog.details && (
                <div className="site-dialog-detail">{activeDialog.details}</div>
              )}

              <div className="site-dialog-actions">
                {activeDialog.mode === 'confirm' && (
                  <button
                    ref={cancelBtnRef}
                    type="button"
                    className="site-dialog-btn is-secondary"
                    onClick={() => settleActive(false)}
                  >
                    {activeDialog.cancelLabel}
                  </button>
                )}
                <button
                  ref={confirmBtnRef}
                  type="button"
                  className={`site-dialog-btn is-${activeDialog.tone}`}
                  onClick={() => settleActive(true)}
                >
                  {activeDialog.confirmLabel}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <ConfirmDialogContext.Provider value={contextValue}>
      {children}
      {modalNode}
    </ConfirmDialogContext.Provider>
  )
}
