import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker/index.js'
import {
  classifyProfileUrl,
  extractEditableProfileInput,
  isPlaceholderOrMissingAvatar,
  looksLikeFullOrDomainUrl,
  normalizeProfileLinks,
  repairStoredProfiles,
} from '../src/data/reviewsMeta.js'
import {
  DEFAULT_COLLAPSED_REVIEWS_LIMIT,
  buildRandomReviewQueue,
  drawNextRandomReview,
  getVisibleReviewsWindow,
} from '../src/utils/reviewDisplay.js'
import {
  decodeEmbeddedProfileImageUrl,
  extractInstagramEmbedImageCandidates,
  isLikelyGitHubIdenticonPng,
  resolveAvatarFromProfileUrl,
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

  it('continues across preview User-Agents when the first UA returns a placeholder image', async () => {
    const realJpeg = buildJpegBytes(1400)
    const mockFetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const ua = init?.headers?.['User-Agent'] || ''
      if (url === 'https://www.instagram.com/ua.retry/') {
        if (ua.includes('facebookexternalhit')) {
          return new Response(
            '<html><head><meta property="og:image" content="https://static.cdninstagram.com/rsrc.php/placeholder.jpg" /></head></html>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          )
        }
        return new Response(
          '<html><head><meta property="og:image" content="https://scontent.cdninstagram.com/v/t51/real_photo.jpg" /></head></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        )
      }
      if (url === 'https://scontent.cdninstagram.com/v/t51/real_photo.jpg') {
        return new Response(realJpeg, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      return new Response('', { status: 404 })
    }

    const avatar = await resolveAvatarFromProfileUrl(
      'https://www.instagram.com/ua.retry/',
      'instagram',
      { fetchImpl: mockFetch }
    )
    expect(avatar).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('never falls back to Threads when direct Instagram profile extraction fails', async () => {
    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.startsWith('https://www.instagram.com/')) {
        return new Response('<html><head><title>Login • Instagram</title></head></html>', {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url.includes('threads.net') || url.includes('unavatar.io/threads')) {
        throw new Error('Cross-platform Threads lookup must NEVER be called for Instagram links')
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [{ platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/amy.ibro/' }],
      { fetchImpl: mockFetch }
    )
    expect(result).toEqual({
      avatarUrl: '',
      avatarSource: '',
    })
  })

  it('extracts exact Instagram avatar from Instagram web_profile_info API when available', async () => {
    const realJpeg = buildJpegBytes(1500)
    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('instagram.com/api/v1/users/web_profile_info/?username=amy.ibro')) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                profile_pic_url_hd:
                  'https://scontent.cdninstagram.com/v/t51.82787-19/amy_exact_hd.jpg',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://scontent.cdninstagram.com/v/t51.82787-19/amy_exact_hd.jpg') {
        return new Response(realJpeg, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [{ platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/amy.ibro/' }],
      { fetchImpl: mockFetch }
    )
    expect(result.avatarSource).toBe('profile')
    expect(result.avatarUrl).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('extracts Reddit avatar from reddit.com/user/<username>/about.json directly', async () => {
    const realPng = buildPngBytes(256, 256, 3200)
    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url === 'https://www.reddit.com/user/spez/about.json') {
        return new Response(
          JSON.stringify({
            data: {
              icon_img: 'https://styles.redditmedia.com/t5_abc/styles/profileIcon_123.png?width=256&amp;s=xyz',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://styles.redditmedia.com/t5_abc/styles/profileIcon_123.png?width=256&s=xyz') {
        return new Response(realPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response('', { status: 404 })
    }

    const avatar = await resolveAvatarFromProfileUrl(
      'https://www.reddit.com/u/spez',
      'reddit',
      { fetchImpl: mockFetch }
    )
    expect(avatar).toBe(
      'https://styles.redditmedia.com/t5_abc/styles/profileIcon_123.png?width=256&s=xyz'
    )
  })

  it('skips Meta default silhouette (464760996_1254146839119862) and picks the next profile with a real photo', async () => {
    const realXAvatar = buildJpegBytes(1600)
    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.startsWith('https://www.instagram.com/default.user/')) {
        return new Response(
          '<html><head><meta property="og:image" content="https://scontent.cdninstagram.com/v/t51/464760996_1254146839119862_7177076715743511653_n.jpg" /></head></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        )
      }
      if (url.includes('unavatar.io/x/nextuser')) {
        return new Response(
          JSON.stringify({
            url: 'https://pbs.twimg.com/profile_images/4242/nextuser_200x200.jpg',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://pbs.twimg.com/profile_images/4242/nextuser_200x200.jpg') {
        return new Response(realXAvatar, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [
        { platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/default.user/' },
        { platform: 'x', label: 'X', url: 'https://x.com/nextuser' },
      ],
      { fetchImpl: mockFetch }
    )
    expect(result).toEqual({
      avatarUrl: 'https://pbs.twimg.com/profile_images/4242/nextuser_200x200.jpg',
      avatarSource: 'profile',
    })
  })

  it('extracts and inlines exact Instagram profile photo from double-escaped /embed/ HTML even when profile & web_profile_info return 429', async () => {
    const realJpeg = buildJpegBytes(1800)
    const expectedDecodedUrl =
      'https://scontent.cdninstagram.com/v/t51.82787-19/772586212_18608472352057124_682614239787102590_n.jpg?stp=dst-jpg_s150x150_tt6&efg=eyJ0YWciOiJwcm9maWxlX3BpYyJ9%3D&oh=00_AQX&oe=6B25686D'
    const doubleEscapedEmbedHtml =
      '<!DOCTYPE html><html><body><script>__embed("{\\"context\\":{\\"profile_pic_url\\":\\"https:\\\\\\/\\\\\\/scontent.cdninstagram.com\\\\\\/v\\\\\\/t51.82787-19\\\\\\/772586212_18608472352057124_682614239787102590_n.jpg?stp=dst-jpg_s150x150_tt6&efg=eyJ0YWciOiJwcm9maWxlX3BpYyJ9\\\\u00253D&oh=00_AQX&oe=6B25686D\\",\\"owner_id\\":965049123}}")</script></body></html>'

    expect(
      decodeEmbeddedProfileImageUrl(
        'https:\\\\/\\\\/scontent.cdninstagram.com\\\\/v\\\\/t51\\\\/pic.jpg?efg=abc\\\\u00253D\\u0026oh=1'
      )
    ).toBe('https://scontent.cdninstagram.com/v/t51/pic.jpg?efg=abc%3D&oh=1')

    expect(extractInstagramEmbedImageCandidates(doubleEscapedEmbedHtml)).toEqual([
      expectedDecodedUrl,
    ])

    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.startsWith('https://www.instagram.com/amy.ibro/embed/')) {
        return new Response(doubleEscapedEmbedHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url === expectedDecodedUrl) {
        return new Response(realJpeg, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      if (url.includes('instagram.com')) {
        return new Response('', { status: 429 })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [{ platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/amy.ibro/' }],
      { fetchImpl: mockFetch }
    )

    expect(result.avatarSource).toBe('profile')
    expect(result.avatarUrl).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('rejects Meta default silhouettes in Instagram /embed/ and selects the next attached profile with a real photo', async () => {
    const realJpeg = buildJpegBytes(1700)
    const silhouetteEmbedHtml =
      '<html><body><script>{"profile_pic_url":"https:\\/\\/scontent.cdninstagram.com\\/v\\/t51\\/44884218_345707102882519_n.jpg"}</script></body></html>'
    const realEmbedHtml =
      '<html><body><script>{"profile_pic_url":"https:\\/\\/scontent.cdninstagram.com\\/v\\/t51\\/999888_real_photo_n.jpg"}</script></body></html>'

    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.startsWith('https://www.instagram.com/blank.account/embed/')) {
        return new Response(silhouetteEmbedHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url.startsWith('https://www.instagram.com/real.account/embed/')) {
        return new Response(realEmbedHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url === 'https://scontent.cdninstagram.com/v/t51/999888_real_photo_n.jpg') {
        return new Response(realJpeg, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [
        { platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/blank.account/' },
        { platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/real.account/' },
      ],
      { fetchImpl: mockFetch }
    )

    expect(result.avatarSource).toBe('profile')
    expect(result.avatarUrl).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('resolves a real GitHub profile photo after following the github.com/<user>.png redirect', async () => {
    const realPhotoPng = buildPngBytes(460, 460, 4200)
    const identiconPng = buildPngBytes(420, 420, 2100)

    const mockFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      if (url === 'https://github.com/samueljohnibro.png') {
        const res = new Response(realPhotoPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
        Object.defineProperty(res, 'url', {
          value: 'https://avatars.githubusercontent.com/u/65839742?v=4',
        })
        return res
      }
      if (url === 'https://github.com/identicons/samueljohnibro.png') {
        return new Response(identiconPng, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response('', { status: 404 })
    }

    const result = await resolveReviewerAvatar(
      '',
      [{ platform: 'github', label: 'GitHub', url: 'https://github.com/samueljohnibro' }],
      { fetchImpl: mockFetch }
    )

    expect(result).toEqual({
      avatarUrl: 'https://avatars.githubusercontent.com/u/65839742?v=4&s=200',
      avatarSource: 'profile',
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

describe('Username-First Profile Routing & Normalization', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('routes bare usernames (including dots) to exact platform URLs across supported social networks', () => {
    expect(classifyProfileUrl('samuel.john', '', 'instagram')).toEqual({
      url: 'https://www.instagram.com/samuel.john/',
      platform: 'instagram',
      label: 'Instagram',
      handle: '@samuel.john',
      display: 'Instagram · @samuel.john',
    })
    expect(classifyProfileUrl('@samuel.john', '', 'instagram')?.url).toBe(
      'https://www.instagram.com/samuel.john/'
    )
    expect(classifyProfileUrl('samuel.john/', '', 'instagram')?.url).toBe(
      'https://www.instagram.com/samuel.john/'
    )
    expect(looksLikeFullOrDomainUrl('samuel.john/')).toBe(false)
    expect(classifyProfileUrl('https://instagram.com/@samuel.john')).toMatchObject({
      url: 'https://www.instagram.com/samuel.john/',
      platform: 'instagram',
      handle: '@samuel.john',
    })

    expect(classifyProfileUrl('samuel-john-ibro', '', 'linkedin')).toMatchObject({
      url: 'https://www.linkedin.com/in/samuel-john-ibro',
      platform: 'linkedin',
      handle: '/in/samuel-john-ibro',
    })
    expect(classifyProfileUrl('in/samuel-john-ibro', '', 'linkedin')?.url).toBe(
      'https://www.linkedin.com/in/samuel-john-ibro'
    )
    expect(classifyProfileUrl('company/chomkatech', '', 'linkedin')).toMatchObject({
      url: 'https://www.linkedin.com/company/chomkatech',
      platform: 'linkedin',
      handle: '/company/chomkatech',
    })

    expect(classifyProfileUrl('john.doe', '', 'tiktok')?.url).toBe(
      'https://www.tiktok.com/@john.doe'
    )
    expect(classifyProfileUrl('john.doe.99', '', 'facebook')?.url).toBe(
      'https://www.facebook.com/john.doe.99'
    )
    expect(classifyProfileUrl('john.doe', '', 'threads')?.url).toBe(
      'https://www.threads.net/@john.doe'
    )
    expect(classifyProfileUrl('chomkatech', '', 'youtube')).toMatchObject({
      url: 'https://www.youtube.com/@chomkatech',
      platform: 'youtube',
      handle: '@chomkatech',
    })
    expect(classifyProfileUrl('channel/UC12345', '', 'youtube')).toMatchObject({
      url: 'https://www.youtube.com/channel/UC12345',
      platform: 'youtube',
      handle: 'channel/UC12345',
    })

    expect(classifyProfileUrl('jack', '', 'x')?.url).toBe('https://x.com/jack')
    expect(classifyProfileUrl('octocat', '', 'github')?.url).toBe(
      'https://github.com/octocat'
    )
    expect(classifyProfileUrl('samuel_dev', '', 'telegram')?.url).toBe(
      'https://t.me/samuel_dev'
    )
    expect(classifyProfileUrl('john.s', '', 'snapchat')).toMatchObject({
      url: 'https://www.snapchat.com/add/john.s',
      platform: 'snapchat',
      handle: '@john.s',
    })
    expect(classifyProfileUrl('alice', '', 'bluesky')?.url).toBe(
      'https://bsky.app/profile/alice.bsky.social'
    )
    expect(classifyProfileUrl('alice.dev', '', 'bluesky')?.url).toBe(
      'https://bsky.app/profile/alice.dev'
    )
    expect(classifyProfileUrl('spez', '', 'reddit')?.url).toBe(
      'https://www.reddit.com/u/spez'
    )
    expect(classifyProfileUrl('u/spez', '', 'reddit')?.url).toBe(
      'https://www.reddit.com/u/spez'
    )
    expect(classifyProfileUrl('samuel', '', 'medium')?.url).toBe(
      'https://medium.com/@samuel'
    )
    expect(classifyProfileUrl('samuel', '', 'substack')).toMatchObject({
      url: 'https://substack.com/@samuel',
      platform: 'substack',
      handle: '@samuel',
    })
    expect(classifyProfileUrl('samuel', '', 'dribbble')).toMatchObject({
      url: 'https://dribbble.com/samuel',
      platform: 'dribbble',
      handle: '@samuel',
    })
    expect(classifyProfileUrl('samuel', '', 'behance')).toMatchObject({
      url: 'https://www.behance.net/samuel',
      platform: 'behance',
      handle: '@samuel',
    })
    expect(classifyProfileUrl('samueljohnibro.dev', '', 'website')).toMatchObject({
      url: 'https://samueljohnibro.dev/',
      platform: 'website',
    })
    expect(classifyProfileUrl('justahandle', '', 'website')).toBeNull()
  })

  it('supports shorthand prefixes, rejects unsafe schemes/inputs, and detects pasted cross-platform URLs', () => {
    expect(classifyProfileUrl('ig:samuel.john')).toMatchObject({
      url: 'https://www.instagram.com/samuel.john/',
      platform: 'instagram',
    })
    expect(classifyProfileUrl('gh:octocat')).toMatchObject({
      url: 'https://github.com/octocat',
      platform: 'github',
    })
    expect(classifyProfileUrl('tt:john.doe')).toMatchObject({
      url: 'https://www.tiktok.com/@john.doe',
      platform: 'tiktok',
    })

    expect(classifyProfileUrl('javascript:alert(1)')).toBeNull()
    expect(classifyProfileUrl('data:text/html,hi')).toBeNull()
    expect(classifyProfileUrl('bad..user', '', 'instagram')).toBeNull()
    expect(classifyProfileUrl('bad user', '', 'instagram')).toBeNull()

    // Pasting another platform's schemeless or full URL when dropdown says instagram still resolves correctly
    expect(classifyProfileUrl('github.com/octocat', '', 'instagram')).toMatchObject({
      url: 'https://github.com/octocat',
      platform: 'github',
    })
    expect(classifyProfileUrl('https://x.com/jack', '', 'instagram')).toMatchObject({
      url: 'https://x.com/jack',
      platform: 'x',
    })
  })

  it('round-trips editable usernames cleanly and deduplicates www / trailing slashes', () => {
    expect(
      extractEditableProfileInput({
        platform: 'instagram',
        url: 'https://www.instagram.com/samuel.john/',
      })
    ).toBe('samuel.john')
    expect(
      extractEditableProfileInput({
        platform: 'linkedin',
        url: 'https://www.linkedin.com/in/jane-doe',
      })
    ).toBe('jane-doe')
    expect(
      extractEditableProfileInput({
        platform: 'linkedin',
        url: 'https://www.linkedin.com/company/acme',
      })
    ).toBe('company/acme')
    expect(
      extractEditableProfileInput({
        platform: 'youtube',
        url: 'https://www.youtube.com/channel/UC123',
      })
    ).toBe('channel/UC123')
    expect(
      extractEditableProfileInput({
        platform: 'snapchat',
        url: 'https://www.snapchat.com/add/john.s',
      })
    ).toBe('john.s')
    expect(
      extractEditableProfileInput({
        platform: 'website',
        url: 'https://samueljohnibro.dev/',
      })
    ).toBe('https://samueljohnibro.dev/')

    const { profiles, invalidUrls } = normalizeProfileLinks([
      { platform: 'instagram', username: 'samuel.john' },
      { platform: 'instagram', url: 'https://instagram.com/samuel.john' },
      { platform: 'instagram', url: 'https://www.instagram.com/samuel.john/' },
    ])
    expect(invalidUrls).toHaveLength(0)
    expect(profiles).toHaveLength(1)
    expect(profiles[0].url).toBe('https://www.instagram.com/samuel.john/')
  })

  it('accepts username-only profile entries on POST /api/reviews and stores canonical routes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T07:00:00Z'))
    const { env } = createTestEnv()

    const initRes = await worker.fetch(
      new Request(`${ORIGIN}/api/reviews`, {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '198.51.100.77' },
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
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({
          targetType: 'overall',
          targetId: 'overall',
          rating: 5,
          reviewerName: 'Ngozi Okafor',
          comment: 'Seamless collaboration and crisp engineering quality.',
          profiles: [{ platform: 'instagram', username: 'samuel.john' }],
          photo: makeUploadedJpegDataUrl(),
          challengeToken,
        }),
      }),
      env,
      ctx
    )
    const data = await postRes.json()
    expect(postRes.status, JSON.stringify(data)).toBe(201)
    expect(data.review.profiles).toHaveLength(1)
    expect(data.review.profiles[0]).toEqual({
      url: 'https://www.instagram.com/samuel.john/',
      platform: 'instagram',
      label: 'Instagram',
      handle: '@samuel.john',
      display: 'Instagram · @samuel.john',
    })
  })

  it('repairs legacy dotted-username-as-domain profiles across platforms without touching real websites', () => {
    const legacyRows = [
      {
        url: 'https://amy.ibro/',
        platform: 'website',
        label: 'Instagram',
        handle: 'amy.ibro',
        display: 'amy.ibro',
      },
      {
        url: 'https://john.studio/',
        platform: 'website',
        label: 'TikTok',
        handle: 'john.studio',
        display: 'john.studio',
      },
      {
        url: 'https://jane.doe/',
        platform: 'website',
        label: 'LinkedIn',
        handle: 'jane.doe',
        display: 'jane.doe',
      },
      {
        url: 'https://sam.dev/',
        platform: 'website',
        label: 'Threads',
        handle: 'sam.dev',
        display: 'sam.dev',
      },
      {
        url: 'https://dev.example.org/',
        platform: 'website',
        label: 'Website',
        handle: 'dev.example.org',
        display: 'dev.example.org',
      },
    ]

    const { profiles, changed } = repairStoredProfiles([legacyRows[0]])
    expect(changed).toBe(true)
    expect(profiles[0]).toEqual({
      url: 'https://www.instagram.com/amy.ibro/',
      platform: 'instagram',
      label: 'Instagram',
      handle: '@amy.ibro',
      display: 'Instagram · @amy.ibro',
    })

    expect(repairStoredProfiles([legacyRows[1]]).profiles[0]).toMatchObject({
      url: 'https://www.tiktok.com/@john.studio',
      platform: 'tiktok',
      handle: '@john.studio',
    })
    expect(repairStoredProfiles([legacyRows[2]]).profiles[0]).toMatchObject({
      url: 'https://www.linkedin.com/in/jane.doe',
      platform: 'linkedin',
      handle: '/in/jane.doe',
    })
    expect(repairStoredProfiles([legacyRows[3]]).profiles[0]).toMatchObject({
      url: 'https://www.threads.net/@sam.dev',
      platform: 'threads',
      handle: '@sam.dev',
    })
    // Genuine custom website must remain untouched
    const genuine = repairStoredProfiles([legacyRows[4]])
    expect(genuine.changed).toBe(false)
    expect(genuine.profiles[0]).toEqual(legacyRows[4])
  })

  it('strips mobile share tracking params and normalizes missing route prefixes across platforms', () => {
    expect(
      classifyProfileUrl('https://www.instagram.com/amy.ibro/?igsh=abc123&utm_source=ig_web_copy_link')
    ).toMatchObject({
      url: 'https://www.instagram.com/amy.ibro/',
      platform: 'instagram',
      handle: '@amy.ibro',
    })
    expect(classifyProfileUrl('instagr.am/amy.ibro')).toMatchObject({
      url: 'https://www.instagram.com/amy.ibro/',
      platform: 'instagram',
    })
    expect(classifyProfileUrl('fb.me/amy.ibro')).toMatchObject({
      url: 'https://www.facebook.com/amy.ibro',
      platform: 'facebook',
    })
    expect(
      classifyProfileUrl('https://www.tiktok.com/@amy.ibro?_t=8abc&_r=1')
    ).toMatchObject({
      url: 'https://www.tiktok.com/@amy.ibro',
      platform: 'tiktok',
    })
    expect(classifyProfileUrl('linkedin.com/amy-ibro')).toMatchObject({
      url: 'https://www.linkedin.com/in/amy-ibro',
      platform: 'linkedin',
    })
    expect(classifyProfileUrl('tiktok.com/amy.ibro')).toMatchObject({
      url: 'https://www.tiktok.com/@amy.ibro',
      platform: 'tiktok',
    })
    expect(classifyProfileUrl('threads.net/amy.ibro')).toMatchObject({
      url: 'https://www.threads.net/@amy.ibro',
      platform: 'threads',
    })
    expect(classifyProfileUrl('snapchat.com/amy.ibro')).toMatchObject({
      url: 'https://www.snapchat.com/add/amy.ibro',
      platform: 'snapchat',
    })
    expect(classifyProfileUrl('reddit.com/amyibro')).toMatchObject({
      url: 'https://www.reddit.com/u/amyibro',
      platform: 'reddit',
    })
    expect(classifyProfileUrl('bsky.app/amy')).toMatchObject({
      url: 'https://bsky.app/profile/amy.bsky.social',
      platform: 'bluesky',
    })
    expect(classifyProfileUrl('youtube.com/amyibro')).toMatchObject({
      url: 'https://www.youtube.com/@amyibro',
      platform: 'youtube',
    })
    expect(classifyProfileUrl('medium.com/amy.ibro')).toMatchObject({
      url: 'https://medium.com/@amy.ibro',
      platform: 'medium',
    })
    expect(classifyProfileUrl('substack.com/amy')).toMatchObject({
      url: 'https://substack.com/@amy',
      platform: 'substack',
    })
    // Label-based inference when no platformHint is passed
    expect(classifyProfileUrl('amy.ibro', 'Instagram')).toMatchObject({
      url: 'https://www.instagram.com/amy.ibro/',
      platform: 'instagram',
    })
  })

  it('self-heals legacy broken profile URLs during GET /api/reviews and persists repair in D1', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('', { status: 404 }))
    try {
      const { env } = createTestEnv()
      // Initialize schema cleanly first
      await worker.fetch(
        new Request(`${ORIGIN}/api/reviews`, {
          method: 'GET',
          headers: { 'CF-Connecting-IP': '198.51.100.12' },
        }),
        env,
        ctx
      )

      const nowIso = new Date().toISOString()
      const brokenProfilesJson = JSON.stringify([
        {
          url: 'https://amy.ibro/',
          platform: 'website',
          label: 'Instagram',
          handle: 'amy.ibro',
          display: 'amy.ibro',
        },
      ])

      await env.DB.prepare(
        `INSERT INTO reviews (
          id, target_type, target_id, target_title, rating,
          reviewer_name, reviewer_role, relationship, comment,
          profiles_json, avatar_url, avatar_source, avatar_checked_at, edit_token_hash, status, verified, verified_label, featured,
          owner_reply, owner_reply_at, invite_id, challenge_nonce,
          ip_hash, created_at, updated_at
        ) VALUES (?, 'overall', 'overall', 'Samuel John-Ibro (Overall)', 5, 'Amy John', '', 'Collaborator', 'Great collaborator!', ?, '', '', ?, '', 'approved', 0, '', 0, '', '', '', '', '', ?, ?)`
      )
        .bind(
          'legacy-amy-row',
          brokenProfilesJson,
          'v3:2026-11-28T00:00:00.000Z',
          nowIso,
          nowIso
        )
        .run()

      const res = await worker.fetch(
        new Request(`${ORIGIN}/api/reviews`, {
          method: 'GET',
          headers: { 'CF-Connecting-IP': '198.51.100.12' },
        }),
        env,
        ctx
      )
      expect(res.status).toBe(200)
      const payload = await res.json()
      const amy = payload.reviews.find((r) => r.id === 'legacy-amy-row')
      expect(amy).toBeTruthy()
      expect(amy.profiles).toEqual([
        {
          url: 'https://www.instagram.com/amy.ibro/',
          platform: 'instagram',
          label: 'Instagram',
          handle: '@amy.ibro',
          display: 'Instagram · @amy.ibro',
        },
      ])

      const storedRow = await env.DB.prepare(
        'SELECT profiles_json FROM reviews WHERE id = ?'
      )
        .bind('legacy-amy-row')
        .first()
      expect(JSON.parse(storedRow.profiles_json)[0].url).toBe(
        'https://www.instagram.com/amy.ibro/'
      )
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe('Interactive Project Review Pop-up Randomization & Reviews Section Windowing', () => {
  const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

  const makeSampleReviews = (count) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `rev-${idx + 1}`,
      reviewerName: `Reviewer ${idx + 1}`,
      rating: 5,
      comment: `Sample review number ${idx + 1}`,
      // Latest first: rev-1 is newest, rev-N is oldest
      createdAt: new Date(Date.UTC(2026, 11, 20 - idx, 12, 0, 0)).toISOString(),
      featured: idx === 0,
    }))

  it('builds randomized review pop-up queues that include every review once and never follow latest-to-earliest order for 3+ reviews', () => {
    const sample = makeSampleReviews(4)
    const latestToEarliestIds = sample.map((r) => r.id)
    const firstPositionHits = new Set()

    for (let trial = 0; trial < 250; trial += 1) {
      const queue = buildRandomReviewQueue(sample)
      const ids = queue.map((r) => r.id)

      expect(ids).toHaveLength(sample.length)
      expect(new Set(ids).size).toBe(sample.length)
      expect(ids).not.toEqual(latestToEarliestIds)
      firstPositionHits.add(ids[0])
    }

    // Across 250 trials, every review should naturally appear first at least once
    expect(firstPositionHits.size).toBe(sample.length)
  })

  it('breaks out of latest-to-earliest order even under a degenerate constant RNG while still respecting avoidFirstId', () => {
    const sample = makeSampleReviews(3)
    const latestToEarliestIds = sample.map((r) => r.id)

    for (const stubVal of [0, 0.5, 0.999999]) {
      for (const avoidId of [null, 'rev-1', 'rev-2', 'rev-3']) {
        const queue = buildRandomReviewQueue(sample, {
          avoidFirstId: avoidId,
          randomFn: () => stubVal,
        })
        const ids = queue.map((r) => r.id)
        expect(ids).toHaveLength(3)
        expect(new Set(ids).size).toBe(3)
        expect(ids).not.toEqual(latestToEarliestIds)
        if (avoidId) {
          expect(ids[0]).not.toBe(avoidId)
        }
      }
    }
  })

  it('draws through full randomized cycles without repeating consecutive reviews across cycle boundaries', () => {
    const sample = makeSampleReviews(4)
    let queueIds = []
    let lastShownId = null
    const seenHistory = []

    for (let draw = 0; draw < 12; draw += 1) {
      const res = drawNextRandomReview(sample, {
        queueIds,
        lastShownId,
        avoidFirstId: draw === 0 ? 'rev-1' : null,
      })
      expect(res.review).toBeTruthy()
      if (lastShownId) {
        expect(res.review.id).not.toBe(lastShownId)
      }
      if (draw === 0) {
        expect(res.review.id).not.toBe('rev-1')
      }
      seenHistory.push(res.review.id)
      queueIds = res.nextQueueIds
      lastShownId = res.nextLastShownId
    }

    // Each round of 4 draws must cover all 4 unique reviews exactly once
    expect(new Set(seenHistory.slice(0, 4)).size).toBe(4)
    expect(new Set(seenHistory.slice(4, 8)).size).toBe(4)
    expect(new Set(seenHistory.slice(8, 12)).size).toBe(4)
  })

  it('handles 0, 1, and 2 reviews cleanly in random pop-up draws', () => {
    expect(buildRandomReviewQueue([])).toEqual([])
    const single = makeSampleReviews(1)
    expect(buildRandomReviewQueue(single)).toEqual(single)

    const pair = makeSampleReviews(2)
    const flippedFromLatest = buildRandomReviewQueue(pair, {
      avoidFirstId: 'rev-1',
    })
    expect(flippedFromLatest.map((r) => r.id)).toEqual(['rev-2', 'rev-1'])

    const flippedFromOldest = buildRandomReviewQueue(pair, {
      avoidFirstId: 'rev-2',
    })
    expect(flippedFromOldest.map((r) => r.id)).toEqual(['rev-1', 'rev-2'])
  })

  it('windows Reviews section to top 4 reviews with expand and hide state matching Credentials', () => {
    expect(DEFAULT_COLLAPSED_REVIEWS_LIMIT).toBe(4)

    const shortList = makeSampleReviews(3)
    const noOverflow = getVisibleReviewsWindow(shortList, { expanded: false })
    expect(noOverflow.hasOverflow).toBe(false)
    expect(noOverflow.visibleItems).toHaveLength(3)
    expect(noOverflow.hiddenCount).toBe(0)
    expect(noOverflow.isExpanded).toBe(false)

    const longList = makeSampleReviews(9)
    const collapsed = getVisibleReviewsWindow(longList, { expanded: false })
    expect(collapsed.hasOverflow).toBe(true)
    expect(collapsed.visibleItems.map((r) => r.id)).toEqual([
      'rev-1',
      'rev-2',
      'rev-3',
      'rev-4',
    ])
    expect(collapsed.hiddenCount).toBe(5)
    expect(collapsed.totalCount).toBe(9)
    expect(collapsed.isExpanded).toBe(false)

    const expanded = getVisibleReviewsWindow(longList, { expanded: true })
    expect(expanded.hasOverflow).toBe(true)
    expect(expanded.visibleItems).toHaveLength(9)
    expect(expanded.hiddenCount).toBe(0)
    expect(expanded.isExpanded).toBe(true)
  })

  it('wires randomized bubble deck in ProjectPreview.jsx and expand/hide controls in ReviewsSection.jsx', () => {
    const previewSource = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/ProjectPreview.jsx'),
      'utf8'
    )
    const reviewsSectionSource = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/ReviewsSection.jsx'),
      'utf8'
    )
    const appCss = fs.readFileSync(path.join(ROOT_DIR, 'src/App.css'), 'utf8')

    expect(previewSource).toContain('drawNextRandomReview')
    expect(previewSource).toContain('readPreviousInitialBubbleId')
    expect(reviewsSectionSource).toContain('getVisibleReviewsWindow')
    expect(reviewsSectionSource).toContain('reviews-expand-bar')
    expect(reviewsSectionSource).toContain('Hide list (Show')
    expect(reviewsSectionSource).toContain('Expand list (+')
    expect(appCss).toContain('.reviews-expand-bar')
  })
})
