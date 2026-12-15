export const DEFAULT_COLLAPSED_REVIEWS_LIMIT = 4

/**
 * Cryptographically uniform float in [0, 1) when Web Crypto is available,
 * falling back to Math.random().
 */
export function defaultCryptoRandom() {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buf = new Uint32Array(1)
    globalThis.crypto.getRandomValues(buf)
    return buf[0] / 4294967296
  }
  return Math.random()
}

function randomInt(maxExclusive, randomFn) {
  if (maxExclusive <= 1) return 0
  const raw = Number(randomFn())
  const clamped = Number.isFinite(raw)
    ? Math.min(Math.max(raw, 0), 0.999999999999)
    : 0
  return Math.floor(clamped * maxExclusive)
}

function getReviewTimestampMs(review) {
  const ms = new Date(review?.createdAt || 0).getTime()
  return Number.isFinite(ms) ? ms : 0
}

function isSameIdSequence(items, expectedIds) {
  if (items.length !== expectedIds.length) return false
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].id !== expectedIds[i]) return false
  }
  return true
}

function fisherYatesShuffle(items, randomFn) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, randomFn)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/**
 * Build a Fisher-Yates randomized cycle of project reviews for interactive
 * floating pop-ups:
 * - Every review appears once per cycle before any review repeats.
 * - Never starts with `avoidFirstId` when >= 2 reviews exist (preventing
 *   back-to-back repeats across rounds or consecutive modal opens).
 * - When >= 3 reviews exist and `avoidChronologicalOrder` is true, guarantees
 *   the cycle does not accidentally follow exact latest-to-earliest order
 *   (or the exact incoming array order).
 */
export function buildRandomReviewQueue(
  reviews = [],
  {
    avoidFirstId = null,
    avoidChronologicalOrder = true,
    randomFn = defaultCryptoRandom,
  } = {}
) {
  const seen = new Set()
  const list = []
  for (const item of Array.isArray(reviews) ? reviews : []) {
    if (!item || !item.id || seen.has(item.id)) continue
    seen.add(item.id)
    list.push(item)
  }

  if (list.length <= 1) {
    return list
  }

  const inputIds = list.map((r) => r.id)
  const chronologicalIds = [...list]
    .sort((a, b) => getReviewTimestampMs(b) - getReviewTimestampMs(a))
    .map((r) => r.id)

  const isDisallowedOrder = (candidate) => {
    if (!avoidChronologicalOrder || list.length < 3) return false
    return (
      isSameIdSequence(candidate, chronologicalIds) ||
      isSameIdSequence(candidate, inputIds)
    )
  }

  const fixAvoidFirst = (candidate) => {
    if (avoidFirstId && candidate.length > 1 && candidate[0].id === avoidFirstId) {
      const swapIdx = 1 + randomInt(candidate.length - 1, randomFn)
      ;[candidate[0], candidate[swapIdx]] = [candidate[swapIdx], candidate[0]]
    }
    return candidate
  }

  let candidate = fixAvoidFirst(fisherYatesShuffle(list, randomFn))

  if (isDisallowedOrder(candidate)) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const nextTry = fixAvoidFirst(fisherYatesShuffle(list, randomFn))
      if (!isDisallowedOrder(nextTry)) {
        return nextTry
      }
      candidate = nextTry
    }

    // Deterministic safeguard for pathological/mocked RNGs (guaranteed solvable for N >= 3)
    for (let i = 0; i < candidate.length; i += 1) {
      for (let j = i + 1; j < candidate.length; j += 1) {
        if (i === 0 && avoidFirstId && candidate[j].id === avoidFirstId) continue
        const swapped = [...candidate]
        ;[swapped[i], swapped[j]] = [swapped[j], swapped[i]]
        if (!isDisallowedOrder(swapped)) {
          return swapped
        }
      }
    }
  }

  return candidate
}

/**
 * Draw the next review from a persistent shuffle-bag of review IDs, refilling
 * cleanly with a new Fisher-Yates cycle whenever the bag is exhausted or when
 * new reviews appear mid-session.
 */
export function drawNextRandomReview(
  reviews = [],
  {
    queueIds = [],
    lastShownId = null,
    avoidFirstId = null,
    randomFn = defaultCryptoRandom,
  } = {}
) {
  const byId = new Map()
  const uniqueReviews = []
  for (const item of Array.isArray(reviews) ? reviews : []) {
    if (!item || !item.id || byId.has(item.id)) continue
    byId.set(item.id, item)
    uniqueReviews.push(item)
  }

  if (uniqueReviews.length === 0) {
    return { review: null, nextQueueIds: [], nextLastShownId: lastShownId }
  }

  if (uniqueReviews.length === 1) {
    const only = uniqueReviews[0]
    return { review: only, nextQueueIds: [], nextLastShownId: only.id }
  }

  let workingIds = Array.isArray(queueIds)
    ? queueIds.filter((id) => byId.has(id))
    : []

  if (
    workingIds.length === 0 ||
    (lastShownId && workingIds[0] === lastShownId)
  ) {
    const freshQueue = buildRandomReviewQueue(uniqueReviews, {
      avoidFirstId: lastShownId || avoidFirstId || null,
      avoidChronologicalOrder: true,
      randomFn,
    })
    workingIds = freshQueue.map((r) => r.id)
  }

  const [pickedId, ...restIds] = workingIds
  const pickedReview = byId.get(pickedId) || uniqueReviews[0]
  return {
    review: pickedReview,
    nextQueueIds: restIds,
    nextLastShownId: pickedReview.id,
  }
}

/**
 * Window filtered reviews for the Reviews section so only the top reviews show
 * initially (matching the Credentials section's expand / hide pattern).
 */
export function getVisibleReviewsWindow(
  filteredReviews = [],
  { expanded = false, collapsedLimit = DEFAULT_COLLAPSED_REVIEWS_LIMIT } = {}
) {
  const list = Array.isArray(filteredReviews) ? filteredReviews : []
  const safeLimit = Math.max(
    1,
    Number(collapsedLimit) || DEFAULT_COLLAPSED_REVIEWS_LIMIT
  )
  const hasOverflow = list.length > safeLimit
  const isExpanded = Boolean(expanded && hasOverflow)
  const visibleItems =
    isExpanded || !hasOverflow ? list : list.slice(0, safeLimit)
  const hiddenCount = Math.max(0, list.length - visibleItems.length)

  return {
    visibleItems,
    hasOverflow,
    hiddenCount,
    isExpanded,
    totalCount: list.length,
    collapsedLimit: safeLimit,
  }
}
