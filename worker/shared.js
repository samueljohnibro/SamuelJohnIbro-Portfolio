/**
 * Shared Cloudflare Worker primitives: responses, crypto, sanitization, URL safety, and formatting.
 */

export function jsonResponse(body, status = 200, extraHeaders = {}) {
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

export function cleanSingleLine(value, maxLen = 200) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

export function cleanMultiline(value, maxLen = 5000) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen)
}

export function cleanStringList(items, maxItems = 40, maxLen = 200) {
  if (!Array.isArray(items)) return []
  const seen = new Set()
  const out = []
  for (const item of items) {
    const cleaned = cleanSingleLine(item, maxLen)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
    if (out.length >= maxItems) break
  }
  return out
}

export function parseJsonSafe(raw, fallback) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function parseJsonArraySafe(raw) {
  const parsed = parseJsonSafe(raw, [])
  return Array.isArray(parsed) ? parsed : []
}

export function parseJsonObjectSafe(raw) {
  const parsed = parseJsonSafe(raw, {})
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
}

export function base64UrlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlDecode(str) {
  const padded =
    str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function constantTimeEqual(aBytes, bBytes) {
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

export function constantTimeStringEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false
  }
  const encoder = new TextEncoder()
  return constantTimeEqual(encoder.encode(a), encoder.encode(b))
}

export async function sha256BytesHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', arr)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function sha256Hex(text) {
  return sha256BytesHex(new TextEncoder().encode(String(text ?? '')))
}

export function generateRandomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

export function generateReferenceCode(prefix = 'REF', len = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  let suffix = ''
  for (let i = 0; i < len; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length]
  }
  return `${prefix}-${suffix}`
}

export function assertSameOrigin(request) {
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

export async function getClientIpHash(request, secret) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  return sha256Hex(`${ip}:${secret || 'sji-rate-limit'}`)
}

export function slugify(raw = '', fallbackPrefix = 'item') {
  const slug = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
  return slug || `${fallbackPrefix}-${Date.now().toString(36)}`
}

export async function createUniqueTableSlug(
  db,
  tableName,
  seedText,
  excludeId = '',
  fallbackPrefix = 'item'
) {
  const base = slugify(seedText, fallbackPrefix)
  let candidate = base
  let attempt = 1
  while (attempt <= 50) {
    const row = await db
      .prepare(`SELECT id FROM ${tableName} WHERE slug = ? AND id != ?`)
      .bind(candidate, excludeId || '')
      .first()
    if (!row) return candidate
    attempt += 1
    candidate = `${base.slice(0, 62)}-${attempt}`
  }
  return `${base.slice(0, 56)}-${crypto.randomUUID().slice(0, 8)}`
}

export function isValidEmail(email = '') {
  const cleaned = cleanSingleLine(email, 160)
  return Boolean(cleaned && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned))
}

export function isValidIsoDate(raw = '') {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return true
  if (/^\d{4}$/.test(trimmed)) return true
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) return true
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(trimmed)) return true
  return false
}

export function normalizeCurrency(raw = 'USD') {
  const code = String(raw || 'USD').trim().toUpperCase().slice(0, 3)
  return /^[A-Z]{3}$/.test(code) ? code : 'USD'
}

export function toMinorUnits(amountMajor) {
  const num = Number(amountMajor)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.round(num * 100)
}

export function fromMinorUnits(amountMinor) {
  const num = Number(amountMinor || 0)
  return Number.isFinite(num) ? num / 100 : 0
}

export function formatMoney(amountMinor, currency = 'USD') {
  const cur = normalizeCurrency(currency)
  const major = fromMinorUnits(amountMinor)
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major)
  } catch {
    return `${cur} ${major.toFixed(2)}`
  }
}

export async function readJsonBody(request, maxBytes = 512 * 1024) {
  const raw = await request.text()
  if (raw.length > maxBytes) {
    return { ok: false, status: 413, error: 'Request payload exceeds size limit.' }
  }
  try {
    const data = JSON.parse(raw || '{}')
    return { ok: true, data }
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload.' }
  }
}
