import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import App from '../src/App.jsx'
import {
  DEFAULT_PORTFOLIO,
  isSafeMediaOrLinkUrl,
  normalizePortfolioData,
  parseProjectHttpUrl,
} from '../src/data/defaultPortfolio.js'
import {
  MAX_INVITE_EMAIL_LENGTH,
  MAX_INVITE_MESSAGE_LENGTH,
  MAX_INVITE_PHONE_LENGTH,
  MAX_INVITE_RECIPIENT_NAME_LENGTH,
  MAX_INVITE_SERVICE_LENGTH,
  MAX_OWNER_REPLY_LENGTH,
  MAX_PROFILES_PER_REVIEW,
  MAX_RELATIONSHIP_LENGTH,
  MAX_REVIEWER_NAME_LENGTH,
  MAX_REVIEWER_ROLE_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  MIN_REVIEW_COMMENT_LENGTH,
  REVIEW_EDIT_WINDOW_MS,
  buildInviteUrl,
  composeReviewInviteMessage,
  computeReviewsSummary,
  isPlaceholderOrMissingAvatar,
  normalizeProfileLinks,
  repairStoredProfiles,
} from '../src/data/reviewsMeta.js'
import {
  applyLargeCardPreviewVariant,
  buildBingSiteAuthXml,
  buildJsonLdGraph,
  buildLlmsTxt,
  buildOembedPayload,
  buildRobotsTxt,
  buildSitemapXml,
  buildSocialPreviewHtml,
  extractVerificationToken,
  isLargeCardOnlyBot,
  isSocialPreviewBot,
  resolveCanonicalOrigin,
  resolveFallbackHostRedirectUrl,
  resolveRouteSeoMetadata,
  serializeJsonForHtml,
} from '../src/seo/portfolioSeo.js'
import { generatePortfolioContentAssist } from './ai.js'
import {
  ensureCredentialsSchema,
  handleAdminCredentialRoutes,
  handlePublicCredentialRoutes,
  readPublicCredentialBySlug,
  readPublicCredentials,
  seedLegacyCredentialsIfEmpty,
  syncCredentialSmartOrderIfNeeded,
  syncLegacyCredentialAttachments,
  syncPublishedCredentialDocumentsPublic,
  upgradeBoilerplateCredentialDescriptions,
} from './credentials.js'
import {
  ensureExperienceSchema,
  handleAdminExperienceRoutes,
  handlePublicExperienceRoutes,
  readPublicExperiences,
  seedVerifiedDraftExperiencesIfFresh,
} from './experience.js'
import {
  inspectUrlFrameSupport,
  isAllowedPortfolioPreviewUrl,
} from './frameCheck.js'
import {
  ensurePaymentsSchema,
  handleAdminPaymentRoutes,
  handlePublicPaymentRoutes,
} from './payments.js'
import {
  ensurePricingEngineSchema,
  handleAdminPricingRoutes,
  handlePublicPricingRoutes,
  runScheduledPricingSync,
  seedComprehensiveServicesAndResourcesIfNeeded,
} from './pricingEngine.js'
import {
  ensureResourcesSchema,
  handleAdminResourceRoutes,
} from './resources.js'
import {
  AVATAR_RESOLVER_VERSION,
  resolveReviewerAvatar,
} from './reviewAvatars.js'
import {
  authenticateAdminCredentials,
  ensureSecuritySchema,
  handleAdminSystemRoutes,
  recordAuditLog,
  requirePermission,
  verifyPrivateMediaToken,
} from './security.js'
import {
  ensureServicesSchema,
  handleAdminServiceRoutes,
  handlePublicServiceRoutes,
  readPublicServiceBySlug,
  readPublicServices,
} from './services.js'

const SESSION_COOKIE_NAME = 'sji_admin_session'
const REVIEW_OWN_COOKIE_NAME = 'sji_review_own'
const SESSION_TTL_SECONDS = 60 * 60 * 12 // 12 hours
const MAX_LOGIN_FAILS = 5
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000
const MAX_MEDIA_CHUNK_BYTES = 256 * 1024 // 256 KB per D1 BLOB chunk
const MAX_MEDIA_FILE_BYTES = 25 * 1024 * 1024 // 25 MB max per uploaded file
const MAX_PORTFOLIO_JSON_BYTES = 512 * 1024 // 512 KB sanity cap
const MAX_REVIEW_BODY_BYTES = 320 * 1024 // 320 KB sanity cap (supports optional compressed avatar photo)
const REVIEW_MIN_FILL_MS = 2000 // Reject automated sub-2s form blasts
const REVIEW_CHALLENGE_TTL_MS = 6 * 60 * 60 * 1000 // 6 hours
const REVIEW_COOLDOWN_MS = 45 * 1000 // 45s between reviews per IP
const REVIEW_RATE_WINDOW_MS = 60 * 60 * 1000 // 1 hour window
const MAX_REVIEWS_PER_WINDOW = 4
const DEFAULT_REVIEWS_SETTINGS = {
  moderationMode: 'auto',
  publicSubmissionsEnabled: true,
}

const ALLOWED_MEDIA_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
])

const initializedDbs = new WeakSet()
const schemaInitPromises = new WeakMap()

function isMissingSchemaError(error) {
  const msg = String(error?.message || error || '')
  return /no such table|no such column/i.test(msg)
}

const SOCIAL_PREVIEW_CACHE_PATHS = {
  '/': {
    portrait: '/__preview-social',
    card: '/__preview-social-card',
  },
  '/services': {
    portrait: '/__preview-services-social',
    card: '/__preview-services-social-card',
  },
}

const PUBLIC_EDGE_CACHE_PATHS = [
  '/',
  '/services',
  '/__preview-social',
  '/__preview-social-card',
  '/__preview-services-social',
  '/__preview-services-social-card',
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/oembed.json',
]

const PUBLIC_CACHE_VERSION = '2026-12-15-full-scale-inline-customizer-v28'
const MEDIA_EDGE_CACHE_VERSION = 'v1'
const MAX_EDGE_CACHEABLE_MEDIA_BYTES = 10 * 1024 * 1024
const MAX_VIDEO_OPEN_ENDED_RANGE_BYTES = 1024 * 1024
const FRAME_CHECK_CACHE_TTL_MS = 15 * 60 * 1000
const FRAME_CHECK_ERROR_CACHE_TTL_MS = 30 * 1000
const frameCheckCache = new Map()

function buildPublicCacheKey(origin, cachePath) {
  const u = new URL(cachePath, origin)
  u.searchParams.set('__v', PUBLIC_CACHE_VERSION)
  return new Request(u.href, { method: 'GET' })
}

function buildMediaEdgeCacheKey(origin, mediaId) {
  const u = new URL(`/__media-edge/${encodeURIComponent(mediaId)}`, origin)
  u.searchParams.set('__v', MEDIA_EDGE_CACHE_VERSION)
  return new Request(u.href, { method: 'GET' })
}

function collectCacheOrigins(requestOrigin, env) {
  const origins = new Set()
  if (requestOrigin) origins.add(requestOrigin)
  for (const candidate of [env?.CANONICAL_ORIGIN, env?.SITE_URL]) {
    if (typeof candidate === 'string' && candidate.trim()) {
      try {
        origins.add(new URL(candidate.trim()).origin)
      } catch {
        // Ignore malformed configured origin
      }
    }
  }
  return origins
}

function purgeMediaEdgeCache(requestOrigin, mediaIds, env, ctx) {
  const edgeCache =
    typeof caches !== 'undefined' && caches?.default ? caches.default : null
  if (!edgeCache) return
  const list = Array.isArray(mediaIds) ? mediaIds : [mediaIds]
  const cleanIds = [...new Set(list.map((id) => String(id || '').trim()).filter(Boolean))]
  if (cleanIds.length === 0) return

  const origins = collectCacheOrigins(requestOrigin, env)
  const deletions = []
  for (const origin of origins) {
    for (const id of cleanIds) {
      deletions.push(
        edgeCache.delete(buildMediaEdgeCacheKey(origin, id)).catch(() => false)
      )
    }
  }
  const promise = Promise.allSettled(deletions)
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(promise)
  }
}

function purgePublicEdgeCache(requestOrigin, env, ctx) {
  const edgeCache =
    typeof caches !== 'undefined' && caches?.default ? caches.default : null
  if (!edgeCache) return

  const origins = new Set([requestOrigin])
  for (const candidate of [env?.CANONICAL_ORIGIN, env?.SITE_URL]) {
    if (typeof candidate === 'string' && candidate.trim()) {
      try {
        origins.add(new URL(candidate.trim()).origin)
      } catch {
        // Ignore malformed configured origin
      }
    }
  }

  const deletions = []
  for (const origin of origins) {
    for (const cachePath of PUBLIC_EDGE_CACHE_PATHS) {
      deletions.push(
        edgeCache.delete(buildPublicCacheKey(origin, cachePath)).catch(() => false)
      )
    }
  }

  const indexNowKey =
    typeof env?.INDEXNOW_KEY === 'string' ? env.INDEXNOW_KEY.trim() : ''
  if (indexNowKey) {
    for (const origin of origins) {
      try {
        const parsed = new URL(origin)
        if (
          parsed.protocol === 'https:' &&
          parsed.hostname !== 'localhost' &&
          parsed.hostname !== '127.0.0.1'
        ) {
          deletions.push(
            fetch('https://api.indexnow.org/indexnow', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
              body: JSON.stringify({
                host: parsed.hostname,
                key: indexNowKey,
                keyLocation: `${origin}/${indexNowKey}.txt`,
                urlList: [`${origin}/`, `${origin}/services`],
              }),
            }).catch(() => null)
          )
          break
        }
      } catch {
        // Ignore malformed IndexNow origin
      }
    }
  }

  const promise = Promise.allSettled(deletions)
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(promise)
  }
}

async function cachedPublicResponse(request, cachePath, ctx, buildFn) {
  const url = new URL(request.url)
  const edgeCache =
    typeof caches !== 'undefined' && caches?.default ? caches.default : null
  const cacheKey = buildPublicCacheKey(url.origin, cachePath)

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey)
      if (cached) {
        const ifNoneMatch = request.headers.get('If-None-Match')
        const cachedEtag = cached.headers.get('ETag')
        if (ifNoneMatch && cachedEtag && ifNoneMatch === cachedEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: cachedEtag,
              'Cache-Control':
                cached.headers.get('Cache-Control') || 'public, max-age=60',
            },
          })
        }
        if (request.method === 'HEAD') {
          return new Response(null, {
            status: cached.status,
            headers: cached.headers,
          })
        }
        return cached
      }
    } catch {
      // Ignore edge cache read failures and generate fresh response
    }
  }

  const fullResponse = await buildFn()
  if (edgeCache && fullResponse && fullResponse.status === 200) {
    const putPromise = edgeCache.put(cacheKey, fullResponse.clone()).catch(() => {})
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise)
    } else {
      await putPromise
    }
  }

  const ifNoneMatch = request.headers.get('If-None-Match')
  const responseEtag = fullResponse?.headers?.get('ETag')
  if (
    fullResponse &&
    fullResponse.status === 200 &&
    ifNoneMatch &&
    responseEtag &&
    ifNoneMatch === responseEtag
  ) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: responseEtag,
        'Cache-Control':
          fullResponse.headers.get('Cache-Control') || 'public, max-age=60',
      },
    })
  }

  if (request.method === 'HEAD' && fullResponse) {
    return new Response(null, {
      status: fullResponse.status,
      headers: fullResponse.headers,
    })
  }

  return fullResponse
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders,
    },
  })
}

export function normalizeRoutePath(value) {
  if (typeof value !== 'string') return '/admin'
  let trimmed = value.trim()
  if (!trimmed) return '/admin'
  if (!trimmed.startsWith('/')) trimmed = `/${trimmed}`
  if (trimmed.length > 1) {
    trimmed = trimmed.replace(/\/+$/, '')
  }
  return trimmed
}

function base64UrlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((str.length + 3) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function constantTimeEqual(aBytes, bBytes) {
  if (!(aBytes instanceof Uint8Array) || !(bBytes instanceof Uint8Array)) {
    return false
  }
  if (aBytes.length !== bBytes.length || aBytes.length === 0) {
    return false
  }
  let diff = 0
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i]
  }
  return diff === 0
}

function constantTimeStringEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false
  }
  const encoder = new TextEncoder()
  return constantTimeEqual(encoder.encode(a), encoder.encode(b))
}

async function sha256BytesHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', arr)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function sha256Hex(text) {
  return sha256BytesHex(new TextEncoder().encode(text))
}

async function ensureDatabaseReady(db) {
  if (!db) return false
  if (initializedDbs.has(db)) return true
  if (schemaInitPromises.has(db)) return schemaInitPromises.get(db)

  const initPromise = (async () => {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS portfolio_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          data_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS media_files (
          id TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          byte_size INTEGER NOT NULL,
          chunk_count INTEGER NOT NULL,
          chunk_size INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS media_chunks (
          media_id TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          data BLOB NOT NULL,
          PRIMARY KEY (media_id, chunk_index)
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS internal_config (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS login_attempts (
          ip_hash TEXT PRIMARY KEY,
          fail_count INTEGER NOT NULL,
          first_fail_at INTEGER NOT NULL,
          locked_until INTEGER NOT NULL
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS reviews (
          id TEXT PRIMARY KEY,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          target_title TEXT NOT NULL,
          rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
          reviewer_name TEXT NOT NULL,
          reviewer_role TEXT NOT NULL DEFAULT '',
          relationship TEXT NOT NULL DEFAULT '',
          comment TEXT NOT NULL,
          profiles_json TEXT NOT NULL DEFAULT '[]',
          avatar_url TEXT NOT NULL DEFAULT '',
          avatar_source TEXT NOT NULL DEFAULT '',
          avatar_checked_at TEXT NOT NULL DEFAULT '',
          edit_token_hash TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'approved',
          verified INTEGER NOT NULL DEFAULT 0,
          verified_label TEXT NOT NULL DEFAULT '',
          featured INTEGER NOT NULL DEFAULT 0,
          owner_reply TEXT NOT NULL DEFAULT '',
          owner_reply_at TEXT NOT NULL DEFAULT '',
          invite_id TEXT NOT NULL DEFAULT '',
          challenge_nonce TEXT NOT NULL DEFAULT '',
          ip_hash TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      ),
      db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_reviews_status_created ON reviews (status, created_at DESC)'
      ),
      db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_reviews_target ON reviews (target_type, target_id, status)'
      ),
      db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_reviews_nonce ON reviews (challenge_nonce)'
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS review_invites (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          label TEXT NOT NULL DEFAULT 'Verified Collaborator',
          target_type TEXT NOT NULL DEFAULT '',
          target_id TEXT NOT NULL DEFAULT '',
          recipient_name TEXT NOT NULL DEFAULT '',
          recipient_email TEXT NOT NULL DEFAULT '',
          recipient_phone TEXT NOT NULL DEFAULT '',
          recipient_role TEXT NOT NULL DEFAULT '',
          service_offered TEXT NOT NULL DEFAULT '',
          relationship TEXT NOT NULL DEFAULT '',
          composed_message TEXT NOT NULL DEFAULT '',
          sent_via TEXT NOT NULL DEFAULT '',
          last_sent_at TEXT NOT NULL DEFAULT '',
          max_uses INTEGER NOT NULL DEFAULT 1,
          use_count INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          expires_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        )`
      ),
      db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_review_invites_code ON review_invites (code)'
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS review_rate_limits (
          ip_hash TEXT PRIMARY KEY,
          submission_count INTEGER NOT NULL,
          window_start INTEGER NOT NULL,
          last_submitted_at INTEGER NOT NULL
        )`
      ),
    ])

    const { results: reviewCols } = await db
      .prepare('PRAGMA table_info(reviews)')
      .all()
    const existingColumns = new Set((reviewCols || []).map((col) => col.name))

    if (!existingColumns.has('avatar_url')) {
      await db
        .prepare("ALTER TABLE reviews ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''")
        .run()
    }
    if (!existingColumns.has('edit_token_hash')) {
      await db
        .prepare(
          "ALTER TABLE reviews ADD COLUMN edit_token_hash TEXT NOT NULL DEFAULT ''"
        )
        .run()
    }
    if (!existingColumns.has('avatar_checked_at')) {
      await db
        .prepare(
          "ALTER TABLE reviews ADD COLUMN avatar_checked_at TEXT NOT NULL DEFAULT ''"
        )
        .run()
    }
    if (!existingColumns.has('avatar_source')) {
      await db
        .prepare(
          "ALTER TABLE reviews ADD COLUMN avatar_source TEXT NOT NULL DEFAULT ''"
        )
        .run()
    }

    const { results: inviteCols } = await db
      .prepare('PRAGMA table_info(review_invites)')
      .all()
    const existingInviteColumns = new Set((inviteCols || []).map((col) => col.name))
    const inviteMigrations = [
      ['recipient_name', "TEXT NOT NULL DEFAULT ''"],
      ['recipient_email', "TEXT NOT NULL DEFAULT ''"],
      ['recipient_phone', "TEXT NOT NULL DEFAULT ''"],
      ['recipient_role', "TEXT NOT NULL DEFAULT ''"],
      ['service_offered', "TEXT NOT NULL DEFAULT ''"],
      ['relationship', "TEXT NOT NULL DEFAULT ''"],
      ['composed_message', "TEXT NOT NULL DEFAULT ''"],
      ['sent_via', "TEXT NOT NULL DEFAULT ''"],
      ['last_sent_at', "TEXT NOT NULL DEFAULT ''"],
    ]
    for (const [colName, colDef] of inviteMigrations) {
      if (!existingInviteColumns.has(colName)) {
        await db
          .prepare(`ALTER TABLE review_invites ADD COLUMN ${colName} ${colDef}`)
          .run()
      }
    }

    const existing = await db
      .prepare('SELECT id, data_json FROM portfolio_state WHERE id = 1')
      .first()
    let seedLegacyCreds = DEFAULT_PORTFOLIO.credentials
    if (!existing) {
      const now = new Date().toISOString()
      await db
        .prepare(
          'INSERT OR IGNORE INTO portfolio_state (id, data_json, updated_at) VALUES (1, ?, ?)'
        )
        .bind(JSON.stringify(DEFAULT_PORTFOLIO), now)
        .run()
    } else if (existing.data_json) {
      try {
        const parsedExisting = JSON.parse(existing.data_json)
        if (Array.isArray(parsedExisting?.credentials) && parsedExisting.credentials.length > 0) {
          seedLegacyCreds = parsedExisting.credentials
        }
      } catch {
        // Fallback to DEFAULT_PORTFOLIO.credentials if malformed
      }
    }

    await ensureSecuritySchema(db)
    await ensureCredentialsSchema(db)
    await seedLegacyCredentialsIfEmpty(db, seedLegacyCreds)
    await syncLegacyCredentialAttachments(db)
    await syncPublishedCredentialDocumentsPublic(db)
    await upgradeBoilerplateCredentialDescriptions(db)
    await syncCredentialSmartOrderIfNeeded(db)
    await ensureServicesSchema(db)
    await ensurePaymentsSchema(db)
    await ensureResourcesSchema(db)
    await ensurePricingEngineSchema(db)
    await seedComprehensiveServicesAndResourcesIfNeeded(db)
    await ensureExperienceSchema(db)
    await seedVerifiedDraftExperiencesIfFresh(db)
    await applyDf1PortfolioRefreshIfNeeded(db)
    await syncProjectPreviewImagesIfNeeded(db)
    await applyConciseSeoCopyRefreshIfNeeded(db)

    initializedDbs.add(db)
    schemaInitPromises.delete(db)
    return true
  })()

  schemaInitPromises.set(db, initPromise)

  try {
    return await initPromise
  } catch (error) {
    schemaInitPromises.delete(db)
    throw error
  }
}

async function getSessionSecret(env) {
  if (typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.trim().length >= 16) {
    return env.SESSION_SECRET.trim()
  }
  if (!env.DB) {
    return null
  }
  await ensureDatabaseReady(env.DB)
  const row = await env.DB.prepare(
    'SELECT value FROM internal_config WHERE key = ?'
  )
    .bind('session_secret')
    .first()
  if (row?.value) {
    return row.value
  }
  const generatedBytes = new Uint8Array(32)
  crypto.getRandomValues(generatedBytes)
  const generated = base64UrlEncode(generatedBytes)
  const now = new Date().toISOString()
  await env.DB.prepare(
    'INSERT OR IGNORE INTO internal_config (key, value, updated_at) VALUES (?, ?, ?)'
  )
    .bind('session_secret', generated, now)
    .run()
  const finalRow = await env.DB.prepare(
    'SELECT value FROM internal_config WHERE key = ?'
  )
    .bind('session_secret')
    .first()
  return finalRow?.value || generated
}

async function signSessionToken(payloadObj, secret) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj))
  const payloadB64 = base64UrlEncode(payloadBytes)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payloadB64)
  )
  return `${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`
}

async function verifySessionToken(token, secret) {
  if (!token || !secret || typeof token !== 'string') return null
  const dotIdx = token.indexOf('.')
  if (dotIdx <= 0) return null
  const payloadB64 = token.slice(0, dotIdx)
  const sigB64 = token.slice(dotIdx + 1)

  let providedSig
  try {
    providedSig = base64UrlDecode(sigB64)
  } catch {
    return null
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64))
  )

  if (!constantTimeEqual(providedSig, expectedSig)) {
    return null
  }

  try {
    const payloadJson = new TextDecoder().decode(base64UrlDecode(payloadB64))
    const parsed = JSON.parse(payloadJson)
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function parseCookies(cookieHeader) {
  const map = {}
  if (!cookieHeader) return map
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=')
    if (idx === -1) return
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) map[key] = val
  })
  return map
}

