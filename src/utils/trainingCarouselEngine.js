import { toEmbedUrl } from '../data/defaultPortfolio.js'

export const SLIDE_IMAGE_DURATION_MS = 4000
export const SLIDE_CLIP_DURATION_MS = 4000
export const SLIDE_CLIP_DURATION_SEC = SLIDE_CLIP_DURATION_MS / 1000
export const SLIDE_MIN_DWELL_MS = 3000
export const SLIDE_TRANSITION_SAFETY_MS = 680
export const DRAG_THRESHOLD_PX = 50
export const MAX_VIEW_HISTORY = 200

export const MEDIA_STATUS = {
  IDLE: 'idle',
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
}

/**
 * Resolve a media URL so spaces in local `/assets/...` filenames are percent-encoded
 * without double-encoding already-encoded URLs.
 */
export function resolveCarouselMediaSrc(src) {
  if (!src || typeof src !== 'string') return ''
  const trimmed = src.trim()
  if (!trimmed) return ''
  if (!trimmed.startsWith('/')) return trimmed
  try {
    return encodeURI(decodeURI(trimmed))
  } catch {
    return encodeURI(trimmed)
  }
}

/**
 * Normalize a raw training media item into a consistent slide descriptor.
 */
export function normalizeCarouselItem(item) {
  if (!item || item.visible === false || !item.src) return null
  const embedSrc = toEmbedUrl(item.src)
  if (embedSrc) {
    return {
      ...item,
      type: 'embed',
      src: item.src,
      embedSrc,
    }
  }
  const type = item.type === 'video' ? 'video' : 'image'
  return {
    ...item,
    type,
    src: resolveCarouselMediaSrc(item.src),
  }
}

export function normalizeCarouselItems(mediaItems = []) {
  const seenIds = new Set()
  const result = []
  for (const raw of mediaItems || []) {
    const normalized = normalizeCarouselItem(raw)
    if (!normalized || !normalized.id || seenIds.has(normalized.id)) continue
    seenIds.add(normalized.id)
    result.push(normalized)
  }
  return result
}

/**
 * Fisher-Yates shuffle returning a new array, optionally avoiding placing a
 * specific item ID at index 0.
 */
export function shuffleCarouselItems(items, avoidFirstId = null, randomFn = Math.random) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  if (avoidFirstId && copy.length > 1 && copy[0].id === avoidFirstId) {
    const swapIdx = 1 + Math.floor(randomFn() * (copy.length - 1))
    ;[copy[0], copy[swapIdx]] = [copy[swapIdx], copy[0]]
  }
  return copy
}

/**
 * Choose a random start timestamp for a clipped video segment while avoiding
 * repeating the immediately previous clip region when possible.
 */
export function chooseRandomClipStart(
  durationSec,
  previousStartSec = null,
  clipDurationSec = SLIDE_CLIP_DURATION_SEC,
  randomFn = Math.random
) {
  if (!Number.isFinite(durationSec) || durationSec <= clipDurationSec) {
    return 0
  }
  const tailMargin = durationSec > clipDurationSec + 0.25 ? 0.15 : 0
  const maxStart = Math.max(0, durationSec - clipDurationSec - tailMargin)
  if (maxStart <= 0.1) {
    return 0
  }

  let chosen
  if (!Number.isFinite(previousStartSec)) {
    chosen = randomFn() * maxStart
  } else {
    const minSeparation = Math.min(clipDurationSec, maxStart * 0.35)
    const leftEnd = Math.max(0, previousStartSec - minSeparation)
    const rightStart = Math.min(maxStart, previousStartSec + minSeparation)
    const rightSpan = Math.max(0, maxStart - rightStart)
    const totalSpan = leftEnd + rightSpan

    if (totalSpan <= 0.05) {
      chosen = (previousStartSec + maxStart * 0.5) % maxStart
    } else {
      const pick = randomFn() * totalSpan
      chosen = pick < leftEnd ? pick : rightStart + (pick - leftEnd)
    }
  }

  return Math.round(chosen * 1000) / 1000
}

/**
 * Compute the played clip window `[clipStart, clipEnd]` for a video.
 */
