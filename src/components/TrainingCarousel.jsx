import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toEmbedUrl } from '../data/defaultPortfolio.js'

const SLIDE_IMAGE_DURATION_MS = 4000
const SLIDE_CLIP_DURATION_MS = 4000
const SLIDE_CLIP_DURATION_SEC = SLIDE_CLIP_DURATION_MS / 1000
const SLIDE_MIN_DWELL_MS = 3000
const SLIDE_TRANSITION_SAFETY_MS = 680
const DRAG_THRESHOLD_PX = 50

function shuffleMediaItems(items, avoidFirstId = null) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  if (avoidFirstId && copy.length > 1 && copy[0].id === avoidFirstId) {
    const swapIdx = 1 + Math.floor(Math.random() * (copy.length - 1))
    ;[copy[0], copy[swapIdx]] = [copy[swapIdx], copy[0]]
  }
  return copy
}

function normalizeSlideItem(item) {
  const embedSrc = toEmbedUrl(item.src)
  if (embedSrc) {
    return { ...item, type: 'embed', embedSrc }
  }
  return item
}

function buildInitialQueue(mediaItems) {
  const normalized = (mediaItems || [])
    .filter((item) => item && item.visible !== false && item.src)
    .map(normalizeSlideItem)
  const readyImmediately = normalized.filter((item) => item.type !== 'video')
  if (readyImmediately.length > 0) {
    return readyImmediately
  }
  return normalized
}

function resolveVideoSrc(src) {
  if (!src) return ''
  return src.startsWith('/') ? encodeURI(src) : src
}

function chooseRandomClipStart(durationSec, previousStartSec = null) {
  if (!Number.isFinite(durationSec) || durationSec <= SLIDE_CLIP_DURATION_SEC) {
    return 0
  }
  const tailMargin = durationSec > SLIDE_CLIP_DURATION_SEC + 0.25 ? 0.15 : 0
  const maxStart = Math.max(0, durationSec - SLIDE_CLIP_DURATION_SEC - tailMargin)
  if (maxStart <= 0.1) {
    return 0
  }

  let chosen
  if (!Number.isFinite(previousStartSec)) {
    chosen = Math.random() * maxStart
  } else {
    const minSeparation = Math.min(SLIDE_CLIP_DURATION_SEC, maxStart * 0.35)
    const leftEnd = Math.max(0, previousStartSec - minSeparation)
    const rightStart = Math.min(maxStart, previousStartSec + minSeparation)
    const rightSpan = Math.max(0, maxStart - rightStart)
    const totalSpan = leftEnd + rightSpan

    if (totalSpan <= 0.05) {
      chosen = (previousStartSec + maxStart * 0.5) % maxStart
    } else {
      const pick = Math.random() * totalSpan
      chosen = pick < leftEnd ? pick : rightStart + (pick - leftEnd)
    }
  }

  return Math.round(chosen * 1000) / 1000
}

