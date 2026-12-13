import { DEFAULT_PORTFOLIO } from '../src/data/defaultPortfolio.js'

const BLOCKED_CONTENT_TYPES = [
  'application/octet-stream',
  'application/pdf',
  'application/zip',
]

function normalizeOrigin(rawUrl) {
  try {
    return new URL(rawUrl).origin.toLowerCase()
  } catch {
    return ''
  }
}

function parseFrameAncestorsDirective(csp = '') {
  const directives = String(csp || '')
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)

  for (const directive of directives) {
    const match = directive.match(/^frame-ancestors(?:\s+(.*))?$/i)
    if (match) {
      return (match[1] || '')
        .trim()
        .split(/\s+/)
        .map((token) => token.trim())
        .filter(Boolean)
    }
  }
  return null
}

function matchesCspSource(sourceToken = '', requesterOrigin = '') {
  const token = String(sourceToken || '').trim().toLowerCase()
  if (!token || !requesterOrigin) return false
  if (token === '*') return true

  let reqParsed
  try {
    reqParsed = new URL(requesterOrigin)
  } catch {
    return false
  }

  if (token === 'https:' && reqParsed.protocol === 'https:') return true
  if (token === 'http:' && reqParsed.protocol === 'http:') return true

  if (!token.includes('://')) {
    const hostPattern = token.replace(/^\*\./, '')
    if (token.startsWith('*.')) {
      return (
        reqParsed.hostname.toLowerCase() === hostPattern ||
        reqParsed.hostname.toLowerCase().endsWith(`.${hostPattern}`)
      )
    }
    return reqParsed.host.toLowerCase() === token || reqParsed.hostname.toLowerCase() === token
  }

  try {
    const tokenUrl = new URL(token)
    return tokenUrl.origin.toLowerCase() === reqParsed.origin.toLowerCase()
  } catch {
    return false
  }
}

export function evaluateFrameHeaders({
  status = 200,
  xFrameOptions = '',
  csp = '',
  contentType = '',
  targetUrl = '',
  requesterOrigin = '',
} = {}) {
  const numericStatus = Number(status || 0)
  if (numericStatus < 200 || numericStatus >= 400) {
    return { embeddable: false, reason: `http_${numericStatus || 0}` }
  }

  const ctLower = String(contentType || '').toLowerCase()
  if (BLOCKED_CONTENT_TYPES.some((blocked) => ctLower.includes(blocked))) {
    return { embeddable: false, reason: 'non_html_content' }
  }

  const targetOrigin = normalizeOrigin(targetUrl)
  const reqOrigin = normalizeOrigin(requesterOrigin)

  // Per W3C CSP3 §8.1, when `frame-ancestors` is present it supersedes X-Frame-Options.
  const frameAncestors = parseFrameAncestorsDirective(csp)
  if (frameAncestors) {
    if (frameAncestors.length === 0 || frameAncestors.some((t) => t.toLowerCase() === "'none'")) {
      return { embeddable: false, reason: 'csp_frame_ancestors_none' }
    }

    const allowed = frameAncestors.some((token) => {
      const lower = token.toLowerCase()
      if (lower === "'self'") {
        return Boolean(targetOrigin && reqOrigin && targetOrigin === reqOrigin)
      }
      return matchesCspSource(token, reqOrigin)
    })

    if (!allowed) {
      return { embeddable: false, reason: 'csp_frame_ancestors_blocked' }
    }

    return { embeddable: true, reason: 'ok' }
  }

  const xfo = String(xFrameOptions || '').trim().toUpperCase()
  if (xfo) {
    if (xfo.includes('DENY')) {
      return { embeddable: false, reason: 'x_frame_options_deny' }
    }
    if (xfo.includes('SAMEORIGIN')) {
      if (!targetOrigin || !reqOrigin || targetOrigin !== reqOrigin) {
        return { embeddable: false, reason: 'x_frame_options_sameorigin' }
      }
    }
    if (xfo.startsWith('ALLOW-FROM')) {
      const allowed = xfo.replace(/^ALLOW-FROM\s+/i, '').trim()
      if (normalizeOrigin(allowed) !== reqOrigin) {
        return { embeddable: false, reason: 'x_frame_options_allow_from' }
      }
    }
  }

  return { embeddable: true, reason: 'ok' }
}