export function computeVideoClipWindow(
  durationSec,
  clipStartSec = 0,
  clipDurationSec = SLIDE_CLIP_DURATION_SEC
) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return {
      isLongVideo: false,
      clipStart: 0,
      clipEnd: clipDurationSec,
      clipLength: clipDurationSec,
    }
  }
  const isLongVideo = durationSec > clipDurationSec
  const safeStart =
    isLongVideo && Number.isFinite(clipStartSec)
      ? Math.max(0, Math.min(clipStartSec, Math.max(0, durationSec - 0.25)))
      : 0
  const clipEnd = isLongVideo
    ? Math.min(durationSec, safeStart + clipDurationSec)
    : durationSec
  const clipLength = Math.max(0.2, clipEnd - safeStart)

  return {
    isLongVideo,
    clipStart: Math.round(safeStart * 1000) / 1000,
    clipEnd: Math.round(clipEnd * 1000) / 1000,
    clipLength: Math.round(clipLength * 1000) / 1000,
  }
}

/**
 * Extract plain `[start, end]` pairs from an HTMLMediaElement `TimeRanges` object
 * or an already-normalized array of ranges.
 */
export function readTimeRanges(timeRanges) {
  if (!timeRanges) return []
  if (Array.isArray(timeRanges)) {
    return timeRanges
      .filter(
        (range) =>
          Array.isArray(range) &&
          range.length >= 2 &&
          Number.isFinite(range[0]) &&
          Number.isFinite(range[1]) &&
          range[1] >= range[0]
      )
      .map(([start, end]) => [start, end])
  }
  const len = Number(timeRanges.length) || 0
  const out = []
  for (let i = 0; i < len; i += 1) {
    try {
      const start = timeRanges.start(i)
      const end = timeRanges.end(i)
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        out.push([start, end])
      }
    } catch {
      // Ignore transient range read errors
    }
  }
  return out
}

/**
 * Return how many continuous seconds are buffered ahead of `timeSec`.
 * Allows a small tolerance so minor keyframe/timestamp rounding does not fail.
 */
export function getBufferedAheadAt(bufferedRanges, timeSec, toleranceSec = 0.25) {
  if (!Number.isFinite(timeSec) || timeSec < 0) return 0
  const ranges = readTimeRanges(bufferedRanges)
  let bestAhead = 0
  for (const [start, end] of ranges) {
    if (start <= timeSec + toleranceSec && end >= timeSec - toleranceSec) {
      const ahead = Math.max(0, end - timeSec)
      if (ahead > bestAhead) {
        bestAhead = ahead
      }
    }
  }
  return bestAhead
}

/**
 * Check whether `timeSec` falls inside any buffered range (allowing a small
 * keyframe/rounding tolerance).
 */
export function isTimeBufferedAt(bufferedRanges, timeSec, toleranceSec = 0.3) {
  if (!Number.isFinite(timeSec) || timeSec < 0) return false
  const ranges = readTimeRanges(bufferedRanges)
  for (const [start, end] of ranges) {
    if (start <= timeSec + toleranceSec && end >= timeSec - toleranceSec) {
      return true
    }
  }
  return false
}

/**
 * Check whether ONLY the played portion `[clipStart, clipEnd]` of a video is
 * buffered and decoded cleanly enough to slide onto screen with zero blank frame.
 *
 * Notice this intentionally does NOT require the full video to be downloaded —
 * only the `[clipStart, clipEnd]` clip window (plus a decoded frame at `clipStart`).
 */
export function isVideoClipReady({
  readyState = 0,
  videoWidth = 0,
  videoHeight = 0,
  seeking = false,
  currentTime = 0,
  bufferedRanges = [],
  clipStart = 0,
  clipEnd = SLIDE_CLIP_DURATION_SEC,
  duration = null,
  allowPlatformBufferCap = false,
}) {
  if (seeking) return false
  if (!(videoWidth > 0 && videoHeight > 0)) return false
  if (readyState < 2) return false
  if (!Number.isFinite(currentTime)) return false

  // Ensure the video is actually positioned at the clip start (not still at 0s)
  if (Math.abs(currentTime - clipStart) > 0.75) {
    return false
  }

  const effectiveEnd =
    Number.isFinite(duration) && duration > 0
      ? Math.min(clipEnd, duration)
      : clipEnd
  const clipLength = Math.max(0.25, effectiveEnd - clipStart)
  const fullClipAheadSec = Math.max(0.2, clipLength - 0.15)
  const bufferedAhead = getBufferedAheadAt(bufferedRanges, clipStart)
  const clipStartCovered = isTimeBufferedAt(bufferedRanges, clipStart)

  if (!clipStartCovered) {
    return false
  }

  // Primary condition: browser's own media pipeline reports HAVE_FUTURE_DATA (3) or
  // HAVE_ENOUGH_DATA (4), meaning the exact frame at `clipStart` AND upcoming frames
  // are decoded and ready for smooth non-blank playback, with `clipStart` buffered
  // (never requiring the full video file to be downloaded!).
  if (readyState >= 3) {
    return true
  }

  // Some browsers report readyState === 2 while paused even when the played
  // clip range is already buffered and decoded at `clipStart`.
  if (readyState >= 2 && bufferedAhead >= fullClipAheadSec) {
    return true
  }

  // Metadata-only preload pause fallback: once the browser finished seeking to
  // `clipStart`, decoded the frame (`readyState >= 2`, `videoWidth > 0`, `!seeking`),
  // buffered `clipStart`, and intentionally paused downloading further bytes while
  // paused (`suspend` / settle), accept so we NEVER force `preload="auto"` to
  // download the full video and NEVER show a blank screen.
  if (allowPlatformBufferCap && readyState >= 2) {
    return true
  }

  return false
}

