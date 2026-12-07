const embedCheckCache = new Map()
const embedInFlight = new Map()

export function doesDeviceSupportLiveFrames() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false
  }
  const conn = navigator?.connection || navigator?.mozConnection || navigator?.webkitConnection
  if (conn) {
    if (conn.saveData === true) return false
    const effective = String(conn.effectiveType || '').toLowerCase()
    if (effective === 'slow-2g' || effective === '2g') {
      return false
    }
  }
  return true
}

export function getCachedEmbedResult(targetUrl) {
  const cleanUrl = String(targetUrl || '').trim()
  if (!cleanUrl) return null
  return embedCheckCache.get(cleanUrl) || null
}

export async function checkUrlEmbeddable(targetUrl) {
  const cleanUrl = String(targetUrl || '').trim()
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    return { embeddable: false, reason: 'invalid_url' }
  }

  const cached = embedCheckCache.get(cleanUrl)
  if (cached) return cached

  if (embedInFlight.has(cleanUrl)) {
    return embedInFlight.get(cleanUrl)
  }

  const promise = (async () => {
    try {
      const res = await fetch(
        `/api/preview-frame-check?v=2&url=${encodeURIComponent(cleanUrl)}`,
        { cache: 'default' }
      )
      if (!res.ok) {
        const failResult = { embeddable: false, reason: `probe_http_${res.status}` }
        embedCheckCache.set(cleanUrl, failResult)
        return failResult
      }
      const data = await res.json().catch(() => null)
      const normalized = {
        embeddable: Boolean(data?.embeddable),
        reason: String(data?.reason || (data?.embeddable ? 'ok' : 'blocked')),
      }
      embedCheckCache.set(cleanUrl, normalized)
      return normalized
    } catch {
      const errResult = { embeddable: false, reason: 'probe_network_error' }
      embedCheckCache.set(cleanUrl, errResult)
      return errResult
    } finally {
      embedInFlight.delete(cleanUrl)
    }
  })()

  embedInFlight.set(cleanUrl, promise)
  return promise
}
