import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { syncProjectPreviewImagesIfNeeded } from '../worker/index.js'
import {
  evaluateFrameHeaders,
  inspectUrlFrameSupport,
  resolvePeerServiceBinding,
} from '../worker/frameCheck.js'
import { createTestEnv } from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('Server-side frame embeddability evaluator', () => {
  it('blocks X-Frame-Options DENY, cross-origin SAMEORIGIN, and CSP frame-ancestors restrictions', () => {
    expect(
      evaluateFrameHeaders({
        status: 200,
        xFrameOptions: 'DENY',
        targetUrl: 'https://df1.sjip.workers.dev/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'x_frame_options_deny' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        xFrameOptions: 'SAMEORIGIN',
        targetUrl: 'https://external.example.com/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'x_frame_options_sameorigin' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        xFrameOptions: 'SAMEORIGIN',
        targetUrl: 'https://sji.sjip.workers.dev/embed',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: true, reason: 'ok' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        csp: "default-src 'self'; frame-ancestors 'none'",
        targetUrl: 'https://df1.sjip.workers.dev/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'csp_frame_ancestors_none' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        csp: "frame-ancestors 'self' https://allowed.example.com",
        targetUrl: 'https://other.example.com/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'csp_frame_ancestors_blocked' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        csp: 'frame-ancestors https://sji.sjip.workers.dev',
        targetUrl: 'https://other.example.com/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: true, reason: 'ok' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        csp: "frame-ancestors 'self' https://sji.sjip.workers.dev",
        targetUrl: 'https://df1.sjip.workers.dev/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: true, reason: 'ok' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        xFrameOptions: 'DENY',
        csp: "frame-ancestors 'self' https://sji.sjip.workers.dev",
        targetUrl: 'https://df1.sjip.workers.dev/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: true, reason: 'ok' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        csp: "frame-ancestors 'self' https://sji.sjip.workers.dev",
        targetUrl: 'https://df1.sjip.workers.dev/',
        requesterOrigin: 'https://evil.example.com',
      })
    ).toEqual({ embeddable: false, reason: 'csp_frame_ancestors_blocked' })

    expect(
      evaluateFrameHeaders({
        status: 502,
        targetUrl: 'https://down.example.com/',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'http_502' })

    expect(
      evaluateFrameHeaders({
        status: 200,
        contentType: 'application/pdf',
        targetUrl: 'https://doc.example.com/file.pdf',
        requesterOrigin: 'https://sji.sjip.workers.dev',
      })
    ).toEqual({ embeddable: false, reason: 'non_html_content' })
  })

  it('falls back from 405 or 404 HEAD to GET cleanly in inspectUrlFrameSupport', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      )

    const result = await inspectUrlFrameSupport(
      'https://fondant-fusion.sjip.workers.dev/',
      'https://sji.sjip.workers.dev',
      mockFetch
    )
    expect(result.embeddable).toBe(true)
    expect(result.status).toBe(200)
    expect(mockFetch).toHaveBeenCalledTimes(2)

    const mockFetch404 = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      )

    const result404 = await inspectUrlFrameSupport(
      'https://fondant-fusion.sjip.workers.dev/',
      'https://sji.sjip.workers.dev',
      mockFetch404
    )
    expect(result404.embeddable).toBe(true)
    expect(result404.status).toBe(200)
    expect(mockFetch404).toHaveBeenCalledTimes(2)
  })

  it('resolves and uses peer Cloudflare Service Bindings for same-account *.workers.dev probes', async () => {
    const df1Binding = {
      fetch: vi.fn(async () =>
        new Response(null, {
          status: 200,
          headers: {
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy': "frame-ancestors 'none'",
          },
        })
      ),
    }
    const fondantBinding = {
      fetch: vi.fn(async () =>
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      ),
    }
    const envWithBindings = {
      PEER_DF1: df1Binding,
      PEER_FONDANT_FUSION: fondantBinding,
    }

    expect(
      resolvePeerServiceBinding(
        'https://df1.sjip.workers.dev/',
        'https://sji.sjip.workers.dev',
        envWithBindings
      )
    ).toBe(df1Binding)
    expect(
      resolvePeerServiceBinding(
        'https://fondant-fusion.sjip.workers.dev/',
        'https://sji.sjip.workers.dev',
        envWithBindings
      )
    ).toBe(fondantBinding)
    expect(
      resolvePeerServiceBinding(
        'https://sji.sjip.workers.dev/',
        'https://sji.sjip.workers.dev',
        envWithBindings
      )
    ).toBeNull()
    expect(
      resolvePeerServiceBinding(
        'https://silachomka.vercel.app/',
        'https://sji.sjip.workers.dev',
        envWithBindings
      )
    ).toBeNull()

    const fallbackFetch = vi.fn(() => {
      throw new Error('global fetch should not be called when peer binding exists')
    })

    const fondantRes = await inspectUrlFrameSupport(
      'https://fondant-fusion.sjip.workers.dev/',
      'https://sji.sjip.workers.dev',
      fallbackFetch,
      envWithBindings
    )
    expect(fondantRes).toEqual({
      embeddable: true,
      status: 200,
      reason: 'ok',
      checkedUrl: 'https://fondant-fusion.sjip.workers.dev/',
    })
    expect(fondantBinding.fetch).toHaveBeenCalledTimes(1)
    expect(fallbackFetch).not.toHaveBeenCalled()

    const df1Res = await inspectUrlFrameSupport(
      'https://df1.sjip.workers.dev/',
      'https://sji.sjip.workers.dev',
      fallbackFetch,
      envWithBindings
    )
    expect(df1Res).toEqual({
      embeddable: false,
      status: 200,
      reason: 'csp_frame_ancestors_none',
      checkedUrl: 'https://df1.sjip.workers.dev/',
    })
    expect(df1Binding.fetch).toHaveBeenCalledTimes(1)
    expect(fallbackFetch).not.toHaveBeenCalled()
  })
})

