/**
 * Security, RBAC Authorization, Media Visibility & Audit Logging for Cloudflare Worker + D1.
 */

import { getSanitizedAiStatusForAdmin } from './ai.js'
import {
  base64UrlDecode,
  base64UrlEncode,
  cleanSingleLine,
  constantTimeEqual,
  getClientIpHash,
  isValidEmail,
  jsonResponse,
  parseJsonArraySafe,
  parseJsonObjectSafe,
  sha256BytesHex,
  sha256Hex,
} from './shared.js'

export const ADMIN_ROLES = {
  owner: {
    label: 'Owner (Super Admin)',
    permissions: ['*'],
  },
  manager: {
    label: 'Operations Manager',
    permissions: [
      'portfolio:read',
      'portfolio:write',
      'services:read',
      'services:write',
      'orders:read',
      'orders:write',
      'payments:read',
      'payments:write',
      'credentials:read',
      'credentials:write',
      'credentials:publish',
      'resources:read',
      'resources:write',
      'media:read',
      'media:write',
      'reviews:read',
      'reviews:write',
      'experiences:read',
      'experiences:write',
      'audit:read',
    ],
  },
  editor: {
    label: 'Content Editor',
    permissions: [
      'portfolio:read',
      'portfolio:write',
      'services:read',
      'services:write',
      'credentials:read',
      'credentials:write',
      'media:read',
      'media:write',
      'reviews:read',
      'experiences:read',
      'experiences:write',
    ],
  },
  viewer: {
    label: 'Read-Only Reviewer',
    permissions: [
      'portfolio:read',
      'services:read',
      'orders:read',
      'credentials:read',
      'media:read',
      'reviews:read',
      'experiences:read',
      'audit:read',
    ],
  },
}

export const VALID_MEDIA_VISIBILITY = new Set(['public', 'private'])

export function hasPermission(session, permission) {
  if (!session) return false
  if (session.role === 'owner') return true
  const perms = Array.isArray(session.permissions) ? session.permissions : []
  if (perms.includes('*') || perms.includes(permission)) return true
  const prefix = String(permission || '').split(':')[0]
  if (prefix && perms.includes(`${prefix}:*`)) return true
  return false
}

export function requirePermission(session, permission) {
  if (!session) {
    return jsonResponse({ error: 'Authentication required.' }, 401)
  }
  if (!hasPermission(session, permission)) {
    return jsonResponse(
      { error: `Insufficient permissions for action (${permission}).` },
      403
    )
  }
  return null
}

export async function verifyPasswordPbkdf2(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false
  }
  const parts = storedHash.trim().split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false
  }
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 100000) {
    return false
  }
  let salt
  let expected
  try {
    salt = base64UrlDecode(parts[2])
    expected = base64UrlDecode(parts[3])
  } catch {
    return false
  }
  if (salt.length < 8 || expected.length < 16) {
    return false
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )

  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  )

  return constantTimeEqual(new Uint8Array(derived), expected)
}

export async function hashPasswordPbkdf2(password, iterations = 100000) {
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      keyMaterial,
      256
    )
  )
  return `pbkdf2_sha256$${iterations}$${base64UrlEncode(salt)}$${base64UrlEncode(derived)}`
}

