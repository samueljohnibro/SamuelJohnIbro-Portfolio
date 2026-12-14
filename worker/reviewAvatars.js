import {
  cleanPathSegments,
  isDisallowedHostname,
  isPlaceholderOrMissingAvatar,
} from '../src/data/reviewsMeta.js'
import { sha256BytesHex } from './shared.js'

export const AVATAR_RESOLVER_VERSION = 'v6'

const AVATAR_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const ALLOWED_AVATAR_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif|avif)\b/i
const UPLOADED_PHOTO_RE = /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,/i
const MAX_INLINE_AVATAR_BYTES = 360 * 1024

const SOCIAL_PREVIEW_UAS = [
  'WhatsApp/2.23.20.0',
  'TelegramBot (like TwitterBot)',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Twitterbot/1.0',
  AVATAR_USER_AGENT,
]

const INLINE_EXPIRING_PLATFORMS = new Set([
  'linkedin',
  'instagram',
  'threads',
  'tiktok',
  'facebook',
  'telegram',
  'snapchat',
])

const GITHUB_RESERVED_PATHS = new Set([
  'about',
  'account',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'issues',
  'join',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'organizations',
  'orgs',
  'pricing',
  'pulls',
  'readme',
  'search',
  'security',
  'settings',
  'signup',
  'site',
  'sponsors',
  'team',
  'topics',
  'trending',
])

function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/**
 * Decode single- or double-escaped URLs embedded inside HTML attributes or
 * JSON script payloads (e.g. Meta embed `https:\\/\\/scontent...\\u00253D...`).
 */
export function decodeEmbeddedProfileImageUrl(raw = '') {
  let value = String(raw || '').trim()
  if (!value) return ''
  for (let pass = 0; pass < 3; pass += 1) {
    const next = value
      .replace(/\\\\/g, '\\')
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      )
      .replace(/\\\//g, '/')
      .replace(/&amp;/gi, '&')
      .replace(/&#x2f;/gi, '/')
      .replace(/&#x26;/gi, '&')
      .replace(/&#38;/g, '&')
    if (next === value) break
    value = next
  }
  return value.replace(/\\+$/, '').trim()
}

function detectAvatarPlatformFromHost(cleanHost, explicitPlatform = '') {
  if (cleanHost === 'github.com' || cleanHost.endsWith('.github.com')) return 'github'
  if (cleanHost === 'linkedin.com' || cleanHost.endsWith('.linkedin.com')) return 'linkedin'
  if (
    cleanHost === 'x.com' ||
    cleanHost === 'twitter.com' ||
    cleanHost.endsWith('.twitter.com')
  ) {
    return 'x'
  }
  if (cleanHost === 'instagram.com' || cleanHost.endsWith('.instagram.com') || cleanHost === 'instagr.am') {
    return 'instagram'
  }
  if (cleanHost === 'facebook.com' || cleanHost === 'm.facebook.com' || cleanHost === 'fb.com') {
    return 'facebook'
  }
  if (cleanHost === 'tiktok.com' || cleanHost.endsWith('.tiktok.com')) return 'tiktok'
  if (cleanHost === 'threads.net' || cleanHost === 'threads.com') return 'threads'
  if (cleanHost === 'youtube.com' || cleanHost === 'm.youtube.com' || cleanHost === 'youtu.be') {
    return 'youtube'
  }
  if (cleanHost === 'bsky.app') return 'bluesky'
  if (cleanHost === 't.me' || cleanHost === 'telegram.me') return 'telegram'
  if (cleanHost === 'snapchat.com' || cleanHost.endsWith('.snapchat.com')) return 'snapchat'
  if (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) return 'medium'
  if (cleanHost === 'twitch.tv' || cleanHost.endsWith('.twitch.tv')) return 'twitch'
  if (cleanHost === 'reddit.com' || cleanHost.endsWith('.reddit.com')) return 'reddit'
  if (cleanHost === 'gitlab.com') return 'gitlab'
  if (cleanHost === 'dev.to') return 'devto'
  if (cleanHost === 'pinterest.com' || cleanHost.endsWith('.pinterest.com')) return 'pinterest'
  if (cleanHost === 'dribbble.com') return 'dribbble'
  if (cleanHost === 'behance.net') return 'behance'
  if (cleanHost === 'substack.com' || cleanHost.endsWith('.substack.com')) return 'substack'
  if (cleanHost === 'soundcloud.com') return 'soundcloud'
  return explicitPlatform || 'website'
}

export function isLikelyGitHubIdenticonPng(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 28) return false
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return false
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  return width === 420 && height === 420 && bytes.byteLength < 15000
}

async function readHtmlHeadChunk(
  response,
  maxBytes = 512 * 1024,
  { stopAtHead = true, baseOrigin = '', platform = '' } = {}
) {
  const reader = response.body?.getReader()
  if (!reader) {
    const full = await response.text()
    return full.slice(0, maxBytes)
  }
  const decoder = new TextDecoder()
  let accumulated = ''
  let totalBytes = 0
  let checkedHead = false
  try {
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        totalBytes += value.byteLength
        accumulated += decoder.decode(value, { stream: true })
        if (stopAtHead && !checkedHead) {
          const lower = accumulated.toLowerCase()
          const headEndIdx = lower.indexOf('</head>')
          if (headEndIdx !== -1) {
            checkedHead = true
            const headPart = accumulated.slice(0, headEndIdx + 7)
            // Only stop early at </head> if it already contains a real,
            // non-placeholder image candidate; otherwise keep streaming
            // body <script> JSON payloads (Instagram/TikTok/YouTube/Threads).
            const headCandidates = extractMetaImageCandidates(
              headPart,
              baseOrigin || 'https://example.com',
              platform
            )
            if (
              headCandidates.some(
                (candidate) => !isPlaceholderOrMissingAvatar(candidate, platform)
              )
            ) {
              break
            }
          }
        }
      }
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // ignore cancel errors
    }
  }
  return accumulated
}

