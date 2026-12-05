import {
  cleanPathSegments,
  isDisallowedHostname,
  isPlaceholderOrMissingAvatar,
} from '../src/data/reviewsMeta.js'
import { sha256BytesHex } from './shared.js'

export const AVATAR_RESOLVER_VERSION = 'v4'

const AVATAR_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const ALLOWED_AVATAR_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif|avif)\b/i
const UPLOADED_PHOTO_RE = /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,/i

const SOCIAL_PREVIEW_UAS = [
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'WhatsApp/2.23.20.0',
  'Twitterbot/1.0',
  'Discordbot/2.0',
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
  if (cleanHost === 'instagram.com' || cleanHost.endsWith('.instagram.com')) return 'instagram'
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
  if (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) return 'medium'
  if (cleanHost === 'twitch.tv' || cleanHost.endsWith('.twitch.tv')) return 'twitch'
  if (cleanHost === 'reddit.com' || cleanHost.endsWith('.reddit.com')) return 'reddit'
  if (cleanHost === 'gitlab.com') return 'gitlab'
  if (cleanHost === 'dev.to') return 'devto'
  if (cleanHost === 'pinterest.com' || cleanHost.endsWith('.pinterest.com')) return 'pinterest'
  if (cleanHost === 'dribbble.com') return 'dribbble'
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

async function readHtmlHeadChunk(response, maxBytes = 384 * 1024) {
  const reader = response.body?.getReader()
  if (!reader) {
    const full = await response.text()
    return full.slice(0, maxBytes)
  }
  const decoder = new TextDecoder()
  let accumulated = ''
  let totalBytes = 0
  try {
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        totalBytes += value.byteLength
        accumulated += decoder.decode(value, { stream: true })
        const lower = accumulated.toLowerCase()
        if (
          /<meta\s+[^>]*(?:og:image|twitter:image)[^>]*>/i.test(accumulated) ||
          (lower.includes('</head>') &&
            (lower.includes('og:image') || lower.includes('twitter:image')))
        ) {
          break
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

function extractMetaImageCandidates(html, baseOrigin) {
  const candidates = []
  const patterns = [
    /<meta\s+[^>]*property=["']og:image:secure_url["'][^>]*content=["']([^"']+)["']/i,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image:secure_url["']/i,
    /<meta\s+[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i,
    /<meta\s+[^>]*name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*name=["']twitter:image(?::src)?["']/i,
    /<meta\s+[^>]*property=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i,
    /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']twitter:image(?::src)?["']/i,
    /"image"\s*:\s*\{[^}]*"contentUrl"\s*:\s*"([^"]+)"/i,
    /"avatar(?:Larger|Medium)"\s*:\s*"([^"]+)"/i,
  ]

  const seen = new Set()
  for (const regex of patterns) {
    const match = html.match(regex)
    if (!match?.[1]) continue
    let raw = match[1]
      .replace(/&amp;/g, '&')
      .replace(/\\u002F/gi, '/')
      .replace(/\\\//g, '/')
      .trim()
    if (!raw) continue
    try {
      if (raw.startsWith('//')) {
        raw = `https:${raw}`
      } else if (raw.startsWith('/')) {
        raw = new URL(raw, baseOrigin).toString()
      }
      if (!seen.has(raw)) {
        seen.add(raw)
        candidates.push(raw)
      }
    } catch {
      // ignore malformed URL
    }
  }
  return candidates
}

async function fetchVerifiedImage(
  imageUrl,
  platform = '',
  { inlineIfSmall = false, maxInlineBytes = 220 * 1024, fetchImpl = fetch } = {}
) {
  if (!imageUrl || isPlaceholderOrMissingAvatar(imageUrl)) return null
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
      signal: AbortSignal.timeout(3500),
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
      fetchVerifiedImage(avatarUrl, 'github', { inlineIfSmall: false, fetchImpl }),
      fetchImpl(identiconUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': AVATAR_USER_AGENT },
        signal: AbortSignal.timeout(3500),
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

async function resolveViaUnavatar(provider, handle, platform, { fetchImpl = fetch } = {}) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  const inlineExpiringCdn = INLINE_EXPIRING_PLATFORMS.has(platform)
  const jsonUrl = `https://unavatar.io/${encodeURIComponent(provider)}/${encodeURIComponent(cleanHandle)}?json&fallback=false`
  try {
    const res = await fetchImpl(jsonUrl, {
      headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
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
      maxInlineBytes: 220 * 1024,
      fetchImpl,
    })
    if (verified?.url) return verified.url

    const directUrl = `https://unavatar.io/${encodeURIComponent(provider)}/${encodeURIComponent(cleanHandle)}?fallback=false`
    const directRes = await fetchImpl(directUrl, {
      headers: {
        'User-Agent': AVATAR_USER_AGENT,
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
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
        if (buf.byteLength >= 800 && buf.byteLength <= 220 * 1024) {
          if (inlineExpiringCdn || directFinalUrl.includes('unavatar.io')) {
            return `data:${contentType};base64,${bytesToBase64(buf)}`
          }
          return directFinalUrl
        }
      }
    }
  } catch {
    // Graceful fallback to HTML crawler
  }
  return ''
}

async function resolveXAvatar(handle, { fetchImpl = fetch } = {}) {
  const cleanHandle = String(handle || '').replace(/^@/, '').trim()
  if (!cleanHandle) return ''
  const viaUnavatar = await resolveViaUnavatar('x', cleanHandle, 'x', { fetchImpl })
  if (viaUnavatar) return viaUnavatar
  try {
    const res = await fetchImpl(
      `https://api.fxtwitter.com/${encodeURIComponent(cleanHandle)}`,
      {
        headers: {
          'User-Agent': AVATAR_USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(3500),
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

async function resolveBlueskyAvatar(actor, { fetchImpl = fetch } = {}) {
  const cleanActor = String(actor || '').replace(/^@/, '').trim()
  if (!cleanActor) return ''
  try {
    const res = await fetchImpl(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(cleanActor)}`,
      {
        headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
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
        signal: AbortSignal.timeout(3500),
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
        signal: AbortSignal.timeout(3500),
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

async function resolveRedditAvatar(username, { fetchImpl = fetch } = {}) {
  const cleanUser = String(username || '').replace(/^@/, '').trim()
  if (!cleanUser) return ''
  try {
    const res = await fetchImpl(
      `https://unavatar.io/reddit/${encodeURIComponent(cleanUser)}?json&fallback=false`,
      {
        headers: { 'User-Agent': AVATAR_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      }
    )
    if (!res.ok) return ''
    const data = await res.json().catch(() => null)
    const candidate = data?.url || ''
    if (!candidate || isPlaceholderOrMissingAvatar(candidate, 'reddit')) return ''
    const verified = await fetchVerifiedImage(candidate, 'reddit', {
      inlineIfSmall: false,
      fetchImpl,
    })
    return verified?.url || ''
  } catch {
    return ''
  }
}

async function resolveFirstValid(tasks = []) {
  const settled = await Promise.allSettled(tasks.map((fn) => fn()))
  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value) {
      return res.value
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

  for (const ua of userAgents) {
    try {
      const pageRes = await fetchImpl(parsed.toString(), {
        headers: {
          'User-Agent': ua,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(3200),
      })
      if (!pageRes.ok) continue

      const htmlChunk = await readHtmlHeadChunk(pageRes, 384 * 1024)
      const candidates = extractMetaImageCandidates(htmlChunk, parsed.origin)
      if (candidates.length === 0) continue

      for (const candidate of candidates) {
        if (isPlaceholderOrMissingAvatar(candidate, platform)) continue
        const verified = await fetchVerifiedImage(candidate, platform, {
          inlineIfSmall: inlineExpiringCdn,
          fetchImpl,
        })
        if (verified?.url) {
          return verified.url
        }
      }
    } catch {
      // try next User-Agent
    }
  }
  return ''
}

export async function resolveAvatarFromProfileUrl(
  profileUrl,
  explicitPlatform = '',
  { fetchImpl = fetch } = {}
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
      return await resolveXAvatar(segments[0], { fetchImpl })
    }
    if (platform === 'linkedin') {
      const slug =
        (segments[0] === 'in' || segments[0] === 'company') && segments[1]
          ? segments[1]
          : segments[0]
      return await resolveFirstValid([
        ...(slug
          ? [() => resolveViaUnavatar('linkedin', slug, 'linkedin', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'linkedin', { fetchImpl }),
      ])
    }
    if (platform === 'instagram') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      const tasks = [
        () => resolveHtmlProfileAvatar(parsed, 'instagram', { fetchImpl }),
      ]
      if (handle) {
        // Meta's Threads profile is 1:1 bound to the same Instagram account and mirrors its scontent.cdninstagram.com avatar
        tasks.push(
          () => resolveViaUnavatar('threads', handle, 'instagram', { fetchImpl }),
          () =>
            resolveHtmlProfileAvatar(
              new URL(`https://www.threads.net/@${encodeURIComponent(handle)}`),
              'instagram',
              { fetchImpl }
            )
        )
      }
      return await resolveFirstValid(tasks)
    }
    if (platform === 'facebook') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle && handle !== 'profile.php'
          ? [() => resolveViaUnavatar('facebook', handle, 'facebook', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'facebook', { fetchImpl }),
      ])
    }
    if (platform === 'threads') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('threads', handle, 'threads', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'threads', { fetchImpl }),
      ])
    }
    if (platform === 'youtube') {
      const handle = segments[0]?.startsWith('@')
        ? segments[0].slice(1)
        : (segments[0] === 'c' || segments[0] === 'user') && segments[1]
          ? segments[1]
          : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('youtube', handle, 'youtube', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'youtube', { fetchImpl }),
      ])
    }
    if (platform === 'tiktok') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('tiktok', handle, 'tiktok', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'tiktok', { fetchImpl }),
      ])
    }
    if (platform === 'telegram') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('telegram', handle, 'telegram', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'telegram', { fetchImpl }),
      ])
    }
    if (platform === 'twitch') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('twitch', handle, 'twitch', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'twitch', { fetchImpl }),
      ])
    }
    if (platform === 'dribbble') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('dribbble', handle, 'dribbble', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'dribbble', { fetchImpl }),
      ])
    }
    if (platform === 'substack') {
      return await resolveHtmlProfileAvatar(parsed, 'substack', { fetchImpl })
    }
    if (platform === 'soundcloud') {
      const handle = segments[0] ? segments[0].replace(/^@/, '') : ''
      return await resolveFirstValid([
        ...(handle
          ? [() => resolveViaUnavatar('soundcloud', handle, 'soundcloud', { fetchImpl })]
          : []),
        () => resolveHtmlProfileAvatar(parsed, 'soundcloud', { fetchImpl }),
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
        () => resolveViaUnavatar('gitlab', segments[0], 'gitlab', { fetchImpl }),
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
      return await resolveRedditAvatar(user, { fetchImpl })
    }

    return await resolveHtmlProfileAvatar(parsed, platform, { fetchImpl })
  } catch {
    return ''
  }
}

