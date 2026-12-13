/**
 * Relational Credentials Management, Secure Archive/ZIP Ingestion, Deduplication,
 * AI 3-Profile Workflow & Publishing Gate.
 */

import { inflateSync, unzipSync, unzlibSync } from 'fflate'
import { VALID_CREDENTIAL_SHAPES } from '../src/components/credentialMedia.js'
import {
  CREDENTIAL_TYPE_MAP,
  VALID_CREDENTIAL_PUBLICATION_STATUSES,
  VALID_CREDENTIAL_TYPES,
  VALID_DOCUMENT_VISIBILITIES,
  VALID_VERIFICATION_STATUSES,
  buildFlagshipCredentialDescription,
  getCredentialValueTierMeta,
  inferSmartCredentialMetadata,
  isBoilerplateCredentialDescription,
  isReadableExtractedText,
  sortCredentialsByValue,
} from '../src/data/credentialsMeta.js'
import { isSafeMediaOrLinkUrl } from '../src/data/defaultPortfolio.js'
import {
  generateCredentialAiProfiles,
  getSanitizedAiStatusForAdmin,
  saveStoredAiVaultConfig,
  testAiProviderConnection,
} from './ai.js'
import {
  recordAuditLog,
  requirePermission,
  storeMediaBufferInDb,
  validateFileMagicBytes,
} from './security.js'
import {
  cleanMultiline,
  cleanSingleLine,
  cleanStringList,
  createUniqueTableSlug,
  isValidIsoDate,
  jsonResponse,
  parseJsonArraySafe,
  parseJsonObjectSafe,
  readJsonBody,
  sha256BytesHex,
} from './shared.js'

const MAX_ZIP_ENTRIES = 120
const MAX_ZIP_ENTRY_BYTES = 25 * 1024 * 1024
const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 140 * 1024 * 1024

const IGNORED_SYSTEM_FILENAMES = new Set([
  'desktop.ini',
  'thumbs.db',
  'ehthumbs.db',
  'ehthumbs_vista.db',
  '.ds_store',
  'icon\r',
])

export function isIgnoredSystemArchiveEntry(entryPath = '') {
  const normalized = String(entryPath || '').replace(/\\/g, '/').trim()
  if (!normalized || normalized.endsWith('/')) return true
  const lower = normalized.toLowerCase()
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) return true
  const base = lower.split('/').pop() || ''
  if (!base || base.startsWith('._') || IGNORED_SYSTEM_FILENAMES.has(base)) {
    return true
  }
  return false
}

export function isSafeArchiveEntryPath(entryPath = '') {
  const raw = String(entryPath || '')
  if (!raw || raw.includes('\0')) return false
  const normalized = raw.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false
  const segments = normalized.split('/')
  if (segments.some((seg) => seg === '..')) return false
  return true
}