/**
 * Create the initial pure navigation state for the carousel engine.
 */
export function createCarouselEngineState(items = []) {
  const queue = normalizeCarouselItems(items)
  const readyMap = {}
  for (const item of queue) {
    readyMap[item.id] = MEDIA_STATUS.IDLE
  }
  return {
    queue,
    readyMap,
    activeId: null,
    history: [],
    skippedQueue: [],
    pendingImmediateEligible: false,
    requestedTargetId: null,
    requestedBackHistoryIndex: null,
  }
}

export function isItemReady(state, id) {
  return Boolean(id && state?.readyMap?.[id] === MEDIA_STATUS.READY)
}

export function getItemById(state, id) {
  if (!id || !Array.isArray(state?.queue)) return null
  return state.queue.find((item) => item.id === id) || null
}

export function getIndexById(state, id) {
  if (!id || !Array.isArray(state?.queue)) return -1
  return state.queue.findIndex((item) => item.id === id)
}

function appendSkippedUnique(existing, idsToAdd) {
  if (!idsToAdd || idsToAdd.length === 0) return existing
  const next = [...existing]
  for (const id of idsToAdd) {
    if (id && !next.includes(id)) {
      next.push(id)
    }
  }
  return next
}

function prependSkippedUnique(existing, id) {
  if (!id) return existing
  return [id, ...existing.filter((entry) => entry !== id)]
}

function pushHistoryEntry(history, entry) {
  if (!entry || !entry.id) return history
  const next = [...history, entry]
  if (next.length > MAX_VIEW_HISTORY) {
    return next.slice(next.length - MAX_VIEW_HISTORY)
  }
  return next
}

/**
 * Update an item's readiness status and determine whether the carousel should
 * either display its very first ready slide or immediately slide to a skipped
 * or user-requested item that just finished downloading.
 */
export function updateMediaStatus(state, id, nextStatus) {
  if (!id || !getItemById(state, id)) {
    return { state, action: 'none', targetId: null }
  }
  const prevStatus = state.readyMap[id]
  if (prevStatus === nextStatus) {
    return { state, action: 'none', targetId: null }
  }

  const readyMap = { ...state.readyMap, [id]: nextStatus }
  let skippedQueue = state.skippedQueue
  let requestedTargetId = state.requestedTargetId
  let requestedBackHistoryIndex = state.requestedBackHistoryIndex ?? null

  if (nextStatus === MEDIA_STATUS.ERROR) {
    skippedQueue = skippedQueue.filter((entryId) => entryId !== id)
    if (requestedTargetId === id) {
      requestedTargetId = null
      requestedBackHistoryIndex = null
    }
  }

  // Case 1: Very first media item finished downloading -> activate immediately (no blank screen!)
  if (nextStatus === MEDIA_STATUS.READY && state.activeId === null) {
    const nextState = {
      ...state,
      readyMap,
      activeId: id,
      skippedQueue: skippedQueue.filter((entryId) => entryId !== id),
      requestedTargetId: requestedTargetId === id ? null : requestedTargetId,
      requestedBackHistoryIndex:
        requestedTargetId === id ? null : requestedBackHistoryIndex,
      pendingImmediateEligible: false,
    }
    return { state: nextState, action: 'activate_initial', targetId: id }
  }

  const nextState = {
    ...state,
    readyMap,
    skippedQueue,
    requestedTargetId,
    requestedBackHistoryIndex,
  }

  // Case 2: A previously skipped or user-requested item just finished downloading!
  if (nextStatus === MEDIA_STATUS.READY && id !== state.activeId) {
    const isRequested = requestedTargetId === id
    const isSkippedAndEligible =
      skippedQueue.includes(id) && state.pendingImmediateEligible

    if (isRequested || isSkippedAndEligible) {
      return {
        state: nextState,
        action: 'slide_immediate',
        targetId: id,
      }
    }
  }

  return { state: nextState, action: 'none', targetId: null }
}

