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
    platform: 'instagram',
    label: 'Instagram',
    urlPrefix: 'instagram.com/',
    placeholder: 'username (e.g. samuel.john)',
    example: 'samuel.john',
    quick: true,
  },
  {
    platform: 'linkedin',
    label: 'LinkedIn',
    urlPrefix: 'linkedin.com/in/',
    placeholder: 'username or in/username',
    example: 'samuel-john-ibro',
    quick: true,
  },
  {
    platform: 'x',
    label: 'X (Twitter)',
    urlPrefix: 'x.com/',
    placeholder: 'handle (e.g. samuel_dev)',
    example: 'samuel_dev',
    quick: true,
  },
  {
    platform: 'github',
    label: 'GitHub',
    urlPrefix: 'github.com/',
    placeholder: 'username (e.g. samueljohnibro)',
    example: 'samueljohnibro',
    quick: true,
  },
  {
    platform: 'tiktok',
    label: 'TikTok',
    urlPrefix: 'tiktok.com/@',
    placeholder: 'username (e.g. samuel.studio)',
    example: 'samuel.studio',
    quick: true,
  },
  {
    platform: 'facebook',
    label: 'Facebook',
    urlPrefix: 'facebook.com/',
    placeholder: 'username (e.g. samuel.john)',
    example: 'samuel.john',
    quick: true,
  },
  {
    platform: 'youtube',
    label: 'YouTube',
    urlPrefix: 'youtube.com/@',
    placeholder: 'handle (e.g. chomkatech)',
    example: 'chomkatech',
    quick: true,
  },
  {
    platform: 'threads',
    label: 'Threads',
    urlPrefix: 'threads.net/@',
    placeholder: 'username (e.g. samuel.john)',
    example: 'samuel.john',
    quick: true,
  },
  {
    platform: 'website',
    label: 'Website',
    urlPrefix: 'https://',
    placeholder: 'yourdomain.com',
    example: 'samueljohnibro.dev',
    quick: true,
  },
  {
    platform: 'telegram',
    label: 'Telegram',
    urlPrefix: 't.me/',
    placeholder: 'username (e.g. samuel_dev)',
    example: 'samuel_dev',
    quick: false,
  },
  {
    platform: 'snapchat',
    label: 'Snapchat',
    urlPrefix: 'snapchat.com/add/',
    placeholder: 'username (e.g. samuel.j)',
    example: 'samuel.j',
    quick: false,
  },
  {
    platform: 'bluesky',
    label: 'Bluesky',
    urlPrefix: 'bsky.app/profile/',
    placeholder: 'handle (e.g. alice or alice.dev)',
    example: 'alice.bsky.social',
    quick: false,
  },
  {
    platform: 'reddit',
    label: 'Reddit',
    urlPrefix: 'reddit.com/u/',
    placeholder: 'username (e.g. samuel_dev)',
    example: 'samuel_dev',
    quick: false,
  },
  {
    platform: 'gitlab',
    label: 'GitLab',
    urlPrefix: 'gitlab.com/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'twitch',
    label: 'Twitch',
    urlPrefix: 'twitch.tv/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'medium',
    label: 'Medium',
    urlPrefix: 'medium.com/@',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'pinterest',
    label: 'Pinterest',
    urlPrefix: 'pinterest.com/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'devto',
    label: 'DEV',
    urlPrefix: 'dev.to/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'dribbble',
    label: 'Dribbble',
    urlPrefix: 'dribbble.com/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'behance',
    label: 'Behance',
    urlPrefix: 'behance.net/',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
  {
    platform: 'substack',
    label: 'Substack',
    urlPrefix: 'substack.com/@',
    placeholder: 'username (e.g. samuel)',
    example: 'samuel',
    quick: false,
  },
]

const PROFILE_PREFIX_ALIASES = {
  instagram: 'instagram',
  ig: 'instagram',
  linkedin: 'linkedin',
  in: 'linkedin',
  github: 'github',
  gh: 'github',
  x: 'x',
  twitter: 'x',
  tiktok: 'tiktok',
  tt: 'tiktok',
  facebook: 'facebook',
  fb: 'facebook',
  threads: 'threads',
  youtube: 'youtube',
  yt: 'youtube',
  telegram: 'telegram',
  tg: 'telegram',
  snapchat: 'snapchat',
  snap: 'snapchat',
  bluesky: 'bluesky',
  bsky: 'bluesky',
  reddit: 'reddit',
  gitlab: 'gitlab',
  medium: 'medium',
  twitch: 'twitch',
  pinterest: 'pinterest',
  devto: 'devto',
  dev: 'devto',
  dribbble: 'dribbble',
  behance: 'behance',
  substack: 'substack',
}

