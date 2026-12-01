import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

describe('Security, RBAC Authorization & SEO Boundaries', () => {
  it('blocks unauthenticated access to all admin endpoints and enforces RBAC roles', async () => {
    const { env, adminPassword } = createTestEnv()

    const protectedPaths = [
      '/api/admin/services',
      '/api/admin/orders',
      '/api/admin/enquiries',
      '/api/admin/customers',
      '/api/admin/resources',
      '/api/admin/credentials',
      '/api/admin/audit-logs',
      '/api/admin/users',
      '/api/admin/system/backup',
    ]

    for (const p of protectedPaths) {
      const res = await worker.fetch(new Request(`https://sji.sjip.workers.dev${p}`), env, ctx)
      expect(res.status).toBe(401)
    }

    // Owner creates an editor user
    const { cookie: ownerCookie } = await loginTestAdmin(worker, env, {
      password: adminPassword,
    })
    const createUserRes = await worker.fetch(
      makeAdminRequest('/api/admin/users', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          email: 'editor@example.com',
          displayName: 'Content Editor',
          role: 'editor',
          password: 'EditorStrongPassword!2026',
        },
      }),
      env,
      ctx
    )
    expect(createUserRes.status).toBe(201)

    // Editor logs in
    const { cookie: editorCookie } = await loginTestAdmin(worker, env, {
      email: 'editor@example.com',
      password: 'EditorStrongPassword!2026',
    })
    expect(editorCookie).toContain('sji_admin_session=')

    // Editor CANNOT manage users or read orders or resources
    const editorUsers = await worker.fetch(
      makeAdminRequest('/api/admin/users', { cookie: editorCookie }),
      env,
      ctx
    )
    expect(editorUsers.status).toBe(403)

    const editorOrders = await worker.fetch(
      makeAdminRequest('/api/admin/orders', { cookie: editorCookie }),
      env,
      ctx
    )
    expect(editorOrders.status).toBe(403)

    const editorResources = await worker.fetch(
      makeAdminRequest('/api/admin/resources', { cookie: editorCookie }),
      env,
      ctx
    )
    expect(editorResources.status).toBe(403)

    // Editor CAN create draft credential, CANNOT publish it
    const credRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials', {
        method: 'POST',
        cookie: editorCookie,
        body: { officialTitle: 'Editor Draft Cert' },
      }),
      env,
      ctx
    )
    expect(credRes.status).toBe(201)
    const { credential } = await credRes.json()

    const pubAttempt = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${credential.id}/publish`, {
        method: 'POST',
        cookie: editorCookie,
      }),
      env,
      ctx
    )
    expect(pubAttempt.status).toBe(403)
  })

  it('excludes drafts and private order routes from public SEO endpoints', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // Create 1 draft service + 1 published service
    await worker.fetch(
      makeAdminRequest('/api/admin/services', {
        method: 'POST',
        cookie,
        body: { title: 'Secret Draft Service', publicationStatus: 'draft' },
      }),
      env,
      ctx
    )
    await worker.fetch(
      makeAdminRequest('/api/admin/services', {
        method: 'POST',
        cookie,
        body: { title: 'Public API Engineering', publicationStatus: 'published' },
      }),
      env,
      ctx
    )

    const sitemap = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/sitemap.xml'), env, ctx)
    ).text()
    expect(sitemap).toContain('/services/public-api-engineering')
    expect(sitemap).not.toContain('secret-draft-service')

    const robots = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/robots.txt'), env, ctx)
    ).text()
    expect(robots).toContain('Disallow: /orders/')
    expect(robots).toContain('Disallow: /admin')

    const orderPage = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/orders/sample-secret-token-123'),
      env,
      ctx
    )
    expect(orderPage.headers.get('X-Robots-Tag')).toContain('noindex')
  })
})