function buildCookieHeader(request, token, maxAgeSeconds) {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (isHttps) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

async function extractOwnedReviewTokensFromRequest(request, secret) {
  const owned = new Map()
  if (!secret || !request) return owned
  const cookies = parseCookies(request.headers.get('Cookie'))
  const rawToken = cookies[REVIEW_OWN_COOKIE_NAME]
  if (!rawToken) return owned

  const payload = await verifySessionToken(rawToken, secret)
  if (!payload || payload.typ !== 'review-own' || !Array.isArray(payload.items)) {
    return owned
  }

  const now = Date.now()
  for (const item of payload.items) {
    if (
      item &&
      typeof item.id === 'string' &&
      typeof item.h === 'string' &&
      typeof item.exp === 'number' &&
      item.exp > now
    ) {
      owned.set(item.id, item.h)
    }
  }
  return owned
}

async function buildReviewOwnershipCookieHeader(
  request,
  secret,
  existingMap,
  { addReviewId = '', addTokenHash = '', expiresAtMs = 0, removeReviewId = '' } = {}
) {
  const now = Date.now()
  const nextItems = []
  if (existingMap instanceof Map) {
    for (const [id, hash] of existingMap.entries()) {
      if (id && hash && id !== removeReviewId && id !== addReviewId) {
        nextItems.push({ id, h: hash, exp: now + REVIEW_EDIT_WINDOW_MS })
      }
    }
  }
  if (addReviewId && addTokenHash && expiresAtMs > now) {
    nextItems.push({ id: addReviewId, h: addTokenHash, exp: expiresAtMs })
  }
  const capped = nextItems.slice(-5)
  const maxExp =
    capped.reduce((mx, item) => Math.max(mx, item.exp), now) || now + REVIEW_EDIT_WINDOW_MS
  const signed = await signSessionToken(
    { typ: 'review-own', items: capped, exp: maxExp },
    secret
  )
  const isHttps = new URL(request.url).protocol === 'https:'
  const maxAge = Math.max(0, Math.ceil((maxExp - now) / 1000))
  const parts = [
    `${REVIEW_OWN_COOKIE_NAME}=${capped.length > 0 ? signed : ''}`,
    'HttpOnly',
    'Path=/api/reviews',
    'SameSite=Lax',
    `Max-Age=${capped.length > 0 ? maxAge : 0}`,
  ]
  if (isHttps) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

function assertSameOrigin(request) {
  const url = new URL(request.url)
  const origin = request.headers.get('Origin')
  if (origin && origin !== url.origin) {
    return false
  }
  const referer = request.headers.get('Referer')
  if (!origin && referer) {
    try {
      if (new URL(referer).origin !== url.origin) {
        return false
      }
    } catch {
      return false
    }
  }
  return true
}

async function getAuthenticatedSession(request, env) {
  const secret = await getSessionSecret(env)
  if (!secret) return null
  const cookies = parseCookies(request.headers.get('Cookie'))
  const token = cookies[SESSION_COOKIE_NAME]
  const payload = await verifySessionToken(token, secret)
  if (!payload) return null

  if (payload.sub === 'owner' || !payload.sub) {
    if (!env.ADMIN_PASSWORD_HASH || !env.ADMIN_PASSWORD_HASH.trim()) {
      return null
    }
    const expectedFingerprint = (await sha256Hex(env.ADMIN_PASSWORD_HASH.trim())).slice(0, 16)
    if (payload.ph !== expectedFingerprint) {
      return null
    }
    return {
      ...payload,
      sub: 'owner',
      role: 'owner',
      permissions: ['*'],
    }
  }

  if (env.DB) {
    const user = await env.DB.prepare(
      'SELECT id, email, display_name, role, permissions_json, password_hash, is_active FROM admin_users WHERE id = ?'
    )
      .bind(payload.sub)
      .first()
      .catch(() => null)
    if (!user || !user.is_active) return null
    const expectedFingerprint = (await sha256Hex(user.password_hash)).slice(0, 16)
    if (payload.ph !== expectedFingerprint) return null
    return {
      ...payload,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
    }
  }

  return null
}

async function getClientIpHash(request, secret) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  return sha256Hex(`${ip}:${secret || 'sji-rate-limit'}`)
}

async function checkRateLimit(db, ipHash) {
  if (!db) return { blocked: false, retryAfterSec: 0 }
  const now = Date.now()
  const row = await db
    .prepare(
      'SELECT fail_count, first_fail_at, locked_until FROM login_attempts WHERE ip_hash = ?'
    )
    .bind(ipHash)
    .first()
  if (!row) return { blocked: false, retryAfterSec: 0 }
  if (row.locked_until && now < row.locked_until) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((row.locked_until - now) / 1000)),
    }
  }
  return { blocked: false, retryAfterSec: 0 }
}

async function recordLoginFailure(db, ipHash) {
  if (!db) return
  const now = Date.now()
  const row = await db
    .prepare(
      'SELECT fail_count, first_fail_at, locked_until FROM login_attempts WHERE ip_hash = ?'
    )
    .bind(ipHash)
    .first()

  let failCount = 1
  let firstFailAt = now
  if (row && now - row.first_fail_at <= LOGIN_WINDOW_MS) {
    failCount = row.fail_count + 1
    firstFailAt = row.first_fail_at
  }
  const lockedUntil = failCount >= MAX_LOGIN_FAILS ? now + LOGIN_LOCKOUT_MS : 0

  await db
    .prepare(
      `INSERT INTO login_attempts (ip_hash, fail_count, first_fail_at, locked_until)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         fail_count = excluded.fail_count,
         first_fail_at = excluded.first_fail_at,
         locked_until = excluded.locked_until`
    )
    .bind(ipHash, failCount, firstFailAt, lockedUntil)
    .run()
}

async function clearLoginFailures(db, ipHash) {
  if (!db) return
  await db
    .prepare('DELETE FROM login_attempts WHERE ip_hash = ?')
    .bind(ipHash)
    .run()
}

function cleanSingleLine(value, maxLen) {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function cleanMultiline(value, maxLen) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen)
}

function parseJsonArraySafe(raw) {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function serializePublicReview(row, options = {}) {
  const viewerIpHash = options?.viewerIpHash || ''
  const ownedTokenHashes = options?.ownedTokenHashes
  const createdMs = Date.parse(row.created_at)
  const editExpiresAtMs = Number.isFinite(createdMs)
    ? createdMs + REVIEW_EDIT_WINDOW_MS
    : 0
  const withinWindow = editExpiresAtMs > Date.now()
  const cookieTokenHash =
    ownedTokenHashes instanceof Map ? ownedTokenHashes.get(row.id) || '' : ''
  const matchesIp = Boolean(
    viewerIpHash &&
      row.ip_hash &&
      constantTimeStringEqual(row.ip_hash, viewerIpHash)
  )
  const matchesCookie = Boolean(
    cookieTokenHash &&
      row.edit_token_hash &&
      constantTimeStringEqual(cookieTokenHash, row.edit_token_hash)
  )
  const canManage = Boolean(withinWindow && (matchesIp || matchesCookie))

  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    targetTitle: row.target_title,
    rating: Number(row.rating),
    reviewerName: row.reviewer_name,
    reviewerRole: row.reviewer_role || '',
    relationship: row.relationship || '',
    comment: row.comment,
    profiles: repairStoredProfiles(parseJsonArraySafe(row.profiles_json)).profiles,
    avatarUrl: row.avatar_url || '',
    avatarSource: row.avatar_source || '',
    verified: Boolean(row.verified),
    verifiedLabel: row.verified_label || (row.verified ? 'Verified Collaborator' : ''),
    featured: Boolean(row.featured),
    ownerReply: row.owner_reply || '',
    ownerReplyAt: row.owner_reply_at || '',
    createdAt: row.created_at,
    canManage,
    editExpiresAt: canManage ? new Date(editExpiresAtMs).toISOString() : '',
  }
}

function serializeAdminReview(row) {
  return {
    ...serializePublicReview(row),
    status: row.status || 'approved',
    inviteUsed: Boolean(row.invite_id),
    updatedAt: row.updated_at || row.created_at,
  }
}

function serializeReviewInvite(row) {
  const maxUses = Number(row.max_uses || 0)
  const useCount = Number(row.use_count || 0)
  const isExpired = Boolean(row.expires_at && row.expires_at <= new Date().toISOString())
  const isExhausted = maxUses > 0 && useCount >= maxUses
  return {
    id: row.id,
    code: row.code,
    label: row.label || 'Verified Collaborator',
    targetType: row.target_type || '',
    targetId: row.target_id || '',
    recipientName: row.recipient_name || '',
    recipientEmail: row.recipient_email || '',
    recipientPhone: row.recipient_phone || '',
    recipientRole: row.recipient_role || '',
    serviceOffered: row.service_offered || '',
    relationship: row.relationship || '',
    composedMessage: row.composed_message || '',
    sentVia: row.sent_via || '',
    lastSentAt: row.last_sent_at || '',
    maxUses,
    useCount,
    remainingUses: maxUses > 0 ? Math.max(0, maxUses - useCount) : null,
    active: Boolean(row.active) && !isExpired && !isExhausted,
    expired: isExpired,
    exhausted: isExhausted,
    expiresAt: row.expires_at || '',
    createdAt: row.created_at,
  }
}

function isEmailDeliveryConfigured(env) {
  return Boolean(env?.RESEND_API_KEY?.trim() && env?.INVITE_FROM_EMAIL?.trim())
}

async function sendInviteEmailViaResend(env, { to, subject, text, replyTo = '' }) {
  const apiKey = env?.RESEND_API_KEY?.trim()
  const from = env?.INVITE_FROM_EMAIL?.trim()
  if (!apiKey || !from || !to) {
    return { sent: false, reason: 'Email delivery is not configured on the server.' }
  }

  try {
    const payload = {
      from,
      to: [to],
      subject,
      text,
    }
    if (replyTo) {
      payload.reply_to = replyTo
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok) {
      return {
        sent: false,
        reason: result?.message || result?.error || 'Failed to deliver email via provider.',
      }
    }
    return { sent: true, id: result?.id || '' }
  } catch (err) {
    return { sent: false, reason: err?.message || 'Network error while sending email.' }
  }
}

function generateInviteCode(length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length]
  }
  return out
}

async function getReviewsSettings(env) {
  if (!env.DB) return { ...DEFAULT_REVIEWS_SETTINGS }
  await ensureDatabaseReady(env.DB)
  const row = await env.DB.prepare(
    'SELECT value FROM internal_config WHERE key = ?'
  )
    .bind('reviews_settings')
    .first()
  if (!row?.value) {
    return { ...DEFAULT_REVIEWS_SETTINGS }
  }
  try {
    const parsed = JSON.parse(row.value)
    return {
      moderationMode: parsed?.moderationMode === 'manual' ? 'manual' : 'auto',
      publicSubmissionsEnabled: parsed?.publicSubmissionsEnabled !== false,
    }
  } catch {
    return { ...DEFAULT_REVIEWS_SETTINGS }
  }
}

async function saveReviewsSettings(env, nextSettings) {
  const normalized = {
    moderationMode: nextSettings?.moderationMode === 'manual' ? 'manual' : 'auto',
    publicSubmissionsEnabled: nextSettings?.publicSubmissionsEnabled !== false,
  }
  const now = new Date().toISOString()
  await env.DB.prepare(
    `INSERT INTO internal_config (key, value, updated_at)
     VALUES ('reviews_settings', ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`
  )
    .bind(JSON.stringify(normalized), now)
    .run()
  return normalized
}

async function readApprovedReviewsAndSummary(db, viewerIpHash = '', options = {}) {
  if (!db) {
    return {
      reviews: [],
      summary: computeReviewsSummary([]),
    }
  }

  const querySql = `SELECT id, target_type, target_id, target_title, rating,
              reviewer_name, reviewer_role, relationship, comment,
              profiles_json, avatar_url, avatar_source, avatar_checked_at, verified,
              verified_label, featured, owner_reply, owner_reply_at,
              edit_token_hash, ip_hash, created_at
       FROM reviews
       WHERE status = 'approved'
       ORDER BY featured DESC, created_at DESC
       LIMIT 200`

  let results
  try {
    ;({ results } = await db.prepare(querySql).all())
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error
    await ensureDatabaseReady(db)
    ;({ results } = await db.prepare(querySql).all())
  }

  const rows = results || []

  for (const row of rows) {
    const rawProfiles = parseJsonArraySafe(row.profiles_json)
    if (rawProfiles.length === 0) continue
    const { profiles: repairedProfiles, changed } = repairStoredProfiles(rawProfiles)
    if (!changed) continue
    row.profiles_json = JSON.stringify(repairedProfiles)
    row.avatar_checked_at = ''
    if (!options?.skipAvatarBackfill) {
      try {
        await db
          .prepare(
            "UPDATE reviews SET profiles_json = ?, avatar_checked_at = '' WHERE id = ?"
          )
          .bind(row.profiles_json, row.id)
          .run()
      } catch {
        // Never fail review feed if self-heal write hits transient error
      }
    }
  }

  if (!options?.skipAvatarBackfill) {
    // Lazily backfill avatars for reviews with tagged profiles when no avatar is stored yet,
    // retrying once per resolver version or every 6 hours if an earlier lookup returned empty.
    const versionPrefix = `${AVATAR_RESOLVER_VERSION}:`
    const retryAfterMs = 6 * 60 * 60 * 1000
    const nowMs = Date.now()
    const uncheckedRows = rows
      .filter((row) => {
        if (
          row.avatar_url &&
          (row.avatar_source === 'upload' ||
            !isPlaceholderOrMissingAvatar(row.avatar_url))
        ) {
          return false
        }
        if (parseJsonArraySafe(row.profiles_json).length === 0) return false
        const checkedAt = String(row.avatar_checked_at || '')
        if (!checkedAt.startsWith(versionPrefix)) return true
        const checkedMs = Date.parse(checkedAt.slice(versionPrefix.length))
        return !Number.isFinite(checkedMs) || nowMs - checkedMs > retryAfterMs
      })
      .slice(0, 5)

    if (uncheckedRows.length > 0) {
      const checkedStamp = `${versionPrefix}${new Date().toISOString()}`
      const unavatarApiKey = String(options?.unavatarApiKey || '').trim()
      for (const row of uncheckedRows) {
        try {
          const profiles = parseJsonArraySafe(row.profiles_json)
          const resolved = await resolveReviewerAvatar('', profiles, {
            unavatarApiKey,
          })
          row.avatar_url = resolved.avatarUrl || ''
          row.avatar_source = resolved.avatarSource || ''
          row.avatar_checked_at = checkedStamp
          await db
            .prepare(
              'UPDATE reviews SET avatar_url = ?, avatar_source = ?, avatar_checked_at = ? WHERE id = ?'
            )
            .bind(row.avatar_url, row.avatar_source, checkedStamp, row.id)
            .run()
        } catch {
          // Never fail review feed if a profile fetch fails
        }
      }
    }
  }

  const reviews = rows.map((row) =>
    serializePublicReview(row, {
      viewerIpHash,
      ownedTokenHashes: options?.ownedTokenHashes,
    })
  )
  return {
    reviews,
    summary: computeReviewsSummary(reviews),
  }
}

async function issueReviewChallenge(secret) {
  if (!secret) return null
  return signSessionToken(
    {
      typ: 'review-challenge',
      iat: Date.now(),
      exp: Date.now() + REVIEW_CHALLENGE_TTL_MS,
      nonce: crypto.randomUUID(),
    },
    secret
  )
}

async function verifyReviewChallenge(token, secret) {
  if (!secret || !token) {
    return { ok: false, reason: 'missing' }
  }
  const payload = await verifySessionToken(token, secret)
  if (!payload || payload.typ !== 'review-challenge' || typeof payload.iat !== 'number' || !payload.nonce) {
    return { ok: false, reason: 'invalid' }
  }
  if (Date.now() - payload.iat < REVIEW_MIN_FILL_MS) {
    return { ok: false, reason: 'too-fast' }
  }
  return { ok: true, nonce: String(payload.nonce) }
}

async function checkReviewRateLimit(db, ipHash) {
  if (!db || !ipHash) return { blocked: false, retryAfterSec: 0 }
  const row = await db
    .prepare(
      'SELECT submission_count, window_start, last_submitted_at FROM review_rate_limits WHERE ip_hash = ?'
    )
    .bind(ipHash)
    .first()
  if (!row) return { blocked: false, retryAfterSec: 0 }

  const now = Date.now()
  const cooldownRemainingMs = REVIEW_COOLDOWN_MS - (now - Number(row.last_submitted_at || 0))
  if (cooldownRemainingMs > 0) {
    return {
      blocked: true,
      reason: 'cooldown',
      retryAfterSec: Math.max(1, Math.ceil(cooldownRemainingMs / 1000)),
    }
  }

  const windowElapsed = now - Number(row.window_start || 0)
  if (windowElapsed <= REVIEW_RATE_WINDOW_MS && Number(row.submission_count || 0) >= MAX_REVIEWS_PER_WINDOW) {
    return {
      blocked: true,
      reason: 'window',
      retryAfterSec: Math.max(1, Math.ceil((REVIEW_RATE_WINDOW_MS - windowElapsed) / 1000)),
    }
  }

  return { blocked: false, retryAfterSec: 0 }
}

async function recordReviewSubmission(db, ipHash) {
  if (!db || !ipHash) return
  const now = Date.now()
  const row = await db
    .prepare(
      'SELECT submission_count, window_start FROM review_rate_limits WHERE ip_hash = ?'
    )
    .bind(ipHash)
    .first()

  let submissionCount = 1
  let windowStart = now
  if (row && now - Number(row.window_start || 0) <= REVIEW_RATE_WINDOW_MS) {
    submissionCount = Number(row.submission_count || 0) + 1
    windowStart = Number(row.window_start || now)
  }

  await db
    .prepare(
      `INSERT INTO review_rate_limits (ip_hash, submission_count, window_start, last_submitted_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         submission_count = excluded.submission_count,
         window_start = excluded.window_start,
         last_submitted_at = excluded.last_submitted_at`
    )
    .bind(ipHash, submissionCount, windowStart, now)
    .run()
}

async function verifyTurnstileIfConfigured(env, token, remoteIp) {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim()
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim()
  if (!siteKey || !secretKey) {
    return { required: false, ok: true }
  }
  if (!token || typeof token !== 'string') {
    return { required: true, ok: false }
  }
  try {
    const formData = new FormData()
    formData.append('secret', secretKey)
    formData.append('response', token)
    if (remoteIp) formData.append('remoteip', remoteIp)

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    })
    const result = await res.json().catch(() => null)
    return { required: true, ok: Boolean(result?.success) }
  } catch {
    return { required: true, ok: false }
  }
}

async function findActiveInviteByCode(db, rawCode) {
  const normalizedCode = String(rawCode || '').trim().toUpperCase()
  if (!normalizedCode || normalizedCode.length > 32) {
    return { invite: null, reason: 'Invalid invite code.' }
  }
  const row = await db
    .prepare('SELECT * FROM review_invites WHERE UPPER(code) = ?')
    .bind(normalizedCode)
    .first()
  if (!row || !row.active) {
    return { invite: null, reason: 'This invite link is inactive or no longer exists.' }
  }
  const nowIso = new Date().toISOString()
  if (row.expires_at && row.expires_at <= nowIso) {
    return { invite: null, reason: 'This invite link has expired.' }
  }
  const maxUses = Number(row.max_uses || 0)
  const useCount = Number(row.use_count || 0)
  if (maxUses > 0 && useCount >= maxUses) {
    return { invite: null, reason: 'This invite link has already been used.' }
  }
  return { invite: row, reason: '' }
}

function validatePortfolioUrls(data) {
  const check = (value, allowMailto = false) => {
    if (!isSafeMediaOrLinkUrl(value, allowMailto)) {
      throw new Error(`Unsafe URL protocol detected: ${value}`)
    }
  }

  check(data.hero?.primaryCta?.href || '', true)
  check(data.hero?.secondaryCta?.href || '', true)
  check(data.about?.image?.src || '', false)
  if (data.site?.seo?.canonicalUrl) check(data.site.seo.canonicalUrl, false)
  if (data.site?.seo?.ogImage) check(data.site.seo.ogImage, false)

  for (const link of data.site?.navLinks || []) {
    check(link.href || '', false)
  }
  for (const project of data.projects || []) {
    check(project.liveUrl || '', false)
    if (project.logo?.src) check(project.logo.src, false)
    if (project.previewImage) check(project.previewImage, false)
  }
  for (const media of data.training?.media || []) {
    check(media.src || '', false)
  }
  for (const cred of data.credentials || []) {
    if (cred.attachment?.src) check(cred.attachment.src, false)
  }
  for (const extra of data.extras || []) {
    check(extra.liveUrl || '', false)
    check(extra.ctaHref || '', true)
    if (extra.logo?.src) check(extra.logo.src, false)
  }
  for (const action of data.contact?.actions || []) {
    check(action.href || '', true)
  }
}

const LEGACY_PORTFOLIO_SNAPSHOT = {
  seoTitle: 'Samuel John-Ibro — Software Engineer & Founder of chomkaTECH™',
  seoDescriptions: new Set([
    'Official portfolio of Samuel John-Ibro (Samuel Silachomka John-Ibro) — Software Engineer, AWS-certified builder, QA tester, and Founder of chomkaTECH™.',
    'Samuel Silachomka John-Ibro is a Software Engineer and founder of chomkaTECH™, focused on building practical software, cloud systems, AI-driven solutions, and quality engineering.',
    'Official portfolio of Samuel John-Ibro (Samuel Silachomka John-Ibro) — Software Engineer, AWS-certified builder, QA engineer, and Founder of chomkaTECH™. Creator of DF1, FixRoomAUN, silachomka, and edge-native cloud & AI platforms.',
  ]),
  seoKeywords:
    'Samuel John-Ibro, Samuel Silachomka John-Ibro, chomkaTECH, Software Engineer, Software Developer, QA Tester, Quality Engineering, AWS Certified Cloud Practitioner, Cloud, AI, Backend Development, Flutter, JavaScript, Python, silachomka',
  heroEyebrow: 'SOFTWARE ENGINEER • FOUNDER • BUILDER • QA TESTER',
  heroDescriptions: new Set([
    "I'm Samuel John-Ibro (Samuel Silachomka John-Ibro), a Software Engineer and AWS-certified developer focused on software development, cloud, AI, backend systems, and quality engineering. I'm also the founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.",
    "I'm Samuel Silachomka John-Ibro, a Software Engineer and AWS-certified developer focused on software development, cloud, AI, backend systems, and quality engineering. I'm also the founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.",
  ]),
  aboutParagraphsVariants: [
    [
      'I approach software engineering with a focus on practical problem solving, continuous learning, and building systems that can create meaningful impact.',
      'I am the founder of **chomkaTECH™**, a software and technology company through which I explore ideas, develop digital products, and build technology designed around real problems and real users.',
      'My interests span software engineering, cloud technologies, backend development, artificial intelligence, and quality engineering. I enjoy taking an idea from concept through design, development, testing, and iteration.',
      'Through both my professional work and the products I build, my goal is to create software that is useful, reliable, thoughtfully engineered, and capable of growing beyond the initial idea.',
    ],
    [
      'I approach software engineering with a focus on practical problem solving, rigorous system design, and building products that respect user trust and deliver measurable real-world value.',
      'I am the founder of **chomkaTECH™**, a software and technology company through which I architect and ship digital products—including **DF1**, a privacy-first AI media restoration and utility platform, **FixRoomAUN** for smart campus maintenance operations, **silachomka** for music and interactive commerce, and upcoming creative workspaces like **Studio** and **Orbit**.',
      'My work spans TypeScript, React, Hono, Cloudflare Workers & D1, AWS cloud architecture, Python backend services, Flutter cross-platform development, multimodal AI integration, and security-minded QA engineering—taking products from foundational vision and architecture decisions through automated testing and live edge deployment.',
      'Through both my engineering engagements and the platforms I build, my goal is to craft software that is fast, accessible, transparent, and resilient enough to grow seamlessly from its core workflow into a complete ecosystem.',
    ],
  ],
  experienceIntro:
    'Verified software engineering, leadership, technical training, and collaborative engagements—plus upcoming initiatives and milestones.',
  servicesIntro:
    'Flexible engineering, cloud, QA, and advisory engagements—configure packages, request custom quotations, book consultations, or track active orders.',
  credentialsSummary:
    'I continue expanding my technical capabilities through practical projects, professional testing, software development, technical training, and ongoing learning.',
  credentialDescriptions: {
    'cred-degree':
      "Bachelor's degree in Software Engineering with a focus on software development, systems, and engineering fundamentals.",
    'cred-aws':
      'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.',
    'cred-isc2':
      'Professional cybersecurity pathway supporting continued development in security and technology practices.',
  },
  reviewsIntro:
    'Ratings and reviews from clients, teammates, training participants, and users — with tagged profile pages so you can verify who wrote each review.',
  contactDescription:
    "I'm open to software engineering, QA/testing, AI, cloud, product development, and technical opportunities where I can contribute, solve problems, and continue growing as an engineer and builder.",
  projectDescriptions: {
    df1: 'A privacy-first, AI-assisted media restoration, enhancement, and utility workspace built around faithful enhancement—improving technical quality without altering the identity, character, or truth of the original media. Designed as a complete multi-medium suite: (1) Image Restoration & Utilities for archival photo recovery, conservative denoising, deblurring, scratch repair, optional colourisation, upscaling, and lossless/optimised format conversion; (2) Dedicated Audio Workflows with separate pipelines for speech intelligibility cleanup, natural vocal enhancement, and artefact-aware music restoration plus trimming, merging, and loudness control; (3) Asynchronous Video Restoration & Utilities for visual upscaling, denoising, stabilisation, audio extraction, compression, and durable background queues; and (4) Trust-by-Design Architecture featuring Faithful Restoration as default alongside transparent Maximum Enhancement, keyboard-accessible before/after inspection, immutable private original storage with short-lived signed access, automated retention cleanup, an atomic usage ledger, and a separate hardened Admin console on the Cloudflare edge.',
    silachomka:
      'Official artist platform and creative web experience engineered for music releases, an interactive beat store, visual archive, and sonic catalog under chomkaMUSIC™.',
    fixroomaun:
      'A smart campus maintenance platform designed to improve how students report maintenance issues and how staff manage, track, and resolve them.',
    orbit:
      'A software product being developed as part of the chomkaTECH™ ecosystem, focused on delivering a practical, polished, and thoughtfully engineered web experience.',
    studio:
      'A cross-platform creative workspace being developed by chomkaTECH™ for musicians, producers, and vocalists to capture, organize, edit, and manage their creative work.',
  },
  projectTaglines: {
    df1: 'Improve the quality. Preserve the original.',
    'project-mwnmzy74-zrw3k': 'Custom celebration cakes. Seamless from enquiry to delivery.',
    'fondant fusion': 'Custom celebration cakes. Seamless from enquiry to delivery.',
    silachomka: 'Music, beats, and visuals. Built into one sonic home.',
    fixroomaun: 'Report issues faster. Resolve campus maintenance transparently.',
    studio: 'Capture every spark. Organize your sound anywhere.',
    orbit: 'Bring work into focus. Move smoothly at edge speed.',
  },
}

