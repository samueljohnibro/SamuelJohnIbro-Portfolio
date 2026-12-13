import { useEffect, useRef, useState } from 'react'
import {
  isHighResCredentialImageCached,
  markHighResCredentialImageCached,
  preloadDecodedImage,
} from './credentialMedia.js'

/**
 * Displays the smallest compressed preview immediately while downloading the
 * high-clarity compressed image in the background, swapping ONLY once the
 * high-clarity asset has completely downloaded and decoded into memory.
 */
export function ProgressiveCredentialImage({
  lowSrc = '',
  highSrc = '',
  alt = '',
  className = '',
  priority = false,
  onImageReady = null,
  onHighResLoaded = null,
}) {
  const cleanHigh = String(highSrc || '').trim()
  const cleanLow = String(lowSrc || '').trim()
  const hasTwoTiers = Boolean(cleanLow && cleanHigh && cleanLow !== cleanHigh)

  const internalRef = useRef(null)
  const [loadedHighUrl, setLoadedHighUrl] = useState(() =>
    cleanHigh && isHighResCredentialImageCached(cleanHigh) ? cleanHigh : ''
  )
  const [lowSettledUrl, setLowSettledUrl] = useState('')
  const [lowFailedUrl, setLowFailedUrl] = useState('')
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

  // Inspect already-complete cached images on mount & ensure lowSrc settles cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const rafId = window.requestAnimationFrame(() => {
      const el = internalRef.current
      if (el && el.complete && el.naturalWidth > 0) {
        onImageReady?.(el)
        if (hasTwoTiers && !isHighReady) {
          setLowSettledUrl(cleanLow)
        }
      }
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [cleanHigh, cleanLow, hasTwoTiers, isHighReady, onImageReady])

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

  const activeSrc = !hasTwoTiers
    ? cleanHigh || cleanLow
    : isHighReady
      ? cleanHigh
      : lowFailedUrl === cleanLow
        ? cleanHigh
        : cleanLow

  const isPreviewStage = Boolean(hasTwoTiers && activeSrc === cleanLow && !isHighReady)
  const fullClassName = [
    className,
    isPreviewStage ? 'is-progressive-preview' : 'is-progressive-ready',
  ]
    .filter(Boolean)
    .join(' ')

  if (!activeSrc) return null

  return (
    <img
      ref={internalRef}
      src={activeSrc}
      alt={alt}
      className={fullClassName}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={(event) => {
        if (hasTwoTiers && activeSrc === cleanLow) {
          setLowSettledUrl(cleanLow)
        } else if (cleanHigh && activeSrc === cleanHigh) {
          markHighResCredentialImageCached(cleanHigh)
        }
        onImageReady?.(event.currentTarget)
      }}
      onError={() => {
        if (hasTwoTiers && activeSrc === cleanLow) {
          setLowFailedUrl(cleanLow)
          setLowSettledUrl(cleanLow)
        }
      }}
    />
  )
}