export function parseWorkersDevHostname(hostname = '') {
  const cleanHost = String(hostname || '').trim().toLowerCase()
  const parts = cleanHost.split('.').filter(Boolean)
  if (parts.length !== 4 || parts[2] !== 'workers' || parts[3] !== 'dev') {
    return null
  }
  return {
    workerName: parts[0],
    accountSubdomain: parts[1],
  }
}

export function resolvePeerServiceBinding(targetUrl, requesterOrigin, env = null) {
  if (!env || typeof env !== 'object') return null

  let parsedTarget
  let parsedRequester
  try {
    parsedTarget = new URL(String(targetUrl || '').trim())
    parsedRequester = new URL(String(requesterOrigin || '').trim())
  } catch {
    return null
  }

  const targetMeta = parseWorkersDevHostname(parsedTarget.hostname)
  const requesterMeta = parseWorkersDevHostname(parsedRequester.hostname)
  if (!targetMeta || !requesterMeta) return null
  if (targetMeta.accountSubdomain !== requesterMeta.accountSubdomain) return null
  if (targetMeta.workerName === requesterMeta.workerName) return null

  const bindingKey = `PEER_${targetMeta.workerName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
  const candidate = env[bindingKey]
  return typeof candidate?.fetch === 'function' ? candidate : null
}

export async function inspectUrlFrameSupport(
  targetUrl,
  requesterOrigin,
  fetchImpl = fetch,
  env = null
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  const peerBinding = resolvePeerServiceBinding(targetUrl, requesterOrigin, env)

  const probe = async (method) => {
    if (peerBinding) {
      return peerBinding.fetch(
        new Request(targetUrl, {
          method,
          redirect: 'follow',
          headers: {
            'User-Agent': 'SJI-Portfolio-PreviewProbe/1.0',
          },
        })
      )
    }

    const res = await fetchImpl(targetUrl, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'SJI-Portfolio-PreviewProbe/1.0',
      },
    })
    return res
  }

  try {
    let res = await probe('HEAD')
    if (res.status === 405 || res.status === 501 || res.status === 403 || res.status === 404) {
      await res.body?.cancel?.().catch(() => {})
      res = await probe('GET')
    }
    await res.body?.cancel?.().catch(() => {})

    const evaluation = evaluateFrameHeaders({
      status: res.status,
      xFrameOptions: res.headers.get('x-frame-options') || '',
      csp: res.headers.get('content-security-policy') || '',
      contentType: res.headers.get('content-type') || '',
      targetUrl: res.url || targetUrl,
      requesterOrigin,
    })

    return {
      embeddable: evaluation.embeddable,
      status: res.status,
      reason: evaluation.reason,
      checkedUrl: targetUrl,
    }
  } catch {
    return {
      embeddable: false,
      status: 0,
      reason: 'unreachable',
      checkedUrl: targetUrl,
    }
  } finally {
    clearTimeout(timer)
  }
}

function collectAllowedUrls(portfolioData = {}) {
  const urls = new Set()
  const sources = [portfolioData, DEFAULT_PORTFOLIO]

  for (const source of sources) {
    if (!source || typeof source !== 'object') continue
    for (const proj of source.projects || []) {
      for (const raw of [proj?.liveUrl, proj?.embedUrl, proj?.url]) {
        if (typeof raw === 'string' && /^https?:\/\//i.test(raw.trim())) {
          urls.add(raw.trim())
        }
      }
    }
    for (const extra of source.extras || []) {
      for (const raw of [extra?.liveUrl, extra?.ctaHref]) {
        if (typeof raw === 'string' && /^https?:\/\//i.test(raw.trim())) {
          urls.add(raw.trim())
        }
      }
    }
  }

  return Array.from(urls)
}

export function isAllowedPortfolioPreviewUrl(targetUrl, portfolioData = {}) {
  let parsedTarget
  try {
    parsedTarget = new URL(String(targetUrl || '').trim())
  } catch {
    return false
  }
  if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
    return false
  }

  const allowedList = collectAllowedUrls(portfolioData)
  for (const rawAllowed of allowedList) {
    try {
      const parsedAllowed = new URL(rawAllowed)
      if (parsedAllowed.origin.toLowerCase() === parsedTarget.origin.toLowerCase()) {
        return true
      }
    } catch {
      // Ignore malformed entry
    }
  }

  return false
}
