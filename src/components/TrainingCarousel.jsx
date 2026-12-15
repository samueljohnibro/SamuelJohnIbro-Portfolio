import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  DRAG_THRESHOLD_PX,
  MEDIA_STATUS,
  SLIDE_CLIP_DURATION_MS,
  SLIDE_CLIP_DURATION_SEC,
  SLIDE_IMAGE_DURATION_MS,
  SLIDE_MIN_DWELL_MS,
  SLIDE_TRANSITION_SAFETY_MS,
  chooseRandomClipStart,
  computeVideoClipWindow,
  createCarouselEngineState,
  getBufferedAheadAt,
  getImmediatePendingReadyTarget,
  getIndexById,
  getItemById,
  getRotatableVideoIdsOnWrap,
  isItemReady,
  isTimeBufferedAt,
  isVideoClipReady,
  normalizeCarouselItems,
  peekNextReadyItem,
  peekPreviousViewedEntry,
  planBackNavigation,
  planForwardNavigation,
  planImmediateJump,
  planJumpToIndex,
  shuffleCarouselItems,
  updateMediaStatus,
} from '../utils/trainingCarouselEngine.js'
import { normalizeAssetUrl } from '../utils/imageFallback.js'

const VIDEO_METADATA_SETTLE_MS = 350
const VIDEO_BUFFER_POLL_MS = 100

