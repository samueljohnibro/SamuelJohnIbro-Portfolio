import fs from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TrainingCarousel } from '../src/components/TrainingCarousel.jsx'
import {
  MEDIA_STATUS,
  computeVideoClipWindow,
  createCarouselEngineState,
  getBufferedAheadAt,
  getImmediatePendingReadyTarget,
  getRotatableVideoIdsOnWrap,
  isVideoClipReady,
  peekNextReadyItem,
  peekPreviousViewedEntry,
  planBackNavigation,
  planForwardNavigation,
  planImmediateJump,
  planJumpToIndex,
  updateMediaStatus,
} from '../src/utils/trainingCarouselEngine.js'
import worker, { parseByteRange } from '../worker/index.js'
import { createD1TestDb } from './helpers/d1SqliteShim.js'

const SAMPLE_MEDIA = [
  { id: 'img-a', type: 'image', src: '/assets/Cloud Computing Training 1.png', alt: 'Slide A', visible: true },
  { id: 'vid-b', type: 'video', src: '/assets/Cloud Computing Training 4.mp4', alt: 'Video B', visible: true },
  { id: 'img-c', type: 'image', src: '/assets/Cloud Computing Training 2.png', alt: 'Slide C', visible: true },
  { id: 'vid-d', type: 'video', src: '/assets/Cloud Computing Training 3.mp4', alt: 'Video D', visible: true },
  { id: 'img-e', type: 'image', src: '/assets/Cloud Computing Training 5.png', alt: 'Slide E', visible: true },
]

