/**
 * Payment Gateway Adapter System, Server-Side Verification, Webhooks & Refunds.
 * - Never trusts client-side "success" flags.
 * - Never simulates paid status when gateway credentials are missing.
 * - Enforces webhook HMAC signature checks, amount/currency matching, and idempotent event handling.
 */

import { sendTransactionalEmail } from './email.js'
import { recordAuditLog, requirePermission } from './security.js'
import {
  cleanMultiline,
  cleanSingleLine,
  constantTimeStringEqual,
  formatMoney,
  jsonResponse,
  normalizeCurrency,
  readJsonBody,
} from './shared.js'

export async function ensurePaymentsSchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS order_payments (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        milestone_id TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'manual_agreement',
        provider_reference TEXT NOT NULL DEFAULT '',
        provider_session_id TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT UNIQUE NOT NULL,
        amount_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        payment_kind TEXT NOT NULL DEFAULT 'full',
        status TEXT NOT NULL DEFAULT 'initiated',
        verified_server_side INTEGER NOT NULL DEFAULT 0,
        verification_method TEXT NOT NULL DEFAULT '',
        instructions_text TEXT NOT NULL DEFAULT '',
        receipt_media_id TEXT NOT NULL DEFAULT '',
        raw_metadata_json TEXT NOT NULL DEFAULT '{}',
        paid_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS payment_events (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        event_id TEXT NOT NULL,
        event_type TEXT NOT NULL DEFAULT '',
        provider_reference TEXT NOT NULL DEFAULT '',
        signature_verified INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL DEFAULT '{}',
        processing_status TEXT NOT NULL DEFAULT 'processed',
        error_message TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        UNIQUE (provider, event_id)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS payment_refunds (
        id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL,
        order_id TEXT NOT NULL,
        amount_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        reason TEXT NOT NULL DEFAULT '',
        provider_refund_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        actor_id TEXT NOT NULL DEFAULT 'owner',
        created_at TEXT NOT NULL
      )`
    ),
  ])
}

export function getPaymentProvidersStatus(env) {
  return {
    paystack: {
      configured: Boolean(env?.PAYSTACK_SECRET_KEY?.trim()),
      requiredSecrets: ['PAYSTACK_SECRET_KEY'],
      currencies: ['NGN', 'GHS', 'ZAR', 'KES', 'USD'],
    },
    stripe: {
      configured: Boolean(
        env?.STRIPE_SECRET_KEY?.trim() && env?.STRIPE_WEBHOOK_SECRET?.trim()
      ),
      requiredSecrets: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      currencies: ['USD', 'GBP', 'EUR', 'NGN', 'CAD'],
    },
    flutterwave: {
      configured: Boolean(
        env?.FLW_SECRET_KEY?.trim() && env?.FLW_WEBHOOK_HASH?.trim()
      ),
      requiredSecrets: ['FLW_SECRET_KEY', 'FLW_WEBHOOK_HASH'],
      currencies: ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS'],
    },
    manual_bank: {
      configured: true,
      requiredSecrets: [],
    },
    manual_agreement: {
      configured: true,
      requiredSecrets: [],
    },
    external_link: {
      configured: true,
      requiredSecrets: [],
    },
  }
}

async function hmacHex(algorithm, secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign']
  )
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  )
  return Array.from(sig)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function verifyStripeWebhookSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return false
  const parts = Object.fromEntries(
    sigHeader.split(',').map((p) => {
      const [k, v] = p.split('=')
      return [k?.trim(), v?.trim()]
    })
  )
  const timestamp = parts.t
  const v1 = parts.v1
  if (!timestamp || !v1) return false
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))
  if (!Number.isFinite(ageSec) || ageSec > 300) return false
  const expected = await hmacHex('SHA-256', secret, `${timestamp}.${rawBody}`)
  return constantTimeStringEqual(v1, expected)
}

export async function reconcileSuccessfulPayment(
  db,
  env,
  {
    paymentId,
    provider,
    providerReference,
    verifiedAmountMinor,
    verifiedCurrency,
    verificationMethod,
    origin = '',
  }
) {
  const payment = await db
    .prepare('SELECT * FROM order_payments WHERE id = ?')
    .bind(paymentId)
    .first()
  if (!payment) return { ok: false, error: 'Payment record not found.' }
  if (payment.status === 'succeeded' && payment.verified_server_side) {
    return { ok: true, alreadyReconciled: true }
  }

  const order = await db
    .prepare('SELECT * FROM service_orders WHERE id = ?')
    .bind(payment.order_id)
    .first()
  if (!order) return { ok: false, error: 'Linked order not found.' }

  if (
    normalizeCurrency(verifiedCurrency) !== normalizeCurrency(payment.currency) ||
    Number(verifiedAmountMinor) < Number(payment.amount_minor)
  ) {
    await db
      .prepare(
        `UPDATE order_payments
         SET status = 'failed', verification_method = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(`${verificationMethod}:amount_or_currency_mismatch`, new Date().toISOString(), payment.id)
      .run()
    return { ok: false, error: 'Verified payment amount or currency does not match expected order amount.' }
  }

  const now = new Date().toISOString()
  const newPaidMinor = Number(order.amount_paid_minor || 0) + Number(verifiedAmountMinor)
  const fullyPaid = newPaidMinor >= Number(order.total_minor || 0)
  const nextPaymentStatus = fullyPaid ? 'paid' : 'partially_paid'
  const nextOrderStatus = fullyPaid
    ? order.order_status === 'awaiting_payment' || order.order_status === 'pending'
      ? 'confirmed'
      : order.order_status
    : 'payment_partially_received'

  await db.batch([
    db
      .prepare(
        `UPDATE order_payments
         SET status = 'succeeded', verified_server_side = 1, verification_method = ?,
             provider_reference = COALESCE(NULLIF(?, ''), provider_reference),
             paid_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(verificationMethod, providerReference || '', now, now, payment.id),
    db
      .prepare(
        `UPDATE service_orders
         SET amount_paid_minor = ?, payment_status = ?, order_status = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(newPaidMinor, nextPaymentStatus, nextOrderStatus, now, order.id),
    db
      .prepare(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_type, actor_id, public_note, created_at
        ) VALUES (?, ?, ?, ?, 'webhook', ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        order.id,
        order.order_status,
        nextOrderStatus,
        provider,
        `Payment verified (${formatMoney(verifiedAmountMinor, verifiedCurrency)} via ${provider}).`,
        now
      ),
  ])

  if (payment.milestone_id) {
    await db
      .prepare("UPDATE order_milestones SET status = 'paid', updated_at = ? WHERE id = ?")
      .bind(now, payment.milestone_id)
      .run()
  }

  if (order.customer_email) {
    await sendTransactionalEmail(env, {
      to: order.customer_email,
      subject: `Payment confirmed for Order ${order.order_reference} — Samuel John-Ibro`,
      text: [
        `Hi ${order.customer_name},`,
        '',
        `We verified your payment of ${formatMoney(verifiedAmountMinor, verifiedCurrency)} for order ${order.order_reference}.`,
        `Order Status: ${nextOrderStatus}`,
        ...(origin ? [`Check your tracking link from your order confirmation email.`] : []),
      ].join('\n'),
      templateKey: 'payment_confirmed',
      entityType: 'service_order',
      entityId: order.id,
    })
  }

  return { ok: true, orderStatus: nextOrderStatus, paymentStatus: nextPaymentStatus }
}

export async function handlePublicPaymentRoutes(request, env, url) {
  const path = url.pathname
  if (!path.startsWith('/api/payments') && !path.startsWith('/api/webhooks/payments')) {
    return null
  }

  await ensurePaymentsSchema(env.DB)

  if (path === '/api/payments/providers' && request.method === 'GET') {
    return jsonResponse({ providers: getPaymentProvidersStatus(env) })
  }

  // Initiate a payment session for a guest order
  if (path === '/api/payments/initiate' && request.method === 'POST') {
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const orderRef = cleanSingleLine(body?.orderReference, 40)
    const trackingToken = cleanSingleLine(body?.trackingToken, 160)
    const provider = cleanSingleLine(body?.provider || 'manual_bank', 40)
    const milestoneId = cleanSingleLine(body?.milestoneId, 64)

    if (!orderRef && !trackingToken) {
      return jsonResponse({ error: 'Order reference or tracking token is required.' }, 400)
    }

    const order = await env.DB.prepare(
      'SELECT * FROM service_orders WHERE order_reference = ?'
    )
      .bind(orderRef)
      .first()
    if (!order) return jsonResponse({ error: 'Order not found.' }, 404)

    // Determine exact server-side due amount (never accept client amount!)
    let dueMinor = Math.max(0, Number(order.total_minor || 0) - Number(order.amount_paid_minor || 0))
    let paymentKind = 'full'
    if (order.payment_arrangement === 'deposit' && Number(order.amount_paid_minor || 0) === 0) {
      dueMinor = Math.min(dueMinor, Number(order.deposit_due_minor || dueMinor))
      paymentKind = 'deposit'
    } else if (milestoneId) {
      const milestone = await env.DB.prepare(
        "SELECT * FROM order_milestones WHERE id = ? AND order_id = ? AND status != 'paid'"
      )
        .bind(milestoneId, order.id)
        .first()
      if (!milestone) return jsonResponse({ error: 'Milestone not found or already paid.' }, 404)
      dueMinor = Number(milestone.amount_minor || 0)
      paymentKind = 'milestone'
    }

    if (dueMinor <= 0) {
      return jsonResponse({ error: 'No balance is currently due on this order.' }, 400)
    }

    const providers = getPaymentProvidersStatus(env)
    const providerStatus = providers[provider]
    if (!providerStatus) {
      return jsonResponse({ error: `Unsupported payment provider: ${provider}` }, 400)
    }
    if (!providerStatus.configured) {
      return jsonResponse(
        {
          error: `Payment gateway "${provider}" is not configured on the server yet.`,
          configured: false,
          requiredSecrets: providerStatus.requiredSecrets,
        },
        503
      )
    }

    const paymentId = crypto.randomUUID().replace(/-/g, '')
    const idempotencyKey = `${order.id}-${provider}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`
    const now = new Date().toISOString()

    // Manual methods (always valid, pending human/bank verification)
    if (provider === 'manual_bank' || provider === 'manual_agreement' || provider === 'external_link') {
      const instructions =
        provider === 'manual_bank'
          ? `Manual transfer pending for ${order.order_reference} (${formatMoney(dueMinor, order.currency)}). Payment is marked paid only after server-side admin verification.`
          : `Manual payment arrangement initiated for ${order.order_reference}.`

      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO order_payments (
            id, order_id, milestone_id, provider, provider_reference, idempotency_key,
            amount_minor, currency, payment_kind, status, verified_server_side,
            instructions_text, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`
        ).bind(
          paymentId,
          order.id,
          milestoneId,
          provider,
          order.order_reference,
          idempotencyKey,
          dueMinor,
          order.currency,
          paymentKind,
          instructions,
          now,
          now
        ),
        env.DB.prepare(
          `UPDATE service_orders SET payment_status = 'pending_verification', updated_at = ? WHERE id = ?`
        ).bind(now, order.id),
      ])

      return jsonResponse({
        ok: true,
        payment: {
          id: paymentId,
          provider,
          status: 'pending',
          amountMinor: dueMinor,
          currency: order.currency,
          instructionsText: instructions,
        },
      })
    }

    // Paystack checkout session initialization
    if (provider === 'paystack') {
      const res = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: order.customer_email,
          amount: dueMinor,
          currency: order.currency,
          reference: idempotencyKey,
          callback_url: trackingToken ? `${url.origin}/orders/${trackingToken}` : `${url.origin}/services`,
          metadata: { orderId: order.id, orderReference: order.order_reference, paymentId },
        }),
      })
      const ps = await res.json().catch(() => ({}))
      if (!res.ok || !ps?.status || !ps?.data?.authorization_url) {
        return jsonResponse(
          { error: ps?.message || 'Paystack initialization failed.' },
          502
        )
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, idempotency_key,
          amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'paystack', ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          ps.data.reference || idempotencyKey,
          idempotencyKey,
          dueMinor,
          order.currency,
          paymentKind,
          now,
          now
        )
        .run()

      return jsonResponse({
        ok: true,
        payment: {
          id: paymentId,
          provider: 'paystack',
          checkoutUrl: ps.data.authorization_url,
          reference: ps.data.reference || idempotencyKey,
        },
      })
    }

    // Stripe Checkout Session initialization
    if (provider === 'stripe') {
      const params = new URLSearchParams()
      params.set('mode', 'payment')
      params.set('customer_email', order.customer_email)
      params.set(
        'success_url',
        trackingToken ? `${url.origin}/orders/${trackingToken}?payment=return` : `${url.origin}/services`
      )
      params.set(
        'cancel_url',
        trackingToken ? `${url.origin}/orders/${trackingToken}?payment=cancelled` : `${url.origin}/services`
      )
      params.set('line_items[0][price_data][currency]', order.currency.toLowerCase())
      params.set('line_items[0][price_data][unit_amount]', String(dueMinor))
      params.set('line_items[0][price_data][product_data][name]', `Order ${order.order_reference}`)
      params.set('line_items[0][quantity]', '1')
      params.set('metadata[orderId]', order.id)
      params.set('metadata[paymentId]', paymentId)

      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.STRIPE_SECRET_KEY.trim()}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey,
        },
        body: params.toString(),
      })
      const st = await res.json().catch(() => ({}))
      if (!res.ok || !st?.url) {
        return jsonResponse({ error: st?.error?.message || 'Stripe initialization failed.' }, 502)
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, provider_session_id,
          idempotency_key, amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'stripe', ?, ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          st.payment_intent || st.id,
          st.id,
          idempotencyKey,
          dueMinor,
          order.currency,
          paymentKind,
          now,
          now
        )
        .run()

      return jsonResponse({
        ok: true,
        payment: {
          id: paymentId,
          provider: 'stripe',
          checkoutUrl: st.url,
          sessionId: st.id,
        },
      })
    }

    // Flutterwave standard payment link
    if (provider === 'flutterwave') {
      const res = await fetch('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.FLW_SECRET_KEY.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: idempotencyKey,
          amount: dueMinor / 100,
          currency: order.currency,
          redirect_url: trackingToken ? `${url.origin}/orders/${trackingToken}` : `${url.origin}/services`,
          customer: {
            email: order.customer_email,
            name: order.customer_name,
          },
          meta: { orderId: order.id, paymentId },
        }),
      })
      const flw = await res.json().catch(() => ({}))
      if (!res.ok || flw?.status !== 'success' || !flw?.data?.link) {
        return jsonResponse({ error: flw?.message || 'Flutterwave initialization failed.' }, 502)
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, idempotency_key,
          amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'flutterwave', ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          idempotencyKey,
          idempotencyKey,
          dueMinor,
          order.currency,
          paymentKind,
          now,
          now
        )
        .run()

      return jsonResponse({
        ok: true,
        payment: {
          id: paymentId,
          provider: 'flutterwave',
          checkoutUrl: flw.data.link,
          reference: idempotencyKey,
        },
      })
    }
  }

  // Idempotent, signature-verified Webhook handler: /api/webhooks/payments/:provider
  const webhookMatch = path.match(/^\/api\/webhooks\/payments\/(paystack|stripe|flutterwave)$/)
  if (webhookMatch && request.method === 'POST') {
    const provider = webhookMatch[1]
    const rawBody = await request.text()

    let verified = false
    if (provider === 'paystack') {
      const secret = env?.PAYSTACK_SECRET_KEY?.trim()
      const sig = request.headers.get('x-paystack-signature') || ''
      if (!secret) return jsonResponse({ error: 'Paystack webhook secret not configured.' }, 503)
      const expected = await hmacHex('SHA-512', secret, rawBody)
      verified = constantTimeStringEqual(sig, expected)
    } else if (provider === 'stripe') {
      const secret = env?.STRIPE_WEBHOOK_SECRET?.trim()
      const sig = request.headers.get('stripe-signature') || ''
      if (!secret) return jsonResponse({ error: 'Stripe webhook secret not configured.' }, 503)
      verified = await verifyStripeWebhookSignature(rawBody, sig, secret)
    } else if (provider === 'flutterwave') {
      const hash = env?.FLW_WEBHOOK_HASH?.trim()
      const sig = request.headers.get('verif-hash') || ''
      if (!hash) return jsonResponse({ error: 'Flutterwave webhook hash not configured.' }, 503)
      verified = constantTimeStringEqual(sig, hash)
    }

    if (!verified) {
      return jsonResponse({ error: 'Invalid webhook signature.' }, 401)
    }

    let event
    try {
      event = JSON.parse(rawBody)
    } catch {
      return jsonResponse({ error: 'Invalid JSON webhook body.' }, 400)
    }

    const eventId = cleanSingleLine(
      event?.id || event?.data?.id || `${provider}-${Date.now()}`,
      120
    )
    const eventType = cleanSingleLine(event?.event || event?.type, 80)
    const existingEvent = await env.DB.prepare(
      'SELECT id FROM payment_events WHERE provider = ? AND event_id = ?'
    )
      .bind(provider, eventId)
      .first()
    if (existingEvent) {
      return jsonResponse({ ok: true, duplicateIgnored: true })
    }

    const now = new Date().toISOString()
    let paymentId = ''
    let providerReference = ''
    let verifiedAmountMinor = 0
    let verifiedCurrency = 'USD'
    let isChargeSuccess = false

    if (provider === 'paystack' && eventType === 'charge.success') {
      isChargeSuccess = true
      providerReference = cleanSingleLine(event?.data?.reference, 120)
      verifiedAmountMinor = Number(event?.data?.amount || 0)
      verifiedCurrency = event?.data?.currency || 'NGN'
      paymentId = cleanSingleLine(event?.data?.metadata?.paymentId, 64)
    } else if (provider === 'stripe' && eventType === 'checkout.session.completed') {
      isChargeSuccess = event?.data?.object?.payment_status === 'paid'
      providerReference = cleanSingleLine(event?.data?.object?.id, 120)
      verifiedAmountMinor = Number(event?.data?.object?.amount_total || 0)
      verifiedCurrency = (event?.data?.object?.currency || 'usd').toUpperCase()
      paymentId = cleanSingleLine(event?.data?.object?.metadata?.paymentId, 64)
    } else if (
      provider === 'flutterwave' &&
      eventType === 'charge.completed' &&
      event?.data?.status === 'successful'
    ) {
      isChargeSuccess = true
      providerReference = cleanSingleLine(event?.data?.tx_ref, 120)
      verifiedAmountMinor = Math.round(Number(event?.data?.amount || 0) * 100)
      verifiedCurrency = event?.data?.currency || 'NGN'
      paymentId = cleanSingleLine(event?.data?.meta?.paymentId, 64)
    }

    if (!paymentId && providerReference) {
      const pRow = await env.DB.prepare(
        'SELECT id FROM order_payments WHERE provider = ? AND (provider_reference = ? OR provider_session_id = ?)'
      )
        .bind(provider, providerReference, providerReference)
        .first()
      paymentId = pRow?.id || ''
    }

    let processingStatus = 'processed'
    let errorMessage = ''

    if (isChargeSuccess && paymentId) {
      const res = await reconcileSuccessfulPayment(env.DB, env, {
        paymentId,
        provider,
        providerReference,
        verifiedAmountMinor,
        verifiedCurrency,
        verificationMethod: 'webhook_hmac',
        origin: url.origin,
      })
      if (!res.ok) {
        processingStatus = 'failed'
        errorMessage = res.error
      }
    }

    await env.DB.prepare(
      `INSERT INTO payment_events (
        id, provider, event_id, event_type, provider_reference,
        signature_verified, payload_json, processing_status, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID().replace(/-/g, ''),
        provider,
        eventId,
        eventType,
        providerReference,
        rawBody.slice(0, 12000),
        processingStatus,
        errorMessage,
        now
      )
      .run()

    return jsonResponse({ ok: true, processingStatus })
  }

  return null
}

export async function handleAdminPaymentRoutes(request, env, url, session) {
  const path = url.pathname
  if (!path.startsWith('/api/admin/payments')) return null

  await ensurePaymentsSchema(env.DB)

  if (path === '/api/admin/payments' && request.method === 'GET') {
    const denied = requirePermission(session, 'payments:read')
    if (denied) return denied

    const [{ results: payments }, { results: events }, { results: refunds }] = await Promise.all([
      env.DB.prepare('SELECT * FROM order_payments ORDER BY created_at DESC LIMIT 200').all(),
      env.DB.prepare('SELECT * FROM payment_events ORDER BY created_at DESC LIMIT 100').all(),
      env.DB.prepare('SELECT * FROM payment_refunds ORDER BY created_at DESC LIMIT 100').all(),
    ])
    return jsonResponse({
      providers: getPaymentProvidersStatus(env),
      payments: payments || [],
      events: events || [],
      refunds: refunds || [],
    })
  }

  // Manual server-side verification / reconciliation by admin
  const verifyMatch = path.match(/^\/api\/admin\/payments\/([a-zA-Z0-9-]+)\/verify$/)
  if (verifyMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'payments:write')
    if (denied) return denied

    const payment = await env.DB.prepare('SELECT * FROM order_payments WHERE id = ?')
      .bind(verifyMatch[1])
      .first()
    if (!payment) return jsonResponse({ error: 'Payment not found.' }, 404)

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)

    const amountMinor = Number(parsed.data?.amountMinor || payment.amount_minor)
    const currency = normalizeCurrency(parsed.data?.currency || payment.currency)
    const ref = cleanSingleLine(parsed.data?.providerReference || payment.provider_reference, 120)

    const res = await reconcileSuccessfulPayment(env.DB, env, {
      paymentId: payment.id,
      provider: payment.provider,
      providerReference: ref,
      verifiedAmountMinor: amountMinor,
      verifiedCurrency: currency,
      verificationMethod: `admin_manual:${session?.sub || 'owner'}`,
      origin: url.origin,
    })

    if (!res.ok) return jsonResponse({ error: res.error }, 400)

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'payment.verify',
      entityType: 'order_payment',
      entityId: payment.id,
      summary: `Verified payment ${payment.id} (${formatMoney(amountMinor, currency)})`,
    })
    return jsonResponse({ ok: true, ...res })
  }

  // Record refund
  const refundMatch = path.match(/^\/api\/admin\/payments\/([a-zA-Z0-9-]+)\/refund$/)
  if (refundMatch && request.method === 'POST') {
    const denied = requirePermission(session, 'payments:write')
    if (denied) return denied

    const payment = await env.DB.prepare('SELECT * FROM order_payments WHERE id = ?')
      .bind(refundMatch[1])
      .first()
    if (!payment || payment.status !== 'succeeded') {
      return jsonResponse({ error: 'Only succeeded payments can be refunded.' }, 400)
    }

    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const refundMinor = Math.min(
      Number(payment.amount_minor || 0),
      Math.max(1, Math.round(Number(parsed.data?.amountMinor || payment.amount_minor)))
    )
    const reason = cleanMultiline(parsed.data?.reason, 400)
    const now = new Date().toISOString()

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO payment_refunds (id, payment_id, order_id, amount_minor, currency, reason, status, actor_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'succeeded', ?, ?)`
      ).bind(
        crypto.randomUUID().replace(/-/g, ''),
        payment.id,
        payment.order_id,
        refundMinor,
        payment.currency,
        reason,
        session?.sub || 'owner',
        now
      ),
      env.DB.prepare("UPDATE order_payments SET status = 'refunded', updated_at = ? WHERE id = ?")
        .bind(now, payment.id),
      env.DB.prepare(
        "UPDATE service_orders SET payment_status = 'refunded', order_status = 'refunded', updated_at = ? WHERE id = ?"
      ).bind(now, payment.order_id),
    ])

    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'payment.refund',
      entityType: 'order_payment',
      entityId: payment.id,
      summary: `Recorded refund of ${formatMoney(refundMinor, payment.currency)} for order ${payment.order_id}`,
    })
    return jsonResponse({ ok: true })
  }

  return null
}