/**
 * One-time idempotent D1 migration that smoothly adds DF1 and refreshes
 * unchanged baseline copy without overwriting custom edits made in Admin Studio.
 */
export async function applyDf1PortfolioRefreshIfNeeded(db) {
  if (!db) return false
  const flag = await db
    .prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind('portfolio_df1_refresh_v3')
    .first()
    .catch(() => null)
  if (flag?.value === '1') return false

  const now = new Date().toISOString()
  const row = await db
    .prepare('SELECT data_json FROM portfolio_state WHERE id = 1')
    .first()
    .catch(() => null)

  if (row?.data_json) {
    try {
      const current = normalizePortfolioData(JSON.parse(row.data_json))
      const defaultDf1 = DEFAULT_PORTFOLIO.projects.find((p) => p.id === 'df1')
      const defaultProjectMap = new Map(
        DEFAULT_PORTFOLIO.projects.map((p) => [p.id, p])
      )

      const hasDf1 = current.projects.some(
        (p) =>
          p?.id === 'df1' ||
          String(p?.liveUrl || '').toLowerCase().includes('df1.sjip.workers.dev')
      )

      let nextProjects = current.projects.map((proj) => {
        const defaultMatch = defaultProjectMap.get(proj.id)
        const titleKey = String(proj.title || '').trim().toLowerCase()
        const fallbackTagline =
          defaultMatch?.tagline ||
          LEGACY_PORTFOLIO_SNAPSHOT.projectTaglines[proj.id] ||
          LEGACY_PORTFOLIO_SNAPSHOT.projectTaglines[titleKey] ||
          ''

        if (!defaultMatch) {
          return {
            ...proj,
            tagline: String(proj.tagline || '').trim() || fallbackTagline,
          }
        }
        if (proj.id === 'df1' && defaultDf1) {
          const isLegacyLongDf1 =
            String(proj.description || '').trim() ===
              LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.df1 ||
            String(proj.description || '').startsWith(
              'A privacy-first, AI-assisted media restoration, enhancement, and utility workspace built around faithful enhancement'
            )
          return {
            ...proj,
            date: proj.date || defaultDf1.date,
            logo: proj.logo?.src ? proj.logo : defaultDf1.logo,
            previewImage: proj.previewImage || defaultDf1.previewImage,
            tagline: String(proj.tagline || '').trim() || defaultDf1.tagline,
            description:
              !proj.description || isLegacyLongDf1
                ? defaultDf1.description
                : proj.description,
          }
        }
        const legacyDesc = LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions[proj.id]
        const shouldRefreshDesc =
          legacyDesc && proj.description.trim() === legacyDesc.trim()
        return {
          ...proj,
          date: proj.date || defaultMatch.date,
          tagline: String(proj.tagline || '').trim() || fallbackTagline,
          previewImage: proj.previewImage || defaultMatch.previewImage || '',
          description: shouldRefreshDesc ? defaultMatch.description : proj.description,
          tags:
            shouldRefreshDesc && Array.isArray(defaultMatch.tags)
              ? defaultMatch.tags
              : proj.tags,
        }
      })

      if (!hasDf1 && defaultDf1) {
        nextProjects = [JSON.parse(JSON.stringify(defaultDf1)), ...nextProjects]
      }

      const defaultSkillsMap = new Map(
        DEFAULT_PORTFOLIO.skills.map((g) => [g.id, g])
      )
      const nextSkills = current.skills.map((group) => {
        const defGroup = defaultSkillsMap.get(group.id)
        if (!defGroup) return group
        const mergedItems = [...(group.items || [])]
        for (const item of defGroup.items || []) {
          if (!mergedItems.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
            mergedItems.push(item)
          }
        }
        return {
          ...group,
          title:
            ['Development', 'Frameworks & Platforms', 'Cloud & Infrastructure', 'Quality & AI'].includes(group.title)
              ? defGroup.title
              : group.title,
          description: group.description || defGroup.description || '',
          items: mergedItems,
        }
      })

      const defaultCredMap = new Map(
        DEFAULT_PORTFOLIO.credentials.map((c) => [c.id, c])
      )
      const nextCredentials = (current.credentials || []).map((cred) => {
        const defCred = defaultCredMap.get(cred.id)
        const legacyCredDesc = LEGACY_PORTFOLIO_SNAPSHOT.credentialDescriptions[cred.id]
        if (
          defCred &&
          legacyCredDesc &&
          String(cred.description || '').trim() === legacyCredDesc.trim()
        ) {
          return {
            ...cred,
            description: defCred.description,
          }
        }
        return cred
      })

      const seo = { ...current.site.seo }
      if (seo.title === LEGACY_PORTFOLIO_SNAPSHOT.seoTitle) {
        seo.title = DEFAULT_PORTFOLIO.site.seo.title
      }
      if (LEGACY_PORTFOLIO_SNAPSHOT.seoDescriptions.has(String(seo.description || '').trim())) {
        seo.description = DEFAULT_PORTFOLIO.site.seo.description
      }
      if (seo.keywords === LEGACY_PORTFOLIO_SNAPSHOT.seoKeywords) {
        seo.keywords = DEFAULT_PORTFOLIO.site.seo.keywords
      }

      const hero = { ...current.hero }
      if (hero.eyebrow === LEGACY_PORTFOLIO_SNAPSHOT.heroEyebrow) {
        hero.eyebrow = DEFAULT_PORTFOLIO.hero.eyebrow
      }
      if (LEGACY_PORTFOLIO_SNAPSHOT.heroDescriptions.has(String(hero.description || '').trim())) {
        hero.description = DEFAULT_PORTFOLIO.hero.description
      }

      const about = { ...current.about }
      const currentAboutJson = JSON.stringify(about.paragraphs || [])
      if (
        LEGACY_PORTFOLIO_SNAPSHOT.aboutParagraphsVariants.some(
          (variant) => JSON.stringify(variant) === currentAboutJson
        )
      ) {
        about.paragraphs = [...DEFAULT_PORTFOLIO.about.paragraphs]
      }

      const experienceSection = { ...current.experienceSection }
      if (experienceSection.intro === LEGACY_PORTFOLIO_SNAPSHOT.experienceIntro) {
        experienceSection.intro = DEFAULT_PORTFOLIO.experienceSection.intro
      }

      const servicesSection = { ...current.servicesSection }
      if (servicesSection.intro === LEGACY_PORTFOLIO_SNAPSHOT.servicesIntro) {
        servicesSection.intro = DEFAULT_PORTFOLIO.servicesSection.intro
      }

      const credentialsSection = { ...current.credentialsSection }
      if (credentialsSection.summary === LEGACY_PORTFOLIO_SNAPSHOT.credentialsSummary) {
        credentialsSection.summary = DEFAULT_PORTFOLIO.credentialsSection.summary
      }

      const reviewsSection = { ...current.reviewsSection }
      if (reviewsSection.intro === LEGACY_PORTFOLIO_SNAPSHOT.reviewsIntro) {
        reviewsSection.intro = DEFAULT_PORTFOLIO.reviewsSection.intro
      }

      const contact = { ...current.contact }
      if (contact.description === LEGACY_PORTFOLIO_SNAPSHOT.contactDescription) {
        contact.description = DEFAULT_PORTFOLIO.contact.description
      }

      const upgraded = normalizePortfolioData({
        ...current,
        site: { ...current.site, seo },
        hero,
        about,
        experienceSection,
        servicesSection,
        credentialsSection,
        credentials: nextCredentials,
        reviewsSection,
        contact,
        projects: nextProjects,
        skills: nextSkills,
      })

      await db
        .prepare('UPDATE portfolio_state SET data_json = ?, updated_at = ? WHERE id = 1')
        .bind(JSON.stringify(upgraded), now)
        .run()
    } catch {
      // Non-fatal: retain existing JSON if malformed
    }
  }

  // Sync DF1 link & updated skills into existing chomkaTECH founder experience if present
  try {
    const chomkaExp = await db
      .prepare('SELECT id, skills_json, detailed_description FROM experiences WHERE id = ?')
      .bind('exp-chomkatech-founder')
      .first()
      .catch(() => null)
    if (chomkaExp?.id) {
      const existingLink = await db
        .prepare('SELECT project_id FROM experience_projects WHERE experience_id = ? AND project_id = ?')
        .bind('exp-chomkatech-founder', 'df1')
        .first()
        .catch(() => null)
      if (!existingLink) {
        await db
          .prepare('UPDATE experience_projects SET display_order = display_order + 1 WHERE experience_id = ?')
          .bind('exp-chomkatech-founder')
          .run()
        await db
          .prepare(
            `INSERT INTO experience_projects (experience_id, project_id, role_note, display_order, created_at)
             VALUES ('exp-chomkatech-founder', 'df1', 'Flagship AI media restoration & utility platform', 0, ?)`
          )
          .bind(now)
          .run()
      }

      let skills = []
      try {
        skills = JSON.parse(chomkaExp.skills_json || '[]')
      } catch {
        skills = []
      }
      if (!Array.isArray(skills)) skills = []
      for (const s of ['TypeScript', 'Hono', 'Cloudflare Workers', 'Cloudflare D1', 'AI']) {
        if (!skills.some((item) => String(item).toLowerCase() === s.toLowerCase())) {
          skills.push(s)
        }
      }

      const legacyDetail =
        'Through **chomkaTECH™**, I explore ideas, design and engineer digital products, and build software around real problems and real users across web, cloud, and audio-creative tools.'
      const nextDetail =
        String(chomkaExp.detailed_description || '').trim() === legacyDetail
          ? 'At **chomkaTECH™**, I take products from idea to live launch—including **DF1** (AI media restoration), client web platforms, cloud backends, and creative software made for everyday users.'
          : chomkaExp.detailed_description

      await db
        .prepare('UPDATE experiences SET skills_json = ?, detailed_description = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(skills), nextDetail, now, 'exp-chomkatech-founder')
        .run()
    }
  } catch {
    // Experiences table may not exist in isolated portfolio unit tests
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('portfolio_df1_refresh_v3', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return true
}

function resolveDefaultPreviewForItem(item = {}) {
  const id = String(item?.id || '').toLowerCase()
  const title = String(item?.title || '').toLowerCase()
  const liveUrl = String(item?.liveUrl || item?.url || item?.ctaHref || '').toLowerCase()

  if (id === 'df1' || liveUrl.includes('df1.sjip.workers.dev')) {
    return '/assets/df1-preview.jpg'
  }
  if (
    liveUrl.includes('fondant-fusion.sjip.workers.dev') ||
    title.includes('fondant fusion')
  ) {
    return '/assets/fondant-fusion-preview.jpg'
  }
  if (id === 'silachomka' || id === 'silachomka-extra' || liveUrl.includes('silachomka.vercel.app')) {
    return '/assets/silachomka-preview.jpg'
  }
  if (id === 'fixroomaun' || liveUrl.includes('fixroom-aun.netlify.app')) {
    return '/assets/fixroomaun-preview.jpg'
  }
  return ''
}

/**
 * One-time idempotent backfill assigning real preview screenshots to live projects
 * and extras whose previewImage is empty, never overwriting custom Admin uploads.
 */
export async function syncProjectPreviewImagesIfNeeded(db) {
  if (!db) return false
  const flag = await db
    .prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind('portfolio_project_previews_v1')
    .first()
    .catch(() => null)
  if (flag?.value === '1') return false

  const now = new Date().toISOString()
  const row = await db
    .prepare('SELECT data_json FROM portfolio_state WHERE id = 1')
    .first()
    .catch(() => null)

  let updated = false
  if (row?.data_json) {
    try {
      const current = normalizePortfolioData(JSON.parse(row.data_json))
      const nextProjects = (current.projects || []).map((proj) => {
        if (String(proj?.previewImage || '').trim()) return proj
        const matched = resolveDefaultPreviewForItem(proj)
        if (!matched) return proj
        updated = true
        return { ...proj, previewImage: matched }
      })

      const nextExtras = (current.extras || []).map((extra) => {
        if (String(extra?.previewImage || '').trim()) return extra
        const matched = resolveDefaultPreviewForItem(extra)
        if (!matched) return extra
        updated = true
        return { ...extra, previewImage: matched }
      })

      if (updated) {
        const nextData = normalizePortfolioData({
          ...current,
          projects: nextProjects,
          extras: nextExtras,
        })
        await db
          .prepare('UPDATE portfolio_state SET data_json = ?, updated_at = ? WHERE id = 1')
          .bind(JSON.stringify(nextData), now)
          .run()
      }
    } catch {
      // Non-fatal: retain existing JSON if malformed
    }
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('portfolio_project_previews_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return updated
}

const PRIOR_VERBOSE_COPY_SNAPSHOT = {
  seoTitles: new Set([
    'Samuel John-Ibro — Software Engineer, Cloud & AI Builder | Founder of chomkaTECH™',
    LEGACY_PORTFOLIO_SNAPSHOT.seoTitle,
  ]),
  seoDescriptions: new Set([
    'Portfolio of Samuel John-Ibro (Samuel Silachomka John-Ibro) — Software Engineer, AWS-certified builder, QA engineer & Founder of chomkaTECH™. Creator of DF1, Fondant Fusion, FixRoomAUN, and silachomka.',
    ...LEGACY_PORTFOLIO_SNAPSHOT.seoDescriptions,
  ]),
  seoKeywords: new Set([
    'Samuel John-Ibro, Samuel Silachomka John-Ibro, chomkaTECH, DF1, Faithful Media Restoration, Software Engineer, Full-Stack Developer, QA Engineer, Quality Engineering, AWS Certified Cloud Practitioner, Cloudflare Workers, Cloudflare D1, TypeScript, React, Hono, AI Engineering, Edge Computing, Flutter, Python, Supabase, FixRoomAUN, silachomka',
    LEGACY_PORTFOLIO_SNAPSHOT.seoKeywords,
  ]),
  heroEyebrows: new Set([
    'SOFTWARE ENGINEER • FOUNDER • CLOUD & AI BUILDER • QA ENGINEER',
    LEGACY_PORTFOLIO_SNAPSHOT.heroEyebrow,
  ]),
  heroDescriptions: new Set([
    "I'm Samuel John-Ibro (Samuel Silachomka John-Ibro), a Software Engineer and AWS-certified developer focused on full-stack web & mobile engineering, Cloudflare edge & AWS cloud architecture, practical AI systems—including **DF1**, my faithful media restoration platform—backend engineering, and quality assurance. I'm also the founder of **chomkaTECH™**, a software and technology company building dependable digital products designed for real users.",
    ...LEGACY_PORTFOLIO_SNAPSHOT.heroDescriptions,
  ]),
  aboutParagraphsVariants: [
    [
      'I approach software engineering with a focus on practical problem solving, rigorous system design, and building products that respect user trust and deliver measurable real-world value.',
      'I am the founder of **chomkaTECH™**, a software and technology company through which I architect and ship digital products—including **DF1**, a privacy-first AI media restoration and utility platform, **Fondant Fusion** for custom bakery ordering and booking, **FixRoomAUN** for smart campus maintenance operations, **silachomka** for music and interactive commerce, and upcoming creative workspaces like **Studio** and **Orbit**.',
      'My work spans TypeScript, React, Hono, Cloudflare Workers & D1, AWS cloud architecture, Python backend services, Flutter cross-platform development, multimodal AI integration, and security-minded QA engineering—taking products from foundational vision and architecture decisions through automated testing and live edge deployment.',
      'Through both my engineering engagements and the platforms I build, my goal is to craft software that is fast, accessible, transparent, and resilient enough to grow seamlessly from its core workflow into a complete ecosystem.',
    ],
    ...LEGACY_PORTFOLIO_SNAPSHOT.aboutParagraphsVariants,
  ],
  experienceIntros: new Set([
    'Verified software engineering, product founding at chomkaTECH™, cloud computing instruction, and collaborative builds—alongside upcoming milestones.',
    LEGACY_PORTFOLIO_SNAPSHOT.experienceIntro,
  ]),
  servicesHeadings: new Set(['Services & engagements.']),
  servicesIntros: new Set([
    'End-to-end full-stack engineering, Cloudflare & AWS cloud architecture, AI integration, QA automation, and technical advisory—configure packages, request custom quotations, book consultations, or track active orders.',
    LEGACY_PORTFOLIO_SNAPSHOT.servicesIntro,
  ]),
  skillsHeadings: new Set(['Technical toolkit.']),
  skillDescriptions: {
    'skill-development': new Set([
      'Strongly typed application logic, scripting, mobile, and relational querying.',
    ]),
    'skill-frameworks': new Set([
      'Modern reactive frontends, lightweight edge APIs, cross-platform apps, and databases.',
    ]),
    'skill-cloud': new Set([
      'Global edge workers, serverless AWS infrastructure, CI/CD, and version control.',
    ]),
    'skill-quality': new Set([
      'Multimodal AI workflows, DSP media processing, automated testing, and security QA.',
    ]),
  },
  projectDescriptions: {
    df1: new Set([
      'A privacy-first, AI-assisted media restoration and utility platform for images, audio, and video—delivering faithful enhancement, interactive before/after comparison, and effortless format tools on the Cloudflare edge.',
      LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.df1,
    ]),
    'project-mwnmzy74-zrw3k': new Set([
      'An online storefront and booking platform that makes it easy for customers to order custom celebration cakes and for the bakery to manage requests from first enquiry to final delivery.',
    ]),
    silachomka: new Set([
      'Official artist platform and creative web experience engineered for music releases, an interactive beat store & licensing catalog, visual archive, and sonic storytelling under chomkaMUSIC™.',
      LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.silachomka,
    ]),
    fixroomaun: new Set([
      'A smart campus maintenance and operations platform enabling students to report facility issues with structured context while empowering staff to triage, assign, track, and resolve requests with full status transparency.',
      LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.fixroomaun,
    ]),
    studio: new Set([
      'A cross-platform creative workspace in development by chomkaTECH™ for musicians, producers, and vocalists to capture ideas instantaneously, organize multi-track sessions, annotate lyrics, and manage releases across mobile and desktop.',
      LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.studio,
    ]),
    orbit: new Set([
      'A next-generation web software product in development within the chomkaTECH™ ecosystem, engineered for unified workspace orchestration, high-clarity workflows, and fast edge-backed collaboration.',
      LEGACY_PORTFOLIO_SNAPSHOT.projectDescriptions.orbit,
    ]),
  },
  projectTaglines: {
    silachomka: new Set(['Music, beats, and visuals. Built into one sonic home.']),
    fixroomaun: new Set(['Report issues faster. Resolve campus maintenance transparently.']),
    orbit: new Set(['Bring work into focus. Move smoothly at edge speed.']),
  },
  fondantFusionNextDescription:
    'An online cake store and booking app that makes it easy to order custom celebration cakes and helps the bakery track every request to delivery.',
  trainingDescriptions: new Set([
    'AWS Cloud Computing Training delivered for the staff of Management Edge LTD, bringing practical cloud concepts and AWS-focused knowledge into a professional learning environment.',
  ]),
  trainingDetailDescriptions: {
    'training-detail-role': new Set([
      'Delivered an AWS-focused cloud computing training session for Management Edge LTD staff, translating technical cloud concepts into practical learning material.',
    ]),
    'training-detail-focus': new Set([
      'The training material covered cloud computing concepts and AWS technologies in a structured professional learning environment.',
    ]),
    'training-detail-exp': new Set([
      'This experience reflects another part of my work as an engineer and builder: understanding technical subjects and communicating them clearly to other people.',
    ]),
  },
  credentialsSummaries: new Set([
    'Continuously expanding engineering depth across software architecture, cloud infrastructure, cybersecurity, and practical product delivery.',
    LEGACY_PORTFOLIO_SNAPSHOT.credentialsSummary,
  ]),
  credentialDescriptions: {
    'cred-degree': new Set([
      "Bachelor's degree in Software Engineering covering software architecture, data structures, systems engineering, quality assurance, and applied product development.",
      LEGACY_PORTFOLIO_SNAPSHOT.credentialDescriptions['cred-degree'],
    ]),
    'cred-aws': new Set([
      'Industry-recognized AWS certification validating core cloud architecture, serverless compute, IAM security, networking, and cost governance.',
      LEGACY_PORTFOLIO_SNAPSHOT.credentialDescriptions['cred-aws'],
    ]),
    'cred-isc2': new Set([
      'Active cybersecurity pathway reinforcing secure software design, access control, threat modeling, and data protection practices.',
      LEGACY_PORTFOLIO_SNAPSHOT.credentialDescriptions['cred-isc2'],
    ]),
  },
  extrasIntros: new Set([
    'Outside of software engineering and cloud systems, I produce music, sound design, and audio-visual creative work as **silachomka**, exploring beats, Afro trap, and Afro highlife within chomkaMUSIC™ and Chomka Nation.',
  ]),
  extraDescriptions: {
    'silachomka-extra': new Set([
      'My official artist website featuring music releases, beat store, production catalog, and creative projects across Afro trap, Afro highlife, and experimental sound.',
    ]),
  },
  reviewsHeadings: new Set(['Words from collaborators.']),
  reviewsIntros: new Set([
    'Ratings and reviews from clients, teammates, training participants, and product users—with tagged profile links so you can verify who wrote each review.',
    LEGACY_PORTFOLIO_SNAPSHOT.reviewsIntro,
  ]),
  contactHeadings: new Set(["Let's build something meaningful."]),
  contactDescriptions: new Set([
    "I'm open to software engineering, full-stack & edge systems, AI product engineering, cloud architecture, and QA roles or collaborations where I can ship reliable, high-impact software.",
    LEGACY_PORTFOLIO_SNAPSHOT.contactDescription,
  ]),
}

/**
 * One-time idempotent D1 migration that upgrades verbose baseline portfolio copy
 * to concise, direct, SEO-friendly write-ups while preserving all custom Admin Studio
 * projects, uploads, attachments, verification codes, and custom text edits.
 */
export async function applyConciseSeoCopyRefreshIfNeeded(db) {
  if (!db) return false
  const flag = await db
    .prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind('portfolio_concise_seo_copy_v1')
    .first()
    .catch(() => null)
  if (flag?.value === '1') return false

  const now = new Date().toISOString()
  const row = await db
    .prepare('SELECT data_json FROM portfolio_state WHERE id = 1')
    .first()
    .catch(() => null)

  if (row?.data_json) {
    try {
      const current = normalizePortfolioData(JSON.parse(row.data_json))

      const seo = { ...current.site.seo }
      if (PRIOR_VERBOSE_COPY_SNAPSHOT.seoTitles.has(String(seo.title || '').trim())) {
        seo.title = DEFAULT_PORTFOLIO.site.seo.title
      }
      if (PRIOR_VERBOSE_COPY_SNAPSHOT.seoDescriptions.has(String(seo.description || '').trim())) {
        seo.description = DEFAULT_PORTFOLIO.site.seo.description
      }
      if (PRIOR_VERBOSE_COPY_SNAPSHOT.seoKeywords.has(String(seo.keywords || '').trim())) {
        seo.keywords = DEFAULT_PORTFOLIO.site.seo.keywords
      }

      const hero = { ...current.hero }
      if (PRIOR_VERBOSE_COPY_SNAPSHOT.heroEyebrows.has(String(hero.eyebrow || '').trim())) {
        hero.eyebrow = DEFAULT_PORTFOLIO.hero.eyebrow
      }
      if (PRIOR_VERBOSE_COPY_SNAPSHOT.heroDescriptions.has(String(hero.description || '').trim())) {
        hero.description = DEFAULT_PORTFOLIO.hero.description
      }

      const about = { ...current.about }
      const currentAboutJson = JSON.stringify(about.paragraphs || [])
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.aboutParagraphsVariants.some(
          (variant) => JSON.stringify(variant) === currentAboutJson
        )
      ) {
        about.paragraphs = [...DEFAULT_PORTFOLIO.about.paragraphs]
      }

      const experienceSection = { ...current.experienceSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.experienceIntros.has(
          String(experienceSection.intro || '').trim()
        )
      ) {
        experienceSection.intro = DEFAULT_PORTFOLIO.experienceSection.intro
      }

      const servicesSection = { ...current.servicesSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.servicesHeadings.has(
          String(servicesSection.heading || '').trim()
        )
      ) {
        servicesSection.heading = DEFAULT_PORTFOLIO.servicesSection.heading
      }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.servicesIntros.has(
          String(servicesSection.intro || '').trim()
        )
      ) {
        servicesSection.intro = DEFAULT_PORTFOLIO.servicesSection.intro
      }

      const defaultProjectMap = new Map(
        DEFAULT_PORTFOLIO.projects.map((p) => [p.id, p])
      )
      const nextProjects = (current.projects || []).map((proj) => {
        const defMatch = defaultProjectMap.get(proj.id)
        const priorDescs = PRIOR_VERBOSE_COPY_SNAPSHOT.projectDescriptions[proj.id]
        const priorTaglines = PRIOR_VERBOSE_COPY_SNAPSHOT.projectTaglines[proj.id]
        let nextDescription = proj.description
        let nextTagline = proj.tagline

        if (
          proj.id === 'project-mwnmzy74-zrw3k' &&
          priorDescs?.has(String(proj.description || '').trim())
        ) {
          nextDescription = PRIOR_VERBOSE_COPY_SNAPSHOT.fondantFusionNextDescription
        } else if (defMatch && priorDescs?.has(String(proj.description || '').trim())) {
          nextDescription = defMatch.description
        }

        if (defMatch && priorTaglines?.has(String(proj.tagline || '').trim())) {
          nextTagline = defMatch.tagline
        }

        return {
          ...proj,
          tagline: nextTagline,
          description: nextDescription,
        }
      })

      const skillsSection = { ...current.skillsSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.skillsHeadings.has(
          String(skillsSection.heading || '').trim()
        )
      ) {
        skillsSection.heading = DEFAULT_PORTFOLIO.skillsSection.heading
      }

      const defaultSkillsMap = new Map(
        DEFAULT_PORTFOLIO.skills.map((g) => [g.id, g])
      )
      const nextSkills = (current.skills || []).map((group) => {
        const defGroup = defaultSkillsMap.get(group.id)
        if (!defGroup) return group
        const priorDescs = PRIOR_VERBOSE_COPY_SNAPSHOT.skillDescriptions[group.id]
        const nextTitle =
          group.id === 'skill-quality' &&
          String(group.title || '').trim() === 'AI, Media & Quality Engineering'
            ? defGroup.title
            : group.title
        const nextDescription = priorDescs?.has(String(group.description || '').trim())
          ? defGroup.description
          : group.description
        return {
          ...group,
          title: nextTitle,
          description: nextDescription,
        }
      })

      const training = { ...current.training }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.trainingDescriptions.has(
          String(training.description || '').trim()
        )
      ) {
        training.description = DEFAULT_PORTFOLIO.training.description
      }
      const defaultTrainingDetails = new Map(
        DEFAULT_PORTFOLIO.training.details.map((d) => [d.id, d])
      )
      if (Array.isArray(training.details)) {
        training.details = training.details.map((detail) => {
          const defDetail = defaultTrainingDetails.get(detail.id)
          const priorDescs =
            PRIOR_VERBOSE_COPY_SNAPSHOT.trainingDetailDescriptions[detail.id]
          if (defDetail && priorDescs?.has(String(detail.description || '').trim())) {
            return { ...detail, description: defDetail.description }
          }
          return detail
        })
      }

      const credentialsSection = { ...current.credentialsSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.credentialsSummaries.has(
          String(credentialsSection.summary || '').trim()
        )
      ) {
        credentialsSection.summary = DEFAULT_PORTFOLIO.credentialsSection.summary
      }

      const defaultCredMap = new Map(
        DEFAULT_PORTFOLIO.credentials.map((c) => [c.id, c])
      )
      const nextCredentials = (current.credentials || []).map((cred) => {
        const defCred = defaultCredMap.get(cred.id)
        const priorDescs = PRIOR_VERBOSE_COPY_SNAPSHOT.credentialDescriptions[cred.id]
        if (defCred && priorDescs?.has(String(cred.description || '').trim())) {
          return { ...cred, description: defCred.description }
        }
        return cred
      })

      const extrasSection = { ...current.extrasSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.extrasIntros.has(
          String(extrasSection.intro || '').trim()
        )
      ) {
        extrasSection.intro = DEFAULT_PORTFOLIO.extrasSection.intro
      }

      const defaultExtraMap = new Map(
        DEFAULT_PORTFOLIO.extras.map((e) => [e.id, e])
      )
      const nextExtras = (current.extras || []).map((extra) => {
        const defExtra = defaultExtraMap.get(extra.id)
        const priorDescs = PRIOR_VERBOSE_COPY_SNAPSHOT.extraDescriptions[extra.id]
        if (defExtra && priorDescs?.has(String(extra.description || '').trim())) {
          return { ...extra, description: defExtra.description }
        }
        return extra
      })

      const reviewsSection = { ...current.reviewsSection }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.reviewsHeadings.has(
          String(reviewsSection.heading || '').trim()
        )
      ) {
        reviewsSection.heading = DEFAULT_PORTFOLIO.reviewsSection.heading
      }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.reviewsIntros.has(
          String(reviewsSection.intro || '').trim()
        )
      ) {
        reviewsSection.intro = DEFAULT_PORTFOLIO.reviewsSection.intro
      }

      const contact = { ...current.contact }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.contactHeadings.has(
          String(contact.heading || '').trim()
        )
      ) {
        contact.heading = DEFAULT_PORTFOLIO.contact.heading
      }
      if (
        PRIOR_VERBOSE_COPY_SNAPSHOT.contactDescriptions.has(
          String(contact.description || '').trim()
        )
      ) {
        contact.description = DEFAULT_PORTFOLIO.contact.description
      }

      const upgraded = normalizePortfolioData({
        ...current,
        site: { ...current.site, seo },
        hero,
        about,
        experienceSection,
        servicesSection,
        projects: nextProjects,
        skillsSection,
        skills: nextSkills,
        training,
        credentialsSection,
        credentials: nextCredentials,
        extrasSection,
        extras: nextExtras,
        reviewsSection,
        contact,
      })

      await db
        .prepare('UPDATE portfolio_state SET data_json = ?, updated_at = ? WHERE id = 1')
        .bind(JSON.stringify(upgraded), now)
        .run()
    } catch {
      // Non-fatal: retain existing JSON if malformed
    }
  }

  // Upgrade unchanged baseline copy in relational experiences table
  try {
    const expCopyTargets = [
      {
        id: 'exp-chomkatech-founder',
        priorShort: new Set([
          'Founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.',
        ]),
        nextShort:
          'Building web apps, mobile apps, cloud platforms, and AI products at chomkaTECH™.',
        priorDetailed: new Set([
          'Through **chomkaTECH™**, I architect and engineer digital products—including **DF1**, a privacy-first AI media restoration and utility platform—alongside web, cloud, and audio-creative tools designed for real users.',
          'Through **chomkaTECH™**, I explore ideas, design and engineer digital products, and build software around real problems and real users across web, cloud, and audio-creative tools.',
        ]),
        nextDetailed:
          'At **chomkaTECH™**, I take products from idea to live launch—including **DF1** (AI media restoration), client web platforms, cloud backends, and creative software made for everyday users.',
        priorResponsibilities: new Set([
          JSON.stringify([
            'Concept-to-production software design, development, testing, and iteration.',
            'Architecting digital products within the chomkaTECH™ ecosystem.',
          ]),
          JSON.stringify([
            'Concept-to-production software design, development, testing, and iteration.',
            'Architecting digital products within the chomkaTECH™ ecosystem, including DF1.',
          ]),
        ]),
        nextResponsibilities: [
          'Design, build, test, and launch full-stack web, mobile, and AI apps.',
          'Lead cloud architecture, QA software testing, and product updates across chomkaTECH™.',
        ],
      },
      {
        id: '45bf69bb1fc0490e88283a49bb1f697f',
        priorShort: new Set([
          'Designed and implemented independent cloud computing projects to develop practical experience with AWS infrastructure, serverless application development, cloud security, and machine learning services.',
        ]),
        nextShort:
          'Built hands-on AWS cloud projects covering serverless apps, web security, and machine learning.',
        priorDetailed: new Set([
          'Developed an inventory tracking solution using AWS Lambda and DynamoDB, explored AWS WAF for application security, and experimented with Amazon SageMaker for predictive modelling.',
        ]),
        nextDetailed:
          'Built a serverless inventory tracker with AWS Lambda and DynamoDB, tested AWS WAF for application security, and explored predictive modeling with Amazon SageMaker.',
      },
      {
        id: 'exp-management-edge-trainer',
        priorShort: new Set([
          'AWS Cloud Computing Training delivered for the staff of Management Edge LTD, bringing practical cloud concepts and AWS-focused knowledge into a professional learning environment.',
        ]),
        nextShort:
          'Taught hands-on AWS cloud computing to the team at Management Edge LTD.',
        priorDetailed: new Set([
          'Delivered an AWS-focused cloud computing training session for Management Edge LTD staff, translating technical cloud concepts and AWS services into structured, practical learning material.',
        ]),
        nextDetailed:
          'Led practical AWS and cloud computing sessions for Management Edge LTD staff, breaking down core cloud services and architecture into clear, usable skills.',
        priorResponsibilities: new Set([
          JSON.stringify([
            'Delivered AWS cloud computing concepts and practical training sessions for staff.',
            'Translated cloud architecture and AWS fundamentals into clear learning material.',
          ]),
        ]),
        nextResponsibilities: [
          'Taught AWS services and cloud computing fundamentals to company staff.',
          'Turned technical cloud topics into clear slides and real-world examples.',
        ],
      },
    ]

    for (const target of expCopyTargets) {
      const expRow = await db
        .prepare(
          'SELECT id, short_description, detailed_description, responsibilities_json FROM experiences WHERE id = ?'
        )
        .bind(target.id)
        .first()
        .catch(() => null)
      if (!expRow?.id) continue

      const nextShort = target.priorShort.has(String(expRow.short_description || '').trim())
        ? target.nextShort
        : expRow.short_description
      const nextDetailed = target.priorDetailed.has(
        String(expRow.detailed_description || '').trim()
      )
        ? target.nextDetailed
        : expRow.detailed_description
      const nextRespJson =
        target.priorResponsibilities &&
        target.priorResponsibilities.has(String(expRow.responsibilities_json || '').trim())
          ? JSON.stringify(target.nextResponsibilities)
          : expRow.responsibilities_json

      if (
        nextShort !== expRow.short_description ||
        nextDetailed !== expRow.detailed_description ||
        nextRespJson !== expRow.responsibilities_json
      ) {
        await db
          .prepare(
            'UPDATE experiences SET short_description = ?, detailed_description = ?, responsibilities_json = ?, updated_at = ? WHERE id = ?'
          )
          .bind(nextShort, nextDetailed, nextRespJson, now, target.id)
          .run()
      }
    }
  } catch {
    // Experiences table may not exist in isolated unit tests
  }

  // Upgrade unchanged baseline descriptions for the 3 flagship rows in relational credentials table
  try {
    for (const defCred of DEFAULT_PORTFOLIO.credentials) {
      const priorDescs = PRIOR_VERBOSE_COPY_SNAPSHOT.credentialDescriptions[defCred.id]
      if (!priorDescs) continue
      const credRow = await db
        .prepare(
          'SELECT id, short_description, full_description FROM credentials WHERE id = ?'
        )
        .bind(defCred.id)
        .first()
        .catch(() => null)
      if (!credRow?.id) continue

      const nextShort = priorDescs.has(String(credRow.short_description || '').trim())
        ? defCred.description
        : credRow.short_description
      const nextFull = priorDescs.has(String(credRow.full_description || '').trim())
        ? defCred.description
        : credRow.full_description

      if (
        nextShort !== credRow.short_description ||
        nextFull !== credRow.full_description
      ) {
        await db
          .prepare(
            'UPDATE credentials SET short_description = ?, full_description = ?, updated_at = ? WHERE id = ?'
          )
          .bind(nextShort, nextFull, now, defCred.id)
          .run()
      }
    }
  } catch {
    // Credentials table may not exist in isolated unit tests
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('portfolio_concise_seo_copy_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return true
}

async function readPortfolioFromDb(env) {
  if (!env.DB) {
    return {
      data: DEFAULT_PORTFOLIO,
      updatedAt: null,
      storage: 'fallback',
    }
  }

  if (!initializedDbs.has(env.DB)) {
    await ensureDatabaseReady(env.DB)
  }

  let row
  try {
    row = await env.DB.prepare(
      'SELECT data_json, updated_at FROM portfolio_state WHERE id = 1'
    ).first()
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error
    await ensureDatabaseReady(env.DB)
    row = await env.DB.prepare(
      'SELECT data_json, updated_at FROM portfolio_state WHERE id = 1'
    ).first()
  }

  if (!row?.data_json) {
    return {
      data: DEFAULT_PORTFOLIO,
      updatedAt: null,
      storage: 'd1',
    }
  }

  try {
    const parsed = JSON.parse(row.data_json)
    return {
      data: normalizePortfolioData(parsed),
      updatedAt: row.updated_at,
      storage: 'd1',
    }
  } catch {
    return {
      data: DEFAULT_PORTFOLIO,
      updatedAt: row.updated_at || null,
      storage: 'd1',
    }
  }
}

function sanitizeFilename(name) {
  const base = String(name || 'upload')
    .split(/[/\\]/)
    .pop()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80)
  return base || 'upload'
}

