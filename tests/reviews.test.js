import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker/index.js'
import { isPlaceholderOrMissingAvatar } from '../src/data/reviewsMeta.js'
import {
  isLikelyGitHubIdenticonPng,
  resolveReviewerAvatar,
} from '../worker/reviewAvatars.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ORIGIN = 'https://sji.sjip.workers.dev'
const ctx = { waitUntil() {} }

function buildPngBytes(width, height, totalLength = 2400) {
  const bytes = new Uint8Array(totalLength)
  // PNG magic header + IHDR length (13) + 'IHDR'
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

function buildJpegBytes(totalLength = 1400) {
  const bytes = new Uint8Array(totalLength)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  bytes[totalLength - 2] = 0xff
  bytes[totalLength - 1] = 0xd9
  return bytes
}

function makeUploadedJpegDataUrl(totalLength = 1200) {
  const bytes = buildJpegBytes(totalLength)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return `data:image/jpeg;base64,${btoa(binary)}`
}

function extractCookiePair(setCookieHeader, cookieName) {
  if (!setCookieHeader) return ''
  const parts = String(setCookieHeader).split(',')
  for (const part of parts) {
    const firstSegment = part.split(';')[0].trim()
    if (firstSegment.startsWith(`${cookieName}=`)) {
      return firstSegment
    }
  }
  return ''
}

describe('Review Avatar Resolution & Placeholder Rejection', () => {
  it('flags placeholder and default avatars across platforms', () => {
    expect(isPlaceholderOrMissingAvatar('https://unavatar.io/fallback.png', 'x')).toBe(true)
    expect(
      isPlaceholderOrMissingAvatar(
        'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png',
        'x'
      )
    ).toBe(true)
    expect(
      isPlaceholderOrMissingAvatar('https://avatars.githubusercontent.com/u/10137?v=4', 'github')
    ).toBe(true)
    expect(
      isPlaceholderOrMissingAvatar(
        'https://static.licdn.com/aero-v1/sc/h/1c5u578iilxfi4m4dvc4q810q',
        'linkedin'
      )
    ).toBe(true)
    expect(
      isPlaceholderOrMissingAvatar('https://yt3.ggpht.com/a/default-user=s200', 'youtube')
    ).toBe(true)
    expect(
      isPlaceholderOrMissingAvatar('https://pbs.twimg.com/profile_images/12345/photo_200x200.jpg', 'x')
    ).toBe(false)
  })

  it('prefers uploaded photo when present and validates size', async () => {
    const uploaded = makeUploadedJpegDataUrl()
    const result = await resolveReviewerAvatar(
      uploaded,
      [{ platform: 'x', label: 'X', url: 'https://x.com/someone' }],
      {
        fetchImpl: async () => {
          throw new Error('Should not fetch profile URLs when uploaded photo is valid')
        },
      }
    )

    expect(result).toEqual({
      avatarUrl: uploaded,
      avatarSource: 'upload',
    })
  })

  it('falls back across multiple profiles to the last profile when earlier ones have no real photo', async () => {
    const identiconPng = buildPngBytes(420, 420, 2400)
    expect(isLikelyGitHubIdenticonPng(identiconPng)).toBe(true)
    const realXAvatarJpeg = buildJpegBytes(1600)

    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url === 'https://github.com/identicon-user.png') {
        return new Response(identiconPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      if (url === 'https://github.com/identicons/identicon-user.png') {
        return new Response(identiconPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      if (url.includes('linkedin.com/in/no-photo-user')) {
        return new Response('<html><head><title>LinkedIn</title></head></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url.includes('unavatar.io/linkedin/no-photo-user')) {
        return new Response(
          JSON.stringify({ url: 'https://unavatar.io/fallback.png' }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      }
      if (url.includes('unavatar.io/x/real-last-user')) {
        return new Response(
          JSON.stringify({
            url: 'https://pbs.twimg.com/profile_images/998877/portrait_normal.jpg',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      }
      if (url === 'https://pbs.twimg.com/profile_images/998877/portrait_200x200.jpg') {
        return new Response(realXAvatarJpeg, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [
        { platform: 'github', label: 'GitHub', url: 'https://github.com/identicon-user' },
        { platform: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/in/no-photo-user' },
        { platform: 'x', label: 'X', url: 'https://x.com/real-last-user' },
      ],
      { fetchImpl: mockFetch }
    )

    expect(result).toEqual({
      avatarUrl: 'https://pbs.twimg.com/profile_images/998877/portrait_200x200.jpg',
      avatarSource: 'profile',
    })
  })

  it('returns empty avatar metadata when all tagged profiles only yield placeholders or failures', async () => {
    const identiconPng = buildPngBytes(420, 420, 2400)
    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('github.com/')) {
        return new Response(identiconPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      if (url.includes('unavatar.io/x/')) {
        return new Response(
          JSON.stringify({
            url: 'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [
        { platform: 'github', label: 'GitHub', url: 'https://github.com/only-identicon' },
        { platform: 'x', label: 'X', url: 'https://x.com/default-egg' },
      ],
      { fetchImpl: mockFetch }
    )

    expect(result).toEqual({
      avatarUrl: '',
      avatarSource: '',
    })
  })
})

describe('5-Minute Review Ownership, Locking & Admin Override', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('allows edit/delete within 5 minutes by browser cookie, editToken, or same IP, then locks after 5 minutes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T20:00:00Z'))
    const { env, adminPassword } = createTestEnv()

    // 1. Fetch initial challenge token
    const getInitRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      }),
      env,
      ctx
    )
    expect(getInitRes.status).toBe(200)
    const initData = await getInitRes.json()
    expect(initData.challengeToken).toBeTruthy()
    expect(initData.reviews).toHaveLength(0)

    // Pass minimum anti-bot human dwell time before submitting
    vi.advanceTimersByTime(3000)

    // 2. Submit a review with an uploaded photo from IP 203.0.113.10
    const uploadedPhoto = makeUploadedJpegDataUrl()
    const createRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({
          targetType: 'overall',
          targetId: 'overall',
          rating: 5,
          reviewerName: 'Ada Lovelace',
          reviewerRole: 'Principal Architect',
          relationship: 'Client',
          comment: 'Delivered a rock-solid architecture ahead of schedule.',
          profiles: [],
          photo: uploadedPhoto,
          challengeToken: initData.challengeToken,
        }),
      }),
      env,
      ctx
    )
    const created = await createRes.json()
    expect(createRes.status, JSON.stringify(created)).toBe(201)
    expect(created.ok).toBe(true)
    expect(created.editToken).toBeTruthy()
    expect(created.review.canManage).toBe(true)
    expect(created.review.avatarUrl).toBe(uploadedPhoto)
    expect(created.review.avatarSource).toBe('upload')

    const ownCookie = extractCookiePair(createRes.headers.get('Set-Cookie'), 'sji_review_own')
    expect(ownCookie).toContain('sji_review_own=')
    const reviewId = created.review.id

    // 3. Same browser on a DIFFERENT IP (203.0.113.77) via HttpOnly cookie sees canManage=true and can PATCH
    const getCookieDiffIp = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: {
          'CF-Connecting-IP': '203.0.113.77',
          Cookie: ownCookie,
        },
      }),
      env,
      ctx
    )
    const listCookieDiffIp = await getCookieDiffIp.json()
    expect(listCookieDiffIp.reviews[0].canManage).toBe(true)

    const patchCookieRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.77',
          Cookie: ownCookie,
        },
        body: JSON.stringify({
          rating: 5,
          reviewerName: 'Ada Lovelace',
          reviewerRole: 'Principal Architect',
          relationship: 'Client',
          comment: 'Edited cleanly from the browser ownership cookie and removed photo.',
          profiles: [],
          removePhoto: true,
        }),
      }),
      env,
      ctx
    )
    expect(patchCookieRes.status).toBe(200)
    const patchedCookieData = await patchCookieRes.json()
    expect(patchedCookieData.review.comment).toContain('ownership cookie')
    expect(patchedCookieData.review.avatarUrl).toBe('')
    expect(patchedCookieData.review.avatarSource).toBe('')

    // 4. Same browser using editToken without cookie on another IP (198.51.100.5) can PATCH
    const patchTokenRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.5',
        },
        body: JSON.stringify({
          editToken: created.editToken,
          rating: 4,
          reviewerName: 'Ada Lovelace',
          comment: 'Updated using local editToken.',
          profiles: [],
        }),
      }),
      env,
      ctx
    )
    expect(patchTokenRes.status).toBe(200)
    const patchedTokenData = await patchTokenRes.json()
    expect(patchedTokenData.review.rating).toBe(4)

    // 5. Different browser on the SAME IP (203.0.113.10, no cookie/token) sees canManage=true and can PATCH
    const getSameIpOtherBrowser = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      }),
      env,
      ctx
    )
    const listSameIp = await getSameIpOtherBrowser.json()
    expect(listSameIp.reviews[0].canManage).toBe(true)

    const patchSameIpRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({
          rating: 5,
          reviewerName: 'Ada Lovelace',
          comment: 'Edited from another browser on the same IP within 5 minutes.',
          profiles: [],
        }),
      }),
      env,
      ctx
    )
    expect(patchSameIpRes.status).toBe(200)

    // 6. Different browser on a DIFFERENT IP (198.51.100.99, no cookie/token) sees canManage=false and gets 403
    const getStranger = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '198.51.100.99' },
      }),
      env,
      ctx
    )
    const listStranger = await getStranger.json()
    expect(listStranger.reviews[0].canManage).toBe(false)

    const patchStrangerRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.99',
        },
        body: JSON.stringify({
          rating: 1,
          reviewerName: 'Stranger',
          comment: 'Unauthorized hijack attempt.',
          profiles: [],
        }),
      }),
      env,
      ctx
    )
    expect(patchStrangerRes.status).toBe(403)

    const deleteStrangerRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'DELETE',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.99',
        },
        body: JSON.stringify({}),
      }),
      env,
      ctx
    )
    expect(deleteStrangerRes.status).toBe(403)

    // 7. Backdate created_at past 5 minutes -> locks out even original IP + cookie + editToken
    await env.DB.prepare('UPDATE reviews SET created_at = ? WHERE id = ?')
      .bind(Date.now() - 6 * 60 * 1000, reviewId)
      .run()

    const getLocked = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: {
          'CF-Connecting-IP': '203.0.113.10',
          Cookie: ownCookie,
        },
      }),
      env,
      ctx
    )
    const listLocked = await getLocked.json()
    expect(listLocked.reviews[0].canManage).toBe(false)

    const patchLockedRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
          Cookie: ownCookie,
        },
        body: JSON.stringify({
          editToken: created.editToken,
          rating: 5,
          reviewerName: 'Ada Lovelace',
          comment: 'Too late to edit!',
          profiles: [],
        }),
      }),
      env,
      ctx
    )
    expect(patchLockedRes.status).toBe(403)

    const deleteLockedRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${reviewId}`, {
        method: 'DELETE',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
          Cookie: ownCookie,
        },
        body: JSON.stringify({ editToken: created.editToken }),
      }),
      env,
      ctx
    )
    expect(deleteLockedRes.status).toBe(403)

    // 8. Admin can delete locked review
    const { cookie: adminCookie } = await loginTestAdmin(worker, env, {
      password: adminPassword,
    })
    const adminDeleteRes = await worker.fetch(
      makeAdminRequest(`/api/admin/reviews/${reviewId}`, {
        method: 'DELETE',
        cookie: adminCookie,
      }),
      env,
      ctx
    )
    expect(adminDeleteRes.status).toBe(200)
  })

  it('allows reviewer DELETE within 5 minutes from the same IP or browser', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T20:10:00Z'))
    const { env } = createTestEnv()

    const initRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '192.0.2.44' },
      }),
      env,
      ctx
    )
    const { challengeToken } = await initRes.json()

    vi.advanceTimersByTime(3000)

    const postRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.44',
        },
        body: JSON.stringify({
          targetType: 'project',
          targetId: 'silachomka',
          rating: 5,
          reviewerName: 'Grace Hopper',
          comment: 'Temporary review to delete within 5 minutes.',
          profiles: [],
          challengeToken,
        }),
      }),
      env,
      ctx
    )
    const postData = await postRes.json()
    expect(postRes.status, JSON.stringify(postData)).toBe(201)
    const createdId = postData.review.id

    const deleteSameIpRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews/${createdId}`, {
        method: 'DELETE',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.44',
        },
        body: JSON.stringify({}),
      }),
      env,
      ctx
    )
    expect(deleteSameIpRes.status).toBe(200)
    const deleteData = await deleteSameIpRes.json()
    expect(deleteData.ok).toBe(true)
    expect(deleteData.deletedId).toBe(createdId)
    expect(deleteData.reviews).toHaveLength(0)
  })
})