/**
 * Return the highest-priority ready item waiting to slide in immediately
 * (for example, right after an in-flight transition, drag, or hover ends).
 */
export function getImmediatePendingReadyTarget(state) {
  if (!state?.activeId) return null

  if (
    state.requestedTargetId &&
    state.requestedTargetId !== state.activeId &&
    isItemReady(state, state.requestedTargetId)
  ) {
    return state.requestedTargetId
  }

  if (!state.pendingImmediateEligible) return null

  for (const id of state.skippedQueue) {
    if (id !== state.activeId && isItemReady(state, id)) {
      return id
    }
  }

  return null
}

/**
 * Preview which ready slide sits immediately ahead (for left-drag preview or Next checks)
 * without mutating state.
 */
export function peekNextReadyItem(state) {
  if (!state?.activeId || state.queue.length < 2) return null

  for (const id of state.skippedQueue) {
    if (id !== state.activeId && isItemReady(state, id)) {
      return getItemById(state, id)
    }
  }

  const currentIdx = getIndexById(state, state.activeId)
  if (currentIdx === -1) return null

  for (let step = 1; step < state.queue.length; step += 1) {
    const candidate = state.queue[(currentIdx + step) % state.queue.length]
    if (candidate && candidate.id !== state.activeId && isItemReady(state, candidate.id)) {
      return candidate
    }
  }
  return null
}

/**
 * Preview the actual previously viewed media entry from history (skipping only
 * removed or permanently errored items, never skipping a temporarily re-buffering
 * video to a different older file).
 */
export function peekPreviousViewedEntry(state, { requireReady = false } = {}) {
  if (!state?.activeId || !Array.isArray(state.history) || state.history.length === 0) {
    return null
  }
  for (let i = state.history.length - 1; i >= 0; i -= 1) {
    const entry = state.history[i]
    if (
      entry &&
      entry.id &&
      entry.id !== state.activeId &&
      getItemById(state, entry.id) &&
      state.readyMap[entry.id] !== MEDIA_STATUS.ERROR &&
      (!requireReady || isItemReady(state, entry.id))
    ) {
      return { entry, historyIndex: i }
    }
  }
  return null
}

/**
 * Plan a forward advance (auto-advance, Next arrow, or left-swipe):
 * - Never selects an unready/blank media item.
 * - Any unready items stepped over are added to `skippedQueue` so they keep
 *   downloading in the background and trigger an immediate slide once ready.
 * - If no other media is ready yet, stays on the active media and marks all
 *   downloading items in `skippedQueue` with `pendingImmediateEligible = true`.
 */