export async function signHmacToken(payloadObj, secret) {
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

export async function verifyHmacToken(token, secret) {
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

export async function signPrivateMediaToken(mediaId, secret, ttlMs = 10 * 60 * 1000) {
  return signHmacToken(
    {
      typ: 'private-media',
      mediaId,
      exp: Date.now() + ttlMs,
    },
    secret
  )
}

export async function verifyPrivateMediaToken(token, mediaId, secret) {
  const payload = await verifyHmacToken(token, secret)
  if (!payload || payload.typ !== 'private-media' || payload.mediaId !== mediaId) {
    return false
  }
  return true
}

/**
 * Validate binary file headers (magic bytes) so renamed malicious files are rejected.
 */
export function validateFileMagicBytes(bytes, declaredMime) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) {
    return { ok: false, reason: 'File is empty or truncated.' }
  }
  const mime = String(declaredMime || '').toLowerCase().trim()

  if (mime === 'application/pdf') {
    const header = new TextDecoder().decode(bytes.subarray(0, 8))
    if (!header.startsWith('%PDF-')) {
      return { ok: false, reason: 'File header is not a valid PDF (%PDF-).' }
    }
    return { ok: true }
  }

  if (mime === 'application/zip' || mime === 'application/x-zip-compressed') {
    const isPk =
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
    if (!isPk) {
      return { ok: false, reason: 'File header is not a valid ZIP archive.' }
    }
    return { ok: true }
  }

  if (mime === 'image/png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (bytes.length < 8 || !sig.every((b, idx) => bytes[idx] === b)) {
      return { ok: false, reason: 'Invalid PNG signature.' }
    }
    return { ok: true }
  }

  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      return { ok: false, reason: 'Invalid JPEG signature.' }
    }
    return { ok: true }
  }

  if (mime === 'image/webp') {
    const riff = new TextDecoder().decode(bytes.subarray(0, 4))
    const webp = new TextDecoder().decode(bytes.subarray(8, 12))
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      return { ok: false, reason: 'Invalid WebP signature.' }
    }
    return { ok: true }
  }

  if (mime === 'image/gif') {
    const hdr = new TextDecoder().decode(bytes.subarray(0, 6))
    if (hdr !== 'GIF87a' && hdr !== 'GIF89a') {
      return { ok: false, reason: 'Invalid GIF signature.' }
    }
    return { ok: true }
  }

  if (mime === 'image/svg+xml') {
    const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)))
    if (!/<svg[\s>]/i.test(text)) {
      return { ok: false, reason: 'Invalid SVG document.' }
    }
    if (/<script[\s>]|on\w+\s*=|javascript:/i.test(text)) {
      return { ok: false, reason: 'SVG contains disallowed active script content.' }
    }
    return { ok: true }
  }

  return { ok: true }
}

/**
 * Store a complete buffer in D1 media_files + media_chunks (used by ZIP extractor, receipt uploads, etc.).
 */
export async function storeMediaBufferInDb(
  db,
  {
    filename,
    mimeType,
    bytes,
    visibility = 'private',
    ownerScope = 'general',
    chunkSize = 256 * 1024,
    metadata = {},
  }
) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const magic = validateFileMagicBytes(arr, mimeType)
  if (!magic.ok) {
    throw new Error(magic.reason)
  }

  const id = crypto.randomUUID().replace(/-/g, '')
  const safeName =
    String(filename || 'upload')
      .split(/[/\\]/)
      .pop()
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 80) || 'upload'

  const hash = await sha256BytesHex(arr)
  const vis = VALID_MEDIA_VISIBILITY.has(visibility) ? visibility : 'private'
  const chunkCount = Math.max(1, Math.ceil(arr.byteLength / chunkSize))
  const now = new Date().toISOString()

  const stmts = [
    db
      .prepare(
        `INSERT INTO media_files (
          id, filename, mime_type, byte_size, chunk_count, chunk_size, status,
          visibility, sha256, owner_scope, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        safeName,
        mimeType,
        arr.byteLength,
        chunkCount,
        chunkSize,
        vis,
        hash,
        cleanSingleLine(ownerScope, 40) || 'general',
        JSON.stringify(metadata || {}),
        now
      ),
  ]

  for (let i = 0; i < chunkCount; i += 1) {
    const slice = arr.subarray(i * chunkSize, Math.min(arr.byteLength, (i + 1) * chunkSize))
    stmts.push(
      db
        .prepare(
          `INSERT INTO media_chunks (media_id, chunk_index, data) VALUES (?, ?, ?)`
        )
        .bind(id, i, new Uint8Array(slice))
    )
  }

  await db.batch(stmts)

  return {
    id,
    filename: safeName,
    mimeType,
    byteSize: arr.byteLength,
    sha256: hash,
    visibility: vis,
    ownerScope,
    url: `/media/${id}/${encodeURIComponent(safeName)}`,
    createdAt: now,
  }
}

export async function recordAuditLog(
  db,
  {
    session = null,
    request = null,
    secret = '',
    action,
    entityType,
    entityId = '',
    summary = '',
    metadata = {},
  }
) {
  if (!db) return
  try {
    const id = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()
    const ipHash = request ? await getClientIpHash(request, secret) : ''
    await db
      .prepare(
        `INSERT INTO audit_logs (
          id, actor_id, actor_role, action, entity_type, entity_id,
          summary, metadata_json, ip_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        session?.sub || 'system',
        session?.role || 'system',
        cleanSingleLine(action, 80),
        cleanSingleLine(entityType, 60),
        cleanSingleLine(entityId, 80),
        cleanSingleLine(summary, 280),
        JSON.stringify(metadata || {}),
        ipHash,
        now
      )
      .run()
  } catch {
    // Audit failure must never crash primary handler if schema is mid-init
  }
}