const KNOWN_SOCIAL_HOSTS = new Set([
  'instagram.com',
  'instagr.am',
  'linkedin.com',
  'github.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'facebook.com',
  'm.facebook.com',
  'fb.com',
  'fb.me',
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
  'threads.net',
  'threads.com',
  'bsky.app',
  't.me',
  'telegram.me',
  'medium.com',
  'twitch.tv',
  'reddit.com',
  'gitlab.com',
  'dev.to',
  'pinterest.com',
  'snapchat.com',
  'behance.net',
  'dribbble.com',
  'figma.com',
  'read.cv',
  'bento.me',
  'linktr.ee',
  'substack.com',
])

const SHORTHAND_SUBPATH_PREFIXES = new Set([
  'in',
  'company',
  'u',
  'user',
  'add',
  'c',
  'channel',
  'profile',
])

const SHORTHAND_PREFIX_RE =
  /^(instagram|ig|linkedin|in|github|gh|x|twitter|tiktok|tt|facebook|fb|threads|youtube|yt|telegram|tg|snapchat|snap|bluesky|bsky|reddit|gitlab|medium|twitch|pinterest|devto|dev|dribbble|behance|substack):(.+)$/i

const LABEL_TO_PLATFORM = {
  instagram: 'instagram',
  linkedin: 'linkedin',
  x: 'x',
  'x (twitter)': 'x',
  twitter: 'x',
  github: 'github',
  tiktok: 'tiktok',
  facebook: 'facebook',
  youtube: 'youtube',
  threads: 'threads',
  telegram: 'telegram',
  snapchat: 'snapchat',
  bluesky: 'bluesky',
  reddit: 'reddit',
  gitlab: 'gitlab',
  twitch: 'twitch',
  medium: 'medium',
  pinterest: 'pinterest',
  dev: 'devto',
  'dev.to': 'devto',
  devto: 'devto',
  dribbble: 'dribbble',
  behance: 'behance',
  substack: 'substack',
}

const MOBILE_TRACKING_QUERY_PARAMS = new Set([
  'igsh',
  'igshid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'mibextid',
  'fbclid',
  's',
  't',
  '_t',
  '_r',
  'si',
  'ref',
  'src',
])

const LINKEDIN_RESERVED_PATHS = new Set([
  'in',
  'company',
  'school',
  'showcase',
  'pub',
  'feed',
  'jobs',
  'learning',
  'sales',
  'talent',
  'pulse',
  'groups',
  'events',
  'messaging',
  'notifications',
  'mynetwork',
  'help',
  'about',
  'legal',
  'authwall',
  'login',
  'signup',
  'uas',
])

const TIKTOK_RESERVED_PATHS = new Set([
  'explore',
  'following',
  'live',
  'friends',
  'upload',
  'login',
  'signup',
  'about',
  'tag',
  'music',
  'discover',
  'messages',
  'settings',
  'business',
  'legal',
])

const THREADS_RESERVED_PATHS = new Set([
  'login',
  'search',
  'activity',
  'about',
  'settings',
  'privacy',
  'terms',
])

const YOUTUBE_RESERVED_PATHS = new Set([
  'watch',
  'shorts',
  'playlist',
  'results',
  'feed',
  'channel',
  'c',
  'user',
  'live',
  'gaming',
  'about',
  'premium',
  'music',
  'kids',
  'tv',
  'howyoutubeworks',
  'account',
])

const SNAPCHAT_RESERVED_PATHS = new Set([
  'add',
  'discover',
  'spotlight',
  't',
  'lens',
  'about',
  'download',
  'support',
  'safety',
  'privacy',
])

