import { useEffect } from 'react'

/**
 * Safely encodes raw spaces in asset/media URLs without double-encoding
 * already-encoded sequences (%20, query params, data URIs, etc.).
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeAssetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return ''
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    !/\s/.test(trimmed)
  ) {
    return trimmed
  }
  const hashIdx = trimmed.indexOf('#')
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed
  const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : ''
  const queryIdx = withoutHash.indexOf('?')
  const pathPart = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash
  const queryPart = queryIdx >= 0 ? withoutHash.slice(queryIdx) : ''
  return `${pathPart.replace(/\s/g, '%20')}${queryPart}${hashPart}`
}

/**
 * Returns true if an <img> element already finished loading in a broken state
 * (e.g. failed during SSR before React hydrated and attached its onError handler).
 *
 * @param {HTMLImageElement|null|undefined} img
 * @param {{ rejectTinyPlaceholder?: boolean }} [options]
 * @returns {boolean}
 */
export function isBrokenImageElement(
  img,
  { rejectTinyPlaceholder = false } = {}
) {
  if (!img || !img.complete) return false
  if (img.naturalWidth === 0) return true
  if (
    rejectTinyPlaceholder &&
    img.naturalWidth <= 1 &&
    img.naturalHeight <= 1
  ) {
    return true
  }
  return false
}

/**
 * Checks on mount / src change whether an <img> already failed before React
 * attached its onError handler (common with SSR hydration + slow/blocked assets),
 * and triggers onBroken cleanly so a browser broken-image placeholder never lingers.
 *
 * @param {import('react').RefObject<HTMLImageElement|null>} imgRef
 * @param {string|null|undefined} src
 * @param {() => void} onBroken
 * @param {{ rejectTinyPlaceholder?: boolean }} [options]
 */
export function useImageBrokenCheck(
  imgRef,
  src,
  onBroken,
  { rejectTinyPlaceholder = false } = {}
) {
  useEffect(() => {
    if (!src || typeof window === 'undefined') return undefined
    const check = () => {
      const img = imgRef.current
      if (isBrokenImageElement(img, { rejectTinyPlaceholder })) {
        onBroken?.()
      }
    }
    const timerId = window.setTimeout(check, 0)
    return () => window.clearTimeout(timerId)
  }, [imgRef, onBroken, rejectTinyPlaceholder, src])
}

/**
 * Appends a single cache-busting retry param for same-origin /assets/ or /media/
 * URLs to recover cleanly from transient connection drops across browsers.
 *
 * @param {string} rawUrl
 * @param {number} attempt
 * @returns {string}
 */
export function appendSameOriginRetryParam(rawUrl, attempt = 1) {
  const clean = normalizeAssetUrl(rawUrl)
  if (!clean || attempt <= 0) return clean
  if (!clean.startsWith('/assets/') && !clean.startsWith('/media/')) {
    return clean
  }
  const sep = clean.includes('?') ? '&' : '?'
  return `${clean}${sep}_img_retry=${attempt}`
}
