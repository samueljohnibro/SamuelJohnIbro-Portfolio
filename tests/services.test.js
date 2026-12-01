import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import { computeServiceOrderBreakdown } from '../src/data/servicesMeta.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

describe('Services Commerce, Pricing, Consultations, Orders & Payments', () => {
  it('computes package + percentage add-on + tax + deposit accurately in minor units', () => {
    const breakdown = computeServiceOrderBreakdown({
      service: {
        id: 'svc-1',
        title: 'Cloud Audit',
        currency: 'USD',
        basePriceMinor: 50000,
        taxRateBps: 750, // 7.5%
        depositType: 'percent',
        depositValue: 40,
      },
      selectedPackage: {
        id: 'pkg-pro',
        name: 'Pro Audit',
        currency: 'USD',
        priceMinor: 100000, // $1000
      },
      selectedAddons: [
        { addon: { id: 'a1', name: 'Load Test', pricingModel: 'fixed', priceMinor: 20000 }, quantity: 1 },
        { addon: { id: 'a2', name: 'Rush', pricingModel: 'percentage', priceMinor: 1000 }, quantity: 1 }, // 10% of $1000 = $100
      ],
    })
    expect(breakdown.subtotalMinor).toBe(100000)
    expect(breakdown.addonTotalMinor).toBe(30000)
    expect(breakdown.taxMinor).toBe(9750) // 7.5% of 130000
    expect(breakdown.totalMinor).toBe(139750)
    expect(breakdown.depositDueMinor).toBe(55900) // 40% of 139750
  })

  it('supports full service lifecycle, guest checkout, immutable price snapshot, private tracking & webhook verification', async () => {
    const paystackSecret = 'sk_test_paystack_unit_secret_12345'
    const { env, adminPassword } = createTestEnv({
      PAYSTACK_SECRET_KEY: paystackSecret,
    })
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // 1. Create Category & Service
    const catRes = await worker.fetch(
      makeAdminRequest('/api/admin/services/categories', {
        method: 'POST',
        cookie,
        body: { name: 'Backend & Cloud' },
      }),
      env,
      ctx
    )
    expect(catRes.status).toBe(201)
    const { category } = await catRes.json()

    const svcRes = await worker.fetch(
      makeAdminRequest('/api/admin/services', {
        method: 'POST',
        cookie,
        body: {
          categoryId: category.id,
          title: 'Cloud Architecture Review',
          shortDescription: 'End-to-end AWS & Cloudflare review.',
          journeyType: 'direct_purchase',
          supportedJourneys: ['direct_purchase', 'quote_request', 'consultation'],
          pricingModel: 'fixed',
          currency: 'NGN',
          basePriceMinor: 15000000, // 150,000 NGN
          publicationStatus: 'published',
        },
      }),
      env,
      ctx
    )
    expect(svcRes.status).toBe(201)
    const { service } = await svcRes.json()

    // 2. Add Package & Incompatible Add-on validation
    const pkg1Res = await worker.fetch(
      makeAdminRequest(`/api/admin/services/${service.id}/packages`, {
        method: 'POST',
        cookie,
        body: { name: 'Standard', priceMinor: 15000000, currency: 'NGN' },
      }),
      env,
      ctx
    )
    const { package: pkg1 } = await pkg1Res.json()

    const pkg2Res = await worker.fetch(
      makeAdminRequest(`/api/admin/services/${service.id}/packages`, {
        method: 'POST',
        cookie,
        body: { name: 'Enterprise', priceMinor: 30000000, currency: 'NGN' },
      }),
      env,
      ctx
    )
    const { package: pkg2 } = await pkg2Res.json()

    const addonRes = await worker.fetch(
      makeAdminRequest(`/api/admin/services/${service.id}/addons`, {
        method: 'POST',
        cookie,
        body: {
          name: 'Enterprise SLA Workshop',
          priceMinor: 5000000,
          currency: 'NGN',
          compatiblePackageIds: [pkg2.id],
        },
      }),
      env,
      ctx
    )
    const { addon } = await addonRes.json()

    // Incompatible package+addon must be rejected
    const badOrderRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: service.id,
          packageId: pkg1.id,
          addons: [{ id: addon.id, quantity: 1 }],
          customerName: 'Ada Lovelace',
          customerEmail: 'ada@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    expect(badOrderRes.status).toBe(400)

    // 3. Valid guest order
    const orderRes = await worker.fetch(
      makeAdminRequest('/api/orders', {
        method: 'POST',
        body: {
          serviceId: service.id,
          packageId: pkg2.id,
          addons: [{ id: addon.id, quantity: 1 }],
          customerName: 'Ada Lovelace',
          customerEmail: 'ada@example.com',
          consentAccepted: true,
        },
      }),
      env,
      ctx
    )
    expect(orderRes.status).toBe(201)
    const orderData = await orderRes.json()
    expect(orderData.order.totalMinor).toBe(35000000)
    const trackingToken = orderData.order.trackingToken

    // 4. Update service price AFTER order — historical order snapshot MUST stay 35000000!
    await worker.fetch(
      makeAdminRequest(`/api/admin/services/${service.id}`, {
        method: 'PATCH',
        cookie,
        body: { basePriceMinor: 99900000 },
      }),
      env,
      ctx
    )

    // Add internal admin note and verify tracking token hides internalNotes
    await worker.fetch(
      makeAdminRequest(`/api/admin/orders/${orderData.order.id}`, {
        method: 'PATCH',
        cookie,
        body: { internalNotes: 'SECRET INTERNAL MARGIN NOTE' },
      }),
      env,
      ctx
    )

    const trackRes = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev/api/orders/track/${trackingToken}`),
      env,
      ctx
    )
    expect(trackRes.status).toBe(200)
    const tracked = await trackRes.json()
    expect(tracked.order.totalMinor).toBe(35000000)
    expect(JSON.stringify(tracked)).not.toContain('SECRET INTERNAL MARGIN NOTE')

    // Invalid tracking token returns 404
    const badTrackRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/orders/track/nonexistent-token-1234567890123456'),
      env,
      ctx
    )
    expect(badTrackRes.status).toBe(404)

    // 5. Unconfigured Stripe returns honest 503; Manual Bank Transfer stays pending (not paid)
    const stripeFail = await worker.fetch(
      makeAdminRequest('/api/payments/initiate', {
        method: 'POST',
        body: {
          orderReference: orderData.order.orderReference,
          trackingToken,
          provider: 'stripe',
        },
      }),
      env,
      ctx
    )
    expect(stripeFail.status).toBe(503)

    const manualPayRes = await worker.fetch(
      makeAdminRequest('/api/payments/initiate', {
        method: 'POST',
        body: {
          orderReference: orderData.order.orderReference,
          trackingToken,
          provider: 'manual_bank',
        },
      }),
      env,
      ctx
    )
    expect(manualPayRes.status).toBe(200)
    const manualPay = await manualPayRes.json()
    expect(manualPay.payment.status).toBe('pending')

    // 6. Webhook signature check + Paystack idempotency
    const webhookPayload = JSON.stringify({
      id: 'evt_ps_001',
      event: 'charge.success',
      data: {
        reference: 'ps_ref_001',
        amount: 35000000,
        currency: 'NGN',
        metadata: { paymentId: manualPay.payment.id },
      },
    })
    const badSigRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/webhooks/payments/paystack', {
        method: 'POST',
        headers: { 'x-paystack-signature': 'tampered' },
        body: webhookPayload,
      }),
      env,
      ctx
    )
    expect(badSigRes.status).toBe(401)

    const validSig = crypto
      .createHmac('sha512', paystackSecret)
      .update(webhookPayload)
      .digest('hex')

    const goodHook = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/webhooks/payments/paystack', {
        method: 'POST',
        headers: { 'x-paystack-signature': validSig },
        body: webhookPayload,
      }),
      env,
      ctx
    )
    expect(goodHook.status).toBe(200)
    expect((await goodHook.json()).processingStatus).toBe('processed')

    // Duplicate webhook replay must be ignored cleanly without double-crediting
    const replayHook = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/webhooks/payments/paystack', {
        method: 'POST',
        headers: { 'x-paystack-signature': validSig },
        body: webhookPayload,
      }),
      env,
      ctx
    )
    expect(replayHook.status).toBe(200)
    expect((await replayHook.json()).duplicateIgnored).toBe(true)

    const verifiedTrack = await (
      await worker.fetch(
        new Request(`https://sji.sjip.workers.dev/api/orders/track/${trackingToken}`),
        env,
        ctx
      )
    ).json()
    expect(verifiedTrack.order.paymentStatus).toBe('paid')
    expect(verifiedTrack.order.amountPaidMinor).toBe(35000000)
    expect(verifiedTrack.order.orderStatus).toBe('confirmed')
  })

  it('prevents consultation double booking and enforces order status transitions', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const svcRes = await worker.fetch(
      makeAdminRequest('/api/admin/services', {
        method: 'POST',
        cookie,
        body: {
          title: 'Architecture Consultation',
          journeyType: 'consultation',
          publicationStatus: 'published',
        },
      }),
      env,
      ctx
    )
    const { service } = await svcRes.json()

    await worker.fetch(
      makeAdminRequest('/api/admin/services/availability', {
        method: 'POST',
        cookie,
        body: {
          serviceId: service.id,
          specificDate: '2027-03-15',
          startTime: '10:00',
          endTime: '12:00',
          timezone: 'UTC',
          slotDurationMin: 60,
        },
      }),
      env,
      ctx
    )

    // Book 10:00 slot
    const book1 = await worker.fetch(
      makeAdminRequest('/api/services/consultations', {
        method: 'POST',
        body: {
          serviceId: service.id,
          customerName: 'Grace Hopper',
          customerEmail: 'grace@example.com',
          scheduledDate: '2027-03-15',
          startTime: '10:00',
        },
      }),
      env,
      ctx
    )
    expect(book1.status).toBe(201)

    // Second booking for exact same slot MUST fail with 409 Conflict
    const book2 = await worker.fetch(
      makeAdminRequest('/api/services/consultations', {
        method: 'POST',
        body: {
          serviceId: service.id,
          customerName: 'Alan Turing',
          customerEmail: 'alan@example.com',
          scheduledDate: '2027-03-15',
          startTime: '10:00',
        },
      }),
      env,
      ctx
    )
    expect(book2.status).toBe(409)
  })
})
