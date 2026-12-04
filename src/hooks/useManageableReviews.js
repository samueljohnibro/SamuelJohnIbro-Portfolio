import { useEffect, useMemo, useState } from 'react'
import { getMyReviewSessions } from '../data/reviewsMeta.js'

/**
 * Computes active 5-minute edit/delete ownership windows for any list of reviews
 * from both local browser storage (`editToken`) and server IP/cookie match (`canManage`).
 */
export function useManageableReviews(reviews = []) {
  const [clientNow, setClientNow] = useState(null)

  useEffect(() => {
    const id = window.setTimeout(() => {
      setClientNow(Date.now())
    }, 0)
    return () => window.clearTimeout(id)
  }, [reviews])

  const manageableById = useMemo(() => {
    if (clientNow === null) return {}
    const localSessions = getMyReviewSessions()
    const map = {}

    for (const review of reviews) {
      if (!review?.id) continue
      const local = localSessions[review.id]
      const localExpiresMs = local?.expiresAt ? Date.parse(local.expiresAt) : 0
      const serverExpiresMs =
        review.canManage && review.editExpiresAt
          ? Date.parse(review.editExpiresAt)
          : 0
      const bestExpiresMs = Math.max(
        Number.isFinite(localExpiresMs) ? localExpiresMs : 0,
        Number.isFinite(serverExpiresMs) ? serverExpiresMs : 0
      )
      const remainingSec = Math.ceil((bestExpiresMs - clientNow) / 1000)
      if (remainingSec > 0) {
        map[review.id] = {
          editToken: local?.editToken || '',
          expiresMs: bestExpiresMs,
          remainingSec,
        }
      }
    }
    return map
  }, [reviews, clientNow])

  const hasActiveWindow = Object.keys(manageableById).length > 0

  useEffect(() => {
    if (!hasActiveWindow) return undefined
    const timer = window.setInterval(() => {
      setClientNow(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasActiveWindow])

  return manageableById
}