describe('Portfolio preview endpoint & idempotent D1 preview image sync', () => {
  it('enforces SSRF allowlist on /api/preview-frame-check and probes portfolio project URLs', async () => {
    const { env } = createTestEnv()

    const missingRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/preview-frame-check'),
      env,
      ctx
    )
    expect(missingRes.status).toBe(400)

    const ssrfRes = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Fevil.example.com%2F'
      ),
      env,
      ctx
    )
    expect(ssrfRes.status).toBe(403)

    globalThis.fetch = vi.fn(async (input) => {
      const href = typeof input === 'string' ? input : input.url
      if (href.includes('df1.sjip.workers.dev')) {
        return new Response(null, {
          status: 200,
          headers: {
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy': "frame-ancestors 'none'",
          },
        })
      }
      if (href.includes('fixroom-aun.netlify.app/failing-probe')) {
        return new Response(null, { status: 502 })
      }
      return new Response(null, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    })

    const df1Res = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Fdf1.sjip.workers.dev%2F'
      ),
      env,
      ctx
    )
    expect(df1Res.status).toBe(200)
    expect(df1Res.headers.get('cache-control')).toBe(
      'public, max-age=900, stale-while-revalidate=1800'
    )
    const df1Json = await df1Res.json()
    expect(df1Json.embeddable).toBe(false)
    expect(df1Json.reason).toBe('csp_frame_ancestors_none')

    const silRes = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Fsilachomka.vercel.app'
      ),
      env,
      ctx
    )
    expect(silRes.status).toBe(200)
    expect(silRes.headers.get('cache-control')).toBe(
      'public, max-age=900, stale-while-revalidate=1800'
    )
    const silJson = await silRes.json()
    expect(silJson.embeddable).toBe(true)

    const failingRes = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Ffixroom-aun.netlify.app%2Ffailing-probe'
      ),
      env,
      ctx
    )
    expect(failingRes.status).toBe(200)
    expect(failingRes.headers.get('cache-control')).toBe('no-store')
    const failingJson = await failingRes.json()
    expect(failingJson.embeddable).toBe(false)
    expect(failingJson.status).toBe(502)

    const cachedFailingRes = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Ffixroom-aun.netlify.app%2Ffailing-probe'
      ),
      env,
      ctx
    )
    expect(cachedFailingRes.status).toBe(200)
    expect(cachedFailingRes.headers.get('cache-control')).toBe('no-store')

    const existingRow = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const portfolioWithFondant = JSON.parse(existingRow.data_json)
    portfolioWithFondant.projects.push({
      id: 'project-fondant-fusion',
      title: 'Fondant Fusion',
      liveUrl: 'https://fondant-fusion.sjip.workers.dev/',
      previewImage: '/assets/fondant-fusion-preview.jpg',
      isLive: true,
      status: 'LIVE',
      visible: true,
    })
    await env.DB.prepare('UPDATE portfolio_state SET data_json = ? WHERE id = 1')
      .bind(JSON.stringify(portfolioWithFondant))
      .run()

    const routeBinding = {
      fetch: vi.fn(async () =>
        new Response('<html>fondant</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      ),
    }
    globalThis.fetch = vi.fn(() => {
      throw new Error('global fetch should not be called for binding route test')
    })

    const bindingRouteRes = await worker.fetch(
      new Request(
        'https://sji.sjip.workers.dev/api/preview-frame-check?url=https%3A%2F%2Ffondant-fusion.sjip.workers.dev%2F%3Fprobe%3Dbinding-test'
      ),
      { ...env, PEER_FONDANT_FUSION: routeBinding },
      ctx
    )
    expect(bindingRouteRes.status).toBe(200)
    const bindingRouteJson = await bindingRouteRes.json()
    expect(bindingRouteJson.embeddable).toBe(true)
    expect(bindingRouteJson.status).toBe(200)
    expect(routeBinding.fetch).toHaveBeenCalledTimes(1)
  })

  it('backfills exact preview screenshots onto live projects & extras in D1 while preserving custom uploads', async () => {
    const { env } = createTestEnv()
    await worker.fetch(new Request('https://sji.sjip.workers.dev/api/portfolio'), env, ctx)

    const existingRow = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const parsed = JSON.parse(existingRow.data_json)
    parsed.projects = [
      {
        id: 'df1',
        title: 'DF1',
        liveUrl: 'https://df1.sjip.workers.dev/',
        previewImage: '/assets/df1-preview.jpg',
        isLive: true,
        status: 'LIVE',
      },
      {
        id: 'project-ff',
        title: 'Fondant Fusion',
        liveUrl: 'https://fondant-fusion.sjip.workers.dev/',
        previewImage: '',
        isLive: true,
        status: 'LIVE',
      },
      {
        id: 'silachomka',
        title: 'silachomka',
        liveUrl: 'https://silachomka.vercel.app',
        previewImage: '/media/custom-admin-shot.png',
        isLive: true,
        status: 'LIVE',
      },
      {
        id: 'fixroomaun',
        title: 'FixRoomAUN',
        liveUrl: 'https://fixroom-aun.netlify.app',
        previewImage: '',
        isLive: true,
        status: 'LIVE',
      },
    ]
    parsed.extras = [
      {
        id: 'silachomka-extra',
        title: 'silachomka — Official Artist Home',
        liveUrl: 'https://silachomka.vercel.app',
        previewImage: '',
        isLive: true,
        status: 'LIVE',
      },
    ]

    await env.DB.prepare('UPDATE portfolio_state SET data_json = ? WHERE id = 1')
      .bind(JSON.stringify(parsed))
      .run()
    await env.DB.prepare(
      "DELETE FROM internal_config WHERE key = 'portfolio_project_previews_v1'"
    ).run()

    const didSync = await syncProjectPreviewImagesIfNeeded(env.DB)
    expect(didSync).toBe(true)

    const afterRow = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const afterData = JSON.parse(afterRow.data_json)
    const byId = new Map(afterData.projects.map((p) => [p.id, p]))

    expect(byId.get('df1').previewImage).toBe('/assets/df1-preview.jpg')
    expect(byId.get('project-ff').previewImage).toBe('/assets/fondant-fusion-preview.jpg')
    expect(byId.get('silachomka').previewImage).toBe('/media/custom-admin-shot.png')
    expect(byId.get('fixroomaun').previewImage).toBe('/assets/fixroomaun-preview.jpg')
    expect(afterData.extras[0].previewImage).toBe('/assets/silachomka-preview.jpg')

    // Second run is idempotent no-op
    expect(await syncProjectPreviewImagesIfNeeded(env.DB)).toBe(false)
  })
})