/**
 * Resolve the reviewer's avatar strictly prioritizing uploaded photo, otherwise resolving
 * all tagged profiles in parallel and picking the first verified non-placeholder photo
 * in profile order (so even if only the last tagged profile has a photo, it is chosen).
 */
export async function resolveReviewerAvatar(
  uploadedPhoto,
  profiles = [],
  { fetchImpl = fetch } = {}
) {
  if (typeof uploadedPhoto === 'string') {
    const trimmed = uploadedPhoto.trim()
    if (UPLOADED_PHOTO_RE.test(trimmed) && trimmed.length <= 240 * 1024) {
      return { avatarUrl: trimmed, avatarSource: 'upload' }
    }
  }

  if (Array.isArray(profiles) && profiles.length > 0) {
    const settled = await Promise.allSettled(
      profiles.map((entry) => {
        const url = typeof entry === 'string' ? entry : entry?.url
        const platform = typeof entry === 'object' ? entry?.platform || '' : ''
        if (!url) return Promise.resolve('')
        return resolveAvatarFromProfileUrl(url, platform, { fetchImpl })
      })
    )

    for (const result of settled) {
      if (result.status === 'fulfilled' && result.value) {
        return { avatarUrl: result.value, avatarSource: 'profile' }
      }
    }
  }

  return { avatarUrl: '', avatarSource: '' }
}