export function parseByteRange(rangeHeader, totalBytes, maxOpenEndedBytes = null) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) {
    return null
  }
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim()
  const dashIdx = spec.indexOf('-')
  if (dashIdx === -1) return null

  const startStr = spec.slice(0, dashIdx).trim()
  const endStr = spec.slice(dashIdx + 1).trim()

  let start
  let end
  let isOpenEnded = false
  if (startStr === '') {
    const suffix = Number(endStr)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, totalBytes - suffix)
    end = totalBytes - 1
  } else {
    start = Number(startStr)
    if (endStr === '') {
      isOpenEnded = true
      end = totalBytes - 1
    } else {
      end = Number(endStr)
    }
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= totalBytes
  ) {
    return { invalid: true }
  }

  let resolvedEnd = Math.min(end, totalBytes - 1)
  if (
    isOpenEnded &&
    Number.isInteger(maxOpenEndedBytes) &&
    maxOpenEndedBytes > 0
  ) {
    resolvedEnd = Math.min(resolvedEnd, start + maxOpenEndedBytes - 1)
  }

  return {
    invalid: false,
    start,
    end: resolvedEnd,
  }
}

async function handleServeMedia(request, env, mediaId, ctx = null) {
  if (!env.DB) {
    return new Response('Storage unavailable', { status: 503 })
  }

  const reqUrl = new URL(request.url)
  const rangeHeader = request.headers.get('Range')
  const hasToken = reqUrl.searchParams.has('token')
  const edgeCache =
    typeof caches !== 'undefined' && caches?.default ? caches.default : null
  const canUseEdgeCache = Boolean(edgeCache && !hasToken && !rangeHeader)
  const edgeCacheKey = canUseEdgeCache
    ? buildMediaEdgeCacheKey(reqUrl.origin, mediaId)
    : null

  // Fast path: serve immutable public media straight from Cloudflare Edge Cache without D1 round-trips
  if (edgeCacheKey) {
    try {
      const cached = await edgeCache.match(edgeCacheKey)
      if (cached) {
        const cachedEtag = cached.headers.get('ETag')
        if (cachedEtag && request.headers.get('If-None-Match') === cachedEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: cachedEtag,
              'Cache-Control':
                cached.headers.get('Cache-Control') ||
                'public, max-age=31536000, immutable',
            },
          })
        }
        if (request.method === 'HEAD') {
          return new Response(null, {
            status: cached.status,
            headers: cached.headers,
          })
        }
        return cached
      }
    } catch {
      // Ignore edge cache read failures and fall back to D1
    }
  }

  const mediaQuery = `SELECT id, filename, mime_type, byte_size, chunk_count, chunk_size, status, visibility
     FROM media_files WHERE id = ?`
  let file
  try {
    file = await env.DB.prepare(mediaQuery).bind(mediaId).first()
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error
    await ensureDatabaseReady(env.DB)
    file = await env.DB.prepare(mediaQuery).bind(mediaId).first()
  }

  if (!file || file.status !== 'ready') {
    return new Response('Media not found', { status: 404 })
  }

  // Enforce server-side privacy for protected documents (never cache or serve publicly)
  if (file.visibility === 'private') {
    const token = reqUrl.searchParams.get('token') || ''
    const secret = await getSessionSecret(env)
    const tokenValid = token && secret ? await verifyPrivateMediaToken(token, mediaId, secret) : false
    const session = tokenValid ? null : await getAuthenticatedSession(request, env)
    if (!tokenValid && !session) {
      return new Response('Private document access forbidden', {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      })
    }
  }

  const totalBytes = Number(file.byte_size)
  const chunkSize = Number(file.chunk_size) || MAX_MEDIA_CHUNK_BYTES
  const etag = `"${file.id}-${totalBytes}"`
  const cacheControl =
    file.visibility === 'private'
      ? 'private, no-store'
      : 'public, max-age=31536000, immutable'

  if (file.visibility !== 'private' && request.headers.get('If-None-Match') === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': cacheControl,
      },
    })
  }

  const headers = {
    'Content-Type': file.mime_type || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  }

  if (file.visibility !== 'private') {
    headers['CDN-Cache-Control'] = 'public, max-age=31536000, immutable'
  }

  if (file.mime_type === 'image/svg+xml') {
    headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
  }

  const isVideoMedia = String(file.mime_type || '')
    .toLowerCase()
    .startsWith('video/')
  const parsedRange = parseByteRange(
    rangeHeader,
    totalBytes,
    isVideoMedia ? MAX_VIDEO_OPEN_ENDED_RANGE_BYTES : null
  )

  if (parsedRange?.invalid) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: {
        'Content-Range': `bytes */${totalBytes}`,
      },
    })
  }

  const startByte = parsedRange ? parsedRange.start : 0
  const endByte = parsedRange ? parsedRange.end : Math.max(0, totalBytes - 1)
  const contentLength = totalBytes === 0 ? 0 : endByte - startByte + 1

  headers['Content-Length'] = String(contentLength)
  if (parsedRange) {
    headers['Content-Range'] = `bytes ${startByte}-${endByte}/${totalBytes}`
  }

  if (request.method === 'HEAD') {
    return new Response(null, {
      status: parsedRange ? 206 : 200,
      headers,
    })
  }

  // Single-query buffered fetch + Edge Cache populate for public non-range files up to 10 MB
  if (
    file.visibility !== 'private' &&
    !parsedRange &&
    totalBytes > 0 &&
    totalBytes <= MAX_EDGE_CACHEABLE_MEDIA_BYTES
  ) {
    const { results: chunks } = await env.DB.prepare(
      'SELECT data FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    )
      .bind(mediaId)
      .all()

    if (!chunks || chunks.length === 0) {
      return new Response('Media chunks missing', { status: 404 })
    }

    const parts = chunks.map((c) =>
      c.data instanceof Uint8Array ? c.data : new Uint8Array(c.data)
    )
    const mergedLen = parts.reduce((sum, p) => sum + p.byteLength, 0)
    const merged = new Uint8Array(mergedLen)
    let offset = 0
    for (const part of parts) {
      merged.set(part, offset)
      offset += part.byteLength
    }

    headers['Content-Length'] = String(merged.byteLength)
    const response = new Response(merged, {
      status: 200,
      headers,
    })

    if (edgeCacheKey) {
      const putPromise = edgeCache.put(edgeCacheKey, response.clone()).catch(() => {})
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise)
      } else {
        await putPromise
      }
    }

    return response
  }

  const firstChunk = totalBytes === 0 ? 0 : Math.floor(startByte / chunkSize)
  const lastChunk = totalBytes === 0 ? -1 : Math.floor(endByte / chunkSize)
  let currentChunk = firstChunk

  const stream = new ReadableStream({
    async pull(controller) {
      if (currentChunk > lastChunk) {
        controller.close()
        return
      }
      const row = await env.DB.prepare(
        'SELECT data FROM media_chunks WHERE media_id = ? AND chunk_index = ?'
      )
        .bind(mediaId, currentChunk)
        .first()

      if (!row?.data) {
        controller.error(new Error('Missing media chunk'))
        return
      }

      const rawBytes =
        row.data instanceof Uint8Array
          ? row.data
          : new Uint8Array(row.data)

      const chunkGlobalStart = currentChunk * chunkSize
      const sliceStart = Math.max(0, startByte - chunkGlobalStart)
      const sliceEnd = Math.min(rawBytes.length, endByte - chunkGlobalStart + 1)

      if (sliceEnd > sliceStart) {
        controller.enqueue(rawBytes.subarray(sliceStart, sliceEnd))
      }

      currentChunk += 1
      if (currentChunk > lastChunk) {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    status: parsedRange ? 206 : 200,
    headers,
  })
}

const MAX_FAVICON_HTML_SCAN_BYTES = 64 * 1024
const MAX_FAVICON_IMAGE_BYTES = 2 * 1024 * 1024

export function isSafePublicFaviconUrl(rawUrl) {
  let parsed
  try {
    parsed = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl))
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false
  }

  const host = parsed.hostname.toLowerCase().trim()
  if (
    !host ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes(':') ||
    host.startsWith('[')
  ) {
    return false
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number)
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false
    }
    const [a, b] = parts
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false
    }
  }

  return true
}

export function detectValidImageMime(bytes, contentTypeHeader = '') {
  if (!(bytes instanceof Uint8Array)) return null
  if (bytes.byteLength < 4 || bytes.byteLength > MAX_FAVICON_IMAGE_BYTES) {
    return null
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png'
  }

  // ICO / CUR: 00 00 01 00 or 00 00 02 00
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    (bytes[2] === 0x01 || bytes[2] === 0x02) &&
    bytes[3] === 0x00
  ) {
    return 'image/x-icon'
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }

  // GIF: GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif'
  }

  // WEBP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }

  // BMP: BM
  if (bytes.byteLength >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp'
  }

  // AVIF: ....ftypavif
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    bytes[11] === 0x66
  ) {
    return 'image/avif'
  }

  const headText = new TextDecoder()
    .decode(bytes.subarray(0, Math.min(bytes.byteLength, 512)))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase()

  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<head') ||
    headText.startsWith('<body') ||
    headText.startsWith('<script')
  ) {
    return null
  }

  if (headText.includes('<svg') && !headText.includes('<html')) {
    return 'image/svg+xml'
  }

  const normalizedCt = String(contentTypeHeader || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (normalizedCt.startsWith('image/')) {
    return normalizedCt
  }

  return null
}

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&#38;/g, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
}