export function extractInstagramEmbedImageCandidates(html = '') {
  if (!html || typeof html !== 'string') return []
  const candidates = []
  const seen = new Set()
  const patterns = [
    /\\?"profile_pic_url_hd\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /\\?"profile_pic_url\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /\\?"owner_profile_pic_url\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /<img\s+[^>]*class=["'][^"']*Avatar[^"']*["'][^>]*src=["']([^"']+)["']/gi,
    /<img\s+[^>]*src=["']([^"']+)["'][^>]*class=["'][^"']*Avatar[^"']*["']/gi,
  ]

  for (const regex of patterns) {
    for (const match of html.matchAll(regex)) {
      if (!match?.[1]) continue
      const decoded = decodeEmbeddedProfileImageUrl(match[1])
      if (!decoded || !/^https?:\/\//i.test(decoded)) continue
      if (seen.has(decoded)) continue
      seen.add(decoded)
      candidates.push(decoded)
    }
  }
  return candidates
}

function extractMetaImageCandidates(html, baseOrigin, platform = '') {
  const candidates = []
  const patterns = [
    /<meta\s+[^>]*property=["']og:image:secure_url["'][^>]*content=["']([^"']+)["']/gi,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image:secure_url["']/gi,
    /<meta\s+[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/gi,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/gi,
    /<meta\s+[^>]*name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/gi,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*name=["']twitter:image(?::src)?["']/gi,
    /<meta\s+[^>]*property=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/gi,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']twitter:image(?::src)?["']/gi,
    /\\?"profile_pic_url_hd\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /\\?"profile_pic_url\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /\\?"profilePicUrl\\?"\s*:\s*\\?"([^"\\]*(?:\\(?!")[^"\\]*)*)/gi,
    /"avatar(?:Larger|Medium|Thumb)"\s*:\s*"([^"]+)"/gi,
    /"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*\[\s*\{\s*"url"\s*:\s*"([^"]+)"/gi,
    /<img\s+[^>]*class=["'][^"']*tgme_page_photo_image[^"']*["'][^>]*src=["']([^"']+)["']/gi,
    /"image"\s*:\s*\{[^}]*"contentUrl"\s*:\s*"([^"]+)"/gi,
    ...(platform === 'website'
      ? [
          /<link\s+[^>]*rel=["']apple-touch-icon(?:-precomposed)?["'][^>]*href=["']([^"']+)["']/gi,
          /<link\s+[^>]*href=["']([^"']+)["'][^>]*rel=["']apple-touch-icon(?:-precomposed)?["']/gi,
        ]
      : []),
  ]

  const seen = new Set()
  for (const regex of patterns) {
    for (const match of html.matchAll(regex)) {
      if (!match?.[1]) continue
      let raw = decodeEmbeddedProfileImageUrl(match[1])
      if (!raw) continue
      try {
        if (raw.startsWith('//')) {
          raw = `https:${raw}`
        } else if (raw.startsWith('/')) {
          raw = new URL(raw, baseOrigin).toString()
        }
        if (/^https?:\/\//i.test(raw) && !seen.has(raw)) {
          seen.add(raw)
          candidates.push(raw)
        }
      } catch {
        // ignore malformed URL
      }
    }
  }
  return candidates
}

async function fetchVerifiedImage(
  imageUrl,
  platform = '',
  {
    inlineIfSmall = false,
    maxInlineBytes = MAX_INLINE_AVATAR_BYTES,
    allowRedirectSource = false,
    fetchImpl = fetch,
  } = {}
) {
  if (
    !imageUrl ||
    (!allowRedirectSource && isPlaceholderOrMissingAvatar(imageUrl, platform))
  ) {
    return null
  }
  let parsed
  try {
    parsed = new URL(imageUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (isDisallowedHostname(parsed.hostname)) return null

  try {
    const res = await fetchImpl(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': AVATAR_USER_AGENT,
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
      signal: AbortSignal.timeout(5500),
    })
    if (!res.ok) return null
    const finalUrl = res.url || parsed.toString()
    if (isPlaceholderOrMissingAvatar(finalUrl, platform)) return null

    const contentType = (res.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase()
    if (!ALLOWED_AVATAR_MIME_RE.test(contentType)) return null

    const contentLengthHeader = Number(res.headers.get('content-length') || 0)
    if (!inlineIfSmall && contentLengthHeader > 256 * 1024) {
      try {
        await res.body?.cancel()
      } catch {
        // ignore
      }
      return { url: finalUrl, bytes: null, contentType }
    }

    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength < 800) return null

    if (inlineIfSmall && buf.byteLength <= maxInlineBytes) {
      return {
        url: `data:${contentType};base64,${bytesToBase64(buf)}`,
        bytes: buf,
        contentType,
      }
    }
    return { url: finalUrl, bytes: buf, contentType }
  } catch {
    return null
  }
}

async function resolveGitHubAvatar(username, { fetchImpl = fetch } = {}) {
  const cleanUser = String(username || '').replace(/^@/, '').trim()
  if (!cleanUser || GITHUB_RESERVED_PATHS.has(cleanUser.toLowerCase())) return ''
  try {
    const avatarUrl = `https://github.com/${encodeURIComponent(cleanUser)}.png`
    const identiconUrl = `https://github.com/identicons/${encodeURIComponent(cleanUser)}.png`
    const [avatarInfo, identiconRes] = await Promise.all([
      fetchVerifiedImage(avatarUrl, 'github', {
        inlineIfSmall: false,
        allowRedirectSource: true,
        fetchImpl,
      }),
      fetchImpl(identiconUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': AVATAR_USER_AGENT },
        signal: AbortSignal.timeout(4500),
      }).catch(() => null),
    ])

    if (!avatarInfo?.url) return ''
    if (isPlaceholderOrMissingAvatar(avatarInfo.url, 'github')) return ''

    if (avatarInfo.bytes) {
      if (isLikelyGitHubIdenticonPng(avatarInfo.bytes)) {
        return ''
      }
      if (identiconRes?.ok) {
        const identBytes = new Uint8Array(await identiconRes.arrayBuffer())
        if (identBytes.byteLength === avatarInfo.bytes.byteLength) {
          const [avatarHash, identHash] = await Promise.all([
            sha256BytesHex(avatarInfo.bytes),
            sha256BytesHex(identBytes),
          ])
          if (avatarHash === identHash) {
            return ''
          }
        }
      }
    }

    try {
      const u = new URL(avatarInfo.url)
      u.searchParams.set('s', '200')
      return u.toString()
    } catch {
      return avatarInfo.url
    }
  } catch {
    return ''
  }
}

async function resolveViaUnavatar(
  provider,
  handle,
  platform,
  { fetchImpl = fetch, apiKey = '' } = {}
) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  const inlineExpiringCdn = INLINE_EXPIRING_PLATFORMS.has(platform)
  const jsonUrl = `https://unavatar.io/${encodeURIComponent(provider)}/${encodeURIComponent(cleanHandle)}?json&fallback=false`
  const apiHeaders = apiKey ? { 'x-api-key': apiKey } : {}
  try {
    const res = await fetchImpl(jsonUrl, {
      headers: {
        'User-Agent': AVATAR_USER_AGENT,
        Accept: 'application/json',
        ...apiHeaders,
      },
      signal: AbortSignal.timeout(4500),
    })
    if (!res.ok) return ''
    const data = await res.json().catch(() => null)
    let candidate = typeof data?.url === 'string' ? data.url.trim() : ''
    if (!candidate) return ''
    if (platform === 'x') {
      candidate = candidate.replace(/_normal(\.[a-z]+)$/i, '_200x200$1')
    }
    if (isPlaceholderOrMissingAvatar(candidate, platform)) return ''

    const verified = await fetchVerifiedImage(candidate, platform, {
      inlineIfSmall: inlineExpiringCdn,
      maxInlineBytes: MAX_INLINE_AVATAR_BYTES,
      fetchImpl,
    })
    if (verified?.url) return verified.url

    const directUrl = `https://unavatar.io/${encodeURIComponent(provider)}/${encodeURIComponent(cleanHandle)}?fallback=false`
    const directRes = await fetchImpl(directUrl, {
      headers: {
        'User-Agent': AVATAR_USER_AGENT,
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        ...apiHeaders,
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    })
    if (directRes.ok) {
      const directFinalUrl = directRes.url || directUrl
      if (
        directFinalUrl.includes('unavatar.io/fallback') ||
        isPlaceholderOrMissingAvatar(directFinalUrl, platform)
      ) {
        return ''
      }
      const contentType = (directRes.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase()
      if (ALLOWED_AVATAR_MIME_RE.test(contentType)) {
        const buf = new Uint8Array(await directRes.arrayBuffer())
        if (buf.byteLength >= 800 && buf.byteLength <= MAX_INLINE_AVATAR_BYTES) {
          if (inlineExpiringCdn || directFinalUrl.includes('unavatar.io')) {
            return `data:${contentType};base64,${bytesToBase64(buf)}`
          }
          return directFinalUrl
        }
      }
    }
  } catch {
    // Graceful fallback
  }
  return ''
}

/**
 * Primary Instagram avatar resolver that works reliably directly from
 * Cloudflare Workers edge IPs without auth or proxies: Instagram's public
 * profile embed endpoint returns HTTP 200 with the account's exact
 * `profile_pic_url` embedded in its payload.
 */
async function resolveInstagramEmbedAvatar(handle, { fetchImpl = fetch } = {}) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  const encoded = encodeURIComponent(cleanHandle)
  const attempts = [
    {
      url: `https://www.instagram.com/${encoded}/embed/?cr=1&v=14&wp=540`,
      ua: 'WhatsApp/2.23.20.0',
    },
    {
      url: `https://www.instagram.com/${encoded}/embed/?_fb_noscript=1`,
      ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    },
  ]

  for (const attempt of attempts) {
    try {
      const res = await fetchImpl(attempt.url, {
        headers: {
          'User-Agent': attempt.ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(6500),
      })
      if (!res.ok) continue
      const html = await readHtmlHeadChunk(res, 512 * 1024, {
        stopAtHead: false,
        baseOrigin: 'https://www.instagram.com',
        platform: 'instagram',
      })
      const candidates = extractInstagramEmbedImageCandidates(html)
      for (const candidate of candidates) {
        if (isPlaceholderOrMissingAvatar(candidate, 'instagram')) continue
        const verified = await fetchVerifiedImage(candidate, 'instagram', {
          inlineIfSmall: true,
          maxInlineBytes: MAX_INLINE_AVATAR_BYTES,
          fetchImpl,
        })
        if (verified?.url) return verified.url
      }
    } catch {
      // Try next embed variant
    }
  }
  return ''
}

async function resolveInstagramProfileApi(handle, { fetchImpl = fetch } = {}) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  try {
    const res = await fetchImpl(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanHandle)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
          'x-ig-app-id': '936619743392459',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      }
    )
    if (!res.ok) return ''
    const payload = await res.json().catch(() => null)
    const user = payload?.data?.user
    const candidate = decodeEmbeddedProfileImageUrl(
      user?.profile_pic_url_hd || user?.profile_pic_url || ''
    )
    if (!candidate || isPlaceholderOrMissingAvatar(candidate, 'instagram')) {
      return ''
    }
    const verified = await fetchVerifiedImage(candidate, 'instagram', {
      inlineIfSmall: true,
      maxInlineBytes: MAX_INLINE_AVATAR_BYTES,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveFxTwitterAvatar(cleanHandle, { fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(
      `https://api.fxtwitter.com/${encodeURIComponent(cleanHandle)}`,
      {
        headers: {
          'User-Agent': AVATAR_USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      }
    )
    if (!res.ok) return ''
    const data = await res.json().catch(() => null)
    let candidate = data?.user?.avatar_url || ''
    if (!candidate || isPlaceholderOrMissingAvatar(candidate, 'x')) return ''
    candidate = candidate.replace(/_normal(\.[a-z]+)$/i, '_200x200$1')
    const verified = await fetchVerifiedImage(candidate, 'x', {
      inlineIfSmall: false,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveXAvatar(
  handle,
  { fetchImpl = fetch, unavatarApiKey = '' } = {}
) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  return await resolveFirstValid([
    () => resolveFxTwitterAvatar(cleanHandle, { fetchImpl }),
    () =>
      resolveViaUnavatar('x', cleanHandle, 'x', {
        fetchImpl,
        apiKey: unavatarApiKey,
      }),
  ])
}

async function resolveBlueskyAvatar(actor, { fetchImpl = fetch } = {}) {
  const cleanActor = String(actor || '').replace(/^@/, '').trim()
  if (!cleanActor) return ''
  try {
    const res = await fetchImpl(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(cleanActor)}`,
      {
        headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    )
    if (!res.ok) return ''
    const data = await res.json().catch(() => null)
    const candidate = data?.avatar || ''
    if (!candidate || isPlaceholderOrMissingAvatar(candidate, 'bluesky')) return ''
    const verified = await fetchVerifiedImage(candidate, 'bluesky', {
      inlineIfSmall: false,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveGitLabAvatar(username, { fetchImpl = fetch } = {}) {
  const cleanUser = String(username || '').replace(/^@/, '').trim()
  if (!cleanUser) return ''
  try {
    const res = await fetchImpl(
      `https://gitlab.com/api/v4/users?username=${encodeURIComponent(cleanUser)}`,
      {
        headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    )
    if (!res.ok) return ''
    const users = await res.json().catch(() => null)
    let candidate = Array.isArray(users) ? users[0]?.avatar_url || '' : ''
    if (!candidate) return ''
    try {
      const u = new URL(candidate)
      if (u.hostname.includes('gravatar.com')) {
        u.searchParams.set('d', '404')
        u.searchParams.set('s', '200')
        candidate = u.toString()
      }
    } catch {
      // ignore
    }
    const verified = await fetchVerifiedImage(candidate, 'gitlab', {
      inlineIfSmall: false,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveDevtoAvatar(username, { fetchImpl = fetch } = {}) {
  const cleanUser = String(username || '').replace(/^@/, '').trim()
  if (!cleanUser) return ''
  try {
    const res = await fetchImpl(
      `https://dev.to/api/users/by_username?url=${encodeURIComponent(cleanUser)}`,
      {
        headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    )
    if (!res.ok) return ''
    const data = await res.json().catch(() => null)
    const candidate = data?.profile_image || ''
    if (!candidate || isPlaceholderOrMissingAvatar(candidate, 'devto')) return ''
    const verified = await fetchVerifiedImage(candidate, 'devto', {
      inlineIfSmall: false,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveRedditAvatar(
  username,
  { fetchImpl = fetch, unavatarApiKey = '' } = {}
) {
  const cleanUser = String(username || '').replace(/^@/, '').trim()
  if (!cleanUser) return ''
  return await resolveFirstValid([
    async () => {
      try {
        const res = await fetchImpl(
          `https://www.reddit.com/user/${encodeURIComponent(cleanUser)}/about.json`,
          {
            headers: {
              'User-Agent': AVATAR_USER_AGENT,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(4500),
          }
        )
        if (!res.ok) return ''
        const data = await res.json().catch(() => null)
        const rawCandidate = decodeEmbeddedProfileImageUrl(
          data?.data?.icon_img || data?.data?.snoovatar_img || ''
        )
        if (
          !rawCandidate ||
          isPlaceholderOrMissingAvatar(rawCandidate, 'reddit')
        ) {
          return ''
        }
        const verified = await fetchVerifiedImage(rawCandidate, 'reddit', {
          inlineIfSmall: false,
          fetchImpl,
        })
        return verified?.url || ''
      } catch {
        return ''
      }
    },
    ...(unavatarApiKey
      ? [
          () =>
            resolveViaUnavatar('reddit', cleanUser, 'reddit', {
              fetchImpl,
              apiKey: unavatarApiKey,
            }),
        ]
      : []),
  ])
}

/**
 * Run resolution strategies sequentially in priority order, returning
 * immediately on the first verified non-placeholder avatar. This avoids
 * exhausting Cloudflare Workers' 6-simultaneous-connection limit and prevents
 * burst rate-limiting from social CDNs.
 */
async function resolveFirstValid(tasks = []) {
  for (const fn of tasks) {
    try {
      const value = await fn()
      if (value) return value
    } catch {
      // Move cleanly to next strategy
    }
  }
  return ''
}

async function resolveHtmlProfileAvatar(parsed, platform, { fetchImpl = fetch } = {}) {
  const inlineExpiringCdn = INLINE_EXPIRING_PLATFORMS.has(platform)
  const userAgents =
    platform === 'website'
      ? [AVATAR_USER_AGENT, SOCIAL_PREVIEW_UAS[0]]
      : SOCIAL_PREVIEW_UAS

  return await resolveFirstValid(
    userAgents.map((ua) => async () => {
      try {
        const pageRes = await fetchImpl(parsed.toString(), {
          headers: {
            'User-Agent': ua,
            Accept:
              'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(5000),
        })
        if (!pageRes.ok) return ''

        const htmlChunk = await readHtmlHeadChunk(pageRes, 512 * 1024, {
          stopAtHead: true,
          baseOrigin: parsed.origin,
          platform,
        })
        const candidates = extractMetaImageCandidates(
          htmlChunk,
          parsed.origin,
          platform
        )
        if (candidates.length === 0) return ''

        for (const candidate of candidates) {
          if (isPlaceholderOrMissingAvatar(candidate, platform)) continue
          const verified = await fetchVerifiedImage(candidate, platform, {
            inlineIfSmall: inlineExpiringCdn,
            maxInlineBytes: MAX_INLINE_AVATAR_BYTES,
            fetchImpl,
          })
          if (verified?.url) {
            return verified.url
          }
        }
      } catch {
        // Ignore single UA error and try next UA
      }
      return ''
    })
  )
}

export async function resolveAvatarFromProfileUrl(
  profileUrl,
  explicitPlatform = '',
  { fetchImpl = fetch, unavatarApiKey = '' } = {}
) {
  if (!profileUrl || typeof profileUrl !== 'string') return ''
  try {
    const parsed = new URL(profileUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    if (isDisallowedHostname(parsed.hostname)) return ''

    const cleanHost = parsed.hostname.replace(/^www\./i, '').toLowerCase()
    const segments = cleanPathSegments(parsed.pathname)
    const platform = detectAvatarPlatformFromHost(cleanHost, explicitPlatform)

    if (platform === 'github') {
      if (!segments[0]) return ''
      return await resolveGitHubAvatar(segments[0], { fetchImpl })
    }
    if (platform === 'x') {
      if (!segments[0]) return ''
      return await resolveXAvatar(segments[0], { fetchImpl, unavatarApiKey })
    }
    if (platform === 'linkedin') {
      const slug =
        (segments[0] === 'in' || segments[0] === 'company') && segments[1]
          ? segments[1]
          : segments[0]
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'linkedin', { fetchImpl }),
        ...(slug
          ? [
              () =>
                resolveViaUnavatar('linkedin', slug, 'linkedin', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'instagram') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveInstagramEmbedAvatar(handle, { fetchImpl })]
          : []),
        ...(handle
          ? [() => resolveInstagramProfileApi(handle, { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'instagram', { fetchImpl }),
        ...(handle && unavatarApiKey
          ? [
              () =>
                resolveViaUnavatar('instagram', handle, 'instagram', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'facebook') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'facebook', { fetchImpl }),
        ...(handle && handle !== 'profile.php'
          ? [
              () =>
                resolveViaUnavatar('facebook', handle, 'facebook', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'threads') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'threads', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('threads', handle, 'threads', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'youtube') {
      const handle = segments[0]?.startsWith('@')
        ? segments[0].slice(1)
        : (segments[0] === 'c' || segments[0] === 'user') && segments[1]
          ? segments[1]
          : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'youtube', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('youtube', handle, 'youtube', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'tiktok') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'tiktok', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('tiktok', handle, 'tiktok', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'telegram') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'telegram', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('telegram', handle, 'telegram', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'twitch') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'twitch', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('twitch', handle, 'twitch', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'dribbble') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'dribbble', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('dribbble', handle, 'dribbble', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'substack') {
      return await resolveHtmlProfileAvatar(parsed, 'substack', { fetchImpl })
    }
    if (platform === 'soundcloud') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        () => resolveHtmlProfileAvatar(parsed, 'soundcloud', { fetchImpl }),
        ...(handle
          ? [
              () =>
                resolveViaUnavatar('soundcloud', handle, 'soundcloud', {
                  fetchImpl,
                  apiKey: unavatarApiKey,
                }),
            ]
          : []),
      ])
    }
    if (platform === 'bluesky') {
      const actor = segments[0] === 'profile' ? segments[1] : segments[0]
      if (!actor) return ''
      return await resolveBlueskyAvatar(actor, { fetchImpl })
    }
    if (platform === 'gitlab') {
      if (!segments[0]) return ''
      return await resolveFirstValid([
        () => resolveGitLabAvatar(segments[0], { fetchImpl }),
        () =>
          resolveViaUnavatar('gitlab', segments[0], 'gitlab', {
            fetchImpl,
            apiKey: unavatarApiKey,
          }),
      ])
    }
    if (platform === 'devto') {
      if (!segments[0]) return ''
      return await resolveDevtoAvatar(segments[0], { fetchImpl })
    }
    if (platform === 'reddit') {
      const user =
        segments[0] === 'u' || segments[0] === 'user' ? segments[1] : ''
      if (!user) return ''
      return await resolveRedditAvatar(user, { fetchImpl, unavatarApiKey })
    }

    return await resolveHtmlProfileAvatar(parsed, platform, { fetchImpl })
  } catch {
    return ''
  }
}

/**
 * Resolve the reviewer's avatar strictly prioritizing uploaded photo, otherwise scanning
 * attached profiles sequentially in order and picking the first verified non-placeholder
 * photo (so if an earlier profile lacks a photo or only has a default silhouette, later
 * attached profiles are checked cleanly without hitting Worker subrequest limits).
 */
export async function resolveReviewerAvatar(
  uploadedPhoto,
  profiles = [],
  { fetchImpl = fetch, unavatarApiKey = '' } = {}
) {
  if (typeof uploadedPhoto === 'string') {
    const trimmed = uploadedPhoto.trim()
    if (UPLOADED_PHOTO_RE.test(trimmed) && trimmed.length <= 240 * 1024) {
      return { avatarUrl: trimmed, avatarSource: 'upload' }
    }
  }

  if (Array.isArray(profiles) && profiles.length > 0) {
    for (const entry of profiles) {
      const url = typeof entry === 'string' ? entry : entry?.url
      const platform = typeof entry === 'object' ? entry?.platform || '' : ''
      if (!url) continue
      try {
        const resolved = await resolveAvatarFromProfileUrl(url, platform, {
          fetchImpl,
          unavatarApiKey,
        })
        if (resolved) {
          return { avatarUrl: resolved, avatarSource: 'profile' }
        }
      } catch {
        // Continue checking remaining attached profiles
      }
    }
  }

  return { avatarUrl: '', avatarSource: '' }
}
