import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import {
  computeLearningMultiplier,
  parseBudgetTextToUsdMinor,
} from '../worker/pricingEngine.js'
import {
  SERVICE_OPTION_TREES,
  buildDefaultOptionSelections,
  flattenActiveOptionSteps,
  getServiceOptionTree,
  resolveActiveOptionNodes,
} from '../src/data/serviceOptionTrees.js'
import {
  BUSINESS_RESOURCES_SEED,
  SERVICE_CATEGORIES_SEED,
  SERVICES_CATALOG_SEED,
} from '../src/data/servicesCatalogSeed.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

describe('Comprehensive Services Catalogue, Self-Learning Dynamic Pricing & Universal Payments', () => {
  it('computes bounded self-learning demand multipliers and parses multi-currency client budgets', () => {
    const now = new Date().toISOString()

    // Strong paid conversion + higher willingness-to-pay -> learns upward
    const highDemand = computeLearningMultiplier({
      currentPriceMinor: 50000,
      openOrdersCount: 6,
      signals: [
        { signal_type: 'view', created_at: now, weight: 1 },
        { signal_type: 'order_created', observed_amount_minor: 65000, created_at: now, weight: 1 },
        { signal_type: 'order_paid', observed_amount_minor: 65000, created_at: now, weight: 1.5 },
        { signal_type: 'order_paid', observed_amount_minor: 70000, created_at: now, weight: 1.5 },
        { signal_type: 'quote_accepted', observed_amount_minor: 72000, created_at: now, weight: 1.2 },
      ],
    })
    expect(highDemand.multiplier).toBeGreaterThan(1.03)
    expect(highDemand.multiplier).toBeLessThanOrEqual(1.22)

    // Many views + declined quotes + lower client budgets -> calibrates gently downward
    const softDemand = computeLearningMultiplier({
      currentPriceMinor: 100000,
      openOrdersCount: 0,
      signals: [
        ...Array.from({ length: 22 }, () => ({ signal_type: 'view', created_at: now, weight: 1 })),
        { signal_type: 'quote_declined', created_at: now, weight: 1 },
        { signal_type: 'quote_declined', created_at: now, weight: 1 },
        { signal_type: 'quote_budget', observed_amount_minor: 70000, created_at: now, weight: 1 },
      ],
    })
    expect(softDemand.multiplier).toBeLessThan(0.98)
    expect(softDemand.multiplier).toBeGreaterThanOrEqual(0.88)

    // Multi-currency budget text parsing
    expect(parseBudgetTextToUsdMinor('$400 - $800')).toBe(60000)
    expect(parseBudgetTextToUsdMinor('₦1,550,000', { USD: 1, NGN: 1550 })).toBe(100000)
    expect(parseBudgetTextToUsdMinor('£790', { USD: 1, GBP: 0.79 })).toBe(100000)
  })

  it('auto-seeds all 8 categories, 31 comprehensive services, and 32 business resources with compiled prices', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const pubRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/services'),
      env,
      ctx
    )
    expect(pubRes.status).toBe(200)
    const pubData = await pubRes.json()
    expect(pubData.categories.length).toBe(SERVICE_CATEGORIES_SEED.length)
    expect(pubData.services.length).toBe(SERVICES_CATALOG_SEED.length)
    expect(pubData.fx?.rates?.NGN).toBeGreaterThan(0)

    // Every service has compiled positive prices, plain-English summary, and full 5-tier Micro -> Grand Enterprise spectrum
    for (const svc of pubData.services) {
      expect(svc.basePriceMinor).toBeGreaterThan(0)
      expect(svc.plainEnglishSummary.length).toBeGreaterThan(15)
      expect(svc.packages.length).toBe(5)
      expect(svc.autoPricingEnabled).toBe(true)
      const firstPkg = svc.packages[0]
      const lastPkg = svc.packages[svc.packages.length - 1]
      expect(firstPkg.priceMinor).toBeGreaterThan(0)
      expect(lastPkg.priceMinor).toBeGreaterThan(firstPkg.priceMinor * 3)
      expect(svc.minPriceMinor).toBe(firstPkg.priceMinor)
      expect(svc.maxPriceMinor).toBe(lastPkg.priceMinor)
    }

    // All 32 resources and their allocations are pre-populated in Admin Resource Register
    const adminRes = await worker.fetch(
      makeAdminRequest('/api/admin/resources', { cookie }),
      env,
      ctx
    )
    expect(adminRes.status).toBe(200)
    const adminData = await adminRes.json()
    expect(adminData.resources.length).toBe(BUSINESS_RESOURCES_SEED.length)
    expect(adminData.allocations.length).toBeGreaterThan(20)
    expect(adminData.intelligence.summary.activeResourceCount).toBe(BUSINESS_RESOURCES_SEED.length)
  })

  it('recompiles prices dynamically when market strategy/resources/signals change while preserving historical order snapshots', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const initialPub = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/services'), env, ctx)
    ).json()
    const webSvc = initialPub.services.find((s) => s.slug === 'business-website-landing-page')
    expect(webSvc).toBeTruthy()
    const standardPkg = webSvc.packages.find((p) => p.isRecommended)

    // Place a multi-currency order in NGN before any price sync
    const orderRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: webSvc.id,
          packageId: standardPkg.id,
          displayCurrency: 'NGN',
          paymentArrangement: 'deposit',
          customerName: 'Tunde Bakare',
          customerEmail: 'tunde@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    expect(orderRes.status).toBe(201)
    const { order } = await orderRes.json()
    expect(order.currency).toBe('NGN')
    expect(order.totalMinor).toBeGreaterThan(0)
    expect(order.depositDueMinor).toBeLessThan(order.totalMinor)

    // Switch pricing engine strategy to 'premium' and sync without network AI
    const cfgRes = await worker.fetch(
      makeAdminRequest('/api/admin/pricing/config', {
        method: 'PUT',
        cookie,
        body: { strategy: 'premium', marketWeight: 0.85, maxStepChangePct: 40 },
      }),
      env,
      ctx
    )
    expect(cfgRes.status).toBe(200)

    const syncRes = await worker.fetch(
      makeAdminRequest('/api/admin/pricing/sync', {
        method: 'POST',
        cookie,
        body: { runAiResearch: false, refreshFx: false, applyPrices: true, ignoreStepClamp: true },
      }),
      env,
      ctx
    )
    expect(syncRes.status).toBe(200)
    const syncData = await syncRes.json()
    expect(syncData.servicesEvaluated).toBe(SERVICES_CATALOG_SEED.length)
    expect(syncData.servicesUpdated).toBeGreaterThan(0)

    // Live service price rose under premium strategy
    const afterPub = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/services'), env, ctx)
    ).json()
    const updatedWebSvc = afterPub.services.find((s) => s.slug === 'business-website-landing-page')
    expect(updatedWebSvc.basePriceMinor).toBeGreaterThan(webSvc.basePriceMinor)

    // Historical NGN order total remains 100% locked & immutable
    const tracked = await (
      await worker.fetch(
        new Request(`https://sji.sjip.workers.dev/api/orders/track/${order.trackingToken}`),
        env,
        ctx
      )
    ).json()
    expect(tracked.order.totalMinor).toBe(order.totalMinor)
    expect(tracked.order.currency).toBe('NGN')

    // Scheduled cron trigger runs cleanly without error
    await worker.scheduled({}, env, ctx)
  })

  it('encrypts payment gateway vault secrets, supports all direct payment methods, proof receipt upload & crypto webhook', async () => {
    const coinbaseWebhookSecret = 'whsec_cb_test_99999'
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // 1. Save encrypted online keys + direct payout details via Admin Payment Vault
    const saveCfg = await worker.fetch(
      makeAdminRequest('/api/admin/payments/config', {
        method: 'PUT',
        cookie,
        body: {
          coinbaseApiKey: 'cb_live_secret_super_token_1234',
          coinbaseWebhookSecret,
          paypalClientId: 'pp_client_secret_123456',
          paypalClientSecret: 'pp_secret_abcdef7890',
          directProfiles: {
            bankTransfer: {
              localBankName: 'GTBank',
              localAccountName: 'Samuel Silachomka John-Ibro',
              localAccountNumber: '0123456789',
              localCurrency: 'NGN',
            },
            mobileMoney: {
              opayOrPalmpay: 'OPay 8012345678',
            },
            cryptoDirect: {
              usdtTrc20: 'TTestWalletAddress1234567890',
            },
          },
        },
      }),
      env,
      ctx
    )
    expect(saveCfg.status).toBe(200)
    const cfgBody = await saveCfg.json()
    expect(cfgBody.gateways.coinbase_commerce.configured).toBe(true)
    expect(cfgBody.gateways.paypal.configured).toBe(true)
    // Raw secrets MUST NEVER be returned in Admin or Public endpoints
    expect(JSON.stringify(cfgBody)).not.toContain('cb_live_secret_super_token_1234')
    expect(JSON.stringify(cfgBody)).not.toContain('pp_secret_abcdef7890')

    const pubProviders = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/payments/providers'), env, ctx)
    ).json()
    expect(pubProviders.providers.paypal.configured).toBe(true)
    expect(pubProviders.providers.coinbase_commerce.configured).toBe(true)
    expect(pubProviders.providers.mobile_money.configured).toBe(true)
    expect(pubProviders.providers.crypto_direct.configured).toBe(true)
    expect(pubProviders.directProfiles.bankTransfer.localBankName).toBe('GTBank')
    expect(JSON.stringify(pubProviders)).not.toContain('cb_live_secret_super_token_1234')

    // 2. Create order and pay via mobile_money + submit customer receipt proof (valid PNG magic header)
    const svcs = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/services'), env, ctx)
    ).json()
    const svc = svcs.services[0]

    const ordRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: svc.id,
          packageId: svc.packages[0].id,
          paymentArrangement: 'full',
          customerName: 'Amaka Nwosu',
          customerEmail: 'amaka@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    const { order } = await ordRes.json()

    const initPay = await worker.fetch(
      makeAdminRequest('/api/payments/initiate', {
        method: 'POST',
        body: {
          orderReference: order.orderReference,
          trackingToken: order.trackingToken,
          provider: 'mobile_money',
        },
      }),
      env,
      ctx
    )
    expect(initPay.status).toBe(200)
    const { payment } = await initPay.json()
    expect(payment.status).toBe('pending')
    expect(payment.instructionsText).toContain('OPay 8012345678')

    // Minimal valid 1x1 PNG header bytes
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ])
    const proofRes = await worker.fetch(
      makeAdminRequest('/api/payments/submit-proof', {
        method: 'POST',
        body: {
          trackingToken: order.trackingToken,
          paymentId: payment.id,
          transferReference: 'OPAY-TX-998877',
          senderNote: 'Sent via OPay wallet',
          receiptMimeType: 'image/png',
          receiptFilename: 'opay-receipt.png',
          receiptBase64: Buffer.from(pngBytes).toString('base64'),
        },
      }),
      env,
      ctx
    )
    expect(proofRes.status).toBe(200)
    const proofData = await proofRes.json()
    expect(proofData.receiptUploaded).toBe(true)

    // 3. Coinbase Commerce HMAC-SHA256 webhook verifies signature & reconciles order idempotently
    const cbPayload = JSON.stringify({
      event: {
        id: 'evt_cb_001',
        type: 'charge:confirmed',
        data: {
          code: 'CB-CODE-1',
          pricing: { local: { amount: (order.totalMinor / 100).toFixed(2), currency: order.currency } },
          metadata: { paymentId: payment.id },
        },
      },
    })
    const cbSig = crypto
      .createHmac('sha256', coinbaseWebhookSecret)
      .update(cbPayload)
      .digest('hex')

    const cbHook = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/webhooks/payments/coinbase_commerce', {
        method: 'POST',
        headers: { 'x-cc-webhook-signature': cbSig },
        body: cbPayload,
      }),
      env,
      ctx
    )
    expect(cbHook.status).toBe(200)
    expect((await cbHook.json()).processingStatus).toBe('processed')

    // Tracked order is now confirmed & paid
    const finalTrack = await (
      await worker.fetch(
        new Request(`https://sji.sjip.workers.dev/api/orders/track/${order.trackingToken}`),
        env,
        ctx
      )
    ).json()
    expect(finalTrack.order.paymentStatus).toBe('paid')
    expect(finalTrack.order.orderStatus).toBe('confirmed')
  })

  it('provides recursive nested option trees for all 31 services, ignores inactive branches & prices nested choices deterministically on orders', async () => {
    // 1. Every single seeded service has a tailored option tree
    for (const svc of SERVICES_CATALOG_SEED) {
      expect(SERVICE_OPTION_TREES[svc.id], `Missing option tree for ${svc.id}`).toBeTruthy()
      const tree = getServiceOptionTree(svc)
      expect(tree.length).toBeGreaterThan(0)
      const defaults = buildDefaultOptionSelections(tree)
      const resolved = resolveActiveOptionNodes(tree, defaults, 50000, 'USD')
      expect(resolved.selectedDetails.length).toBeGreaterThan(0)
    }

    // 2. Switching a parent branch automatically drops hidden child choices (no ghost charges)
    const siteTree = SERVICE_OPTION_TREES['svc-business-website']
    const deepBooking = resolveActiveOptionNodes(
      siteTree,
      {
        'site-purpose': 'booking-appointments',
        'booking-payment': 'paid-booking',
        'booking-alerts': 'email-whatsapp',
        'page-count': '9-plus-pages', // belongs to company-portfolio branch -> MUST BE IGNORED
        'content-readiness': 'ready-content',
        'site-extras': ['domain-email'],
      },
      100000, // $1,000 base
      'USD'
    )
    expect(deepBooking.selectedDetails.some((d) => d.choiceId === 'email-whatsapp')).toBe(true)
    expect(deepBooking.selectedDetails.some((d) => d.choiceId === '9-plus-pages')).toBe(false)
    expect(deepBooking.selectedDetails.find((d) => d.choiceId === 'email-whatsapp')?.depth).toBe(2)
    expect(deepBooking.optionTotalMinor).toBeGreaterThan(40000)

    // Switch back to company-portfolio -> hidden booking children must NOT be billed
    const portfolioSwitch = resolveActiveOptionNodes(
      siteTree,
      {
        'site-purpose': 'company-portfolio',
        'page-count': '1-3-pages',
        'booking-payment': 'paid-booking', // orphaned child -> MUST BE IGNORED
        'booking-alerts': 'email-whatsapp', // orphaned grandchild -> MUST BE IGNORED
        'content-readiness': 'ready-content',
        'site-extras': [],
      },
      100000,
      'USD'
    )
    expect(portfolioSwitch.selectedDetails.some((d) => d.choiceId === 'paid-booking')).toBe(false)
    expect(portfolioSwitch.optionTotalMinor).toBe(0)

    // 2b. Sequential one-question-at-a-time flattener dynamically inserts/removes follow-up steps
    const bookingSteps = flattenActiveOptionSteps(deepBooking.activeGroups)
    expect(bookingSteps.map((s) => s.group.id)).toEqual([
      'site-purpose',
      'booking-payment',
      'booking-alerts',
      'content-readiness',
      'site-extras',
    ])
    expect(bookingSteps[1].parentChoiceLabel).toBe('Bookings & Appointments')
    expect(bookingSteps[2].parentChoiceLabel).toBe('Yes — collect deposit or fee')

    const portfolioSteps = flattenActiveOptionSteps(portfolioSwitch.activeGroups)
    expect(portfolioSteps.map((s) => s.group.id)).toEqual([
      'site-purpose',
      'page-count',
      'content-readiness',
      'site-extras',
    ])

    // 3. End-to-end Worker API: GET /api/services includes optionGroups & POST /api/orders prices nested options server-side
    const { env } = createTestEnv()
    const svcListRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/services'),
      env,
      ctx
    )
    expect(svcListRes.status).toBe(200)
    const { services } = await svcListRes.json()
    const websiteSvc = services.find((s) => s.id === 'svc-business-website')
    expect(websiteSvc).toBeTruthy()
    expect(Array.isArray(websiteSvc.optionGroups)).toBe(true)
    expect(websiteSvc.optionGroups.length).toBeGreaterThanOrEqual(2)

    const basePkg = websiteSvc.packages[0]
    const plainOrderRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: websiteSvc.id,
          packageId: basePkg.id,
          displayCurrency: 'USD',
          customerName: 'Baseline Client',
          customerEmail: 'base@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    const { order: plainOrder } = await plainOrderRes.json()

    const nestedOrderRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: websiteSvc.id,
          packageId: basePkg.id,
          selectedOptions: {
            'site-purpose': 'booking-appointments',
            'booking-payment': 'paid-booking',
            'booking-alerts': 'email-whatsapp',
            'content-readiness': 'polish-copy',
            'site-extras': ['domain-email', 'whatsapp-chat'],
          },
          displayCurrency: 'USD',
          customerName: 'Custom Options Client',
          customerEmail: 'nested@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    expect(nestedOrderRes.status).toBe(201)
    const { order: nestedOrder } = await nestedOrderRes.json()
    expect(nestedOrder.totalMinor).toBeGreaterThan(plainOrder.totalMinor)

    // Verify private tracking snapshot persists exact nested options & option line items
    const trackData = await (
      await worker.fetch(
        new Request(`https://sji.sjip.workers.dev/api/orders/track/${nestedOrder.trackingToken}`),
        env,
        ctx
      )
    ).json()
    expect(
      trackData.order.pricingSnapshot.selectedOptions.some((o) => o.choiceId === 'email-whatsapp')
    ).toBe(true)
    expect(trackData.order.items.some((item) => item.itemType === 'option')).toBe(true)

    // 4. Custom quote enquiry also preserves selected options in requirements
    const enqRes = await worker.fetch(
      makeAdminRequest('/api/services/enquiries', {
        method: 'POST',
        body: {
          enquiryType: 'quote',
          serviceId: websiteSvc.id,
          packageId: basePkg.id,
          selectedOptions: {
            'site-purpose': 'booking-appointments',
            'booking-payment': 'paid-booking',
            'booking-alerts': 'email-whatsapp',
          },
          customerName: 'Quote Client',
          customerEmail: 'quote@example.com',
          projectDescription: 'Looking to launch a booking website with WhatsApp reminders soon.',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    expect(enqRes.status).toBe(201)
  })
})