function extractTextStringsFromPdfContent(contentText = '') {
  const matches = []
  const literalRe = /\(([^()\\]{2,180})\)/g
  let m
  while ((m = literalRe.exec(contentText)) !== null && matches.length < 400) {
    const cleaned = m[1].replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim()
    if (
      cleaned.length >= 3 &&
      /[A-Za-z0-9]{2,}/.test(cleaned) &&
      !/[\\^~`{}[\]|<>]{2,}/.test(cleaned)
    ) {
      const printableRatio = (cleaned.match(/[A-Za-z0-9\s.,:;()/@\-']/g) || []).length / cleaned.length
      if (printableRatio >= 0.9) matches.push(cleaned)
    }
  }
  return matches
}

/**
 * PDF text extraction with FlateDecode stream decompression + strict printable-text filter
 * so raw compressed binary bytes never pollute extracted_text.
 */
export function extractBasicPdfText(pdfBytes) {
  try {
    const arr = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes)
    const raw = new TextDecoder('latin1').decode(
      arr.subarray(0, Math.min(arr.length, 4 * 1024 * 1024))
    )
    const collected = []

    // 1. Decompress FlateDecode content streams when present
    const streamRe = /stream(?:\r\n|\n|\r)/g
    let sm
    let streamCount = 0
    while ((sm = streamRe.exec(raw)) !== null && streamCount < 60) {
      streamCount += 1
      const start = sm.index + sm[0].length
      const end = raw.indexOf('endstream', start)
      if (end <= start) break
      const headerSlice = raw.slice(Math.max(0, sm.index - 220), sm.index)
      let slice = arr.subarray(start, end)
      while (slice.length > 0 && (slice[slice.length - 1] === 10 || slice[slice.length - 1] === 13)) {
        slice = slice.subarray(0, slice.length - 1)
      }
      if (slice.length === 0 || slice.length > 2 * 1024 * 1024) continue

      let textChunk = ''
      if (/\/FlateDecode/i.test(headerSlice)) {
        try {
          const decompressed = slice[0] === 0x78 ? unzlibSync(slice) : inflateSync(slice)
          textChunk = new TextDecoder('latin1').decode(decompressed)
        } catch {
          textChunk = ''
        }
      } else {
        textChunk = raw.slice(start, end)
      }

      if (textChunk && /\bBT\b/.test(textChunk)) {
        collected.push(...extractTextStringsFromPdfContent(textChunk))
      }
    }

    // 2. Fallback: uncompressed BT...ET outside streams
    if (collected.length === 0) {
      const btBlocks = raw.match(/\bBT\b[\s\S]{4,4000}?\bET\b/g) || []
      for (const block of btBlocks.slice(0, 40)) {
        collected.push(...extractTextStringsFromPdfContent(block))
      }
    }

    const joined = [...new Set(collected)].join('\n').slice(0, 25000).trim()
    const pageMatches = raw.match(/\/Type\s*\/Page\b/g)
    return {
      text: isReadableExtractedText(joined) ? joined : '',
      pageCount: pageMatches ? pageMatches.length : 1,
    }
  } catch {
    return { text: '', pageCount: 0 }
  }
}

export async function inspectZipBuffer(zipBytes) {
  const arr = zipBytes instanceof Uint8Array ? zipBytes : new Uint8Array(zipBytes)
  const magic = validateFileMagicBytes(arr, 'application/zip')
  if (!magic.ok) {
    throw new Error(magic.reason)
  }

  let unzipped
  try {
    unzipped = unzipSync(arr)
  } catch {
    throw new Error('Could not parse ZIP archive (corrupted or unsupported compression).')
  }

  const entries = Object.entries(unzipped || {})
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP contains too many entries (${entries.length} > ${MAX_ZIP_ENTRIES}).`)
  }

  let totalUncompressed = 0
  const accepted = []
  const ignoredSystem = []
  const rejected = []

  for (const [entryPath, data] of entries) {
    if (!isSafeArchiveEntryPath(entryPath)) {
      rejected.push({
        filename: entryPath,
        reason: 'Unsafe path traversal or absolute path blocked.',
      })
      continue
    }

    if (entryPath.endsWith('/')) continue

    if (isIgnoredSystemArchiveEntry(entryPath)) {
      ignoredSystem.push({
        filename: entryPath.split(/[/\\]/).pop() || entryPath,
        path: entryPath,
        reason: 'OS metadata/system file ignored',
      })
      continue
    }

    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
    totalUncompressed += bytes.byteLength
    if (totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP uncompressed size exceeds 140 MB safety cap.')
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ZIP_ENTRY_BYTES) {
      rejected.push({
        filename: entryPath,
        reason: 'Entry is empty or exceeds 25 MB per-file limit.',
      })
      continue
    }

    const baseName = entryPath.split(/[/\\]/).pop() || entryPath
    const isPdfExt = /\.pdf$/i.test(baseName)
    if (!isPdfExt) {
      rejected.push({
        filename: baseName,
        reason: 'Unsupported file type (expected .pdf).',
      })
      continue
    }

    const pdfCheck = validateFileMagicBytes(bytes, 'application/pdf')
    if (!pdfCheck.ok) {
      rejected.push({
        filename: baseName,
        reason: pdfCheck.reason,
      })
      continue
    }

    const sha256 = await sha256BytesHex(bytes)
    accepted.push({
      filename: baseName,
      path: entryPath,
      byteSize: bytes.byteLength,
      sha256,
      bytes,
    })
  }

  return { accepted, ignoredSystem, rejected }
}

export async function ensureCredentialsSchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS credential_import_batches (
        id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL DEFAULT 'single',
        source_filename TEXT NOT NULL DEFAULT '',
        total_files INTEGER NOT NULL DEFAULT 0,
        accepted_files INTEGER NOT NULL DEFAULT 0,
        duplicate_files INTEGER NOT NULL DEFAULT 0,
        ignored_files INTEGER NOT NULL DEFAULT 0,
        failed_files INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        summary_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS credential_documents (
        id TEXT PRIMARY KEY,
        media_id TEXT NOT NULL DEFAULT '',
        original_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL DEFAULT '',
        page_count INTEGER NOT NULL DEFAULT 0,
        extracted_text TEXT NOT NULL DEFAULT '',
        extraction_method TEXT NOT NULL DEFAULT 'none',
        extraction_status TEXT NOT NULL DEFAULT 'pending',
        extraction_error TEXT NOT NULL DEFAULT '',
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_of_document_id TEXT NOT NULL DEFAULT '',
        duplicate_reason TEXT NOT NULL DEFAULT 'none',
        batch_id TEXT NOT NULL DEFAULT '',
        original_byte_size INTEGER NOT NULL DEFAULT 0,
        original_sha256 TEXT NOT NULL DEFAULT '',
        preview_image_url TEXT NOT NULL DEFAULT '',
        thumbnail_url TEXT NOT NULL DEFAULT '',
        is_compressed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_cred_docs_sha256 ON credential_documents (sha256)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_cred_docs_batch ON credential_documents (batch_id, created_at DESC)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        official_title TEXT NOT NULL,
        public_title TEXT NOT NULL DEFAULT '',
        issuing_organization TEXT NOT NULL DEFAULT '',
        issuer_url TEXT NOT NULL DEFAULT '',
        credential_type TEXT NOT NULL DEFAULT 'course_completion',
        category TEXT NOT NULL DEFAULT '',
        subject_area TEXT NOT NULL DEFAULT '',
        programme_name TEXT NOT NULL DEFAULT '',
        issue_date TEXT NOT NULL DEFAULT '',
        completion_date TEXT NOT NULL DEFAULT '',
        expiry_date TEXT NOT NULL DEFAULT '',
        date_precision TEXT NOT NULL DEFAULT 'unknown',
        certificate_number TEXT NOT NULL DEFAULT '',
        credential_id TEXT NOT NULL DEFAULT '',
        verification_url TEXT NOT NULL DEFAULT '',
        verification_status TEXT NOT NULL DEFAULT 'unverified',
        verification_notes TEXT NOT NULL DEFAULT '',
        short_description TEXT NOT NULL DEFAULT '',
        full_description TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        learning_outcomes_json TEXT NOT NULL DEFAULT '[]',
        skills_json TEXT NOT NULL DEFAULT '[]',
        technologies_json TEXT NOT NULL DEFAULT '[]',
        professional_relevance TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        related_project_ids_json TEXT NOT NULL DEFAULT '[]',
        document_id TEXT NOT NULL DEFAULT '',
        preview_image_url TEXT NOT NULL DEFAULT '',
        thumbnail_url TEXT NOT NULL DEFAULT '',
        document_visibility TEXT NOT NULL DEFAULT 'private',
        selected_profile TEXT NOT NULL DEFAULT 'manual',
        publication_status TEXT NOT NULL DEFAULT 'draft',
        is_visible INTEGER NOT NULL DEFAULT 1,
        is_featured INTEGER NOT NULL DEFAULT 0,
        display_order INTEGER NOT NULL DEFAULT 0,
        seo_title TEXT NOT NULL DEFAULT '',
        seo_description TEXT NOT NULL DEFAULT '',
        social_description TEXT NOT NULL DEFAULT '',
        legacy_shape TEXT NOT NULL DEFAULT 'auto',
        legacy_attach_label TEXT NOT NULL DEFAULT '',
        deleted_at TEXT NOT NULL DEFAULT '',
        published_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_credentials_pub_vis_del ON credentials (publication_status, is_visible, deleted_at, display_order)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_credentials_type_cat ON credentials (credential_type, category)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS credential_ai_profiles (
        id TEXT PRIMARY KEY,
        credential_id TEXT NOT NULL,
        profile_key TEXT NOT NULL,
        profile_json TEXT NOT NULL DEFAULT '{}',
        provider TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        prompt_version TEXT NOT NULL DEFAULT 'v1',
        token_usage_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        error_message TEXT NOT NULL DEFAULT '',
        generated_at TEXT NOT NULL,
        UNIQUE (credential_id, profile_key)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS credential_revisions (
        id TEXT PRIMARY KEY,
        credential_id TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '',
        actor_id TEXT NOT NULL DEFAULT 'owner',
        created_at TEXT NOT NULL
      )`
    ),
  ])

  const { results: docCols } = await db
    .prepare('PRAGMA table_info(credential_documents)')
    .all()
    .catch(() => ({ results: [] }))
  const existingDocCols = new Set((docCols || []).map((c) => c.name))
  const docMigrations = [
    ['original_byte_size', 'INTEGER NOT NULL DEFAULT 0'],
    ['original_sha256', "TEXT NOT NULL DEFAULT ''"],
    ['preview_image_url', "TEXT NOT NULL DEFAULT ''"],
    ['thumbnail_url', "TEXT NOT NULL DEFAULT ''"],
    ['is_compressed', 'INTEGER NOT NULL DEFAULT 0'],
  ]
  for (const [col, def] of docMigrations) {
    if (!existingDocCols.has(col)) {
      await db.prepare(`ALTER TABLE credential_documents ADD COLUMN ${col} ${def}`).run()
    }
  }
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cred_docs_orig_sha256 ON credential_documents (original_sha256)')
    .run()
    .catch(() => {})
}

function inferLegacyCredentialType(label = '') {
  const upper = String(label || '').toUpperCase()
  if (upper.includes('DEGREE')) return 'degree'
  if (upper.includes('CERT')) return 'professional_certification'
  if (upper.includes('TRAIN')) return 'training_certificate'
  if (upper.includes('PROF') || upper.includes('MEMBER')) return 'membership'
  return 'other'
}

export async function seedLegacyCredentialsIfEmpty(db, legacyCredentials = []) {
  if (!db || !Array.isArray(legacyCredentials) || legacyCredentials.length === 0) return
  const flag = await db
    .prepare("SELECT value FROM internal_config WHERE key = 'credentials_legacy_seeded'")
    .first()
    .catch(() => null)
  if (flag?.value === '1') return

  const countRow = await db
    .prepare('SELECT COUNT(*) AS n FROM credentials')
    .first()
    .catch(() => ({ n: 0 }))
  if (Number(countRow?.n || 0) > 0) {
    await db
      .prepare(
        "INSERT OR IGNORE INTO internal_config (key, value, updated_at) VALUES ('credentials_legacy_seeded', '1', ?)"
      )
      .bind(new Date().toISOString())
      .run()
    return
  }

  const now = new Date().toISOString()
  const stmts = []
  for (let i = 0; i < legacyCredentials.length; i += 1) {
    const c = legacyCredentials[i]
    if (!c || !c.title) continue
    const id = cleanSingleLine(c.id, 64) || crypto.randomUUID().replace(/-/g, '')
    const slug = await createUniqueTableSlug(db, 'credentials', c.title, '', 'cred')
    const type = inferLegacyCredentialType(c.label)
    const attach = c.attachment && typeof c.attachment === 'object' ? c.attachment : null
    const previewUrl = attach?.type !== 'pdf' && attach?.src ? cleanSingleLine(attach.src, 300) : ''
    const isVisible = c.visible !== false ? 1 : 0

    stmts.push(
      db
        .prepare(
          `INSERT INTO credentials (
            id, slug, official_title, public_title, issuing_organization,
            credential_type, category, short_description, full_description,
            preview_image_url, document_visibility, selected_profile,
            publication_status, is_visible, is_featured, display_order,
            legacy_shape, legacy_attach_label, published_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'published', ?, 1, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          slug,
          cleanSingleLine(c.title, 200),
          cleanSingleLine(c.title, 200),
          cleanSingleLine(c.institution, 160),
          type,
          cleanSingleLine(c.label, 80) || CREDENTIAL_TYPE_MAP[type].badgeLabel,
          cleanMultiline(c.description, 1200),
          cleanMultiline(c.description, 3000),
          previewUrl,
          attach?.src ? 'public_download' : 'private',
          isVisible,
          i,
          cleanSingleLine(attach?.shape || 'auto', 30),
          cleanSingleLine(attach?.label || '', 80),
          now,
          now,
          now
        )
    )
  }

  stmts.push(
    db
      .prepare(
        "INSERT OR IGNORE INTO internal_config (key, value, updated_at) VALUES ('credentials_legacy_seeded', '1', ?)"
      )
      .bind(now)
  )

  if (stmts.length > 0) {
    await db.batch(stmts)
  }
}

function extractInternalMediaId(rawUrl = '') {
  const match = String(rawUrl || '')
    .trim()
    .match(/^\/media\/([a-zA-Z0-9-]+)(?:\/|$)/i)
  return match?.[1] || ''
}

function parseDataImagePayload(rawDataUrl = '', fallbackBaseName = 'preview') {
  const raw = String(rawDataUrl || '').trim()
  if (!raw) return null

  const dataUrlMatch = raw.match(/^data:(image\/(?:webp|png|jpeg|jpg));base64,(.+)$/i)
  let mimeType = 'image/png'
  let b64 = raw
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataUrlMatch[1].toLowerCase()
    b64 = dataUrlMatch[2]
  } else if (raw.startsWith('data:')) {
    return null
  }

  let bytes
  try {
    const bin = atob(b64)
    bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  } catch {
    return null
  }
  if (bytes.byteLength === 0) return null

  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/jpeg' ? 'jpg' : 'png'
  const cleanBase =
    String(fallbackBaseName || 'preview')
      .replace(/\.[a-z0-9]{1,6}$/i, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'preview'

  return {
    mimeType,
    ext,
    bytes,
    filename: `${cleanBase}.${ext}`,
  }
}

async function storeDataImagePayload(
  db,
  rawDataUrl,
  { baseName = 'preview', visibility = 'private', ownerScope = 'credential', metadata = {} } = {}
) {
  const parsed = parseDataImagePayload(rawDataUrl, baseName)
  if (!parsed) return null
  return storeMediaBufferInDb(db, {
    filename: parsed.filename,
    mimeType: parsed.mimeType,
    bytes: parsed.bytes,
    visibility,
    ownerScope,
    metadata,
  })
}

async function deleteMediaIfUnused(
  db,
  mediaId,
  { purgeMediaEdgeCache, origin = '', env = null, ctx = null } = {}
) {
  const cleanId = String(mediaId || '').trim()
  if (!db || !cleanId) return false
  const likePattern = `/media/${cleanId}/%`
  const [docRef, credRef] = await Promise.all([
    db
      .prepare(
        `SELECT id FROM credential_documents
         WHERE media_id = ? OR preview_image_url LIKE ? OR thumbnail_url LIKE ?
         LIMIT 1`
      )
      .bind(cleanId, likePattern, likePattern)
      .first()
      .catch(() => null),
    db
      .prepare(
        `SELECT id FROM credentials
         WHERE preview_image_url LIKE ? OR thumbnail_url LIKE ?
         LIMIT 1`
      )
      .bind(likePattern, likePattern)
      .first()
      .catch(() => null),
  ])
  if (docRef || credRef) return false

  await db.prepare('DELETE FROM media_chunks WHERE media_id = ?').bind(cleanId).run().catch(() => {})
  await db.prepare('DELETE FROM media_files WHERE id = ?').bind(cleanId).run().catch(() => {})
  purgeMediaEdgeCache?.(origin, cleanId, env, ctx)
  return true
}

async function ensurePublicPreviewImageIfPublished(
  db,
  {
    previewImageUrl = '',
    thumbnailUrl = '',
    docPreviewImageUrl = '',
    docThumbnailUrl = '',
    docMediaId = '',
    docVisibility = 'private',
    publicationStatus = 'draft',
    privateDocMediaId = '',
    purgeMediaEdgeCache = null,
    origin = '',
    env = null,
    ctx = null,
  } = {}
) {
  if (!db) return

  const resolvedDocMediaId = docMediaId || privateDocMediaId || ''
  const isPublished = publicationStatus === 'published'

  if (isPublished) {
    for (const imgUrl of [previewImageUrl, thumbnailUrl]) {
      const mediaId = extractInternalMediaId(imgUrl)
      if (!mediaId || (resolvedDocMediaId && mediaId === resolvedDocMediaId)) continue
      await db
        .prepare("UPDATE media_files SET visibility = 'public' WHERE id = ? AND mime_type LIKE 'image/%'")
        .bind(mediaId)
        .run()
        .catch(() => {})
    }
  }

  const docIsPublic = isPublished && docVisibility !== 'private'
  const docMediaIds = [
    resolvedDocMediaId,
    extractInternalMediaId(docPreviewImageUrl),
    extractInternalMediaId(docThumbnailUrl),
  ].filter(Boolean)

  if (docMediaIds.length > 0) {
    const targetVis = docIsPublic ? 'public' : 'private'
    for (const id of [...new Set(docMediaIds)]) {
      await db
        .prepare('UPDATE media_files SET visibility = ? WHERE id = ?')
        .bind(targetVis, id)
        .run()
        .catch(() => {})
    }
    if (!docIsPublic && purgeMediaEdgeCache) {
      purgeMediaEdgeCache(origin, docMediaIds, env, ctx)
    }
  }
}

/**
 * Idempotently backfill missing preview_image_url & attachment shapes from
 * portfolio_state.credentials (e.g. cred-aws's AWS Cloud Practitioner badge)
 * into the relational credentials table.
 */
export async function syncLegacyCredentialAttachments(db) {
  if (!db) return false
  const syncedFlag = await db
    .prepare("SELECT value FROM internal_config WHERE key = 'credentials_legacy_media_synced_v1'")
    .first()
    .catch(() => null)
  if (syncedFlag?.value === '1') return false

  const stateRow = await db
    .prepare('SELECT data_json FROM portfolio_state WHERE id = 1')
    .first()
    .catch(() => null)
  const parsedState = parseJsonObjectSafe(stateRow?.data_json)
  const legacyCreds = Array.isArray(parsedState?.credentials)
    ? parsedState.credentials
    : []

  const now = new Date().toISOString()
  for (const legacy of legacyCreds) {
    const attach = legacy?.attachment
    if (!attach || typeof attach !== 'object' || !attach.src || attach.type === 'pdf') {
      continue
    }
    const cleanSrc = cleanSingleLine(attach.src, 300)
    if (!cleanSrc || !isSafeMediaOrLinkUrl(cleanSrc, false)) continue

    const cleanId = cleanSingleLine(legacy.id, 64)
    const cleanTitle = cleanSingleLine(legacy.title, 200)
    if (!cleanId && !cleanTitle) continue

    const row = await db
      .prepare(
        `SELECT id, preview_image_url, publication_status, document_id
         FROM credentials
         WHERE deleted_at = ''
           AND (LOWER(id) = LOWER(?) OR LOWER(official_title) = LOWER(?))
         LIMIT 1`
      )
      .bind(cleanId || '__none__', cleanTitle || '__none__')
      .first()
      .catch(() => null)

    if (!row || row.preview_image_url) continue

    const shape = VALID_CREDENTIAL_SHAPES.has(attach.shape) ? attach.shape : 'auto'
    const label = cleanSingleLine(attach.label || 'View Certificate', 80)

    await db
      .prepare(
        `UPDATE credentials
         SET preview_image_url = ?,
             legacy_shape = ?,
             legacy_attach_label = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(cleanSrc, shape, label, now, row.id)
      .run()

    if (row.publication_status === 'published') {
      await ensurePublicPreviewImageIfPublished(db, {
        previewImageUrl: cleanSrc,
        publicationStatus: 'published',
      })
    }
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('credentials_legacy_media_synced_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return true
}

/**
 * Promote any published credential's uploaded certificate PDF from 'private' to
 * 'public_preview' so published certificates render cleanly on the public site,
 * while strictly keeping unpublished draft/archived PDFs private (403).
 */
export async function syncPublishedCredentialDocumentsPublic(db) {
  if (!db) return false
  const syncedFlag = await db
    .prepare("SELECT value FROM internal_config WHERE key = 'credentials_published_docs_public_v1'")
    .first()
    .catch(() => null)
  if (syncedFlag?.value === '1') return false

  const { results: rows } = await db
    .prepare(
      `SELECT c.id AS cred_id, d.media_id AS media_id,
              d.preview_image_url AS doc_preview_url, d.thumbnail_url AS doc_thumb_url
       FROM credentials c
       INNER JOIN credential_documents d ON d.id = c.document_id
       WHERE c.publication_status = 'published'
         AND c.deleted_at = ''
         AND c.document_visibility = 'private'
         AND d.media_id != ''`
    )
    .all()
    .catch(() => ({ results: [] }))

  const now = new Date().toISOString()
  for (const row of rows || []) {
    await db
      .prepare(
        `UPDATE credentials
         SET document_visibility = 'public_preview', updated_at = ?
         WHERE id = ?`
      )
      .bind(now, row.cred_id)
      .run()
    const mediaIdsToPublish = [
      row.media_id,
      extractInternalMediaId(row.doc_preview_url),
      extractInternalMediaId(row.doc_thumb_url),
    ].filter(Boolean)
    for (const id of [...new Set(mediaIdsToPublish)]) {
      await db
        .prepare("UPDATE media_files SET visibility = 'public' WHERE id = ?")
        .bind(id)
        .run()
    }
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('credentials_published_docs_public_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return (rows || []).length > 0
}

/**
 * Upgrade any credentials that still carry empty or robotic boilerplate stubs
 * ("<Title> issued by <Issuer>.") to flagship portfolio descriptions matching
 * the early cards, while strictly preserving any custom/AI descriptions.
 */
export async function upgradeBoilerplateCredentialDescriptions(db) {
  if (!db) return false
  const upgradedFlag = await db
    .prepare("SELECT value FROM internal_config WHERE key = 'credentials_boilerplate_desc_upgrade_v1'")
    .first()
    .catch(() => null)
  if (upgradedFlag?.value === '1') return false

  const { results: rows } = await db
    .prepare(
      `SELECT id, official_title, public_title, credential_type, category, skills_json,
              short_description, full_description
       FROM credentials
       WHERE deleted_at = ''`
    )
    .all()
    .catch(() => ({ results: [] }))

  const now = new Date().toISOString()
  let changed = 0
  for (const row of rows || []) {
    if (!isBoilerplateCredentialDescription(row.short_description)) {
      continue
    }
    const nextDesc = buildFlagshipCredentialDescription({
      title: row.public_title || row.official_title,
      credentialType: row.credential_type,
      category: row.category,
      skills: parseJsonArraySafe(row.skills_json),
    })
    if (!nextDesc) continue

    const updateFull =
      !row.full_description || isBoilerplateCredentialDescription(row.full_description)
    await db
      .prepare(
        `UPDATE credentials
         SET short_description = ?,
             full_description = CASE WHEN ? THEN ? ELSE full_description END,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(nextDesc, updateFull ? 1 : 0, nextDesc, now, row.id)
      .run()
    changed += 1
  }

  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('credentials_boilerplate_desc_upgrade_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(now)
    .run()

  return changed > 0
}

function serializeCredential(
  row,
  doc = null,
  aiProfiles = [],
  { admin = false, aiValueScore = null } = {}
) {
  const typeMeta = CREDENTIAL_TYPE_MAP[row.credential_type] || CREDENTIAL_TYPE_MAP.other
  const docVisibility = VALID_DOCUMENT_VISIBILITIES.has(row.document_visibility)
    ? row.document_visibility
    : 'private'

  const publicDocUrl =
    doc?.media_id && docVisibility !== 'private'
      ? `/media/${doc.media_id}/${encodeURIComponent(doc.original_filename)}`
      : ''
  const publicDocPreviewUrl =
    doc?.preview_image_url && docVisibility !== 'private'
      ? doc.preview_image_url
      : ''
  const publicDocThumbnailUrl =
    doc?.thumbnail_url && docVisibility !== 'private'
      ? doc.thumbnail_url
      : ''

  let resolvedAiValueScore = null
  if (
    aiValueScore !== null &&
    aiValueScore !== undefined &&
    Number.isFinite(Number(aiValueScore)) &&
    Number(aiValueScore) >= 1 &&
    Number(aiValueScore) <= 100
  ) {
    resolvedAiValueScore = Math.round(Number(aiValueScore))
  } else if (Array.isArray(aiProfiles) && aiProfiles.length > 0) {
    const profB = aiProfiles.find((p) => p?.profile_key === 'B')
    const rawScore = profB ? parseJsonObjectSafe(profB.profile_json)?.credentialValueScore : null
    if (
      rawScore !== null &&
      rawScore !== undefined &&
      Number.isFinite(Number(rawScore)) &&
      Number(rawScore) >= 1 &&
      Number(rawScore) <= 100
    ) {
      resolvedAiValueScore = Math.round(Number(rawScore))
    }
  }

  const base = {
    id: row.id,
    slug: row.slug,
    label: typeMeta.badgeLabel,
    title: row.public_title || row.official_title,
    officialTitle: row.official_title,
    publicTitle: row.public_title || row.official_title,
    institution: row.issuing_organization,
    issuingOrganization: row.issuing_organization,
    issuerUrl: row.issuer_url || '',
    credentialType: row.credential_type,
    credentialTypeLabel: typeMeta.label,
    category: row.category || '',
    subjectArea: row.subject_area || '',
    programmeName: row.programme_name || '',
    issueDate: row.issue_date || '',
    completionDate: row.completion_date || '',
    expiryDate: row.expiry_date || '',
    datePrecision: row.date_precision || 'unknown',
    certificateNumber: row.certificate_number || '',
    credentialId: row.credential_id || '',
    verificationUrl: row.verification_url || '',
    verificationStatus: row.verification_status || 'unverified',
    verificationNotes: row.verification_notes || '',
    description: row.short_description || row.summary || '',
    shortDescription: row.short_description || '',
    fullDescription: row.full_description || '',
    summary: row.summary || '',
    learningOutcomes: parseJsonArraySafe(row.learning_outcomes_json),
    skills: parseJsonArraySafe(row.skills_json),
    technologies: parseJsonArraySafe(row.technologies_json),
    professionalRelevance: row.professional_relevance || '',
    tags: parseJsonArraySafe(row.tags_json),
    relatedProjectIds: parseJsonArraySafe(row.related_project_ids_json),
    previewImageUrl: row.preview_image_url || '',
    thumbnailUrl: row.thumbnail_url || '',
    documentPreviewUrl: publicDocPreviewUrl,
    documentThumbnailUrl: publicDocThumbnailUrl,
    legacyShape: VALID_CREDENTIAL_SHAPES.has(row.legacy_shape) ? row.legacy_shape : 'auto',
    documentVisibility: docVisibility,
    hasDocument: Boolean(doc?.media_id),
    publicDocumentUrl: publicDocUrl,
    publicDocumentAllowDownload: docVisibility === 'public_download',
    attachment:
      row.preview_image_url
        ? {
            src: row.preview_image_url,
            thumbnailSrc: row.thumbnail_url || '',
            type: 'image',
            shape: row.legacy_shape || 'auto',
            label: row.legacy_attach_label || 'View Certificate',
          }
        : publicDocUrl
          ? {
              src: publicDocUrl,
              previewSrc: publicDocPreviewUrl || '',
              thumbnailSrc: publicDocThumbnailUrl || '',
              type: 'pdf',
              shape: 'auto',
              label:
                docVisibility === 'public_download'
                  ? row.legacy_attach_label || 'View / Download Certificate (PDF)'
                  : 'Preview Certificate (PDF)',
              allowDownload: docVisibility === 'public_download',
            }
          : null,
    featured: Boolean(row.is_featured),
    displayOrder: Number(row.display_order || 0),
    aiValueScore: resolvedAiValueScore,
    seoTitle: row.seo_title || '',
    seoDescription: row.seo_description || '',
    socialDescription: row.social_description || '',
    publishedAt: row.published_at || '',
    updatedAt: row.updated_at || '',
  }

  const tierMeta = getCredentialValueTierMeta(base)
  base.valueScore = tierMeta.score
  base.valueTierLabel = tierMeta.tierLabel

  if (!admin) {
    return base
  }

  return {
    ...base,
    documentId: row.document_id || '',
    selectedProfile: row.selected_profile || 'manual',
    publicationStatus: row.publication_status || 'draft',
    visible: Boolean(row.is_visible),
    deletedAt: row.deleted_at || '',
    createdAt: row.created_at || '',
    document: doc
      ? {
          id: doc.id,
          mediaId: doc.media_id,
          originalFilename: doc.original_filename,
          mimeType: doc.mime_type,
          byteSize: Number(doc.byte_size || 0),
          originalByteSize: Number(doc.original_byte_size || doc.byte_size || 0),
          sha256: doc.sha256,
          originalSha256: doc.original_sha256 || doc.sha256 || '',
          previewImageUrl: doc.preview_image_url || '',
          thumbnailUrl: doc.thumbnail_url || '',
          isCompressed: Boolean(doc.is_compressed),
          needsOptimization: Boolean(
            !doc.preview_image_url ||
              !doc.thumbnail_url ||
              (!doc.is_compressed && Number(doc.byte_size || 0) > 65 * 1024)
          ),
          pageCount: Number(doc.page_count || 0),
          extractedText: doc.extracted_text || '',
          extractionMethod: doc.extraction_method || 'none',
          extractionStatus: doc.extraction_status || 'pending',
          extractionError: doc.extraction_error || '',
          isDuplicate: Boolean(doc.is_duplicate),
          duplicateOfDocumentId: doc.duplicate_of_document_id || '',
          duplicateReason: doc.duplicate_reason || 'none',
          batchId: doc.batch_id || '',
          adminPreviewUrl: doc.id
            ? `/api/admin/credentials/documents/${doc.id}/preview`
            : '',
          createdAt: doc.created_at,
        }
      : null,
    aiProfiles: aiProfiles.reduce((acc, p) => {
      acc[p.profile_key] = {
        id: p.id,
        profileKey: p.profile_key,
        data: parseJsonObjectSafe(p.profile_json),
        provider: p.provider,
        model: p.model,
        status: p.status,
        errorMessage: p.error_message,
        generatedAt: p.generated_at,
      }
      return acc
    }, {}),
  }
}

async function readProfileBAiValueScoreMap(db) {
  const scoreMap = new Map()
  if (!db) return scoreMap
  const { results } = await db
    .prepare("SELECT credential_id, profile_json FROM credential_ai_profiles WHERE profile_key = 'B'")
    .all()
    .catch(() => ({ results: [] }))

  for (const row of results || []) {
    const rawScore = parseJsonObjectSafe(row?.profile_json)?.credentialValueScore
    if (
      rawScore !== null &&
      rawScore !== undefined &&
      Number.isFinite(Number(rawScore)) &&
      Number(rawScore) >= 1 &&
      Number(rawScore) <= 100
    ) {
      scoreMap.set(row.credential_id, Math.round(Number(rawScore)))
    }
  }
  return scoreMap
}

/**
 * Automatically recomputes and persists sequential value-ranked `display_order`
 * (`0, 1, 2, ...`) in D1 for all active credentials (including future drafts and
 * newly published records) so the database order matches value order at all times.
 */
export async function recomputeCredentialSmartOrder(db) {
  if (!db) return { updatedCount: 0, totalActive: 0, orderedIds: [] }
  await ensureCredentialsSchema(db)

  const [{ results: rows }, aiScoreMap] = await Promise.all([
    db.prepare('SELECT * FROM credentials').all().catch(() => ({ results: [] })),
    readProfileBAiValueScoreMap(db),
  ])

  const serialized = (rows || []).map((row) =>
    serializeCredential(row, null, [], {
      admin: true,
      aiValueScore: aiScoreMap.get(row.id) ?? null,
    })
  )
  const activeSorted = sortCredentialsByValue(serialized.filter((c) => !c.deletedAt))
  const deletedSorted = sortCredentialsByValue(serialized.filter((c) => c.deletedAt))
  const combined = [...activeSorted, ...deletedSorted]

  let updatedCount = 0
  for (let i = 0; i < combined.length; i += 1) {
    const item = combined[i]
    if (Number(item.displayOrder) !== i) {
      await db
        .prepare('UPDATE credentials SET display_order = ? WHERE id = ?')
        .bind(i, item.id)
        .run()
      updatedCount += 1
    }
  }

  return {
    updatedCount,
    totalActive: activeSorted.length,
    orderedIds: activeSorted.map((c) => c.id),
  }
}

export async function syncCredentialSmartOrderIfNeeded(db) {
  if (!db) return false
  const flag = await db
    .prepare("SELECT value FROM internal_config WHERE key = 'credentials_smart_order_sync_v1'")
    .first()
    .catch(() => null)
  if (flag?.value === '1') return false

  const res = await recomputeCredentialSmartOrder(db)
  await db
    .prepare(
      `INSERT INTO internal_config (key, value, updated_at)
       VALUES ('credentials_smart_order_sync_v1', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(new Date().toISOString())
    .run()

  return res.updatedCount > 0
}

export async function readPublicCredentials(db, filters = {}) {
  if (!db) return { credentials: [], categories: [], types: [] }
  await ensureCredentialsSchema(db)

  const [{ results: credRows }, { results: docRows }, aiScoreMap] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM credentials
         WHERE publication_status = 'published'
           AND is_visible = 1
           AND deleted_at = ''
         ORDER BY display_order ASC, is_featured DESC, published_at DESC, created_at DESC`
      )
      .all(),
    db
      .prepare(
        'SELECT id, media_id, original_filename, preview_image_url, thumbnail_url FROM credential_documents'
      )
      .all(),
    readProfileBAiValueScoreMap(db),
  ])

  const docMap = new Map((docRows || []).map((d) => [d.id, d]))
  let list = sortCredentialsByValue(
    (credRows || []).map((row) =>
      serializeCredential(row, docMap.get(row.document_id) || null, [], {
        admin: false,
        aiValueScore: aiScoreMap.get(row.id) ?? null,
      })
    )
  )

  const categories = [...new Set(list.map((c) => c.category).filter(Boolean))]
  const types = [...new Set(list.map((c) => c.credentialType).filter(Boolean))]

  if (filters.featuredOnly) {
    const featured = list.filter((c) => c.featured)
    list = featured.length > 0 ? featured : list.slice(0, 6)
  }
  if (filters.type) {
    list = list.filter((c) => c.credentialType === filters.type)
  }
  if (filters.category) {
    const catLower = filters.category.toLowerCase()
    list = list.filter((c) => c.category.toLowerCase() === catLower)
  }
  if (filters.q) {
    const q = filters.q.toLowerCase()
    list = list.filter((c) =>
      [
        c.title,
        c.officialTitle,
        c.issuingOrganization,
        c.category,
        c.shortDescription,
        ...(c.skills || []),
        ...(c.tags || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
  }

  return { credentials: list, categories, types }
}

export async function readPublicCredentialBySlug(db, slug) {
  if (!db || !slug) return null
  await ensureCredentialsSchema(db)
  const row = await db
    .prepare(
      `SELECT * FROM credentials
       WHERE slug = ?
         AND publication_status = 'published'
         AND is_visible = 1
         AND deleted_at = ''`
    )
    .bind(slug)
    .first()
  if (!row) return null
  const doc = row.document_id
    ? await db
        .prepare(
          'SELECT id, media_id, original_filename, preview_image_url, thumbnail_url FROM credential_documents WHERE id = ?'
        )
        .bind(row.document_id)
        .first()
    : null
  return serializeCredential(row, doc, [], { admin: false })
}

async function readSingleAdminCredential(db, id) {
  const row = await db.prepare('SELECT * FROM credentials WHERE id = ?').bind(id).first()
  if (!row) return null
  const [doc, { results: profiles }] = await Promise.all([
    row.document_id
      ? db.prepare('SELECT * FROM credential_documents WHERE id = ?').bind(row.document_id).first()
      : Promise.resolve(null),
    db
      .prepare('SELECT * FROM credential_ai_profiles WHERE credential_id = ?')
      .bind(id)
      .all(),
  ])
  return serializeCredential(row, doc, profiles || [], { admin: true })
}

async function recordCredentialRevision(db, credentialId, snapshot, summary, actorId = 'owner') {
  await db
    .prepare(
      `INSERT INTO credential_revisions (id, credential_id, snapshot_json, change_summary, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID().replace(/-/g, ''),
      credentialId,
      JSON.stringify(snapshot),
      cleanSingleLine(summary, 180) || 'Saved update',
      actorId,
      new Date().toISOString()
    )
    .run()
}

async function findDocumentDuplicate(
  db,
  { sha256, originalSha256 = '', officialTitle = '', issuingOrg = '', credentialId = '' }
) {
  const hashCandidates = [...new Set([sha256, originalSha256].filter(Boolean))]
  for (const hash of hashCandidates) {
    const exactDoc = await db
      .prepare(
        `SELECT id, original_filename FROM credential_documents
         WHERE (sha256 = ? OR original_sha256 = ?) AND is_duplicate = 0
         LIMIT 1`
      )
      .bind(hash, hash)
      .first()
    if (exactDoc) {
      return {
        isDuplicate: true,
        duplicateOfDocumentId: exactDoc.id,
        reason: 'exact_sha256',
        matchedFilename: exactDoc.original_filename,
      }
    }
  }

  if (credentialId && issuingOrg) {
    const credMatch = await db
      .prepare(
        `SELECT id, document_id, official_title FROM credentials
         WHERE LOWER(credential_id) = ? AND LOWER(issuing_organization) = ? AND deleted_at = '' LIMIT 1`
      )
      .bind(credentialId.toLowerCase(), issuingOrg.toLowerCase())
      .first()
    if (credMatch) {
      return {
        isDuplicate: true,
        duplicateOfDocumentId: credMatch.document_id || credMatch.id,
        reason: 'metadata_match',
        matchedFilename: credMatch.official_title,
      }
    }
  }

  if (officialTitle && issuingOrg) {
    const titleMatch = await db
      .prepare(
        `SELECT id, document_id, official_title FROM credentials
         WHERE LOWER(official_title) = ? AND LOWER(issuing_organization) = ? AND deleted_at = '' LIMIT 1`
      )
      .bind(officialTitle.toLowerCase(), issuingOrg.toLowerCase())
      .first()
    if (titleMatch) {
      return {
        isDuplicate: true,
        duplicateOfDocumentId: titleMatch.document_id || titleMatch.id,
        reason: 'metadata_match',
        matchedFilename: titleMatch.official_title,
      }
    }
  }

  return { isDuplicate: false, duplicateOfDocumentId: '', reason: 'none', matchedFilename: '' }
}

function validateCredentialInput(body) {
  const officialTitle = cleanSingleLine(body?.officialTitle || body?.title, 200)
  if (!officialTitle) {
    throw new Error('Official credential title is required.')
  }
  const publicTitle = cleanSingleLine(body?.publicTitle || body?.title || officialTitle, 200)
  const issuerUrl = cleanSingleLine(body?.issuerUrl, 300)
  if (issuerUrl && !isSafeMediaOrLinkUrl(issuerUrl, false)) {
    throw new Error('Issuer URL uses an unsafe protocol.')
  }
  const verificationUrl = cleanSingleLine(body?.verificationUrl, 300)
  if (verificationUrl && !isSafeMediaOrLinkUrl(verificationUrl, false)) {
    throw new Error('Verification URL uses an unsafe protocol.')
  }
  const previewImageUrl = cleanSingleLine(body?.previewImageUrl, 300)
  if (previewImageUrl && !isSafeMediaOrLinkUrl(previewImageUrl, false)) {
    throw new Error('Preview image URL uses an unsafe protocol.')
  }

  const issueDate = cleanSingleLine(body?.issueDate, 20)
  const completionDate = cleanSingleLine(body?.completionDate, 20)
  const expiryDate = cleanSingleLine(body?.expiryDate, 20)
  if (!isValidIsoDate(issueDate) || !isValidIsoDate(completionDate) || !isValidIsoDate(expiryDate)) {
    throw new Error('Dates must follow YYYY, YYYY-MM, or YYYY-MM-DD format.')
  }

  const credentialType = VALID_CREDENTIAL_TYPES.has(body?.credentialType)
    ? body.credentialType
    : 'course_completion'
  const verificationStatus = VALID_VERIFICATION_STATUSES.has(body?.verificationStatus)
    ? body.verificationStatus
    : verificationUrl
      ? 'link_only'
      : 'unverified'
  const documentVisibility = VALID_DOCUMENT_VISIBILITIES.has(body?.documentVisibility)
    ? body.documentVisibility
    : 'private'
  const publicationStatus = VALID_CREDENTIAL_PUBLICATION_STATUSES.has(body?.publicationStatus)
    ? body.publicationStatus
    : 'draft'

  return {
    officialTitle,
    publicTitle,
    issuingOrganization: cleanSingleLine(body?.issuingOrganization || body?.institution, 160),
    issuerUrl,
    credentialType,
    category: cleanSingleLine(body?.category, 80),
    subjectArea: cleanSingleLine(body?.subjectArea, 120),
    programmeName: cleanSingleLine(body?.programmeName, 200),
    issueDate,
    completionDate,
    expiryDate,
    datePrecision: ['day', 'month', 'year', 'unknown'].includes(body?.datePrecision)
      ? body.datePrecision
      : 'unknown',
    certificateNumber: cleanSingleLine(body?.certificateNumber, 120),
    credentialId: cleanSingleLine(body?.credentialId, 120),
    verificationUrl,
    verificationStatus,
    verificationNotes: cleanMultiline(body?.verificationNotes, 1000),
    shortDescription: cleanMultiline(body?.shortDescription || body?.description, 1200),
    fullDescription: cleanMultiline(body?.fullDescription, 5000),
    summary: cleanSingleLine(body?.summary, 320),
    learningOutcomes: cleanStringList(body?.learningOutcomes, 20, 240),
    skills: cleanStringList(body?.skills, 30, 80),
    technologies: cleanStringList(body?.technologies, 30, 80),
    professionalRelevance: cleanMultiline(body?.professionalRelevance, 1000),
    tags: cleanStringList(body?.tags, 20, 60),
    relatedProjectIds: cleanStringList(body?.relatedProjectIds, 20, 80),
    previewImageUrl,
    thumbnailUrl: cleanSingleLine(body?.thumbnailUrl, 300),
    legacyShape: VALID_CREDENTIAL_SHAPES.has(body?.legacyShape) ? body.legacyShape : 'auto',
    documentVisibility,
    selectedProfile: ['A', 'B', 'C', 'manual'].includes(body?.selectedProfile)
      ? body.selectedProfile
      : 'manual',
    publicationStatus,
    visible: body?.visible !== false,
    featured: Boolean(body?.featured),
    displayOrder: Number.isFinite(Number(body?.displayOrder)) ? Number(body.displayOrder) : 0,
    seoTitle: cleanSingleLine(body?.seoTitle, 110),
    seoDescription: cleanSingleLine(body?.seoDescription, 200),
    socialDescription: cleanSingleLine(body?.socialDescription, 240),
  }
}

export async function handlePublicCredentialRoutes(request, env, url) {
  const path = url.pathname
  if (path === '/api/credentials' && request.method === 'GET') {
    const result = await readPublicCredentials(env.DB, {
      featuredOnly: url.searchParams.get('featured') === '1',
      type: cleanSingleLine(url.searchParams.get('type'), 60),
      category: cleanSingleLine(url.searchParams.get('category'), 80),
      q: cleanSingleLine(url.searchParams.get('q'), 100),
    })
    return jsonResponse(result)
  }

  const slugMatch = path.match(/^\/api\/credentials\/([a-z0-9-]+)$/)
  if (slugMatch && request.method === 'GET') {
    const cred = await readPublicCredentialBySlug(env.DB, slugMatch[1])
    if (!cred) {
      return jsonResponse({ error: 'Credential not found.' }, 404)
    }
    return jsonResponse({ credential: cred })
  }

  return null
}

async function ingestSinglePdfBuffer(
  db,
  {
    filename,
    bytes,
    extractedText = '',
    pageCount = 0,
    previewImageUrl = '',
    docPreviewImageUrl = '',
    docThumbnailUrl = '',
    originalSha256 = '',
    originalByteSize = 0,
    isCompressed = false,
    batchId = '',
  }
) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const sha256 = await sha256BytesHex(arr)
  const cleanOrigSha = cleanSingleLine(originalSha256, 80) || sha256
  const cleanOrigSize =
    Number.isFinite(Number(originalByteSize)) && Number(originalByteSize) > 0
      ? Math.round(Number(originalByteSize))
      : arr.byteLength
  const dup = await findDocumentDuplicate(db, { sha256, originalSha256: cleanOrigSha })

  const storedMedia = await storeMediaBufferInDb(db, {
    filename,
    mimeType: 'application/pdf',
    bytes: arr,
    visibility: 'private',
    ownerScope: 'credential',
    metadata: { sha256, originalSha256: cleanOrigSha, originalByteSize: cleanOrigSize, batchId },
  })

  const fallbackExtract = !extractedText ? extractBasicPdfText(arr) : null
  const finalText = cleanMultiline(extractedText || fallbackExtract?.text || '', 30000)
  const finalPages = Number(pageCount || fallbackExtract?.pageCount || 1)
  const extractionMethod = extractedText
    ? 'pdf_text'
    : finalText.length >= 20
      ? 'pdf_text'
      : 'none'
  const extractionStatus = finalText.length >= 20 ? 'extracted' : 'needs_ocr'

  const docId = crypto.randomUUID().replace(/-/g, '')
  const now = new Date().toISOString()

  await db
    .prepare(
      `INSERT INTO credential_documents (
        id, media_id, original_filename, mime_type, byte_size, sha256,
        page_count, extracted_text, extraction_method, extraction_status,
        extraction_error, is_duplicate, duplicate_of_document_id, duplicate_reason,
        batch_id, original_byte_size, original_sha256, preview_image_url, thumbnail_url, is_compressed,
        created_at, updated_at
      ) VALUES (?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      docId,
      storedMedia.id,
      filename,
      arr.byteLength,
      sha256,
      finalPages,
      finalText,
      extractionMethod,
      extractionStatus,
      dup.isDuplicate ? 1 : 0,
      dup.duplicateOfDocumentId,
      dup.reason,
      batchId,
      cleanOrigSize,
      cleanOrigSha,
      cleanSingleLine(docPreviewImageUrl, 300),
      cleanSingleLine(docThumbnailUrl, 300),
      isCompressed ? 1 : 0,
      now,
      now
    )
    .run()

  // Never create duplicate public credentials from duplicate copies!
  if (dup.isDuplicate) {
    return {
      status: 'duplicate',
      documentId: docId,
      duplicateOfDocumentId: dup.duplicateOfDocumentId,
      duplicateReason: dup.reason,
      matchedFilename: dup.matchedFilename,
      filename,
      sha256,
    }
  }

  const credId = crypto.randomUUID().replace(/-/g, '')
  const smart = inferSmartCredentialMetadata({
    filename,
    extractedText: finalText,
  })
  const seedTitle = cleanSingleLine(smart.officialTitle || filename, 200) || 'Verified Technical Certificate'
  const slug = await createUniqueTableSlug(db, 'credentials', seedTitle, '', 'cred')

  await db
    .prepare(
      `INSERT INTO credentials (
        id, slug, official_title, public_title, issuing_organization, credential_type,
        category, issue_date, expiry_date, date_precision, credential_id,
        verification_url, verification_status, short_description, skills_json,
        document_id, preview_image_url, document_visibility,
        selected_profile, publication_status, is_visible, is_featured, display_order,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', 'manual', 'draft', 1, 0, 99, ?, ?)`
    )
    .bind(
      credId,
      slug,
      seedTitle,
      cleanSingleLine(smart.publicTitle || seedTitle, 200),
      cleanSingleLine(smart.issuingOrganization, 160),
      VALID_CREDENTIAL_TYPES.has(smart.credentialType) ? smart.credentialType : 'course_completion',
      cleanSingleLine(smart.category, 80),
      cleanSingleLine(smart.issueDate, 20),
      cleanSingleLine(smart.expiryDate, 20),
      smart.datePrecision || 'unknown',
      cleanSingleLine(smart.credentialId, 120),
      cleanSingleLine(smart.verificationUrl, 300),
      VALID_VERIFICATION_STATUSES.has(smart.verificationStatus) ? smart.verificationStatus : 'unverified',
      cleanMultiline(smart.shortDescription, 1200),
      JSON.stringify(cleanStringList(smart.skills || [], 20, 80)),
      docId,
      cleanSingleLine(previewImageUrl, 300),
      now,
      now
    )
    .run()

  return {
    status: 'imported',
    credentialId: credId,
    documentId: docId,
    filename,
    sha256,
    extractionStatus,
  }
}

export async function handleAdminCredentialRoutes(
  request,
  env,
  url,
  ctx,
  session,
  { purgePublicEdgeCache, purgeMediaEdgeCache = null }
) {
  const path = url.pathname
  if (!path.startsWith('/api/admin/credentials')) return null

  await ensureCredentialsSchema(env.DB)

  if (path === '/api/admin/credentials/ai-status' && request.method === 'GET') {
    const denied = requirePermission(session, 'credentials:read')
    if (denied) return denied
    return jsonResponse(await getSanitizedAiStatusForAdmin(env))
  }

  if (path === '/api/admin/credentials/ai-config' && request.method === 'POST') {
    const denied = requirePermission(session, 'users:manage')
    if (denied) return denied

    const parsed = await readJsonBody(request, 64 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data || {}

    const aiStatus = await saveStoredAiVaultConfig(env, {
      preferredProvider: body.preferredProvider,
      geminiApiKey: body.geminiApiKey,
      clearGeminiKey: Boolean(body.clearGeminiKey),
      geminiModel: body.geminiModel,
      openaiApiKey: body.openaiApiKey,
      clearOpenaiKey: Boolean(body.clearOpenaiKey),
      openaiModel: body.openaiModel,
    })

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'ai.config_update',
      entityType: 'system',
      entityId: 'ai_provider_vault',
      summary: `Updated encrypted AI provider settings (active: ${aiStatus.provider || 'none'})`,
    })

    return jsonResponse({ ok: true, aiStatus })
  }

  if (path === '/api/admin/credentials/ai-test' && request.method === 'POST') {
    const denied = requirePermission(session, 'users:manage')
    if (denied) return denied

    const parsed = await readJsonBody(request, 16 * 1024)
    const provider = parsed.ok ? cleanSingleLine(parsed.data?.provider, 30) : ''
    const result = await testAiProviderConnection(env, provider)
    return jsonResponse(result, result.ok ? 200 : result.status || 400)
  }

  // Smart normalize titles, issuers, categories & grounded metadata for existing credentials
  if (path === '/api/admin/credentials/smart-clean' && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const parsed = await readJsonBody(request, 2048 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data || {}
    const documentTexts =
      body.documentTexts && typeof body.documentTexts === 'object' ? body.documentTexts : {}
    const targetIds = Array.isArray(body.credentialIds)
      ? new Set(body.credentialIds.map((id) => cleanSingleLine(id, 64)).filter(Boolean))
      : null

    const [{ results: credRows }, { results: docRows }] = await Promise.all([
      env.DB.prepare("SELECT * FROM credentials WHERE deleted_at = ''").all(),
      env.DB.prepare('SELECT * FROM credential_documents').all(),
    ])

    const docMap = new Map((docRows || []).map((d) => [d.id, d]))
    const now = new Date().toISOString()
    let updatedCount = 0

    for (const row of credRows || []) {
      if (targetIds && !targetIds.has(row.id)) continue
      if (!row.document_id) continue
      const doc = docMap.get(row.document_id)
      if (!doc) continue

      const incomingDoc = documentTexts[doc.id]
      let effectiveText =
        typeof incomingDoc?.extractedText === 'string' && isReadableExtractedText(incomingDoc.extractedText)
          ? cleanMultiline(incomingDoc.extractedText, 30000)
          : isReadableExtractedText(doc.extracted_text)
            ? doc.extracted_text
            : ''

      if (incomingDoc && (effectiveText || !isReadableExtractedText(doc.extracted_text))) {
        await env.DB.prepare(
          `UPDATE credential_documents
           SET extracted_text = ?, extraction_method = ?, extraction_status = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(
            effectiveText,
            effectiveText ? 'pdf_text' : 'none',
            effectiveText ? 'extracted' : 'needs_ocr',
            now,
            doc.id
          )
          .run()
      }

      const smart = inferSmartCredentialMetadata({
        filename: doc.original_filename || row.official_title,
        extractedText: effectiveText,
      })
      const cleanTitle = cleanSingleLine(smart.officialTitle, 200)
      if (!cleanTitle) continue

      const newSlug = await createUniqueTableSlug(env.DB, 'credentials', cleanTitle, row.id, 'cred')
      const existingSkills = parseJsonArraySafe(row.skills_json)
      const finalSkills = existingSkills.length > 0 ? existingSkills : smart.skills || []
      const replaceDesc = isBoilerplateCredentialDescription(row.short_description)

      await env.DB.prepare(
        `UPDATE credentials SET
          slug = ?, official_title = ?, public_title = ?,
          issuing_organization = COALESCE(NULLIF(?, ''), issuing_organization),
          credential_type = ?, category = COALESCE(NULLIF(?, ''), category),
          issue_date = COALESCE(NULLIF(issue_date, ''), ?),
          expiry_date = COALESCE(NULLIF(expiry_date, ''), ?),
          date_precision = CASE WHEN date_precision = 'unknown' THEN ? ELSE date_precision END,
          credential_id = COALESCE(NULLIF(credential_id, ''), ?),
          verification_url = COALESCE(NULLIF(verification_url, ''), ?),
          verification_status = CASE WHEN verification_status = 'unverified' THEN ? ELSE verification_status END,
          short_description = CASE WHEN ? THEN ? ELSE short_description END,
          skills_json = ?,
          updated_at = ?
         WHERE id = ?`
      )
        .bind(
          newSlug,
          cleanTitle,
          cleanTitle,
          cleanSingleLine(smart.issuingOrganization, 160),
          VALID_CREDENTIAL_TYPES.has(smart.credentialType) ? smart.credentialType : row.credential_type,
          cleanSingleLine(smart.category, 80),
          cleanSingleLine(smart.issueDate, 20),
          cleanSingleLine(smart.expiryDate, 20),
          smart.datePrecision || 'unknown',
          cleanSingleLine(smart.credentialId, 120),
          cleanSingleLine(smart.verificationUrl, 300),
          VALID_VERIFICATION_STATUSES.has(smart.verificationStatus) ? smart.verificationStatus : 'unverified',
          replaceDesc ? 1 : 0,
          cleanMultiline(smart.shortDescription, 1200),
          JSON.stringify(cleanStringList(finalSkills, 20, 80)),
          now,
          row.id
        )
        .run()

      updatedCount += 1
    }

    await recomputeCredentialSmartOrder(env.DB)

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.smart_clean',
      entityType: 'credential',
      entityId: 'batch',
      summary: `Smart-cleaned ${updatedCount} imported credential title(s), issuers & metadata`,
    })
    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({ ok: true, updatedCount })
  }

  // Authenticated preview stream for ANY credential document (even private)
  const docPreviewMatch = path.match(
    /^\/api\/admin\/credentials\/documents\/([a-zA-Z0-9-]+)\/preview$/
  )
  if (docPreviewMatch && request.method === 'GET') {
    const denied = requirePermission(session, 'credentials:read')
    if (denied) return denied
    const docId = docPreviewMatch[1]
    const doc = await env.DB.prepare('SELECT * FROM credential_documents WHERE id = ?')
      .bind(docId)
      .first()
    if (!doc || !doc.media_id) {
      return jsonResponse({ error: 'Document not found.' }, 404)
    }

    const { results: chunks } = await env.DB.prepare(
      'SELECT data FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    )
      .bind(doc.media_id)
      .all()
    if (!chunks || chunks.length === 0) {
      return jsonResponse({ error: 'Document binary chunks missing.' }, 404)
    }

    const parts = chunks.map((c) =>
      c.data instanceof Uint8Array ? c.data : new Uint8Array(c.data)
    )
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0)
    const merged = new Uint8Array(total)
    let offset = 0
    for (const part of parts) {
      merged.set(part, offset)
      offset += part.byteLength
    }

    return new Response(merged, {
      status: 200,
      headers: {
        'Content-Type': doc.mime_type || 'application/pdf',
        'Content-Disposition': `inline; filename="${cleanSingleLine(doc.original_filename, 80)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    })
  }

  if (path === '/api/admin/credentials' && request.method === 'GET') {
    const denied = requirePermission(session, 'credentials:read')
    if (denied) return denied

    const [
      { results: credRows },
      { results: docRows },
      { results: profileRows },
      { results: batchRows },
    ] = await Promise.all([
      env.DB.prepare('SELECT * FROM credentials ORDER BY deleted_at ASC, display_order ASC, created_at DESC').all(),
      env.DB.prepare('SELECT * FROM credential_documents ORDER BY created_at DESC').all(),
      env.DB.prepare('SELECT * FROM credential_ai_profiles').all(),
      env.DB.prepare('SELECT * FROM credential_import_batches ORDER BY created_at DESC LIMIT 20').all(),
    ])

    const docMap = new Map((docRows || []).map((d) => [d.id, d]))
    const profilesByCred = new Map()
    for (const p of profileRows || []) {
      if (!profilesByCred.has(p.credential_id)) profilesByCred.set(p.credential_id, [])
      profilesByCred.get(p.credential_id).push(p)
    }

    const serializedCredentials = (credRows || []).map((row) =>
      serializeCredential(
        row,
        docMap.get(row.document_id) || null,
        profilesByCred.get(row.id) || [],
        { admin: true }
      )
    )
    const activeCredentials = sortCredentialsByValue(
      serializedCredentials.filter((item) => !item.deletedAt)
    )
    const deletedCredentials = sortCredentialsByValue(
      serializedCredentials.filter((item) => item.deletedAt)
    )
    const credentials = [...activeCredentials, ...deletedCredentials]

    const duplicateDocuments = (docRows || [])
      .filter((d) => d.is_duplicate)
      .map((d) => ({
        id: d.id,
        originalFilename: d.original_filename,
        sha256: d.sha256,
        byteSize: Number(d.byte_size || 0),
        duplicateOfDocumentId: d.duplicate_of_document_id,
        duplicateReason: d.duplicate_reason,
        batchId: d.batch_id,
        createdAt: d.created_at,
      }))

    return jsonResponse({
      credentials,
      duplicateDocuments,
      batches: (batchRows || []).map((b) => ({
        id: b.id,
        sourceType: b.source_type,
        sourceFilename: b.source_filename,
        totalFiles: b.total_files,
        acceptedFiles: b.accepted_files,
        duplicateFiles: b.duplicate_files,
        ignoredFiles: b.ignored_files,
        failedFiles: b.failed_files,
        status: b.status,
        summary: parseJsonObjectSafe(b.summary_json),
        createdAt: b.created_at,
      })),
      aiStatus: await getSanitizedAiStatusForAdmin(env),
      counts: {
        total: credentials.filter((c) => !c.deletedAt).length,
        published: credentials.filter((c) => !c.deletedAt && c.publicationStatus === 'published').length,
        draft: credentials.filter((c) => !c.deletedAt && c.publicationStatus === 'draft').length,
        archived: credentials.filter((c) => !c.deletedAt && c.publicationStatus === 'archived').length,
        duplicates: duplicateDocuments.length,
      },
    })
  }

  // Inspect ZIP archive before importing (preview unique, duplicates, ignored Windows files, rejected)
  if (path === '/api/admin/credentials/import/inspect-zip' && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const buffer = new Uint8Array(await request.arrayBuffer())
    if (buffer.byteLength === 0 || buffer.byteLength > 50 * 1024 * 1024) {
      return jsonResponse({ error: 'ZIP file must be between 1 byte and 50 MB.' }, 400)
    }

    let inspected
    try {
      inspected = await inspectZipBuffer(buffer)
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const seenInZip = new Map()
    const uniqueEntries = []
    const duplicateEntries = []

    for (const item of inspected.accepted) {
      const existingDbDup = await findDocumentDuplicate(env.DB, { sha256: item.sha256 })
      if (existingDbDup.isDuplicate) {
        duplicateEntries.push({
          filename: item.filename,
          path: item.path,
          byteSize: item.byteSize,
          sha256: item.sha256,
          reason: 'Matches existing document in archive',
          matchedFilename: existingDbDup.matchedFilename,
        })
      } else if (seenInZip.has(item.sha256)) {
        duplicateEntries.push({
          filename: item.filename,
          path: item.path,
          byteSize: item.byteSize,
          sha256: item.sha256,
          reason: 'Duplicate copy inside ZIP',
          matchedFilename: seenInZip.get(item.sha256),
        })
      } else {
        seenInZip.set(item.sha256, item.filename)
        uniqueEntries.push({
          filename: item.filename,
          path: item.path,
          byteSize: item.byteSize,
          sha256: item.sha256,
        })
      }
    }

    return jsonResponse({
      ok: true,
      uniqueEntries,
      duplicateEntries,
      ignoredSystem: inspected.ignoredSystem,
      rejected: inspected.rejected,
    })
  }

  // Execute ZIP Archive Import (persists originals + drafts + batch summary)
  if (path === '/api/admin/credentials/import/zip' && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const sourceFilename = cleanSingleLine(
      url.searchParams.get('filename') || 'certificates.zip',
      140
    )
    const buffer = new Uint8Array(await request.arrayBuffer())
    if (buffer.byteLength === 0 || buffer.byteLength > 50 * 1024 * 1024) {
      return jsonResponse({ error: 'ZIP file must be between 1 byte and 50 MB.' }, 400)
    }

    let inspected
    try {
      inspected = await inspectZipBuffer(buffer)
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const batchId = crypto.randomUUID().replace(/-/g, '')
    const now = new Date().toISOString()
    const results = []
    let acceptedCount = 0
    let duplicateCount = 0
    let failedCount = inspected.rejected.length

    for (const item of inspected.accepted) {
      try {
        const res = await ingestSinglePdfBuffer(env.DB, {
          filename: item.filename,
          bytes: item.bytes,
          batchId,
        })
        results.push(res)
        if (res.status === 'duplicate') duplicateCount += 1
        else acceptedCount += 1
      } catch (err) {
        failedCount += 1
        results.push({
          status: 'failed',
          filename: item.filename,
          error: err?.message || 'Failed to store PDF.',
        })
      }
    }

    const totalFiles =
      inspected.accepted.length + inspected.ignoredSystem.length + inspected.rejected.length

    await env.DB.prepare(
      `INSERT INTO credential_import_batches (
        id, source_type, source_filename, total_files, accepted_files,
        duplicate_files, ignored_files, failed_files, status, summary_json,
        created_at, updated_at
      ) VALUES (?, 'zip', ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`
    )
      .bind(
        batchId,
        sourceFilename,
        totalFiles,
        acceptedCount,
        duplicateCount,
        inspected.ignoredSystem.length,
        failedCount,
        JSON.stringify({
          results,
          ignoredSystem: inspected.ignoredSystem,
          rejected: inspected.rejected,
        }),
        now,
        now
      )
      .run()

    if (acceptedCount > 0) {
      await recomputeCredentialSmartOrder(env.DB)
    }

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.zip_import',
      entityType: 'credential_batch',
      entityId: batchId,
      summary: `Imported ZIP ${sourceFilename}: ${acceptedCount} unique, ${duplicateCount} duplicates, ${inspected.ignoredSystem.length} system files ignored`,
    })

    return jsonResponse(
      {
        ok: true,
        batchId,
        totalFiles,
        acceptedFiles: acceptedCount,
        duplicateFiles: duplicateCount,
        ignoredFiles: inspected.ignoredSystem.length,
        failedFiles: failedCount,
        results,
        ignoredSystem: inspected.ignoredSystem,
        rejected: inspected.rejected,
      },
      201
    )
  }

  // Direct PDF upload (single or batch item with optional client-extracted text & thumbnail)
  if (path === '/api/admin/credentials/import/pdf' && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const parsed = await readJsonBody(request, 35 * 1024 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const body = parsed.data
    const filename = cleanSingleLine(body?.filename || 'certificate.pdf', 140)
    const pdfBase64 = typeof body?.pdfBase64 === 'string' ? body.pdfBase64 : ''
    if (!pdfBase64) {
      return jsonResponse({ error: 'pdfBase64 payload is required.' }, 400)
    }

    let bytes
    try {
      const bin = atob(pdfBase64.replace(/^data:application\/pdf;base64,/i, ''))
      bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    } catch {
      return jsonResponse({ error: 'Invalid base64 PDF encoding.' }, 400)
    }

    const pdfCheck = validateFileMagicBytes(bytes, 'application/pdf')
    if (!pdfCheck.ok) {
      return jsonResponse({ error: pdfCheck.reason }, 400)
    }

    const baseName = filename.replace(/\.pdf$/i, '')
    let docPreviewImageUrl = ''
    let docThumbnailUrl = ''
    if (typeof body?.previewImageBase64 === 'string' && body.previewImageBase64.trim()) {
      try {
        const storedPreview = await storeDataImagePayload(env.DB, body.previewImageBase64, {
          baseName: `${baseName}-preview`,
          visibility: 'private',
          ownerScope: 'credential',
          metadata: { role: 'pdf_preview_hd' },
        })
        if (storedPreview?.url) docPreviewImageUrl = storedPreview.url
      } catch {
        // Ignore non-fatal preview error
      }
    }
    if (typeof body?.thumbnailBase64 === 'string' && body.thumbnailBase64.trim()) {
      try {
        const storedThumb = await storeDataImagePayload(env.DB, body.thumbnailBase64, {
          baseName: `${baseName}-thumb`,
          visibility: 'private',
          ownerScope: 'credential',
          metadata: { role: 'pdf_preview_low' },
        })
        if (storedThumb?.url) {
          docThumbnailUrl = storedThumb.url
          if (!docPreviewImageUrl) docPreviewImageUrl = storedThumb.url
        }
      } catch {
        // Ignore non-fatal thumbnail error
      }
    }

    const res = await ingestSinglePdfBuffer(env.DB, {
      filename,
      bytes,
      extractedText: typeof body?.extractedText === 'string' ? body.extractedText : '',
      pageCount: Number(body?.pageCount || 0),
      docPreviewImageUrl,
      docThumbnailUrl,
      originalSha256: typeof body?.originalSha256 === 'string' ? body.originalSha256 : '',
      originalByteSize: Number(body?.originalByteSize || 0),
      isCompressed: Boolean(body?.isCompressed || (docPreviewImageUrl && docThumbnailUrl)),
      batchId: cleanSingleLine(body?.batchId, 64),
    })

    if (res.status === 'imported') {
      await recomputeCredentialSmartOrder(env.DB)
    }

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.pdf_import',
      entityType: 'credential',
      entityId: res.credentialId || res.documentId,
      summary: `${res.status === 'duplicate' ? 'Detected duplicate' : 'Imported draft'} PDF ${filename}`,
    })

    return jsonResponse({ ok: true, ...res }, 201)
  }

  if (path === '/api/admin/credentials' && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    let data
    try {
      data = validateCredentialInput(parsed.data)
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const id = crypto.randomUUID().replace(/-/g, '')
    const slug = await createUniqueTableSlug(
      env.DB,
      'credentials',
      parsed.data?.slug || data.publicTitle || data.officialTitle,
      '',
      'cred'
    )
    const now = new Date().toISOString()
    const publishedAt = data.publicationStatus === 'published' ? now : ''
    const linkedDocId = cleanSingleLine(parsed.data?.documentId, 64)
    const hasExplicitDocVisibility = Object.prototype.hasOwnProperty.call(
      parsed.data || {},
      'documentVisibility'
    )
    const finalDocVisibility =
      data.publicationStatus === 'published' &&
      linkedDocId &&
      data.documentVisibility === 'private' &&
      !hasExplicitDocVisibility
        ? 'public_preview'
        : data.documentVisibility

    await env.DB.prepare(
      `INSERT INTO credentials (
        id, slug, official_title, public_title, issuing_organization, issuer_url,
        credential_type, category, subject_area, programme_name,
        issue_date, completion_date, expiry_date, date_precision,
        certificate_number, credential_id, verification_url, verification_status, verification_notes,
        short_description, full_description, summary, learning_outcomes_json,
        skills_json, technologies_json, professional_relevance, tags_json,
        related_project_ids_json, document_id, preview_image_url, thumbnail_url,
        document_visibility, legacy_shape, selected_profile, publication_status,
        is_visible, is_featured, display_order, seo_title, seo_description, social_description,
        published_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        slug,
        data.officialTitle,
        data.publicTitle,
        data.issuingOrganization,
        data.issuerUrl,
        data.credentialType,
        data.category,
        data.subjectArea,
        data.programmeName,
        data.issueDate,
        data.completionDate,
        data.expiryDate,
        data.datePrecision,
        data.certificateNumber,
        data.credentialId,
        data.verificationUrl,
        data.verificationStatus,
        data.verificationNotes,
        data.shortDescription,
        data.fullDescription,
        data.summary,
        JSON.stringify(data.learningOutcomes),
        JSON.stringify(data.skills),
        JSON.stringify(data.technologies),
        data.professionalRelevance,
        JSON.stringify(data.tags),
        JSON.stringify(data.relatedProjectIds),
        linkedDocId,
        data.previewImageUrl,
        data.thumbnailUrl,
        finalDocVisibility,
        data.legacyShape,
        data.selectedProfile,
        data.publicationStatus,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.displayOrder,
        data.seoTitle,
        data.seoDescription,
        data.socialDescription,
        publishedAt,
        now,
        now
      )
      .run()

    if (data.publicationStatus === 'published') {
      const docRow = linkedDocId
        ? await env.DB.prepare(
            'SELECT media_id, preview_image_url, thumbnail_url FROM credential_documents WHERE id = ?'
          )
            .bind(linkedDocId)
            .first()
            .catch(() => null)
        : null
      await ensurePublicPreviewImageIfPublished(env.DB, {
        previewImageUrl: data.previewImageUrl,
        thumbnailUrl: data.thumbnailUrl,
        docPreviewImageUrl: docRow?.preview_image_url || '',
        docThumbnailUrl: docRow?.thumbnail_url || '',
        docMediaId: docRow?.media_id || '',
        docVisibility: finalDocVisibility,
        publicationStatus: 'published',
        purgeMediaEdgeCache,
        origin: url.origin,
        env,
        ctx,
      })
    }

    await recomputeCredentialSmartOrder(env.DB)
    const created = await readSingleAdminCredential(env.DB, id)
    await recordCredentialRevision(env.DB, id, created, 'Created credential', session?.sub)
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.create',
      entityType: 'credential',
      entityId: id,
      summary: `Created credential "${created.officialTitle}" (${created.publicationStatus})`,
    })
    if (created.publicationStatus === 'published') {
      purgePublicEdgeCache(url.origin, env, ctx)
    }
    return jsonResponse({ ok: true, credential: created }, 201)
  }

  // Generate AI Profiles (A, B, C, or single field/profile)
  const aiGenMatch = path.match(/^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)\/ai-generate$/)
  if (aiGenMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const credId = aiGenMatch[1]
    const existing = await readSingleAdminCredential(env.DB, credId)
    if (!existing) {
      return jsonResponse({ error: 'Credential not found.' }, 404)
    }

    const parsed = await readJsonBody(request, 20 * 1024 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const body = parsed.data
    const targetProfile = ['A', 'B', 'C', 'all'].includes(body?.targetProfile)
      ? body.targetProfile
      : 'all'
    const targetField = cleanSingleLine(body?.targetField, 60)

    const extractedText =
      typeof body?.extractedTextOverride === 'string'
        ? cleanMultiline(body.extractedTextOverride, 30000)
        : existing.document?.extractedText || ''

    let attachmentBase64 = typeof body?.pageImageBase64 === 'string' ? body.pageImageBase64.replace(/^data:image\/[a-z]+;base64,/i, '') : ''
    let attachmentMime = attachmentBase64 ? 'image/png' : ''

    // Attach stored PDF bytes for native multimodal vision/OCR when text is absent or sparse
    if (!attachmentBase64 && existing.document?.mediaId && extractedText.length < 160) {
      const { results: chunks } = await env.DB.prepare(
        'SELECT data FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
      )
        .bind(existing.document.mediaId)
        .all()
      if (chunks && chunks.length > 0) {
        const parts = chunks.map((c) =>
          c.data instanceof Uint8Array ? c.data : new Uint8Array(c.data)
        )
        const total = parts.reduce((sum, p) => sum + p.byteLength, 0)
        if (total > 0 && total <= 8 * 1024 * 1024) {
          const merged = new Uint8Array(total)
          let offset = 0
          for (const part of parts) {
            merged.set(part, offset)
            offset += part.byteLength
          }
          let binary = ''
          const chunk = 0x8000
          for (let i = 0; i < merged.length; i += chunk) {
            binary += String.fromCharCode(...merged.subarray(i, i + chunk))
          }
          attachmentBase64 = btoa(binary)
          attachmentMime = 'application/pdf'
        }
      }
    }

    let aiRes
    try {
      aiRes = await generateCredentialAiProfiles(env, {
        extractedText,
        filename: existing.document?.originalFilename || existing.officialTitle,
        pageCount: existing.document?.pageCount || 1,
        attachmentBase64,
        attachmentMime,
        targetProfile,
        targetField,
        existingProfiles: {
          A: existing.aiProfiles?.A?.data || null,
          B: existing.aiProfiles?.B?.data || null,
          C: existing.aiProfiles?.C?.data || null,
        },
        existingMetadata: {
          officialTitle: existing.officialTitle,
          issuingOrganization: existing.issuingOrganization,
          credentialType: existing.credentialType,
          category: existing.category,
          shortDescription: existing.shortDescription,
        },
      })
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err?.message || 'AI generation encountered an unexpected error.' },
        502
      )
    }

    if (!aiRes.ok) {
      return jsonResponse(aiRes, aiRes.status || 502)
    }

    const now = new Date().toISOString()
    if (aiRes.extractedTextFromOcr && existing.document?.id) {
      await env.DB.prepare(
        `UPDATE credential_documents
         SET extracted_text = ?, extraction_method = 'ocr', extraction_status = 'extracted', updated_at = ?
         WHERE id = ?`
      )
        .bind(aiRes.extractedTextFromOcr, now, existing.document.id)
        .run()
    }

    const keysToSave =
      targetProfile === 'all' ? ['A', 'B', 'C'] : [targetProfile]

    for (const key of keysToSave) {
      const incoming = aiRes[`profile${key}`]
      const currentData = existing.aiProfiles?.[key]?.data || {}
      const finalProfileData =
        targetField && currentData && typeof currentData === 'object'
          ? { ...currentData, [targetField]: incoming[targetField] }
          : incoming

      await env.DB.prepare(
        `INSERT INTO credential_ai_profiles (
          id, credential_id, profile_key, profile_json, provider, model,
          prompt_version, token_usage_json, status, error_message, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'v1', ?, 'ready', '', ?)
        ON CONFLICT(credential_id, profile_key) DO UPDATE SET
          profile_json = excluded.profile_json,
          provider = excluded.provider,
          model = excluded.model,
          token_usage_json = excluded.token_usage_json,
          status = 'ready',
          error_message = '',
          generated_at = excluded.generated_at`
      )
        .bind(
          crypto.randomUUID().replace(/-/g, ''),
          credId,
          key,
          JSON.stringify(finalProfileData),
          aiRes.provider,
          aiRes.model,
          JSON.stringify(aiRes.usage || {}),
          now
        )
        .run()
    }

    await recomputeCredentialSmartOrder(env.DB)

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.ai_generate',
      entityType: 'credential',
      entityId: credId,
      summary: `Generated AI profile (${targetProfile}${targetField ? `:${targetField}` : ''}) via ${aiRes.provider}/${aiRes.model}`,
    })

    const updated = await readSingleAdminCredential(env.DB, credId)
    return jsonResponse({
      ok: true,
      credential: updated,
      aiMeta: {
        provider: aiRes.provider,
        model: aiRes.model,
        failoverUsed: Boolean(aiRes.failoverUsed),
        healedModel: Boolean(aiRes.healedModel),
      },
    })
  }

  // Optimize / compress an existing credential's PDF and/or dual-tier progressive previews
  const optimizeMatch = path.match(/^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)\/optimize-media$/)
  if (optimizeMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const credId = optimizeMatch[1]
    const existing = await readSingleAdminCredential(env.DB, credId)
    if (!existing) return jsonResponse({ error: 'Credential not found.' }, 404)

    const parsed = await readJsonBody(request, 35 * 1024 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data || {}
    const now = new Date().toISOString()

    const isPublished = existing.publicationStatus === 'published'
    const docVis =
      isPublished && existing.documentVisibility !== 'private' ? 'public' : 'private'
    const cardVis = isPublished ? 'public' : 'private'
    const oldMediaIdsToCleanup = []

    const slugBase =
      cleanSingleLine(existing.slug || existing.officialTitle || 'credential', 60) || 'credential'

    // 1. Update PDF document (optional compressed PDF replacement + dual-tier WebP previews)
    if (existing.document?.id) {
      const doc = existing.document
      let nextMediaId = doc.mediaId
      let nextByteSize = doc.byteSize
      let nextSha256 = doc.sha256
      const origByteSize =
        Number.isFinite(Number(body.originalByteSize)) && Number(body.originalByteSize) > 0
          ? Math.round(Number(body.originalByteSize))
          : Number(doc.originalByteSize || doc.byteSize || 0)
      const origSha256 =
        cleanSingleLine(body.originalSha256, 80) || doc.originalSha256 || doc.sha256 || ''
      let nextDocPreviewUrl = doc.previewImageUrl || ''
      let nextDocThumbUrl = doc.thumbnailUrl || ''
      let nextExtractedText = doc.extractedText || ''
      let nextPageCount = doc.pageCount || 1
      let didUpdateDoc = false

      if (typeof body.pdfBase64 === 'string' && body.pdfBase64.trim()) {
        let pdfBytes
        try {
          const bin = atob(body.pdfBase64.replace(/^data:application\/pdf;base64,/i, ''))
          pdfBytes = new Uint8Array(bin.length)
          for (let i = 0; i < bin.length; i += 1) pdfBytes[i] = bin.charCodeAt(i)
        } catch {
          return jsonResponse({ error: 'Invalid base64 PDF encoding.' }, 400)
        }
        const pdfCheck = validateFileMagicBytes(pdfBytes, 'application/pdf')
        if (!pdfCheck.ok) {
          return jsonResponse({ error: pdfCheck.reason }, 400)
        }
        if (pdfBytes.byteLength < doc.byteSize || body.forceReplacePdf === true) {
          const storedPdf = await storeMediaBufferInDb(env.DB, {
            filename: doc.originalFilename || `${slugBase}.pdf`,
            mimeType: 'application/pdf',
            bytes: pdfBytes,
            visibility: docVis,
            ownerScope: 'credential',
            metadata: {
              originalSha256: origSha256,
              originalByteSize: origByteSize,
              compressedFromMediaId: doc.mediaId,
            },
          })
          if (doc.mediaId && doc.mediaId !== storedPdf.id) {
            oldMediaIdsToCleanup.push(doc.mediaId)
          }
          nextMediaId = storedPdf.id
          nextByteSize = storedPdf.byteSize
          nextSha256 = storedPdf.sha256
          didUpdateDoc = true
        }
      }

      if (typeof body.previewImageBase64 === 'string' && body.previewImageBase64.trim()) {
        const storedPrev = await storeDataImagePayload(env.DB, body.previewImageBase64, {
          baseName: `${slugBase}-preview`,
          visibility: docVis,
          ownerScope: 'credential',
          metadata: { role: 'pdf_preview_hd', documentId: doc.id },
        })
        if (storedPrev?.url) {
          const oldPrevId = extractInternalMediaId(nextDocPreviewUrl)
          if (oldPrevId && oldPrevId !== storedPrev.id) oldMediaIdsToCleanup.push(oldPrevId)
          nextDocPreviewUrl = storedPrev.url
          didUpdateDoc = true
        }
      }

      if (typeof body.thumbnailBase64 === 'string' && body.thumbnailBase64.trim()) {
        const storedThumb = await storeDataImagePayload(env.DB, body.thumbnailBase64, {
          baseName: `${slugBase}-thumb`,
          visibility: docVis,
          ownerScope: 'credential',
          metadata: { role: 'pdf_preview_low', documentId: doc.id },
        })
        if (storedThumb?.url) {
          const oldThumbId = extractInternalMediaId(nextDocThumbUrl)
          if (oldThumbId && oldThumbId !== storedThumb.id) oldMediaIdsToCleanup.push(oldThumbId)
          nextDocThumbUrl = storedThumb.url
          didUpdateDoc = true
        }
      }

      if (
        typeof body.extractedText === 'string' &&
        isReadableExtractedText(body.extractedText) &&
        !isReadableExtractedText(nextExtractedText)
      ) {
        nextExtractedText = cleanMultiline(body.extractedText, 30000)
        didUpdateDoc = true
      }
      if (Number.isFinite(Number(body.pageCount)) && Number(body.pageCount) > 0) {
        nextPageCount = Math.round(Number(body.pageCount))
        didUpdateDoc = true
      }

      if (didUpdateDoc || body.markCompressed !== false) {
        await env.DB.prepare(
          `UPDATE credential_documents
           SET media_id = ?,
               byte_size = ?,
               sha256 = ?,
               original_byte_size = ?,
               original_sha256 = ?,
               preview_image_url = ?,
               thumbnail_url = ?,
               extracted_text = ?,
               extraction_method = CASE WHEN ? != '' THEN 'pdf_text' ELSE extraction_method END,
               extraction_status = CASE WHEN ? != '' THEN 'extracted' ELSE extraction_status END,
               page_count = ?,
               is_compressed = 1,
               updated_at = ?
           WHERE id = ?`
        )
          .bind(
            nextMediaId,
            nextByteSize,
            nextSha256,
            origByteSize,
            origSha256,
            nextDocPreviewUrl,
            nextDocThumbUrl,
            nextExtractedText,
            nextExtractedText,
            nextExtractedText,
            nextPageCount,
            now,
            doc.id
          )
          .run()
      }
    }

    // 2. Update custom card visual (optional compressed high-res WebP + ultra-small thumbnail)
    let nextCardPreviewUrl = existing.previewImageUrl || ''
    let nextCardThumbUrl = existing.thumbnailUrl || ''
    let didUpdateCardVisual = false

    if (typeof body.cardPreviewImageBase64 === 'string' && body.cardPreviewImageBase64.trim()) {
      const storedCardPrev = await storeDataImagePayload(env.DB, body.cardPreviewImageBase64, {
        baseName: `${slugBase}-visual`,
        visibility: cardVis,
        ownerScope: 'credential',
        metadata: { role: 'card_visual_hd', credentialId: credId },
      })
      if (storedCardPrev?.url) {
        const oldId = extractInternalMediaId(nextCardPreviewUrl)
        if (oldId && oldId !== storedCardPrev.id) oldMediaIdsToCleanup.push(oldId)
        nextCardPreviewUrl = storedCardPrev.url
        didUpdateCardVisual = true
      }
    }
    if (typeof body.cardThumbnailBase64 === 'string' && body.cardThumbnailBase64.trim()) {
      const storedCardThumb = await storeDataImagePayload(env.DB, body.cardThumbnailBase64, {
        baseName: `${slugBase}-visual-thumb`,
        visibility: cardVis,
        ownerScope: 'credential',
        metadata: { role: 'card_visual_low', credentialId: credId },
      })
      if (storedCardThumb?.url) {
        const oldId = extractInternalMediaId(nextCardThumbUrl)
        if (oldId && oldId !== storedCardThumb.id) oldMediaIdsToCleanup.push(oldId)
        nextCardThumbUrl = storedCardThumb.url
        didUpdateCardVisual = true
      }
    }

    if (didUpdateCardVisual) {
      await env.DB.prepare(
        `UPDATE credentials SET preview_image_url = ?, thumbnail_url = ?, updated_at = ? WHERE id = ?`
      )
        .bind(nextCardPreviewUrl, nextCardThumbUrl, now, credId)
        .run()
    }

    // Clean up replaced unused media chunks & purge edge caches
    for (const oldId of [...new Set(oldMediaIdsToCleanup)]) {
      await deleteMediaIfUnused(env.DB, oldId, {
        purgeMediaEdgeCache,
        origin: url.origin,
        env,
        ctx,
      })
    }

    const updated = await readSingleAdminCredential(env.DB, credId)
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.optimize_media',
      entityType: 'credential',
      entityId: credId,
      summary: `Compressed & generated progressive visuals for "${updated.officialTitle}"`,
    })
    if (isPublished) {
      purgePublicEdgeCache(url.origin, env, ctx)
    }
    return jsonResponse({ ok: true, credential: updated })
  }

  // Publish / Archive / Restore
  const actionMatch = path.match(
    /^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)\/(publish|archive|restore)$/
  )
  if (actionMatch && request.method === 'POST') {
    const [, credId, action] = actionMatch
    const perm = action === 'publish' ? 'credentials:publish' : 'credentials:write'
    const denied = requirePermission(session, perm)
    if (denied) return denied

    const existing = await readSingleAdminCredential(env.DB, credId)
    if (!existing) return jsonResponse({ error: 'Credential not found.' }, 404)

    const now = new Date().toISOString()
    if (action === 'publish') {
      const nextDocVisibility =
        existing.document?.mediaId && existing.documentVisibility === 'private'
          ? 'public_preview'
          : existing.documentVisibility
      await env.DB.prepare(
        `UPDATE credentials
         SET publication_status = 'published',
             deleted_at = '',
             document_visibility = ?,
             published_at = COALESCE(NULLIF(published_at, ''), ?),
             updated_at = ?
         WHERE id = ?`
      )
        .bind(nextDocVisibility, now, now, credId)
        .run()
      await ensurePublicPreviewImageIfPublished(env.DB, {
        previewImageUrl: existing.previewImageUrl,
        thumbnailUrl: existing.thumbnailUrl,
        docPreviewImageUrl: existing.document?.previewImageUrl || '',
        docThumbnailUrl: existing.document?.thumbnailUrl || '',
        docMediaId: existing.document?.mediaId || '',
        docVisibility: nextDocVisibility,
        publicationStatus: 'published',
        purgeMediaEdgeCache,
        origin: url.origin,
        env,
        ctx,
      })
    } else if (action === 'archive') {
      await env.DB.prepare(
        `UPDATE credentials SET publication_status = 'archived', updated_at = ? WHERE id = ?`
      )
        .bind(now, credId)
        .run()
    } else {
      await env.DB.prepare(
        `UPDATE credentials SET publication_status = 'draft', deleted_at = '', updated_at = ? WHERE id = ?`
      )
        .bind(now, credId)
        .run()
    }

    await recomputeCredentialSmartOrder(env.DB)
    const updated = await readSingleAdminCredential(env.DB, credId)
    await recordCredentialRevision(
      env.DB,
      credId,
      updated,
      `Status changed via ${action}`,
      session?.sub
    )
    await recordAuditLog(env.DB, {
      session,
      request,
      action: `credential.${action}`,
      entityType: 'credential',
      entityId: credId,
      summary: `${action} credential "${updated.officialTitle}"`,
    })
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, credential: updated })
  }

  const revMatch = path.match(/^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)\/revisions$/)
  if (revMatch && request.method === 'GET') {
    const denied = requirePermission(session, 'credentials:read')
    if (denied) return denied
    const { results } = await env.DB.prepare(
      'SELECT * FROM credential_revisions WHERE credential_id = ? ORDER BY created_at DESC LIMIT 40'
    )
      .bind(revMatch[1])
      .all()
    return jsonResponse({
      revisions: (results || []).map((r) => ({
        id: r.id,
        credentialId: r.credential_id,
        changeSummary: r.change_summary,
        actorId: r.actor_id,
        createdAt: r.created_at,
        snapshot: parseJsonObjectSafe(r.snapshot_json),
      })),
    })
  }

  const restoreRevMatch = path.match(
    /^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)\/restore-revision\/([a-zA-Z0-9-]+)$/
  )
  if (restoreRevMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied
    const [, credId, revId] = restoreRevMatch
    const rev = await env.DB.prepare(
      'SELECT * FROM credential_revisions WHERE id = ? AND credential_id = ?'
    )
      .bind(revId, credId)
      .first()
    if (!rev) return jsonResponse({ error: 'Revision not found.' }, 404)

    const snap = parseJsonObjectSafe(rev.snapshot_json)
    const data = validateCredentialInput(snap)
    const now = new Date().toISOString()

    await env.DB.prepare(
      `UPDATE credentials SET
        official_title = ?, public_title = ?, issuing_organization = ?, issuer_url = ?,
        credential_type = ?, category = ?, subject_area = ?, programme_name = ?,
        issue_date = ?, completion_date = ?, expiry_date = ?, date_precision = ?,
        certificate_number = ?, credential_id = ?, verification_url = ?, verification_status = ?,
        verification_notes = ?, short_description = ?, full_description = ?, summary = ?,
        learning_outcomes_json = ?, skills_json = ?, technologies_json = ?,
        professional_relevance = ?, tags_json = ?, related_project_ids_json = ?,
        document_visibility = ?, selected_profile = ?, is_visible = ?, is_featured = ?,
        display_order = ?, seo_title = ?, seo_description = ?, social_description = ?,
        updated_at = ?
       WHERE id = ?`
    )
      .bind(
        data.officialTitle,
        data.publicTitle,
        data.issuingOrganization,
        data.issuerUrl,
        data.credentialType,
        data.category,
        data.subjectArea,
        data.programmeName,
        data.issueDate,
        data.completionDate,
        data.expiryDate,
        data.datePrecision,
        data.certificateNumber,
        data.credentialId,
        data.verificationUrl,
        data.verificationStatus,
        data.verificationNotes,
        data.shortDescription,
        data.fullDescription,
        data.summary,
        JSON.stringify(data.learningOutcomes),
        JSON.stringify(data.skills),
        JSON.stringify(data.technologies),
        data.professionalRelevance,
        JSON.stringify(data.tags),
        JSON.stringify(data.relatedProjectIds),
        data.documentVisibility,
        data.selectedProfile,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.displayOrder,
        data.seoTitle,
        data.seoDescription,
        data.socialDescription,
        now,
        credId
      )
      .run()

    await recomputeCredentialSmartOrder(env.DB)
    const updated = await readSingleAdminCredential(env.DB, credId)
    await recordCredentialRevision(
      env.DB,
      credId,
      updated,
      `Restored revision from ${rev.created_at}`,
      session?.sub
    )
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, credential: updated })
  }

  const singleMatch = path.match(/^\/api\/admin\/credentials\/([a-zA-Z0-9-]+)$/)
  if (singleMatch && request.method === 'GET') {
    const denied = requirePermission(session, 'credentials:read')
    if (denied) return denied
    const cred = await readSingleAdminCredential(env.DB, singleMatch[1])
    if (!cred) return jsonResponse({ error: 'Credential not found.' }, 404)
    return jsonResponse({ credential: cred })
  }

  if (singleMatch && request.method === 'PATCH') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied

    const credId = singleMatch[1]
    const existing = await readSingleAdminCredential(env.DB, credId)
    if (!existing) return jsonResponse({ error: 'Credential not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    // Only owner/publish-permitted roles can publish
    if (parsed.data?.publicationStatus === 'published') {
      const pubDenied = requirePermission(session, 'credentials:publish')
      if (pubDenied) return pubDenied
    }

    let data
    try {
      data = validateCredentialInput({ ...existing, ...parsed.data })
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const now = new Date().toISOString()
    const slug = parsed.data?.slug
      ? await createUniqueTableSlug(env.DB, 'credentials', parsed.data.slug, credId, 'cred')
      : existing.slug
    const publishedAt =
      data.publicationStatus === 'published' ? existing.publishedAt || now : existing.publishedAt
    const hasExplicitDocVisibility = Object.prototype.hasOwnProperty.call(
      parsed.data || {},
      'documentVisibility'
    )
    const finalDocVisibility =
      data.publicationStatus === 'published' &&
      existing.document?.mediaId &&
      data.documentVisibility === 'private' &&
      !hasExplicitDocVisibility
        ? 'public_preview'
        : data.documentVisibility

    await env.DB.prepare(
      `UPDATE credentials SET
        slug = ?, official_title = ?, public_title = ?, issuing_organization = ?, issuer_url = ?,
        credential_type = ?, category = ?, subject_area = ?, programme_name = ?,
        issue_date = ?, completion_date = ?, expiry_date = ?, date_precision = ?,
        certificate_number = ?, credential_id = ?, verification_url = ?, verification_status = ?,
        verification_notes = ?, short_description = ?, full_description = ?, summary = ?,
        learning_outcomes_json = ?, skills_json = ?, technologies_json = ?,
        professional_relevance = ?, tags_json = ?, related_project_ids_json = ?,
        preview_image_url = ?, thumbnail_url = ?, document_visibility = ?, legacy_shape = ?,
        selected_profile = ?, publication_status = ?, is_visible = ?, is_featured = ?,
        display_order = ?, seo_title = ?, seo_description = ?, social_description = ?,
        published_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        slug,
        data.officialTitle,
        data.publicTitle,
        data.issuingOrganization,
        data.issuerUrl,
        data.credentialType,
        data.category,
        data.subjectArea,
        data.programmeName,
        data.issueDate,
        data.completionDate,
        data.expiryDate,
        data.datePrecision,
        data.certificateNumber,
        data.credentialId,
        data.verificationUrl,
        data.verificationStatus,
        data.verificationNotes,
        data.shortDescription,
        data.fullDescription,
        data.summary,
        JSON.stringify(data.learningOutcomes),
        JSON.stringify(data.skills),
        JSON.stringify(data.technologies),
        data.professionalRelevance,
        JSON.stringify(data.tags),
        JSON.stringify(data.relatedProjectIds),
        data.previewImageUrl,
        data.thumbnailUrl,
        finalDocVisibility,
        data.legacyShape,
        data.selectedProfile,
        data.publicationStatus,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.displayOrder,
        data.seoTitle,
        data.seoDescription,
        data.socialDescription,
        publishedAt,
        now,
        credId
      )
      .run()

    await ensurePublicPreviewImageIfPublished(env.DB, {
      previewImageUrl: data.previewImageUrl,
      thumbnailUrl: data.thumbnailUrl,
      docPreviewImageUrl: existing.document?.previewImageUrl || '',
      docThumbnailUrl: existing.document?.thumbnailUrl || '',
      docMediaId: existing.document?.mediaId || '',
      docVisibility: finalDocVisibility,
      publicationStatus: data.publicationStatus,
      purgeMediaEdgeCache,
      origin: url.origin,
      env,
      ctx,
    })

    // Update linked document extracted text if explicitly edited
    if (typeof parsed.data?.extractedText === 'string' && existing.document?.id) {
      await env.DB.prepare(
        `UPDATE credential_documents
         SET extracted_text = ?, extraction_method = 'manual', extraction_status = 'extracted', updated_at = ?
         WHERE id = ?`
      )
        .bind(cleanMultiline(parsed.data.extractedText, 30000), now, existing.document.id)
        .run()
    }

    // Also allow explicit public document visibility on drafts if explicitly configured via PATCH
    if (existing.document?.mediaId && data.publicationStatus !== 'published') {
      const mediaVis = finalDocVisibility === 'private' ? 'private' : 'public'
      const docIds = [
        existing.document.mediaId,
        extractInternalMediaId(existing.document.previewImageUrl),
        extractInternalMediaId(existing.document.thumbnailUrl),
      ].filter(Boolean)
      for (const id of [...new Set(docIds)]) {
        await env.DB.prepare('UPDATE media_files SET visibility = ? WHERE id = ?')
          .bind(mediaVis, id)
          .run()
      }
      if (mediaVis === 'private' && purgeMediaEdgeCache) {
        purgeMediaEdgeCache(url.origin, docIds, env, ctx)
      }
    }

    await recomputeCredentialSmartOrder(env.DB)
    const updated = await readSingleAdminCredential(env.DB, credId)
    await recordCredentialRevision(
      env.DB,
      credId,
      updated,
      cleanSingleLine(parsed.data?.changeSummary, 160) || 'Edited credential details',
      session?.sub
    )
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.update',
      entityType: 'credential',
      entityId: credId,
      summary: `Updated credential "${updated.officialTitle}" (${updated.publicationStatus})`,
    })
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, credential: updated })
  }

  if (singleMatch && request.method === 'DELETE') {
    const denied = requirePermission(session, 'credentials:write')
    if (denied) return denied
    const credId = singleMatch[1]
    const now = new Date().toISOString()
    // Soft delete preserves original credential document & revision history
    await env.DB.prepare(
      `UPDATE credentials SET deleted_at = ?, publication_status = 'archived', updated_at = ? WHERE id = ?`
    )
      .bind(now, now, credId)
      .run()
    await recomputeCredentialSmartOrder(env.DB)
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'credential.soft_delete',
      entityType: 'credential',
      entityId: credId,
      summary: `Archived/soft-deleted credential ${credId} (source file preserved)`,
    })
    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true })
  }

  return null
}
