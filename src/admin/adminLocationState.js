export const ADMIN_TAB_IDS = [
  'overview',
  'ai-keys',
  'hero',
  'about',
  'experience',
  'projects',
  'services',
  'resources',
  'skills',
  'training',
  'credentials',
  'extras',
  'reviews',
  'contact',
  'media',
  'system',
  'security',
]

const ADMIN_TAB_SET = new Set(ADMIN_TAB_IDS)
const ADMIN_NAV_STORAGE_KEY = 'sji-admin-nav-state-v1'
const ADMIN_PANEL_STORAGE_PREFIX = 'sji-admin-panel-v1:'
const ADMIN_SCROLL_STORAGE_PREFIX = 'sji-admin-scroll-v1:'

export function isValidAdminTab(tabId) {
  return typeof tabId === 'string' && ADMIN_TAB_SET.has(tabId)
}

function getSafeStorage(explicitStorage, storageName) {
  if (explicitStorage) return explicitStorage
  if (typeof window === 'undefined') return null
  try {
    return window[storageName] || null
  } catch {
    return null
  }
}

function safeReadJson(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function safeWriteJson(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function readTabFromUrl({ search = '', hash = '' } = {}) {
  try {
    const params = new URLSearchParams(search || '')
    const queryTab = (params.get('tab') || '').trim()
    if (isValidAdminTab(queryTab)) return queryTab
  } catch {
    // Ignore malformed query string
  }

  const rawHash = String(hash || '')
    .replace(/^#/, '')
    .replace(/^tab=/i, '')
    .trim()
  if (isValidAdminTab(rawHash)) return rawHash

  return ''
}

export function readPersistedAdminTab(options = {}) {
  const loc =
    options.location || (typeof window !== 'undefined' ? window.location : null)
  const search = options.search ?? loc?.search ?? ''
  const hash = options.hash ?? loc?.hash ?? ''

  const fromUrl = readTabFromUrl({ search, hash })
  if (fromUrl) return fromUrl

  const sStore = getSafeStorage(options.sessionStorage, 'sessionStorage')
  const fromSession = safeReadJson(sStore, ADMIN_NAV_STORAGE_KEY)?.tab
  if (isValidAdminTab(fromSession)) return fromSession

  const lStore = getSafeStorage(options.localStorage, 'localStorage')
  const fromLocal = safeReadJson(lStore, ADMIN_NAV_STORAGE_KEY)?.tab
  if (isValidAdminTab(fromLocal)) return fromLocal

  return 'overview'
}

export function buildAdminTabUrl(locationLike = {}, tabId = 'overview') {
  const safeTab = isValidAdminTab(tabId) ? tabId : 'overview'
  const pathname = locationLike.pathname || '/admin'
  const params = new URLSearchParams(locationLike.search || '')

  if (safeTab === 'overview') {
    params.delete('tab')
  } else {
    params.set('tab', safeTab)
  }

  const rawHash = String(locationLike.hash || '')
  const strippedHash = rawHash.replace(/^#/, '').replace(/^tab=/i, '').trim()
  const nextHash = isValidAdminTab(strippedHash) ? '' : rawHash

  const qs = params.toString()
  return `${pathname}${qs ? `?${qs}` : ''}${nextHash}`
}

export function persistAdminTabOnly(tabId, storages = {}) {
  const safeTab = isValidAdminTab(tabId) ? tabId : 'overview'
  const payload = { tab: safeTab, updatedAt: Date.now() }
  safeWriteJson(
    getSafeStorage(storages.sessionStorage, 'sessionStorage'),
    ADMIN_NAV_STORAGE_KEY,
    payload
  )
  safeWriteJson(
    getSafeStorage(storages.localStorage, 'localStorage'),
    ADMIN_NAV_STORAGE_KEY,
    payload
  )
}

export function syncAdminTabLocation(tabId, { push = false } = {}) {
  const safeTab = isValidAdminTab(tabId) ? tabId : 'overview'
  persistAdminTabOnly(safeTab)

  if (typeof window === 'undefined' || !window.history) return
  const nextUrl = buildAdminTabUrl(window.location, safeTab)
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`

  if (nextUrl === currentUrl) return

  if (push && typeof window.history.pushState === 'function') {
    window.history.pushState({ adminTab: safeTab }, '', nextUrl)
  } else if (typeof window.history.replaceState === 'function') {
    window.history.replaceState({ adminTab: safeTab }, '', nextUrl)
  }
}

export function readAdminPanelState(panelKey, defaults = {}, storages = {}) {
  const key = `${ADMIN_PANEL_STORAGE_PREFIX}${panelKey}`
  const sStore = getSafeStorage(storages.sessionStorage, 'sessionStorage')
  const lStore = getSafeStorage(storages.localStorage, 'localStorage')

  const sessionData = safeReadJson(sStore, key)
  if (sessionData) {
    return { ...defaults, ...sessionData }
  }

  const localData = safeReadJson(lStore, key)
  if (localData) {
    return { ...defaults, ...localData }
  }

  return { ...defaults }
}

export function writeAdminPanelState(panelKey, patch = {}, storages = {}) {
  const key = `${ADMIN_PANEL_STORAGE_PREFIX}${panelKey}`
  const sStore = getSafeStorage(storages.sessionStorage, 'sessionStorage')
  const lStore = getSafeStorage(storages.localStorage, 'localStorage')

  const existing = safeReadJson(sStore, key) || safeReadJson(lStore, key) || {}
  const merged = { ...existing, ...patch }

  safeWriteJson(sStore, key, merged)
  safeWriteJson(lStore, key, merged)
  return merged
}

export function readAdminScrollY(tabId, storage) {
  const safeTab = isValidAdminTab(tabId) ? tabId : 'overview'
  const store = getSafeStorage(storage, 'sessionStorage')
  if (!store || typeof store.getItem !== 'function') return 0
  try {
    const raw = store.getItem(`${ADMIN_SCROLL_STORAGE_PREFIX}${safeTab}`)
    const parsed = Number.parseInt(raw || '0', 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  } catch {
    return 0
  }
}

export function writeAdminScrollY(tabId, y, storage) {
  const safeTab = isValidAdminTab(tabId) ? tabId : 'overview'
  const store = getSafeStorage(storage, 'sessionStorage')
  if (!store || typeof store.setItem !== 'function') return
  const clamped = Math.max(0, Math.round(Number(y) || 0))
  try {
    store.setItem(`${ADMIN_SCROLL_STORAGE_PREFIX}${safeTab}`, String(clamped))
  } catch {
    // Ignore storage errors
  }
}
