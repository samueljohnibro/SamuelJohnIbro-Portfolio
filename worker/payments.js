/**
 * Universal Payment Gateway Adapter System, Encrypted Admin Payment Vault,
 * Direct Transfer/Wallet/Crypto Support, Proof Submission, Return Verification, Webhooks & Refunds.
 *
 * Security Invariants:
 * - Never trusts client-side "success" flags or client-supplied amounts.
 * - Never simulates paid status when gateway credentials are missing.
 * - Encrypts admin-saved gateway secrets at rest in D1 with AES-GCM.
 * - Enforces webhook HMAC/official signature verification, amount/currency matching, and idempotent event handling.
 */

import { ZERO_DECIMAL_CURRENCIES } from '../src/data/geoCurrency.js'
import { sendTransactionalEmail } from './email.js'
import { recordPricingLearningSignal } from './pricingEngine.js'
import { recordAuditLog, requirePermission, storeMediaBufferInDb } from './security.js'
import {
  base64UrlDecode,
  base64UrlEncode,
  cleanMultiline,
  cleanSingleLine,
  constantTimeStringEqual,
  formatMoney,
  jsonResponse,
  normalizeCurrency,
  parseJsonObjectSafe,
  readJsonBody,
  sha256Hex,
} from './shared.js'

const PAYMENT_VAULT_CONFIG_KEY = 'payment_vault_v1'
const ALLOWED_RECEIPT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
const PAYPAL_SUPPORTED_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK',
  'PLN', 'BRL', 'MXN', 'SGD', 'HKD', 'NZD', 'ILS', 'PHP', 'THB', 'MYR',
  'TWD', 'CZK', 'HUF',
])
const PAYPAL_ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'HUF', 'TWD'])

/**
 * Stripe expects whole major units for zero-decimal currencies (e.g. JPY, KRW, XOF, UGX, RWF, VND, CLP),
 * while our internal storage uses major * 100 consistently across all currencies.
 */
export function toStripeUnitAmount(amountMinor, currency = 'USD') {
  const cur = String(currency || 'USD').toUpperCase()
  const clean = Math.max(0, Math.round(Number(amountMinor || 0)))
  return ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(clean / 100) : clean
}

const DEFAULT_DIRECT_PROFILES = {
  bankTransfer: {
    enabled: true,
    localBankName: '',
    localAccountName: 'Samuel Silachomka John-Ibro',
    localAccountNumber: '',
    localCurrency: 'NGN',
    intlBankDetails: '',
    wiseOrPayoneer: '',
    instructions:
      'Use your Order Reference as the transfer narration so your payment is matched fast.',
  },
  mobileMoney: {
    enabled: true,
    opayOrPalmpay: '',
    moniepointOrKuda: '',
    mpesaOrMomo: '',
    cashAppOrZelle: '',
    instructions:
      'Include your Order Reference in the note and submit your transfer reference below.',
  },
  paypalDirect: {
    enabled: true,
    paypalMeUrl: '',
    paypalEmail: '',
    instructions: 'Send via PayPal with your Order Reference in the payment note.',
  },
  cryptoDirect: {
    enabled: true,
    usdtTrc20: '',
    usdcSolOrErc20: '',
    btcAddress: '',
    ethAddress: '',
    solAddress: '',
    instructions:
      'Send the exact USD equivalent in USDT/USDC/BTC/ETH/SOL and paste your transaction hash below.',
  },
  invoiceAgreement: {
    enabled: true,
    supportEmail: 'samueljohnibrotech@gmail.com',
    supportWhatsapp: '',
    instructions:
      'Prefer an official company invoice, installment plan, or custom payment arrangement? Confirm your order and Samuel will follow up directly.',
  },
}

function maskSecret(raw = '') {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (s.length <= 10) return '••••••••'
  return `${s.slice(0, 4)}••••${s.slice(-4)}`
}

async function getPaymentVaultKeyMaterial(env) {
  let rootSecret =
    typeof env?.SESSION_SECRET === 'string' && env.SESSION_SECRET.trim().length >= 16
      ? env.SESSION_SECRET.trim()
      : ''

  if (!rootSecret && env?.DB) {
    const row = await env.DB.prepare('SELECT value FROM internal_config WHERE key = ?')
      .bind('session_secret')
      .first()
      .catch(() => null)
    if (row?.value) {
      rootSecret = row.value
    } else {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      rootSecret = base64UrlEncode(bytes)
      await env.DB.prepare(
        'INSERT OR IGNORE INTO internal_config (key, value, updated_at) VALUES (?, ?, ?)'
      )
        .bind('session_secret', rootSecret, new Date().toISOString())
        .run()
        .catch(() => null)
    }
  }

  if (!rootSecret) {
    throw new Error('Server encryption secret is unavailable.')
  }

  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${rootSecret}|sji-payment-vault-v1`)
  )
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function encryptPaymentSecret(plaintext, env) {
  const clean = String(plaintext || '').trim()
  if (!clean) return ''
  const aesKey = await getPaymentVaultKeyMaterial(env)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      new TextEncoder().encode(clean)
    )
  )
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(cipher)}`
}

async function decryptPaymentSecret(ciphertext, env) {
  const raw = String(ciphertext || '').trim()
  if (!raw || !raw.startsWith('v1.')) return ''
  const parts = raw.split('.')
  if (parts.length !== 3) return ''
  try {
    const aesKey = await getPaymentVaultKeyMaterial(env)
    const iv = base64UrlDecode(parts[1])
    const data = base64UrlDecode(parts[2])
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, data)
    return new TextDecoder().decode(plain).trim()
  } catch {
    return ''
  }
}

function mergeDirectProfiles(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    bankTransfer: {
      ...DEFAULT_DIRECT_PROFILES.bankTransfer,
      ...(r.bankTransfer && typeof r.bankTransfer === 'object' ? r.bankTransfer : {}),
    },
    mobileMoney: {
      ...DEFAULT_DIRECT_PROFILES.mobileMoney,
      ...(r.mobileMoney && typeof r.mobileMoney === 'object' ? r.mobileMoney : {}),
    },
    paypalDirect: {
      ...DEFAULT_DIRECT_PROFILES.paypalDirect,
      ...(r.paypalDirect && typeof r.paypalDirect === 'object' ? r.paypalDirect : {}),
    },
    cryptoDirect: {
      ...DEFAULT_DIRECT_PROFILES.cryptoDirect,
      ...(r.cryptoDirect && typeof r.cryptoDirect === 'object' ? r.cryptoDirect : {}),
    },
    invoiceAgreement: {
      ...DEFAULT_DIRECT_PROFILES.invoiceAgreement,
      ...(r.invoiceAgreement && typeof r.invoiceAgreement === 'object' ? r.invoiceAgreement : {}),
    },
  }
}

