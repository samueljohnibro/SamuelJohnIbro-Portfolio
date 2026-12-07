import {
  DEFAULT_PORTFOLIO,
  isProjectLive,
  resolveProjectLogo,
  sortProjectsByStatusAndTimeline,
} from '../data/defaultPortfolio.js'
import { formatExperienceTimelineRange } from '../data/experienceMeta.js'
import { computeReviewsSummary } from '../data/reviewsMeta.js'

export const DEFAULT_CANONICAL_ORIGIN = 'https://sji.sjip.workers.dev'
export const DEFAULT_PORTRAIT_OG_IMAGE_PATH = '/assets/samuel-portrait-og.jpg'
export const DEFAULT_CARD_OG_IMAGE_PATH = '/assets/samuel-chomkatech-card-og.jpg'
export const DEFAULT_OG_IMAGE_PATH = DEFAULT_PORTRAIT_OG_IMAGE_PATH

const LEGACY_CARD_OG_PATHS = new Set([
  '/assets/samuel-chomkatech-card-og.jpg',
  '/assets/samuel-chomkatech-card.png',
  '/og-image.jpg',
])

function isLegacyDefaultCardImage(rawValue = '', resolvedUrl = '') {
  const raw = String(rawValue || '').trim()
  if (LEGACY_CARD_OG_PATHS.has(raw)) return true
  for (const path of LEGACY_CARD_OG_PATHS) {
    if (resolvedUrl.endsWith(path)) return true
  }
  return false
}

const LOCAL_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
])

export function stripMarkdownBold(text = '') {
  return String(text || '').replace(/\*\*([^*]+)\*\*/g, '$1')
}

export function serializeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function parseHttpOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin
    }
  } catch {
    return null
  }
  return null
}

export function resolveCanonicalOrigin(portfolio, requestUrl = '', env = null) {
  const envOrigin =
    parseHttpOrigin(env?.CANONICAL_ORIGIN) || parseHttpOrigin(env?.SITE_URL)
  if (envOrigin) return envOrigin

  const configuredOrigin = parseHttpOrigin(portfolio?.site?.seo?.canonicalUrl)
  if (configuredOrigin) return configuredOrigin

  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl)
      if (
        parsed.protocol === 'https:' &&
        !LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())
      ) {
        return parsed.origin
      }
    } catch {
      // Ignore malformed requestUrl and fall back to default canonical origin
    }
  }

  return DEFAULT_CANONICAL_ORIGIN
}

const NON_REDIRECT_EXACT_PATHS = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/oembed.json',
  '/BingSiteAuth.xml',
  '/site.webmanifest',
  '/og-image.jpg',
])

const PUBLIC_SECTION_REDIRECT_SLUGS = new Set([
  'about',
  'experience',
  'projects',
  'skills',
  'training',
  'extras',
  'reviews',
  'contact',
])

/**
 * Computes a 301 redirect target when a fallback *.workers.dev / *.pages.dev
 * host is visited while a separate HTTPS canonical origin is configured.
 * Leaves /admin, /api/*, assets, media, and verification endpoints untouched.
 */
export function resolveFallbackHostRedirectUrl(
  requestUrl,
  canonicalOrigin,
  adminPath = '/admin'
) {
  let reqParsed
  let canonicalParsed
  try {
    reqParsed = new URL(String(requestUrl || ''))
    canonicalParsed = new URL(String(canonicalOrigin || '').trim())
  } catch {
    return ''
  }

  if (canonicalParsed.protocol !== 'https:') return ''
  const canonicalHost = canonicalParsed.hostname.toLowerCase()
  const reqHost = reqParsed.hostname.toLowerCase()
  if (LOCAL_HOSTNAMES.has(canonicalHost) || LOCAL_HOSTNAMES.has(reqHost)) {
    return ''
  }
  if (reqParsed.origin === canonicalParsed.origin) return ''
  if (!reqHost.endsWith('.workers.dev') && !reqHost.endsWith('.pages.dev')) {
    return ''
  }

  const pathname = reqParsed.pathname.replace(/\/+$/, '') || '/'
  const cleanAdmin = String(adminPath || '/admin').trim().replace(/^\/+|\/+$/g, '')
  const normalizedAdminPath = cleanAdmin ? `/${cleanAdmin}` : '/admin'

  if (
    pathname === normalizedAdminPath ||
    pathname.startsWith(`${normalizedAdminPath}/`) ||
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/media/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/orders/') ||
    NON_REDIRECT_EXACT_PATHS.has(pathname) ||
    /^\/google[a-f0-9]+\.html$/i.test(pathname) ||
    /^\/[a-zA-Z0-9-]{8,128}\.txt$/.test(pathname) ||
    /^\/(favicon|icon-|apple-touch-icon)/i.test(pathname)
  ) {
    return ''
  }

  const slugLower = pathname.slice(1).toLowerCase()
  const isPublicPortfolioRoute =
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/home' ||
    pathname === '/services' ||
    pathname.startsWith('/services/') ||
    pathname === '/credentials' ||
    pathname.startsWith('/credentials/') ||
    PUBLIC_SECTION_REDIRECT_SLUGS.has(slugLower)

  if (!isPublicPortfolioRoute) return ''

  return `${canonicalParsed.origin}${reqParsed.pathname}${reqParsed.search}`
}

export function toAbsoluteUrl(rawUrl, origin = DEFAULT_CANONICAL_ORIGIN) {
  if (typeof rawUrl !== 'string') return ''
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.startsWith('#')) return ''
  if (/^(mailto|tel|javascript|data|blob):/i.test(trimmed)) return ''

  try {
    if (trimmed.startsWith('/')) {
      return new URL(trimmed, origin).href
    }
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href
    }
  } catch {
    return ''
  }
  return ''
}

export function isCrawlablePublicAssetUrl(absUrl = '') {
  if (typeof absUrl !== 'string' || !absUrl.trim()) return false
  try {
    const parsed = new URL(absUrl.trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false
    }
    return !/^\/api(\/|$)/i.test(parsed.pathname)
  } catch {
    return false
  }
}

function preferOptimizedImageUrl(rawUrl, origin = DEFAULT_CANONICAL_ORIGIN) {
  const abs = toAbsoluteUrl(rawUrl, origin)
  if (!abs) return ''
  try {
    const parsed = new URL(abs)
    const originParsed = new URL(origin)
    if (
      parsed.origin === originParsed.origin &&
      parsed.pathname === '/assets/samuel-profile.png'
    ) {
      return `${origin}/assets/samuel-profile.webp`
    }
  } catch {
    return abs
  }
  return abs
}

function dedupeStrings(items = [], limit = 60) {
  const seen = new Set()
  const result = []
  for (const raw of items) {
    const cleaned = String(raw || '').trim()
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(cleaned)
    if (result.length >= limit) break
  }
  return result
}