export function TrainingCarousel({ mediaItems = [] }) {
  const [queue, setQueue] = useState(() => buildInitialQueue(mediaItems))
  const [activeIndex, setActiveIndex] = useState(0)
  const [stage, setStage] = useState(null)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [dragOffset, setDragOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isNearViewport, setIsNearViewport] = useState(false)

  const showcaseRef = useRef(null)
  const trackRef = useRef(null)
  const autoPlayTimerRef = useRef(null)
  const transitionTimerRef = useRef(null)
  const videoRefs = useRef({})
  const pointerStartRef = useRef(0)
  const dragOffsetRef = useRef(0)
  const isDraggingRef = useRef(false)
  const isTouchInteractionRef = useRef(false)
  const failedImageIdsRef = useRef(new Set())
  const lastClipStartByIdRef = useRef({})
  const slideSettledAtRef = useRef(0)
  const activeSlideSessionRef = useRef({ key: null, playedMs: 0, resumedAt: null })
  const queueRef = useRef(queue)
  const activeIndexRef = useRef(activeIndex)
  const stageRef = useRef(stage)

  useEffect(() => {
    slideSettledAtRef.current = Date.now()
  }, [])

  useLayoutEffect(() => {
    queueRef.current = queue
    activeIndexRef.current = activeIndex
    stageRef.current = stage
  }, [queue, activeIndex, stage])

  const clearTimers = useCallback(() => {
    if (autoPlayTimerRef.current) {
      clearTimeout(autoPlayTimerRef.current)
      autoPlayTimerRef.current = null
    }
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current)
      transitionTimerRef.current = null
    }
  }, [])

  const pauseVideos = useCallback((resetOthersThanId = null) => {
    Object.entries(videoRefs.current).forEach(([id, video]) => {
      if (!video) return
      video.pause()
      if (resetOthersThanId !== null && id !== resetOthersThanId) {
        try {
          video.currentTime = 0
        } catch {
          // ignore
        }
      }
    })
  }, [])

  useEffect(() => {
    const el = showcaseRef.current
    if (!el || typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      const id = setTimeout(() => setIsNearViewport(true), 0)
      return () => clearTimeout(id)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true)
          observer.disconnect()
        }
      },
      { rootMargin: '500px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!isNearViewport) return undefined

    const normalizedItems = (mediaItems || [])
      .filter((item) => item && item.visible !== false && item.src)
      .map(normalizeSlideItem)
    const preloadedImages = []

    const readyItems = normalizedItems.filter((item) => item.type !== 'video')
    const videoItems = normalizedItems
      .filter((item) => item.type === 'video')
      .map((item) => ({
        ...item,
        src: resolveVideoSrc(item.src),
      }))

    const initialMerged = [...readyItems]
    videoItems.forEach((videoItem) => {
      const insertAt = Math.min(
        1 + Math.floor(Math.random() * Math.max(1, initialMerged.length)),
        initialMerged.length
      )
      initialMerged.splice(insertAt, 0, videoItem)
    })

    const nextQueue =
      initialMerged.length > 1 && activeIndexRef.current === 0 && !stageRef.current
        ? (() => {
            const head = readyItems.length > 0 ? shuffleMediaItems(readyItems)[0] : initialMerged[0]
            const tail = shuffleMediaItems(
              initialMerged.filter((item) => item.id !== head.id),
              head?.id
            )
            return head ? [head, ...tail] : initialMerged
          })()
        : initialMerged

    const rafId = requestAnimationFrame(() => {
      if (nextQueue.length > 0) {
        queueRef.current = nextQueue
        setQueue(nextQueue)
      }
    })

    const imageWarmList = normalizedItems
      .filter((item) => item.type === 'image')
      .map((item) => ({ id: item.id, src: item.src }))

    imageWarmList.forEach(({ id, src }) => {
      const img = new Image()
      if (id) {
        img.onerror = () => {
          failedImageIdsRef.current.add(id)
        }
        img.onload = () => {
          failedImageIdsRef.current.delete(id)
        }
      }
      img.src = src
      preloadedImages.push(img)
    })

    return () => {
      cancelAnimationFrame(rafId)
      lastClipStartByIdRef.current = {}
      preloadedImages.forEach((img) => {
        img.onload = null
        img.onerror = null
      })
    }
  }, [mediaItems, isNearViewport])

  const completeTransition = useCallback(
    (event) => {
      if (
        event &&
        (event.target !== trackRef.current || event.propertyName !== 'transform')
      ) {
        return
      }

      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current)
        transitionTimerRef.current = null
      }

      const finished = stageRef.current
      if (!finished || finished.phase !== 'animate') return

      const track = trackRef.current
      if (track) {
        track.classList.add('is-instant')
      }

      pauseVideos(finished.targetItem.id)

      const rotatedClips = []
      const rotatedById = {}
      if (finished.direction !== 'cancel') {
        activeSlideSessionRef.current = {
          key: null,
          playedMs: 0,
          resumedAt: null,
        }
        finished.items.forEach((slideItem) => {
          if (
            slideItem.id !== finished.targetItem.id &&
            slideItem.type === 'video' &&
            Number.isFinite(slideItem.duration)
          ) {
            const nextStart = chooseRandomClipStart(
              slideItem.duration,
              lastClipStartByIdRef.current[slideItem.id]
            )
            lastClipStartByIdRef.current[slideItem.id] = nextStart
            rotatedById[slideItem.id] = nextStart
            rotatedClips.push({ exited: slideItem, nextStart })
          }
        })
      }

      let resolvedIndex
      if (finished.reshuffledQueue || rotatedClips.length > 0) {
        let nextQueue
        if (finished.reshuffledQueue) {
          const currentLatest = queueRef.current
          const baseIds = new Set(finished.reshuffledQueue.map((item) => item.id))
          const extrasArrivedMidWrap = currentLatest.filter(
            (item) => !baseIds.has(item.id)
          )
          nextQueue = [...finished.reshuffledQueue]
          extrasArrivedMidWrap.forEach((videoItem) => {
            const insertAt =
              1 + Math.floor(Math.random() * Math.max(1, nextQueue.length))
            nextQueue.splice(Math.min(insertAt, nextQueue.length), 0, videoItem)
          })
        } else {
          nextQueue = [...queueRef.current]
        }

        if (rotatedClips.length > 0) {
          nextQueue = nextQueue.map((item) =>
            Object.prototype.hasOwnProperty.call(rotatedById, item.id)
              ? { ...item, clipStart: rotatedById[item.id], poster: undefined }
              : item
          )
        }

        queueRef.current = nextQueue
        setQueue(nextQueue)
        resolvedIndex = Math.max(
          0,
          nextQueue.findIndex((item) => item.id === finished.targetItem.id)
        )
      } else {
        const idx = queueRef.current.findIndex(
          (item) => item.id === finished.targetItem.id
        )
        resolvedIndex = idx !== -1 ? idx : 0
      }

      activeIndexRef.current = resolvedIndex
      setActiveIndex(resolvedIndex)
      slideSettledAtRef.current = Date.now()
      stageRef.current = null
      setStage(null)
    },
    [pauseVideos]
  )

  const launchStage = useCallback(
    (nextStage) => {
      if (stageRef.current) return
      clearTimers()
      pauseVideos(null)
      stageRef.current = nextStage
      setStage(nextStage)
    },
    [clearTimers, pauseVideos]
  )

  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return

    if (stage?.phase === 'prepare') {
      track.classList.add('is-instant')
      void track.offsetHeight
      track.classList.remove('is-instant')
      void track.offsetHeight

      const rafId = requestAnimationFrame(() => {
        setStage((prev) => {
          if (!prev || prev.phase !== 'prepare') return prev
          const animating = { ...prev, phase: 'animate' }
          stageRef.current = animating
          return animating
        })
      })
      return () => cancelAnimationFrame(rafId)
    }

    if (stage?.phase === 'animate') {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current)
      }
      transitionTimerRef.current = setTimeout(() => {
        completeTransition()
      }, SLIDE_TRANSITION_SAFETY_MS)
      return () => {
        if (transitionTimerRef.current) {
          clearTimeout(transitionTimerRef.current)
          transitionTimerRef.current = null
        }
      }
    }

    if (!stage && !isDragging && track.classList.contains('is-instant')) {
      void track.offsetHeight
      track.classList.remove('is-instant')
      void track.offsetHeight
    }
  }, [stage, isDragging, completeTransition])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden && stageRef.current?.phase === 'animate') {
        completeTransition()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [completeTransition])

  const pickNextTargetIndex = useCallback((currentQueue, currentIdx) => {
    for (let step = 1; step < currentQueue.length; step += 1) {
      const candidateIdx = currentIdx + step
      if (candidateIdx >= currentQueue.length) break
      if (!failedImageIdsRef.current.has(currentQueue[candidateIdx].id)) {
        return candidateIdx
      }
    }
    return currentIdx + 1
  }, [])

  const pickPrevTargetIndex = useCallback((currentQueue, currentIdx) => {
    for (let step = 1; step <= currentIdx; step += 1) {
      const candidateIdx = currentIdx - step
      if (!failedImageIdsRef.current.has(currentQueue[candidateIdx].id)) {
        return candidateIdx
      }
    }
    return currentIdx - 1
  }, [])

  const nextSlide = useCallback(
    (startOffsetPx = 0) => {
      if (stageRef.current) return
      const currentQueue = queueRef.current
      const currentIdx = activeIndexRef.current
      const currentItem = currentQueue[currentIdx]
      if (!currentItem || currentQueue.length < 2) return

      const candidateIdx = pickNextTargetIndex(currentQueue, currentIdx)
      let targetItem
      let targetIndex
      let reshuffledQueue = null

      if (candidateIdx < currentQueue.length) {
        targetIndex = candidateIdx
        targetItem = currentQueue[targetIndex]
      } else {
        const healthyItems = currentQueue.filter(
          (item) =>
            item.id === currentItem.id ||
            !failedImageIdsRef.current.has(item.id)
        )
        const pool = healthyItems.length >= 2 ? healthyItems : currentQueue
        reshuffledQueue = shuffleMediaItems(pool, currentItem.id)
        targetIndex = 0
        targetItem = reshuffledQueue[0]
      }

      launchStage({
        direction: 'next',
        items: [currentItem, targetItem],
        startTransform: startOffsetPx
          ? `translate3d(${startOffsetPx}px, 0, 0)`
          : 'translate3d(0%, 0, 0)',
        targetTransform: 'translate3d(-100%, 0, 0)',
        targetItem,
        targetIndex,
        reshuffledQueue,
        phase: 'prepare',
      })
    },
    [launchStage, pickNextTargetIndex]
  )

  const prevSlide = useCallback(
    (startOffsetPx = 0) => {
      if (stageRef.current) return
      const currentQueue = queueRef.current
      const currentIdx = activeIndexRef.current
      const currentItem = currentQueue[currentIdx]
      if (!currentItem || currentQueue.length < 2) return

      let targetIndex
      let targetItem
      let reshuffledQueue = null

      if (currentIdx > 0) {
        const candidateIdx = pickPrevTargetIndex(currentQueue, currentIdx)
        targetIndex = candidateIdx >= 0 ? candidateIdx : currentQueue.length - 1
        targetItem = currentQueue[targetIndex]
      } else {
        reshuffledQueue = shuffleMediaItems(currentQueue, currentItem.id)
        targetItem = reshuffledQueue[reshuffledQueue.length - 1]
        if (targetItem.id === currentItem.id && reshuffledQueue.length > 1) {
          targetItem = reshuffledQueue[0]
          targetIndex = 0
        } else {
          targetIndex = reshuffledQueue.length - 1
        }
      }

      launchStage({
        direction: 'prev',
        items: [targetItem, currentItem],
        startTransform: startOffsetPx
          ? `translate3d(calc(-100% + ${startOffsetPx}px), 0, 0)`
          : 'translate3d(-100%, 0, 0)',
        targetTransform: 'translate3d(0%, 0, 0)',
        targetItem,
        targetIndex,
        reshuffledQueue,
        phase: 'prepare',
      })
    },
    [launchStage, pickPrevTargetIndex]
  )

  const goToSlide = useCallback(
    (targetIdx) => {
      if (stageRef.current) return
      const currentQueue = queueRef.current
      const currentIdx = activeIndexRef.current
      if (
        targetIdx === currentIdx ||
        targetIdx < 0 ||
        targetIdx >= currentQueue.length
      ) {
        return
      }
      const currentItem = currentQueue[currentIdx]
      const targetItem = currentQueue[targetIdx]
      const direction = targetIdx > currentIdx ? 'next' : 'prev'

      launchStage({
        direction,
        items:
          direction === 'next'
            ? [currentItem, targetItem]
            : [targetItem, currentItem],
        startTransform:
          direction === 'next'
            ? 'translate3d(0%, 0, 0)'
            : 'translate3d(-100%, 0, 0)',
        targetTransform:
          direction === 'next'
            ? 'translate3d(-100%, 0, 0)'
            : 'translate3d(0%, 0, 0)',
        targetItem,
        targetIndex: targetIdx,
        reshuffledQueue: null,
        phase: 'prepare',
      })
    },
    [launchStage]
  )

  const activeSlideMedia = queue[activeIndex] || queue[0]
  const activeMediaId = activeSlideMedia?.id
  const activeMediaType = activeSlideMedia?.type
  const activeMediaSrc = activeSlideMedia?.src
  const activeMediaDuration = activeSlideMedia?.duration
  const activeMediaClipStart = activeSlideMedia?.clipStart ?? 0
  const activeMediaMaxDuration = activeSlideMedia?.maxDurationMs
  const isStageActive = Boolean(stage)

  useEffect(() => {
    if (isStageActive || isDragging || !activeMediaId || queue.length < 2) return

    clearTimers()

    if (activeMediaType === 'image' || activeMediaType === 'embed') {
      if (isHovered || isFocused || activeMediaType === 'embed') {
        return
      }
      const elapsed = Date.now() - slideSettledAtRef.current
      const remaining = SLIDE_IMAGE_DURATION_MS - elapsed
      const delay = Math.max(SLIDE_MIN_DWELL_MS, remaining)
      autoPlayTimerRef.current = setTimeout(() => {
        nextSlide()
      }, delay)

      return () => {
        if (autoPlayTimerRef.current) {
          clearTimeout(autoPlayTimerRef.current)
          autoPlayTimerRef.current = null
        }
      }
    }

    if (activeMediaType === 'video') {
      const video = videoRefs.current[activeMediaId]
      if (!video) {
        autoPlayTimerRef.current = setTimeout(() => {
          nextSlide()
        }, SLIDE_CLIP_DURATION_MS)
        return () => clearTimers()
      }

      const sessionKey = `${activeMediaId}:${activeIndex}:${activeMediaClipStart}`
      if (activeSlideSessionRef.current.key !== sessionKey) {
        activeSlideSessionRef.current = {
          key: sessionKey,
          positioned: false,
          playedMs: 0,
          resumedAt: null,
        }
      }

      if (isHovered || isFocused) {
        if (activeSlideSessionRef.current.resumedAt !== null) {
          activeSlideSessionRef.current.playedMs +=
            Date.now() - activeSlideSessionRef.current.resumedAt
          activeSlideSessionRef.current.resumedAt = null
        }
        video.pause()
        return
      }

      video.muted = true
      video.defaultMuted = true
      video.playsInline = true

      const effectiveDurationSec =
        Number.isFinite(activeMediaDuration) && activeMediaDuration > 0
          ? activeMediaDuration
          : Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : null
      const isLongVideo =
        effectiveDurationSec !== null &&
        effectiveDurationSec > SLIDE_CLIP_DURATION_SEC
      const clipStartSec =
        isLongVideo && Number.isFinite(activeMediaClipStart)
          ? activeMediaClipStart
          : 0
      const clipEndSec = isLongVideo
        ? Math.min(effectiveDurationSec, clipStartSec + SLIDE_CLIP_DURATION_SEC)
        : null

      const sessionSnapshot = activeSlideSessionRef.current
      if (!sessionSnapshot.positioned) {
        sessionSnapshot.positioned = true
        if (Math.abs(video.currentTime - clipStartSec) > 0.35) {
          try {
            video.currentTime = clipStartSec
          } catch {
            // positioned on metadata load
          }
        }
      }

      const totalTargetMs = isLongVideo
        ? SLIDE_CLIP_DURATION_MS
        : effectiveDurationSec
          ? Math.max(SLIDE_MIN_DWELL_MS, Math.ceil(effectiveDurationSec * 1000))
          : activeMediaMaxDuration || SLIDE_CLIP_DURATION_MS

      let clipTimer = null
      let safetyTimer = null
      let cancelled = false

      const clearVideoTimers = () => {
        if (clipTimer) {
          clearTimeout(clipTimer)
          clipTimer = null
        }
        if (safetyTimer) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
      }

      const advanceAfterClip = () => {
        if (cancelled) return
        sessionSnapshot.playedMs = totalTargetMs
        sessionSnapshot.resumedAt = null
        clearVideoTimers()
        nextSlide()
      }

      const scheduleExactRemainingClip = () => {
        if (cancelled || clipEndSec === null) return
        const anchorStart = Math.max(clipStartSec, video.currentTime)
        const rawRemainingMs = Math.round((clipEndSec - anchorStart) * 1000)
        const dwellFloorRemaining = Math.max(
          0,
          SLIDE_MIN_DWELL_MS - (Date.now() - slideSettledAtRef.current)
        )
        const targetDelay = Math.max(
          dwellFloorRemaining,
          Math.min(SLIDE_CLIP_DURATION_MS, Math.max(50, rawRemainingMs))
        )
        if (clipTimer) clearTimeout(clipTimer)
        clipTimer = setTimeout(advanceAfterClip, targetDelay)
      }

      const armSafetyFallback = (budgetMs) => {
        if (safetyTimer) clearTimeout(safetyTimer)
        safetyTimer = setTimeout(advanceAfterClip, budgetMs)
      }

      const onPlaying = () => {
        if (isLongVideo) {
          if (safetyTimer) {
            clearTimeout(safetyTimer)
            safetyTimer = null
          }
          scheduleExactRemainingClip()
        }
      }

      const onWaiting = () => {
        if (isLongVideo && clipTimer) {
          clearTimeout(clipTimer)
          clipTimer = null
          const elapsed = Date.now() - slideSettledAtRef.current
          armSafetyFallback(Math.max(1500, SLIDE_CLIP_DURATION_MS + 2500 - elapsed))
        }
      }

      video.addEventListener('playing', onPlaying)
      video.addEventListener('waiting', onWaiting)

      const remainingFallbackMs = isLongVideo
        ? Math.max(1500, totalTargetMs + 2500 - sessionSnapshot.playedMs)
        : Math.max(
            SLIDE_MIN_DWELL_MS - (Date.now() - slideSettledAtRef.current),
            Math.max(150, totalTargetMs - sessionSnapshot.playedMs)
          )
      armSafetyFallback(remainingFallbackMs)

      sessionSnapshot.resumedAt = Date.now()

      const playPromise = video.play()
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (
              !cancelled &&
              isLongVideo &&
              !video.paused &&
              !video.seeking &&
              video.readyState >= 3
            ) {
              if (safetyTimer) {
                clearTimeout(safetyTimer)
                safetyTimer = null
              }
              scheduleExactRemainingClip()
            }
          })
          .catch(() => {
            if (!cancelled) {
              armSafetyFallback(
                Math.max(
                  SLIDE_MIN_DWELL_MS - (Date.now() - slideSettledAtRef.current),
                  Math.max(150, totalTargetMs - sessionSnapshot.playedMs)
                )
              )
            }
          })
      }

      return () => {
        cancelled = true
        video.removeEventListener('playing', onPlaying)
        video.removeEventListener('waiting', onWaiting)
        clearVideoTimers()
        if (sessionSnapshot.resumedAt !== null) {
          sessionSnapshot.playedMs += Date.now() - sessionSnapshot.resumedAt
          sessionSnapshot.resumedAt = null
        }
      }
    }
  }, [
    activeIndex,
    activeMediaId,
    activeMediaType,
    activeMediaSrc,
    activeMediaDuration,
    activeMediaClipStart,
    activeMediaMaxDuration,
    isStageActive,
    isDragging,
    isHovered,
    isFocused,
    queue.length,
    nextSlide,
    clearTimers,
  ])

  useEffect(() => {
    return () => {
      clearTimers()
      pauseVideos(null)
    }
  }, [clearTimers, pauseVideos])

  const handlePointerDown = (event) => {
    if (stageRef.current || queueRef.current.length < 2) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    isTouchInteractionRef.current = event.pointerType !== 'mouse'
    if (isTouchInteractionRef.current && isHovered) {
      setIsHovered(false)
    }

    isDraggingRef.current = true
    setIsDragging(true)
    pointerStartRef.current = event.clientX
    dragOffsetRef.current = 0
    setDragOffset(0)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // ignore
    }
  }

  const handlePointerMove = (event) => {
    if (!isDraggingRef.current) return
    const diff = event.clientX - pointerStartRef.current
    dragOffsetRef.current = diff
    setDragOffset(diff)
  }

  const handlePointerEnd = (event) => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false
    setIsDragging(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // ignore
    }

    const finalOffset =
      Number.isFinite(event.clientX) && pointerStartRef.current
        ? event.clientX - pointerStartRef.current
        : dragOffsetRef.current
    dragOffsetRef.current = 0
    setDragOffset(0)

    if (finalOffset < -DRAG_THRESHOLD_PX) {
      nextSlide(finalOffset)
      return
    }
    if (finalOffset > DRAG_THRESHOLD_PX) {
      prevSlide(finalOffset)
      return
    }

    if (finalOffset !== 0 && queueRef.current.length >= 2) {
      const currentIdx = activeIndexRef.current
      const currentItem = queueRef.current[currentIdx]
      if (finalOffset < 0) {
        const nextPreview =
          queueRef.current[(currentIdx + 1) % queueRef.current.length]
        if (nextPreview.id !== currentItem.id) {
          launchStage({
            direction: 'cancel',
            items: [currentItem, nextPreview],
            startTransform: `translate3d(${finalOffset}px, 0, 0)`,
            targetTransform: 'translate3d(0%, 0, 0)',
            targetItem: currentItem,
            targetIndex: currentIdx,
            reshuffledQueue: null,
            phase: 'prepare',
          })
        }
      } else {
        const prevPreview =
          queueRef.current[
            (currentIdx - 1 + queueRef.current.length) % queueRef.current.length
          ]
        if (prevPreview.id !== currentItem.id) {
          launchStage({
            direction: 'cancel',
            items: [prevPreview, currentItem],
            startTransform: `translate3d(calc(-100% + ${finalOffset}px), 0, 0)`,
            targetTransform: 'translate3d(-100%, 0, 0)',
            targetItem: currentItem,
            targetIndex: currentIdx,
            reshuffledQueue: null,
            phase: 'prepare',
          })
        }
      }
    }
  }

  if (queue.length === 0) {
    return null
  }

  const activeItem = queue[activeIndex] || queue[0]
  const prevDragPreview =
    queue.length > 1
      ? queue[(activeIndex - 1 + queue.length) % queue.length]
      : activeItem
  const nextDragPreview =
    queue.length > 1 ? queue[(activeIndex + 1) % queue.length] : activeItem

  let renderedSlides = [activeItem]
  let trackTransform = 'translate3d(0%, 0, 0)'

  if (stage) {
    renderedSlides = stage.items
    trackTransform =
      stage.phase === 'prepare' ? stage.startTransform : stage.targetTransform
  } else if (isDragging && queue.length > 1) {
    if (dragOffset > 0) {
      renderedSlides = [prevDragPreview, activeItem]
      trackTransform = `translate3d(calc(-100% + ${dragOffset}px), 0, 0)`
    } else {
      renderedSlides = [activeItem, nextDragPreview]
      trackTransform = `translate3d(${dragOffset}px, 0, 0)`
    }
  }

  const isAnimating = Boolean(stage)
  const displayIndex =
    stage && stage.direction !== 'cancel' ? stage.targetIndex : activeIndex
  const displayTotal = stage?.reshuffledQueue
    ? Math.max(queue.length, stage.reshuffledQueue.length)
    : queue.length

  const trackClassName = [
    'training-media-track',
    isDragging ? 'is-dragging' : '',
    stage?.phase === 'prepare' ? 'is-instant' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div ref={showcaseRef} className="training-showcase" data-reveal="soft">
      <div
        className={`training-media${isDragging ? ' is-dragging' : ''}`}
        onMouseEnter={() => {
          if (!isTouchInteractionRef.current) {
            setIsHovered(true)
          }
        }}
        onMouseLeave={() => {
          isTouchInteractionRef.current = false
          setIsHovered(false)
        }}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <div
          ref={trackRef}
          className={trackClassName}
          style={{ transform: trackTransform }}
          onTransitionEnd={completeTransition}
        >
          {renderedSlides.map((item) => {
            const isActiveSlide =
              !stage && activeItem && item.id === activeItem.id
            return (
              <div key={item.id} className="training-media-slide">
                {item.type === 'embed' && item.embedSrc ? (
                  <iframe
                    src={item.embedSrc}
                    title={item.alt || 'Training showcase media'}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="training-embed-frame"
                  />
                ) : item.type === 'image' ? (
                  <img
                    src={item.src}
                    alt={item.alt}
                    draggable="false"
                    loading="lazy"
                    decoding="async"
                    onError={() => {
                      failedImageIdsRef.current.add(item.id)
                    }}
                  />
                ) : (
                  <div className="training-video-container">
                    <video
                      ref={(el) => {
                        if (el) {
                          videoRefs.current[item.id] = el
                        } else {
                          delete videoRefs.current[item.id]
                        }
                      }}
                      src={item.src}
                      poster={item.poster}
                      muted
                      playsInline
                      preload={isActiveSlide ? 'auto' : 'metadata'}
                      controls={false}
                      disablePictureInPicture
                      disableRemotePlayback
                      onLoadedMetadata={(e) => {
                        const video = e.currentTarget
                        const vidDuration =
                          Number.isFinite(video.duration) && video.duration > 0
                            ? video.duration
                            : null
                        let targetStart = item.clipStart
                        if (vidDuration && !Number.isFinite(item.duration)) {
                          targetStart = chooseRandomClipStart(
                            vidDuration,
                            lastClipStartByIdRef.current[item.id]
                          )
                          lastClipStartByIdRef.current[item.id] = targetStart
                          setQueue((prev) =>
                            prev.map((entry) =>
                              entry.id === item.id
                                ? {
                                    ...entry,
                                    duration: vidDuration,
                                    clipStart: targetStart,
                                  }
                                : entry
                            )
                          )
                        }
                        if (
                          Number.isFinite(targetStart) &&
                          Math.abs(video.currentTime - targetStart) > 0.35
                        ) {
                          try {
                            video.currentTime = targetStart
                          } catch {
                            // ignore
                          }
                        }
                      }}
                      onTimeUpdate={(e) => {
                        if (
                          !isActiveSlide ||
                          isHovered ||
                          isFocused ||
                          stageRef.current
                        ) {
                          return
                        }
                        const video = e.currentTarget
                        const vidDuration =
                          Number.isFinite(item.duration) && item.duration > 0
                            ? item.duration
                            : Number.isFinite(video.duration) && video.duration > 0
                              ? video.duration
                              : null
                        if (!vidDuration || vidDuration <= SLIDE_CLIP_DURATION_SEC) {
                          return
                        }
                        const clipEnd = Math.min(
                          vidDuration,
                          (item.clipStart || 0) + SLIDE_CLIP_DURATION_SEC
                        )
                        if (video.currentTime >= clipEnd) {
                          video.pause()
                          if (
                            Date.now() - slideSettledAtRef.current >=
                            SLIDE_MIN_DWELL_MS
                          ) {
                            nextSlide()
                          }
                        }
                      }}
                      onEnded={() => {
                        if (!isActiveSlide) return
                        const elapsed = Date.now() - slideSettledAtRef.current
                        if (elapsed >= SLIDE_MIN_DWELL_MS) {
                          nextSlide()
                        } else {
                          clearTimers()
                          autoPlayTimerRef.current = setTimeout(() => {
                            nextSlide()
                          }, Math.max(0, SLIDE_MIN_DWELL_MS - elapsed))
                        }
                      }}
                      onError={() => {
                        if (isActiveSlide && queueRef.current.length > 1) {
                          clearTimers()
                          autoPlayTimerRef.current = setTimeout(() => {
                            nextSlide()
                          }, SLIDE_MIN_DWELL_MS)
                        }
                      }}
                      className="training-video-element"
                      aria-label={item.alt}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="training-media-overlay">
          <span>{String(displayIndex + 1).padStart(2, '0')}</span>
          <span>{String(displayTotal).padStart(2, '0')}</span>
        </div>
      </div>

      {queue.length > 1 && (
        <div className="training-controls">
          <button
            type="button"
            className="training-control-button"
            onClick={() => prevSlide(0)}
            disabled={isAnimating}
            aria-label="Previous training media"
          >
            ←
          </button>

          <div className="training-indicators">
            {queue.map((media, index) => {
              const isActive = index === displayIndex
              return (
                <button
                  key={media.id}
                  type="button"
                  className={`training-indicator${isActive ? ' active' : ''}`}
                  onClick={() => goToSlide(index)}
                  disabled={isAnimating}
                  aria-label={`View training media ${index + 1}`}
                  aria-current={isActive ? 'true' : undefined}
                />
              )
            })}
          </div>

          <button
            type="button"
            className="training-control-button"
            onClick={() => nextSlide(0)}
            disabled={isAnimating}
            aria-label="Next training media"
          >
            →
          </button>
        </div>
      )}
    </div>
  )
}