export function planForwardNavigation(state, activeClipStart = null) {
  const currentItem = getItemById(state, state.activeId)
  if (!currentItem || state.queue.length < 2) {
    return {
      state,
      targetItem: null,
      direction: null,
      didWrap: false,
      skippedIds: [],
    }
  }

  // 1. If a skipped item is already ready and queued, visit it next!
  for (const skippedId of state.skippedQueue) {
    if (skippedId !== currentItem.id && isItemReady(state, skippedId)) {
      const targetItem = getItemById(state, skippedId)
      if (targetItem) {
        const remainingSkipped = state.skippedQueue.filter((id) => id !== skippedId)
        const nextState = {
          ...state,
          activeId: targetItem.id,
          history: pushHistoryEntry(state.history, {
            id: currentItem.id,
            clipStart: Number.isFinite(activeClipStart)
              ? activeClipStart
              : currentItem.clipStart,
          }),
          skippedQueue: remainingSkipped,
          pendingImmediateEligible: false,
          requestedTargetId:
            state.requestedTargetId === targetItem.id ? null : state.requestedTargetId,
          requestedBackHistoryIndex:
            state.requestedTargetId === targetItem.id
              ? null
              : state.requestedBackHistoryIndex ?? null,
        }
        return {
          state: nextState,
          targetItem,
          direction: 'next',
          didWrap: false,
          skippedIds: [],
        }
      }
    }
  }

  // 2. Scan forward in queue order, skipping any unready items and recording them
  const currentIdx = getIndexById(state, currentItem.id)
  const newlySkipped = []

  for (let step = 1; step < state.queue.length; step += 1) {
    const rawIdx = currentIdx + step
    const candidateIdx = rawIdx % state.queue.length
    const candidate = state.queue[candidateIdx]
    if (!candidate || candidate.id === currentItem.id) continue

    const status = state.readyMap[candidate.id] || MEDIA_STATUS.IDLE
    if (status === MEDIA_STATUS.READY) {
      const mergedSkipped = appendSkippedUnique(
        state.skippedQueue.filter((id) => id !== candidate.id),
        newlySkipped
      )
      const nextState = {
        ...state,
        activeId: candidate.id,
        history: pushHistoryEntry(state.history, {
          id: currentItem.id,
          clipStart: Number.isFinite(activeClipStart)
            ? activeClipStart
            : currentItem.clipStart,
        }),
        skippedQueue: mergedSkipped,
        pendingImmediateEligible: mergedSkipped.length > 0,
        requestedTargetId:
          state.requestedTargetId === candidate.id ? null : state.requestedTargetId,
        requestedBackHistoryIndex:
          state.requestedTargetId === candidate.id
            ? null
            : state.requestedBackHistoryIndex ?? null,
      }
      return {
        state: nextState,
        targetItem: candidate,
        direction: 'next',
        didWrap: rawIdx >= state.queue.length,
        skippedIds: newlySkipped,
      }
    }

    if (status !== MEDIA_STATUS.ERROR) {
      newlySkipped.push(candidate.id)
    }
  }

  // 3. No other item is ready yet -> stay safely on currentItem (never blank!)
  //    and keep all loading items queued so the very first one to finish slides in immediately.
  const mergedSkipped = appendSkippedUnique(state.skippedQueue, newlySkipped)
  return {
    state: {
      ...state,
      skippedQueue: mergedSkipped,
      pendingImmediateEligible: mergedSkipped.length > 0,
    },
    targetItem: null,
    direction: null,
    didWrap: false,
    skippedIds: newlySkipped,
  }
}

/**
 * Plan an immediate jump to a skipped or requested item that just finished downloading.
 */
export function planImmediateJump(state, targetId, activeClipStart = null) {
  const currentItem = getItemById(state, state.activeId)
  const targetItem = getItemById(state, targetId)
  if (
    !currentItem ||
    !targetItem ||
    targetItem.id === currentItem.id ||
    !isItemReady(state, targetItem.id)
  ) {
    return { state, targetItem: null, direction: null }
  }

  // If this immediate jump fulfills a deferred Back click whose video needed re-buffering,
  // pop history cleanly and slide backward ('prev') to that exact previously viewed item!
  if (
    state.requestedTargetId === targetItem.id &&
    Number.isInteger(state.requestedBackHistoryIndex) &&
    state.requestedBackHistoryIndex >= 0
  ) {
    const nextState = {
      ...state,
      activeId: targetItem.id,
      history: state.history.slice(0, state.requestedBackHistoryIndex),
      skippedQueue: state.skippedQueue.filter((id) => id !== targetItem.id),
      pendingImmediateEligible: false,
      requestedTargetId: null,
      requestedBackHistoryIndex: null,
    }
    return {
      state: nextState,
      targetItem,
      direction: 'prev',
    }
  }

  const nextState = {
    ...state,
    activeId: targetItem.id,
    history: pushHistoryEntry(state.history, {
      id: currentItem.id,
      clipStart: Number.isFinite(activeClipStart)
        ? activeClipStart
        : currentItem.clipStart,
    }),
    skippedQueue: state.skippedQueue.filter((id) => id !== targetItem.id),
    pendingImmediateEligible: false,
    requestedTargetId:
      state.requestedTargetId === targetItem.id ? null : state.requestedTargetId,
    requestedBackHistoryIndex:
      state.requestedTargetId === targetItem.id
        ? null
        : state.requestedBackHistoryIndex ?? null,
  }

  return {
    state: nextState,
    targetItem,
    direction: 'next',
  }
}

