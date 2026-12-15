import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import { toStripeUnitAmount } from '../worker/payments.js'
import {
  COUNTRY_TO_CURRENCY,
  WORLD_CURRENCIES,
  detectVisitorLocaleFromRequest,
  parseCountryFromLanguages,
  resolveCountryFromTimezone,
  resolveCurrencyForCountry,
} from '../src/data/geoCurrency.js'
import {
  SUPPORTED_CURRENCY_CODES,
  formatMinorMoney,
  roundToFriendlyMinorPrice,
} from '../src/data/servicesMeta.js'
import { createTestEnv, makeAdminRequest } from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

function makeCfRequest(path, { cf = null, headers = {} } = {}) {
  const req = new Request(`https://sji.sjip.workers.dev${path}`, { headers })
  if (cf) {
    Object.defineProperty(req, 'cf', { value: cf, configurable: true })
  }
  return req
}

describe('Automatic Geolocation -> Best Currency System', () => {
  it('maps countries worldwide accurately to their exact local or best regional currency', () => {
    const cases = [
      ['NG', 'NGN'],
      ['GH', 'GHS'],
      ['KE', 'KES'],
      ['ZA', 'ZAR'],
      ['SN', 'XOF'],
      ['CI', 'XOF'],
      ['CM', 'XAF'],
      ['EG', 'EGP'],
      ['GB', 'GBP'],
      ['DE', 'EUR'],
      ['FR', 'EUR'],
      ['ES', 'EUR'],
      ['IT', 'EUR'],
      ['IE', 'EUR'],
      ['CH', 'CHF'],
      ['SE', 'SEK'],
      ['PL', 'PLN'],
      ['TR', 'TRY'],
      ['US', 'USD'],
      ['CA', 'CAD'],
      ['MX', 'MXN'],
      ['BR', 'BRL'],
      ['IN', 'INR'],
      ['PK', 'PKR'],
      ['AE', 'AED'],
      ['SA', 'SAR'],
      ['JP', 'JPY'],
      ['KR', 'KRW'],
      ['SG', 'SGD'],
      ['AU', 'AUD'],
      ['NZ', 'NZD'],
      ['PH', 'PHP'],
      ['ID', 'IDR'],
      ['VN', 'VND'],
    ]

    for (const [country, expectedCurrency] of cases) {
      const resolved = resolveCurrencyForCountry(country)
      expect(resolved.currency, `Expected ${country} -> ${expectedCurrency}`).toBe(expectedCurrency)
      expect(SUPPORTED_CURRENCY_CODES.has(resolved.currency)).toBe(true)
    }

    // Every mapped country resolves to a valid supported currency
    for (const [cc, cur] of Object.entries(COUNTRY_TO_CURRENCY)) {
      expect(SUPPORTED_CURRENCY_CODES.has(cur), `Unsupported currency ${cur} for ${cc}`).toBe(true)
    }
    expect(WORLD_CURRENCIES.length).toBeGreaterThanOrEqual(50)
  })

  it('resolves Cloudflare request.cf, edge headers, timezone & Accept-Language with proper precedence and Tor/unknown safety', () => {
    // 1. Authoritative Cloudflare request.cf overrides Accept-Language (e.g. traveler with en-US browser in Lagos)
    const lagosTraveler = detectVisitorLocaleFromRequest(
      makeCfRequest('/api/visitor/locale', {
        cf: { country: 'NG', city: 'Lagos', region: 'Lagos', timezone: 'Africa/Lagos', continent: 'AF' },
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      })
    )
    expect(lagosTraveler.country).toBe('NG')
    expect(lagosTraveler.currency).toBe('NGN')
    expect(lagosTraveler.city).toBe('Lagos')
    expect(lagosTraveler.confident).toBe(true)
    expect(lagosTraveler.detectionSource).toBe('cloudflare_cf')

    // 2. CF-IPCountry header works when request.cf is absent
    const londonHeader = detectVisitorLocaleFromRequest(
      makeCfRequest('/api/visitor/locale', {
        headers: { 'cf-ipcountry': 'GB', 'accept-language': 'en-US' },
      })
    )
    expect(londonHeader.country).toBe('GB')
    expect(londonHeader.currency).toBe('GBP')
    expect(londonHeader.confident).toBe(true)
    expect(londonHeader.detectionSource).toBe('edge_header')

    // 3. Cloudflare special codes ('XX', 'T1' Tor) are safely ignored -> falls back to Accept-Language region
    const torGerman = detectVisitorLocaleFromRequest(
      makeCfRequest('/api/visitor/locale', {
        cf: { country: 'T1' },
        headers: { 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' },
      })
    )
    expect(torGerman.country).toBe('DE')
    expect(torGerman.currency).toBe('EUR')
    expect(torGerman.detectionSource).toBe('accept_language')

    // 4. Timezone & language parsers handle major locations cleanly
    expect(resolveCountryFromTimezone('Africa/Lagos')).toBe('NG')
    expect(resolveCountryFromTimezone('Asia/Calcutta')).toBe('IN')
    expect(resolveCountryFromTimezone('Europe/London')).toBe('GB')
    expect(resolveCountryFromTimezone('Asia/Tokyo')).toBe('JP')
    expect(resolveCountryFromTimezone('America/Toronto')).toBe('CA')
    expect(resolveCountryFromTimezone('Australia/Sydney')).toBe('AU')
    expect(parseCountryFromLanguages('en-NG,en;q=0.9')).toBe('NG')
    expect(parseCountryFromLanguages('fr-CA,fr;q=0.8')).toBe('CA')
    expect(parseCountryFromLanguages('ja')).toBe('JP')
    // Bare 'en' does NOT falsely force US (so timezone detection wins!)
    expect(parseCountryFromLanguages('en')).toBe('')
  })

  it(
    'serves private uncached /api/visitor/locale & /api/services with per-visitor currency and zero cross-user leakage',
    async () => {
      const { env } = createTestEnv()

      const ngRes = await worker.fetch(
      makeCfRequest('/api/visitor/locale', {
        cf: { country: 'NG', city: 'Abuja', timezone: 'Africa/Lagos', continent: 'AF' },
      }),
      env,
      ctx
    )
    expect(ngRes.status).toBe(200)
    expect(ngRes.headers.get('cache-control')).toContain('private')
    expect(ngRes.headers.get('cache-control')).toContain('no-store')
    const ngData = await ngRes.json()
    expect(ngData.visitor.country).toBe('NG')
    expect(ngData.visitor.currency).toBe('NGN')
    expect(ngData.fx.rates.NGN).toBeGreaterThan(0)
    expect(ngData.fx.rates.JPY).toBeGreaterThan(0)
    expect(ngData.fx.rates.INR).toBeGreaterThan(0)

    const jpRes = await worker.fetch(
      makeCfRequest('/api/services', {
        cf: { country: 'JP', city: 'Tokyo', timezone: 'Asia/Tokyo', continent: 'AS' },
      }),
      env,
      ctx
    )
    expect(jpRes.status).toBe(200)
    expect(jpRes.headers.get('cache-control')).toContain('private')
    const jpData = await jpRes.json()
    expect(jpData.visitor.country).toBe('JP')
    expect(jpData.visitor.currency).toBe('JPY')

    // Guest checkout works cleanly in any auto-detected global currency (e.g. JPY, INR, EUR)
    const svc = jpData.services[0]
    for (const cur of ['JPY', 'INR', 'GBP', 'EUR', 'XOF']) {
      const ordRes = await worker.fetch(
        makeAdminRequest('/api/orders', {
          method: 'POST',
          body: {
            serviceId: svc.id,
            packageId: svc.packages[0].id,
            displayCurrency: cur,
            customerName: `Client ${cur}`,
            customerEmail: `client-${cur.toLowerCase()}@example.com`,
            consentAccepted: true,
          },
        }),
        env,
        ctx
      )
      expect(ordRes.status, `Order creation failed for ${cur}`).toBe(201)
      const { order } = await ordRes.json()
      expect(order.currency).toBe(cur)
      expect(order.totalMinor).toBeGreaterThan(0)
    }
  }, 15000)

  it('formats zero-decimal & high-denomination currencies cleanly and computes exact Stripe unit_amount', () => {
    // Zero-decimal currencies format cleanly with no decimal cents
    expect(formatMinorMoney(6800000, 'JPY')).toMatch(/68,000/)
    expect(formatMinorMoney(6800000, 'JPY')).not.toContain('.00')
    expect(roundToFriendlyMinorPrice(72345600, 'IDR') % 1000000).toBe(0)

    // Stripe zero-decimal currencies divide by 100; 2-decimal currencies keep minor units
    expect(toStripeUnitAmount(1500000, 'JPY')).toBe(15000)
    expect(toStripeUnitAmount(27500000, 'XOF')).toBe(275000)
    expect(toStripeUnitAmount(50000, 'USD')).toBe(50000)
    expect(toStripeUnitAmount(7500000, 'NGN')).toBe(7500000)
  })
})
