import { DatabaseSync } from 'node:sqlite'
import crypto from 'node:crypto'

export function createD1TestDb() {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = OFF;')

  const makeStatement = (sql, params = []) => {
    const stmt = {
      _sql: sql,
      _params: params,
      bind(...args) {
        const normalized = args.map((v) =>
          v instanceof ArrayBuffer ? new Uint8Array(v) : v
        )
        return makeStatement(sql, normalized)
      },
      async first(colName = null) {
        const prepared = raw.prepare(sql)
        const row = prepared.get(...params)
        if (!row) return null
        return colName ? row[colName] : row
      },
      async all() {
        const prepared = raw.prepare(sql)
        const results = prepared.all(...params)
        return { results, success: true }
      },
      async run() {
        const prepared = raw.prepare(sql)
        const info = prepared.run(...params)
        return {
          success: true,
          meta: {
            changes: Number(info?.changes || 0),
            last_row_id: Number(info?.lastInsertRowid || 0),
          },
        }
      },
    }
    return stmt
  }

  return {
    raw,
    prepare(sql) {
      return makeStatement(sql, [])
    },
    async batch(statements) {
      const out = []
      raw.exec('BEGIN;')
      try {
        for (const st of statements) {
          if (/\bSELECT\b|\bPRAGMA\b/i.test(st._sql.trim().split(/\s+/)[0])) {
            out.push(await st.all())
          } else {
            out.push(await st.run())
          }
        }
        raw.exec('COMMIT;')
        return out
      } catch (err) {
        raw.exec('ROLLBACK;')
        throw err
      }
    },
  }
}

export function makeTestPasswordHash(password) {
  const salt = crypto.randomBytes(16)
  const derived = crypto.pbkdf2Sync(password, salt, 10000, 32, 'sha256')
  const b64 = (buf) =>
    Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  return `pbkdf2_sha256$10000$${b64(salt)}$${b64(derived)}`
}

export function createTestEnv(overrides = {}) {
  const db = createD1TestDb()
  const adminPassword = 'TestOwnerPassword!2026'
  return {
    adminPassword,
    env: {
      DB: db,
      ADMIN_PASSWORD_HASH: makeTestPasswordHash(adminPassword),
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long',
      ASSETS: {
        async fetch() {
          return new Response(
            '<!doctype html><html><head><title>Test</title><meta name="description" content="desc"><meta name="author" content="a"><meta name="keywords" content="k"><meta name="robots" content="index, follow"><link rel="canonical" href="https://sji.sjip.workers.dev/"><meta property="og:type" content="website"><meta property="og:url" content="https://sji.sjip.workers.dev/"><meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:site_name" content="s"><meta property="og:image" content="i"><meta property="og:image:secure_url" content="i"><meta property="og:image:alt" content="a"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:url" content="u"><meta name="twitter:title" content="t"><meta name="twitter:description" content="d"><meta name="twitter:image" content="i"><meta name="twitter:image:alt" content="a"><link rel="alternate" type="application/json+oembed" href="o"><script id="sji-structured-data" type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
        },
      },
      ...overrides,
    },
  }
}

export async function loginTestAdmin(worker, env, { email = '', password } = {}) {
  const req = new Request('https://sji.sjip.workers.dev/api/admin/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://sji.sjip.workers.dev',
    },
    body: JSON.stringify(email ? { email, password } : { password }),
  })
  const res = await worker.fetch(req, env, { waitUntil() {} })
  const cookie = res.headers.get('Set-Cookie')?.split(';')[0] || ''
  return { res, cookie }
}

export function makeAdminRequest(path, { method = 'GET', cookie = '', body = null, headers = {} } = {}) {
  const init = {
    method,
    headers: {
      Origin: 'https://sji.sjip.workers.dev',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body && typeof body === 'object' && !(body instanceof Uint8Array)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...headers,
    },
  }
  if (body !== null) {
    init.body =
      body instanceof Uint8Array || typeof body === 'string'
        ? body
        : JSON.stringify(body)
  }
  return new Request(`https://sji.sjip.workers.dev${path}`, init)
}