/**
 * Plan a Back navigation (`←` arrow or right-swipe):
 * ALWAYS returns to the actual previously viewed media file from `history`
 * instead of a random file. Never slides to an unready/blank media item: if the
 * exact previously viewed item needs brief re-buffering, defers and slides Back
 * to it immediately once ready instead of skipping to a different file.
 */
export function planBackNavigation(state) {
  const found = peekPreviousViewedEntry(state, { requireReady: false })
  if (!found) {
    return {
      state,
      targetItem: null,
      targetEntry: null,
      direction: null,
      deferred: false,
    }
  }

  const { entry, historyIndex } = found
  const targetItem = getItemById(state, entry.id)
  if (!targetItem) {
    return {
      state,
      targetItem: null,
      targetEntry: null,
      direction: null,
      deferred: false,
    }
  }

  if (!isItemReady(state, targetItem.id)) {
    const nextState = {
      ...state,
      requestedTargetId: targetItem.id,
      requestedBackHistoryIndex: historyIndex,
      pendingImmediateEligible: true,
    }
    return {
      state: nextState,
      targetItem: null,
      targetEntry: entry,
      direction: null,
      deferred: true,
    }
  }

  const nextState = {
    ...state,
    activeId: targetItem.id,
    history: state.history.slice(0, historyIndex),
    skippedQueue: state.skippedQueue.filter((id) => id !== targetItem.id),
    pendingImmediateEligible: false,
    requestedTargetId: null,
    requestedBackHistoryIndex: null,
  }

  return {
    state: nextState,
    targetItem,
    targetEntry: entry,
    direction: 'prev',
    deferred: false,
  }
}

/**
 * Plan clicking a specific indicator dot (`targetIndex`):
 * - If ready: slides directly and records current slide in Back history.
 * - If still downloading: NEVER slides to blank; queues `targetItem.id` as
 *   highest-priority `requestedTargetId` so it slides in immediately when downloaded.
 */
export function planJumpToIndex(state, targetIndex, activeClipStart = null) {
  const currentItem = getItemById(state, state.activeId)
  if (
    !currentItem ||
    targetIndex < 0 ||
    targetIndex >= state.queue.length
  ) {
    return { state, targetItem: null, direction: null, deferred: false }
  }

  const targetItem = state.queue[targetIndex]
  if (!targetItem || targetItem.id === currentItem.id) {
    return { state, targetItem: null, direction: null, deferred: false }
  }

  const status = state.readyMap[targetItem.id] || MEDIA_STATUS.IDLE
  if (status === MEDIA_STATUS.ERROR) {
    return { state, targetItem: null, direction: null, deferred: false }
  }

  if (status !== MEDIA_STATUS.READY) {
    const nextState = {
      ...state,
      skippedQueue: prependSkippedUnique(state.skippedQueue, targetItem.id),
      requestedTargetId: targetItem.id,
      requestedBackHistoryIndex: null,
      pendingImmediateEligible: true,
    }
    return {
      state: nextState,
      targetItem: null,
      direction: null,
      deferred: true,
    }
  }

  const currentIdx = getIndexById(state, currentItem.id)
  const direction = targetIndex > currentIdx ? 'next' : 'prev'

  const nextState = {
    ...state,
    activeId: targetItem.id,
    history: pushHistoryEntry(state.history, {
      id: currentItem.id,
      clipStart: Number.isFinite(activeClipStart)
        ? activeClipStart
        : currentItem.clipStart,
    }),
    skippedQueue: state.skippedQueue.filter((id) => id !== targetItem.id),
    pendingImmediateEligible: false,
    requestedTargetId: null,
    requestedBackHistoryIndex: null,
  }

  return {
    state: nextState,
    targetItem,
    direction,
    deferred: false,
  }
}

/**
 * Determine which long videos are eligible to rotate to a fresh random clip on
 * cycle wrap: never rotate the currently active video or recently viewed videos
 * in Back history (so clicking Back stays instant & exact!).
 */
export function getRotatableVideoIdsOnWrap(state) {
  const protectedHistoryIds = new Set(
    (state.history || [])
      .slice(-4)
      .map((entry) => entry?.id)
      .filter(Boolean)
  )
  const result = []
  for (const item of state.queue) {
    if (item.type !== 'video') continue
    if (item.id === state.activeId) continue
    if (protectedHistoryIds.has(item.id)) continue
    if (
      Number.isFinite(item.duration) &&
      item.duration > SLIDE_CLIP_DURATION_SEC
    ) {
      result.push(item.id)
    }
  }
  return result
}