describe('TrainingCarousel readiness, skip-and-resume, and non-blank engine', () => {
  it('starts with no active blank slide and activates whichever media downloads first', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    expect(state.activeId).toBeNull()
    expect(peekPreviousViewedEntry(state)).toBeNull()

    // Mark items loading
    for (const item of SAMPLE_MEDIA) {
      state = updateMediaStatus(state, item.id, MEDIA_STATUS.LOADING).state
    }
    expect(state.activeId).toBeNull()

    // Smallest image (img-e) finishes first -> becomes active immediately
    const firstReady = updateMediaStatus(state, 'img-e', MEDIA_STATUS.READY)
    expect(firstReady.action).toBe('activate_initial')
    expect(firstReady.targetId).toBe('img-e')
    expect(firstReady.state.activeId).toBe('img-e')
    expect(firstReady.state.history).toEqual([])
  })

  it('skips unready media to the next ready media, keeps downloading in background, and slides immediately when ready', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    state = updateMediaStatus(state, 'img-a', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-c', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-d', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-e', MEDIA_STATUS.READY).state

    expect(state.activeId).toBe('img-a')
    // Next drag/advance preview must skip unready vid-b and point to ready img-c
    expect(peekNextReadyItem(state)?.id).toBe('img-c')

    // Advance from img-a: vid-b is not ready -> skips vid-b and lands on img-c
    const fwd1 = planForwardNavigation(state)
    expect(fwd1.targetItem?.id).toBe('img-c')
    expect(fwd1.skippedIds).toEqual(['vid-b'])
    state = fwd1.state
    expect(state.activeId).toBe('img-c')
    expect(state.skippedQueue).toEqual(['vid-b'])
    expect(state.pendingImmediateEligible).toBe(true)

    // While viewing img-c, vid-b finishes buffering its clip -> MUST trigger immediate slide!
    const vidReady = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY)
    expect(vidReady.action).toBe('slide_immediate')
    expect(vidReady.targetId).toBe('vid-b')
    state = vidReady.state
    expect(getImmediatePendingReadyTarget(state)).toBe('vid-b')

    const jump = planImmediateJump(state, 'vid-b')
    expect(jump.targetItem?.id).toBe('vid-b')
    expect(jump.direction).toBe('next')
    state = jump.state
    expect(state.activeId).toBe('vid-b')
    expect(state.skippedQueue).toEqual([])
    expect(state.history.map((h) => h.id)).toEqual(['img-a', 'img-c'])
  })

  it('stays safely on the current media when no other media is ready yet, then slides immediately once any downloading item finishes', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    state = updateMediaStatus(state, 'img-a', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-c', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'vid-d', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-e', MEDIA_STATUS.LOADING).state

    // Attempting to advance with no other ready item must NOT produce a blank slide
    const stalled = planForwardNavigation(state)
    expect(stalled.targetItem).toBeNull()
    expect(stalled.state.activeId).toBe('img-a')
    expect(stalled.state.skippedQueue).toEqual(['vid-b', 'img-c', 'vid-d', 'img-e'])
    expect(stalled.state.pendingImmediateEligible).toBe(true)
    state = stalled.state

    // As soon as img-c finishes downloading -> slides immediately to img-c!
    const readyC = updateMediaStatus(state, 'img-c', MEDIA_STATUS.READY)
    expect(readyC.action).toBe('slide_immediate')
    expect(readyC.targetId).toBe('img-c')
    state = planImmediateJump(readyC.state, 'img-c').state
    expect(state.activeId).toBe('img-c')

    // While img-c just arrived, if vid-b finishes 200ms later, it queues next without cutting off img-c
    const readyB = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY)
    expect(readyB.action).toBe('none')
    state = readyB.state

    // When img-c finishes its dwell, vid-b is picked immediately next
    const nextAfterC = planForwardNavigation(state)
    expect(nextAfterC.targetItem?.id).toBe('vid-b')
  })

  it('never slides to blank when clicking an unready indicator dot and jumps immediately once downloaded', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    state = updateMediaStatus(state, 'img-a', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-c', MEDIA_STATUS.READY).state

    // Click dot index 1 (vid-b, still loading)
    const deferred = planJumpToIndex(state, 1)
    expect(deferred.deferred).toBe(true)
    expect(deferred.targetItem).toBeNull()
    expect(deferred.state.activeId).toBe('img-a')
    expect(deferred.state.requestedTargetId).toBe('vid-b')
    state = deferred.state

    // As soon as vid-b finishes buffering -> slides immediately to vid-b!
    const readyB = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY)
    expect(readyB.action).toBe('slide_immediate')
    expect(readyB.targetId).toBe('vid-b')
    state = planImmediateJump(readyB.state, 'vid-b').state
    expect(state.activeId).toBe('vid-b')
  })

  it('always navigates Back to the actual previously viewed media file (including after skips, dot jumps, and cycle wraps) instead of a random file', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    state = updateMediaStatus(state, 'img-a', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.LOADING).state
    state = updateMediaStatus(state, 'img-c', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-d', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'img-e', MEDIA_STATUS.READY).state

    // View sequence: img-a -> (skip vid-b) -> img-c -> (vid-b arrives) -> vid-b -> (dot jump) -> img-e -> (wrap forward) -> img-a
    state = planForwardNavigation(state).state // img-a -> img-c
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY).state
    state = planImmediateJump(state, 'vid-b').state // img-c -> vid-b
    state = planJumpToIndex(state, 4, 16.5).state // vid-b (at 16.5s) -> img-e
    const wrapStep = planForwardNavigation(state) // img-e -> img-a (wrap to index 0!)
    expect(wrapStep.didWrap).toBe(true)
    expect(wrapStep.targetItem?.id).toBe('img-a')
    state = wrapStep.state

    // Even at index 0 after wrapping, clicking Back MUST step strictly through:
    // img-e -> vid-b (preserving clipStart 16.5s) -> img-c -> img-a -> disabled (null, NEVER random!)
    const back1 = planBackNavigation(state)
    expect(back1.direction).toBe('prev')
    expect(back1.targetItem?.id).toBe('img-e')
    state = back1.state

    const back2 = planBackNavigation(state)
    expect(back2.targetItem?.id).toBe('vid-b')
    expect(back2.targetEntry?.clipStart).toBe(16.5)
    state = back2.state

    const back3 = planBackNavigation(state)
    expect(back3.targetItem?.id).toBe('img-c')
    state = back3.state

    const back4 = planBackNavigation(state)
    expect(back4.targetItem?.id).toBe('img-a')
    state = back4.state

    // History exhausted -> Back does nothing (never picks a random file!)
    const backAtOrigin = planBackNavigation(state)
    expect(backAtOrigin.targetItem).toBeNull()
    expect(backAtOrigin.state.activeId).toBe('img-a')
    expect(peekPreviousViewedEntry(state)).toBeNull()
  })

  it('defers Back instead of skipping when the exact previously viewed video is temporarily re-buffering, then slides Back immediately once ready', () => {
    let state = createCarouselEngineState(SAMPLE_MEDIA)
    state = updateMediaStatus(state, 'img-a', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY).state
    state = updateMediaStatus(state, 'img-c', MEDIA_STATUS.READY).state

    // View sequence: img-a -> vid-b -> img-c
    state = planForwardNavigation(state).state // vid-b
    state = planForwardNavigation(state, 16.5).state // img-c; history = [img-a, vid-b]

    // Simulate browser evicting vid-b buffer briefly
    state = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.LOADING).state

    // Clicking Back MUST NOT skip vid-b to jump to img-a; it defers cleanly
    const deferredBack = planBackNavigation(state)
    expect(deferredBack.deferred).toBe(true)
    expect(deferredBack.targetItem).toBeNull()
    expect(deferredBack.state.activeId).toBe('img-c')
    expect(deferredBack.state.requestedTargetId).toBe('vid-b')
    state = deferredBack.state

    // The instant vid-b finishes re-buffering, it slides BACK ('prev') to vid-b!
    const readyBack = updateMediaStatus(state, 'vid-b', MEDIA_STATUS.READY)
    expect(readyBack.action).toBe('slide_immediate')
    expect(readyBack.targetId).toBe('vid-b')
    const jumpBack = planImmediateJump(readyBack.state, 'vid-b')
    expect(jumpBack.direction).toBe('prev')
    expect(jumpBack.targetItem?.id).toBe('vid-b')
    expect(jumpBack.state.activeId).toBe('vid-b')
    expect(jumpBack.state.history.map((h) => h.id)).toEqual(['img-a'])
  })

  it('protects active and recently viewed Back-history videos from rotating on wrap so Back stays instant', () => {
    let state = createCarouselEngineState([
      { id: 'img-a', type: 'image', src: '/assets/Cloud Computing Training 1.png', visible: true },
      { id: 'vid-b', type: 'video', src: '/assets/Cloud Computing Training 4.mp4', duration: 40.3, visible: true },
      { id: 'img-c', type: 'image', src: '/assets/Cloud Computing Training 2.png', visible: true },
      { id: 'img-e', type: 'image', src: '/assets/Cloud Computing Training 5.png', visible: true },
      { id: 'img-f', type: 'image', src: '/assets/training slides 1.png', visible: true },
      { id: 'vid-d', type: 'video', src: '/assets/Cloud Computing Training 3.mp4', duration: 7.0, visible: true },
    ])
    for (const item of state.queue) {
      state = updateMediaStatus(state, item.id, MEDIA_STATUS.READY).state
    }

    // Move across all 6 items and wrap back to img-a:
    // history = [img-a, vid-b, img-c, img-e, img-f, vid-d]
    // Last 4 in history are [img-c, img-e, img-f, vid-d], so vid-d is protected while vid-b (5 steps back) can rotate
    state = planForwardNavigation(state).state // vid-b
    state = planForwardNavigation(state).state // img-c
    state = planForwardNavigation(state).state // img-e
    state = planForwardNavigation(state).state // img-f
    state = planForwardNavigation(state).state // vid-d
    state = planForwardNavigation(state).state // img-a (wrap)

    expect(getRotatableVideoIdsOnWrap(state)).toEqual(['vid-b'])
  })
})