function parseHtmlTagAttributes(tagHtml) {
  const attrs = {}
  const attrRegex =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  // Skip tag name itself
  attrRegex.exec(tagHtml)
  let match = attrRegex.exec(tagHtml)
  while (match) {
    const name = match[1].toLowerCase()
    const rawVal = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[name] = decodeHtmlEntities(rawVal).trim()
    match = attrRegex.exec(tagHtml)
  }
  return attrs
}

function scoreIconCandidate({ rel = '', sizes = '', type = '', href = '' }) {
  const relLower = rel.toLowerCase()
  const tokens = relLower.split(/\s+/).filter(Boolean)
  const hasIconToken =
    tokens.includes('icon') ||
    tokens.includes('apple-touch-icon') ||
    tokens.includes('apple-touch-icon-precomposed') ||
    tokens.includes('fluid-icon') ||
    tokens.includes('mask-icon')

  if (!hasIconToken) return -1

  let score = 50
  if (
    tokens.includes('apple-touch-icon') ||
    tokens.includes('apple-touch-icon-precomposed')
  ) {
    score = 96
  } else if (tokens.includes('icon') && !tokens.includes('shortcut')) {
    score = 100
  } else if (tokens.includes('shortcut') && tokens.includes('icon')) {
    score = 88
  } else if (tokens.includes('fluid-icon')) {
    score = 85
  } else if (tokens.includes('mask-icon')) {
    score = 45
  }

  const typeLower = type.toLowerCase()
  const hrefLower = href.toLowerCase().split('?')[0]
  if (typeLower.includes('svg') || hrefLower.endsWith('.svg')) {
    score += 45
  } else if (
    typeLower.includes('png') ||
    typeLower.includes('webp') ||
    hrefLower.endsWith('.png') ||
    hrefLower.endsWith('.webp')
  ) {
    score += 35
  } else if (typeLower.includes('icon') || hrefLower.endsWith('.ico')) {
    score += 15
  }

  const sizesLower = sizes.toLowerCase().trim()
  if (sizesLower === 'any') {
    score += 40
  } else if (sizesLower) {
    let maxDim = 0
    for (const part of sizesLower.split(/\s+/)) {
      const dims = part.split('x').map(Number)
      if (dims.length === 2 && Number.isFinite(dims[0]) && dims[0] > maxDim) {
        maxDim = dims[0]
      }
    }
    if (maxDim >= 64 && maxDim <= 512) {
      score += 40
    } else if (maxDim >= 32 && maxDim < 64) {
      score += 25
    } else if (maxDim > 512) {
      score += 20
    } else if (maxDim > 0) {
      score += 10
    }
  }

  return score
}

export function extractIconLinksFromHtml(htmlText, baseUrl) {
  const headEndIdx = htmlText.search(/<\/head\s*>/i)
  const headSlice =
    headEndIdx !== -1 ? htmlText.slice(0, headEndIdx) : htmlText

  const scoredIcons = []
  let manifestUrl = null

  const linkRegex = /<link\b[^>]*>/gi
  let match = linkRegex.exec(headSlice)
  while (match) {
    const attrs = parseHtmlTagAttributes(match[0])
    const rel = (attrs.rel || '').toLowerCase()
    const href = (attrs.href || '').trim()

    if (href) {
      if (rel.split(/\s+/).includes('manifest') && !manifestUrl) {
        try {
          manifestUrl = new URL(href, baseUrl).href
        } catch {
          // ignore invalid manifest href
        }
      } else {
        const score = scoreIconCandidate({
          rel,
          sizes: attrs.sizes || '',
          type: attrs.type || '',
          href,
        })
        if (score >= 0) {
          if (href.startsWith('data:image/')) {
            scoredIcons.push({ href, score })
          } else {
            try {
              const resolvedHref = new URL(href, baseUrl).href
              if (isSafePublicFaviconUrl(resolvedHref)) {
                scoredIcons.push({ href: resolvedHref, score })
              }
            } catch {
              // ignore malformed icon href
            }
          }
        }
      }
    }
    match = linkRegex.exec(headSlice)
  }

  scoredIcons.sort((a, b) => b.score - a.score)
  const uniqueUrls = []
  const seen = new Set()
  for (const item of scoredIcons) {
    if (!seen.has(item.href)) {
      seen.add(item.href)
      uniqueUrls.push(item.href)
    }
  }

  return { iconUrls: uniqueUrls, manifestUrl }
}

async function readBoundedText(response, maxBytes = MAX_FAVICON_HTML_SCAN_BYTES) {
  if (!response.body) {
    const text = await response.text()
    return text.slice(0, maxBytes)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let totalBytes = 0
  let text = ''

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read()
      if (done || !value) break
      const remaining = maxBytes - totalBytes
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
      totalBytes += slice.byteLength
      text += decoder.decode(slice, { stream: true })
      if (/<\/head\s*>/i.test(text)) {
        break
      }
    }
    text += decoder.decode()
  } finally {
    try {
      await reader.cancel()
    } catch {
      // ignore stream cancel errors
    }
  }

  return text
}

function decodeDataImageUri(dataUri) {
  if (typeof dataUri !== 'string' || !dataUri.startsWith('data:image/')) {
    return null
  }
  const commaIdx = dataUri.indexOf(',')
  if (commaIdx === -1) return null
  const meta = dataUri.slice(5, commaIdx)
  const payload = dataUri.slice(commaIdx + 1)
  const isBase64 = /;base64/i.test(meta)
  const declaredMime = meta.split(';')[0].trim().toLowerCase()

  try {
    let bytes
    if (isBase64) {
      const binary = atob(payload.trim())
      bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i)
      }
    } else {
      const decoded = decodeURIComponent(payload)
      bytes = new TextEncoder().encode(decoded)
    }
    const verifiedMime = detectValidImageMime(bytes, declaredMime)
    if (!verifiedMime) return null
    return { bytes, mimeType: verifiedMime }
  } catch {
    return null
  }
}

async function fetchVerifiedIconCandidate(candidateUrl) {
  if (!candidateUrl || typeof candidateUrl !== 'string') return null

  if (candidateUrl.startsWith('data:image/')) {
    return decodeDataImageUri(candidateUrl)
  }

  if (!isSafePublicFaviconUrl(candidateUrl)) {
    return null
  }

  try {
    const res = await fetch(candidateUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
      headers: {
        Accept:
          'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'User-Agent': 'Mozilla/5.0 (compatible; chomkaTECH-PortfolioBot/1.0)',
      },
    })

    if (!res.ok) return null
    if (res.url && !isSafePublicFaviconUrl(res.url)) return null

    const contentLength = Number(res.headers.get('Content-Length') || 0)
    if (contentLength > MAX_FAVICON_IMAGE_BYTES) return null

    const buffer = await res.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    const mimeType = detectValidImageMime(
      bytes,
      res.headers.get('Content-Type') || ''
    )
    if (!mimeType) return null

    return { bytes, mimeType }
  } catch {
    return null
  }
}

async function discoverSiteFaviconCandidates(targetParsed) {
  let finalOrigin = targetParsed.origin
  let finalHostname = targetParsed.hostname
  const htmlCandidates = []

  try {
    const res = await fetch(targetParsed.href, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
      headers: {
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8',
        'User-Agent': 'Mozilla/5.0 (compatible; chomkaTECH-PortfolioBot/1.0)',
      },
    })

    if (res.url && isSafePublicFaviconUrl(res.url)) {
      const finalUrl = new URL(res.url)
      finalOrigin = finalUrl.origin
      finalHostname = finalUrl.hostname.toLowerCase()
    }

    const contentType = (res.headers.get('Content-Type') || '').toLowerCase()
    if (res.ok && contentType.startsWith('image/')) {
      const buffer = await res.arrayBuffer()
      const bytes = new Uint8Array(buffer)
      const mimeType = detectValidImageMime(bytes, contentType)
      if (mimeType) {
        return {
          directImage: { bytes, mimeType },
          candidates: [],
        }
      }
    }

    if (
      res.ok &&
      (contentType.includes('text/html') ||
        contentType.includes('application/xhtml+xml'))
    ) {
      const htmlSlice = await readBoundedText(res, MAX_FAVICON_HTML_SCAN_BYTES)
      const baseUrl = res.url && isSafePublicFaviconUrl(res.url) ? res.url : targetParsed.href
      const { iconUrls, manifestUrl } = extractIconLinksFromHtml(
        htmlSlice,
        baseUrl
      )
      htmlCandidates.push(...iconUrls)

      if (htmlCandidates.length === 0 && manifestUrl && isSafePublicFaviconUrl(manifestUrl)) {
        try {
          const manifestRes = await fetch(manifestUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(2500),
            headers: { Accept: 'application/manifest+json,application/json,*/*' },
          })
          if (manifestRes.ok) {
            const manifestText = await readBoundedText(manifestRes, 64 * 1024)
            const manifest = JSON.parse(manifestText)
            if (Array.isArray(manifest?.icons)) {
              const scored = manifest.icons
                .filter((icon) => icon && typeof icon.src === 'string' && icon.src.trim())
                .map((icon) => ({
                  src: icon.src.trim(),
                  score: scoreIconCandidate({
                    rel: 'icon',
                    sizes: icon.sizes || '',
                    type: icon.type || '',
                    href: icon.src,
                  }),
                }))
                .sort((a, b) => b.score - a.score)

              for (const item of scored) {
                try {
                  const resolved = new URL(item.src, manifestRes.url || manifestUrl).href
                  if (isSafePublicFaviconUrl(resolved)) {
                    htmlCandidates.push(resolved)
                  }
                } catch {
                  // ignore invalid manifest icon src
                }
              }
            }
          }
        } catch {
          // ignore manifest fetch failures
        }
      }
    }
  } catch {
    // Fall back to origin + public favicon resolvers if HTML fetch fails
  }

  const originsToTry =
    finalOrigin !== targetParsed.origin
      ? [finalOrigin, targetParsed.origin]
      : [finalOrigin]

  const allCandidates = [...htmlCandidates]
  for (const origin of originsToTry) {
    allCandidates.push(
      `${origin}/favicon.svg`,
      `${origin}/favicon.png`,
      `${origin}/apple-touch-icon.png`,
      `${origin}/favicon.ico`
    )
  }

  allCandidates.push(
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(finalHostname)}.ico`,
    `https://www.google.com/s2/favicons?sz=128&domain_url=${encodeURIComponent(finalOrigin)}`
  )

  const deduplicated = []
  const seen = new Set()
  for (const candidate of allCandidates) {
    if (!seen.has(candidate)) {
      seen.add(candidate)
      deduplicated.push(candidate)
    }
  }

  return {
    directImage: null,
    candidates: deduplicated,
  }
}

async function handleFaviconProxy(request, url) {
  const rawTarget = (url.searchParams.get('url') || '').trim()
  const targetParsed = parseProjectHttpUrl(rawTarget)
  if (!targetParsed || !isSafePublicFaviconUrl(targetParsed.href)) {
    return jsonResponse(
      { error: 'Please provide a valid public http(s) URL.' },
      400
    )
  }

  const cacheKeyUrl = new URL('/api/favicon', url.origin)
  cacheKeyUrl.searchParams.set('url', targetParsed.href)
  const cacheKey = new Request(cacheKeyUrl.href, { method: 'GET' })
  const edgeCache =
    typeof caches !== 'undefined' && caches?.default ? caches.default : null

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey)
      if (cached) {
        if (request.method === 'HEAD') {
          return new Response(null, {
            status: cached.status,
            headers: cached.headers,
          })
        }
        return cached
      }
    } catch {
      // ignore cache read error
    }
  }

  const { directImage, candidates } =
    await discoverSiteFaviconCandidates(targetParsed)

  let verified = directImage
  if (!verified) {
    for (const candidateUrl of candidates) {
      verified = await fetchVerifiedIconCandidate(candidateUrl)
      if (verified) break
    }
  }

  if (!verified) {
    return new Response('Favicon not found', {
      status: 404,
      headers: {
        'Cache-Control': 'public, max-age=600',
        'X-Robots-Tag': 'noindex',
      },
    })
  }

  const headers = {
    'Content-Type': verified.mimeType,
    'Content-Length': String(verified.bytes.byteLength),
    'Cache-Control':
      'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
    'X-Content-Type-Options': 'nosniff',
  }

  if (verified.mimeType === 'image/svg+xml') {
    headers['Content-Security-Policy'] =
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
  }

  const fullResponse = new Response(verified.bytes, {
    status: 200,
    headers,
  })

  if (edgeCache) {
    try {
      await edgeCache.put(cacheKey, fullResponse.clone())
    } catch {
      // ignore cache put error
    }
  }

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers })
  }

  return fullResponse
}