export async function ensureSecuritySchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS admin_users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'editor',
        permissions_json TEXT NOT NULL DEFAULT '[]',
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_admin_users_role_active ON admin_users (role, is_active)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL DEFAULT 'owner',
        actor_role TEXT NOT NULL DEFAULT 'owner',
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        ip_hash TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at DESC)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS email_deliveries (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL DEFAULT '',
        entity_id TEXT NOT NULL DEFAULT '',
        recipient_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        template_key TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'resend',
        provider_message_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'unconfigured',
        error_message TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_email_deliveries_entity ON email_deliveries (entity_type, entity_id, created_at DESC)'
    ),
  ])

  const { results: mediaCols } = await db.prepare('PRAGMA table_info(media_files)').all()
  const existingCols = new Set((mediaCols || []).map((c) => c.name))
  const mediaMigrations = [
    ['visibility', "TEXT NOT NULL DEFAULT 'public'"],
    ['sha256', "TEXT NOT NULL DEFAULT ''"],
    ['owner_scope', "TEXT NOT NULL DEFAULT 'general'"],
    ['metadata_json', "TEXT NOT NULL DEFAULT '{}'"],
  ]
  for (const [col, def] of mediaMigrations) {
    if (!existingCols.has(col)) {
      await db.prepare(`ALTER TABLE media_files ADD COLUMN ${col} ${def}`).run()
    }
  }
}