const REDDIT_RESERVED_PATHS = new Set([
  'r',
  'u',
  'user',
  'submit',
  'search',
  'login',
  'register',
  'about',
  'prefs',
  'message',
  'chat',
  'coins',
  'premium',
  'explore',
  'popular',
  'all',
  'wiki',
])

const BLUESKY_RESERVED_PATHS = new Set([
  'profile',
  'search',
  'feeds',
  'lists',
  'settings',
  'notifications',
  'messages',
  'about',
  'intent',
])

const MEDIUM_RESERVED_PATHS = new Set([
  'm',
  'me',
  'p',
  'tag',
  'tags',
  'topics',
  'search',
  'about',
  'plans',
  'membership',
  'partner-program',
  'creators',
  'jobs-at-medium',
])

const SUBSTACK_RESERVED_PATHS = new Set([
  'home',
  'inbox',
  'browse',
  'about',
  'sign-in',
  'app',
  'notes',
  'chat',
  'leaderboard',
  'publish',
])

export function resolvePlatformFromLabel(label = '') {
  if (typeof label !== 'string') return ''
  const key = label.trim().toLowerCase()
  return LABEL_TO_PLATFORM[key] || ''
}

function isKnownPlatformHost(host = '') {
  const clean = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
  if (!clean) return false
  if (KNOWN_SOCIAL_HOSTS.has(clean)) return true
  if (
    clean.endsWith('.substack.com') ||
    clean.endsWith('.medium.com') ||
    clean.endsWith('.linkedin.com') ||
    clean.endsWith('.instagram.com') ||
    clean.endsWith('.github.com') ||
    clean.endsWith('.tiktok.com') ||
    clean.endsWith('.facebook.com') ||
    clean.endsWith('.twitter.com') ||
    clean.endsWith('.twitch.tv') ||
    clean.endsWith('.reddit.com') ||
    clean.endsWith('.pinterest.com') ||
    clean.endsWith('.snapchat.com')
  ) {
    return true
  }
  return false
}

export function getProfilePlatformPreset(platform = 'instagram') {
  const target = String(platform || '').toLowerCase().trim()
  return (
    PROFILE_PLATFORM_PRESETS.find((preset) => preset.platform === target) ||
    PROFILE_PLATFORM_PRESETS[0]
  )
}

export function looksLikeFullOrDomainUrl(rawValue = '') {
  if (typeof rawValue !== 'string') return false
  const trimmed = rawValue.trim()
  if (!trimmed) return false
  if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return true
  if (SHORTHAND_PREFIX_RE.test(trimmed)) return true

  const withoutTrailing = trimmed.replace(/\/+$/, '')
  if (!withoutTrailing || withoutTrailing.startsWith('@')) return false

  const firstSlash = withoutTrailing.indexOf('/')
  const hostCandidate =
    firstSlash === -1 ? withoutTrailing : withoutTrailing.slice(0, firstSlash)

  if (isKnownPlatformHost(hostCandidate)) {
    return true
  }

  if (firstSlash > 0) {
    const firstSegLower = hostCandidate.toLowerCase()
    if (
      !SHORTHAND_SUBPATH_PREFIXES.has(firstSegLower) &&
      !isDisallowedHostname(hostCandidate)
    ) {
      return true
    }
  }

  return false
}

