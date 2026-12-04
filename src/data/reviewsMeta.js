export const MAX_PROFILES_PER_REVIEW = 4
export const MIN_REVIEW_COMMENT_LENGTH = 10
export const MAX_REVIEW_COMMENT_LENGTH = 1500
export const MAX_OWNER_REPLY_LENGTH = 800
export const MAX_REVIEWER_NAME_LENGTH = 80
export const MAX_REVIEWER_ROLE_LENGTH = 100
export const MAX_RELATIONSHIP_LENGTH = 40
export const MAX_PROFILE_URL_LENGTH = 300
export const MAX_INVITE_RECIPIENT_NAME_LENGTH = 80
export const MAX_INVITE_EMAIL_LENGTH = 160
export const MAX_INVITE_PHONE_LENGTH = 40
export const MAX_INVITE_SERVICE_LENGTH = 220
export const MAX_INVITE_MESSAGE_LENGTH = 2000

export const RATING_LABELS = {
  1: 'Needs work',
  2: 'Fair',
  3: 'Good',
  4: 'Great',
  5: 'Exceptional',
}

export const REVIEW_RELATIONSHIPS = [
  'Client',
  'Collaborator',
  'Teammate',
  'Engineering Peer',
  'Training Attendee',
  'Product User',
  'Manager / Mentor',
]

export const PROFILE_PLATFORM_PRESETS = [
  {
    platform: 'linkedin',
    label: 'LinkedIn',
    placeholder: '@username, in/username or full URL',
  },
  {
    platform: 'github',
    label: 'GitHub',
    placeholder: '@username or full URL',
  },
  {
    platform: 'x',
    label: 'X (Twitter)',
    placeholder: '@handle or full URL',
  },
  {
    platform: 'instagram',
    label: 'Instagram',
    placeholder: '@handle or full URL',
  },
  {
    platform: 'website',
    label: 'Website',
    placeholder: 'yourwebsite.com or full URL',
  },
  {
    platform: 'threads',
    label: 'Threads',
    placeholder: '@handle or full URL',
  },
  {
    platform: 'youtube',
    label: 'YouTube',
    placeholder: '@channel or full URL',
  },
  {
    platform: 'gitlab',
    label: 'GitLab',
    placeholder: '@username or full URL',
  },
]

export function isDisallowedHostname(hostname) {
  const host = String(hostname || '').toLowerCase().trim()
  if (!host) return true
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }
  // Reject IPv6 brackets and raw IPv4 addresses
  if (host.startsWith('[') || host.includes(':')) return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true
  if (!host.includes('.')) return true
  const tld = host.split('.').pop()
  if (!tld || tld.length < 2) return true
  return false
}

export function cleanPathSegments(pathname) {
  return String(pathname || '')
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
}

