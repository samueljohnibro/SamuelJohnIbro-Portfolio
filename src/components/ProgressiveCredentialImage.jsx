import { useCallback, useEffect, useRef, useState } from 'react'
import {
  appendSameOriginRetryParam,
  isBrokenImageElement,
  normalizeAssetUrl,
} from '../utils/imageFallback.js'
import {
  isHighResCredentialImageCached,
  markHighResCredentialImageCached,
  preloadDecodedImage,
} from './credentialMedia.js'

/**
 * Displays the smallest compressed preview immediately while downloading the
 * high-clarity compressed image in the background, swapping ONLY once the
 * high-clarity asset has completely downloaded and decoded into memory.
 *
 * Includes pre-hydration broken-image detection, one automatic same-origin retry,
 * and clean fallback handoff so a browser broken-image placeholder never lingers.
 */
export function ProgressiveCredentialImage({
  lowSrc = '',
  highSrc = '',
  alt = '',
  className = '',
  priority = false,
  onImageReady = null,
  onHighResLoaded = null,
  onImageError = null,
  fallback = null,
}) {
  const cleanHigh = normalizeAssetUrl(highSrc)
  const cleanLow = normalizeAssetUrl(lowSrc)
  const hasTwoTiers = Boolean(cleanLow && cleanHigh && cleanLow !== cleanHigh)

  const internalRef = useRef(null)
  const [loadedHighUrl, setLoadedHighUrl] = useState(() =>
    cleanHigh && isHighResCredentialImageCached(cleanHigh) ? cleanHigh : ''
  )
  const [lowSettledUrl, setLowSettledUrl] = useState('')
  const [lowFailedUrl, setLowFailedUrl] = useState('')
  const [retriedUrl, setRetriedUrl] = useState('')
  const [exhaustedUrl, setExhaustedUrl] = useState('')
  const [nearViewport, setNearViewport] = useState(() => Boolean(priority))

  const isHighReady = Boolean(
    cleanHigh &&
      (loadedHighUrl === cleanHigh || isHighResCredentialImageCached(cleanHigh))
  )

  useEffect(() => {
    if (priority || nearViewport || !hasTwoTiers || typeof window === 'undefined') {
      return undefined
    }
    const el = internalRef.current
    if (!el || typeof IntersectionObserver !== 'function') {
      const id = window.setTimeout(() => setNearViewport(true), 0)
      return () => window.clearTimeout(id)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true)
          observer.disconnect()
        }
      },
      { rootMargin: '420px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasTwoTiers, nearViewport, priority])

  const baseActiveSrc = !hasTwoTiers
    ? cleanHigh || cleanLow
    : isHighReady
      ? cleanHigh
      : lowFailedUrl === cleanLow
        ? cleanHigh
        : cleanLow

  const isExhausted = Boolean(baseActiveSrc && exhaustedUrl === baseActiveSrc)
  const activeSrc =
    baseActiveSrc && retriedUrl === baseActiveSrc
      ? appendSameOriginRetryParam(baseActiveSrc, 1)
      : baseActiveSrc

  const handleFailure = useCallback(() => {
    if (!baseActiveSrc) return
    if (hasTwoTiers && baseActiveSrc === cleanLow && lowFailedUrl !== cleanLow) {
      setLowFailedUrl(cleanLow)
      setLowSettledUrl(cleanLow)
      return
    }
    const canRetrySameOrigin =
      (baseActiveSrc.startsWith('/media/') ||
        baseActiveSrc.startsWith('/assets/')) &&
      retriedUrl !== baseActiveSrc
    if (canRetrySameOrigin) {
      setRetriedUrl(baseActiveSrc)
      return
    }
    if (exhaustedUrl !== baseActiveSrc) {
      setExhaustedUrl(baseActiveSrc)
      onImageError?.(baseActiveSrc)
    }
  }, [
    baseActiveSrc,
    cleanLow,
    exhaustedUrl,
    hasTwoTiers,
    lowFailedUrl,
    onImageError,
    retriedUrl,
  ])

  // Inspect already-complete cached OR pre-hydration-failed images on mount
  useEffect(() => {
    if (typeof window === 'undefined' || !activeSrc || isExhausted) {
      return undefined
    }
    const rafId = window.requestAnimationFrame(() => {
      const el = internalRef.current
      if (!el) return
      if (isBrokenImageElement(el)) {
        handleFailure()
        return
      }
      if (el.complete && el.naturalWidth > 0) {
        onImageReady?.(el)
        if (hasTwoTiers && !isHighReady) {
          setLowSettledUrl(cleanLow)
        }
      }
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [
    activeSrc,
    cleanLow,
    handleFailure,
    hasTwoTiers,
    isExhausted,
    isHighReady,
    onImageReady,
  ])

  useEffect(() => {
    if (!hasTwoTiers || isHighReady || !nearViewport || typeof window === 'undefined') {
      return undefined
    }
    const timer = window.setTimeout(() => {
      setLowSettledUrl(cleanLow)
    }, 650)
    return () => window.clearTimeout(timer)
  }, [cleanLow, hasTwoTiers, isHighReady, nearViewport])

  const shouldDownloadHigh = Boolean(
    hasTwoTiers &&
      !isHighReady &&
      !isExhausted &&
      (priority ||
        (nearViewport && (lowSettledUrl === cleanLow || lowFailedUrl === cleanLow)))
  )

  useEffect(() => {
    if (!shouldDownloadHigh || !cleanHigh || typeof window === 'undefined') {
      return undefined
    }
    let active = true
    preloadDecodedImage(cleanHigh, { priority }).then((ok) => {
      if (!active || !ok) return
      setLoadedHighUrl(cleanHigh)
      onHighResLoaded?.(cleanHigh)
    })
    return () => {
      active = false
    }
  }, [cleanHigh, onHighResLoaded, priority, shouldDownloadHigh])

  const isPreviewStage = Boolean(
    hasTwoTiers && baseActiveSrc === cleanLow && !isHighReady
  )
  const fullClassName = [
    className,
    isPreviewStage ? 'is-progressive-preview' : 'is-progressive-ready',
  ]
    .filter(Boolean)
    .join(' ')

  if (!activeSrc || isExhausted) {
    return fallback
  }

  return (
    <img
      ref={internalRef}
      src={activeSrc}
      alt={alt}
      className={fullClassName}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={(event) => {
        if (hasTwoTiers && baseActiveSrc === cleanLow) {
          setLowSettledUrl(cleanLow)
        } else if (cleanHigh && baseActiveSrc === cleanHigh) {
          markHighResCredentialImageCached(cleanHigh)
        }
        onImageReady?.(event.currentTarget)
      }}
      onError={handleFailure}
    />
  )
}
