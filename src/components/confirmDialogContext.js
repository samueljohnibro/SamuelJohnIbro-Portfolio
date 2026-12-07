import { createContext, useContext } from 'react'

export const ConfirmDialogContext = createContext(null)

const ALLOWED_TONES = new Set(['primary', 'gold', 'danger'])

export function normalizeDialogRequest(input, mode = 'confirm') {
  const normalizedMode = mode === 'notice' ? 'notice' : 'confirm'
  const raw =
    typeof input === 'string'
      ? { message: input }
      : input && typeof input === 'object'
        ? input
        : {}

  const tone = ALLOWED_TONES.has(raw.tone) ? raw.tone : 'primary'
  const defaultKicker =
    tone === 'danger'
      ? 'Confirm Action'
      : normalizedMode === 'notice'
        ? 'Notice'
        : 'Confirmation'

  const defaultTitle =
    normalizedMode === 'notice' ? 'Please note' : 'Are you sure?'

  const defaultConfirmLabel = normalizedMode === 'notice' ? 'Got it' : 'Confirm'

  return {
    mode: normalizedMode,
    tone,
    kicker: String(raw.kicker || defaultKicker).trim() || defaultKicker,
    title: String(raw.title || defaultTitle).trim() || defaultTitle,
    message: String(raw.message || '').trim(),
    details: String(raw.details || '').trim(),
    confirmLabel:
      String(raw.confirmLabel || defaultConfirmLabel).trim() ||
      defaultConfirmLabel,
    cancelLabel: String(raw.cancelLabel || 'Cancel').trim() || 'Cancel',
  }
}

const FALLBACK_DIALOG_API = {
  confirmDialog: async () => false,
  showNotice: async () => undefined,
}

export function useConfirmDialog() {
  return useContext(ConfirmDialogContext) || FALLBACK_DIALOG_API
}
