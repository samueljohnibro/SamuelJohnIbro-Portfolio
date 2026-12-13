export const VALID_CREDENTIAL_SHAPES = new Set([
  'badge',
  'wide',
  'square',
  'circle',
  'landscape',
  'portrait',
])

export function classifyImageAspect(width, height) {
  if (!width || !height) {
    return {
      ratio: 1,
      autoShape: 'square',
      naturalWidth: Number(width || 0),
      naturalHeight: Number(height || 0),
    }
  }

  const ratio = Number((width / height).toFixed(3))
  let autoShape = 'square'
  if (ratio >= 1.65) {
    autoShape = 'wide'
  } else if (ratio > 1.22) {
    autoShape = 'landscape'
  } else if (ratio < 0.82) {
    autoShape = 'portrait'
  }
  return {
    ratio,
    autoShape,
    naturalWidth: width,
    naturalHeight: height,
  }
}

/**
 * Inspect corner and edge alpha channels on a small offscreen canvas to detect
 * transparent-background badges/logos (hexagons, shields, seals, wordmarks)
 * versus opaque rectangular certificate scans.
 */
export function detectTransparentBadge(imgEl) {
  if (
    typeof document === 'undefined' ||
    !imgEl ||
    !imgEl.naturalWidth ||
    !imgEl.naturalHeight
  ) {
    return false
  }

  const size = 32
  try {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return false

    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(imgEl, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)

    const alphaAt = (x, y) => data[(y * size + x) * 4 + 3]

    const outerCorners = [
      alphaAt(0, 0),
      alphaAt(size - 1, 0),
      alphaAt(0, size - 1),
      alphaAt(size - 1, size - 1),
    ]
    const insetCorners = [
      alphaAt(2, 2),
      alphaAt(size - 3, 2),
      alphaAt(2, size - 3),
      alphaAt(size - 3, size - 3),
    ]
    const edgeMidpoints = [
      alphaAt(16, 0),
      alphaAt(16, size - 1),
      alphaAt(0, 16),
      alphaAt(size - 1, 16),
    ]

    const transparentOuterCount = outerCorners.filter((a) => a < 40).length
    const transparentInsetOrEdgeCount = [...insetCorners, ...edgeMidpoints].filter(
      (a) => a < 180
    ).length

    const src = String(imgEl.currentSrc || imgEl.src || '').toLowerCase()
    const isSvg = /\.svg(?:[?#]|$)/.test(src) || src.startsWith('data:image/svg+xml')
    if (isSvg && transparentOuterCount >= 2) {
      return true
    }

    return transparentOuterCount === 4 && transparentInsetOrEdgeCount >= 2
  } catch {
    return false
  }
}

const loadedHighResCache = new Set()
const inflightHighResLoads = new Map()
const backgroundQueue = []
let activeBackgroundLoads = 0
const MAX_CONCURRENT_BACKGROUND_LOADS = 3

function pumpBackgroundQueue() {
  while (
    activeBackgroundLoads < MAX_CONCURRENT_BACKGROUND_LOADS &&
    backgroundQueue.length > 0
  ) {
    const job = backgroundQueue.shift()
    if (!job) break
    activeBackgroundLoads += 1
    job().finally(() => {
      activeBackgroundLoads = Math.max(0, activeBackgroundLoads - 1)
      pumpBackgroundQueue()
    })
  }
}

export function isHighResCredentialImageCached(url) {
  return Boolean(url && loadedHighResCache.has(url))
}

export function markHighResCredentialImageCached(url) {
  const cleanUrl = String(url || '').trim()
  if (cleanUrl) loadedHighResCache.add(cleanUrl)
}

export function preloadDecodedImage(url, { priority = false } = {}) {
  const cleanUrl = String(url || '').trim()
  if (!cleanUrl || typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(false)
  }
  if (loadedHighResCache.has(cleanUrl)) {
    return Promise.resolve(true)
  }
  const existing = inflightHighResLoads.get(cleanUrl)
  if (existing) {
    return existing
  }

  const runLoad = () =>
    new Promise((resolve) => {
      const img = new Image()
      img.decoding = 'async'
      if ('fetchPriority' in img) {
        img.fetchPriority = priority ? 'high' : 'low'
      }

      const finishSuccess = () => {
        const markReady = () => {
          loadedHighResCache.add(cleanUrl)
          resolve(true)
        }
        if (typeof img.decode === 'function') {
          img.decode().then(markReady, markReady)
        } else {
          markReady()
        }
      }

      img.onload = finishSuccess
      img.onerror = () => resolve(false)
      img.src = cleanUrl

      if (img.complete && img.naturalWidth > 0) {
        finishSuccess()
      }
    })

  const promise = priority
    ? runLoad()
    : new Promise((resolve) => {
        backgroundQueue.push(() => runLoad().then(resolve))
        pumpBackgroundQueue()
      })

  const tracked = promise.finally(() => {
    inflightHighResLoads.delete(cleanUrl)
  })
  inflightHighResLoads.set(cleanUrl, tracked)
  return tracked
}

/**
 * Resolve progressive visual URLs (ultra-small fast preview -> high-clarity display image)
 * for any credential (both PDF certificates and custom badge/logo visuals).
 */
export function resolveCredentialVisualSources(cred) {
  const attach = cred?.attachment?.src ? cred.attachment : null
  const isPdf = attach?.type === 'pdf'
  const highSrc = isPdf
    ? String(attach?.previewSrc || cred?.documentPreviewUrl || '').trim()
    : String(attach?.src || cred?.previewImageUrl || '').trim()
  const lowSrc = isPdf
    ? String(attach?.thumbnailSrc || cred?.documentThumbnailUrl || '').trim()
    : String(attach?.thumbnailSrc || cred?.thumbnailUrl || '').trim()

  return {
    attach,
    isPdf,
    highSrc,
    lowSrc,
    hasProgressiveImage: Boolean(highSrc || lowSrc),
    needsPdfJsFallback: Boolean(isPdf && attach?.src && !highSrc && !lowSrc),
  }
}