function captureVideoFramePoster(video) {
  if (
    typeof document === 'undefined' ||
    !video ||
    !(video.videoWidth > 0 && video.videoHeight > 0) ||
    video.readyState < 2
  ) {
    return null
  }
  try {
    const maxWidth = 960
    const scale = Math.min(1, maxWidth / video.videoWidth)
    const width = Math.max(1, Math.round(video.videoWidth * scale))
    const height = Math.max(1, Math.round(video.videoHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84)
    return dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : null
  } catch {
    // Cross-origin videos without CORS headers taint the canvas — safe to skip
    return null
  }
}

function setVideoPreloadMode(video, mode) {
  if (!video) return
  if (video.preload !== mode) {
    video.preload = mode
  }
}

function seekVideoTime(video, timeSec) {
  if (!video || !Number.isFinite(timeSec)) return
  try {
    video.currentTime = timeSec
  } catch {
    // Ignore transient seek errors until metadata is loaded
  }
}

function configurePausedClipVideo(video) {
  if (!video) return
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.preload = 'metadata'
  try {
    video.pause()
  } catch {
    // Ignore pause errors on detached elements
  }
}

export function TrainingCarousel({ mediaItems = [] }) {
  const stableSlides = useMemo(
    () => normalizeCarouselItems(mediaItems),
    [mediaItems]
  )

  const [engineState, setEngineState] = useState(() =>
    createCarouselEngineState(stableSlides)
  )
  const [stage, setStage] = useState(null)
  const [isWarming, setIsWarming] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [dragOffset, setDragOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [posterById, setPosterById] = useState({})
  const [retryNonce, setRetryNonce] = useState(0)

  const showcaseRef = useRef(null)
  const stageContainerRef = useRef(null)
  const autoPlayTimerRef = useRef(null)
  const transitionTimerRef = useRef(null)
  const videoRefs = useRef({})
  const imageRefs = useRef({})
  const videoControllersRef = useRef({})
  const lastClipStartByIdRef = useRef({})
  const pointerStartRef = useRef(0)
  const dragOffsetRef = useRef(0)
  const isDraggingRef = useRef(false)
  const isTouchInteractionRef = useRef(false)
  const slideSettledAtRef = useRef(0)
  const activeSlideSessionRef = useRef({
    key: null,
    positioned: false,
    playedMs: 0,
    resumedAt: null,
  })
  const engineStateRef = useRef(engineState)
  const stageRef = useRef(stage)
  const isHoveredRef = useRef(isHovered)
  const isFocusedRef = useRef(isFocused)
  const hasShuffledQueueRef = useRef(false)

  useEffect(() => {
    slideSettledAtRef.current = Date.now()
  }, [])

  useLayoutEffect(() => {
    engineStateRef.current = engineState
    stageRef.current = stage
    isHoveredRef.current = isHovered
    isFocusedRef.current = isFocused
  }, [engineState, stage, isHovered, isFocused])

  const clearAutoPlayTimer = useCallback(() => {
    if (autoPlayTimerRef.current) {
      clearTimeout(autoPlayTimerRef.current)
      autoPlayTimerRef.current = null
    }
  }, [])

  const clearAllTimers = useCallback(() => {
    clearAutoPlayTimer()
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current)
      transitionTimerRef.current = null
    }
  }, [clearAutoPlayTimer])

  const clearVideoControllerTimers = useCallback((ctrl) => {
    if (!ctrl) return
    if (ctrl.checkIntervalId) {
      clearInterval(ctrl.checkIntervalId)
      ctrl.checkIntervalId = null
    }
  }, [])

  const clearAllVideoControllerTimers = useCallback(() => {
    Object.values(videoControllersRef.current).forEach((ctrl) => {
      clearVideoControllerTimers(ctrl)
    })
  }, [clearVideoControllerTimers])

  const pauseAllVideos = useCallback((exceptId = null) => {
    Object.entries(videoRefs.current).forEach(([id, video]) => {
      if (!video) return
      if (exceptId !== null && id === exceptId) return
      try {
        video.pause()
      } catch {
        // Ignore pause errors on detached elements
      }
    })
  }, [])

  const getOrCreateVideoController = useCallback((id) => {
    if (!videoControllersRef.current[id]) {
      videoControllersRef.current[id] = {
        phase: 'idle',
        duration: null,
        clipStart: 0,
        clipEnd: SLIDE_CLIP_DURATION_SEC,
        startedAt: 0,
        seekedAt: 0,
        suspendedAt: 0,
        lastBufferedAhead: 0,
        lastProgressAt: 0,
        checkIntervalId: null,
      }
    }
    return videoControllersRef.current[id]
  }, [])

  const updateQueueItemClipMeta = useCallback((id, patch) => {
    setEngineState((prev) => {
      let changed = false
      const nextQueue = prev.queue.map((entry) => {
        if (entry.id !== id) return entry
        const nextEntry = { ...entry, ...patch }
        if (
          nextEntry.duration === entry.duration &&
          nextEntry.clipStart === entry.clipStart &&
          nextEntry.clipEnd === entry.clipEnd
        ) {
          return entry
        }
        changed = true
        return nextEntry
      })
      if (!changed) return prev
      const next = { ...prev, queue: nextQueue }
      engineStateRef.current = next
      return next
    })
  }, [])

  const commitMediaStatus = useCallback((id, nextStatus) => {
    const prev = engineStateRef.current
    const result = updateMediaStatus(prev, id, nextStatus)
    if (result.state !== prev) {
      engineStateRef.current = result.state
      setEngineState(result.state)
      if (result.action === 'activate_initial') {
        slideSettledAtRef.current = Date.now()
      }
    }
    return result
  }, [])

  // Start preloading well ahead of scrolling into view (or once the browser is idle)
  // while keeping SSR & first client hydration markup 100% identical.
  useEffect(() => {
    if (stableSlides.length === 0) return undefined
    let active = true

    const triggerWarm = () => {
      if (active) setIsWarming(true)
    }

    const el = showcaseRef.current
    let observer = null
    if (el && typeof window !== 'undefined' && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            triggerWarm()
            observer?.disconnect()
          }
        },
        { rootMargin: '1400px 0px' }
      )
      observer.observe(el)
    }

    let idleHandle = null
    let fallbackTimer = null
    if (typeof window !== 'undefined') {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(triggerWarm, { timeout: 900 })
      } else {
        fallbackTimer = window.setTimeout(triggerWarm, 500)
      }
    }

    return () => {
      active = false
      observer?.disconnect()
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle)
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer)
      }
    }
  }, [stableSlides.length])

  // Shuffle display order once on the client when warming starts (never during SSR)
  useEffect(() => {
    if (!isWarming || hasShuffledQueueRef.current || stableSlides.length < 2) {
      return
    }
    hasShuffledQueueRef.current = true
    const rafId = requestAnimationFrame(() => {
      setEngineState((prev) => {
        if (prev.activeId !== null || prev.queue.length < 2) return prev
        const shuffled = shuffleCarouselItems(prev.queue)
        const next = { ...prev, queue: shuffled }
        engineStateRef.current = next
        return next
      })
    })
    return () => cancelAnimationFrame(rafId)
  }, [isWarming, stableSlides.length])

  // Evaluate whether a video's played clip portion `[clipStart, clipEnd]` is buffered
  // and frame-decoded, keeping `preload="metadata"` locked so the full video is NOT downloaded.
  const evaluateVideoReadiness = useCallback(
    (id, videoEl) => {
      const video = videoEl || videoRefs.current[id]
      if (!video) return false
      const ctrl = getOrCreateVideoController(id)
      if (ctrl.phase === 'error') return false
      if (ctrl.phase === 'ready') {
        setVideoPreloadMode(video, 'metadata')
        return true
      }

      if (ctrl.duration === null) {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          ctrl.duration = video.duration
        } else {
          return false
        }
      }

      // If an initial seek to clipStart was ignored by the browser, re-apply it once metadata is ready
      if (
        ctrl.phase === 'seeking' &&
        !video.seeking &&
        video.readyState >= 1 &&
        Math.abs(video.currentTime - ctrl.clipStart) > 0.75
      ) {
        seekVideoTime(video, ctrl.clipStart)
        return false
      }

      const bufferedAhead = getBufferedAheadAt(video.buffered, ctrl.clipStart)
      const now = Date.now()
      if (bufferedAhead > ctrl.lastBufferedAhead + 0.05) {
        ctrl.lastBufferedAhead = bufferedAhead
        ctrl.lastProgressAt = now
      }

      const allowPlatformBufferCap = Boolean(
        ctrl.seekedAt > 0 &&
          !video.seeking &&
          (ctrl.suspendedAt >= ctrl.seekedAt ||
            now - ctrl.seekedAt >= VIDEO_METADATA_SETTLE_MS)
      )

      const ready = isVideoClipReady({
        readyState: video.readyState,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        seeking: video.seeking,
        currentTime: video.currentTime,
        bufferedRanges: video.buffered,
        clipStart: ctrl.clipStart,
        clipEnd: ctrl.clipEnd,
        duration: ctrl.duration,
        allowPlatformBufferCap,
      })

      if (ready) {
        // Keep preload strictly on metadata so the browser NEVER downloads the full video.
        setVideoPreloadMode(video, 'metadata')
        clearVideoControllerTimers(ctrl)
        ctrl.phase = 'ready'

        const posterUrl = captureVideoFramePoster(video)
        if (posterUrl) {
          setPosterById((prev) =>
            prev[id] === posterUrl ? prev : { ...prev, [id]: posterUrl }
          )
        }

        commitMediaStatus(id, MEDIA_STATUS.READY)
        return true
      }

      return false
    },
    [clearVideoControllerTimers, commitMediaStatus, getOrCreateVideoController]
  )

  const startVideoBufferPolling = useCallback(
    (id) => {
      const ctrl = getOrCreateVideoController(id)
      if (ctrl.checkIntervalId) return
      ctrl.checkIntervalId = setInterval(() => {
        const video = videoRefs.current[id]
        if (!video) {
          clearVideoControllerTimers(ctrl)
          return
        }
        evaluateVideoReadiness(id, video)
      }, VIDEO_BUFFER_POLL_MS)
    },
    [clearVideoControllerTimers, evaluateVideoReadiness, getOrCreateVideoController]
  )

  // Prepare a specific clip window `[clipStart, clipEnd]` on a persistent `<video>`
  // element without downloading the full video file.
  const prepareVideoClip = useCallback(
    (id, videoEl, durationSec, explicitClipStart = null) => {
      const video = videoEl || videoRefs.current[id]
      if (!video || !Number.isFinite(durationSec) || durationSec <= 0) return

      const ctrl = getOrCreateVideoController(id)
      clearVideoControllerTimers(ctrl)

      const chosenStart = Number.isFinite(explicitClipStart)
        ? explicitClipStart
        : chooseRandomClipStart(durationSec, lastClipStartByIdRef.current[id])
      const win = computeVideoClipWindow(durationSec, chosenStart)
      lastClipStartByIdRef.current[id] = win.clipStart

      const now = Date.now()
      ctrl.duration = durationSec
      ctrl.clipStart = win.clipStart
      ctrl.clipEnd = win.clipEnd
      ctrl.phase = 'seeking'
      ctrl.startedAt = now
      ctrl.seekedAt = 0
      ctrl.suspendedAt = 0
      ctrl.lastBufferedAhead = 0
      ctrl.lastProgressAt = now

      configurePausedClipVideo(video)

      updateQueueItemClipMeta(id, {
        duration: durationSec,
        clipStart: win.clipStart,
        clipEnd: win.clipEnd,
      })

      // Mark as loading until the new clip window is confirmed buffered & decoded
      commitMediaStatus(id, MEDIA_STATUS.LOADING)

      if (Math.abs(video.currentTime - win.clipStart) > 0.12) {
        seekVideoTime(video, win.clipStart)
      } else {
        ctrl.phase = 'buffering'
        ctrl.seekedAt = Date.now()
      }

      const alreadyReady = evaluateVideoReadiness(id, video)
      if (!alreadyReady) {
        startVideoBufferPolling(id)
      }
    },
    [
      clearVideoControllerTimers,
      commitMediaStatus,
      evaluateVideoReadiness,
      getOrCreateVideoController,
      startVideoBufferPolling,
      updateQueueItemClipMeta,
    ]
  )

  const handleVideoLoadedMetadata = useCallback(
    (id, video) => {
      if (!video) return
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : null
      if (!durationSec) return

      const ctrl = getOrCreateVideoController(id)
      if (ctrl.duration !== null && ctrl.phase !== 'idle') {
        evaluateVideoReadiness(id, video)
        return
      }

      prepareVideoClip(id, video, durationSec)
    },
    [evaluateVideoReadiness, getOrCreateVideoController, prepareVideoClip]
  )

  // Background image downloader + decode() gate (marks ready ONLY once pixels are decoded!)
  // and catches already-loaded video metadata on mount.
  useEffect(() => {
    if (!isWarming || stableSlides.length === 0) return undefined
    let active = true
    const preloadedImages = []

    stableSlides.forEach((item) => {
      const currentStatus = engineStateRef.current.readyMap[item.id]
      if (currentStatus === MEDIA_STATUS.READY) return

      if (item.type === 'image') {
        commitMediaStatus(item.id, MEDIA_STATUS.LOADING)
        const img = new Image()
        img.decoding = 'async'

        const finalizeImage = () => {
          if (!active) return
          if (!(img.complete && img.naturalWidth > 0)) {
            commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
            return
          }
          if (typeof img.decode === 'function') {
            img
              .decode()
              .catch(() => {
                // Some SVGs/GIFs reject decode() even when fully loaded
              })
              .finally(() => {
                if (!active) return
                if (img.naturalWidth > 0) {
                  commitMediaStatus(item.id, MEDIA_STATUS.READY)
                } else {
                  commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
                }
              })
          } else {
            commitMediaStatus(item.id, MEDIA_STATUS.READY)
          }
        }

        img.onload = finalizeImage
        img.onerror = () => {
          if (!active) return
          commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
        }
        img.src = normalizeAssetUrl(item.src)
        preloadedImages.push(img)

        if (img.complete && img.naturalWidth > 0) {
          finalizeImage()
        }
      } else if (item.type === 'video') {
        commitMediaStatus(item.id, MEDIA_STATUS.LOADING)
        const video = videoRefs.current[item.id]
        if (video && video.readyState >= 1) {
          handleVideoLoadedMetadata(item.id, video)
        }
      } else if (item.type === 'embed') {
        commitMediaStatus(item.id, MEDIA_STATUS.LOADING)
      }
    })

    return () => {
      active = false
      preloadedImages.forEach((img) => {
        img.onload = null
        img.onerror = null
      })
    }
  }, [
    isWarming,
    stableSlides,
    retryNonce,
    commitMediaStatus,
    handleVideoLoadedMetadata,
  ])

  // Live pre-flight check right before ANY slide transition starts: guarantees
  // the incoming media element is genuinely decoded/buffered so a blank frame
  // can NEVER slide onto screen (even after tab eviction or memory pressure).
  const verifyTargetReadyLive = useCallback(
    (item) => {
      if (!item) return false
      if (!isItemReady(engineStateRef.current, item.id)) return false

      if (item.type === 'image') {
        const imgEl = imageRefs.current[item.id]
        if (imgEl && imgEl.src && !(imgEl.complete && imgEl.naturalWidth > 0)) {
          commitMediaStatus(item.id, MEDIA_STATUS.LOADING)
          return false
        }
        return true
      }

      if (item.type === 'video') {
        const video = videoRefs.current[item.id]
        if (!video) return false
        const ctrl = getOrCreateVideoController(item.id)
        const clipStart = Number.isFinite(ctrl.clipStart)
          ? ctrl.clipStart
          : item.clipStart || 0
        const clipEnd = Number.isFinite(ctrl.clipEnd)
          ? ctrl.clipEnd
          : item.clipEnd || clipStart + SLIDE_CLIP_DURATION_SEC
        const duration = ctrl.duration || item.duration || video.duration || null

        const clipStartBuffered = isTimeBufferedAt(video.buffered, clipStart)
        // If this video already completed initial clip preparation, its clip bytes
        // are still in memory buffer, and dimensions are decoded (plus captured poster),
        // treat an in-RAM local rewind seek as ready so Back never stalls or reverts
        // the indicator dot to loading.
        const isBufferedPreparedVideo =
          ctrl.phase === 'ready' &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          clipStartBuffered

        const ready =
          isBufferedPreparedVideo ||
          isVideoClipReady({
            readyState: video.readyState,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            seeking: video.seeking,
            currentTime: video.currentTime,
            bufferedRanges: video.buffered,
            clipStart,
            clipEnd,
            duration,
            allowPlatformBufferCap: true,
          })

        if (!ready) {
          if (Number.isFinite(duration) && duration > 0) {
            prepareVideoClip(item.id, video, duration, clipStart)
          } else {
            commitMediaStatus(item.id, MEDIA_STATUS.LOADING)
          }
          return false
        }
        return true
      }

      return true
    },
    [commitMediaStatus, getOrCreateVideoController, prepareVideoClip]
  )

  const launchStage = useCallback(
    (nextStage) => {
      if (stageRef.current) return
      clearAllTimers()
      pauseAllVideos(null)
      stageRef.current = nextStage
      setStage(nextStage)
    },
    [clearAllTimers, pauseAllVideos]
  )

  const completeTransition = useCallback(
    (event) => {
      if (event) {
        if (event.propertyName !== 'transform') return
        if (event.target !== event.currentTarget) return
      }

      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current)
        transitionTimerRef.current = null
      }

      const finished = stageRef.current
      if (!finished || finished.phase !== 'animate') return

      pauseAllVideos(finished.toId)

      if (finished.direction !== 'cancel' && finished.nextEngineState) {
        activeSlideSessionRef.current = {
          key: null,
          positioned: false,
          playedMs: 0,
          resumedAt: null,
        }

        // Merge latest background readiness/metadata updates that arrived mid-animation
        const latest = engineStateRef.current
        const latestReadyMap = latest.readyMap
        const mergedNextState = {
          ...finished.nextEngineState,
          queue: latest.queue,
          readyMap: latestReadyMap,
          skippedQueue: finished.nextEngineState.skippedQueue.filter(
            (id) => latestReadyMap[id] !== MEDIA_STATUS.ERROR
          ),
          requestedTargetId:
            finished.nextEngineState.requestedTargetId &&
            latestReadyMap[finished.nextEngineState.requestedTargetId] !==
              MEDIA_STATUS.ERROR
              ? finished.nextEngineState.requestedTargetId
              : null,
          requestedBackHistoryIndex:
            finished.nextEngineState.requestedTargetId &&
            latestReadyMap[finished.nextEngineState.requestedTargetId] !==
              MEDIA_STATUS.ERROR
              ? (finished.nextEngineState.requestedBackHistoryIndex ?? null)
              : null,
        }

        engineStateRef.current = mergedNextState
        setEngineState(mergedNextState)
        slideSettledAtRef.current = Date.now()

        // Rewind the exited video back to its buffered `clipStart` (zero network fetch!)
        // so clicking Back immediately returns to the exact clip without a blank frame.
        const exitedItem = getItemById(mergedNextState, finished.fromId)
        if (exitedItem?.type === 'video') {
          const exitedVideo = videoRefs.current[exitedItem.id]
          const ctrl = videoControllersRef.current[exitedItem.id]
          if (exitedVideo && ctrl) {
            exitedVideo.preload = 'metadata'
            const targetRewind = Number.isFinite(ctrl.clipStart) ? ctrl.clipStart : 0
            if (Math.abs(exitedVideo.currentTime - targetRewind) > 0.25) {
              try {
                exitedVideo.currentTime = targetRewind
              } catch {
                // Ignore seek error
              }
            }
          }
        }

        // On cycle wrap, rotate non-active, non-top-of-history long videos to fresh clips
        // in the background (buffering only their new 4s window).
        if (finished.didWrap) {
          const rotatableIds = getRotatableVideoIdsOnWrap(mergedNextState)
          rotatableIds.forEach((vidId) => {
            const vidEl = videoRefs.current[vidId]
            const ctrl = videoControllersRef.current[vidId]
            const dur = ctrl?.duration
            if (vidEl && Number.isFinite(dur) && dur > SLIDE_CLIP_DURATION_SEC) {
              prepareVideoClip(vidId, vidEl, dur)
            }
          })
        }
      }

      stageRef.current = null
      setStage(null)
    },
    [pauseAllVideos, prepareVideoClip]
  )

  useLayoutEffect(() => {
    const stageEl = stageContainerRef.current
    if (!stageEl) return undefined

    if (stage?.phase === 'prepare') {
      void stageEl.offsetHeight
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

    return undefined
  }, [stage, completeTransition])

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

  const getActiveClipStart = useCallback((state) => {
    const currentItem = getItemById(state, state.activeId)
    if (!currentItem || currentItem.type !== 'video') return null
    const ctrl = videoControllersRef.current[currentItem.id]
    return Number.isFinite(ctrl?.clipStart)
      ? ctrl.clipStart
      : Number.isFinite(currentItem.clipStart)
        ? currentItem.clipStart
        : 0
  }, [])

  const launchTransitionTo = useCallback(
    ({ direction, fromId, toId, nextEngineState, didWrap = false, startOffsetPx = 0 }) => {
      const fromStart = startOffsetPx
        ? `translate3d(${startOffsetPx}px, 0, 0)`
        : 'translate3d(0%, 0, 0)'

      if (direction === 'next') {
        launchStage({
          direction: 'next',
          fromId,
          toId,
          fromStartTransform: fromStart,
          fromEndTransform: 'translate3d(-100%, 0, 0)',
          toStartTransform: startOffsetPx
            ? `translate3d(calc(100% + ${startOffsetPx}px), 0, 0)`
            : 'translate3d(100%, 0, 0)',
          toEndTransform: 'translate3d(0%, 0, 0)',
          nextEngineState,
          didWrap,
          phase: 'prepare',
        })
      } else {
        launchStage({
          direction: 'prev',
          fromId,
          toId,
          fromStartTransform: fromStart,
          fromEndTransform: 'translate3d(100%, 0, 0)',
          toStartTransform: startOffsetPx
            ? `translate3d(calc(-100% + ${startOffsetPx}px), 0, 0)`
            : 'translate3d(-100%, 0, 0)',
          toEndTransform: 'translate3d(0%, 0, 0)',
          nextEngineState,
          didWrap: false,
          phase: 'prepare',
        })
      }
    },
    [launchStage]
  )

  const nextSlide = useCallback(
    (startOffsetPx = 0) => {
      if (stageRef.current) return

      // Loop defensively in case a candidate fails the live DOM pre-flight check
      for (let attempt = 0; attempt < engineStateRef.current.queue.length; attempt += 1) {
        const currentState = engineStateRef.current
        if (!currentState.activeId || currentState.queue.length < 2) return

        const activeClipStart = getActiveClipStart(currentState)
        const planned = planForwardNavigation(currentState, activeClipStart)

        if (!planned.targetItem) {
          // No other media is ready yet -> stay safely on current slide and record
          // skipped/loading media so the first one to finish slides in immediately!
          if (planned.state !== currentState) {
            engineStateRef.current = planned.state
            setEngineState(planned.state)
          }
          return
        }

        if (!verifyTargetReadyLive(planned.targetItem)) {
          // Candidate dropped readiness (e.g. tab eviction) -> re-plan skipping it!
          continue
        }

        launchTransitionTo({
          direction: 'next',
          fromId: currentState.activeId,
          toId: planned.targetItem.id,
          nextEngineState: planned.state,
          didWrap: planned.didWrap,
          startOffsetPx,
        })
        return
      }
    },
    [getActiveClipStart, launchTransitionTo, verifyTargetReadyLive]
  )

  const prevSlide = useCallback(
    (startOffsetPx = 0) => {
      if (stageRef.current) return
      const currentState = engineStateRef.current
      if (!currentState.activeId) return

      const planned = planBackNavigation(currentState)

      // If the exact previously viewed media item is still re-buffering, keep the
      // current non-blank slide visible and slide Back to it immediately once ready
      // instead of skipping over it to a different earlier slide.
      if (planned.deferred) {
        if (planned.state !== currentState) {
          engineStateRef.current = planned.state
          setEngineState(planned.state)
        }
        return
      }

      if (!planned.targetItem) return

      // If returning to a previously viewed video whose old clipStart is still
      // buffered in memory, restore that exact timestamp cleanly before sliding.
      if (
        planned.targetItem.type === 'video' &&
        Number.isFinite(planned.targetEntry?.clipStart)
      ) {
        const vid = videoRefs.current[planned.targetItem.id]
        const ctrl = videoControllersRef.current[planned.targetItem.id]
        const targetStart = planned.targetEntry.clipStart
        if (
          vid &&
          ctrl &&
          Math.abs(vid.currentTime - targetStart) > 0.35 &&
          getBufferedAheadAt(vid.buffered, targetStart) >= 1.25
        ) {
          const win = computeVideoClipWindow(
            ctrl.duration || vid.duration || SLIDE_CLIP_DURATION_SEC,
            targetStart
          )
          ctrl.clipStart = win.clipStart
          ctrl.clipEnd = win.clipEnd
          seekVideoTime(vid, win.clipStart)
        }
      }

      if (!verifyTargetReadyLive(planned.targetItem)) {
        // Re-plan against the updated LOADING state so we defer Back to this exact
        // previously viewed item rather than skipping past it!
        const deferredPlan = planBackNavigation(engineStateRef.current)
        if (deferredPlan.deferred && deferredPlan.state !== engineStateRef.current) {
          engineStateRef.current = deferredPlan.state
          setEngineState(deferredPlan.state)
        }
        return
      }

      launchTransitionTo({
        direction: 'prev',
        fromId: currentState.activeId,
        toId: planned.targetItem.id,
        nextEngineState: planned.state,
        didWrap: false,
        startOffsetPx,
      })
    },
    [launchTransitionTo, verifyTargetReadyLive]
  )

  const goToSlide = useCallback(
    (targetIndex) => {
      if (stageRef.current) return
      const currentState = engineStateRef.current
      if (!currentState.activeId) return

      const activeClipStart = getActiveClipStart(currentState)
      const planned = planJumpToIndex(currentState, targetIndex, activeClipStart)

      if (planned.deferred) {
        // Target is still downloading -> keep current non-blank media visible and
        // slide to target immediately when its download/clip buffer completes.
        if (planned.state !== currentState) {
          engineStateRef.current = planned.state
          setEngineState(planned.state)
        }
        return
      }

      if (!planned.targetItem) return
      if (!verifyTargetReadyLive(planned.targetItem)) {
        const retryPlan = planJumpToIndex(
          engineStateRef.current,
          targetIndex,
          activeClipStart
        )
        if (retryPlan.deferred && retryPlan.state !== engineStateRef.current) {
          engineStateRef.current = retryPlan.state
          setEngineState(retryPlan.state)
        }
        return
      }

      launchTransitionTo({
        direction: planned.direction,
        fromId: currentState.activeId,
        toId: planned.targetItem.id,
        nextEngineState: planned.state,
        didWrap: false,
        startOffsetPx: 0,
      })
    },
    [getActiveClipStart, launchTransitionTo, verifyTargetReadyLive]
  )

  const slideImmediatelyTo = useCallback(
    (targetId) => {
      if (stageRef.current || isDraggingRef.current) return false
      const currentState = engineStateRef.current
      const targetItem = getItemById(currentState, targetId)
      if (!targetItem || targetItem.id === currentState.activeId) return false
      if (!verifyTargetReadyLive(targetItem)) return false

      const activeClipStart = getActiveClipStart(currentState)
      const planned = planImmediateJump(currentState, targetId, activeClipStart)
      if (!planned.targetItem) return false

      launchTransitionTo({
        direction: planned.direction || 'next',
        fromId: currentState.activeId,
        toId: planned.targetItem.id,
        nextEngineState: planned.state,
        didWrap: false,
        startOffsetPx: 0,
      })
      return true
    },
    [getActiveClipStart, launchTransitionTo, verifyTargetReadyLive]
  )

  // Reactive immediate-slide trigger: whenever a skipped (or clicked-while-loading)
  // media item finishes downloading in the background, immediately slide to it as
  // soon as no transition/drag/hover/focus is blocking.
  const immediatePendingTargetId = getImmediatePendingReadyTarget(engineState)
  const isUserRequestedPending = Boolean(
    immediatePendingTargetId &&
      engineState.requestedTargetId === immediatePendingTargetId
  )
  const isStageActive = Boolean(stage)

  useEffect(() => {
    if (
      !immediatePendingTargetId ||
      isStageActive ||
      isDragging ||
      (!isUserRequestedPending && (isHovered || isFocused))
    ) {
      return undefined
    }
    const rafId = requestAnimationFrame(() => {
      if (
        !stageRef.current &&
        !isDraggingRef.current &&
        (isUserRequestedPending ||
          (!isHoveredRef.current && !isFocusedRef.current))
      ) {
        slideImmediatelyTo(immediatePendingTargetId)
      }
    })
    return () => cancelAnimationFrame(rafId)
  }, [
    immediatePendingTargetId,
    isUserRequestedPending,
    isStageActive,
    isDragging,
    isHovered,
    isFocused,
    slideImmediatelyTo,
  ])

  const activeItem = getItemById(engineState, engineState.activeId)
  const activeMediaId = activeItem?.id || null
  const activeMediaType = activeItem?.type || null
  const activeMediaSrc = activeItem?.src || null
  const activeMediaDuration = activeItem?.duration
  const activeMediaClipStart = activeItem?.clipStart ?? 0
  const activeMediaMaxDuration = activeItem?.maxDurationMs

  // Active slide auto-advance & clip playback controller
  useEffect(() => {
    if (
      isStageActive ||
      isDragging ||
      !activeMediaId ||
      engineState.queue.length < 2
    ) {
      return undefined
    }

    clearAutoPlayTimer()

    if (activeMediaType === 'image' || activeMediaType === 'embed') {
      if (isHovered || isFocused || activeMediaType === 'embed') {
        return undefined
      }
      const elapsed = Date.now() - slideSettledAtRef.current
      const remaining = SLIDE_IMAGE_DURATION_MS - elapsed
      const delay = Math.max(SLIDE_MIN_DWELL_MS, remaining)
      autoPlayTimerRef.current = setTimeout(() => {
        nextSlide(0)
      }, delay)

      return () => {
        clearAutoPlayTimer()
      }
    }

    if (activeMediaType === 'video') {
      const video = videoRefs.current[activeMediaId]
      if (!video) {
        autoPlayTimerRef.current = setTimeout(() => {
          nextSlide(0)
        }, SLIDE_CLIP_DURATION_MS)
        return () => clearAutoPlayTimer()
      }

      const ctrl = getOrCreateVideoController(activeMediaId)
      const effectiveDurationSec =
        Number.isFinite(ctrl.duration) && ctrl.duration > 0
          ? ctrl.duration
          : Number.isFinite(activeMediaDuration) && activeMediaDuration > 0
            ? activeMediaDuration
            : Number.isFinite(video.duration) && video.duration > 0
              ? video.duration
              : null

      const chosenStart = Number.isFinite(ctrl.clipStart)
        ? ctrl.clipStart
        : activeMediaClipStart
      const win = computeVideoClipWindow(effectiveDurationSec, chosenStart)
      const clipStartSec = win.clipStart
      const clipEndSec = win.isLongVideo ? win.clipEnd : null

      const sessionKey = `${activeMediaId}:${clipStartSec}:${slideSettledAtRef.current}`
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
        try {
          video.pause()
        } catch {
          // Ignore pause error
        }
        return undefined
      }

      // Keep preload locked to metadata while playing so ONLY the played clip is fetched.
      video.preload = 'metadata'
      video.muted = true
      video.defaultMuted = true
      video.playsInline = true

      const sessionSnapshot = activeSlideSessionRef.current
      if (!sessionSnapshot.positioned) {
        sessionSnapshot.positioned = true
        if (Math.abs(video.currentTime - clipStartSec) > 0.35) {
          try {
            video.currentTime = clipStartSec
          } catch {
            // Already positioned when prepared
          }
        }
      }

      const totalTargetMs = win.isLongVideo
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
        try {
          video.pause()
        } catch {
          // Ignore pause error
        }
        nextSlide(0)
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
        if (win.isLongVideo) {
          if (safetyTimer) {
            clearTimeout(safetyTimer)
            safetyTimer = null
          }
          scheduleExactRemainingClip()
        }
      }

      const onWaiting = () => {
        if (win.isLongVideo && clipTimer) {
          clearTimeout(clipTimer)
          clipTimer = null
          const elapsed = Date.now() - slideSettledAtRef.current
          armSafetyFallback(
            Math.max(1500, SLIDE_CLIP_DURATION_MS + 2500 - elapsed)
          )
        }
      }

      video.addEventListener('playing', onPlaying)
      video.addEventListener('waiting', onWaiting)

      const remainingFallbackMs = win.isLongVideo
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
              win.isLongVideo &&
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

    return undefined
  }, [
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
    engineState.queue.length,
    nextSlide,
    clearAutoPlayTimer,
    getOrCreateVideoController,
  ])

  useEffect(() => {
    return () => {
      clearAllTimers()
      clearAllVideoControllerTimers()
      pauseAllVideos(null)
    }
  }, [clearAllTimers, clearAllVideoControllerTimers, pauseAllVideos])

  const nextDragPreview = peekNextReadyItem(engineState)
  const prevHistoryAny = peekPreviousViewedEntry(engineState, {
    requireReady: false,
  })
  const prevHistoryReady = peekPreviousViewedEntry(engineState, {
    requireReady: true,
  })
  const prevDragPreview = prevHistoryReady
    ? getItemById(engineState, prevHistoryReady.entry.id)
    : null
  const canGoBack = Boolean(prevHistoryAny)
  const canDragBack = Boolean(prevDragPreview)
  const canGoNext = Boolean(nextDragPreview)

  const handlePointerDown = (event) => {
    if (stageRef.current || !engineStateRef.current.activeId) return
    if (!canGoNext && !canDragBack) return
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
      // Ignore pointer capture errors
    }
  }

  const handlePointerMove = (event) => {
    if (!isDraggingRef.current) return
    let diff = event.clientX - pointerStartRef.current
    // Never allow dragging into a direction with no ready/previous media
    if (diff > 0 && !canDragBack) diff = 0
    if (diff < 0 && !canGoNext) diff = 0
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
      // Ignore pointer release errors
    }

    let finalOffset =
      Number.isFinite(event.clientX) && pointerStartRef.current
        ? event.clientX - pointerStartRef.current
        : dragOffsetRef.current
    if (finalOffset > 0 && !canDragBack) finalOffset = 0
    if (finalOffset < 0 && !canGoNext) finalOffset = 0

    dragOffsetRef.current = 0
    setDragOffset(0)

    if (finalOffset < -DRAG_THRESHOLD_PX && canGoNext) {
      nextSlide(finalOffset)
      return
    }
    if (finalOffset > DRAG_THRESHOLD_PX && canDragBack) {
      prevSlide(finalOffset)
      return
    }

    // Snap cleanly back to active slide if dragged slightly without crossing threshold
    const currentId = engineStateRef.current.activeId
    if (finalOffset !== 0 && currentId) {
      if (finalOffset < 0 && nextDragPreview && nextDragPreview.id !== currentId) {
        launchStage({
          direction: 'cancel',
          fromId: currentId,
          toId: nextDragPreview.id,
          fromStartTransform: `translate3d(${finalOffset}px, 0, 0)`,
          fromEndTransform: 'translate3d(0%, 0, 0)',
          toStartTransform: `translate3d(calc(100% + ${finalOffset}px), 0, 0)`,
          toEndTransform: 'translate3d(100%, 0, 0)',
          nextEngineState: null,
          didWrap: false,
          phase: 'prepare',
        })
      } else if (
        finalOffset > 0 &&
        prevDragPreview &&
        prevDragPreview.id !== currentId
      ) {
        launchStage({
          direction: 'cancel',
          fromId: currentId,
          toId: prevDragPreview.id,
          fromStartTransform: `translate3d(${finalOffset}px, 0, 0)`,
          fromEndTransform: 'translate3d(0%, 0, 0)',
          toStartTransform: `translate3d(calc(-100% + ${finalOffset}px), 0, 0)`,
          toEndTransform: 'translate3d(-100%, 0, 0)',
          nextEngineState: null,
          didWrap: false,
          phase: 'prepare',
        })
      }
    }
  }

  const handleRetryAll = () => {
    clearAllVideoControllerTimers()
    videoControllersRef.current = {}
    const fresh = createCarouselEngineState(engineState.queue)
    engineStateRef.current = fresh
    setEngineState(fresh)
    setRetryNonce((n) => n + 1)
  }

  if (stableSlides.length === 0) {
    return null
  }

  const isAnimating = Boolean(stage)
  const displayId =
    stage && stage.direction !== 'cancel' ? stage.toId : engineState.activeId
  const displayIndex = displayId ? getIndexById(engineState, displayId) : -1
  const displayTotal = engineState.queue.length
  const allMediaFailed =
    isWarming &&
    !activeItem &&
    engineState.queue.length > 0 &&
    engineState.queue.every(
      (item) => engineState.readyMap[item.id] === MEDIA_STATUS.ERROR
    )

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
        <div ref={stageContainerRef} className="training-media-stage">
          <div className="training-stage-curtain" aria-hidden="true" />

          {stableSlides.map((item) => {
            const queueItem = getItemById(engineState, item.id) || item
            const isIdleActive =
              !stage && !isDragging && activeItem && item.id === activeItem.id

            let slideRole = 'parked'
            let transform = 'translate3d(0%, 0, 0)'
            let animateTransform = false
            let listenTransitionEnd = false

            if (stage) {
              if (item.id === stage.fromId) {
                slideRole = 'from'
                transform =
                  stage.phase === 'prepare'
                    ? stage.fromStartTransform
                    : stage.fromEndTransform
                animateTransform = stage.phase === 'animate'
              } else if (item.id === stage.toId) {
                slideRole = 'to'
                transform =
                  stage.phase === 'prepare'
                    ? stage.toStartTransform
                    : stage.toEndTransform
                animateTransform = stage.phase === 'animate'
                listenTransitionEnd = stage.phase === 'animate'
              }
            } else if (isDragging && activeItem) {
              if (item.id === activeItem.id) {
                slideRole = 'from'
                transform = `translate3d(${dragOffset}px, 0, 0)`
              } else if (
                dragOffset > 0 &&
                prevDragPreview &&
                item.id === prevDragPreview.id
              ) {
                slideRole = 'to'
                transform = `translate3d(calc(-100% + ${dragOffset}px), 0, 0)`
              } else if (
                dragOffset < 0 &&
                nextDragPreview &&
                item.id === nextDragPreview.id
              ) {
                slideRole = 'to'
                transform = `translate3d(calc(100% + ${dragOffset}px), 0, 0)`
              }
            } else if (isIdleActive) {
              slideRole = 'active'
              transform = 'translate3d(0%, 0, 0)'
            }

            const isVisibleLayer = slideRole !== 'parked'
            const slideClassName = [
              'training-media-slide',
              `is-${slideRole}`,
              animateTransform ? 'is-animating' : 'is-instant',
            ].join(' ')

            return (
              <div
                key={item.id}
                className={slideClassName}
                style={{ transform }}
                aria-hidden={!isVisibleLayer || undefined}
                onTransitionEnd={listenTransitionEnd ? completeTransition : undefined}
              >
                {item.type === 'embed' && item.embedSrc ? (
                  isWarming ? (
                    <iframe
                      src={item.embedSrc}
                      title={item.alt || 'Training showcase media'}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="training-embed-frame"
                      onLoad={() =>
                        commitMediaStatus(item.id, MEDIA_STATUS.READY)
                      }
                      onError={() =>
                        commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
                      }
                    />
                  ) : null
                ) : item.type === 'image' ? (
                  isWarming ? (
                    engineState.readyMap[item.id] === MEDIA_STATUS.ERROR ? (
                      <div
                        className="training-slide-fallback"
                        role="img"
                        aria-label={item.alt || 'Training showcase visual'}
                      >
                        <span>{item.alt || 'Training showcase'}</span>
                      </div>
                    ) : (
                      <img
                        ref={(el) => {
                          if (el) {
                            imageRefs.current[item.id] = el
                          } else {
                            delete imageRefs.current[item.id]
                          }
                        }}
                        src={normalizeAssetUrl(item.src)}
                        alt={item.alt}
                        draggable="false"
                        loading="eager"
                        decoding="async"
                        onError={() => {
                          commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
                        }}
                      />
                    )
                  ) : null
                ) : (
                  <div className="training-video-container">
                    {isWarming ? (
                      <video
                        ref={(el) => {
                          if (el) {
                            videoRefs.current[item.id] = el
                          } else {
                            delete videoRefs.current[item.id]
                          }
                        }}
                        src={normalizeAssetUrl(item.src)}
                        poster={
                          posterById[item.id] ||
                          normalizeAssetUrl(item.poster) ||
                          undefined
                        }
                        muted
                        playsInline
                        preload="metadata"
                        controls={false}
                        disablePictureInPicture
                        disableRemotePlayback
                        onLoadedMetadata={(e) => {
                          handleVideoLoadedMetadata(item.id, e.currentTarget)
                        }}
                        onSeeked={(e) => {
                          const ctrl = getOrCreateVideoController(item.id)
                          ctrl.seekedAt = Date.now()
                          ctrl.lastProgressAt = Date.now()
                          if (ctrl.phase === 'seeking') {
                            ctrl.phase = 'buffering'
                          }
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onLoadedData={(e) => {
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onCanPlay={(e) => {
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onCanPlayThrough={(e) => {
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onProgress={(e) => {
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onSuspend={(e) => {
                          const ctrl = getOrCreateVideoController(item.id)
                          ctrl.suspendedAt = Date.now()
                          evaluateVideoReadiness(item.id, e.currentTarget)
                        }}
                        onTimeUpdate={(e) => {
                          if (
                            !isIdleActive ||
                            isHovered ||
                            isFocused ||
                            stageRef.current
                          ) {
                            return
                          }
                          const video = e.currentTarget
                          const ctrl = videoControllersRef.current[item.id]
                          const vidDuration =
                            Number.isFinite(ctrl?.duration) && ctrl.duration > 0
                              ? ctrl.duration
                              : Number.isFinite(queueItem.duration) &&
                                  queueItem.duration > 0
                                ? queueItem.duration
                                : Number.isFinite(video.duration) &&
                                    video.duration > 0
                                  ? video.duration
                                  : null
                          if (!vidDuration || vidDuration <= SLIDE_CLIP_DURATION_SEC) {
                            return
                          }
                          const clipStart = Number.isFinite(ctrl?.clipStart)
                            ? ctrl.clipStart
                            : queueItem.clipStart || 0
                          const clipEnd = Math.min(
                            vidDuration,
                            clipStart + SLIDE_CLIP_DURATION_SEC
                          )
                          if (video.currentTime >= clipEnd) {
                            video.pause()
                            if (
                              Date.now() - slideSettledAtRef.current >=
                              SLIDE_MIN_DWELL_MS
                            ) {
                              nextSlide(0)
                            }
                          }
                        }}
                        onEnded={() => {
                          if (!isIdleActive) return
                          const elapsed = Date.now() - slideSettledAtRef.current
                          if (elapsed >= SLIDE_MIN_DWELL_MS) {
                            nextSlide(0)
                          } else {
                            clearAutoPlayTimer()
                            autoPlayTimerRef.current = setTimeout(() => {
                              nextSlide(0)
                            }, Math.max(0, SLIDE_MIN_DWELL_MS - elapsed))
                          }
                        }}
                        onError={() => {
                          const ctrl = getOrCreateVideoController(item.id)
                          clearVideoControllerTimers(ctrl)
                          ctrl.phase = 'error'
                          commitMediaStatus(item.id, MEDIA_STATUS.ERROR)
                          if (isIdleActive) {
                            clearAutoPlayTimer()
                            autoPlayTimerRef.current = setTimeout(() => {
                              nextSlide(0)
                            }, 150)
                          }
                        }}
                        className="training-video-element"
                        aria-label={item.alt}
                      />
                    ) : null}
                  </div>
                )}
              </div>
            )
          })}

          {!activeItem && (
            <div
              className={`training-media-placeholder${allMediaFailed ? ' is-error' : ''}`}
              role="status"
              aria-live="polite"
            >
              <div className="training-media-placeholder-inner">
                {allMediaFailed ? (
                  <>
                    <span className="training-media-placeholder-title">
                      Media temporarily unavailable
                    </span>
                    <button
                      type="button"
                      className="secondary-button training-media-retry-btn"
                      onClick={handleRetryAll}
                    >
                      Retry media
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      className="training-media-placeholder-dot"
                      aria-hidden="true"
                    />
                    <span className="training-media-placeholder-title">
                      Preparing showcase media…
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {displayIndex >= 0 && (
          <div className="training-media-overlay">
            <span>{String(displayIndex + 1).padStart(2, '0')}</span>
            <span>{String(displayTotal).padStart(2, '0')}</span>
          </div>
        )}
      </div>

      {engineState.queue.length > 1 && (
        <div className="training-controls">
          <button
            type="button"
            className="training-control-button"
            onClick={() => prevSlide(0)}
            disabled={isAnimating || !canGoBack}
            aria-label="Previous viewed training media"
            title={
              canGoBack
                ? 'Go back to previously viewed media'
                : 'No previously viewed media yet'
            }
          >
            ←
          </button>

          <div className="training-indicators">
            {engineState.queue.map((media, index) => {
              const isActive = index === displayIndex
              const status = engineState.readyMap[media.id]
              const isLoading =
                status !== MEDIA_STATUS.READY && status !== MEDIA_STATUS.ERROR
              const isError = status === MEDIA_STATUS.ERROR
              return (
                <button
                  key={media.id}
                  type="button"
                  className={`training-indicator${isActive ? ' active' : ''}${isLoading ? ' is-loading' : ''}`}
                  onClick={() => goToSlide(index)}
                  disabled={isAnimating || !activeItem || isError}
                  aria-label={
                    isLoading
                      ? `Download and view training media ${index + 1}`
                      : `View training media ${index + 1}`
                  }
                  aria-current={isActive ? 'true' : undefined}
                />
              )
            })}
          </div>

          <button
            type="button"
            className="training-control-button"
            onClick={() => nextSlide(0)}
            disabled={isAnimating || !canGoNext}
            aria-label="Next training media"
            title={
              canGoNext ? 'Next ready media' : 'Preparing next media in background'
            }
          >
            →
          </button>
        </div>
      )}
    </div>
  )
}