export function extractEditableProfileInput(profile) {
  if (!profile || typeof profile !== 'object') return ''
  const rawUrl = String(profile.url || '').trim()
  if (!rawUrl) return ''
  const platform = String(profile.platform || '').toLowerCase().trim()
  if (!platform || platform === 'website' || platform === 'portfolio') {
    return rawUrl
  }

  try {
    const parsed = new URL(rawUrl)
    if (parsed.search || parsed.hash) return rawUrl
    const segments = cleanPathSegments(parsed.pathname)
    if (segments.length === 0) return rawUrl

    if (platform === 'linkedin') {
      if (segments[0] === 'in' && segments.length === 2) {
        return segments[1].replace(/^@/, '')
      }
      if (segments[0] === 'company' && segments.length === 2) {
        return `company/${segments[1].replace(/^@/, '')}`
      }
      return rawUrl
    }
    if (platform === 'youtube') {
      if (segments.length === 1 && segments[0].startsWith('@')) {
        return segments[0].slice(1)
      }
      if (
        (segments[0] === 'channel' || segments[0] === 'c' || segments[0] === 'user') &&
        segments.length === 2
      ) {
        return `${segments[0]}/${segments[1]}`
      }
      return rawUrl
    }
    if (platform === 'reddit') {
      if ((segments[0] === 'u' || segments[0] === 'user') && segments.length === 2) {
        return segments[1].replace(/^@/, '')
      }
      return rawUrl
    }
    if (platform === 'snapchat') {
      if (segments[0] === 'add' && segments.length === 2) {
        return segments[1].replace(/^@/, '')
      }
      return rawUrl
    }
    if (platform === 'bluesky') {
      if (segments[0] === 'profile' && segments.length === 2) {
        return segments[1].replace(/^@/, '')
      }
      return rawUrl
    }
    if (platform === 'substack') {
      const cleanHost = parsed.hostname.replace(/^www\./i, '').toLowerCase()
      if (cleanHost === 'substack.com' && segments.length === 1) {
        return segments[0].replace(/^@/, '')
      }
      return rawUrl
    }
    if (segments.length === 1) {
      return segments[0].replace(/^@/, '')
    }
  } catch {
    return rawUrl
  }

  return rawUrl
}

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
    '464760996_1254146839119862',
    'instagram_logo',
    'instagram-logo',
    '1594805258216454',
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