function extractFullName(portfolio) {
  const brandName = String(
    portfolio?.site?.brandName || DEFAULT_PORTFOLIO.site.brandName
  ).trim()
  const footerLeft = String(portfolio?.site?.footerLeft || '')
    .replace(/©/g, '')
    .replace(/\{year\}/gi, '')
    .replace(/\b\d{4}\b/g, '')
    .trim()

  const heroDesc = stripMarkdownBold(portfolio?.hero?.description || '')
  const introMatch = heroDesc.match(
    /\b(?:I'm|I am)\s+([A-Z][A-Za-z-]+(?:\s+[A-Z][A-Za-z-]+){1,4})/
  )
  const fullNameFromHero = introMatch?.[1]?.trim() || ''

  const fullName =
    footerLeft && footerLeft.length >= brandName.length
      ? footerLeft
      : fullNameFromHero || 'Samuel Silachomka John-Ibro'

  return { brandName, fullName }
}

function extractContactAndSocialLinks(portfolio, origin) {
  const actions = (portfolio?.contact?.actions || []).filter(
    (action) => action && action.visible !== false && action.href
  )

  let email = ''
  const externalUrls = []

  for (const action of actions) {
    const href = String(action.href || '').trim()
    if (/^mailto:/i.test(href) && !email) {
      email = href.replace(/^mailto:/i, '').split('?')[0].trim()
      continue
    }
    const abs = toAbsoluteUrl(href, origin)
    if (abs && !abs.startsWith(origin)) {
      externalUrls.push(abs)
    }
  }

  for (const extra of portfolio?.extras || []) {
    if (!extra || extra.visible === false) continue
    for (const candidate of [extra.ctaHref, extra.liveUrl]) {
      const abs = toAbsoluteUrl(candidate, origin)
      if (abs && !abs.startsWith(origin)) {
        externalUrls.push(abs)
      }
    }
  }

  return {
    email,
    sameAs: dedupeStrings(externalUrls, 20),
  }
}

export function collectDynamicKeywords(
  portfolio,
  publishedExperiences = [],
  publishedServices = [],
  publishedCredentials = []
) {
  const { brandName, fullName } = extractFullName(portfolio)
  const seo = portfolio?.site?.seo || {}
  const orgName = String(seo.organizationName || 'chomkaTECH™').trim()
  const orgPlain = orgName.replace(/™/g, '').trim()

  const candidates = [
    brandName,
    fullName,
    orgName,
    orgPlain,
    ...(Array.isArray(seo.aliases) ? seo.aliases : []),
    ...String(seo.keywords || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  ]

  if (portfolio?.hero?.eyebrow) {
    for (const part of String(portfolio.hero.eyebrow).split(/[•|,]/)) {
      candidates.push(part.trim())
    }
  }

  for (const group of portfolio?.skills || []) {
    if (!group || group.visible === false) continue
    for (const item of group.items || []) {
      candidates.push(item)
    }
  }

  for (const project of portfolio?.projects || []) {
    if (!project || project.visible === false) continue
    candidates.push(project.title)
    for (const tag of project.tags || []) {
      candidates.push(tag)
    }
  }

  for (const exp of Array.isArray(publishedExperiences) ? publishedExperiences : []) {
    if (!exp) continue
    if (exp.title) candidates.push(exp.title)
    if (exp.organization) candidates.push(exp.organization)
    for (const skill of exp.skills || []) {
      candidates.push(skill)
    }
  }

  for (const svc of Array.isArray(publishedServices) ? publishedServices : []) {
    if (!svc) continue
    if (svc.title) candidates.push(svc.title)
    if (svc.categoryName) candidates.push(svc.categoryName)
    for (const skill of svc.relatedSkillNames || []) {
      candidates.push(skill)
    }
  }

  if (portfolio?.training?.visible !== false) {
    if (portfolio.training?.metaValue) {
      candidates.push(portfolio.training.metaValue)
    }
    for (const detail of portfolio.training?.details || []) {
      if (detail?.visible !== false && detail?.title) {
        candidates.push(detail.title)
      }
    }
  }

  const credSource =
    Array.isArray(publishedCredentials) && publishedCredentials.length > 0
      ? publishedCredentials
      : portfolio?.credentials || []
  for (const cred of credSource) {
    if (!cred || cred.visible === false) continue
    candidates.push(cred.publicTitle || cred.officialTitle || cred.title)
    const issuer = cred.issuingOrganization || cred.institution || ''
    if (issuer && !issuer.includes('•')) {
      candidates.push(issuer)
    }
    for (const skill of cred.skills || []) {
      candidates.push(skill)
    }
    for (const tech of cred.technologies || []) {
      candidates.push(tech)
    }
  }

  for (const extra of portfolio?.extras || []) {
    if (!extra || extra.visible === false) continue
    for (const tag of extra.tags || []) {
      candidates.push(tag)
    }
  }

  return dedupeStrings(candidates, 50)
}

function inferImageMimeType(imageUrl) {
  if (/\.webp(\?|$)/i.test(imageUrl)) return 'image/webp'
  if (/\.png(\?|$)/i.test(imageUrl)) return 'image/png'
  if (/\.avif(\?|$)/i.test(imageUrl)) return 'image/avif'
  return 'image/jpeg'
}

export function extractVerificationToken(rawValue) {
  const trimmed = String(rawValue || '').trim()
  if (!trimmed) return ''
  const match = trimmed.match(/content\s*=\s*["']([^"']+)["']/i)
  const token = (match?.[1] || trimmed).trim()
  return token.replace(/[\s<>"']/g, '')
}

export function resolveSeoMetadata(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  env = null,
  extra = {}
) {
  const { brandName, fullName } = extractFullName(portfolio)
  const seo = portfolio?.site?.seo || {}
  const { email, sameAs } = extractContactAndSocialLinks(portfolio, origin)

  const title =
    String(seo.title || '').trim() || DEFAULT_PORTFOLIO.site.seo.title
  const description =
    stripMarkdownBold(seo.description || '').trim() ||
    DEFAULT_PORTFOLIO.site.seo.description

  const rawOgImage = String(seo.ogImage || '').trim()
  const resolvedCustomUrl = rawOgImage ? toAbsoluteUrl(rawOgImage, origin) : ''
  const useDefaultPortrait =
    !resolvedCustomUrl || isLegacyDefaultCardImage(rawOgImage, resolvedCustomUrl)
  const ogImageUrl = useDefaultPortrait
    ? `${origin}${DEFAULT_PORTRAIT_OG_IMAGE_PATH}`
    : resolvedCustomUrl
  const isDefaultPortraitUrl =
    useDefaultPortrait || ogImageUrl.endsWith(DEFAULT_PORTRAIT_OG_IMAGE_PATH)
  const ogImageWidth = isDefaultPortraitUrl ? '600' : ''
  const ogImageHeight = isDefaultPortraitUrl ? '600' : ''
  const cardOgImageUrl = `${origin}${DEFAULT_CARD_OG_IMAGE_PATH}`

  const jobTitle =
    String(seo.jobTitle || '').trim() ||
    'Software Engineer & Founder of chomkaTECH™'
  const organizationName =
    String(seo.organizationName || '').trim() || 'chomkaTECH™'
  const location = String(seo.location || '').trim()
  const keywords = collectDynamicKeywords(
    portfolio,
    extra?.experiences,
    extra?.services,
    extra?.credentials
  )

  const aliases = dedupeStrings(
    [
      fullName,
      brandName,
      ...(Array.isArray(seo.aliases) ? seo.aliases : []),
      'Samuel Silachomka John-Ibro',
      'Samuel John-Ibro',
    ],
    12
  )

  const googleSiteVerification = extractVerificationToken(
    env?.GOOGLE_SITE_VERIFICATION || seo.googleSiteVerification || ''
  )
  const bingSiteVerification = extractVerificationToken(
    env?.BING_SITE_VERIFICATION || seo.bingSiteVerification || ''
  )

  return {
    brandName,
    fullName,
    aliases,
    title,
    description,
    canonicalUrl: `${origin}/`,
    origin,
    keywords,
    keywordsContent: keywords.join(', '),
    author: fullName,
    siteName: brandName,
    jobTitle,
    organizationName,
    location,
    email,
    sameAs,
    ogType: 'website',
    oembedUrl: `${origin}/oembed.json?url=${encodeURIComponent(`${origin}/`)}`,
    ogImageUrl,
    cardOgImageUrl,
    ogImageType: inferImageMimeType(ogImageUrl),
    ogImageWidth,
    ogImageHeight,
    ogImageAlt: `${brandName} (${fullName}) — ${jobTitle}`,
    twitterCard: 'summary',
    googleSiteVerification,
    bingSiteVerification,
  }
}

// Wide-banner-only platforms (e.g. LinkedIn) receive the 1200x630 chomkaTECH
// business card; all other link previews default to the crisp square portrait.
const LARGE_CARD_ONLY_BOT_RE = /LinkedInBot/i
const SOCIAL_PREVIEW_BOT_RE =
  /WhatsApp|TelegramBot|Telegram|facebookexternalhit|Facebot|Meta-ExternalAgent|Instagram|Twitterbot|LinkedInBot|Slackbot|Discordbot|Viber|Signal|SkypeUriPreview|Pinterest|Snapchat|Redditbot|Embedly|Iframely|vkShare|Line|KakaoTalk|MicrosoftPreview/i

export function isLargeCardOnlyBot(userAgent = '') {
  return LARGE_CARD_ONLY_BOT_RE.test(String(userAgent || ''))
}

export function isSocialPreviewBot(userAgent = '') {
  return SOCIAL_PREVIEW_BOT_RE.test(String(userAgent || ''))
}

export function applyLargeCardPreviewVariant(
  meta,
  origin = DEFAULT_CANONICAL_ORIGIN
) {
  return {
    ...meta,
    ogImageUrl: meta.cardOgImageUrl || `${origin}${DEFAULT_CARD_OG_IMAGE_PATH}`,
    ogImageType: 'image/jpeg',
    ogImageWidth: '1200',
    ogImageHeight: '630',
    ogImageAlt: `${meta.fullName || meta.brandName} — ${meta.jobTitle || 'chomkaTECH™'}`,
    twitterCard: 'summary_large_image',
  }
}

// Legacy compatibility helpers kept in case external callers reference them.
export function isIconPreviewBot(userAgent = '') {
  return isSocialPreviewBot(userAgent) && !isLargeCardOnlyBot(userAgent)
}

export function applyIconPreviewVariant(meta, origin = DEFAULT_CANONICAL_ORIGIN) {
  return {
    ...meta,
    ogImageUrl: `${origin}${DEFAULT_PORTRAIT_OG_IMAGE_PATH}`,
    ogImageType: 'image/jpeg',
    ogImageWidth: '600',
    ogImageHeight: '600',
    ogImageAlt: `${meta.brandName} (${meta.fullName})`,
    twitterCard: 'summary',
  }
}

function escapeMetaText(value = '') {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Builds a compact HTML head+body document for link-unfurling bots so chat and
 * social apps receive Open Graph title, description, and portrait preview fast.
 */
export function buildSocialPreviewHtml(
  seoMeta,
  { requestUrl = '', updatedAt = '' } = {}
) {
  let shareUrl = seoMeta.canonicalUrl
  if (typeof requestUrl === 'string' && requestUrl.trim()) {
    try {
      const parsed = new URL(requestUrl.trim())
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        parsed.origin === seoMeta.origin
      ) {
        parsed.hash = ''
        shareUrl = parsed.href
      }
    } catch {
      // Keep canonicalUrl on malformed requestUrl
    }
  }

  const title = escapeMetaText(seoMeta.title)
  const description = escapeMetaText(seoMeta.description)
  const author = escapeMetaText(seoMeta.author || seoMeta.fullName)
  const siteName = escapeMetaText(seoMeta.siteName || seoMeta.brandName)
  const canonicalUrl = escapeMetaText(seoMeta.canonicalUrl)
  const escapedShareUrl = escapeMetaText(shareUrl)
  const ogType = escapeMetaText(seoMeta.ogType || 'website')
  const ogImageUrl = escapeMetaText(seoMeta.ogImageUrl)
  const ogImageType = escapeMetaText(seoMeta.ogImageType || 'image/jpeg')
  const ogImageAlt = escapeMetaText(seoMeta.ogImageAlt || seoMeta.title)
  const twitterCard = escapeMetaText(seoMeta.twitterCard || 'summary')
  const oembedUrl = escapeMetaText(seoMeta.oembedUrl)
  const origin = escapeMetaText(seoMeta.origin || DEFAULT_CANONICAL_ORIGIN)

  return `<!doctype html>
<html lang="en" prefix="og: https://ogp.me/ns#">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta name="author" content="${author}" />
    <meta name="robots" content="${escapeMetaText(seoMeta.robots || 'index, follow, max-image-preview:large')}" />
    <link rel="canonical" href="${canonicalUrl}" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:site_name" content="${siteName}" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:url" content="${escapedShareUrl}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${ogImageUrl}" />
    <meta property="og:image:secure_url" content="${ogImageUrl}" />
    <meta property="og:image:type" content="${ogImageType}" />
    ${seoMeta.ogImageWidth ? `<meta property="og:image:width" content="${escapeMetaText(seoMeta.ogImageWidth)}" />` : ''}
    ${seoMeta.ogImageHeight ? `<meta property="og:image:height" content="${escapeMetaText(seoMeta.ogImageHeight)}" />` : ''}
    <meta property="og:image:alt" content="${ogImageAlt}" />
    ${updatedAt ? `<meta property="og:updated_time" content="${escapeMetaText(updatedAt)}" />` : ''}
    <meta name="twitter:card" content="${twitterCard}" />
    <meta name="twitter:url" content="${escapedShareUrl}" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${ogImageUrl}" />
    <meta name="twitter:image:alt" content="${ogImageAlt}" />
    <link rel="alternate" type="application/json+oembed" href="${oembedUrl}" title="${title}" />
    <link rel="icon" type="image/png" sizes="512x512" href="${origin}/favicon.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="${origin}/apple-touch-icon.png" />
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <p>${description}</p>
      <img src="${ogImageUrl}" alt="${ogImageAlt}" />
      <p><a href="${escapedShareUrl}">${canonicalUrl}</a></p>
    </main>
  </body>
</html>`
}

export function buildOembedPayload(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  env = null
) {
  const meta = resolveSeoMetadata(portfolio, origin, env)
  return {
    version: '1.0',
    type: 'link',
    title: meta.title,
    description: meta.description,
    author_name: meta.brandName,
    author_url: meta.canonicalUrl,
    provider_name: meta.siteName,
    provider_url: meta.canonicalUrl,
    url: meta.canonicalUrl,
    thumbnail_url: meta.ogImageUrl,
    thumbnail_width: Number(meta.ogImageWidth) || 600,
    thumbnail_height: Number(meta.ogImageHeight) || 600,
    cache_age: 3600,
  }
}

export function buildJsonLdGraph(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  updatedAt = null,
  env = null,
  approvedReviews = [],
  publishedExperiences = [],
  publishedServices = [],
  publishedCredentials = [],
  routeContext = {}
) {
  const meta = resolveSeoMetadata(portfolio, origin, env, {
    experiences: publishedExperiences,
    services: publishedServices,
    credentials: publishedCredentials,
  })
  const sortedProjects = sortProjectsByStatusAndTimeline(portfolio?.projects || [])
  const visibleExtras = (portfolio?.extras || []).filter(
    (item) => item && item.visible !== false
  )
  const visibleCredentials =
    Array.isArray(publishedCredentials) && publishedCredentials.length > 0
      ? publishedCredentials
      : (portfolio?.credentials || []).filter(
          (item) => item && item.visible !== false
        )
  const visibleSkills = (portfolio?.skills || []).filter(
    (item) => item && item.visible !== false
  )
  const confirmedExperiences = (Array.isArray(publishedExperiences)
    ? publishedExperiences
    : []
  ).filter(
    (exp) =>
      exp &&
      (exp.classification === 'current' || exp.classification === 'past')
  )

  const knowsAbout = dedupeStrings(
    [
      ...visibleSkills.flatMap((group) => group.items || []),
      ...sortedProjects.flatMap((project) => project.tags || []),
      ...visibleExtras.flatMap((extra) => extra.tags || []),
      ...confirmedExperiences.flatMap((exp) => exp.skills || []),
    ],
    60
  )

  const portraitAbs = preferOptimizedImageUrl(
    portfolio?.about?.image?.src || '',
    origin
  )
  const personImages = dedupeStrings([portraitAbs, meta.ogImageUrl], 4).filter(
    isCrawlablePublicAssetUrl
  )

  const alumniOf = visibleCredentials
    .filter(
      (cred) =>
        String(cred.label || '').toUpperCase().includes('DEGREE') &&
        cred.institution
    )
    .map((cred) => ({
      '@type': 'CollegeOrUniversity',
      name: cred.institution,
    }))

  const hasCredential = visibleCredentials.map((cred) => {
    const rawAttach =
      cred.documentVisibility !== 'private' &&
      cred.attachment?.src &&
      cred.attachment.type !== 'pdf'
        ? toAbsoluteUrl(cred.attachment.src, origin)
        : ''
    const attachUrl = isCrawlablePublicAssetUrl(rawAttach) ? rawAttach : ''
    const entry = {
      '@type': 'EducationalOccupationalCredential',
      ...(cred.slug ? { '@id': `${origin}/credentials/${cred.slug}#credential` } : {}),
      name: cred.officialTitle || cred.title,
      ...(cred.publicTitle &&
      cred.officialTitle &&
      cred.publicTitle !== cred.officialTitle
        ? { alternateName: cred.publicTitle }
        : {}),
      credentialCategory: cred.credentialTypeLabel || cred.label || 'Credential',
      description: cred.description || cred.shortDescription || undefined,
      ...(cred.issueDate || cred.completionDate
        ? { dateCreated: cred.issueDate || cred.completionDate }
        : {}),
      ...(cred.expiryDate ? { expires: cred.expiryDate } : {}),
      ...(cred.credentialId ? { identifier: cred.credentialId } : {}),
      recognizedBy: (cred.issuingOrganization || cred.institution)
        ? {
            '@type': 'Organization',
            name: cred.issuingOrganization || cred.institution,
            ...(cred.issuerUrl ? { url: cred.issuerUrl } : {}),
          }
        : undefined,
      url: cred.slug
        ? `${origin}/credentials/${cred.slug}`
        : cred.verificationUrl
          ? cred.verificationUrl
          : attachUrl || undefined,
      ...(cred.slug && cred.verificationUrl ? { sameAs: cred.verificationUrl } : {}),
    }
    return JSON.parse(JSON.stringify(entry))
  })

  const orgNameLower = meta.organizationName.toLowerCase()
  const orgPlainLower = meta.organizationName.replace(/™/g, '').trim().toLowerCase()
  const personAliases = dedupeStrings(
    [
      ...meta.aliases.filter((alias) => {
        const lower = alias.toLowerCase()
        return (
          lower !== meta.brandName.toLowerCase() &&
          lower !== orgNameLower &&
          lower !== orgPlainLower
        )
      }),
      ...(meta.brandName.toLowerCase() === 'samuel john-ibro'
        ? ['samueljohnibro']
        : []),
    ],
    10
  )

  const githubOrLinkedinHandle = (() => {
    for (const link of meta.sameAs) {
      const gh = link.match(/github\.com\/([^/?#]+)/i)
      if (gh?.[1]) return gh[1]
      const li = link.match(/linkedin\.com\/in\/([^/?#]+)/i)
      if (li?.[1]) return li[1]
    }
    return ''
  })()

  const occupations = []
  const seenOccupations = new Set()
  for (const exp of confirmedExperiences) {
    const occName = String(exp?.title || '').trim()
    if (!occName) continue
    const occKey = occName.toLowerCase()
    if (seenOccupations.has(occKey)) continue
    seenOccupations.add(occKey)
    occupations.push({
      '@type': 'Occupation',
      name: occName,
      ...(exp.shortDescription
        ? { description: stripMarkdownBold(exp.shortDescription) }
        : {}),
    })
  }

  const externalOrganizationRoles = confirmedExperiences
    .filter((exp) => {
      const org = String(exp?.organization || '').trim()
      if (!org) return false
      const lower = org.toLowerCase()
      return lower !== orgNameLower && lower !== orgPlainLower
    })
    .map((exp) => ({
      '@type': 'OrganizationRole',
      roleName: exp.title,
      ...(exp.startDate ? { startDate: exp.startDate } : {}),
      ...(exp.endDate && !exp.isCurrent ? { endDate: exp.endDate } : {}),
      ...(exp.shortDescription
        ? { description: stripMarkdownBold(exp.shortDescription) }
        : {}),
      worksFor: {
        '@type': 'Organization',
        name: exp.organization,
        ...(exp.organizationUrl ? { url: exp.organizationUrl } : {}),
      },
    }))

  const personNode = {
    '@type': 'Person',
    '@id': `${origin}/#person`,
    name: meta.brandName,
    ...(githubOrLinkedinHandle ? { identifier: githubOrLinkedinHandle } : {}),
    ...(personAliases.length > 0 ? { alternateName: personAliases } : {}),
    ...(meta.brandName.toLowerCase() === 'samuel john-ibro'
      ? {
          givenName: 'Samuel',
          additionalName: 'Silachomka',
          familyName: 'John-Ibro',
        }
      : {}),
    jobTitle: meta.jobTitle,
    description: meta.description,
    url: `${origin}/`,
    mainEntityOfPage: { '@id': `${origin}/#webpage` },
    ...(personImages.length === 1
      ? { image: personImages[0] }
      : personImages.length > 1
        ? { image: personImages }
        : {}),
    ...(meta.email ? { email: `mailto:${meta.email}` } : {}),
    ...(meta.location
      ? { homeLocation: { '@type': 'Place', name: meta.location } }
      : {}),
    worksFor:
      externalOrganizationRoles.length > 0
        ? [{ '@id': `${origin}/#organization` }, ...externalOrganizationRoles]
        : { '@id': `${origin}/#organization` },
    ...(occupations.length > 0 ? { hasOccupation: occupations } : {}),
    ...(alumniOf.length > 0 ? { alumniOf } : {}),
    ...(hasCredential.length > 0 ? { hasCredential } : {}),
    ...(knowsAbout.length > 0 ? { knowsAbout } : {}),
    ...(meta.sameAs.length > 0 ? { sameAs: meta.sameAs } : {}),
  }

  const reviewsEnabled = portfolio?.reviewsSection?.visible !== false
  const validReviews =
    reviewsEnabled && Array.isArray(approvedReviews) ? approvedReviews : []
  const reviewsSummary =
    validReviews.length > 0 ? computeReviewsSummary(validReviews) : null

  const orgNode = {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: meta.organizationName,
    alternateName: meta.organizationName.replace(/™/g, '').trim(),
    url: `${origin}/`,
    logo: `${origin}/favicon.png`,
    founder: { '@id': `${origin}/#person` },
    description:
      'Software and technology company founded by Samuel John-Ibro focused on building practical digital products, cloud systems, AI solutions, and creative platforms.',
    ...(reviewsSummary && reviewsSummary.totalCount > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(reviewsSummary.averageRating.toFixed(1)),
            bestRating: 5,
            worstRating: 1,
            ratingCount: reviewsSummary.totalCount,
            reviewCount: reviewsSummary.totalCount,
          },
          review: validReviews.slice(0, 10).map((rev) => ({
            '@type': 'Review',
            author: {
              '@type': 'Person',
              name: rev.reviewerName || 'Verified Collaborator',
              ...(rev.reviewerRole ? { jobTitle: rev.reviewerRole } : {}),
            },
            datePublished: rev.createdAt
              ? String(rev.createdAt).split('T')[0]
              : undefined,
            reviewBody: rev.comment,
            reviewRating: {
              '@type': 'Rating',
              ratingValue: Number(rev.rating || 5),
              bestRating: 5,
              worstRating: 1,
            },
          })),
        }
      : {}),
  }

  const websiteNode = {
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: meta.brandName,
    alternateName: dedupeStrings(
      [meta.fullName, `${meta.brandName} Portfolio`, meta.organizationName],
      6
    ),
    url: `${origin}/`,
    description: meta.description,
    inLanguage: 'en',
    author: { '@id': `${origin}/#person` },
    publisher: { '@id': `${origin}/#person` },
  }

  const pickCrawlableProjectImage = (item) => {
    for (const candidate of [item?.previewImage, resolveProjectLogo(item)?.src]) {
      const abs = toAbsoluteUrl(candidate || '', origin)
      if (abs && isCrawlablePublicAssetUrl(abs)) {
        return abs
      }
    }
    return ''
  }

  const workItems = [
    ...sortedProjects.map((project) => ({
      title: project.title,
      description: project.description,
      url: toAbsoluteUrl(project.liveUrl || '', origin) || `${origin}/#projects`,
      image: pickCrawlableProjectImage(project),
      keywords: (project.tags || []).join(', '),
      status: isProjectLive(project) ? 'Published' : 'In Development',
    })),
    ...visibleExtras.map((extra) => ({
      title: extra.title,
      description: extra.description,
      url:
        toAbsoluteUrl(extra.ctaHref || extra.liveUrl || '', origin) ||
        `${origin}/#extras`,
      image: pickCrawlableProjectImage(extra),
      keywords: (extra.tags || []).join(', '),
      status: extra.isLive ? 'Published' : 'Featured',
    })),
  ]

  const projectsListNode =
    workItems.length > 0
      ? {
          '@type': 'ItemList',
          '@id': `${origin}/#projects`,
          name: portfolio?.projectsSection?.heading || 'Selected work',
          numberOfItems: workItems.length,
          itemListElement: workItems.map((item, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            item: {
              '@type': 'CreativeWork',
              name: item.title,
              description: stripMarkdownBold(item.description),
              url: item.url,
              ...(item.image ? { image: item.image } : {}),
              ...(item.keywords ? { keywords: item.keywords } : {}),
              creativeWorkStatus: item.status,
              creator: { '@id': `${origin}/#person` },
              inLanguage: 'en',
            },
          })),
        }
      : null

  const trainingImages = (portfolio?.training?.media || [])
    .filter((m) => m && m.visible !== false && m.type === 'image' && m.src)
    .map((m) => toAbsoluteUrl(m.src, origin))
    .filter(isCrawlablePublicAssetUrl)

  const trainingNode =
    portfolio?.training?.visible !== false
      ? {
          '@type': 'LearningResource',
          '@id': `${origin}/#training`,
          name: portfolio.training?.metaValue
            ? `AWS Cloud Computing Training — ${portfolio.training.metaValue}`
            : 'AWS Cloud Computing Training',
          description: stripMarkdownBold(portfolio.training?.description || ''),
          educationalUse: 'Professional Training',
          author: { '@id': `${origin}/#person` },
          provider: { '@id': `${origin}/#person` },
          about: ['Amazon Web Services', 'Cloud Computing', 'Technical Training'],
          inLanguage: 'en',
          ...(trainingImages.length > 0 ? { image: trainingImages } : {}),
        }
      : null

  const buildServiceSchemaItem = (svc, includeFull = false) => {
    const heroAbs = svc?.heroImageUrl ? toAbsoluteUrl(svc.heroImageUrl, origin) : ''
    return {
      '@type': 'Service',
      ...(svc?.slug ? { '@id': `${origin}/services/${svc.slug}#service` } : {}),
      name: svc.title,
      description: stripMarkdownBold(
        (includeFull ? svc.fullDescription : '') ||
          svc.shortDescription ||
          svc.tagline ||
          ''
      ),
      url: `${origin}/services/${svc.slug}`,
      provider: { '@id': `${origin}/#person` },
      ...(svc.categoryName ? { serviceType: svc.categoryName } : {}),
      ...(heroAbs && isCrawlablePublicAssetUrl(heroAbs) ? { image: heroAbs } : {}),
      ...(svc.priceVisible && svc.basePriceMinor > 0
        ? {
            offers: {
              '@type': 'Offer',
              price: (Number(svc.basePriceMinor) / 100).toFixed(2),
              priceCurrency: svc.currency || 'USD',
              availability:
                svc.availabilityStatus === 'unavailable'
                  ? 'https://schema.org/OutOfStock'
                  : 'https://schema.org/InStock',
            },
          }
        : {}),
    }
  }

  const servicesListNode =
    Array.isArray(publishedServices) && publishedServices.length > 0
      ? {
          '@type': 'ItemList',
          '@id': `${origin}/#services`,
          name: portfolio?.servicesSection?.heading || 'Services & engagements',
          numberOfItems: publishedServices.length,
          itemListElement: publishedServices.map((svc, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            item: buildServiceSchemaItem(svc, false),
          })),
        }
      : null

  const cleanPath =
    String(routeContext?.pathname || '/').replace(/\/+$/, '') || '/'

  if (cleanPath === '/services') {
    const routeMeta = resolveRouteSeoMetadata(portfolio, origin, env, {
      pathname: '/services',
      publishedServicesCount: Array.isArray(publishedServices)
        ? publishedServices.length
        : 0,
    })
    const breadcrumbNode = {
      '@type': 'BreadcrumbList',
      '@id': `${origin}/services#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: meta.brandName,
          item: `${origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Services',
          item: `${origin}/services`,
        },
      ],
    }
    const webpageNode = {
      '@type': 'CollectionPage',
      '@id': `${origin}/services#webpage`,
      url: `${origin}/services`,
      name: routeMeta.title,
      description: routeMeta.description,
      inLanguage: 'en',
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#person` },
      breadcrumb: { '@id': `${origin}/services#breadcrumb` },
      ...(servicesListNode ? { mainEntity: { '@id': `${origin}/#services` } } : {}),
      ...(updatedAt ? { dateModified: updatedAt } : {}),
    }
    return {
      '@context': 'https://schema.org',
      '@graph': [
        personNode,
        orgNode,
        websiteNode,
        webpageNode,
        breadcrumbNode,
        ...(servicesListNode ? [servicesListNode] : []),
      ],
    }
  }

  if (cleanPath.startsWith('/services/') && routeContext?.service) {
    const svc = routeContext.service
    const routeMeta = resolveRouteSeoMetadata(portfolio, origin, env, {
      pathname: cleanPath,
      service: svc,
    })
    const svcUrl = `${origin}/services/${svc.slug}`
    const breadcrumbNode = {
      '@type': 'BreadcrumbList',
      '@id': `${svcUrl}#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: meta.brandName,
          item: `${origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Services',
          item: `${origin}/services`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: svc.title,
          item: svcUrl,
        },
      ],
    }
    const serviceNode = buildServiceSchemaItem(svc, true)
    const webpageNode = {
      '@type': 'ItemPage',
      '@id': `${svcUrl}#webpage`,
      url: svcUrl,
      name: routeMeta.title,
      description: routeMeta.description,
      inLanguage: 'en',
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#person` },
      mainEntity: { '@id': `${svcUrl}#service` },
      breadcrumb: { '@id': `${svcUrl}#breadcrumb` },
      ...(svc.updatedAt || updatedAt
        ? { dateModified: svc.updatedAt || updatedAt }
        : {}),
    }
    return {
      '@context': 'https://schema.org',
      '@graph': [
        personNode,
        orgNode,
        websiteNode,
        webpageNode,
        breadcrumbNode,
        serviceNode,
      ],
    }
  }

  if (cleanPath === '/credentials') {
    const routeMeta = resolveRouteSeoMetadata(portfolio, origin, env, {
      pathname: '/credentials',
      publishedCredentialsCount: visibleCredentials.length,
    })
    const breadcrumbNode = {
      '@type': 'BreadcrumbList',
      '@id': `${origin}/credentials#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: meta.brandName,
          item: `${origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Credentials',
          item: `${origin}/credentials`,
        },
      ],
    }
    const credentialsListNode =
      hasCredential.length > 0
        ? {
            '@type': 'ItemList',
            '@id': `${origin}/#credentials`,
            name:
              portfolio?.credentialsSection?.heading ||
              'Credentials & Certifications',
            numberOfItems: hasCredential.length,
            itemListElement: hasCredential.map((item, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              item,
            })),
          }
        : null
    const webpageNode = {
      '@type': 'CollectionPage',
      '@id': `${origin}/credentials#webpage`,
      url: `${origin}/credentials`,
      name: routeMeta.title,
      description: routeMeta.description,
      inLanguage: 'en',
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#person` },
      ...(credentialsListNode
        ? { mainEntity: { '@id': `${origin}/#credentials` } }
        : {}),
      breadcrumb: { '@id': `${origin}/credentials#breadcrumb` },
      ...(updatedAt ? { dateModified: updatedAt } : {}),
    }
    return {
      '@context': 'https://schema.org',
      '@graph': [
        personNode,
        orgNode,
        websiteNode,
        webpageNode,
        breadcrumbNode,
        ...(credentialsListNode ? [credentialsListNode] : []),
      ],
    }
  }

  if (cleanPath.startsWith('/credentials/') && routeContext?.credential) {
    const cred = routeContext.credential
    const routeMeta = resolveRouteSeoMetadata(portfolio, origin, env, {
      pathname: cleanPath,
      credential: cred,
    })
    const credUrl = `${origin}/credentials/${cred.slug}`
    const credTitle = cred.publicTitle || cred.officialTitle || cred.title
    const credTopics = dedupeStrings(
      [...(cred.skills || []), ...(cred.technologies || [])],
      20
    )
    const rawCredImg =
      cred.documentVisibility !== 'private' &&
      cred.attachment?.src &&
      cred.attachment.type !== 'pdf'
        ? toAbsoluteUrl(cred.attachment.src, origin)
        : ''
    const credImg = isCrawlablePublicAssetUrl(rawCredImg) ? rawCredImg : ''

    const breadcrumbNode = {
      '@type': 'BreadcrumbList',
      '@id': `${credUrl}#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: meta.brandName,
          item: `${origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Credentials',
          item: `${origin}/credentials`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: credTitle,
          item: credUrl,
        },
      ],
    }

    const credentialNode = JSON.parse(
      JSON.stringify({
        '@type': 'EducationalOccupationalCredential',
        '@id': `${credUrl}#credential`,
        name: cred.officialTitle || credTitle,
        ...(cred.publicTitle &&
        cred.officialTitle &&
        cred.publicTitle !== cred.officialTitle
          ? { alternateName: cred.publicTitle }
          : {}),
        credentialCategory:
          cred.credentialTypeLabel || cred.label || 'Credential',
        description: stripMarkdownBold(
          cred.fullDescription || cred.shortDescription || cred.summary || ''
        ),
        ...(cred.issueDate || cred.completionDate
          ? { dateCreated: cred.issueDate || cred.completionDate }
          : {}),
        ...(cred.expiryDate ? { expires: cred.expiryDate } : {}),
        ...(cred.credentialId ? { identifier: cred.credentialId } : {}),
        ...(cred.issuingOrganization || cred.institution
          ? {
              recognizedBy: {
                '@type': 'Organization',
                name: cred.issuingOrganization || cred.institution,
                ...(cred.issuerUrl ? { url: cred.issuerUrl } : {}),
              },
            }
          : {}),
        url: credUrl,
        ...(cred.verificationUrl ? { sameAs: cred.verificationUrl } : {}),
        ...(credTopics.length > 0 ? { about: credTopics } : {}),
        ...(credImg ? { image: credImg } : {}),
      })
    )

    const webpageNode = {
      '@type': 'ItemPage',
      '@id': `${credUrl}#webpage`,
      url: credUrl,
      name: routeMeta.title,
      description: routeMeta.description,
      inLanguage: 'en',
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#person` },
      mainEntity: { '@id': `${credUrl}#credential` },
      breadcrumb: { '@id': `${credUrl}#breadcrumb` },
      ...(cred.updatedAt || updatedAt
        ? { dateModified: cred.updatedAt || updatedAt }
        : {}),
    }

    return {
      '@context': 'https://schema.org',
      '@graph': [
        personNode,
        orgNode,
        websiteNode,
        webpageNode,
        breadcrumbNode,
        credentialNode,
      ],
    }
  }

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    '@id': `${origin}/#breadcrumb`,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: meta.brandName,
        item: `${origin}/`,
      },
    ],
  }

  const webpageNode = {
    '@type': 'ProfilePage',
    '@id': `${origin}/#webpage`,
    url: `${origin}/`,
    name: meta.title,
    description: meta.description,
    inLanguage: 'en',
    isPartOf: { '@id': `${origin}/#website` },
    about: { '@id': `${origin}/#person` },
    mainEntity: { '@id': `${origin}/#person` },
    breadcrumb: { '@id': `${origin}/#breadcrumb` },
    primaryImageOfPage: {
      '@type': 'ImageObject',
      url: meta.ogImageUrl,
      ...(meta.ogImageWidth ? { width: Number(meta.ogImageWidth) } : {}),
      ...(meta.ogImageHeight ? { height: Number(meta.ogImageHeight) } : {}),
    },
    dateCreated: '2024-06-01T00:00:00Z',
    ...(updatedAt ? { dateModified: updatedAt } : {}),
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: [
        'h1',
        '.hero-description',
        '.about-text p',
        '.contact-section p',
      ],
    },
  }

  const graph = [
    personNode,
    orgNode,
    websiteNode,
    webpageNode,
    breadcrumbNode,
    ...(projectsListNode ? [projectsListNode] : []),
    ...(servicesListNode ? [servicesListNode] : []),
    ...(trainingNode ? [trainingNode] : []),
  ]

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  }
}