export async function readPaymentVaultConfig(env) {
  let stored = {}
  if (env?.DB) {
    const row = await env.DB.prepare('SELECT value FROM internal_config WHERE key = ?')
      .bind(PAYMENT_VAULT_CONFIG_KEY)
      .first()
      .catch(() => null)
    if (row?.value) stored = parseJsonObjectSafe(row.value, {})
  }

  const dec = async (encField, envKey) => {
    const fromVault = stored[encField] ? await decryptPaymentSecret(stored[encField], env) : ''
    const fromEnv = env?.[envKey]?.trim() || ''
    return {
      value: fromVault || fromEnv,
      source: fromVault ? 'admin_vault' : fromEnv ? 'env_secret' : 'none',
    }
  }

  const [
    stripeSecret,
    stripeWebhookSecret,
    paystackSecret,
    flwSecret,
    flwWebhookHash,
    paypalClientId,
    paypalClientSecret,
    paypalWebhookId,
    coinbaseApiKey,
    coinbaseWebhookSecret,
    nowpaymentsApiKey,
    nowpaymentsIpnSecret,
  ] = await Promise.all([
    dec('stripeSecretEnc', 'STRIPE_SECRET_KEY'),
    dec('stripeWebhookSecretEnc', 'STRIPE_WEBHOOK_SECRET'),
    dec('paystackSecretEnc', 'PAYSTACK_SECRET_KEY'),
    dec('flwSecretEnc', 'FLW_SECRET_KEY'),
    dec('flwWebhookHashEnc', 'FLW_WEBHOOK_HASH'),
    dec('paypalClientIdEnc', 'PAYPAL_CLIENT_ID'),
    dec('paypalClientSecretEnc', 'PAYPAL_CLIENT_SECRET'),
    dec('paypalWebhookIdEnc', 'PAYPAL_WEBHOOK_ID'),
    dec('coinbaseApiKeyEnc', 'COINBASE_COMMERCE_API_KEY'),
    dec('coinbaseWebhookSecretEnc', 'COINBASE_WEBHOOK_SECRET'),
    dec('nowpaymentsApiKeyEnc', 'NOWPAYMENTS_API_KEY'),
    dec('nowpaymentsIpnSecretEnc', 'NOWPAYMENTS_IPN_SECRET'),
  ])

  return {
    stripeSecret,
    stripeWebhookSecret,
    paystackSecret,
    flwSecret,
    flwWebhookHash,
    paypalClientId,
    paypalClientSecret,
    paypalWebhookId,
    paypalMode: stored.paypalMode === 'sandbox' || env?.PAYPAL_MODE === 'sandbox' ? 'sandbox' : 'live',
    coinbaseApiKey,
    coinbaseWebhookSecret,
    nowpaymentsApiKey,
    nowpaymentsIpnSecret,
    directProfiles: mergeDirectProfiles(stored.directProfiles),
    updatedAt: stored.updatedAt || '',
  }
}