export async function authenticateAdminCredentials(db, env, { email = '', password = '' }) {
  const cleanEmail = cleanSingleLine(email, 160).toLowerCase()

  // Named admin_users table login when email is supplied
  if (cleanEmail && db) {
    const userRow = await db
      .prepare('SELECT * FROM admin_users WHERE LOWER(email) = ?')
      .bind(cleanEmail)
      .first()
    if (!userRow || !userRow.is_active) {
      return null
    }
    const ok = await verifyPasswordPbkdf2(password, userRow.password_hash)
    if (!ok) return null
    const now = new Date().toISOString()
    await db
      .prepare('UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .bind(now, now, userRow.id)
      .run()
    const roleDef = ADMIN_ROLES[userRow.role] || ADMIN_ROLES.editor
    const customPerms = parseJsonArraySafe(userRow.permissions_json)
    return {
      sub: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role in ADMIN_ROLES ? userRow.role : 'editor',
      permissions: customPerms.length > 0 ? customPerms : roleDef.permissions,
      ph: (await sha256Hex(userRow.password_hash)).slice(0, 16),
    }
  }

  // Root owner login via ADMIN_PASSWORD_HASH Cloudflare secret (preserves existing single-password UX)
  if (!cleanEmail && env?.ADMIN_PASSWORD_HASH?.trim()) {
    const valid = await verifyPasswordPbkdf2(password, env.ADMIN_PASSWORD_HASH)
    if (!valid) return null
    return {
      sub: 'owner',
      email: '',
      displayName: 'Portfolio Owner',
      role: 'owner',
      permissions: ['*'],
      ph: (await sha256Hex(env.ADMIN_PASSWORD_HASH.trim())).slice(0, 16),
    }
  }

  return null
}

export async function handleAdminSystemRoutes(
  request,
  env,
  url,
  session,
  { readPortfolioFromDb }
) {
  const path = url.pathname

  // Audit logs
  if (path === '/api/admin/audit-logs' && request.method === 'GET') {
    const denied = requirePermission(session, 'audit:read')
    if (denied) return denied

    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit')) || 80))
    const entityType = cleanSingleLine(url.searchParams.get('entityType'), 60)
    const rows = entityType
      ? await env.DB.prepare(
          'SELECT * FROM audit_logs WHERE entity_type = ? ORDER BY created_at DESC LIMIT ?'
        )
          .bind(entityType, limit)
          .all()
      : await env.DB.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
          .bind(limit)
          .all()

    return jsonResponse({
      logs: (rows?.results || []).map((r) => ({
        id: r.id,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        summary: r.summary,
        metadata: parseJsonObjectSafe(r.metadata_json),
        createdAt: r.created_at,
      })),
    })
  }

  // Admin Users & Roles (owner only)
  if (path === '/api/admin/users' && request.method === 'GET') {
    const denied = requirePermission(session, 'users:manage')
    if (denied) return denied

    const { results } = await env.DB.prepare(
      `SELECT id, email, display_name, role, permissions_json, is_active, last_login_at, created_at, updated_at
       FROM admin_users ORDER BY created_at DESC`
    ).all()

    return jsonResponse({
      roles: ADMIN_ROLES,
      users: (results || []).map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.display_name,
        role: u.role,
        permissions: parseJsonArraySafe(u.permissions_json),
        active: Boolean(u.is_active),
        lastLoginAt: u.last_login_at,
        createdAt: u.created_at,
        updatedAt: u.updated_at,
      })),
    })
  }

  if (path === '/api/admin/users' && request.method === 'POST') {
    const denied = requirePermission(session, 'users:manage')
    if (denied) return denied

    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const email = cleanSingleLine(body?.email, 160).toLowerCase()
    const displayName = cleanSingleLine(body?.displayName, 80)
    const role = body?.role in ADMIN_ROLES ? body.role : 'editor'
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!isValidEmail(email)) {
      return jsonResponse({ error: 'Valid email address is required.' }, 400)
    }
    if (displayName.length < 2) {
      return jsonResponse({ error: 'Display name must be at least 2 characters.' }, 400)
    }
    if (password.length < 10) {
      return jsonResponse({ error: 'Password must be at least 10 characters.' }, 400)
    }

    const existing = await env.DB.prepare(
      'SELECT id FROM admin_users WHERE LOWER(email) = ?'
    )
      .bind(email)
      .first()
    if (existing) {
      return jsonResponse({ error: 'An admin user with this email already exists.' }, 409)
    }

    const id = crypto.randomUUID().replace(/-/g, '')
    const passwordHash = await hashPasswordPbkdf2(password)
    const perms = Array.isArray(body?.permissions)
      ? body.permissions.map((p) => cleanSingleLine(p, 50)).filter(Boolean)
      : []
    const now = new Date().toISOString()

    await env.DB.prepare(
      `INSERT INTO admin_users (
        id, email, display_name, role, permissions_json, password_hash,
        is_active, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, '', ?, ?)`
    )
      .bind(id, email, displayName, role, JSON.stringify(perms), passwordHash, now, now)
      .run()

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'admin_user.create',
      entityType: 'admin_user',
      entityId: id,
      summary: `Created admin user ${email} (${role})`,
    })

    return jsonResponse(
      {
        ok: true,
        user: {
          id,
          email,
          displayName,
          role,
          permissions: perms,
          active: true,
          lastLoginAt: '',
          createdAt: now,
          updatedAt: now,
        },
      },
      201
    )
  }

  const userMatch = path.match(/^\/api\/admin\/users\/([a-zA-Z0-9-]+)$/)
  if (userMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'users:manage')
    if (denied) return denied
    const userId = userMatch[1]

    const existing = await env.DB.prepare('SELECT * FROM admin_users WHERE id = ?')
      .bind(userId)
      .first()
    if (!existing) {
      return jsonResponse({ error: 'Admin user not found.' }, 404)
    }

    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim()
        ? cleanSingleLine(body.displayName, 80)
        : existing.display_name
    const role = body?.role && body.role in ADMIN_ROLES ? body.role : existing.role
    const active =
      typeof body?.active === 'boolean' ? (body.active ? 1 : 0) : existing.is_active
    const perms = Array.isArray(body?.permissions)
      ? JSON.stringify(body.permissions.map((p) => cleanSingleLine(p, 50)).filter(Boolean))
      : existing.permissions_json
    let passwordHash = existing.password_hash
    if (typeof body?.password === 'string' && body.password.length > 0) {
      if (body.password.length < 10) {
        return jsonResponse({ error: 'Password must be at least 10 characters.' }, 400)
      }
      passwordHash = await hashPasswordPbkdf2(body.password)
    }

    const now = new Date().toISOString()
    await env.DB.prepare(
      `UPDATE admin_users
       SET display_name = ?, role = ?, permissions_json = ?, password_hash = ?,
           is_active = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(displayName, role, perms, passwordHash, active, now, userId)
      .run()

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'admin_user.update',
      entityType: 'admin_user',
      entityId: userId,
      summary: `Updated admin user ${existing.email} (${role}, active=${Boolean(active)})`,
    })

    return jsonResponse({
      ok: true,
      user: {
        id: userId,
        email: existing.email,
        displayName,
        role,
        permissions: parseJsonArraySafe(perms),
        active: Boolean(active),
        lastLoginAt: existing.last_login_at,
        createdAt: existing.created_at,
        updatedAt: now,
      },
    })
  }

  // System health, integrations readiness & full non-secret D1 export backup
  if (path === '/api/admin/system/status' && request.method === 'GET') {
    const denied = requirePermission(session, 'portfolio:read')
    if (denied) return denied

    const aiStatus = await getSanitizedAiStatusForAdmin(env)

    const payVaultRow = await env.DB.prepare('SELECT value FROM internal_config WHERE key = ?')
      .bind('payment_vault_v1')
      .first()
      .catch(() => null)
    const payVault = payVaultRow?.value ? parseJsonObjectSafe(payVaultRow.value, {}) : {}

    const paymentProviders = {
      paystack: Boolean(payVault.paystackSecretEnc || env?.PAYSTACK_SECRET_KEY?.trim()),
      stripe: Boolean(
        (payVault.stripeSecretEnc || env?.STRIPE_SECRET_KEY?.trim()) &&
          (payVault.stripeWebhookSecretEnc || env?.STRIPE_WEBHOOK_SECRET?.trim())
      ),
      flutterwave: Boolean(
        (payVault.flwSecretEnc || env?.FLW_SECRET_KEY?.trim()) &&
          (payVault.flwWebhookHashEnc || env?.FLW_WEBHOOK_HASH?.trim())
      ),
      paypal: Boolean(
        (payVault.paypalClientIdEnc || env?.PAYPAL_CLIENT_ID?.trim()) &&
          (payVault.paypalClientSecretEnc || env?.PAYPAL_CLIENT_SECRET?.trim())
      ),
      coinbase_commerce: Boolean(payVault.coinbaseApiKeyEnc || env?.COINBASE_COMMERCE_API_KEY?.trim()),
      nowpayments: Boolean(payVault.nowpaymentsApiKeyEnc || env?.NOWPAYMENTS_API_KEY?.trim()),
      manual: true,
    }

    const emailConfigured = Boolean(
      env?.RESEND_API_KEY?.trim() && (env?.INVITE_FROM_EMAIL?.trim() || env?.EMAIL_FROM?.trim())
    )

    const [
      credCount,
      serviceCount,
      orderCount,
      enquiryCount,
      resourceCount,
      mediaStats,
      emailStats,
    ] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM credentials WHERE deleted_at = ''").first().catch(() => ({ n: 0 })),
      env.DB.prepare("SELECT COUNT(*) AS n FROM services WHERE deleted_at = ''").first().catch(() => ({ n: 0 })),
      env.DB.prepare('SELECT COUNT(*) AS n FROM service_orders').first().catch(() => ({ n: 0 })),
      env.DB.prepare('SELECT COUNT(*) AS n FROM service_enquiries').first().catch(() => ({ n: 0 })),
      env.DB.prepare('SELECT COUNT(*) AS n FROM business_resources').first().catch(() => ({ n: 0 })),
      env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(byte_size), 0) AS bytes FROM media_files WHERE status = 'ready'").first().catch(() => ({ count: 0, bytes: 0 })),
      env.DB.prepare('SELECT status, COUNT(*) AS n FROM email_deliveries GROUP BY status').all().catch(() => ({ results: [] })),
    ])

    return jsonResponse({
      integrations: {
        database: { configured: Boolean(env.DB), provider: 'Cloudflare D1' },
        auth: {
          ownerSecretConfigured: Boolean(env?.ADMIN_PASSWORD_HASH?.trim()),
          customAdminPath: Boolean(env?.ADMIN_PATH?.trim()),
          turnstileConfigured: Boolean(env?.TURNSTILE_SITE_KEY?.trim() && env?.TURNSTILE_SECRET_KEY?.trim()),
        },
        ai: {
          configured: aiStatus.configured,
          provider: aiStatus.provider,
          model: aiStatus.model,
          preferredProvider: aiStatus.preferredProvider,
          geminiConfigured: aiStatus.geminiConfigured,
          geminiMasked: aiStatus.geminiMasked,
          geminiSource: aiStatus.geminiSource,
          openaiConfigured: aiStatus.openaiConfigured,
          openaiMasked: aiStatus.openaiMasked,
          openaiSource: aiStatus.openaiSource,
          requiredSecrets: aiStatus.configured ? [] : ['GEMINI_API_KEY (or OPENAI_API_KEY)'],
        },
        payments: {
          providers: paymentProviders,
          anyOnlineGatewayConfigured: Boolean(
            paymentProviders.paystack ||
              paymentProviders.stripe ||
              paymentProviders.flutterwave ||
              paymentProviders.paypal ||
              paymentProviders.coinbase_commerce ||
              paymentProviders.nowpayments
          ),
        },
        email: {
          configured: emailConfigured,
          provider: 'Resend',
          requiredSecrets: emailConfigured ? [] : ['RESEND_API_KEY', 'INVITE_FROM_EMAIL'],
          deliverySummary: emailStats?.results || [],
        },
      },
      counts: {
        credentials: Number(credCount?.n || 0),
        services: Number(serviceCount?.n || 0),
        orders: Number(orderCount?.n || 0),
        enquiries: Number(enquiryCount?.n || 0),
        resources: Number(resourceCount?.n || 0),
        mediaFiles: Number(mediaStats?.count || 0),
        mediaBytes: Number(mediaStats?.bytes || 0),
      },
    })
  }

  if (path === '/api/admin/system/backup' && request.method === 'GET') {
    const denied = requirePermission(session, 'portfolio:read')
    if (denied) return denied

    const [
      portfolio,
      credentials,
      services,
      categories,
      packages,
      addons,
      orders,
      enquiries,
      consultations,
      resources,
      allocations,
      experiences,
      reviews,
    ] = await Promise.all([
      readPortfolioFromDb(env),
      env.DB.prepare('SELECT * FROM credentials').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM services').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM service_categories').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM service_packages').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM service_addons').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM service_orders').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM service_enquiries').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM consultations').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM business_resources').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM resource_allocations').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM experiences').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, target_type, target_id, rating, reviewer_name, status, created_at FROM reviews').all().catch(() => ({ results: [] })),
    ])

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'system.backup_export',
      entityType: 'system',
      summary: 'Exported full portfolio & business database JSON backup',
    })

    return jsonResponse({
      exportedAt: new Date().toISOString(),
      schemaVersion: 2,
      portfolio: portfolio?.data || null,
      credentials: credentials?.results || [],
      serviceCategories: categories?.results || [],
      services: services?.results || [],
      servicePackages: packages?.results || [],
      serviceAddons: addons?.results || [],
      serviceOrders: orders?.results || [],
      serviceEnquiries: enquiries?.results || [],
      consultations: consultations?.results || [],
      businessResources: resources?.results || [],
      resourceAllocations: allocations?.results || [],
      experiences: experiences?.results || [],
      reviews: reviews?.results || [],
    })
  }

  return null
}