export function buildRobotsTxt(origin = DEFAULT_CANONICAL_ORIGIN) {
  const sharedBotDirectives = [
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin',
    'Disallow: /orders/',
  ]
  const socialAndSearchAgents = [
    'LinkedInBot',
    'Twitterbot',
    'facebookexternalhit',
    'Facebot',
    'Slackbot',
    'Discordbot',
    'WhatsApp',
    'Applebot',
    'Embedly',
    'Iframely',
  ]

  const lines = []
  for (const agent of socialAndSearchAgents) {
    lines.push(`User-agent: ${agent}`, ...sharedBotDirectives, '')
  }

  lines.push(
    'User-agent: *',
    ...sharedBotDirectives,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    ''
  )

  return lines.join('\n')
}

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function buildBingSiteAuthXml(verificationToken = '') {
  const token = extractVerificationToken(verificationToken)
  if (!token) return ''
  return `<?xml version="1.0"?>\n<users>\n  <user>${escapeXml(token)}</user>\n</users>\n`
}

export function resolveRouteSeoMetadata(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  env = null,
  {
    pathname = '/',
    service = null,
    credential = null,
    publishedServicesCount = null,
    publishedCredentialsCount = null,
    experiences = [],
    services = [],
    credentials = [],
  } = {}
) {
  const base = resolveSeoMetadata(portfolio, origin, env, {
    experiences,
    services: service ? [service, ...services] : services,
    credentials: credential ? [credential, ...credentials] : credentials,
  })
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/'

  if (cleanPath.startsWith('/orders/')) {
    return {
      ...base,
      title: `Order Tracking — ${base.brandName}`,
      description: 'Private order tracking status page.',
      canonicalUrl: `${origin}${cleanPath}`,
      robots: 'noindex, nofollow, noarchive',
    }
  }

  if (cleanPath === '/services') {
    const robots =
      publishedServicesCount === 0
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    return {
      ...base,
      title: `Services — ${base.brandName}`,
      description:
        portfolio?.servicesSection?.intro ||
        `Software engineering, cloud architecture, QA testing, and consulting services by ${base.brandName}.`,
      canonicalUrl: `${origin}/services`,
      robots,
    }
  }

  if (cleanPath.startsWith('/services/') && service) {
    return {
      ...base,
      title: service.seoTitle || `${service.title} — Services | ${base.brandName}`,
      description:
        service.seoDescription ||
        stripMarkdownBold(service.shortDescription || service.tagline || base.description),
      canonicalUrl: `${origin}/services/${service.slug}`,
      ogImageUrl: service.heroImageUrl
        ? toAbsoluteUrl(service.heroImageUrl, origin) || base.ogImageUrl
        : base.ogImageUrl,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    }
  }

  if (cleanPath === '/credentials') {
    const robots =
      publishedCredentialsCount === 0
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    return {
      ...base,
      title: `Credentials & Certifications — ${base.brandName}`,
      description:
        portfolio?.credentialsSection?.summary ||
        `Verified academic degree, cloud certifications, and technical credentials earned by ${base.brandName}.`,
      canonicalUrl: `${origin}/credentials`,
      robots,
    }
  }

  if (cleanPath.startsWith('/credentials/') && credential) {
    return {
      ...base,
      title:
        credential.seoTitle ||
        `${credential.publicTitle || credential.officialTitle} — Credentials | ${base.brandName}`,
      description:
        credential.seoDescription ||
        stripMarkdownBold(
          credential.shortDescription ||
            credential.summary ||
            `${credential.officialTitle} issued by ${credential.issuingOrganization || 'verified issuer'}.`
        ),
      canonicalUrl: `${origin}/credentials/${credential.slug}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    }
  }

  return {
    ...base,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  }
}

function formatImageXmlBlock(img) {
  return `    <image:image>
      <image:loc>${escapeXml(img.loc)}</image:loc>${
    img.title ? `\n      <image:title>${escapeXml(img.title)}</image:title>` : ''
  }${
    img.caption
      ? `\n      <image:caption>${escapeXml(stripMarkdownBold(img.caption))}</image:caption>`
      : ''
  }
    </image:image>`
}

export function buildSitemapXml(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  updatedAt = null,
  publishedServices = [],
  publishedCredentials = []
) {
  const { brandName, fullName } = extractFullName(portfolio)
  const seoMeta = resolveSeoMetadata(portfolio, origin)
  const lastModDate =
    updatedAt && !Number.isNaN(Date.parse(updatedAt))
      ? new Date(updatedAt).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0]

  const imageEntries = []
  const seenImages = new Set()
  const addImage = (rawSrc, title, caption = '') => {
    const abs = preferOptimizedImageUrl(rawSrc, origin)
    if (!abs || seenImages.has(abs)) return
    if (!isCrawlablePublicAssetUrl(abs)) return
    if (/\.pdf(\?|$|#)/i.test(abs)) return
    seenImages.add(abs)
    imageEntries.push({ loc: abs, title, caption })
  }

  addImage(
    seoMeta.ogImageUrl,
    `${brandName} — ${seoMeta.jobTitle}`,
    `Official engineering portfolio preview for ${brandName} (${fullName})`
  )

  if (portfolio?.about?.visible !== false && portfolio?.about?.image?.src) {
    addImage(
      portfolio.about.image.src,
      `${brandName} Portrait`,
      portfolio.about.image.alt || `${brandName} (${fullName})`
    )
  }

  for (const project of portfolio?.projects || []) {
    if (project?.visible === false) continue
    if (project?.logo?.src) {
      addImage(
        project.logo.src,
        `${project.title} — ${brandName}`,
        project.logo.alt || project.description
      )
    }
    if (project?.previewImage) {
      addImage(
        project.previewImage,
        `${project.title} Preview — ${brandName}`,
        project.tagline || project.description
      )
    }
  }

  if (portfolio?.training?.visible !== false) {
    for (const media of portfolio.training?.media || []) {
      if (media?.visible !== false && media?.type === 'image' && media?.src) {
        addImage(
          media.src,
          media.alt || `Cloud Computing Training — ${brandName}`,
          portfolio.training?.description || ''
        )
      }
    }
  }

  for (const cred of portfolio?.credentials || []) {
    if (
      cred?.visible !== false &&
      cred?.attachment?.src &&
      cred.attachment.type !== 'pdf'
    ) {
      addImage(
        cred.attachment.src,
        `${cred.title} — ${brandName}`,
        cred.description || cred.institution || ''
      )
    }
  }

  for (const extra of portfolio?.extras || []) {
    if (extra?.visible !== false && extra?.logo?.src) {
      addImage(
        extra.logo.src,
        extra.title || brandName,
        extra.description || ''
      )
    }
  }

  const imageXml = imageEntries.map(formatImageXmlBlock).join('\n')

  const servicesList = Array.isArray(publishedServices) ? publishedServices : []
  const credentialsList = Array.isArray(publishedCredentials)
    ? publishedCredentials
    : []

  const urlBlocks = [
    `  <url>
    <loc>${escapeXml(`${origin}/`)}</loc>
    <lastmod>${escapeXml(lastModDate)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
${imageXml}
  </url>`,
  ]

  if (servicesList.length > 0) {
    urlBlocks.push(`  <url>
    <loc>${escapeXml(`${origin}/services`)}</loc>
    <lastmod>${escapeXml(lastModDate)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`)

    for (const svc of servicesList) {
      const heroAbs = svc?.heroImageUrl
        ? preferOptimizedImageUrl(svc.heroImageUrl, origin)
        : ''
      const svcImageXml =
        heroAbs &&
        isCrawlablePublicAssetUrl(heroAbs) &&
        !/\.pdf(\?|$|#)/i.test(heroAbs)
          ? `\n${formatImageXmlBlock({
              loc: heroAbs,
              title: `${svc.title} — ${brandName}`,
              caption: svc.tagline || svc.shortDescription || '',
            })}`
          : ''
      urlBlocks.push(`  <url>
    <loc>${escapeXml(`${origin}/services/${svc.slug}`)}</loc>
    <lastmod>${escapeXml((svc.updatedAt || lastModDate).slice(0, 10))}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>${svcImageXml}
  </url>`)
    }
  }

  if (credentialsList.length > 0) {
    urlBlocks.push(`  <url>
    <loc>${escapeXml(`${origin}/credentials`)}</loc>
    <lastmod>${escapeXml(lastModDate)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>
  </url>`)

    for (const cred of credentialsList) {
      const credImgAbs =
        cred?.documentVisibility !== 'private' &&
        cred?.attachment?.src &&
        cred.attachment.type !== 'pdf'
          ? preferOptimizedImageUrl(cred.attachment.src, origin)
          : ''
      const credImageXml =
        credImgAbs && isCrawlablePublicAssetUrl(credImgAbs)
          ? `\n${formatImageXmlBlock({
              loc: credImgAbs,
              title: `${cred.publicTitle || cred.officialTitle || cred.title} — ${brandName}`,
              caption: cred.shortDescription || cred.issuingOrganization || '',
            })}`
          : ''
      urlBlocks.push(`  <url>
    <loc>${escapeXml(`${origin}/credentials/${cred.slug}`)}</loc>
    <lastmod>${escapeXml((cred.updatedAt || lastModDate).slice(0, 10))}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.75</priority>${credImageXml}
  </url>`)
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urlBlocks.join('\n')}
</urlset>
`
}

export function buildLlmsTxt(
  portfolio,
  origin = DEFAULT_CANONICAL_ORIGIN,
  approvedReviews = [],
  publishedExperiences = [],
  publishedServices = [],
  publishedCredentials = []
) {
  const meta = resolveSeoMetadata(portfolio, origin)
  const lines = [
    `# ${meta.brandName} (${meta.fullName})`,
    '',
    `> ${meta.description}`,
    '',
    `- **Canonical URL**: ${origin}/`,
    `- **Role**: ${meta.jobTitle}`,
    `- **Organization**: ${meta.organizationName}`,
    ...(meta.email ? [`- **Email**: ${meta.email}`] : []),
    ...(meta.sameAs.length > 0
      ? [`- **Verified Profiles**: ${meta.sameAs.join(' | ')}`]
      : []),
    '',
  ]

  if (portfolio?.hero?.headline || portfolio?.hero?.description) {
    lines.push('## Overview', '')
    if (portfolio.hero.eyebrow) lines.push(`- **Focus**: ${portfolio.hero.eyebrow}`)
    if (portfolio.hero.headline) {
      lines.push(`- **Headline**: ${portfolio.hero.headline}`)
    }
    if (portfolio.hero.description) {
      lines.push('', stripMarkdownBold(portfolio.hero.description))
    }
    lines.push('')
  }

  if (
    portfolio?.about?.visible !== false &&
    Array.isArray(portfolio?.about?.paragraphs) &&
    portfolio.about.paragraphs.length > 0
  ) {
    lines.push(`## ${portfolio.about.heading || 'About'}`, '')
    for (const p of portfolio.about.paragraphs) {
      lines.push(stripMarkdownBold(p), '')
    }
  }

  const confirmedExperiences = (Array.isArray(publishedExperiences)
    ? publishedExperiences
    : []
  ).filter(
    (exp) =>
      exp &&
      (exp.classification === 'current' || exp.classification === 'past')
  )
  const plannedExperiences = (Array.isArray(publishedExperiences)
    ? publishedExperiences
    : []
  ).filter(
    (exp) =>
      exp &&
      (exp.classification === 'planned' || exp.classification === 'milestone')
  )

  if (
    portfolio?.experienceSection?.visible !== false &&
    confirmedExperiences.length > 0
  ) {
    lines.push('## Professional Experience', '')
    for (const exp of confirmedExperiences) {
      const range = formatExperienceTimelineRange(exp)
      const header = `### ${exp.title}${exp.organization ? ` — ${exp.organization}` : ''}`
      lines.push(header)
      lines.push(
        `- **Type**: ${exp.engagementLabel || exp.engagementType}${range ? ` (${range})` : ''}`
      )
      if (exp.shortDescription) {
        lines.push(stripMarkdownBold(exp.shortDescription))
      }
      if (Array.isArray(exp.projects) && exp.projects.length > 0) {
        lines.push(
          `- **Related Projects**: ${exp.projects.map((p) => p.title).join(', ')}`
        )
      }
      lines.push('')
    }
  }

  if (
    portfolio?.experienceSection?.visible !== false &&
    portfolio?.experienceSection?.showPlanned !== false &&
    plannedExperiences.length > 0
  ) {
    lines.push('## Upcoming & Planned Initiatives (Future Roadmap)', '')
    for (const exp of plannedExperiences) {
      const range = formatExperienceTimelineRange(exp)
      lines.push(
        `- **${exp.title}**${exp.organization ? ` (${exp.organization})` : ''}${range ? ` — ${range}` : ''}: ${stripMarkdownBold(exp.shortDescription || '')}`
      )
    }
    lines.push('')
  }

  const projects = sortProjectsByStatusAndTimeline(portfolio?.projects || [])
  if (portfolio?.projectsSection?.visible !== false && projects.length > 0) {
    lines.push('## Projects', '')
    for (const project of projects) {
      const tags = (project.tags || []).join(', ')
      const status = isProjectLive(project) ? 'LIVE' : project.status || 'IN DEVELOPMENT'
      lines.push(
        `### ${project.title} (${status})`,
        ...(project.tagline ? [`*${project.tagline}*`, ''] : []),
        stripMarkdownBold(project.description),
        ...(tags ? [`- **Stack**: ${tags}`] : []),
        ...(project.liveUrl ? [`- **URL**: ${project.liveUrl}`] : []),
        ''
      )
    }
  }

  const skills = (portfolio?.skills || []).filter((s) => s && s.visible !== false)
  if (portfolio?.skillsSection?.visible !== false && skills.length > 0) {
    lines.push('## Technical Skills', '')
    for (const group of skills) {
      lines.push(`- **${group.title}**: ${(group.items || []).join(', ')}`)
    }
    lines.push('')
  }

  if (portfolio?.training?.visible !== false) {
    lines.push('## Training & Speaking', '')
    if (portfolio.training.metaValue) {
      lines.push(`- **Partner**: ${portfolio.training.metaValue}`)
    }
    if (portfolio.training.description) {
      lines.push(stripMarkdownBold(portfolio.training.description))
    }
    for (const detail of portfolio.training?.details || []) {
      if (detail?.visible !== false) {
        lines.push(`- **${detail.title}**: ${stripMarkdownBold(detail.description)}`)
      }
    }
    lines.push('')
  }

  const credentials =
    Array.isArray(publishedCredentials) && publishedCredentials.length > 0
      ? publishedCredentials
      : (portfolio?.credentials || []).filter((c) => c && c.visible !== false)
  if (
    portfolio?.credentialsSection?.visible !== false &&
    credentials.length > 0
  ) {
    lines.push(`## Education & Credentials (${origin}/credentials)`, '')
    for (const cred of credentials) {
      lines.push(
        `- **${cred.publicTitle || cred.title}** (${cred.issuingOrganization || cred.institution || cred.label}${cred.slug ? ` — ${origin}/credentials/${cred.slug}` : ''}): ${stripMarkdownBold(cred.shortDescription || cred.description || '')}`
      )
    }
    lines.push('')
  }

  if (Array.isArray(publishedServices) && publishedServices.length > 0) {
    lines.push(`## Services (${origin}/services)`, '')
    for (const svc of publishedServices) {
      lines.push(
        `- **${svc.title}** (${origin}/services/${svc.slug}): ${stripMarkdownBold(svc.shortDescription || svc.tagline || '')}`
      )
    }
    lines.push('')
  }

  const extras = (portfolio?.extras || []).filter((e) => e && e.visible !== false)
  if (portfolio?.extrasSection?.visible !== false && extras.length > 0) {
    lines.push('## Creative Work', '')
    if (portfolio.extrasSection?.intro) {
      lines.push(stripMarkdownBold(portfolio.extrasSection.intro), '')
    }
    for (const extra of extras) {
      lines.push(
        `### ${extra.title}`,
        stripMarkdownBold(extra.description),
        ...(extra.ctaHref || extra.liveUrl
          ? [`- **URL**: ${extra.ctaHref || extra.liveUrl}`]
          : []),
        ''
      )
    }
  }

  if (
    portfolio?.reviewsSection?.visible !== false &&
    Array.isArray(approvedReviews) &&
    approvedReviews.length > 0
  ) {
    const summary = computeReviewsSummary(approvedReviews)
    lines.push(
      '## Reviews & Testimonials',
      '',
      `- **Average Rating**: ${summary.averageRating.toFixed(1)} / 5.0 (${summary.totalCount} reviews)`,
      ''
    )
    for (const rev of approvedReviews.slice(0, 12)) {
      lines.push(
        `- **${rev.reviewerName}**${rev.reviewerRole ? ` (${rev.reviewerRole})` : ''} [${rev.rating}/5]: "${rev.comment}"`
      )
    }
    lines.push('')
  }

  return lines.join('\n')
}