export async function savePaymentVaultConfig(env, body = {}) {
  if (!env?.DB) throw new Error('Database unavailable.')
  const row = await env.DB.prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind(PAYMENT_VAULT_CONFIG_KEY)
    .first()
    .catch(() => null)
  const existing = row?.value ? parseJsonObjectSafe(row.value, {}) : {}

  const updateEnc = async (encField, inputField, clearField) => {
    if (body?.[clearField]) return ''
    if (typeof body?.[inputField] === 'string' && body[inputField].trim()) {
      return encryptPaymentSecret(body[inputField].trim(), env)
    }
    return existing[encField] || ''
  }

  const rawDp = body?.directProfiles && typeof body.directProfiles === 'object' ? body.directProfiles : null
  const mergedDp = mergeDirectProfiles(existing.directProfiles)
  if (rawDp) {
    if (rawDp.bankTransfer) {
      mergedDp.bankTransfer = {
        enabled: rawDp.bankTransfer.enabled !== false,
        localBankName: cleanSingleLine(rawDp.bankTransfer.localBankName, 120),
        localAccountName: cleanSingleLine(rawDp.bankTransfer.localAccountName, 140),
        localAccountNumber: cleanSingleLine(rawDp.bankTransfer.localAccountNumber, 60),
        localCurrency: normalizeCurrency(rawDp.bankTransfer.localCurrency || 'NGN'),
        intlBankDetails: cleanMultiline(rawDp.bankTransfer.intlBankDetails, 600),
        wiseOrPayoneer: cleanSingleLine(rawDp.bankTransfer.wiseOrPayoneer, 200),
        instructions: cleanMultiline(rawDp.bankTransfer.instructions, 500),
      }
    }
    if (rawDp.mobileMoney) {
      mergedDp.mobileMoney = {
        enabled: rawDp.mobileMoney.enabled !== false,
        opayOrPalmpay: cleanSingleLine(rawDp.mobileMoney.opayOrPalmpay, 200),
        moniepointOrKuda: cleanSingleLine(rawDp.mobileMoney.moniepointOrKuda, 200),
        mpesaOrMomo: cleanSingleLine(rawDp.mobileMoney.mpesaOrMomo, 200),
        cashAppOrZelle: cleanSingleLine(rawDp.mobileMoney.cashAppOrZelle, 200),
        instructions: cleanMultiline(rawDp.mobileMoney.instructions, 500),
      }
    }
    if (rawDp.paypalDirect) {
      mergedDp.paypalDirect = {
        enabled: rawDp.paypalDirect.enabled !== false,
        paypalMeUrl: cleanSingleLine(rawDp.paypalDirect.paypalMeUrl, 240),
        paypalEmail: cleanSingleLine(rawDp.paypalDirect.paypalEmail, 160),
        instructions: cleanMultiline(rawDp.paypalDirect.instructions, 500),
      }
    }
    if (rawDp.cryptoDirect) {
      mergedDp.cryptoDirect = {
        enabled: rawDp.cryptoDirect.enabled !== false,
        usdtTrc20: cleanSingleLine(rawDp.cryptoDirect.usdtTrc20, 140),
        usdcSolOrErc20: cleanSingleLine(rawDp.cryptoDirect.usdcSolOrErc20, 140),
        btcAddress: cleanSingleLine(rawDp.cryptoDirect.btcAddress, 140),
        ethAddress: cleanSingleLine(rawDp.cryptoDirect.ethAddress, 140),
        solAddress: cleanSingleLine(rawDp.cryptoDirect.solAddress, 140),
        instructions: cleanMultiline(rawDp.cryptoDirect.instructions, 500),
      }
    }
    if (rawDp.invoiceAgreement) {
      mergedDp.invoiceAgreement = {
        enabled: rawDp.invoiceAgreement.enabled !== false,
        supportEmail: cleanSingleLine(rawDp.invoiceAgreement.supportEmail, 160) || 'samueljohnibrotech@gmail.com',
        supportWhatsapp: cleanSingleLine(rawDp.invoiceAgreement.supportWhatsapp, 40),
        instructions: cleanMultiline(rawDp.invoiceAgreement.instructions, 500),
      }
    }
  }

  const now = new Date().toISOString()
  const next = {
    stripeSecretEnc: await updateEnc('stripeSecretEnc', 'stripeSecretKey', 'clearStripeSecretKey'),
    stripeWebhookSecretEnc: await updateEnc('stripeWebhookSecretEnc', 'stripeWebhookSecret', 'clearStripeWebhookSecret'),
    paystackSecretEnc: await updateEnc('paystackSecretEnc', 'paystackSecretKey', 'clearPaystackSecretKey'),
    flwSecretEnc: await updateEnc('flwSecretEnc', 'flwSecretKey', 'clearFlwSecretKey'),
    flwWebhookHashEnc: await updateEnc('flwWebhookHashEnc', 'flwWebhookHash', 'clearFlwWebhookHash'),
    paypalClientIdEnc: await updateEnc('paypalClientIdEnc', 'paypalClientId', 'clearPaypalClientId'),
    paypalClientSecretEnc: await updateEnc('paypalClientSecretEnc', 'paypalClientSecret', 'clearPaypalClientSecret'),
    paypalWebhookIdEnc: await updateEnc('paypalWebhookIdEnc', 'paypalWebhookId', 'clearPaypalWebhookId'),
    paypalMode: body?.paypalMode === 'sandbox' ? 'sandbox' : body?.paypalMode === 'live' ? 'live' : existing.paypalMode || 'live',
    coinbaseApiKeyEnc: await updateEnc('coinbaseApiKeyEnc', 'coinbaseApiKey', 'clearCoinbaseApiKey'),
    coinbaseWebhookSecretEnc: await updateEnc('coinbaseWebhookSecretEnc', 'coinbaseWebhookSecret', 'clearCoinbaseWebhookSecret'),
    nowpaymentsApiKeyEnc: await updateEnc('nowpaymentsApiKeyEnc', 'nowpaymentsApiKey', 'clearNowpaymentsApiKey'),
    nowpaymentsIpnSecretEnc: await updateEnc('nowpaymentsIpnSecretEnc', 'nowpaymentsIpnSecret', 'clearNowpaymentsIpnSecret'),
    directProfiles: mergedDp,
    updatedAt: now,
  }

  await env.DB.prepare(
    `INSERT INTO internal_config (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind(PAYMENT_VAULT_CONFIG_KEY, JSON.stringify(next), now)
    .run()

  return getSanitizedPaymentConfigForAdmin(env)
}

export async function getSanitizedPaymentConfigForAdmin(env) {
  const vault = await readPaymentVaultConfig(env)
  return {
    gateways: {
      stripe: {
        configured: Boolean(vault.stripeSecret.value && vault.stripeWebhookSecret.value),
        secretKeyMasked: maskSecret(vault.stripeSecret.value),
        secretKeySource: vault.stripeSecret.source,
        webhookSecretMasked: maskSecret(vault.stripeWebhookSecret.value),
        webhookSecretSource: vault.stripeWebhookSecret.source,
        webhookPath: '/api/webhooks/payments/stripe',
      },
      paystack: {
        configured: Boolean(vault.paystackSecret.value),
        secretKeyMasked: maskSecret(vault.paystackSecret.value),
        secretKeySource: vault.paystackSecret.source,
        webhookPath: '/api/webhooks/payments/paystack',
      },
      flutterwave: {
        configured: Boolean(vault.flwSecret.value && vault.flwWebhookHash.value),
        secretKeyMasked: maskSecret(vault.flwSecret.value),
        secretKeySource: vault.flwSecret.source,
        webhookHashMasked: maskSecret(vault.flwWebhookHash.value),
        webhookHashSource: vault.flwWebhookHash.source,
        webhookPath: '/api/webhooks/payments/flutterwave',
      },
      paypal: {
        configured: Boolean(vault.paypalClientId.value && vault.paypalClientSecret.value),
        mode: vault.paypalMode,
        clientIdMasked: maskSecret(vault.paypalClientId.value),
        clientIdSource: vault.paypalClientId.source,
        clientSecretMasked: maskSecret(vault.paypalClientSecret.value),
        clientSecretSource: vault.paypalClientSecret.source,
        webhookIdMasked: maskSecret(vault.paypalWebhookId.value),
        webhookPath: '/api/webhooks/payments/paypal',
      },
      coinbase_commerce: {
        configured: Boolean(vault.coinbaseApiKey.value),
        apiKeyMasked: maskSecret(vault.coinbaseApiKey.value),
        apiKeySource: vault.coinbaseApiKey.source,
        webhookSecretMasked: maskSecret(vault.coinbaseWebhookSecret.value),
        webhookPath: '/api/webhooks/payments/coinbase_commerce',
      },
      nowpayments: {
        configured: Boolean(vault.nowpaymentsApiKey.value),
        apiKeyMasked: maskSecret(vault.nowpaymentsApiKey.value),
        apiKeySource: vault.nowpaymentsApiKey.source,
        ipnSecretMasked: maskSecret(vault.nowpaymentsIpnSecret.value),
        webhookPath: '/api/webhooks/payments/nowpayments',
      },
    },
    directProfiles: vault.directProfiles,
    updatedAt: vault.updatedAt,
  }
}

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

export function getPaymentProvidersStatus(env, vault = null) {
  const stripeReady = vault
    ? Boolean(vault.stripeSecret.value && vault.stripeWebhookSecret.value)
    : Boolean(env?.STRIPE_SECRET_KEY?.trim() && env?.STRIPE_WEBHOOK_SECRET?.trim())
  const paystackReady = vault
    ? Boolean(vault.paystackSecret.value)
    : Boolean(env?.PAYSTACK_SECRET_KEY?.trim())
  const flwReady = vault
    ? Boolean(vault.flwSecret.value && vault.flwWebhookHash.value)
    : Boolean(env?.FLW_SECRET_KEY?.trim() && env?.FLW_WEBHOOK_HASH?.trim())
  const paypalReady = vault
    ? Boolean(vault.paypalClientId.value && vault.paypalClientSecret.value)
    : Boolean(env?.PAYPAL_CLIENT_ID?.trim() && env?.PAYPAL_CLIENT_SECRET?.trim())
  const coinbaseReady = vault
    ? Boolean(vault.coinbaseApiKey.value)
    : Boolean(env?.COINBASE_COMMERCE_API_KEY?.trim())
  const nowpaymentsReady = vault
    ? Boolean(vault.nowpaymentsApiKey.value)
    : Boolean(env?.NOWPAYMENTS_API_KEY?.trim())

  return {
    paystack: {
      configured: paystackReady,
      requiredSecrets: ['PAYSTACK_SECRET_KEY'],
      currencies: ['NGN', 'GHS', 'ZAR', 'KES', 'USD'],
      channels: ['Card', 'Bank Transfer', 'USSD', 'Apple Pay', 'Mobile Money'],
    },
    stripe: {
      configured: stripeReady,
      requiredSecrets: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      currencies: ['USD', 'GBP', 'EUR', 'CAD', 'NGN'],
      channels: ['Card', 'Apple Pay', 'Google Pay', 'Link', 'Klarna / BNPL', 'Bank Debit'],
    },
    flutterwave: {
      configured: flwReady,
      requiredSecrets: ['FLW_SECRET_KEY', 'FLW_WEBHOOK_HASH'],
      currencies: ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'],
      channels: ['Card', 'Bank Transfer', 'USSD', 'M-Pesa', 'Mobile Money', 'Apple Pay'],
    },
    paypal: {
      configured: paypalReady,
      requiredSecrets: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'],
      currencies: ['USD', 'GBP', 'EUR', 'CAD'],
      channels: ['PayPal Balance', 'Venmo', 'Pay Later', 'Debit / Credit Card'],
    },
    coinbase_commerce: {
      configured: coinbaseReady,
      requiredSecrets: ['COINBASE_COMMERCE_API_KEY'],
      currencies: ['USD', 'GBP', 'EUR', 'CAD'],
      channels: ['USDC', 'USDT', 'Bitcoin (BTC)', 'Ethereum (ETH)', 'Solana (SOL)'],
    },
    nowpayments: {
      configured: nowpaymentsReady,
      requiredSecrets: ['NOWPAYMENTS_API_KEY'],
      currencies: ['USD', 'GBP', 'EUR', 'CAD', 'NGN'],
      channels: ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', '300+ Crypto'],
    },
    manual_bank: {
      configured: true,
      requiredSecrets: [],
      channels: ['Local Bank Transfer', 'International Wire', 'Wise / Payoneer'],
    },
    mobile_money: {
      configured: true,
      requiredSecrets: [],
      channels: ['OPay', 'PalmPay', 'Moniepoint', 'M-Pesa', 'MTN MoMo', 'Cash App', 'Zelle'],
    },
    paypal_direct: {
      configured: true,
      requiredSecrets: [],
      channels: ['PayPal.me / Direct PayPal'],
    },
    crypto_direct: {
      configured: true,
      requiredSecrets: [],
      channels: ['USDT (TRC20)', 'USDC', 'BTC', 'ETH', 'SOL'],
    },
    manual_agreement: {
      configured: true,
      requiredSecrets: [],
      channels: ['Official Invoice', 'Installments', 'Custom Agreement'],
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

async function getPayPalAccessToken(clientId, clientSecret, mode = 'live') {
  const baseUrl =
    mode === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
  const auth = btoa(`${clientId}:${clientSecret}`)
  const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || 'PayPal authentication failed.')
  }
  return { accessToken: data.access_token, baseUrl }
}

function buildDirectPaymentInstructions(provider, order, dueMinor, directProfiles) {
  const formattedAmt = formatMoney(dueMinor, order.currency)
  const ref = order.order_reference
  const dp = directProfiles || DEFAULT_DIRECT_PROFILES

  if (provider === 'manual_bank') {
    const b = dp.bankTransfer || {}
    const lines = [
      `Transfer ${formattedAmt} using reference "${ref}".`,
      ...(b.localBankName || b.localAccountNumber
        ? [`Local Bank (${b.localCurrency || 'NGN'}): ${b.localBankName || 'Bank'} · ${b.localAccountName || 'Samuel John-Ibro'} · ${b.localAccountNumber}`]
        : []),
      ...(b.intlBankDetails ? [`International Wire / Domiciliary: ${b.intlBankDetails}`] : []),
      ...(b.wiseOrPayoneer ? [`Wise / Payoneer: ${b.wiseOrPayoneer}`] : []),
      b.instructions || 'After sending, submit your transfer reference or receipt for instant verification.',
    ]
    return lines.join('\n')
  }

  if (provider === 'mobile_money') {
    const m = dp.mobileMoney || {}
    const lines = [
      `Send ${formattedAmt} via Mobile Money / Digital Wallet with reference "${ref}".`,
      ...(m.opayOrPalmpay ? [`OPay / PalmPay: ${m.opayOrPalmpay}`] : []),
      ...(m.moniepointOrKuda ? [`Moniepoint / Kuda: ${m.moniepointOrKuda}`] : []),
      ...(m.mpesaOrMomo ? [`M-Pesa / MTN MoMo: ${m.mpesaOrMomo}`] : []),
      ...(m.cashAppOrZelle ? [`Cash App / Zelle / Venmo: ${m.cashAppOrZelle}`] : []),
      m.instructions || 'Submit your transaction reference or receipt below after sending.',
    ]
    return lines.join('\n')
  }

  if (provider === 'crypto_direct') {
    const c = dp.cryptoDirect || {}
    const lines = [
      `Send the exact equivalent of ${formattedAmt} (Reference: ${ref}) to one of the verified wallets below:`,
      ...(c.usdtTrc20 ? [`USDT (TRC20): ${c.usdtTrc20}`] : []),
      ...(c.usdcSolOrErc20 ? [`USDC (ERC20/SOL): ${c.usdcSolOrErc20}`] : []),
      ...(c.btcAddress ? [`Bitcoin (BTC): ${c.btcAddress}`] : []),
      ...(c.ethAddress ? [`Ethereum (ETH): ${c.ethAddress}`] : []),
      ...(c.solAddress ? [`Solana (SOL): ${c.solAddress}`] : []),
      c.instructions || 'Paste your transaction hash below for confirmation.',
    ]
    return lines.join('\n')
  }

  if (provider === 'paypal_direct') {
    const p = dp.paypalDirect || {}
    const lines = [
      `Send ${formattedAmt} via PayPal with note "${ref}".`,
      ...(p.paypalMeUrl ? [`PayPal Link: ${p.paypalMeUrl}`] : []),
      ...(p.paypalEmail ? [`PayPal Email: ${p.paypalEmail}`] : []),
      p.instructions || 'Submit your PayPal transaction ID below once sent.',
    ]
    return lines.join('\n')
  }

  const inv = dp.invoiceAgreement || {}
  return [
    `Order ${ref} (${formattedAmt}) is reserved under Invoice / Custom Payment Arrangement.`,
    inv.instructions || 'Samuel will send your official invoice or finalize your preferred payment method.',
    ...(inv.supportEmail ? [`Support Email: ${inv.supportEmail}`] : []),
  ].join('\n')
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
    return {
      ok: false,
      error: 'Verified payment amount or currency does not match expected order amount.',
    }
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

  // Feed real verified payment back into the self-learning pricing engine
  if (order.service_id) {
    const snap = parseJsonObjectSafe(order.pricing_snapshot_json, {})
    await recordPricingLearningSignal(db, {
      serviceId: order.service_id,
      signalType: 'order_paid',
      observedAmountMinor: Number(snap.baseCurrencyTotalMinor || order.total_minor || verifiedAmountMinor),
      currency: snap.baseCurrency || order.currency || 'USD',
      weight: 1.5,
      metadata: { provider, orderReference: order.order_reference },
    }).catch(() => {})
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
        ...(origin ? ['Check your tracking link from your order confirmation email.'] : []),
      ].join('\n'),
      templateKey: 'payment_confirmed',
      entityType: 'service_order',
      entityId: order.id,
    })
  }

  return { ok: true, orderStatus: nextOrderStatus, paymentStatus: nextPaymentStatus }
}

async function resolveOrderForPublicPayment(db, orderRef, trackingToken) {
  if (trackingToken) {
    const hash = await sha256Hex(trackingToken)
    const byToken = await db
      .prepare('SELECT * FROM service_orders WHERE tracking_token_hash = ?')
      .bind(hash)
      .first()
    if (byToken) return byToken
  }
  if (orderRef) {
    return db
      .prepare('SELECT * FROM service_orders WHERE order_reference = ?')
      .bind(orderRef)
      .first()
  }
  return null
}

export async function handlePublicPaymentRoutes(request, env, url) {
  const path = url.pathname
  if (!path.startsWith('/api/payments') && !path.startsWith('/api/webhooks/payments')) {
    return null
  }

  await ensurePaymentsSchema(env.DB)

  if (path === '/api/payments/providers' && request.method === 'GET') {
    const vault = await readPaymentVaultConfig(env)
    return jsonResponse({
      providers: getPaymentProvidersStatus(env, vault),
      directProfiles: vault.directProfiles,
    })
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

    const order = await resolveOrderForPublicPayment(env.DB, orderRef, trackingToken)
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

    const vault = await readPaymentVaultConfig(env)
    const providers = getPaymentProvidersStatus(env, vault)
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

    // Direct / manual methods (always available, pending admin or receipt verification)
    if (
      provider === 'manual_bank' ||
      provider === 'mobile_money' ||
      provider === 'crypto_direct' ||
      provider === 'paypal_direct' ||
      provider === 'manual_agreement' ||
      provider === 'external_link'
    ) {
      const instructions = buildDirectPaymentInstructions(
        provider,
        order,
        dueMinor,
        vault.directProfiles
      )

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
          directProfiles: vault.directProfiles,
        },
      })
    }

    const returnBaseUrl = trackingToken
      ? `${url.origin}/orders/${trackingToken}`
      : `${url.origin}/#services`

    // Paystack checkout session initialization (Card, Bank Transfer, USSD, QR, Mobile Money, Apple Pay)
    if (provider === 'paystack') {
      const res = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vault.paystackSecret.value}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: order.customer_email,
          amount: dueMinor,
          currency: order.currency,
          reference: idempotencyKey,
          channels: ['card', 'bank', 'ussd', 'qr', 'mobile_money', 'bank_transfer', 'apple_pay'],
          callback_url: `${returnBaseUrl}?payment_provider=paystack&reference=${encodeURIComponent(idempotencyKey)}`,
          metadata: { orderId: order.id, orderReference: order.order_reference, paymentId },
        }),
      })
      const ps = await res.json().catch(() => ({}))
      if (!res.ok || !ps?.status || !ps?.data?.authorization_url) {
        return jsonResponse({ error: ps?.message || 'Paystack initialization failed.' }, 502)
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

    // Stripe Universal Checkout Session (Card, Apple Pay, Google Pay, Link, Klarna, Bank Debits)
    if (provider === 'stripe') {
      const params = new URLSearchParams()
      params.set('mode', 'payment')
      params.set('customer_email', order.customer_email)
      params.set(
        'success_url',
        `${returnBaseUrl}?payment_provider=stripe&session_id={CHECKOUT_SESSION_ID}`
      )
      params.set('cancel_url', `${returnBaseUrl}?payment=cancelled`)
      params.set('line_items[0][price_data][currency]', order.currency.toLowerCase())
      params.set(
        'line_items[0][price_data][unit_amount]',
        String(toStripeUnitAmount(dueMinor, order.currency))
      )
      params.set('line_items[0][price_data][product_data][name]', `Order ${order.order_reference}`)
      params.set('line_items[0][quantity]', '1')
      params.set('metadata[orderId]', order.id)
      params.set('metadata[paymentId]', paymentId)

      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vault.stripeSecret.value}`,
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

    // Flutterwave Multi-Channel Standard Payment
    if (provider === 'flutterwave') {
      const res = await fetch('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vault.flwSecret.value}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: idempotencyKey,
          amount: dueMinor / 100,
          currency: order.currency,
          payment_options:
            'card,banktransfer,ussd,mpesa,mobilemoneyghana,mobilemoneyuganda,mobilemoneyrwanda,mobilemoneyzambia,account,barter',
          redirect_url: `${returnBaseUrl}?payment_provider=flutterwave`,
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

    // PayPal Orders v2 Checkout
    if (provider === 'paypal') {
      let auth
      try {
        auth = await getPayPalAccessToken(
          vault.paypalClientId.value,
          vault.paypalClientSecret.value,
          vault.paypalMode
        )
      } catch (err) {
        return jsonResponse({ error: err.message }, 502)
      }

      // PayPal Orders v2 supports 23 settlement currencies; if order is in another local currency (e.g. NGN/GHS/KES),
      // settle transparently in its locked USD base equivalent so PayPal checkout always works worldwide.
      let paypalCurrency = String(order.currency || 'USD').toUpperCase()
      let paypalAmountMinor = dueMinor
      if (!PAYPAL_SUPPORTED_CURRENCIES.has(paypalCurrency)) {
        const snap = parseJsonObjectSafe(order.pricing_snapshot_json, {})
        const baseUsdTotal = Number(snap?.baseCurrencyTotalMinor || 0)
        const orderTotal = Number(order.total_minor || 0)
        if (baseUsdTotal > 0 && orderTotal > 0) {
          paypalAmountMinor = Math.max(100, Math.round((dueMinor / orderTotal) * baseUsdTotal))
        } else {
          const fxRate = Number(snap?.fxSnapshot?.rate || 0)
          paypalAmountMinor = fxRate > 0 ? Math.max(100, Math.round(dueMinor / fxRate)) : dueMinor
        }
        paypalCurrency = 'USD'
      }
      const paypalValueStr = PAYPAL_ZERO_DECIMAL_CURRENCIES.has(paypalCurrency)
        ? String(Math.round(paypalAmountMinor / 100))
        : (paypalAmountMinor / 100).toFixed(2)

      const res = await fetch(`${auth.baseUrl}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.accessToken}`,
          'Content-Type': 'application/json',
          'PayPal-Request-Id': idempotencyKey,
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [
            {
              reference_id: order.order_reference,
              custom_id: paymentId,
              amount: {
                currency_code: paypalCurrency,
                value: paypalValueStr,
              },
            },
          ],
          application_context: {
            brand_name: 'chomkaTECH™ — Samuel John-Ibro',
            return_url: `${returnBaseUrl}?payment_provider=paypal`,
            cancel_url: `${returnBaseUrl}?payment=cancelled`,
          },
        }),
      })
      const pp = await res.json().catch(() => ({}))
      const approveLink = (pp?.links || []).find((l) => l.rel === 'approve')?.href
      if (!res.ok || !pp?.id || !approveLink) {
        return jsonResponse({ error: pp?.message || 'PayPal order creation failed.' }, 502)
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, provider_session_id,
          idempotency_key, amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'paypal', ?, ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          pp.id,
          pp.id,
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
          provider: 'paypal',
          checkoutUrl: approveLink,
          reference: pp.id,
        },
      })
    }

    // Coinbase Commerce Crypto Checkout
    if (provider === 'coinbase_commerce') {
      const res = await fetch('https://api.commerce.coinbase.com/charges', {
        method: 'POST',
        headers: {
          'X-CC-Api-Key': vault.coinbaseApiKey.value,
          'X-CC-Version': '2018-03-22',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: `Order ${order.order_reference}`,
          description: `Service order ${order.order_reference}`,
          pricing_type: 'fixed_price',
          local_price: {
            amount: (dueMinor / 100).toFixed(2),
            currency: order.currency,
          },
          metadata: { orderId: order.id, paymentId, orderReference: order.order_reference },
          redirect_url: `${returnBaseUrl}?payment_provider=coinbase_commerce`,
          cancel_url: `${returnBaseUrl}?payment=cancelled`,
        }),
      })
      const cb = await res.json().catch(() => ({}))
      if (!res.ok || !cb?.data?.hosted_url) {
        return jsonResponse({ error: cb?.error?.message || 'Coinbase Commerce initialization failed.' }, 502)
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, provider_session_id,
          idempotency_key, amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'coinbase_commerce', ?, ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          cb.data.code || cb.data.id,
          cb.data.id,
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
          provider: 'coinbase_commerce',
          checkoutUrl: cb.data.hosted_url,
          reference: cb.data.code || cb.data.id,
        },
      })
    }

    // NOWPayments Crypto Checkout
    if (provider === 'nowpayments') {
      const res = await fetch('https://api.nowpayments.io/v1/invoice', {
        method: 'POST',
        headers: {
          'x-api-key': vault.nowpaymentsApiKey.value,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          price_amount: Number((dueMinor / 100).toFixed(2)),
          price_currency: order.currency.toLowerCase(),
          order_id: paymentId,
          order_description: `Order ${order.order_reference}`,
          ipn_callback_url: `${url.origin}/api/webhooks/payments/nowpayments`,
          success_url: `${returnBaseUrl}?payment_provider=nowpayments`,
          cancel_url: `${returnBaseUrl}?payment=cancelled`,
        }),
      })
      const np = await res.json().catch(() => ({}))
      if (!res.ok || !np?.invoice_url) {
        return jsonResponse({ error: np?.message || 'NOWPayments initialization failed.' }, 502)
      }

      await env.DB.prepare(
        `INSERT INTO order_payments (
          id, order_id, milestone_id, provider, provider_reference, provider_session_id,
          idempotency_key, amount_minor, currency, payment_kind, status, verified_server_side,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'nowpayments', ?, ?, ?, ?, ?, ?, 'initiated', 0, ?, ?)`
      )
        .bind(
          paymentId,
          order.id,
          milestoneId,
          String(np.id || idempotencyKey),
          String(np.id || ''),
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
          provider: 'nowpayments',
          checkoutUrl: np.invoice_url,
          reference: String(np.id || idempotencyKey),
        },
      })
    }
  }

  // Server-side customer proof submission for Bank Transfer / Mobile Money / Direct Crypto / PayPal.me
  if (path === '/api/payments/submit-proof' && request.method === 'POST') {
    const parsed = await readJsonBody(request, 6 * 1024 * 1024)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const trackingToken = cleanSingleLine(body?.trackingToken, 160)
    const paymentId = cleanSingleLine(body?.paymentId, 64)
    const transferReference = cleanSingleLine(body?.transferReference, 160)
    const senderNote = cleanMultiline(body?.senderNote, 500)

    if (!trackingToken) {
      return jsonResponse({ error: 'Private tracking token is required.' }, 400)
    }
    if (!transferReference && !body?.receiptBase64) {
      return jsonResponse(
        { error: 'Please enter your transfer reference / transaction hash or attach a receipt screenshot.' },
        400
      )
    }

    const order = await resolveOrderForPublicPayment(env.DB, '', trackingToken)
    if (!order) return jsonResponse({ error: 'Order not found.' }, 404)

    const payment = paymentId
      ? await env.DB.prepare('SELECT * FROM order_payments WHERE id = ? AND order_id = ?')
          .bind(paymentId, order.id)
          .first()
      : await env.DB.prepare(
          'SELECT * FROM order_payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1'
        )
          .bind(order.id)
          .first()

    if (!payment) return jsonResponse({ error: 'Payment record not found.' }, 404)

    let receiptMediaId = payment.receipt_media_id || ''
    if (typeof body?.receiptBase64 === 'string' && body.receiptBase64.trim()) {
      const mimeType = cleanSingleLine(body?.receiptMimeType, 60).toLowerCase()
      if (!ALLOWED_RECEIPT_MIMES.has(mimeType)) {
        return jsonResponse({ error: 'Receipt must be PNG, JPEG, WebP, or PDF.' }, 400)
      }
      const cleanB64 = body.receiptBase64.replace(/^data:[^;]+;base64,/, '').trim()
      let bytes
      try {
        const bin = atob(cleanB64)
        if (bin.length > 4 * 1024 * 1024) {
          return jsonResponse({ error: 'Receipt file must be 4 MB or smaller.' }, 413)
        }
        bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
      } catch {
        return jsonResponse({ error: 'Invalid receipt upload encoding.' }, 400)
      }

      try {
        const stored = await storeMediaBufferInDb(env.DB, {
          filename: cleanSingleLine(body?.receiptFilename, 100) || `receipt-${order.order_reference}.png`,
          mimeType,
          bytes,
          visibility: 'private',
          ownerScope: 'payment_receipt',
          metadata: { orderId: order.id, paymentId: payment.id },
        })
        receiptMediaId = stored.id
      } catch (err) {
        return jsonResponse({ error: err.message || 'Invalid receipt file.' }, 400)
      }
    }

    const now = new Date().toISOString()
    const existingMeta = parseJsonObjectSafe(payment.raw_metadata_json, {})
    const updatedMeta = {
      ...existingMeta,
      customerTransferReference: transferReference || existingMeta.customerTransferReference || '',
      customerSenderNote: senderNote || existingMeta.customerSenderNote || '',
      proofSubmittedAt: now,
    }

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE order_payments
         SET provider_reference = COALESCE(NULLIF(?, ''), provider_reference),
             receipt_media_id = ?,
             raw_metadata_json = ?,
             updated_at = ?
         WHERE id = ?`
      ).bind(
        transferReference,
        receiptMediaId,
        JSON.stringify(updatedMeta),
        now,
        payment.id
      ),
      env.DB.prepare(
        `UPDATE service_orders
         SET payment_status = CASE WHEN payment_status = 'paid' THEN 'paid' ELSE 'pending_verification' END,
             next_required_action = 'Payment proof received — verifying and confirming your order shortly.',
             updated_at = ?
         WHERE id = ?`
      ).bind(now, order.id),
      env.DB.prepare(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_type, actor_id, public_note, created_at
        ) VALUES (?, ?, ?, ?, 'customer', ?, ?, ?)`
      ).bind(
        crypto.randomUUID().replace(/-/g, ''),
        order.id,
        order.order_status,
        order.order_status,
        order.customer_email,
        `Customer submitted payment proof${transferReference ? ` (Ref: ${transferReference})` : ''}. Pending admin verification.`,
        now
      ),
    ])

    return jsonResponse({
      ok: true,
      status: 'pending_verification',
      receiptUploaded: Boolean(receiptMediaId),
    })
  }

  // Server-side gateway return verification (Stripe, Paystack, Flutterwave, PayPal)
  if (path === '/api/payments/verify-return' && request.method === 'POST') {
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const body = parsed.data

    const trackingToken = cleanSingleLine(body?.trackingToken, 160)
    const provider = cleanSingleLine(body?.provider, 40)
    const reference = cleanSingleLine(body?.reference || body?.sessionId || body?.transactionId || body?.token, 160)
    if (!trackingToken || !provider || !reference) {
      return jsonResponse({ error: 'trackingToken, provider, and reference are required.' }, 400)
    }

    const order = await resolveOrderForPublicPayment(env.DB, '', trackingToken)
    if (!order) return jsonResponse({ error: 'Order not found.' }, 404)

    const vault = await readPaymentVaultConfig(env)

    if (provider === 'stripe' && vault.stripeSecret.value) {
      const res = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(reference)}`,
        { headers: { Authorization: `Bearer ${vault.stripeSecret.value}` } }
      )
      const st = await res.json().catch(() => ({}))
      if (res.ok && st?.payment_status === 'paid') {
        const payRow = await env.DB.prepare(
          'SELECT id FROM order_payments WHERE order_id = ? AND (provider_session_id = ? OR id = ?)'
        )
          .bind(order.id, st.id, st?.metadata?.paymentId || '')
          .first()
        if (payRow) {
          const rec = await reconcileSuccessfulPayment(env.DB, env, {
            paymentId: payRow.id,
            provider: 'stripe',
            providerReference: st.payment_intent || st.id,
            verifiedAmountMinor: Number(st.amount_total || 0),
            verifiedCurrency: (st.currency || 'USD').toUpperCase(),
            verificationMethod: 'api_return_verify',
            origin: url.origin,
          })
          return jsonResponse({ ok: rec.ok, verified: rec.ok, ...rec })
        }
      }
      return jsonResponse({ ok: false, verified: false, error: 'Stripe payment not confirmed yet.' }, 400)
    }

    if (provider === 'paystack' && vault.paystackSecret.value) {
      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        { headers: { Authorization: `Bearer ${vault.paystackSecret.value}` } }
      )
      const ps = await res.json().catch(() => ({}))
      if (res.ok && ps?.status && ps?.data?.status === 'success') {
        const payRow = await env.DB.prepare(
          'SELECT id FROM order_payments WHERE order_id = ? AND (provider_reference = ? OR id = ?)'
        )
          .bind(order.id, ps.data.reference || reference, ps?.data?.metadata?.paymentId || '')
          .first()
        if (payRow) {
          const rec = await reconcileSuccessfulPayment(env.DB, env, {
            paymentId: payRow.id,
            provider: 'paystack',
            providerReference: ps.data.reference || reference,
            verifiedAmountMinor: Number(ps.data.amount || 0),
            verifiedCurrency: (ps.data.currency || 'NGN').toUpperCase(),
            verificationMethod: 'api_return_verify',
            origin: url.origin,
          })
          return jsonResponse({ ok: rec.ok, verified: rec.ok, ...rec })
        }
      }
      return jsonResponse({ ok: false, verified: false, error: 'Paystack payment not confirmed yet.' }, 400)
    }

    if (provider === 'flutterwave' && vault.flwSecret.value) {
      const res = await fetch(
        `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(reference)}/verify`,
        { headers: { Authorization: `Bearer ${vault.flwSecret.value}` } }
      )
      const flw = await res.json().catch(() => ({}))
      if (res.ok && flw?.status === 'success' && flw?.data?.status === 'successful') {
        const payRow = await env.DB.prepare(
          'SELECT id FROM order_payments WHERE order_id = ? AND (provider_reference = ? OR id = ?)'
        )
          .bind(order.id, flw.data.tx_ref || '', flw?.data?.meta?.paymentId || '')
          .first()
        if (payRow) {
          const rec = await reconcileSuccessfulPayment(env.DB, env, {
            paymentId: payRow.id,
            provider: 'flutterwave',
            providerReference: flw.data.tx_ref || String(flw.data.id),
            verifiedAmountMinor: Math.round(Number(flw.data.amount || 0) * 100),
            verifiedCurrency: (flw.data.currency || 'NGN').toUpperCase(),
            verificationMethod: 'api_return_verify',
            origin: url.origin,
          })
          return jsonResponse({ ok: rec.ok, verified: rec.ok, ...rec })
        }
      }
      return jsonResponse({ ok: false, verified: false, error: 'Flutterwave payment not confirmed yet.' }, 400)
    }

    if (provider === 'paypal' && vault.paypalClientId.value && vault.paypalClientSecret.value) {
      try {
        const auth = await getPayPalAccessToken(
          vault.paypalClientId.value,
          vault.paypalClientSecret.value,
          vault.paypalMode
        )
        const res = await fetch(`${auth.baseUrl}/v2/checkout/orders/${encodeURIComponent(reference)}/capture`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            'Content-Type': 'application/json',
          },
        })
        const pp = await res.json().catch(() => ({}))
        const capture = pp?.purchase_units?.[0]?.payments?.captures?.[0]
        if (res.ok && pp?.status === 'COMPLETED' && capture?.amount?.value) {
          const payRow = await env.DB.prepare(
            'SELECT id FROM order_payments WHERE order_id = ? AND (provider_reference = ? OR provider_session_id = ?)'
          )
            .bind(order.id, reference, reference)
            .first()
          if (payRow) {
            const rec = await reconcileSuccessfulPayment(env.DB, env, {
              paymentId: payRow.id,
              provider: 'paypal',
              providerReference: capture.id || reference,
              verifiedAmountMinor: Math.round(Number(capture.amount.value) * 100),
              verifiedCurrency: (capture.amount.currency_code || 'USD').toUpperCase(),
              verificationMethod: 'paypal_capture_verify',
              origin: url.origin,
            })
            return jsonResponse({ ok: rec.ok, verified: rec.ok, ...rec })
          }
        }
      } catch (err) {
        return jsonResponse({ ok: false, verified: false, error: err.message }, 502)
      }
      return jsonResponse({ ok: false, verified: false, error: 'PayPal capture not confirmed yet.' }, 400)
    }

    return jsonResponse({ ok: false, verified: false, error: 'Unsupported or unconfigured provider.' }, 400)
  }

  // Idempotent, signature-verified Webhook handler
  const webhookMatch = path.match(
    /^\/api\/webhooks\/payments\/(paystack|stripe|flutterwave|coinbase_commerce|nowpayments|paypal)$/
  )
  if (webhookMatch && request.method === 'POST') {
    const provider = webhookMatch[1]
    const rawBody = await request.text()
    const vault = await readPaymentVaultConfig(env)

    let verified = false
    if (provider === 'paystack') {
      const secret = vault.paystackSecret.value
      const sig = request.headers.get('x-paystack-signature') || ''
      if (!secret) return jsonResponse({ error: 'Paystack webhook secret not configured.' }, 503)
      const expected = await hmacHex('SHA-512', secret, rawBody)
      verified = constantTimeStringEqual(sig, expected)
    } else if (provider === 'stripe') {
      const secret = vault.stripeWebhookSecret.value
      const sig = request.headers.get('stripe-signature') || ''
      if (!secret) return jsonResponse({ error: 'Stripe webhook secret not configured.' }, 503)
      verified = await verifyStripeWebhookSignature(rawBody, sig, secret)
    } else if (provider === 'flutterwave') {
      const hash = vault.flwWebhookHash.value
      const sig = request.headers.get('verif-hash') || ''
      if (!hash) return jsonResponse({ error: 'Flutterwave webhook hash not configured.' }, 503)
      verified = constantTimeStringEqual(sig, hash)
    } else if (provider === 'coinbase_commerce') {
      const secret = vault.coinbaseWebhookSecret.value
      const sig = request.headers.get('x-cc-webhook-signature') || ''
      if (!secret) return jsonResponse({ error: 'Coinbase Commerce webhook secret not configured.' }, 503)
      const expected = await hmacHex('SHA-256', secret, rawBody)
      verified = constantTimeStringEqual(sig, expected)
    } else if (provider === 'nowpayments') {
      const secret = vault.nowpaymentsIpnSecret.value
      const sig = request.headers.get('x-nowpayments-sig') || ''
      if (!secret) return jsonResponse({ error: 'NOWPayments IPN secret not configured.' }, 503)
      try {
        const obj = JSON.parse(rawBody)
        const sorted = Object.keys(obj)
          .sort()
          .reduce((acc, k) => {
            acc[k] = obj[k]
            return acc
          }, {})
        const expected = await hmacHex('SHA-512', secret, JSON.stringify(sorted))
        verified = constantTimeStringEqual(sig, expected)
      } catch {
        verified = false
      }
    } else if (provider === 'paypal') {
      if (!vault.paypalClientId.value || !vault.paypalClientSecret.value || !vault.paypalWebhookId.value) {
        return jsonResponse({ error: 'PayPal webhook verification credentials not configured.' }, 503)
      }
      try {
        const auth = await getPayPalAccessToken(
          vault.paypalClientId.value,
          vault.paypalClientSecret.value,
          vault.paypalMode
        )
        const verifyRes = await fetch(`${auth.baseUrl}/v1/notifications/verify-webhook-signature`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            auth_algo: request.headers.get('paypal-auth-algo') || '',
            cert_url: request.headers.get('paypal-cert-url') || '',
            transmission_id: request.headers.get('paypal-transmission-id') || '',
            transmission_sig: request.headers.get('paypal-transmission-sig') || '',
            transmission_time: request.headers.get('paypal-transmission-time') || '',
            webhook_id: vault.paypalWebhookId.value,
            webhook_event: JSON.parse(rawBody),
          }),
        })
        const vBody = await verifyRes.json().catch(() => ({}))
        verified = verifyRes.ok && vBody?.verification_status === 'SUCCESS'
      } catch {
        verified = false
      }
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
      event?.id || event?.event?.id || event?.payment_id || event?.data?.id || `${provider}-${Date.now()}`,
      120
    )
    const eventType = cleanSingleLine(
      event?.event?.type || event?.event || event?.event_type || event?.type || event?.payment_status,
      80
    )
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
    } else if (provider === 'coinbase_commerce' && eventType === 'charge:confirmed') {
      isChargeSuccess = true
      const charge = event?.event?.data || {}
      providerReference = cleanSingleLine(charge.code || charge.id, 120)
      verifiedAmountMinor = Math.round(Number(charge?.pricing?.local?.amount || 0) * 100)
      verifiedCurrency = (charge?.pricing?.local?.currency || 'USD').toUpperCase()
      paymentId = cleanSingleLine(charge?.metadata?.paymentId, 64)
    } else if (provider === 'nowpayments' && event?.payment_status === 'finished') {
      isChargeSuccess = true
      providerReference = cleanSingleLine(String(event?.payment_id || ''), 120)
      verifiedAmountMinor = Math.round(Number(event?.price_amount || 0) * 100)
      verifiedCurrency = (event?.price_currency || 'USD').toUpperCase()
      paymentId = cleanSingleLine(event?.order_id, 64)
    } else if (provider === 'paypal' && eventType === 'PAYMENT.CAPTURE.COMPLETED') {
      isChargeSuccess = true
      const resource = event?.resource || {}
      providerReference = cleanSingleLine(resource.id, 120)
      verifiedAmountMinor = Math.round(Number(resource?.amount?.value || 0) * 100)
      verifiedCurrency = (resource?.amount?.currency_code || 'USD').toUpperCase()
      paymentId = cleanSingleLine(resource?.custom_id, 64)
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

  if (path === '/api/admin/payments/config' && request.method === 'GET') {
    const denied = requirePermission(session, 'payments:read')
    if (denied) return denied
    const config = await getSanitizedPaymentConfigForAdmin(env)
    return jsonResponse(config)
  }

  if (path === '/api/admin/payments/config' && request.method === 'PUT') {
    const denied = requirePermission(session, 'payments:write')
    if (denied) return denied
    const parsed = await readJsonBody(request)
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status)
    const config = await savePaymentVaultConfig(env, parsed.data || {})
    await recordAuditLog(env.DB, {
      session,
      request,
      action: 'payments.config_update',
      entityType: 'payment_config',
      summary: 'Updated encrypted payment gateway keys / direct payout profiles.',
    })
    return jsonResponse({ ok: true, ...config })
  }

  if (path === '/api/admin/payments' && request.method === 'GET') {
    const denied = requirePermission(session, 'payments:read')
    if (denied) return denied

    const [vault, { results: payments }, { results: events }, { results: refunds }] =
      await Promise.all([
        readPaymentVaultConfig(env),
        env.DB.prepare('SELECT * FROM order_payments ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM payment_events ORDER BY created_at DESC LIMIT 100').all(),
        env.DB.prepare('SELECT * FROM payment_refunds ORDER BY created_at DESC LIMIT 100').all(),
      ])
    return jsonResponse({
      providers: getPaymentProvidersStatus(env, vault),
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
      summary: `Recorded refund of ${formatMoney(refundMinor, payment.currency)} (${reason || 'No reason'})`,
    })
    return jsonResponse({ ok: true })
  }

  return null
}
