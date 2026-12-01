import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import { computePricingIntelligence } from '../worker/resources.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

describe('Business Resource Register & Pricing Intelligence', () => {
  it('allocates direct, percentage, and general operating costs without double counting', () => {
    const res = computePricingIntelligence({
      services: [
        { id: 's1', title: 'API Build', currency: 'USD', base_price_minor: 150000, pricing_model: 'fixed' },
        { id: 's2', title: 'QA Audit', currency: 'USD', base_price_minor: 80000, pricing_model: 'fixed' },
      ],
      resources: [
        {
          id: 'r1',
          name: 'Cloudflare Workers Paid',
          category: 'hosting',
          currency: 'USD',
          cost_minor: 500, // $5/mo
          billing_frequency: 'monthly',
          status: 'active',
          is_general_operating: 0,
        },
        {
          id: 'r2',
          name: 'Domain Renewal',
          category: 'domain',
          currency: 'USD',
          cost_minor: 1200, // $12/yr => $1/mo
          billing_frequency: 'annual',
          status: 'active',
          is_general_operating: 1,
        },
      ],
      allocations: [
        { resource_id: 'r1', service_id: 's1', allocation_method: 'percentage', allocation_percent: 80 },
        { resource_id: 'r1', service_id: 's2', allocation_method: 'percentage', allocation_percent: 80 }, // >100% scaled proportionally to 50/50!
      ],
      marginConfigs: [
        {
          service_id: '__default__',
          target_margin_percent: 50,
          overhead_buffer_percent: 0,
          estimated_hours: 10,
          hourly_labor_rate_minor: 5000, // $50/hr => $500 labor
        },
      ],
    })

    const s1 = res.recommendations.find((r) => r.serviceId === 's1')
    const s2 = res.recommendations.find((r) => r.serviceId === 's2')
    // Total allocated from r1 ($5 = 500c) across s1 and s2 must equal 500c (no double counting!)
    expect(s1.allocatedOperatingMonthlyMinor + s2.allocatedOperatingMonthlyMinor).toBe(600) // 500 + 100 general
    expect(s1.laborEstimateMinor).toBe(50000)
    expect(s1.suggestedMinimumPriceMinor).toBeGreaterThan(100000)
    expect(s1.assumptions.autoMutatesPublishedPrice).toBe(false)
  })

  it('never alters published service prices when resources are recorded or updated via Admin API', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const svcRes = await worker.fetch(
      makeAdminRequest('/api/admin/services', {
        method: 'POST',
        cookie,
        body: {
          title: 'Backend System Design',
          pricingModel: 'fixed',
          currency: 'USD',
          basePriceMinor: 200000,
          publicationStatus: 'published',
        },
      }),
      env,
      ctx
    )
    const { service } = await svcRes.json()

    const rRes = await worker.fetch(
      makeAdminRequest('/api/admin/resources', {
        method: 'POST',
        cookie,
        body: {
          name: 'Enterprise GPU Cluster',
          category: 'hosting',
          costMinor: 500000, // $5000/mo
          currency: 'USD',
          billingFrequency: 'monthly',
          isGeneralOperating: true,
        },
      }),
      env,
      ctx
    )
    expect(rRes.status).toBe(201)

    const pubSvc = await (
      await worker.fetch(new Request(`https://sji.sjip.workers.dev/api/services/${service.slug}`), env, ctx)
    ).json()
    expect(pubSvc.service.basePriceMinor).toBe(200000)
  })
})