describe('Partial video clip buffering checks (no full-video download required, never blank)', () => {
  it('computes buffered coverage at clipStart and accepts partial clip buffers for long videos', () => {
    const win = computeVideoClipWindow(40.34, 16.5)
    expect(win).toEqual({
      isLongVideo: true,
      clipStart: 16.5,
      clipEnd: 20.5,
      clipLength: 4,
    })

    // Only [16.25, 20.6] is downloaded (out of 40.34s!) — NOT the full video!
    const partialRanges = [[16.25, 20.6]]
    expect(getBufferedAheadAt(partialRanges, 16.5)).toBeCloseTo(4.1, 2)

    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: partialRanges,
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
      })
    ).toBe(true)

    // Reject if seeking, blank dimensions, wrong timestamp, or clip window not yet buffered
    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: true,
        currentTime: 16.5,
        bufferedRanges: partialRanges,
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
      })
    ).toBe(false)

    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 0,
        videoHeight: 0,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: partialRanges,
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
      })
    ).toBe(false)

    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 0,
        bufferedRanges: [[0, 6]],
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
      })
    ).toBe(false)

    // Reject readyState === 2 with only partial buffer when browser has not suspended yet
    expect(
      isVideoClipReady({
        readyState: 2,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: [[16.25, 17.5]], // Only 1s buffered at HAVE_CURRENT_DATA
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
        allowPlatformBufferCap: false,
      })
    ).toBe(false)

    // Reject if clipStart itself has zero buffered bytes (would show blank screen)
    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: [[0, 4]], // Wrong portion buffered, NOT clipStart 16.5s
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
        allowPlatformBufferCap: true,
      })
    ).toBe(false)

    // Accept HAVE_FUTURE_DATA (3) once the browser decoded clipStart + partial clip bytes
    // (e.g. Chromium stopping at a 2 MB metadata boundary without downloading the full 40s file)
    expect(
      isVideoClipReady({
        readyState: 3,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: [[16.25, 17.6]],
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
        allowPlatformBufferCap: false,
      })
    ).toBe(true)

    // Platform paused-preload cap fallback accepts decoded HAVE_CURRENT_DATA + buffered clipStart
    expect(
      isVideoClipReady({
        readyState: 2,
        videoWidth: 1280,
        videoHeight: 720,
        seeking: false,
        currentTime: 16.5,
        bufferedRanges: [[16.25, 17.4]],
        clipStart: 16.5,
        clipEnd: 20.5,
        duration: 40.34,
        allowPlatformBufferCap: true,
      })
    ).toBe(true)
  })

  it('caps open-ended HTTP Range requests on D1-served videos so browsers only download partial windows', async () => {
    const totalBytes = 3 * 1024 * 1024 // 3 MB
    const capped = parseByteRange('bytes=0-', totalBytes, 1024 * 1024)
    expect(capped).toEqual({ invalid: false, start: 0, end: 1024 * 1024 - 1 })

    const seekCapped = parseByteRange('bytes=1500000-', totalBytes, 1024 * 1024)
    expect(seekCapped).toEqual({
      invalid: false,
      start: 1500000,
      end: 1500000 + 1024 * 1024 - 1,
    })

    // Explicit ranges (like Safari's initial bytes=0-1 probe) are never modified
    const explicitProbe = parseByteRange('bytes=0-1', totalBytes, 1024 * 1024)
    expect(explicitProbe).toEqual({ invalid: false, start: 0, end: 1 })

    // Non-video (no cap) retains full open-ended range
    const uncapped = parseByteRange('bytes=0-', totalBytes, null)
    expect(uncapped).toEqual({ invalid: false, start: 0, end: totalBytes - 1 })

    // End-to-end check on worker /api/media/:id with a 1.5 MB video in D1
    const db = createD1TestDb()
    const env = { DB: db }
    const mediaId = 'vid-partial-test'
    const chunkSize = 256 * 1024
    const chunkCount = 6 // 1.5 MB total
    const fileSize = chunkSize * chunkCount

    // Bootstrap schema via a quick API call
    await worker.fetch(new Request('https://example.test/api/portfolio'), env)

    await db
      .prepare(
        `INSERT INTO media_files (id, filename, mime_type, byte_size, chunk_count, chunk_size, status, visibility, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ready', 'public', ?)`
      )
      .bind(
        mediaId,
        'clip.mp4',
        'video/mp4',
        fileSize,
        chunkCount,
        chunkSize,
        new Date().toISOString()
      )
      .run()

    for (let i = 0; i < chunkCount; i += 1) {
      const chunk = new Uint8Array(chunkSize)
      chunk.fill(i + 1)
      await db
        .prepare(
          'INSERT INTO media_chunks (media_id, chunk_index, data) VALUES (?, ?, ?)'
        )
        .bind(mediaId, i, chunk)
        .run()
    }

    const res = await worker.fetch(
      new Request(`https://example.test/media/${mediaId}/clip.mp4`, {
        headers: { Range: 'bytes=0-' },
      }),
      env
    )
    expect(res.status).toBe(206)
    expect(res.headers.get('Accept-Ranges')).toBe('bytes')
    expect(res.headers.get('Content-Range')).toBe(
      `bytes 0-${1024 * 1024 - 1}/${fileSize}`
    )
    expect(res.headers.get('Content-Length')).toBe(String(1024 * 1024))
    const body = new Uint8Array(await res.arrayBuffer())
    expect(body.byteLength).toBe(1024 * 1024)
  })
})

describe('TrainingCarousel SSR safety & source guardrails', () => {
  it('renders deterministically in SSR with a non-blank loading shell and no unready media flashes', () => {
    const html = renderToString(
      createElement(TrainingCarousel, { mediaItems: SAMPLE_MEDIA })
    )
    expect(html).toContain('training-media-stage')
    expect(html).toContain('training-media-placeholder')
    expect(html).toContain('Preparing showcase media')
    // Must never render un-warmed <img src> or <video src> on SSR before client readiness
    expect(html).not.toContain('Cloud Computing Training 4.mp4')
  })

  it('enforces persistent metadata-preloaded videos and never shuffles inside prevSlide', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/TrainingCarousel.jsx'),
      'utf8'
    )
    expect(source).toContain('preload="metadata"')
    expect(source).toContain('planBackNavigation')
    expect(source).toContain('planForwardNavigation')
    expect(source).toContain('planImmediateJump')
    expect(source).toContain('verifyTargetReadyLive')
    expect(source).not.toContain('preload={isActiveSlide ? \'auto\' : \'metadata\'}')
  })
})