export function isPlaceholderOrMissingAvatar(url, platform = '') {
  if (!url || typeof url !== 'string') return true
  const trimmed = url.trim()
  if (!trimmed) return true
  if (trimmed.startsWith('data:image/')) {
    return trimmed.startsWith('data:image/svg')
  }

  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return true
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true

  const lower = trimmed.toLowerCase()
  const pathLower = parsed.pathname.toLowerCase()
  const hostLower = parsed.hostname.toLowerCase()

  // Reject vector icons, favicons, and generic brand graphics
  if (
    pathLower.endsWith('.svg') ||
    pathLower.endsWith('.ico') ||
    pathLower.includes('/favicon')
  ) {
    return true
  }

  const placeholderMarkers = [
    'ghost_person',
    'ghost-person',
    'default_profile',
    'default-profile',
    'identicon',
    'placeholder',
    'default-avatar',
    'default_avatar',
    'no-avatar',
    'no_avatar',
    'no-photo',
    'no_photo',
    'blank_profile',
    'blank-profile',
    'avatar-default',
    'avatar_default',
    'mystery-man',
    'mystery_man',
    'silhouette',
    'anonymous',
    'fallback',
    'generic-avatar',
    'generic_avatar',
    'd=mp',
    'd=mm',
    'd=identicon',
    'd=retro',
    'd=blank',
    'd=robohash',
    'd=wavatar',
    'd=monsterid',
    'static.licdn.com',
    'licdn.com/sc/',
    'linkedin-bug',
    'linkedin_logo',
    'linkedin-logo',
    'abs.twimg.com/sticky/default_profile_images',
    'abs.twimg.com/responsive-web',
    'abs.twimg.com/rweb',
    'twitter_logo',
    'twitter-logo',
    'x-logo',
    'x_logo',
    'static.cdninstagram.com',
    '44884218_345707102882519',
    'instagram_logo',
    'instagram-logo',
    'github.githubassets.com',
    'opengraph.githubassets.com',
    'identicons.github.com',
    'ibytedtos.com',
    'tiktok-logo',
    'tiktok_logo',
    'poster-square',
    'static.xx.fbcdn.net',
    '/rsrc.php/',
    'fb_icon',
    'facebook-logo',
    'telegram.org/img/',
    's.pinimg.com/images/',
    'default_open_graph',
    'user-default-pictures',
    '1*dmbnkd5d-u45r44go_cf0g',
    's.ytimg.com',
    'youtube.com/img/',
    'yt_1200.png',
    'redditstatic.com/avatars/defaults',
    'snoovatar',
    'threads_logo',
    'threads-logo',
    'unavatar.io/fallback',
    'profile-displaybackgroundimage',
    'company-logo_',
    'aero-v1',
    'default_profile_normal',
    'default_profile_200x200',
    'default_profile_400x400',
    '11906329_960233084022564',
    'safe_image.php',
    '/a/default-user',
    'a/default',
    'unnamed.jpg',
    'avatars.githubusercontent.com/u/10137',
  ]

  if (placeholderMarkers.some((marker) => lower.includes(marker))) {
    return true
  }

  // Platform-specific strict checks so we never grab a platform's brand logo or empty shell
  if (platform === 'linkedin') {
    if (
      !hostLower.endsWith('media.licdn.com') ||
      pathLower.includes('profile-displaybackgroundimage') ||
      pathLower.includes('company-logo') ||
      pathLower.includes('ghost') ||
      pathLower.includes('sc/h/') ||
      pathLower.includes('aero-v1')
    ) {
      return true
    }
  } else if (platform === 'x') {
    if (
      !hostLower.endsWith('pbs.twimg.com') ||
      !pathLower.includes('/profile_images/')
    ) {
      return true
    }
  } else if (platform === 'github') {
    if (
      !hostLower.endsWith('avatars.githubusercontent.com') ||
      pathLower.startsWith('/u/10137')
    ) {
      return true
    }
  } else if (platform === 'instagram' || platform === 'threads') {
    if (
      (!hostLower.includes('cdninstagram.com') &&
        !hostLower.includes('fbcdn.net')) ||
      hostLower.startsWith('static.')
    ) {
      return true
    }
  } else if (platform === 'facebook') {
    if (
      !hostLower.includes('fbcdn.net') ||
      hostLower.startsWith('static.')
    ) {
      return true
    }
  } else if (platform === 'tiktok') {
    if (!hostLower.includes('tiktokcdn')) {
      return true
    }
  } else if (platform === 'telegram') {
    if (
      !hostLower.includes('telesco.pe') &&
      !hostLower.includes('cdn-telegram.org')
    ) {
      return true
    }
  } else if (platform === 'youtube') {
    if (
      (!hostLower.endsWith('yt3.googleusercontent.com') &&
        !hostLower.endsWith('yt3.ggpht.com')) ||
      pathLower.includes('default-user') ||
      pathLower.includes('a/default')
    ) {
      return true
    }
  } else if (platform === 'twitch') {
    if (!hostLower.endsWith('jtvnw.net')) {
      return true
    }
  } else if (platform === 'bluesky') {
    if (!hostLower.endsWith('cdn.bsky.app')) {
      return true
    }
  }

  return false
}

export const MY_REVIEWS_STORAGE_KEY = 'sji_my_reviews_v1'
export const REVIEW_EDIT_WINDOW_MS = 5 * 60 * 1000 // 5 minutes

export function saveMyReviewSession(reviewId, editToken, createdAt) {
  if (typeof window === 'undefined' || !reviewId || !editToken) return
  try {
    const existing = getMyReviewSessions()
    const createdMs = createdAt ? new Date(createdAt).getTime() : Date.now()
    const expiresAt = new Date(createdMs + REVIEW_EDIT_WINDOW_MS).toISOString()
    existing[reviewId] = {
      editToken,
      expiresAt,
      createdAt: new Date(createdMs).toISOString(),
    }
    window.localStorage.setItem(MY_REVIEWS_STORAGE_KEY, JSON.stringify(existing))
  } catch {
    // Ignore storage quota or access errors
  }
}