async function handleApi(request, env, url, ctx) {
  const path = url.pathname

  if (path === '/api/health' && request.method === 'GET') {
    return jsonResponse({
      ok: true,
      storageAvailable: Boolean(env.DB),
      authConfigured: Boolean(env.ADMIN_PASSWORD_HASH?.trim()),
    })
  }

  if (path === '/api/portal-check' && request.method === 'GET') {
    const requestedPath = normalizeRoutePath(url.searchParams.get('path') || '/')
    const adminPath = normalizeRoutePath(env.ADMIN_PATH || '/admin')
    return jsonResponse({
      isAdminRoute: requestedPath === adminPath,
    })
  }

  if (path === '/api/preview-frame-check' && request.method === 'GET') {
    const targetUrl = String(url.searchParams.get('url') || '').trim()
    if (!targetUrl) {
      return jsonResponse({ error: 'url query parameter is required.' }, 400)
    }

    const { data } = await readPortfolioFromDb(env).catch(() => ({
      data: DEFAULT_PORTFOLIO,
    }))
    if (!isAllowedPortfolioPreviewUrl(targetUrl, data)) {
      return jsonResponse({ error: 'URL is not an allowed portfolio preview target.' }, 403)
    }

    const isHealthy = (payload) =>
      Number(payload?.status || 0) >= 200 && Number(payload?.status || 0) < 400
    const buildCacheControl = (payload) =>
      isHealthy(payload)
        ? 'public, max-age=900, stale-while-revalidate=1800'
        : 'no-store'

    const cacheKey = `${url.origin}|${targetUrl}`
    const cached = frameCheckCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return new Response(JSON.stringify(cached.payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': buildCacheControl(cached.payload),
        },
      })
    }

    const result = await inspectUrlFrameSupport(targetUrl, url.origin, fetch, env)
    frameCheckCache.set(cacheKey, {
      payload: result,
      expiresAt:
        Date.now() +
        (isHealthy(result) ? FRAME_CHECK_CACHE_TTL_MS : FRAME_CHECK_ERROR_CACHE_TTL_MS),
    })

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': buildCacheControl(result),
      },
    })
  }

  if (path === '/api/portfolio' && request.method === 'GET') {
    const result = await readPortfolioFromDb(env)
    return jsonResponse(result)
  }

  if (path === '/api/experiences' && request.method === 'GET') {
    if (env.DB) {
      await ensureDatabaseReady(env.DB)
    }
    const handled = await handlePublicExperienceRoutes(request, env, url)
    if (handled?.handled) {
      return jsonResponse(handled.body, handled.status)
    }
  }

  if (
    env.DB &&
    (path.startsWith('/api/credentials') ||
      path.startsWith('/api/services') ||
      path === '/api/visitor/locale' ||
      path.startsWith('/api/orders') ||
      path.startsWith('/api/payments') ||
      path.startsWith('/api/webhooks/payments'))
  ) {
    await ensureDatabaseReady(env.DB)

    if (
      request.method !== 'GET' &&
      !path.startsWith('/api/webhooks/payments') &&
      !assertSameOrigin(request)
    ) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }

    const credRes = await handlePublicCredentialRoutes(request, env, url)
    if (credRes) return credRes

    const pricingRes = await handlePublicPricingRoutes(request, env, url)
    if (pricingRes) return pricingRes

    const svcRes = await handlePublicServiceRoutes(request, env, url, ctx)
    if (svcRes) return svcRes

    const payRes = await handlePublicPaymentRoutes(request, env, url)
    if (payRes) return payRes
  }

  if (
    path === '/api/favicon' &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    return handleFaviconProxy(request, url)
  }

  if (path === '/api/reviews' && request.method === 'GET') {
    if (!env.DB) {
      return jsonResponse({
        reviews: [],
        summary: computeReviewsSummary([]),
        settings: DEFAULT_REVIEWS_SETTINGS,
        challengeToken: null,
        turnstileSiteKey: null,
        storageAvailable: false,
      })
    }

    await ensureDatabaseReady(env.DB)
    const secret = await getSessionSecret(env)
    const [viewerIpHash, ownedTokenHashes] = await Promise.all([
      getClientIpHash(request, secret),
      extractOwnedReviewTokensFromRequest(request, secret),
    ])
    const [reviewPayload, settings, challengeToken] = await Promise.all([
      readApprovedReviewsAndSummary(env.DB, viewerIpHash, {
        ownedTokenHashes,
        unavatarApiKey: env.UNAVATAR_API_KEY?.trim() || '',
      }),
      getReviewsSettings(env),
      issueReviewChallenge(secret),
    ])

    return jsonResponse({
      reviews: reviewPayload.reviews,
      summary: reviewPayload.summary,
      settings,
      challengeToken,
      turnstileSiteKey: env.TURNSTILE_SITE_KEY?.trim() || null,
      storageAvailable: true,
    })
  }

  if (path === '/api/reviews/invite' && request.method === 'GET') {
    if (!env.DB) {
      return jsonResponse({ valid: false, reason: 'Reviews database unavailable.' }, 503)
    }
    await ensureDatabaseReady(env.DB)
    const code = url.searchParams.get('code') || ''
    const { invite, reason } = await findActiveInviteByCode(env.DB, code)
    if (!invite) {
      return jsonResponse({ valid: false, reason })
    }
    const maxUses = Number(invite.max_uses || 0)
    const useCount = Number(invite.use_count || 0)
    return jsonResponse({
      valid: true,
      code: invite.code,
      label: invite.label || 'Verified Collaborator',
      targetType: invite.target_type || '',
      targetId: invite.target_id || '',
      recipientName: invite.recipient_name || '',
      recipientRole: invite.recipient_role || '',
      serviceOffered: invite.service_offered || '',
      relationship: invite.relationship || '',
      remainingUses: maxUses > 0 ? Math.max(0, maxUses - useCount) : null,
    })
  }

  if (path === '/api/reviews' && request.method === 'POST') {
    if (!assertSameOrigin(request)) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }
    if (!env.DB) {
      return jsonResponse(
        { error: 'Reviews storage is temporarily unavailable.' },
        503
      )
    }
    await ensureDatabaseReady(env.DB)

    const rawText = await request.text()
    if (rawText.length > MAX_REVIEW_BODY_BYTES) {
      return jsonResponse({ error: 'Review payload is too large.' }, 413)
    }

    let body
    try {
      body = JSON.parse(rawText)
    } catch {
      return jsonResponse({ error: 'Invalid JSON request payload.' }, 400)
    }

    if (
      typeof body?.sji_verification_code_trap === 'string' &&
      body.sji_verification_code_trap.trim().length > 0
    ) {
      return jsonResponse({ error: 'Submission rejected by spam check.' }, 400)
    }

    const secret = await getSessionSecret(env)
    const challenge = await verifyReviewChallenge(body?.challengeToken, secret)
    if (!challenge.ok) {
      const freshChallenge = await issueReviewChallenge(secret)
      return jsonResponse(
        {
          error:
            challenge.reason === 'too-fast'
              ? 'Please take a couple of seconds to review your feedback before submitting.'
              : 'Your review session expired. Please submit again.',
          challengeToken: freshChallenge,
        },
        400
      )
    }

    const reusedNonce = await env.DB.prepare(
      'SELECT id FROM reviews WHERE challenge_nonce = ?'
    )
      .bind(challenge.nonce)
      .first()
    if (reusedNonce) {
      const freshChallenge = await issueReviewChallenge(secret)
      return jsonResponse(
        {
          error: 'This review session was already submitted. Ready for a new review.',
          challengeToken: freshChallenge,
        },
        400
      )
    }

    const remoteIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      ''
    const turnstile = await verifyTurnstileIfConfigured(
      env,
      body?.turnstileToken,
      remoteIp
    )
    if (turnstile.required && !turnstile.ok) {
      return jsonResponse(
        { error: 'Human verification check failed. Please try again.' },
        400
      )
    }

    const ipHash = await getClientIpHash(request, secret)
    const rateState = await checkReviewRateLimit(env.DB, ipHash)
    if (rateState.blocked) {
      return jsonResponse(
        {
          error:
            rateState.reason === 'cooldown'
              ? `Please wait ${rateState.retryAfterSec} seconds before submitting another review.`
              : `Review rate limit reached. Try again in ${Math.ceil(rateState.retryAfterSec / 60)} minutes.`,
          retryAfterSec: rateState.retryAfterSec,
        },
        429,
        { 'Retry-After': String(rateState.retryAfterSec) }
      )
    }

    const settings = await getReviewsSettings(env)
    const rawInviteCode = typeof body?.inviteCode === 'string' ? body.inviteCode.trim() : ''
    let activeInvite = null
    if (rawInviteCode) {
      const lookup = await findActiveInviteByCode(env.DB, rawInviteCode)
      if (!lookup.invite) {
        return jsonResponse(
          { error: lookup.reason || 'Invalid or expired invite link.' },
          400
        )
      }
      activeInvite = lookup.invite
    } else if (!settings.publicSubmissionsEnabled) {
      return jsonResponse(
        { error: 'Public reviews currently require a collaborator invite link.' },
        403
      )
    }

    const portfolioResult = await readPortfolioFromDb(env)
    const visibleProjects = (portfolioResult.data?.projects || []).filter(
      (project) => project && project.visible !== false
    )

    const requestedTargetType =
      body?.targetType === 'project' ? 'project' : 'overall'
    const requestedTargetId =
      requestedTargetType === 'project'
        ? String(body?.targetId || '').trim()
        : 'overall'

    let targetTitle = 'Samuel John-Ibro (Overall)'
    if (requestedTargetType === 'project') {
      const matchedProject = visibleProjects.find((p) => p.id === requestedTargetId)
      if (!matchedProject) {
        return jsonResponse(
          { error: 'Please select a valid project or Overall portfolio.' },
          400
        )
      }
      targetTitle = matchedProject.title
    }

    const rating = Number(body?.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonResponse({ error: 'Please choose a 1 to 5 star rating.' }, 400)
    }

    const reviewerName = cleanSingleLine(body?.reviewerName, MAX_REVIEWER_NAME_LENGTH)
    if (reviewerName.length < 2) {
      return jsonResponse(
        { error: 'Please enter your name (at least 2 characters).' },
        400
      )
    }

    const reviewerRole = cleanSingleLine(body?.reviewerRole, MAX_REVIEWER_ROLE_LENGTH)
    const relationship = cleanSingleLine(body?.relationship, MAX_RELATIONSHIP_LENGTH)
    const comment = cleanMultiline(body?.comment, MAX_REVIEW_COMMENT_LENGTH)
    if (comment.length < MIN_REVIEW_COMMENT_LENGTH) {
      return jsonResponse(
        {
          error: `Please write at least ${MIN_REVIEW_COMMENT_LENGTH} characters in your review.`,
        },
        400
      )
    }

    const rawProfiles = Array.isArray(body?.profiles) ? body.profiles : []
    const nonEmptyProfileInputs = rawProfiles.filter((entry) => {
      const u = typeof entry === 'string' ? entry : entry?.url || entry?.username
      return typeof u === 'string' && u.trim().length > 0
    })
    if (nonEmptyProfileInputs.length > MAX_PROFILES_PER_REVIEW) {
      return jsonResponse(
        { error: `You can attach up to ${MAX_PROFILES_PER_REVIEW} profile pages.` },
        400
      )
    }

    const { profiles, invalidUrls } = normalizeProfileLinks(rawProfiles)
    if (invalidUrls.length > 0) {
      return jsonResponse(
        {
          error:
            'One or more tagged usernames or profile links look invalid. Pick a platform and enter a username (e.g. samuel.john) or full public profile URL.',
        },
        400
      )
    }

    const duplicateWindowCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const duplicate = await env.DB.prepare(
      `SELECT id FROM reviews
       WHERE ip_hash = ? AND target_id = ? AND comment = ? AND created_at > ?`
    )
      .bind(ipHash, requestedTargetId, comment, duplicateWindowCutoff)
      .first()
    if (duplicate) {
      return jsonResponse(
        { error: 'This exact review has already been submitted.' },
        409
      )
    }

    const nowIso = new Date().toISOString()
    let verified = 0
    let verifiedLabel = ''
    let inviteId = ''
    let status = settings.moderationMode === 'manual' ? 'pending' : 'approved'

    if (activeInvite) {
      const inviteUpdate = await env.DB.prepare(
        `UPDATE review_invites
         SET use_count = use_count + 1
         WHERE id = ?
           AND active = 1
           AND (max_uses <= 0 OR use_count < max_uses)
           AND (expires_at = '' OR expires_at > ?)`
      )
        .bind(activeInvite.id, nowIso)
        .run()

      if (Number(inviteUpdate?.meta?.changes || 0) !== 1) {
        return jsonResponse(
          { error: 'This invite link has expired or reached its usage limit.' },
          400
        )
      }
      verified = 1
      verifiedLabel = activeInvite.label || 'Verified Collaborator'
      inviteId = activeInvite.id
      status = 'approved'
    }

    const reviewId = crypto.randomUUID().replace(/-/g, '')
    const editToken = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '')
    const editTokenHash = await sha256Hex(editToken)
    const unavatarApiKey = env.UNAVATAR_API_KEY?.trim() || ''
    const resolvedAvatar = await resolveReviewerAvatar(body?.photo, profiles, {
      unavatarApiKey,
    })

    await env.DB.prepare(
      `INSERT INTO reviews (
        id, target_type, target_id, target_title, rating,
        reviewer_name, reviewer_role, relationship, comment,
        profiles_json, avatar_url, avatar_source, avatar_checked_at, edit_token_hash, status, verified, verified_label, featured,
        owner_reply, owner_reply_at, invite_id, challenge_nonce,
        ip_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', ?, ?, ?, ?, ?)`
    )
      .bind(
        reviewId,
        requestedTargetType,
        requestedTargetId,
        targetTitle,
        rating,
        reviewerName,
        reviewerRole,
        relationship,
        comment,
        JSON.stringify(profiles),
        resolvedAvatar.avatarUrl,
        resolvedAvatar.avatarSource,
        `${AVATAR_RESOLVER_VERSION}:${nowIso}`,
        editTokenHash,
        status,
        verified,
        verifiedLabel,
        inviteId,
        challenge.nonce,
        ipHash,
        nowIso,
        nowIso
      )
      .run()

    await recordReviewSubmission(env.DB, ipHash)

    const existingOwnedTokens = await extractOwnedReviewTokensFromRequest(request, secret)
    const editExpiresAtMs = Date.parse(nowIso) + REVIEW_EDIT_WINDOW_MS
    const nextOwnedCookie = await buildReviewOwnershipCookieHeader(
      request,
      secret,
      existingOwnedTokens,
      {
        addReviewId: reviewId,
        addTokenHash: editTokenHash,
        expiresAtMs: editExpiresAtMs,
      }
    )
    existingOwnedTokens.set(reviewId, editTokenHash)

    const insertedRow = await env.DB.prepare(
      `SELECT id, target_type, target_id, target_title, rating,
              reviewer_name, reviewer_role, relationship, comment,
              profiles_json, avatar_url, avatar_source, edit_token_hash, verified, verified_label, featured,
              owner_reply, owner_reply_at, ip_hash, created_at
       FROM reviews WHERE id = ?`
    )
      .bind(reviewId)
      .first()

    const [updatedFeed, freshChallenge] = await Promise.all([
      readApprovedReviewsAndSummary(env.DB, ipHash, {
        ownedTokenHashes: existingOwnedTokens,
      }),
      issueReviewChallenge(secret),
    ])

    const editExpiresAt = new Date(editExpiresAtMs).toISOString()

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse(
      {
        ok: true,
        status,
        review: insertedRow
          ? serializePublicReview(insertedRow, {
              viewerIpHash: ipHash,
              ownedTokenHashes: existingOwnedTokens,
            })
          : null,
        editToken,
        editExpiresAt,
        reviews: updatedFeed.reviews,
        summary: updatedFeed.summary,
        challengeToken: freshChallenge,
        message:
          status === 'approved'
            ? 'Thank you! Your review is now live.'
            : 'Thank you! Your review has been submitted and is awaiting approval.',
      },
      201,
      { 'Set-Cookie': nextOwnedCookie }
    )
  }

  const clientReviewMatch = path.match(/^\/api\/reviews\/([a-zA-Z0-9-]+)$/)
  if (clientReviewMatch && clientReviewMatch[1] !== 'invite' && request.method === 'PATCH') {
    if (!assertSameOrigin(request)) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }
    if (!env.DB) {
      return jsonResponse({ error: 'Reviews database is temporarily unavailable.' }, 503)
    }
    await ensureDatabaseReady(env.DB)

    const reviewId = clientReviewMatch[1]
    const existingRow = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?')
      .bind(reviewId)
      .first()
    if (!existingRow) {
      return jsonResponse({ error: 'Review not found.' }, 404)
    }

    const createdAtMs = Date.parse(existingRow.created_at)
    const elapsedMs = Date.now() - createdAtMs
    if (!Number.isFinite(createdAtMs) || elapsedMs > REVIEW_EDIT_WINDOW_MS) {
      return jsonResponse(
        {
          error:
            'The 5-minute edit window has expired. Only the site admin can edit or remove this review now.',
        },
        403
      )
    }

    const rawText = await request.text()
    if (rawText.length > MAX_REVIEW_BODY_BYTES) {
      return jsonResponse({ error: 'Review payload is too large.' }, 413)
    }

    let body
    try {
      body = JSON.parse(rawText)
    } catch {
      return jsonResponse({ error: 'Invalid JSON request payload.' }, 400)
    }

    const secret = await getSessionSecret(env)
    const [viewerIpHash, ownedTokenHashes] = await Promise.all([
      getClientIpHash(request, secret),
      extractOwnedReviewTokensFromRequest(request, secret),
    ])
    const editToken = String(body?.editToken || '').trim()
    let authorized = false
    if (editToken && existingRow.edit_token_hash) {
      const tokenHash = await sha256Hex(editToken)
      if (constantTimeStringEqual(tokenHash, existingRow.edit_token_hash)) {
        authorized = true
      }
    }
    const cookieTokenHash = ownedTokenHashes.get(reviewId) || ''
    if (!authorized && cookieTokenHash && existingRow.edit_token_hash) {
      if (constantTimeStringEqual(cookieTokenHash, existingRow.edit_token_hash)) {
        authorized = true
      }
    }
    if (!authorized && viewerIpHash && existingRow.ip_hash) {
      if (constantTimeStringEqual(viewerIpHash, existingRow.ip_hash)) {
        authorized = true
      }
    }
    if (!authorized) {
      return jsonResponse(
        {
          error:
            'Only the browser or IP address that submitted this review can edit it during the 5-minute window.',
        },
        403
      )
    }

    const rating = Number(body?.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonResponse({ error: 'Please choose a 1 to 5 star rating.' }, 400)
    }

    const reviewerName = cleanSingleLine(body?.reviewerName, MAX_REVIEWER_NAME_LENGTH)
    if (reviewerName.length < 2) {
      return jsonResponse(
        { error: 'Please enter your name (at least 2 characters).' },
        400
      )
    }

    const reviewerRole = cleanSingleLine(body?.reviewerRole, MAX_REVIEWER_ROLE_LENGTH)
    const relationship = cleanSingleLine(body?.relationship, MAX_RELATIONSHIP_LENGTH)
    const comment = cleanMultiline(body?.comment, MAX_REVIEW_COMMENT_LENGTH)
    if (comment.length < MIN_REVIEW_COMMENT_LENGTH) {
      return jsonResponse(
        {
          error: `Please write at least ${MIN_REVIEW_COMMENT_LENGTH} characters in your review.`,
        },
        400
      )
    }

    const rawProfiles = Array.isArray(body?.profiles) ? body.profiles : []
    const nonEmptyProfileInputs = rawProfiles.filter((entry) => {
      const u = typeof entry === 'string' ? entry : entry?.url || entry?.username
      return typeof u === 'string' && u.trim().length > 0
    })
    if (nonEmptyProfileInputs.length > MAX_PROFILES_PER_REVIEW) {
      return jsonResponse(
        { error: `You can attach up to ${MAX_PROFILES_PER_REVIEW} profile pages.` },
        400
      )
    }

    const { profiles, invalidUrls } = normalizeProfileLinks(rawProfiles)
    if (invalidUrls.length > 0) {
      return jsonResponse(
        {
          error:
            'One or more tagged usernames or profile links look invalid. Pick a platform and enter a username (e.g. samuel.john) or full public profile URL.',
        },
        400
      )
    }

    const nextProfilesJson = JSON.stringify(profiles)
    const profilesChanged = nextProfilesJson !== (existingRow.profiles_json || '[]')
    let nextAvatarUrl = existingRow.avatar_url || ''
    let nextAvatarSource = existingRow.avatar_source || (nextAvatarUrl.startsWith('data:image/') ? 'upload' : nextAvatarUrl ? 'profile' : '')
    const unavatarApiKey = env.UNAVATAR_API_KEY?.trim() || ''
    if (
      typeof body?.photo === 'string' &&
      /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,/i.test(body.photo.trim())
    ) {
      const resAv = await resolveReviewerAvatar(body.photo, profiles, {
        unavatarApiKey,
      })
      nextAvatarUrl = resAv.avatarUrl
      nextAvatarSource = resAv.avatarSource
    } else if (body?.removePhoto === true) {
      const resAv =
        profiles.length > 0
          ? await resolveReviewerAvatar('', profiles, { unavatarApiKey })
          : { avatarUrl: '', avatarSource: '' }
      nextAvatarUrl = resAv.avatarUrl
      nextAvatarSource = resAv.avatarSource
    } else if (nextAvatarSource !== 'upload') {
      if (profilesChanged || (!nextAvatarUrl && profiles.length > 0)) {
        const resAv =
          profiles.length > 0
            ? await resolveReviewerAvatar('', profiles, { unavatarApiKey })
            : { avatarUrl: '', avatarSource: '' }
        nextAvatarUrl = resAv.avatarUrl
        nextAvatarSource = resAv.avatarSource
      }
    }

    const nowIso = new Date().toISOString()
    await env.DB.prepare(
      `UPDATE reviews
       SET rating = ?,
           reviewer_name = ?,
           reviewer_role = ?,
           relationship = ?,
           comment = ?,
           profiles_json = ?,
           avatar_url = ?,
           avatar_source = ?,
           avatar_checked_at = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        rating,
        reviewerName,
        reviewerRole,
        relationship,
        comment,
        nextProfilesJson,
        nextAvatarUrl,
        nextAvatarSource,
        `${AVATAR_RESOLVER_VERSION}:${nowIso}`,
        nowIso,
        reviewId
      )
      .run()

    const updatedRow = await env.DB.prepare(
      `SELECT id, target_type, target_id, target_title, rating,
              reviewer_name, reviewer_role, relationship, comment,
              profiles_json, avatar_url, avatar_source, edit_token_hash, verified, verified_label, featured,
              owner_reply, owner_reply_at, ip_hash, created_at
       FROM reviews WHERE id = ?`
    )
      .bind(reviewId)
      .first()

    const updatedFeed = await readApprovedReviewsAndSummary(env.DB, viewerIpHash, {
      ownedTokenHashes,
    })

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({
      ok: true,
      review: updatedRow
        ? serializePublicReview(updatedRow, { viewerIpHash, ownedTokenHashes })
        : null,
      reviews: updatedFeed.reviews,
      summary: updatedFeed.summary,
      message: 'Your review was updated successfully.',
    })
  }

  if (clientReviewMatch && clientReviewMatch[1] !== 'invite' && request.method === 'DELETE') {
    if (!assertSameOrigin(request)) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }
    if (!env.DB) {
      return jsonResponse({ error: 'Reviews database is temporarily unavailable.' }, 503)
    }
    await ensureDatabaseReady(env.DB)

    const reviewId = clientReviewMatch[1]
    const existingRow = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?')
      .bind(reviewId)
      .first()
    if (!existingRow) {
      return jsonResponse({ error: 'Review not found.' }, 404)
    }

    const createdAtMs = Date.parse(existingRow.created_at)
    const elapsedMs = Date.now() - createdAtMs
    if (!Number.isFinite(createdAtMs) || elapsedMs > REVIEW_EDIT_WINDOW_MS) {
      return jsonResponse(
        {
          error:
            'The 5-minute deletion window has expired. Only the site admin can remove this review now.',
        },
        403
      )
    }

    let body = {}
    try {
      body = await request.json()
    } catch {
      // Allow fallback if sent with empty body (e.g. IP-authorized deletion)
    }

    const secret = await getSessionSecret(env)
    const [viewerIpHash, ownedTokenHashes] = await Promise.all([
      getClientIpHash(request, secret),
      extractOwnedReviewTokensFromRequest(request, secret),
    ])
    const editToken = String(body?.editToken || '').trim()
    let authorized = false
    if (editToken && existingRow.edit_token_hash) {
      const tokenHash = await sha256Hex(editToken)
      if (constantTimeStringEqual(tokenHash, existingRow.edit_token_hash)) {
        authorized = true
      }
    }
    const cookieTokenHash = ownedTokenHashes.get(reviewId) || ''
    if (!authorized && cookieTokenHash && existingRow.edit_token_hash) {
      if (constantTimeStringEqual(cookieTokenHash, existingRow.edit_token_hash)) {
        authorized = true
      }
    }
    if (!authorized && viewerIpHash && existingRow.ip_hash) {
      if (constantTimeStringEqual(viewerIpHash, existingRow.ip_hash)) {
        authorized = true
      }
    }
    if (!authorized) {
      return jsonResponse(
        {
          error:
            'Only the browser or IP address that submitted this review can delete it during the 5-minute window.',
        },
        403
      )
    }

    await env.DB.prepare('DELETE FROM reviews WHERE id = ?')
      .bind(reviewId)
      .run()

    const clearedOwnedCookie = await buildReviewOwnershipCookieHeader(
      request,
      secret,
      ownedTokenHashes,
      { removeReviewId: reviewId }
    )
    ownedTokenHashes.delete(reviewId)

    const updatedFeed = await readApprovedReviewsAndSummary(env.DB, viewerIpHash, {
      ownedTokenHashes,
    })

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse(
      {
        ok: true,
        deletedId: reviewId,
        reviews: updatedFeed.reviews,
        summary: updatedFeed.summary,
        message: 'Your review was deleted successfully.',
      },
      200,
      { 'Set-Cookie': clearedOwnedCookie }
    )
  }

  if (path === '/api/admin/session' && request.method === 'GET') {
    const configured = Boolean(env.ADMIN_PASSWORD_HASH?.trim())
    const storageAvailable = Boolean(env.DB)
    const session = await getAuthenticatedSession(request, env)
    let mediaCount = 0
    let mediaBytes = 0

    if (session && env.DB) {
      await ensureDatabaseReady(env.DB)
      const stats = await env.DB.prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(byte_size), 0) AS total_bytes FROM media_files WHERE status = 'ready'"
      ).first()
      mediaCount = Number(stats?.count || 0)
      mediaBytes = Number(stats?.total_bytes || 0)
    }

    return jsonResponse({
      authenticated: Boolean(session),
      configured,
      storageAvailable,
      customAdminPath: Boolean(env.ADMIN_PATH?.trim()),
      mediaCount,
      mediaBytes,
      maxMediaBytesPerFile: MAX_MEDIA_FILE_BYTES,
      user: session
        ? {
            sub: session.sub || 'owner',
            email: session.email || '',
            displayName: session.displayName || 'Portfolio Owner',
            role: session.role || 'owner',
            permissions: session.permissions || ['*'],
          }
        : null,
    })
  }

  if (path === '/api/admin/login' && request.method === 'POST') {
    if (!assertSameOrigin(request)) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }
    if (!env.DB) {
      return jsonResponse(
        { error: 'Cloudflare D1 database binding (DB) is not available.' },
        503
      )
    }

    await ensureDatabaseReady(env.DB)
    const secret = await getSessionSecret(env)
    const ipHash = await getClientIpHash(request, secret)
    const limitState = await checkRateLimit(env.DB, ipHash)
    if (limitState.blocked) {
      return jsonResponse(
        {
          error: `Too many failed attempts. Try again in ${limitState.retryAfterSec} seconds.`,
          retryAfterSec: limitState.retryAfterSec,
        },
        429,
        { 'Retry-After': String(limitState.retryAfterSec) }
      )
    }

    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid request payload.' }, 400)
    }

    const email = typeof body?.email === 'string' ? body.email : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!email.trim() && (!env.ADMIN_PASSWORD_HASH || !env.ADMIN_PASSWORD_HASH.trim())) {
      return jsonResponse(
        {
          error:
            'Admin password secret (ADMIN_PASSWORD_HASH) is not configured yet on Cloudflare.',
        },
        503
      )
    }

    const authUser = await authenticateAdminCredentials(env.DB, env, { email, password })
    if (!authUser) {
      await recordLoginFailure(env.DB, ipHash)
      await recordAuditLog(env.DB, {
        request,
        secret,
        action: 'admin.login_failed',
        entityType: 'auth',
        summary: `Failed admin login attempt${email ? ` for ${email}` : ''}`,
      })
      return jsonResponse({ error: 'Invalid admin credentials.' }, 401)
    }

    await clearLoginFailures(env.DB, ipHash)
    const token = await signSessionToken(
      {
        sub: authUser.sub,
        email: authUser.email,
        displayName: authUser.displayName,
        role: authUser.role,
        permissions: authUser.permissions,
        ph: authUser.ph,
        iat: Date.now(),
        exp: Date.now() + SESSION_TTL_SECONDS * 1000,
      },
      secret
    )

    await recordAuditLog(env.DB, {
      session: authUser,
      request,
      secret,
      action: 'admin.login',
      entityType: 'auth',
      summary: `Signed in as ${authUser.displayName} (${authUser.role})`,
    })

    return jsonResponse(
      {
        ok: true,
        authenticated: true,
        user: {
          sub: authUser.sub,
          email: authUser.email,
          displayName: authUser.displayName,
          role: authUser.role,
          permissions: authUser.permissions,
        },
      },
      200,
      {
        'Set-Cookie': buildCookieHeader(request, token, SESSION_TTL_SECONDS),
      }
    )
  }

  if (path === '/api/admin/logout' && request.method === 'POST') {
    if (!assertSameOrigin(request)) {
      return jsonResponse({ error: 'Invalid request origin.' }, 403)
    }
    return jsonResponse(
      { ok: true, authenticated: false },
      200,
      {
        'Set-Cookie': buildCookieHeader(request, '', 0),
      }
    )
  }

  // All routes below require authenticated admin session
  const session = await getAuthenticatedSession(request, env)
  if (!session) {
    return jsonResponse({ error: 'Authentication required.' }, 401)
  }

  if (request.method !== 'GET' && !assertSameOrigin(request)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403)
  }

  if (!env.DB) {
    return jsonResponse(
      { error: 'Cloudflare D1 database binding (DB) is missing.' },
      503
    )
  }
  await ensureDatabaseReady(env.DB)

  if (path === '/api/admin/portfolio' && request.method === 'GET') {
    const result = await readPortfolioFromDb(env)
    return jsonResponse(result)
  }

  if (path === '/api/admin/portfolio' && request.method === 'PUT') {
    const rawText = await request.text()
    if (rawText.length > MAX_PORTFOLIO_JSON_BYTES) {
      return jsonResponse({ error: 'Portfolio payload exceeds 512 KB limit.' }, 413)
    }

    let parsed
    try {
      parsed = JSON.parse(rawText)
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const candidate = parsed?.data ? parsed.data : parsed
    const normalized = normalizePortfolioData(candidate)

    try {
      validatePortfolioUrls(normalized)
    } catch (error) {
      return jsonResponse({ error: error.message }, 400)
    }

    const now = new Date().toISOString()
    await env.DB.prepare(
      `INSERT INTO portfolio_state (id, data_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`
    )
      .bind(JSON.stringify(normalized), now)
      .run()

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({
      ok: true,
      data: normalized,
      updatedAt: now,
      storage: 'd1',
    })
  }

  if (path === '/api/admin/portfolio/reset' && request.method === 'POST') {
    const now = new Date().toISOString()
    await env.DB.prepare(
      `INSERT INTO portfolio_state (id, data_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`
    )
      .bind(JSON.stringify(DEFAULT_PORTFOLIO), now)
      .run()

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({
      ok: true,
      data: DEFAULT_PORTFOLIO,
      updatedAt: now,
      storage: 'd1',
    })
  }

  if (path === '/api/admin/media' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, filename, mime_type, byte_size, visibility, owner_scope, sha256, created_at
       FROM media_files
       WHERE status = 'ready'
       ORDER BY created_at DESC`
    ).all()

    const files = (results || []).map((row) => ({
      id: row.id,
      filename: row.filename,
      mimeType: row.mime_type,
      byteSize: Number(row.byte_size),
      visibility: row.visibility || 'public',
      ownerScope: row.owner_scope || 'general',
      sha256: row.sha256 || '',
      createdAt: row.created_at,
      url: `/media/${row.id}/${encodeURIComponent(row.filename)}`,
    }))
    const totalBytes = files.reduce((sum, f) => sum + f.byteSize, 0)
    return jsonResponse({ files, totalBytes })
  }

  if (path === '/api/admin/media/init' && request.method === 'POST') {
    const denied = requirePermission(session, 'media:write')
    if (denied) return denied
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const filename = sanitizeFilename(body?.filename)
    const mimeType = String(body?.mimeType || '').toLowerCase().trim()
    const byteSize = Number(body?.byteSize)
    const visibility = body?.visibility === 'private' ? 'private' : 'public'
    const ownerScope = String(body?.ownerScope || 'general').slice(0, 40)

    if (!ALLOWED_MEDIA_MIME.has(mimeType)) {
      return jsonResponse(
        { error: `Unsupported file type: ${mimeType || 'unknown'}` },
        400
      )
    }
    if (!Number.isInteger(byteSize) || byteSize <= 0 || byteSize > MAX_MEDIA_FILE_BYTES) {
      return jsonResponse(
        {
          error: `File size must be between 1 byte and ${Math.round(MAX_MEDIA_FILE_BYTES / (1024 * 1024))} MB.`,
        },
        400
      )
    }

    // Clean stale aborted uploads older than 2 hours
    const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await env.DB.prepare(
      "DELETE FROM media_chunks WHERE media_id IN (SELECT id FROM media_files WHERE status = 'pending' AND created_at < ?)"
    )
      .bind(cutoff)
      .run()
    await env.DB.prepare(
      "DELETE FROM media_files WHERE status = 'pending' AND created_at < ?"
    )
      .bind(cutoff)
      .run()

    const id = crypto.randomUUID().replace(/-/g, '')
    const chunkCount = Math.ceil(byteSize / MAX_MEDIA_CHUNK_BYTES)
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO media_files (id, filename, mime_type, byte_size, chunk_count, chunk_size, status, visibility, owner_scope, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    )
      .bind(id, filename, mimeType, byteSize, chunkCount, MAX_MEDIA_CHUNK_BYTES, visibility, ownerScope, now)
      .run()

    return jsonResponse({
      id,
      filename,
      mimeType,
      byteSize,
      chunkCount,
      chunkSize: MAX_MEDIA_CHUNK_BYTES,
    })
  }

  const chunkMatch = path.match(/^\/api\/admin\/media\/([a-zA-Z0-9-]+)\/chunk\/(\d+)$/)
  if (chunkMatch && request.method === 'PUT') {
    const [, mediaId, indexStr] = chunkMatch
    const chunkIndex = Number(indexStr)

    const file = await env.DB.prepare(
      'SELECT id, chunk_count, status FROM media_files WHERE id = ?'
    )
      .bind(mediaId)
      .first()

    if (!file || file.status !== 'pending') {
      return jsonResponse({ error: 'Upload session not found.' }, 404)
    }
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= file.chunk_count) {
      return jsonResponse({ error: 'Invalid chunk index.' }, 400)
    }

    const buffer = await request.arrayBuffer()
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_MEDIA_CHUNK_BYTES) {
      return jsonResponse({ error: 'Invalid chunk payload size.' }, 400)
    }

    await env.DB.prepare(
      `INSERT INTO media_chunks (media_id, chunk_index, data)
       VALUES (?, ?, ?)
       ON CONFLICT(media_id, chunk_index) DO UPDATE SET data = excluded.data`
    )
      .bind(mediaId, chunkIndex, buffer)
      .run()

    return jsonResponse({ ok: true, chunkIndex })
  }

  const completeMatch = path.match(/^\/api\/admin\/media\/([a-zA-Z0-9-]+)\/complete$/)
  if (completeMatch && request.method === 'POST') {
    const mediaId = completeMatch[1]
    const file = await env.DB.prepare(
      'SELECT id, filename, mime_type, byte_size, chunk_count, created_at, status FROM media_files WHERE id = ?'
    )
      .bind(mediaId)
      .first()

    if (!file) {
      return jsonResponse({ error: 'Media record not found.' }, 404)
    }

    const countRow = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM media_chunks WHERE media_id = ?'
    )
      .bind(mediaId)
      .first()

    if (Number(countRow?.count || 0) !== Number(file.chunk_count)) {
      return jsonResponse({ error: 'Upload is missing one or more chunks.' }, 400)
    }

    await env.DB.prepare("UPDATE media_files SET status = 'ready' WHERE id = ?")
      .bind(mediaId)
      .run()

    return jsonResponse({
      ok: true,
      file: {
        id: file.id,
        filename: file.filename,
        mimeType: file.mime_type,
        byteSize: Number(file.byte_size),
        createdAt: file.created_at,
        url: `/media/${file.id}/${encodeURIComponent(file.filename)}`,
      },
    })
  }

  const deleteMatch = path.match(/^\/api\/admin\/media\/([a-zA-Z0-9-]+)$/)
  if (deleteMatch && request.method === 'DELETE') {
    const mediaId = deleteMatch[1]
    await env.DB.prepare('DELETE FROM media_chunks WHERE media_id = ?')
      .bind(mediaId)
      .run()
    await env.DB.prepare('DELETE FROM media_files WHERE id = ?')
      .bind(mediaId)
      .run()
    purgeMediaEdgeCache(url.origin, mediaId, env, ctx)
    return jsonResponse({ ok: true })
  }

  if (path === '/api/admin/reviews' && request.method === 'GET') {
    const [reviewsResult, invitesResult, settings] = await Promise.all([
      env.DB.prepare(
        `SELECT id, target_type, target_id, target_title, rating,
                reviewer_name, reviewer_role, relationship, comment,
                profiles_json, avatar_url, status, verified, verified_label, featured,
                owner_reply, owner_reply_at, invite_id, created_at, updated_at
         FROM reviews
         ORDER BY created_at DESC`
      ).all(),
      env.DB.prepare(
        'SELECT * FROM review_invites ORDER BY created_at DESC'
      ).all(),
      getReviewsSettings(env),
    ])

    const allReviews = (reviewsResult?.results || []).map(serializeAdminReview)
    const approvedReviews = allReviews.filter((r) => r.status === 'approved')
    const invites = (invitesResult?.results || []).map(serializeReviewInvite)

    return jsonResponse({
      reviews: allReviews,
      summary: computeReviewsSummary(approvedReviews),
      counts: {
        total: allReviews.length,
        approved: approvedReviews.length,
        pending: allReviews.filter((r) => r.status === 'pending').length,
        hidden: allReviews.filter((r) => r.status === 'hidden').length,
      },
      settings,
      invites,
      emailConfigured: isEmailDeliveryConfigured(env),
    })
  }

  if (path === '/api/admin/reviews/settings' && request.method === 'PUT') {
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }
    const settings = await saveReviewsSettings(env, body)
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, settings })
  }

  if (path === '/api/admin/reviews/invites' && request.method === 'POST') {
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const label =
      cleanSingleLine(body?.label, 40) || 'Verified Collaborator'
    const targetType =
      body?.targetType === 'project'
        ? 'project'
        : body?.targetType === 'overall'
          ? 'overall'
          : ''
    const targetId =
      targetType === 'project'
        ? cleanSingleLine(body?.targetId, 80)
        : targetType === 'overall'
          ? 'overall'
          : ''

    const recipientName = cleanSingleLine(
      body?.recipientName,
      MAX_INVITE_RECIPIENT_NAME_LENGTH
    )
    const recipientEmail = cleanSingleLine(
      body?.recipientEmail,
      MAX_INVITE_EMAIL_LENGTH
    )
    if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return jsonResponse({ error: 'Please enter a valid recipient email address.' }, 400)
    }
    const recipientPhone = cleanSingleLine(
      body?.recipientPhone,
      MAX_INVITE_PHONE_LENGTH
    )
    const recipientRole = cleanSingleLine(
      body?.recipientRole,
      MAX_REVIEWER_ROLE_LENGTH
    )
    const serviceOffered = cleanSingleLine(
      body?.serviceOffered,
      MAX_INVITE_SERVICE_LENGTH
    )
    const relationship = cleanSingleLine(
      body?.relationship,
      MAX_RELATIONSHIP_LENGTH
    )

    const rawMaxUses = Number(body?.maxUses)
    const maxUses =
      Number.isInteger(rawMaxUses) && rawMaxUses >= 0 && rawMaxUses <= 500
        ? rawMaxUses
        : 1
    const rawDays = Number(body?.expiresInDays)
    const expiresAt =
      Number.isInteger(rawDays) && rawDays > 0 && rawDays <= 365
        ? new Date(Date.now() + rawDays * 24 * 60 * 60 * 1000).toISOString()
        : ''

    const id = crypto.randomUUID().replace(/-/g, '')
    const code = generateInviteCode(8)
    const nowIso = new Date().toISOString()
    const inviteUrl = buildInviteUrl(url.origin, code, targetId)

    let projectTitle = ''
    if (targetType === 'project' && targetId) {
      const portfolioResult = await readPortfolioFromDb(env)
      const matched = (portfolioResult.data?.projects || []).find(
        (p) => p && p.id === targetId
      )
      projectTitle = matched?.title || ''
    }

    const composed = composeReviewInviteMessage({
      recipientName,
      serviceOffered,
      projectTitle,
      targetType,
      inviteUrl,
      relationship,
    })

    const composedMessage =
      cleanMultiline(body?.composedMessage, MAX_INVITE_MESSAGE_LENGTH) ||
      composed.emailBody

    let sentVia = ''
    let lastSentAt = ''
    let emailSent = false
    let emailError = ''

    if (body?.sendEmail === true && recipientEmail) {
      if (isEmailDeliveryConfigured(env)) {
        const result = await sendInviteEmailViaResend(env, {
          to: recipientEmail,
          subject: composed.subject,
          text: composedMessage,
          replyTo: env.INVITE_REPLY_TO?.trim() || '',
        })
        if (result.sent) {
          sentVia = 'email_auto'
          lastSentAt = nowIso
          emailSent = true
        } else {
          emailError = result.reason || 'Email delivery failed.'
        }
      } else {
        emailError = 'Server email delivery is not configured; use the composed message below to send via your email app or WhatsApp.'
      }
    }

    await env.DB.prepare(
      `INSERT INTO review_invites (
        id, code, label, target_type, target_id,
        recipient_name, recipient_email, recipient_phone, recipient_role,
        service_offered, relationship, composed_message, sent_via, last_sent_at,
        max_uses, use_count, active, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`
    )
      .bind(
        id,
        code,
        label,
        targetType,
        targetId,
        recipientName,
        recipientEmail,
        recipientPhone,
        recipientRole,
        serviceOffered,
        relationship,
        composedMessage,
        sentVia,
        lastSentAt,
        maxUses,
        expiresAt,
        nowIso
      )
      .run()

    const row = await env.DB.prepare('SELECT * FROM review_invites WHERE id = ?')
      .bind(id)
      .first()

    return jsonResponse({
      ok: true,
      invite: row ? serializeReviewInvite(row) : null,
      composed,
      emailSent,
      emailError,
      emailConfigured: isEmailDeliveryConfigured(env),
    })
  }

  const sendInviteEmailMatch = path.match(
    /^\/api\/admin\/reviews\/invites\/([a-zA-Z0-9-]+)\/send-email$/
  )
  if (sendInviteEmailMatch && request.method === 'POST') {
    const inviteId = sendInviteEmailMatch[1]
    const row = await env.DB.prepare('SELECT * FROM review_invites WHERE id = ?')
      .bind(inviteId)
      .first()
    if (!row) {
      return jsonResponse({ error: 'Invite not found.' }, 404)
    }
    let body = {}
    try {
      body = await request.json()
    } catch {
      // allow empty body
    }

    const recipientEmail =
      cleanSingleLine(body?.recipientEmail, MAX_INVITE_EMAIL_LENGTH) ||
      row.recipient_email ||
      ''
    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return jsonResponse({ error: 'Valid recipient email is required.' }, 400)
    }

    if (!isEmailDeliveryConfigured(env)) {
      return jsonResponse(
        {
          error:
            'Automatic server email sending requires RESEND_API_KEY and INVITE_FROM_EMAIL secrets. Use "Open Email App" instead.',
          emailConfigured: false,
        },
        400
      )
    }

    const inviteUrl = buildInviteUrl(url.origin, row.code, row.target_id)
    let projectTitle = ''
    if (row.target_type === 'project' && row.target_id) {
      const portfolioResult = await readPortfolioFromDb(env)
      const matched = (portfolioResult.data?.projects || []).find(
        (p) => p && p.id === row.target_id
      )
      projectTitle = matched?.title || ''
    }
    const fallbackComposed = composeReviewInviteMessage({
      recipientName: row.recipient_name,
      serviceOffered: row.service_offered,
      projectTitle,
      targetType: row.target_type,
      inviteUrl,
      relationship: row.relationship,
    })

    const subject =
      cleanSingleLine(body?.subject, 160) || fallbackComposed.subject
    const text =
      cleanMultiline(body?.message, MAX_INVITE_MESSAGE_LENGTH) ||
      row.composed_message ||
      fallbackComposed.emailBody

    const result = await sendInviteEmailViaResend(env, {
      to: recipientEmail,
      subject,
      text,
      replyTo: env.INVITE_REPLY_TO?.trim() || '',
    })

    if (!result.sent) {
      return jsonResponse({ error: result.reason || 'Email delivery failed.' }, 502)
    }

    const nowIso = new Date().toISOString()
    await env.DB.prepare(
      `UPDATE review_invites
       SET recipient_email = ?, composed_message = ?, sent_via = ?, last_sent_at = ?
       WHERE id = ?`
    )
      .bind(recipientEmail, text, 'email_auto', nowIso, inviteId)
      .run()

    const updated = await env.DB.prepare('SELECT * FROM review_invites WHERE id = ?')
      .bind(inviteId)
      .first()

    return jsonResponse({
      ok: true,
      emailSent: true,
      invite: updated ? serializeReviewInvite(updated) : null,
    })
  }

  const updateInviteMatch = path.match(/^\/api\/admin\/reviews\/invites\/([a-zA-Z0-9-]+)$/)
  if (updateInviteMatch && request.method === 'PATCH') {
    const inviteId = updateInviteMatch[1]
    const row = await env.DB.prepare('SELECT * FROM review_invites WHERE id = ?')
      .bind(inviteId)
      .first()
    if (!row) {
      return jsonResponse({ error: 'Invite not found.' }, 404)
    }
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const nextComposed =
      typeof body?.composedMessage === 'string'
        ? cleanMultiline(body.composedMessage, MAX_INVITE_MESSAGE_LENGTH)
        : row.composed_message || ''
    const nextSentVia =
      typeof body?.sentVia === 'string' && body.sentVia.trim()
        ? cleanSingleLine(body.sentVia, 40)
        : row.sent_via || ''
    const nextLastSentAt = body?.markSent
      ? new Date().toISOString()
      : row.last_sent_at || ''

    await env.DB.prepare(
      `UPDATE review_invites
       SET composed_message = ?, sent_via = ?, last_sent_at = ?
       WHERE id = ?`
    )
      .bind(nextComposed, nextSentVia, nextLastSentAt, inviteId)
      .run()

    const updated = await env.DB.prepare('SELECT * FROM review_invites WHERE id = ?')
      .bind(inviteId)
      .first()

    return jsonResponse({
      ok: true,
      invite: updated ? serializeReviewInvite(updated) : null,
    })
  }

  const deleteInviteMatch = path.match(/^\/api\/admin\/reviews\/invites\/([a-zA-Z0-9-]+)$/)
  if (deleteInviteMatch && request.method === 'DELETE') {
    const inviteId = deleteInviteMatch[1]
    await env.DB.prepare('DELETE FROM review_invites WHERE id = ?')
      .bind(inviteId)
      .run()
    return jsonResponse({ ok: true })
  }

  const adminReviewMatch = path.match(/^\/api\/admin\/reviews\/([a-zA-Z0-9-]+)$/)
  if (adminReviewMatch && request.method === 'PATCH') {
    const reviewId = adminReviewMatch[1]
    const existingRow = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?')
      .bind(reviewId)
      .first()
    if (!existingRow) {
      return jsonResponse({ error: 'Review not found.' }, 404)
    }

    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const nextStatus = ['approved', 'pending', 'hidden'].includes(body?.status)
      ? body.status
      : existingRow.status
    const nextVerified =
      typeof body?.verified === 'boolean'
        ? body.verified
          ? 1
          : 0
        : Number(existingRow.verified || 0)
    const nextVerifiedLabel =
      typeof body?.verifiedLabel === 'string'
        ? cleanSingleLine(body.verifiedLabel, 40)
        : existingRow.verified_label || ''
    const nextFeatured =
      typeof body?.featured === 'boolean'
        ? body.featured
          ? 1
          : 0
        : Number(existingRow.featured || 0)

    let nextReply = existingRow.owner_reply || ''
    let nextReplyAt = existingRow.owner_reply_at || ''
    if (typeof body?.ownerReply === 'string') {
      nextReply = cleanMultiline(body.ownerReply, MAX_OWNER_REPLY_LENGTH)
      if (!nextReply) {
        nextReplyAt = ''
      } else if (nextReply !== (existingRow.owner_reply || '') || !nextReplyAt) {
        nextReplyAt = new Date().toISOString()
      }
    }

    const nowIso = new Date().toISOString()
    await env.DB.prepare(
      `UPDATE reviews
       SET status = ?,
           verified = ?,
           verified_label = ?,
           featured = ?,
           owner_reply = ?,
           owner_reply_at = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        nextStatus,
        nextVerified,
        nextVerifiedLabel,
        nextFeatured,
        nextReply,
        nextReplyAt,
        nowIso,
        reviewId
      )
      .run()

    const updatedRow = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?')
      .bind(reviewId)
      .first()

    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({
      ok: true,
      review: updatedRow ? serializeAdminReview(updatedRow) : null,
    })
  }

  if (adminReviewMatch && request.method === 'DELETE') {
    const reviewId = adminReviewMatch[1]
    await env.DB.prepare('DELETE FROM reviews WHERE id = ?')
      .bind(reviewId)
      .run()
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

    const adminExperienceResponse = await handleAdminExperienceRoutes(
    request,
    env,
    url,
    ctx,
    {
      jsonResponse,
      readPortfolioFromDb,
      purgePublicEdgeCache,
    }
  )
  if (adminExperienceResponse) {
    return adminExperienceResponse
  }

  if (path === '/api/admin/ai/assist' && request.method === 'POST') {
    const denied = requirePermission(session, 'portfolio:write')
    if (denied) return denied
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }
    const aiResult = await generatePortfolioContentAssist(env, {
      contentType: body?.contentType,
      context: body?.context,
    })
    return jsonResponse(aiResult, aiResult.ok ? 200 : aiResult.status || 502)
  }

  const adminCredentialResponse = await handleAdminCredentialRoutes(
    request,
    env,
    url,
    ctx,
    session,
    { purgePublicEdgeCache, purgeMediaEdgeCache }
  )
  if (adminCredentialResponse) return adminCredentialResponse

  const adminServiceResponse = await handleAdminServiceRoutes(
    request,
    env,
    url,
    ctx,
    session,
    { purgePublicEdgeCache }
  )
  if (adminServiceResponse) return adminServiceResponse

  const adminPaymentResponse = await handleAdminPaymentRoutes(request, env, url, session)
  if (adminPaymentResponse) return adminPaymentResponse

  const adminResourceResponse = await handleAdminResourceRoutes(request, env, url, session)
  if (adminResourceResponse) return adminResourceResponse

  const adminPricingResponse = await handleAdminPricingRoutes(
    request,
    env,
    url,
    ctx,
    session,
    { purgePublicEdgeCache }
  )
  if (adminPricingResponse) return adminPricingResponse

  const adminSystemResponse = await handleAdminSystemRoutes(request, env, url, session, {
    readPortfolioFromDb,
  })
  if (adminSystemResponse) return adminSystemResponse

  return jsonResponse({ error: 'API route not found.' }, 404)
}

const SECTION_REDIRECT_SLUGS = new Set([
  'about',
  'experience',
  'projects',
  'skills',
  'training',
  'credentials',
  'extras',
  'reviews',
  'contact',
])

function escapeHtmlAttr(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

async function fetchAppHtmlShell(env, url) {
  if (!env.ASSETS) return null
  const shellRequest = new Request(new URL('/', url.origin).href, {
    method: 'GET',
  })
  const res = await env.ASSETS.fetch(shellRequest)
  if (!res.ok) return null
  return res
}

function buildNotFoundHtml(origin, brandName = 'Samuel John-Ibro') {
  const safeBrand = escapeHtmlAttr(brandName)
  const safeOrigin = escapeHtmlAttr(`${origin}/`)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <title>404 — Page Not Found | ${safeBrand}</title>
    <meta name="robots" content="noindex, nofollow" />
    <style>
      html {
        -webkit-text-size-adjust: 100%;
        -moz-text-size-adjust: 100%;
        text-size-adjust: 100%;
        touch-action: pan-x pan-y;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #070707;
        color: #f5f5f5;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
        padding: 24px;
        text-align: center;
        touch-action: pan-x pan-y;
      }
      .box {
        max-width: 480px;
        padding: 36px 28px;
        border: 1px solid rgba(163, 163, 163, 0.2);
        border-radius: 16px;
        background: rgba(18, 18, 18, 0.85);
      }
      .code {
        color: #c89b3c;
        font-size: 0.78rem;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }
      h1 {
        margin: 12px 0;
        font-size: 1.75rem;
      }
      p {
        color: #9a9a9a;
        line-height: 1.6;
        margin-bottom: 24px;
      }
      a {
        display: inline-flex;
        align-items: center;
        padding: 11px 22px;
        border-radius: 999px;
        background: linear-gradient(135deg, #8b1b36 0%, #6b1228 100%);
        color: #f5f5f5;
        text-decoration: none;
        font-size: 0.85rem;
        font-weight: 700;
        touch-action: pan-x pan-y;
      }
      footer {
        margin-top: 24px;
        font-size: 0.74rem;
        color: #8c8c8c;
      }
    </style>
  </head>
  <body>
    <main class="box">
      <div class="code">404 — Not Found</div>
      <h1>Page not found</h1>
      <p>The requested URL does not exist on ${safeBrand}'s portfolio.</p>
      <a href="${safeOrigin}">Return to Portfolio →</a>
      <footer>Built by chomkaTECH™</footer>
    </main>
  </body>
</html>`
}

async function renderAdminShellResponse(env, url) {
  const shellRes = await fetchAppHtmlShell(env, url)
  if (!shellRes) {
    return new Response('Assets binding not configured.', { status: 404 })
  }

  let responseBody
  if (typeof HTMLRewriter !== 'undefined') {
    const transformed = new HTMLRewriter()
      .on('head', {
        element(el) {
          el.append('<script>window.__PORTFOLIO_ADMIN_ROUTE__=true;</script>', {
            html: true,
          })
        },
      })
      .on('title', {
        element(el) {
          el.setInnerContent('Portfolio Studio — Admin')
        },
      })
      .on('meta[name="robots"]', {
        element(el) {
          el.setAttribute('content', 'noindex, nofollow, noarchive')
        },
      })
      .on('link[rel="manifest"]', {
        element(el) {
          el.remove()
        },
      })
      .transform(shellRes)
    responseBody = transformed.body
  } else {
    const rawHtml = await shellRes.text()
    responseBody = rawHtml
      .replace(/<title>[\s\S]*?<\/title>/i, '<title>Portfolio Studio — Admin</title>')
      .replace(
        /<meta\b[^>]*name=["']robots["'][^>]*>/i,
        '<meta name="robots" content="noindex, nofollow, noarchive" />'
      )
      .replace(/<link\b[^>]*rel=["']manifest["'][^>]*>\s*/gi, '')
      .replace(
        '</head>',
        '<script>window.__PORTFOLIO_ADMIN_ROUTE__=true;</script></head>'
      )
  }

  return new Response(responseBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  })
}

async function renderSocialPreviewResponse(
  request,
  env,
  url,
  variant = 'portrait',
  routePathname = '/'
) {
  const { data, updatedAt } = await readPortfolioFromDb(env).catch(() => ({
    data: DEFAULT_PORTFOLIO,
    updatedAt: null,
  }))

  let matchedService = null
  if (routePathname.startsWith('/services/') && env.DB) {
    matchedService = await readPublicServiceBySlug(
      env.DB,
      routePathname.slice('/services/'.length)
    ).catch(() => null)
  }

  let matchedCredential = null
  if (routePathname.startsWith('/credentials/') && env.DB) {
    matchedCredential = await readPublicCredentialBySlug(
      env.DB,
      routePathname.slice('/credentials/'.length)
    ).catch(() => null)
  }

  const origin = resolveCanonicalOrigin(data, request.url, env)
  const baseSeoMeta = resolveRouteSeoMetadata(data, origin, env, {
    pathname: routePathname,
    service: matchedService,
    credential: matchedCredential,
  })
  const seoMeta =
    variant === 'card'
      ? applyLargeCardPreviewVariant(baseSeoMeta, origin)
      : baseSeoMeta

  const shareUrl = `${origin}${routePathname}${url.search || ''}`
  const htmlBody = buildSocialPreviewHtml(seoMeta, {
    requestUrl: shareUrl,
    updatedAt,
  })
  const htmlBytes = new TextEncoder().encode(htmlBody)
  const etag = `W/"${(await sha256BytesHex(htmlBytes)).slice(0, 16)}"`

  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(htmlBytes.byteLength),
    ETag: etag,
    'Cache-Control': 'public, max-age=300',
    'CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'User-Agent',
  }
  if (updatedAt && !Number.isNaN(Date.parse(updatedAt))) {
    headers['Last-Modified'] = new Date(updatedAt).toUTCString()
  }

  return new Response(request.method === 'HEAD' ? null : htmlBytes, {
    status: 200,
    headers,
  })
}

async function renderPortfolioSsrResponse(
  request,
  env,
  url,
  variant = 'portrait',
  routePathname = '/'
) {
  const shellRes = await fetchAppHtmlShell(env, url)
  if (!shellRes) {
    return new Response('Assets binding not configured.', { status: 404 })
  }

  const [
    { data, updatedAt },
    reviewsPayload,
    servicesPayload,
    credentialsPayload,
  ] = await Promise.all([
    readPortfolioFromDb(env),
    env.DB
      ? readApprovedReviewsAndSummary(env.DB, '', {
          skipAvatarBackfill: true,
        }).catch(() => ({
          reviews: [],
          summary: computeReviewsSummary([]),
        }))
      : Promise.resolve({
          reviews: [],
          summary: computeReviewsSummary([]),
        }),
    env.DB
      ? readPublicServices(env.DB).catch(() => ({ categories: [], services: [] }))
      : Promise.resolve({ categories: [], services: [] }),
    env.DB
      ? readPublicCredentials(env.DB).catch(() => ({ credentials: [] }))
      : Promise.resolve({ credentials: [] }),
  ])

  const experiencesPayload = env.DB
    ? await readPublicExperiences(env.DB, data?.projects || []).catch(() => ({
        experiences: [],
        confirmed: [],
        planned: [],
        byProject: {},
      }))
    : {
        experiences: [],
        confirmed: [],
        planned: [],
        byProject: {},
      }

  const origin = resolveCanonicalOrigin(data, request.url, env)
  const matchedService =
    routePathname.startsWith('/services/')
      ? servicesPayload.services.find(
          (s) => s.slug === routePathname.slice('/services/'.length)
        ) || null
      : null
  const matchedCredential =
    routePathname.startsWith('/credentials/')
      ? credentialsPayload.credentials.find(
          (c) => c.slug === routePathname.slice('/credentials/'.length)
        ) || null
      : null

  const baseSeoMeta = resolveRouteSeoMetadata(data, origin, env, {
    pathname: routePathname,
    service: matchedService,
    credential: matchedCredential,
    publishedServicesCount: servicesPayload.services.length,
    publishedCredentialsCount: credentialsPayload.credentials.length,
    experiences: experiencesPayload.experiences,
    services: servicesPayload.services,
    credentials: credentialsPayload.credentials,
  })
  const seoMeta =
    variant === 'card'
      ? applyLargeCardPreviewVariant(baseSeoMeta, origin)
      : baseSeoMeta
  const jsonLd = buildJsonLdGraph(
    data,
    origin,
    updatedAt,
    env,
    reviewsPayload.reviews,
    experiencesPayload.experiences,
    servicesPayload.services,
    credentialsPayload.credentials,
    {
      pathname: routePathname,
      service: matchedService,
      credential: matchedCredential,
    }
  )
  const renderYear = String(new Date().getUTCFullYear())

  const ssrHtml = renderToString(
    createElement(App, {
      initialData: data,
      initialPathname: routePathname,
      initialYear: renderYear,
      initialReviews: reviewsPayload.reviews,
      initialReviewsSummary: reviewsPayload.summary,
      initialExperiences: experiencesPayload.experiences,
      initialServices: servicesPayload.services,
      initialServiceCategories: servicesPayload.categories,
      initialCredentials: credentialsPayload.credentials,
    })
  )

  const bootstrapPayload = serializeJsonForHtml({
    data,
    pathname: routePathname,
    year: renderYear,
    reviews: reviewsPayload.reviews,
    reviewsSummary: reviewsPayload.summary,
    experiences: experiencesPayload.experiences,
    services: servicesPayload.services,
    serviceCategories: servicesPayload.categories,
    credentials: credentialsPayload.credentials,
  })

  const extraHeadTags = [
    ...seoMeta.sameAs.map(
      (href) => `<link rel="me" href="${escapeHtmlAttr(href)}" />`
    ),
    ...(updatedAt
      ? [
          `<meta property="og:updated_time" content="${escapeHtmlAttr(updatedAt)}" />`,
        ]
      : []),
    ...(seoMeta.googleSiteVerification
      ? [
          `<meta name="google-site-verification" content="${escapeHtmlAttr(seoMeta.googleSiteVerification)}" />`,
        ]
      : []),
    ...(seoMeta.bingSiteVerification
      ? [
          `<meta name="msvalidate.01" content="${escapeHtmlAttr(seoMeta.bingSiteVerification)}" />`,
        ]
      : []),
    `<script id="sji-structured-data" type="application/ld+json">${serializeJsonForHtml(jsonLd)}</script>`,
  ].join('\n    ')

  const rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(seoMeta.title)
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', seoMeta.description)
      },
    })
    .on('meta[name="author"]', {
      element(el) {
        el.setAttribute('content', seoMeta.author)
      },
    })
    .on('meta[name="keywords"]', {
      element(el) {
        el.setAttribute('content', seoMeta.keywordsContent)
      },
    })
    .on('meta[name="robots"]', {
      element(el) {
        el.setAttribute(
          'content',
          seoMeta.robots ||
            'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
        )
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', seoMeta.canonicalUrl)
      },
    })
    .on('meta[property="og:type"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogType)
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', seoMeta.canonicalUrl)
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', seoMeta.title)
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', seoMeta.description)
      },
    })
    .on('meta[property="og:site_name"]', {
      element(el) {
        el.setAttribute('content', seoMeta.siteName)
      },
    })
    .on('meta[name="image"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageUrl)
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageUrl)
      },
    })
    .on('meta[property="og:image:secure_url"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageUrl)
      },
    })
    .on('meta[property="og:image:alt"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageAlt)
      },
    })
    .on('meta[property="og:image:type"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageType)
      },
    })
    .on('meta[property="og:image:width"]', {
      element(el) {
        if (seoMeta.ogImageWidth) {
          el.setAttribute('content', seoMeta.ogImageWidth)
        } else {
          el.remove()
        }
      },
    })
    .on('meta[property="og:image:height"]', {
      element(el) {
        if (seoMeta.ogImageHeight) {
          el.setAttribute('content', seoMeta.ogImageHeight)
        } else {
          el.remove()
        }
      },
    })
    .on('meta[name="twitter:card"]', {
      element(el) {
        el.setAttribute('content', seoMeta.twitterCard)
      },
    })
    .on('meta[name="twitter:url"]', {
      element(el) {
        el.setAttribute('content', seoMeta.canonicalUrl)
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', seoMeta.title)
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', seoMeta.description)
      },
    })
    .on('meta[name="twitter:image"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageUrl)
      },
    })
    .on('meta[name="twitter:image:alt"]', {
      element(el) {
        el.setAttribute('content', seoMeta.ogImageAlt)
      },
    })
    .on('link[rel="alternate"][type="application/json+oembed"]', {
      element(el) {
        el.setAttribute('href', seoMeta.oembedUrl)
        el.setAttribute('title', seoMeta.title)
      },
    })
    .on('link[rel="me"]', {
      element(el) {
        el.remove()
      },
    })
    .on('script#sji-structured-data', {
      element(el) {
        el.remove()
      },
    })
    .on('head', {
      element(el) {
        el.append(extraHeadTags, { html: true })
      },
    })
    .on('#root', {
      element(el) {
        el.setInnerContent(ssrHtml, { html: true })
      },
    })
    .on('body', {
      element(el) {
        el.append(
          `\n    <script>window.__PORTFOLIO_BOOTSTRAP__=${bootstrapPayload};</script>`,
          { html: true }
        )
      },
    })

  const transformed = rewriter.transform(shellRes)
  const htmlBody = await transformed.text()
  const htmlBytes = new TextEncoder().encode(htmlBody)
  const etag = `W/"${(await sha256BytesHex(htmlBytes)).slice(0, 16)}"`

  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(htmlBytes.byteLength),
    ETag: etag,
    'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
    'CDN-Cache-Control': 'no-store',
    'X-Robots-Tag':
      seoMeta.robots ||
      'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'User-Agent',
  }
  if (updatedAt && !Number.isNaN(Date.parse(updatedAt))) {
    headers['Last-Modified'] = new Date(updatedAt).toUTCString()
  }

  return new Response(htmlBytes, {
    status: 200,
    headers,
  })
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)

    if (
      (url.pathname === '/oembed.json' || url.pathname === '/api/oembed') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      return cachedPublicResponse(request, '/oembed.json', ctx, async () => {
        const { data } = await readPortfolioFromDb(env).catch(() => ({
          data: DEFAULT_PORTFOLIO,
        }))
        const origin = resolveCanonicalOrigin(data, request.url, env)
        const body = JSON.stringify(buildOembedPayload(data, origin, env))
        const bytes = new TextEncoder().encode(body)
        const etag = `W/"${(await sha256BytesHex(bytes)).slice(0, 16)}"`
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': String(bytes.byteLength),
            ETag: etag,
            'Access-Control-Allow-Origin': '*',
            'Cache-Control':
              'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
            'CDN-Cache-Control':
              'public, max-age=3600, stale-while-revalidate=86400',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      })
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url, ctx)
      } catch (error) {
        console.error(
          JSON.stringify({
            message: 'api_handler_error',
            path: url.pathname,
            error: error?.message || 'Internal worker error.',
          })
        )
        return jsonResponse(
          { error: error?.message || 'Internal worker error.' },
          500
        )
      }
    }

    if (
      url.pathname.startsWith('/media/') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const segment = url.pathname.slice('/media/'.length).split('/')[0]
      if (segment && /^[a-zA-Z0-9-]+$/.test(segment)) {
        return handleServeMedia(request, env, segment, ctx)
      }
      return new Response('Media not found', { status: 404 })
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const normalizedPath = normalizeRoutePath(url.pathname)
      const adminPath = normalizeRoutePath(env.ADMIN_PATH || '/admin')

      if (normalizedPath === adminPath) {
        return renderAdminShellResponse(env, url)
      }

      if (url.pathname === '/og-image.jpg' && env.ASSETS) {
        const useCard = isLargeCardOnlyBot(
          request.headers.get('User-Agent') || ''
        )
        const ogAssetPath = useCard
          ? '/assets/samuel-chomkatech-card-og.jpg'
          : '/assets/samuel-portrait-og.jpg'
        const ogAssetReq = new Request(
          new URL(ogAssetPath, url.origin).href,
          { method: request.method }
        )
        const ogRes = await env.ASSETS.fetch(ogAssetReq)
        if (ogRes.ok) {
          const headers = new Headers(ogRes.headers)
          headers.set('Content-Type', 'image/jpeg')
          headers.set(
            'Cache-Control',
            'public, max-age=604800, stale-while-revalidate=86400'
          )
          headers.set('CDN-Cache-Control', 'no-store')
          headers.set('Vary', 'User-Agent')
          headers.set('Access-Control-Allow-Origin', '*')
          headers.set('Cross-Origin-Resource-Policy', 'cross-origin')
          return new Response(request.method === 'HEAD' ? null : ogRes.body, {
            status: 200,
            headers,
          })
        }
      }

      if (url.pathname === '/robots.txt') {
        return cachedPublicResponse(request, '/robots.txt', ctx, async () => {
          const { data } = await readPortfolioFromDb(env).catch(() => ({
            data: DEFAULT_PORTFOLIO,
          }))
          const origin = resolveCanonicalOrigin(data, request.url, env)
          const body = buildRobotsTxt(origin)
          const bytes = new TextEncoder().encode(body)
          return new Response(bytes, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Content-Length': String(bytes.byteLength),
              'Cache-Control': 'public, max-age=3600, s-maxage=3600',
              'CDN-Cache-Control': 'public, max-age=3600',
            },
          })
        })
      }

      if (url.pathname === '/sitemap.xml') {
        return cachedPublicResponse(request, '/sitemap.xml', ctx, async () => {
          const [{ data, updatedAt }, svcRes, credRes] = await Promise.all([
            readPortfolioFromDb(env).catch(() => ({
              data: DEFAULT_PORTFOLIO,
              updatedAt: null,
            })),
            env.DB
              ? readPublicServices(env.DB).catch(() => ({ services: [] }))
              : Promise.resolve({ services: [] }),
            env.DB
              ? readPublicCredentials(env.DB).catch(() => ({ credentials: [] }))
              : Promise.resolve({ credentials: [] }),
          ])
          const origin = resolveCanonicalOrigin(data, request.url, env)
          const xml = buildSitemapXml(
            data,
            origin,
            updatedAt,
            svcRes.services,
            credRes.credentials
          )
          const bytes = new TextEncoder().encode(xml)
          return new Response(bytes, {
            status: 200,
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              'Content-Length': String(bytes.byteLength),
              'Cache-Control': 'public, max-age=300, s-maxage=3600',
              'CDN-Cache-Control': 'public, max-age=3600',
            },
          })
        })
      }

      if (url.pathname === '/llms.txt') {
        return cachedPublicResponse(request, '/llms.txt', ctx, async () => {
          const [{ data }, reviewsPayload, svcRes, credRes] = await Promise.all([
            readPortfolioFromDb(env).catch(() => ({ data: DEFAULT_PORTFOLIO })),
            env.DB
              ? readApprovedReviewsAndSummary(env.DB, '', {
                  skipAvatarBackfill: true,
                }).catch(() => ({
                  reviews: [],
                }))
              : Promise.resolve({ reviews: [] }),
            env.DB
              ? readPublicServices(env.DB).catch(() => ({ services: [] }))
              : Promise.resolve({ services: [] }),
            env.DB
              ? readPublicCredentials(env.DB).catch(() => ({ credentials: [] }))
              : Promise.resolve({ credentials: [] }),
          ])
          const experiencesPayload = env.DB
            ? await readPublicExperiences(env.DB, data?.projects || []).catch(
                () => ({ experiences: [] })
              )
            : { experiences: [] }
          const origin = resolveCanonicalOrigin(data, request.url, env)
          const body = buildLlmsTxt(
            data,
            origin,
            reviewsPayload.reviews,
            experiencesPayload.experiences,
            svcRes.services,
            credRes.credentials
          )
          const bytes = new TextEncoder().encode(body)
          return new Response(bytes, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Content-Length': String(bytes.byteLength),
              'Cache-Control': 'public, max-age=300, s-maxage=3600',
              'CDN-Cache-Control': 'public, max-age=3600',
            },
          })
        })
      }

      const googleVerificationFiles = new Set([
        '/google5b2c29c38d7a2fd8.html',
        '/google1d40c2c4cac36646.html',
        '/google73793fcffc362959.html',
        '/google6aa11f3467599d2c.html',
      ])
      if (googleVerificationFiles.has(url.pathname)) {
        const filename = url.pathname.slice(1)
        const body = `google-site-verification: ${filename}`
        return new Response(request.method === 'HEAD' ? null : body, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': String(new TextEncoder().encode(body).byteLength),
            'Cache-Control': 'public, max-age=3600',
          },
        })
      }

      if (url.pathname === '/BingSiteAuth.xml') {
        const { data } = await readPortfolioFromDb(env).catch(() => ({
          data: DEFAULT_PORTFOLIO,
        }))
        const bingToken = extractVerificationToken(
          env?.BING_SITE_VERIFICATION || data?.site?.seo?.bingSiteVerification || ''
        )
        const xmlBody = buildBingSiteAuthXml(bingToken)
        if (xmlBody) {
          const bytes = new TextEncoder().encode(xmlBody)
          return new Response(request.method === 'HEAD' ? null : bytes, {
            status: 200,
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              'Content-Length': String(bytes.byteLength),
              'Cache-Control': 'public, max-age=3600',
            },
          })
        }
      }

      const indexNowKey =
        typeof env?.INDEXNOW_KEY === 'string' ? env.INDEXNOW_KEY.trim() : ''
      if (indexNowKey && url.pathname === `/${indexNowKey}.txt`) {
        const bytes = new TextEncoder().encode(indexNowKey)
        return new Response(request.method === 'HEAD' ? null : bytes, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Length': String(bytes.byteLength),
            'Cache-Control': 'public, max-age=3600',
          },
        })
      }

      const reqHostLower = url.hostname.toLowerCase()
      if (
        reqHostLower.endsWith('.workers.dev') ||
        reqHostLower.endsWith('.pages.dev')
      ) {
        let configuredCanonical = String(
          env?.CANONICAL_ORIGIN || env?.SITE_URL || ''
        ).trim()
        if (!configuredCanonical) {
          const { data } = await readPortfolioFromDb(env).catch(() => ({
            data: DEFAULT_PORTFOLIO,
          }))
          configuredCanonical = String(data?.site?.seo?.canonicalUrl || '').trim()
        }
        if (configuredCanonical) {
          const redirectTarget = resolveFallbackHostRedirectUrl(
            request.url,
            configuredCanonical,
            adminPath
          )
          if (redirectTarget) {
            return Response.redirect(redirectTarget, 301)
          }
        }
      }

      if (url.pathname === '/index.html' || url.pathname === '/home') {
        const { data } = await readPortfolioFromDb(env).catch(() => ({
          data: DEFAULT_PORTFOLIO,
        }))
        const origin = resolveCanonicalOrigin(data, request.url, env)
        return Response.redirect(`${origin}/`, 301)
      }

      const sectionSlug = normalizedPath.slice(1).toLowerCase()
      if (SECTION_REDIRECT_SLUGS.has(sectionSlug)) {
        const { data } = await readPortfolioFromDb(env).catch(() => ({
          data: DEFAULT_PORTFOLIO,
        }))
        const origin = resolveCanonicalOrigin(data, request.url, env)
        return Response.redirect(`${origin}/#${sectionSlug}`, 301)
      }

      if (normalizedPath.startsWith('/credentials/')) {
        const slug = normalizedPath.slice('/credentials/'.length).split('/')[0]
        const [{ data }, matchedCred] = await Promise.all([
          readPortfolioFromDb(env).catch(() => ({
            data: DEFAULT_PORTFOLIO,
          })),
          slug && env.DB
            ? readPublicCredentialBySlug(env.DB, slug).catch(() => null)
            : Promise.resolve(null),
        ])
        const origin = resolveCanonicalOrigin(data, request.url, env)
        const targetHash = matchedCred?.slug
          ? `#credential-${encodeURIComponent(matchedCred.slug)}`
          : '#credentials'
        return Response.redirect(`${origin}/${targetHash}`, 301)
      }

      // Non-indexed private guest order tracking shell
      if (normalizedPath.startsWith('/orders/')) {
        const shellRes = await fetchAppHtmlShell(env, url)
        if (shellRes) {
          let bodyStreamOrText
          if (typeof HTMLRewriter !== 'undefined') {
            bodyStreamOrText = new HTMLRewriter()
              .on('title', {
                element(el) {
                  el.setInnerContent('Order Tracking — Samuel John-Ibro')
                },
              })
              .on('meta[name="robots"]', {
                element(el) {
                  el.setAttribute('content', 'noindex, nofollow, noarchive')
                },
              })
              .transform(shellRes).body
          } else {
            const rawHtml = await shellRes.text()
            bodyStreamOrText = rawHtml
              .replace(/<title>[\s\S]*?<\/title>/i, '<title>Order Tracking — Samuel John-Ibro</title>')
              .replace(
                /<meta\s+name=["']robots["'][^>]*>/i,
                '<meta name="robots" content="noindex, nofollow, noarchive">'
              )
          }
          return new Response(bodyStreamOrText, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Robots-Tag': 'noindex, nofollow, noarchive',
              'X-Content-Type-Options': 'nosniff',
            },
          })
        }
      }

      // SSR for '/', '/services', '/services/:slug'
      if (
        normalizedPath === '/' ||
        normalizedPath === '/services' ||
        normalizedPath.startsWith('/services/')
      ) {
        try {
          if (normalizedPath.startsWith('/services/') && env.DB) {
            const slug = normalizedPath.slice('/services/'.length)
            const svc = await readPublicServiceBySlug(env.DB, slug).catch(() => null)
            if (!svc) {
              const origin = resolveCanonicalOrigin(DEFAULT_PORTFOLIO, request.url, env)
              return new Response(buildNotFoundHtml(origin), {
                status: 404,
                headers: {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'no-store',
                  'X-Robots-Tag': 'noindex, nofollow',
                },
              })
            }
          }

          const userAgent = request.headers.get('User-Agent') || ''
          const previewVariant = isLargeCardOnlyBot(userAgent)
            ? 'card'
            : 'portrait'

          if (isSocialPreviewBot(userAgent)) {
            const socialCachePath = !url.search
              ? SOCIAL_PREVIEW_CACHE_PATHS[normalizedPath]?.[previewVariant]
              : ''
            if (socialCachePath) {
              return await cachedPublicResponse(
                request,
                socialCachePath,
                ctx,
                () =>
                  renderSocialPreviewResponse(
                    request,
                    env,
                    url,
                    previewVariant,
                    normalizedPath
                  )
              )
            }
            return await renderSocialPreviewResponse(
              request,
              env,
              url,
              previewVariant,
              normalizedPath
            )
          }

          if (normalizedPath === '/' || normalizedPath === '/services') {
            return await cachedPublicResponse(
              request,
              normalizedPath,
              ctx,
              () => renderPortfolioSsrResponse(request, env, url, previewVariant, normalizedPath)
            )
          }

          const ssrResponse = await renderPortfolioSsrResponse(
            request,
            env,
            url,
            previewVariant,
            normalizedPath
          )
          if (request.method === 'HEAD') {
            return new Response(null, {
              status: ssrResponse.status,
              headers: ssrResponse.headers,
            })
          }
          return ssrResponse
        } catch (error) {
          console.error(
            JSON.stringify({
              message: 'ssr_render_error',
              path: url.pathname,
              error: error?.message || 'SSR failed',
            })
          )
        }
      }
    }

    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request)
      if (assetRes.status !== 404) {
        const headers = new Headers(assetRes.headers)
        if (!headers.has('X-Content-Type-Options')) {
          headers.set('X-Content-Type-Options', 'nosniff')
        }
        if (!headers.has('Referrer-Policy')) {
          headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
        }
        if (
          url.pathname.startsWith('/assets/') &&
          /\.(m?js|css)$/i.test(url.pathname)
        ) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable')
        } else if (
          (url.pathname.startsWith('/assets/') &&
            /\.(webp|png|jpg|jpeg|svg|gif|mp4|woff2)$/i.test(url.pathname)) ||
          /^\/(favicon|icon-192\.png|apple-touch-icon\.png)/i.test(url.pathname)
        ) {
          headers.set(
            'Cache-Control',
            'public, max-age=604800, stale-while-revalidate=86400'
          )
          headers.set('Access-Control-Allow-Origin', '*')
          headers.set('Cross-Origin-Resource-Policy', 'cross-origin')
        } else if (url.pathname === '/site.webmanifest') {
          headers.set('Cache-Control', 'public, max-age=86400')
        }
        return new Response(request.method === 'HEAD' ? null : assetRes.body, {
          status: assetRes.status,
          headers,
        })
      }
    }

    const origin = resolveCanonicalOrigin(DEFAULT_PORTFOLIO, request.url, env)
    return new Response(
      request.method === 'HEAD' ? null : buildNotFoundHtml(origin),
      {
        status: 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      }
    )
  },

  async scheduled(_controller, env, ctx) {
    if (!env?.DB) return
    const task = (async () => {
      await ensureDatabaseReady(env.DB)
      await runScheduledPricingSync(env)
    })()
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task)
    } else {
      await task
    }
  },
}
