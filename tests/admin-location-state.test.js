import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import {
  buildAdminTabUrl,
  readAdminPanelState,
  readAdminScrollY,
  readPersistedAdminTab,
  writeAdminPanelState,
  writeAdminScrollY,
} from '../src/admin/adminLocationState.js'
import { createTestEnv } from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

describe('Admin location and tab persistence utilities', () => {
  it('resolves persisted tab in priority order (?tab= > #hash > sessionStorage > localStorage > overview)', () => {
    const sessionStorage = createMemoryStorage({
      'sji-admin-nav-state-v1': JSON.stringify({ tab: 'services' }),
    })
    const localStorage = createMemoryStorage({
      'sji-admin-nav-state-v1': JSON.stringify({ tab: 'media' }),
    })

    expect(
      readPersistedAdminTab({
        search: '?tab=credentials',
        hash: '#projects',
        sessionStorage,
        localStorage,
      })
    ).toBe('credentials')

    expect(
      readPersistedAdminTab({
        search: '',
        hash: '#projects',
        sessionStorage,
        localStorage,
      })
    ).toBe('projects')

    expect(
      readPersistedAdminTab({
        search: '?tab=invalid-tab',
        hash: '#also-invalid',
        sessionStorage,
        localStorage,
      })
    ).toBe('services')

    expect(
      readPersistedAdminTab({
        search: '',
        hash: '',
        sessionStorage: createMemoryStorage(),
        localStorage,
      })
    ).toBe('media')

    expect(
      readPersistedAdminTab({
        search: '',
        hash: '',
        sessionStorage: createMemoryStorage(),
        localStorage: createMemoryStorage(),
      })
    ).toBe('overview')

    expect(
      readPersistedAdminTab({
        search: '?tab=unknown',
        hash: '',
        sessionStorage: createMemoryStorage({ 'sji-admin-nav-state-v1': '{bad-json' }),
        localStorage: createMemoryStorage(),
      })
    ).toBe('overview')
  })

  it('builds admin URLs preserving custom ADMIN_PATH and unrelated query params', () => {
    expect(
      buildAdminTabUrl(
        { pathname: '/secret-studio', search: '?view=compact', hash: '' },
        'credentials'
      )
    ).toBe('/secret-studio?view=compact&tab=credentials')

    expect(
      buildAdminTabUrl(
        {
          pathname: '/secret-studio',
          search: '?view=compact&tab=credentials',
          hash: '#credentials',
        },
        'overview'
      )
    ).toBe('/secret-studio?view=compact')
  })

  it('reads, merges, and survives malformed panel state cleanly', () => {
    const sessionStorage = createMemoryStorage({
      'sji-admin-panel-v1:broken': '{not-valid-json',
    })
    const localStorage = createMemoryStorage({
      'sji-admin-panel-v1:services': JSON.stringify({ subTab: 'orders' }),
    })

    expect(
      readAdminPanelState(
        'broken',
        { statusFilter: 'all', search: '' },
        { sessionStorage, localStorage }
      )
    ).toEqual({ statusFilter: 'all', search: '' })

    expect(
      readAdminPanelState(
        'services',
        { subTab: 'catalogue', selectedServiceId: '' },
        { sessionStorage, localStorage }
      )
    ).toEqual({ subTab: 'orders', selectedServiceId: '' })

    const updated = writeAdminPanelState(
      'credentials',
      { statusFilter: 'draft', selectedId: 'cred-1' },
      { sessionStorage, localStorage }
    )
    expect(updated).toEqual({ statusFilter: 'draft', selectedId: 'cred-1' })

    expect(
      readAdminPanelState(
        'credentials',
        { statusFilter: 'all', selectedId: '', activeProfileTab: 'A' },
        { sessionStorage, localStorage }
      )
    ).toEqual({
      statusFilter: 'draft',
      selectedId: 'cred-1',
      activeProfileTab: 'A',
    })
  })

  it('persists and clamps admin scroll Y per tab', () => {
    const sessionStorage = createMemoryStorage()
    writeAdminScrollY('credentials', 642.7, sessionStorage)
    writeAdminScrollY('projects', -20, sessionStorage)

    expect(readAdminScrollY('credentials', sessionStorage)).toBe(643)
    expect(readAdminScrollY('projects', sessionStorage)).toBe(0)
    expect(readAdminScrollY('missing-tab', sessionStorage)).toBe(0)
  })
})

describe('Worker /admin shell boot hardening', () => {
  it('serves GET /admin and GET /admin?tab=credentials with admin boot flag and no manifest hijack link', async () => {
    const { env } = createTestEnv()
    const baseHtml = `<!doctype html><html><head><title>Portfolio</title><meta name="robots" content="index, follow" /><link rel="manifest" href="/site.webmanifest" /></head><body><div id="root"></div></body></html>`

    env.ASSETS = {
      async fetch() {
        return new Response(baseHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      },
    }

    for (const targetUrl of [
      'https://sji.sjip.workers.dev/admin',
      'https://sji.sjip.workers.dev/admin?tab=credentials',
    ]) {
      const res = await worker.fetch(new Request(targetUrl), env, ctx)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('X-Robots-Tag')).toContain('noindex')
      const html = await res.text()
      expect(html).toContain('window.__PORTFOLIO_ADMIN_ROUTE__=true;')
      expect(html).toContain('Portfolio Studio — Admin')
      expect(html).not.toContain('rel="manifest"')
    }
  })
})