export function getMyReviewSessions() {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(MY_REVIEWS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const now = Date.now()
    const valid = {}
    for (const [id, data] of Object.entries(parsed)) {
      if (
        data?.expiresAt &&
        new Date(data.expiresAt).getTime() > now &&
        data?.editToken
      ) {
        valid[id] = data
      }
    }
    return valid
  } catch {
    return {}
  }
}

export function removeMyReviewSession(reviewId) {
  if (typeof window === 'undefined' || !reviewId) return
  try {
    const existing = getMyReviewSessions()
    delete existing[reviewId]
    window.localStorage.setItem(MY_REVIEWS_STORAGE_KEY, JSON.stringify(existing))
  } catch {
    // Ignore
  }
}

export function formatRemainingSeconds(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const mins = Math.floor(s / 60)
  const secs = s % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function classifyProfileUrl(rawUrl, customLabel = '', platformHint = '') {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.length > MAX_PROFILE_URL_LENGTH) return null
  if (/[\s<>"'`\\]/.test(trimmed)) return null

  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    if (scheme !== 'http' && scheme !== 'https') {
      return null
    }
  }

  let candidate = trimmed
  let explicitPlatform = String(platformHint || '').toLowerCase().trim()

  // Match optional prefix like "github:username", "gh:username", "x:handle", "linkedin:in/handle"
  const prefixMatch = candidate.match(
    /^(github|gh|linkedin|in|x|twitter|instagram|ig|threads|youtube|yt|gitlab|tiktok|telegram|tg|bluesky|bsky):(.+)$/i
  )
  if (prefixMatch) {
    const p = prefixMatch[1].toLowerCase()
    const rest = prefixMatch[2].trim()
    if (p === 'gh' || p === 'github') explicitPlatform = 'github'
    else if (p === 'in' || p === 'linkedin') explicitPlatform = 'linkedin'
    else if (p === 'x' || p === 'twitter') explicitPlatform = 'x'
    else if (p === 'ig' || p === 'instagram') explicitPlatform = 'instagram'
    else if (p === 'threads') explicitPlatform = 'threads'
    else if (p === 'yt' || p === 'youtube') explicitPlatform = 'youtube'
    else if (p === 'gitlab') explicitPlatform = 'gitlab'
    else if (p === 'tiktok') explicitPlatform = 'tiktok'
    else if (p === 'tg' || p === 'telegram') explicitPlatform = 'telegram'
    else if (p === 'bsky' || p === 'bluesky') explicitPlatform = 'bluesky'
    candidate = rest
  }

  // Handle direct username input (e.g. "@username", "in/username", or simple handles)
  const isLinkedInSub = /^in\/[a-zA-Z0-9._-]+$/i
  const isHandlePattern = /^@?[a-zA-Z0-9._-]+$/

  if (
    !schemeMatch &&
    (candidate.startsWith('@') ||
      isLinkedInSub.test(candidate) ||
      (isHandlePattern.test(candidate) && !candidate.includes('.')))
  ) {
    const cleanHandle = candidate.replace(/^@/, '').trim()
    const targetPlatform =
      explicitPlatform ||
      (isLinkedInSub.test(candidate)
        ? 'linkedin'
        : candidate.startsWith('@')
          ? 'x'
          : 'github')

    if (targetPlatform === 'linkedin') {
      candidate = `https://linkedin.com/in/${cleanHandle.replace(/^in\//i, '')}`
    } else if (targetPlatform === 'github') {
      candidate = `https://github.com/${cleanHandle}`
    } else if (targetPlatform === 'x' || targetPlatform === 'twitter') {
      candidate = `https://x.com/${cleanHandle}`
    } else if (targetPlatform === 'instagram') {
      candidate = `https://instagram.com/${cleanHandle}`
    } else if (targetPlatform === 'threads') {
      candidate = `https://threads.net/@${cleanHandle}`
    } else if (targetPlatform === 'youtube') {
      candidate = `https://youtube.com/@${cleanHandle}`
    } else if (targetPlatform === 'tiktok') {
      candidate = `https://tiktok.com/@${cleanHandle}`
    } else if (targetPlatform === 'telegram') {
      candidate = `https://t.me/${cleanHandle}`
    } else if (targetPlatform === 'gitlab') {
      candidate = `https://gitlab.com/${cleanHandle}`
    } else if (targetPlatform === 'bluesky') {
      candidate = `https://bsky.app/profile/${cleanHandle.includes('.') ? cleanHandle : `${cleanHandle}.bsky.social`}`
    } else {
      candidate = `https://${cleanHandle}`
    }
  } else if (!schemeMatch) {
    candidate = `https://${candidate}`
  }

  let parsed
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  if (parsed.username || parsed.password) {
    return null
  }
  if (isDisallowedHostname(parsed.hostname)) {
    return null
  }

  const cleanHost = parsed.hostname.replace(/^www\./i, '').toLowerCase()
  const segments = cleanPathSegments(parsed.pathname)
  const firstSeg = segments[0] || ''
  const secondSeg = segments[1] || ''
  const explicitLabel =
    typeof customLabel === 'string' ? customLabel.trim().slice(0, 32) : ''

  let platform = 'website'
  let label = 'Website'
  let handle = cleanHost

  if (cleanHost === 'linkedin.com' || cleanHost.endsWith('.linkedin.com')) {
    platform = 'linkedin'
    label = 'LinkedIn'
    if ((firstSeg === 'in' || firstSeg === 'company') && secondSeg) {
      handle = `/${firstSeg}/${secondSeg}`
    } else if (firstSeg) {
      handle = `/${firstSeg}`
    }
  } else if (cleanHost === 'github.com' || cleanHost.endsWith('.github.com')) {
    platform = 'github'
    label = 'GitHub'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (
    cleanHost === 'x.com' ||
    cleanHost === 'twitter.com' ||
    cleanHost.endsWith('.twitter.com')
  ) {
    platform = 'x'
    label = 'X'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'instagram.com' || cleanHost.endsWith('.instagram.com')) {
    platform = 'instagram'
    label = 'Instagram'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (
    cleanHost === 'youtube.com' ||
    cleanHost === 'm.youtube.com' ||
    cleanHost === 'youtu.be'
  ) {
    platform = 'youtube'
    label = 'YouTube'
    handle = firstSeg ? firstSeg : cleanHost
  } else if (
    cleanHost === 'facebook.com' ||
    cleanHost === 'm.facebook.com' ||
    cleanHost === 'fb.com'
  ) {
    platform = 'facebook'
    label = 'Facebook'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'tiktok.com' || cleanHost.endsWith('.tiktok.com')) {
    platform = 'tiktok'
    label = 'TikTok'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'threads.net' || cleanHost === 'threads.com') {
    platform = 'threads'
    label = 'Threads'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'bsky.app') {
    platform = 'bluesky'
    label = 'Bluesky'
    handle =
      firstSeg === 'profile' && secondSeg
        ? `@${secondSeg.replace(/^@/, '')}`
        : firstSeg
          ? `@${firstSeg.replace(/^@/, '')}`
          : cleanHost
  } else if (cleanHost === 't.me' || cleanHost === 'telegram.me') {
    platform = 'telegram'
    label = 'Telegram'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) {
    platform = 'medium'
    label = 'Medium'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'twitch.tv' || cleanHost.endsWith('.twitch.tv')) {
    platform = 'twitch'
    label = 'Twitch'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'reddit.com' || cleanHost.endsWith('.reddit.com')) {
    platform = 'reddit'
    label = 'Reddit'
    handle =
      (firstSeg === 'u' || firstSeg === 'user') && secondSeg
        ? `u/${secondSeg}`
        : firstSeg || cleanHost
  } else if (cleanHost === 'gitlab.com') {
    platform = 'gitlab'
    label = 'GitLab'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'dev.to') {
    platform = 'devto'
    label = 'DEV'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'pinterest.com' || cleanHost.endsWith('.pinterest.com')) {
    platform = 'pinterest'
    label = 'Pinterest'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  } else if (cleanHost === 'snapchat.com' || cleanHost.endsWith('.snapchat.com')) {
    platform = 'snapchat'
    label = 'Snapchat'
    handle =
      firstSeg === 'add' && secondSeg
        ? `@${secondSeg}`
        : firstSeg
          ? `@${firstSeg.replace(/^@/, '')}`
          : cleanHost
  } else if (
    cleanHost === 'behance.net' ||
    cleanHost === 'dribbble.com' ||
    cleanHost === 'figma.com' ||
    cleanHost === 'read.cv' ||
    cleanHost === 'bento.me' ||
    cleanHost === 'linktr.ee' ||
    cleanHost.endsWith('.substack.com') ||
    cleanHost === 'substack.com'
  ) {
    platform = 'portfolio'
    label =
      cleanHost === 'behance.net'
        ? 'Behance'
        : cleanHost === 'dribbble.com'
          ? 'Dribbble'
          : cleanHost === 'figma.com'
            ? 'Figma'
            : cleanHost === 'read.cv'
              ? 'Read.cv'
              : cleanHost === 'bento.me'
                ? 'Bento'
                : cleanHost === 'linktr.ee'
                  ? 'Linktree'
                  : 'Substack'
    handle = firstSeg ? `@${firstSeg.replace(/^@/, '')}` : cleanHost
  }

  if (explicitLabel && platform === 'website') {
    label = explicitLabel
  }

  const display =
    platform === 'website'
      ? segments.length > 0 && segments[0].length <= 24
        ? `${cleanHost}/${segments[0]}`
        : cleanHost
      : `${label} · ${handle}`

  return {
    url: parsed.toString(),
    platform,
    label,
    handle,
    display,
  }
}

export function normalizeProfileLinks(rawProfiles = []) {
  if (!Array.isArray(rawProfiles)) {
    return { profiles: [], invalidUrls: [] }
  }

  const profiles = []
  const invalidUrls = []
  const seenUrls = new Set()

  for (const entry of rawProfiles) {
    const rawUrl =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object'
          ? entry.url || entry.username || ''
          : ''
    const customLabel =
      entry && typeof entry === 'object' ? entry.label || '' : ''
    const platformHint =
      entry && typeof entry === 'object' ? entry.platform || '' : ''

    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      continue
    }

    const classified = classifyProfileUrl(rawUrl, customLabel, platformHint)
    if (!classified) {
      invalidUrls.push(rawUrl.trim())
      continue
    }

    const dedupeKey = classified.url.replace(/\/+$/, '').toLowerCase()
    if (seenUrls.has(dedupeKey)) {
      continue
    }
    seenUrls.add(dedupeKey)
    profiles.push(classified)

    if (profiles.length >= MAX_PROFILES_PER_REVIEW) {
      break
    }
  }

  return { profiles, invalidUrls }
}

export function computeReviewsSummary(reviews = []) {
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  const byTarget = {}
  let totalCount = 0
  let totalRating = 0
  let verifiedCount = 0

  for (const review of reviews) {
    if (!review) continue
    const rating = Number(review.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue

    totalCount += 1
    totalRating += rating
    distribution[rating] = (distribution[rating] || 0) + 1
    if (review.verified) {
      verifiedCount += 1
    }

    const targetKey =
      review.targetType === 'overall' || review.targetId === 'overall'
        ? 'overall'
        : String(review.targetId || 'overall')

    if (!byTarget[targetKey]) {
      byTarget[targetKey] = {
        count: 0,
        totalRating: 0,
        average: 0,
      }
    }
    byTarget[targetKey].count += 1
    byTarget[targetKey].totalRating += rating
  }

  Object.keys(byTarget).forEach((key) => {
    const entry = byTarget[key]
    entry.average =
      entry.count > 0
        ? Number((entry.totalRating / entry.count).toFixed(1))
        : 0
  })

  return {
    totalCount,
    verifiedCount,
    averageRating:
      totalCount > 0 ? Number((totalRating / totalCount).toFixed(1)) : 0,
    distribution,
    byTarget,
  }
}

export function getReviewerInitials(name = '') {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 'RV'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0] || ''}${words[words.length - 1][0] || ''}`.toUpperCase()
}

export function formatReviewDate(isoDate) {
  if (!isoDate) return ''
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) return ''
  try {
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
  } catch {
    return isoDate.slice(0, 10)
  }
}

export function buildInviteUrl(origin = '', code = '', targetId = '') {
  const base = String(origin || '').replace(/\/+$/, '')
  const params = new URLSearchParams()
  if (code) params.set('invite', String(code).trim())
  if (targetId && targetId !== 'overall') {
    params.set('reviewTarget', String(targetId).trim())
  }
  const query = params.toString()
  return `${base}/?${query}#reviews`
}

export function buildProjectReviewUrl(origin = '', projectId = '') {
  const base = String(origin || '').replace(/\/+$/, '')
  const params = new URLSearchParams()
  if (projectId) params.set('reviewTarget', String(projectId).trim())
  return `${base}/?${params.toString()}#reviews`
}

export function buildProjectDirectUrl(origin = '', projectId = '') {
  const base = String(origin || '').replace(/\/+$/, '')
  return projectId ? `${base}/#project-${encodeURIComponent(projectId)}` : `${base}/#projects`
}

export function normalizePhoneForLinks(phone = '') {
  const raw = String(phone || '').trim()
  if (!raw) return { whatsappDigits: '', tel: '' }
  const hasPlus = raw.startsWith('+')
  const digits = raw.replace(/\D+/g, '')
  if (!digits) return { whatsappDigits: '', tel: '' }
  return {
    whatsappDigits: digits,
    tel: hasPlus ? `+${digits}` : digits,
  }
}

export function composeReviewInviteMessage({
  recipientName = '',
  serviceOffered = '',
  projectTitle = '',
  targetType = '',
  inviteUrl = '',
  senderName = 'Samuel John-Ibro',
  brandName = 'chomkaTECH™',
  relationship = '',
} = {}) {
  const cleanName = String(recipientName || '').trim()
  const firstName = cleanName ? cleanName.split(/\s+/)[0] : ''
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,'
  const cleanService = String(serviceOffered || '').trim()
  const cleanProject = String(projectTitle || '').trim()
  const isProject = targetType === 'project' && Boolean(cleanProject)

  let workContext = 'our recent collaboration together'
  if (cleanService && isProject) {
    workContext = `${cleanService} on ${cleanProject}`
  } else if (cleanService) {
    workContext = cleanService
  } else if (isProject) {
    workContext = `${cleanProject}`
  } else if (relationship) {
    workContext = `working together (${relationship})`
  }

  const subjectTarget = cleanService || (isProject ? cleanProject : 'our work together')
  const subject = `Quick request: Rate & review ${subjectTarget} — ${senderName}`

  const linkLine = inviteUrl || '[Invite link will appear here]'

  const emailBody = [
    greeting,
    '',
    `Thank you again for trusting me with ${workContext}. It was a genuine pleasure working with you.`,
    '',
    `If you have a quick minute, could you please rate your experience (1–5 stars) and share a short review of ${cleanService ? 'the service I provided' : isProject ? cleanProject : 'our work together'}? Your feedback helps future clients and collaborators understand what it is like to work with ${brandName}.`,
    '',
    `Use your verified 1-click review link below (no account or login required — your verified badge is applied automatically):`,
    linkLine,
    '',
    `Warm regards,`,
    `${senderName} · ${brandName}`,
  ].join('\n')

  const shortMessage = [
    `${greeting} Thank you again for working with me on ${workContext}!`,
    `If you have a minute, please rate & leave a quick review via your verified link (no login needed): ${linkLine}`,
    `— ${senderName}`,
  ].join('\n\n')

  return {
    subject,
    emailBody,
    shortMessage,
  }
}

export function parseRecipientNames(rawInput = '') {
  if (Array.isArray(rawInput)) {
    return rawInput.map((s) => String(s || '').trim()).filter(Boolean)
  }
  return String(rawInput || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function composeBatchReviewInviteMessages({
  names = [],
  serviceOffered = '',
  projectTitle = '',
  targetType = '',
  inviteUrl = '',
  senderName = 'Samuel John-Ibro',
  brandName = 'chomkaTECH™',
  relationship = '',
} = {}) {
  const parsedNames = parseRecipientNames(names)
  if (parsedNames.length === 0) {
    return [
      composeReviewInviteMessage({
        recipientName: '',
        serviceOffered,
        projectTitle,
        targetType,
        inviteUrl,
        senderName,
        brandName,
        relationship,
      }),
    ]
  }

  return parsedNames.map((name) =>
    composeReviewInviteMessage({
      recipientName: name,
      serviceOffered,
      projectTitle,
      targetType,
      inviteUrl,
      senderName,
      brandName,
      relationship,
    })
  )
}

export function composeProjectShareMessage({
  projectTitle = '',
  projectUrl = '',
  reviewUrl = '',
  portfolioProjectUrl = '',
  senderName = 'Samuel John-Ibro',
  recipientName = '',
} = {}) {
  const title = String(projectTitle || '').trim() || 'this project'
  const cleanReviewUrl = String(reviewUrl || '').trim()
  const cleanDirectUrl = String(projectUrl || portfolioProjectUrl || '').trim()
  const cleanName = String(recipientName || '').trim()
  const firstName = cleanName ? cleanName.split(/\s+/)[0] : ''
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,'

  const welcomeHeadline = firstName
    ? `Welcome ${firstName}! Share your review for ${title}`
    : `Welcome! Share your review for ${title}`

  const welcomeText = firstName
    ? `Hi ${firstName}, thank you for your work and collaboration on ${title} with ${senderName}. Please take a quick minute to rate it and leave your review — no login required.`
    : `Thank you for checking out ${title} by ${senderName}. If you've used it or worked on it, please take a moment to rate it and leave a review — no login required.`

  const lines = [
    `${greeting} You're warmly invited to rate and share your review for "${title}" by ${senderName}.`,
    '',
    `Leave your rating & review here (no login required):`,
    cleanReviewUrl,
  ]

  if (cleanDirectUrl && cleanDirectUrl !== cleanReviewUrl) {
    lines.push('', `View ${title} directly:`, cleanDirectUrl)
  }

  lines.push('', `Thank you for your feedback!`, `— ${senderName}`)

  const shareMessage = lines.join('\n')
  const subject = firstName
    ? `${firstName}, share your review for ${title} — ${senderName}`
    : `Share your review for ${title} — ${senderName}`

  return {
    recipientName: cleanName,
    firstName,
    welcomeHeadline,
    welcomeText,
    subject,
    shareMessage,
    reviewUrl: cleanReviewUrl,
    directUrl: cleanDirectUrl,
  }
}

export function composeBatchProjectShareMessages({
  names = [],
  projectTitle = '',
  projectUrl = '',
  reviewUrl = '',
  portfolioProjectUrl = '',
  senderName = 'Samuel John-Ibro',
} = {}) {
  const parsedNames = parseRecipientNames(names)
  if (parsedNames.length === 0) {
    return [
      composeProjectShareMessage({
        projectTitle,
        projectUrl,
        reviewUrl,
        portfolioProjectUrl,
        senderName,
        recipientName: '',
      }),
    ]
  }

  return parsedNames.map((name) =>
    composeProjectShareMessage({
      projectTitle,
      projectUrl,
      reviewUrl,
      portfolioProjectUrl,
      senderName,
      recipientName: name,
    })
  )
}

export function formatMailtoUrl({ email = '', subject = '', body = '' } = {}) {
  const to = encodeURIComponent(String(email || '').trim())
  const params = new URLSearchParams()
  if (subject) params.set('subject', subject)
  if (body) params.set('body', body)
  return `mailto:${to}?${params.toString()}`
}

export function formatWhatsappUrl({ phone = '', message = '' } = {}) {
  const { whatsappDigits } = normalizePhoneForLinks(phone)
  const textParam = encodeURIComponent(String(message || ''))
  if (whatsappDigits) {
    return `https://wa.me/${whatsappDigits}?text=${textParam}`
  }
  return `https://wa.me/?text=${textParam}`
}

export function formatSmsUrl({ phone = '', message = '' } = {}) {
  const { tel } = normalizePhoneForLinks(phone)
  const encodedBody = encodeURIComponent(String(message || ''))
  return tel ? `sms:${tel}?body=${encodedBody}` : `sms:?body=${encodedBody}`
}

/**
 * Derive grouped review metrics and comments list for a single project.
 */
export function getProjectReviewMeta(projectId, reviews = [], reviewsByTarget = {}) {
  const reviewStats = reviewsByTarget?.[projectId] || null
  const projectReviews = (reviews || []).filter(
    (review) =>
      review && review.targetType === 'project' && review.targetId === projectId
  )
  const reviewCount = projectReviews.length || reviewStats?.count || 0
  const averageRating =
    reviewStats?.average ||
    (projectReviews.length > 0
      ? Number(
          (
            projectReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
            projectReviews.length
          ).toFixed(1)
        )
      : 0)

  return { projectReviews, reviewCount, averageRating }
}