function buildCanonicalSocialProfileUrl(targetPlatform, rawCandidate) {
  const withoutEdgeSlashes = String(rawCandidate || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
  const clean = withoutEdgeSlashes.replace(/^@+/, '').trim()
  if (!clean || clean.includes('..') || !/[a-zA-Z0-9]/.test(clean)) {
    return null
  }

  const singleSegRe = /^[a-zA-Z0-9._-]+$/

  if (targetPlatform === 'linkedin') {
    if (/^company\/[a-zA-Z0-9._-]+$/i.test(clean)) {
      return `https://www.linkedin.com/company/${clean.slice('company/'.length)}`
    }
    const slug = clean.replace(/^in\//i, '')
    if (!singleSegRe.test(slug)) return null
    return `https://www.linkedin.com/in/${slug}`
  }

  if (targetPlatform === 'youtube') {
    if (/^(?:channel|c|user)\/[a-zA-Z0-9._-]+$/i.test(clean)) {
      const [prefix, slug] = clean.split('/')
      return `https://www.youtube.com/${prefix.toLowerCase()}/${slug}`
    }
    if (!singleSegRe.test(clean)) return null
    return `https://www.youtube.com/@${clean}`
  }

  if (targetPlatform === 'reddit') {
    const slug = clean.replace(/^(?:u|user)\//i, '')
    if (!singleSegRe.test(slug)) return null
    return `https://www.reddit.com/u/${slug}`
  }

  if (targetPlatform === 'snapchat') {
    const slug = clean.replace(/^add\//i, '')
    if (!singleSegRe.test(slug)) return null
    return `https://www.snapchat.com/add/${slug}`
  }

  if (targetPlatform === 'bluesky') {
    const actor = clean.replace(/^profile\//i, '')
    if (!singleSegRe.test(actor)) return null
    return `https://bsky.app/profile/${actor.includes('.') ? actor : `${actor}.bsky.social`}`
  }

  if (!singleSegRe.test(clean)) return null

  switch (targetPlatform) {
    case 'instagram':
      return `https://www.instagram.com/${clean}/`
    case 'github':
      return `https://github.com/${clean}`
    case 'x':
    case 'twitter':
      return `https://x.com/${clean}`
    case 'tiktok':
      return `https://www.tiktok.com/@${clean}`
    case 'facebook':
      return `https://www.facebook.com/${clean}`
    case 'threads':
      return `https://www.threads.net/@${clean}`
    case 'telegram':
      return `https://t.me/${clean}`
    case 'gitlab':
      return `https://gitlab.com/${clean}`
    case 'medium':
      return `https://medium.com/@${clean}`
    case 'twitch':
      return `https://www.twitch.tv/${clean}`
    case 'pinterest':
      return `https://www.pinterest.com/${clean}`
    case 'devto':
      return `https://dev.to/${clean}`
    case 'dribbble':
      return `https://dribbble.com/${clean}`
    case 'behance':
      return `https://www.behance.net/${clean}`
    case 'substack':
      return `https://substack.com/@${clean}`
    default:
      return null
  }
}

function detectPlatformFromCleanHost(cleanHost = '') {
  if (cleanHost === 'linkedin.com' || cleanHost.endsWith('.linkedin.com')) return 'linkedin'
  if (cleanHost === 'github.com' || cleanHost.endsWith('.github.com')) return 'github'
  if (
    cleanHost === 'x.com' ||
    cleanHost === 'twitter.com' ||
    cleanHost.endsWith('.twitter.com')
  ) {
    return 'x'
  }
  if (
    cleanHost === 'instagram.com' ||
    cleanHost.endsWith('.instagram.com') ||
    cleanHost === 'instagr.am'
  ) {
    return 'instagram'
  }
  if (
    cleanHost === 'youtube.com' ||
    cleanHost === 'm.youtube.com' ||
    cleanHost === 'youtu.be'
  ) {
    return 'youtube'
  }
  if (
    cleanHost === 'facebook.com' ||
    cleanHost === 'm.facebook.com' ||
    cleanHost === 'fb.com' ||
    cleanHost === 'fb.me'
  ) {
    return 'facebook'
  }
  if (cleanHost === 'tiktok.com' || cleanHost.endsWith('.tiktok.com')) return 'tiktok'
  if (cleanHost === 'threads.net' || cleanHost === 'threads.com') return 'threads'
  if (cleanHost === 'bsky.app') return 'bluesky'
  if (cleanHost === 't.me' || cleanHost === 'telegram.me') return 'telegram'
  if (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) return 'medium'
  if (cleanHost === 'twitch.tv' || cleanHost.endsWith('.twitch.tv')) return 'twitch'
  if (cleanHost === 'reddit.com' || cleanHost.endsWith('.reddit.com')) return 'reddit'
  if (cleanHost === 'gitlab.com') return 'gitlab'
  if (cleanHost === 'dev.to') return 'devto'
  if (cleanHost === 'pinterest.com' || cleanHost.endsWith('.pinterest.com')) return 'pinterest'
  if (cleanHost === 'snapchat.com' || cleanHost.endsWith('.snapchat.com')) return 'snapchat'
  if (cleanHost === 'dribbble.com') return 'dribbble'
  if (cleanHost === 'behance.net') return 'behance'
  if (cleanHost === 'substack.com' || cleanHost.endsWith('.substack.com')) return 'substack'
  if (
    cleanHost === 'figma.com' ||
    cleanHost === 'read.cv' ||
    cleanHost === 'bento.me' ||
    cleanHost === 'linktr.ee'
  ) {
    return 'portfolio'
  }
  return 'website'
}

export function classifyProfileUrl(rawUrl, customLabel = '', platformHint = '') {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.length > MAX_PROFILE_URL_LENGTH) return null
  if (/[\s<>"'`\\]/.test(trimmed)) return null

  let candidate = trimmed
  const labelPlatform = resolvePlatformFromLabel(customLabel)
  let explicitPlatform =
    String(platformHint || '').toLowerCase().trim() || labelPlatform

  // Match optional platform shorthand first (e.g. "ig:samuel.john", "github:username", "in/username")
  const prefixMatch = candidate.match(SHORTHAND_PREFIX_RE)
  if (prefixMatch) {
    const p = prefixMatch[1].toLowerCase()
    const rest = prefixMatch[2].trim()
    explicitPlatform = PROFILE_PREFIX_ALIASES[p] || explicitPlatform
    candidate = rest
    if (!candidate) return null
  }

  const schemeMatch = candidate.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    if (scheme !== 'http' && scheme !== 'https') {
      return null
    }
  } else if (explicitPlatform === 'website') {
    candidate = `https://${candidate.replace(/^\/+/, '')}`
  } else if (looksLikeFullOrDomainUrl(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, '')}`
  } else {
    const cleanInput = candidate.replace(/^\/+|\/+$/g, '')
    const inferredPlatform =
      explicitPlatform && explicitPlatform !== 'portfolio'
        ? explicitPlatform
        : /^(?:in|company)\/[a-zA-Z0-9._-]+$/i.test(cleanInput)
          ? 'linkedin'
          : /^(?:u|user)\/[a-zA-Z0-9._-]+$/i.test(cleanInput)
            ? 'reddit'
            : cleanInput.startsWith('@')
              ? 'x'
              : 'github'

    const builtUrl = buildCanonicalSocialProfileUrl(inferredPlatform, cleanInput)
    if (!builtUrl) return null
    candidate = builtUrl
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

  let cleanHost = parsed.hostname.replace(/^www\./i, '').toLowerCase()
  let segments = cleanPathSegments(parsed.pathname)

  // Strip noisy mobile share / tracking parameters on known social networks
  if (isKnownPlatformHost(cleanHost) && parsed.search) {
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (MOBILE_TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key)
      }
    }
  }

  // Canonicalize pasted URLs across platforms (short domains, missing '@', missing route prefix)
  if (
    cleanHost === 'instagram.com' ||
    cleanHost.endsWith('.instagram.com') ||
    cleanHost === 'instagr.am'
  ) {
    if (segments.length === 1) {
      const handleClean = segments[0].replace(/^@+/, '')
      parsed = new URL(`https://www.instagram.com/${handleClean}/${parsed.search}`)
      cleanHost = 'instagram.com'
      segments = cleanPathSegments(parsed.pathname)
    } else if (cleanHost === 'instagr.am') {
      parsed = new URL(`https://www.instagram.com${parsed.pathname}${parsed.search}`)
      cleanHost = 'instagram.com'
      segments = cleanPathSegments(parsed.pathname)
    }
  } else if (
    (cleanHost === 'linkedin.com' || cleanHost.endsWith('.linkedin.com')) &&
    segments.length === 1 &&
    !LINKEDIN_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    const slugClean = segments[0].replace(/^@+/, '')
    parsed = new URL(`https://www.linkedin.com/in/${slugClean}${parsed.search}`)
    cleanHost = 'linkedin.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'tiktok.com' || cleanHost.endsWith('.tiktok.com')) &&
    segments.length === 1 &&
    !segments[0].startsWith('@') &&
    !TIKTOK_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    parsed = new URL(`https://www.tiktok.com/@${segments[0]}${parsed.search}`)
    cleanHost = 'tiktok.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'threads.net' || cleanHost === 'threads.com') &&
    segments.length === 1 &&
    !segments[0].startsWith('@') &&
    !THREADS_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    parsed = new URL(`https://www.threads.net/@${segments[0]}${parsed.search}`)
    cleanHost = 'threads.net'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'youtube.com' || cleanHost === 'm.youtube.com') &&
    segments.length === 1 &&
    !segments[0].startsWith('@') &&
    !YOUTUBE_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    parsed = new URL(`https://www.youtube.com/@${segments[0]}${parsed.search}`)
    cleanHost = 'youtube.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'snapchat.com' || cleanHost.endsWith('.snapchat.com')) &&
    segments.length === 1 &&
    !SNAPCHAT_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    const slugClean = segments[0].replace(/^@+/, '')
    parsed = new URL(`https://www.snapchat.com/add/${slugClean}${parsed.search}`)
    cleanHost = 'snapchat.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'reddit.com' || cleanHost.endsWith('.reddit.com')) &&
    segments.length === 1 &&
    !REDDIT_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    const slugClean = segments[0].replace(/^@+/, '')
    parsed = new URL(`https://www.reddit.com/u/${slugClean}${parsed.search}`)
    cleanHost = 'reddit.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    cleanHost === 'bsky.app' &&
    segments.length === 1 &&
    !BLUESKY_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    const actorClean = segments[0].replace(/^@+/, '')
    const fullActor = actorClean.includes('.') ? actorClean : `${actorClean}.bsky.social`
    parsed = new URL(`https://bsky.app/profile/${fullActor}${parsed.search}`)
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) &&
    cleanHost === 'medium.com' &&
    segments.length === 1 &&
    !segments[0].startsWith('@') &&
    !MEDIUM_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    parsed = new URL(`https://medium.com/@${segments[0]}${parsed.search}`)
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    cleanHost === 'substack.com' &&
    segments.length === 1 &&
    !segments[0].startsWith('@') &&
    !SUBSTACK_RESERVED_PATHS.has(segments[0].toLowerCase())
  ) {
    parsed = new URL(`https://substack.com/@${segments[0]}${parsed.search}`)
    segments = cleanPathSegments(parsed.pathname)
  } else if (cleanHost === 'fb.me') {
    const segClean = segments.length === 1 ? segments[0].replace(/^@+/, '') : ''
    parsed = new URL(
      segClean
        ? `https://www.facebook.com/${segClean}${parsed.search}`
        : `https://www.facebook.com${parsed.pathname}${parsed.search}`
    )
    cleanHost = 'facebook.com'
    segments = cleanPathSegments(parsed.pathname)
  } else if (
    (cleanHost === 'github.com' ||
      cleanHost === 'x.com' ||
      cleanHost === 'twitter.com' ||
      cleanHost === 'facebook.com' ||
      cleanHost === 'm.facebook.com' ||
      cleanHost === 'fb.com' ||
      cleanHost === 't.me' ||
      cleanHost === 'telegram.me' ||
      cleanHost === 'gitlab.com' ||
      cleanHost === 'twitch.tv' ||
      cleanHost === 'dev.to' ||
      cleanHost === 'pinterest.com' ||
      cleanHost === 'dribbble.com' ||
      cleanHost === 'behance.net') &&
    segments.length === 1 &&
    segments[0].startsWith('@')
  ) {
    parsed.pathname = `/${segments[0].replace(/^@+/, '')}`
    segments = cleanPathSegments(parsed.pathname)
  }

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
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (
    cleanHost === 'x.com' ||
    cleanHost === 'twitter.com' ||
    cleanHost.endsWith('.twitter.com')
  ) {
    platform = 'x'
    label = 'X'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (
    cleanHost === 'instagram.com' ||
    cleanHost.endsWith('.instagram.com') ||
    cleanHost === 'instagr.am'
  ) {
    platform = 'instagram'
    label = 'Instagram'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (
    cleanHost === 'youtube.com' ||
    cleanHost === 'm.youtube.com' ||
    cleanHost === 'youtu.be'
  ) {
    platform = 'youtube'
    label = 'YouTube'
    handle =
      (firstSeg === 'channel' || firstSeg === 'c' || firstSeg === 'user') &&
      secondSeg
        ? `${firstSeg}/${secondSeg}`
        : firstSeg
          ? firstSeg
          : cleanHost
  } else if (
    cleanHost === 'facebook.com' ||
    cleanHost === 'm.facebook.com' ||
    cleanHost === 'fb.com' ||
    cleanHost === 'fb.me'
  ) {
    platform = 'facebook'
    label = 'Facebook'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'tiktok.com' || cleanHost.endsWith('.tiktok.com')) {
    platform = 'tiktok'
    label = 'TikTok'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'threads.net' || cleanHost === 'threads.com') {
    platform = 'threads'
    label = 'Threads'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'bsky.app') {
    platform = 'bluesky'
    label = 'Bluesky'
    handle =
      firstSeg === 'profile' && secondSeg
        ? `@${secondSeg.replace(/^@+/, '')}`
        : firstSeg
          ? `@${firstSeg.replace(/^@+/, '')}`
          : cleanHost
  } else if (cleanHost === 't.me' || cleanHost === 'telegram.me') {
    platform = 'telegram'
    label = 'Telegram'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'medium.com' || cleanHost.endsWith('.medium.com')) {
    platform = 'medium'
    label = 'Medium'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'twitch.tv' || cleanHost.endsWith('.twitch.tv')) {
    platform = 'twitch'
    label = 'Twitch'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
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
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'dev.to') {
    platform = 'devto'
    label = 'DEV'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'pinterest.com' || cleanHost.endsWith('.pinterest.com')) {
    platform = 'pinterest'
    label = 'Pinterest'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'snapchat.com' || cleanHost.endsWith('.snapchat.com')) {
    platform = 'snapchat'
    label = 'Snapchat'
    handle =
      firstSeg === 'add' && secondSeg
        ? `@${secondSeg}`
        : firstSeg
          ? `@${firstSeg.replace(/^@+/, '')}`
          : cleanHost
  } else if (cleanHost === 'dribbble.com') {
    platform = 'dribbble'
    label = 'Dribbble'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'behance.net') {
    platform = 'behance'
    label = 'Behance'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
  } else if (cleanHost === 'substack.com' || cleanHost.endsWith('.substack.com')) {
    platform = 'substack'
    label = 'Substack'
    handle = firstSeg
      ? `@${firstSeg.replace(/^@+/, '')}`
      : cleanHost.endsWith('.substack.com')
        ? `@${cleanHost.replace(/\.substack\.com$/, '')}`
        : cleanHost
  } else if (
    cleanHost === 'figma.com' ||
    cleanHost === 'read.cv' ||
    cleanHost === 'bento.me' ||
    cleanHost === 'linktr.ee'
  ) {
    platform = 'portfolio'
    label =
      cleanHost === 'figma.com'
        ? 'Figma'
        : cleanHost === 'read.cv'
          ? 'Read.cv'
          : cleanHost === 'bento.me'
            ? 'Bento'
            : 'Linktree'
    handle = firstSeg ? `@${firstSeg.replace(/^@+/, '')}` : cleanHost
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

export function repairStoredProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    return { profile: null, changed: Boolean(profile) }
  }

  const rawUrl = typeof profile.url === 'string' ? profile.url.trim() : ''
  const labelPlatform = resolvePlatformFromLabel(profile.label)
  const storedPlatform = String(profile.platform || '').toLowerCase().trim()
  const intendedPlatform =
    labelPlatform ||
    (storedPlatform && storedPlatform !== 'website' && storedPlatform !== 'portfolio'
      ? storedPlatform
      : '')

  if (rawUrl && intendedPlatform) {
    try {
      const parsed = new URL(rawUrl)
      const cleanHost = parsed.hostname.replace(/^www\./i, '').toLowerCase()
      const segments = cleanPathSegments(parsed.pathname)
      const detectedUrlPlatform = detectPlatformFromCleanHost(cleanHost)

      // Repair legacy broken rows where a dotted username like "amy.ibro" became "https://amy.ibro/"
      if (detectedUrlPlatform !== intendedPlatform && segments.length === 0) {
        const candidateHandle =
          cleanHost || String(profile.handle || '').replace(/^@+/, '').trim()
        const repaired = classifyProfileUrl(
          candidateHandle,
          profile.label || '',
          intendedPlatform
        )
        if (repaired) {
          return { profile: repaired, changed: true }
        }
      }
    } catch {
      const fallbackInput =
        rawUrl || String(profile.handle || '').replace(/^@+/, '').trim()
      const repaired = classifyProfileUrl(
        fallbackInput,
        profile.label || '',
        intendedPlatform
      )
      if (repaired) {
        return { profile: repaired, changed: true }
      }
    }
  }

  const sourceInput =
    rawUrl || String(profile.handle || profile.username || '').trim()
  if (!sourceInput) {
    return { profile: null, changed: true }
  }

  const normalized = classifyProfileUrl(
    sourceInput,
    profile.label || '',
    intendedPlatform || storedPlatform
  )
  if (!normalized) {
    return { profile, changed: false }
  }

  const changed =
    normalized.url !== profile.url ||
    normalized.platform !== profile.platform ||
    normalized.label !== profile.label ||
    normalized.handle !== profile.handle ||
    normalized.display !== profile.display

  return { profile: normalized, changed }
}

export function repairStoredProfiles(rawProfiles = []) {
  if (!Array.isArray(rawProfiles)) {
    return { profiles: [], changed: false }
  }

  const profiles = []
  const seenUrls = new Set()
  let changed = false

  for (const entry of rawProfiles) {
    const res = repairStoredProfile(entry)
    if (res.changed) changed = true
    if (!res.profile) continue

    const dedupeKey = res.profile.url
      .replace(/^(https?:\/\/)www\./i, '$1')
      .replace(/\/+$/, '')
      .toLowerCase()
    if (seenUrls.has(dedupeKey)) {
      changed = true
      continue
    }
    seenUrls.add(dedupeKey)
    profiles.push(res.profile)

    if (profiles.length >= MAX_PROFILES_PER_REVIEW) {
      break
    }
  }

  return { profiles, changed }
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

    const dedupeKey = classified.url
      .replace(/^(https?:\/\/)www\./i, '$1')
      .replace(/\/+$/, '')
      .toLowerCase()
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
