import { useCallback, useEffect, useState } from 'react'

export function PaymentSetupPanel({ onNotify }) {
  const [config, setConfig] = useState(null)
  const [busy, setBusy] = useState(false)
  const [keys, setKeys] = useState({
    stripeSecretKey: '',
    stripeWebhookSecret: '',
    paystackSecretKey: '',
    flwSecretKey: '',
    flwWebhookHash: '',
    paypalClientId: '',
    paypalClientSecret: '',
    paypalWebhookId: '',
    paypalMode: 'live',
    coinbaseApiKey: '',
    coinbaseWebhookSecret: '',
    nowpaymentsApiKey: '',
    nowpaymentsIpnSecret: '',
  })
  const [dp, setDp] = useState({
    bankTransfer: {
      enabled: true,
      localBankName: '',
      localAccountName: 'Samuel Silachomka John-Ibro',
      localAccountNumber: '',
      localCurrency: 'NGN',
      intlBankDetails: '',
      wiseOrPayoneer: '',
      instructions: '',
    },
    mobileMoney: {
      enabled: true,
      opayOrPalmpay: '',
      moniepointOrKuda: '',
      mpesaOrMomo: '',
      cashAppOrZelle: '',
      instructions: '',
    },
    paypalDirect: {
      enabled: true,
      paypalMeUrl: '',
      paypalEmail: '',
      instructions: '',
    },
    cryptoDirect: {
      enabled: true,
      usdtTrc20: '',
      usdcSolOrErc20: '',
      btcAddress: '',
      ethAddress: '',
      solAddress: '',
      instructions: '',
    },
    invoiceAgreement: {
      enabled: true,
      supportEmail: 'samueljohnibrotech@gmail.com',
      supportWhatsapp: '',
      instructions: '',
    },
  })

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/payments/config', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setConfig(data)
      if (data?.directProfiles) setDp(data.directProfiles)
      if (data?.gateways?.paypal?.mode) {
        setKeys((k) => ({ ...k, paypalMode: data.gateways.paypal.mode }))
      }
    } catch (err) {
      onNotify?.(err.message || 'Could not load payment config.', 'error')
    }
  }, [onNotify])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadConfig()
    })
    return () => {
      active = false
    }
  }, [loadConfig])

  const handleSave = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/admin/payments/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...keys, directProfiles: dp }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save payment settings.')
      setConfig(data)
      setKeys((prev) => ({
        ...prev,
        stripeSecretKey: '',
        stripeWebhookSecret: '',
        paystackSecretKey: '',
        flwSecretKey: '',
        flwWebhookHash: '',
        paypalClientId: '',
        paypalClientSecret: '',
        paypalWebhookId: '',
        coinbaseApiKey: '',
        coinbaseWebhookSecret: '',
        nowpaymentsApiKey: '',
        nowpaymentsIpnSecret: '',
      }))
      onNotify?.('Payment gateways & payout details saved securely.', 'success')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const gw = config?.gateways || {}

  return (
    <form className="admin-stack" onSubmit={handleSave} noValidate>
      <div className="admin-item-card">
        <div className="admin-item-head">
          <div>
            <strong>All-Payment-Types Configuration &amp; Encrypted Gateway Vault</strong>
            <p className="admin-field-hint" style={{ marginTop: 4 }}>
              Online gateway API keys are AES-GCM encrypted at rest in Cloudflare D1 and never
              returned in plaintext. Direct Bank, Mobile Money, PayPal.me, Crypto Wallets &amp;
              Invoice options work immediately for all visitors.
            </p>
          </div>
          <button type="submit" className="admin-btn admin-btn-sm admin-btn-gold" disabled={busy}>
            {busy ? 'Saving...' : 'Save All Payment Settings'}
          </button>
        </div>
      </div>

      {/* Online Instant Gateways */}
      <div className="admin-grid-2" style={{ alignItems: 'start' }}>
        <div className="admin-stack">
          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>Stripe (Global Cards, Apple Pay, Google Pay, Link, Klarna)</strong>
              <span className="admin-chip">{gw.stripe?.configured ? 'Active ✓' : 'Not Connected'}</span>
            </div>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.stripe?.secretKeyMasked
                    ? `Saved: ${gw.stripe.secretKeyMasked} (enter new to replace)`
                    : 'Stripe Secret Key (sk_live_...)'
                }
                value={keys.stripeSecretKey}
                onChange={(e) => setKeys((k) => ({ ...k, stripeSecretKey: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.stripe?.webhookSecretMasked
                    ? `Saved: ${gw.stripe.webhookSecretMasked}`
                    : 'Stripe Webhook Signing Secret (whsec_...)'
                }
                value={keys.stripeWebhookSecret}
                onChange={(e) => setKeys((k) => ({ ...k, stripeWebhookSecret: e.target.value }))}
              />
              <small style={{ color: 'var(--muted)' }}>
                Webhook URL: <code>{origin}/api/webhooks/payments/stripe</code>
              </small>
            </div>
          </div>

          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>Paystack (NGN/GHS/ZAR/KES/USD Cards, Transfer, USSD, Apple Pay)</strong>
              <span className="admin-chip">{gw.paystack?.configured ? 'Active ✓' : 'Not Connected'}</span>
            </div>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.paystack?.secretKeyMasked
                    ? `Saved: ${gw.paystack.secretKeyMasked}`
                    : 'Paystack Secret Key (sk_live_...)'
                }
                value={keys.paystackSecretKey}
                onChange={(e) => setKeys((k) => ({ ...k, paystackSecretKey: e.target.value }))}
              />
              <small style={{ color: 'var(--muted)' }}>
                Webhook URL: <code>{origin}/api/webhooks/payments/paystack</code>
              </small>
            </div>
          </div>

          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>Flutterwave (Cards, M-Pesa, MoMo, USSD, Transfer)</strong>
              <span className="admin-chip">{gw.flutterwave?.configured ? 'Active ✓' : 'Not Connected'}</span>
            </div>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.flutterwave?.secretKeyMasked
                    ? `Saved: ${gw.flutterwave.secretKeyMasked}`
                    : 'Flutterwave Secret Key (FLWSECK-...)'
                }
                value={keys.flwSecretKey}
                onChange={(e) => setKeys((k) => ({ ...k, flwSecretKey: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.flutterwave?.webhookHashMasked
                    ? `Saved: ${gw.flutterwave.webhookHashMasked}`
                    : 'Flutterwave Webhook Secret Hash'
                }
                value={keys.flwWebhookHash}
                onChange={(e) => setKeys((k) => ({ ...k, flwWebhookHash: e.target.value }))}
              />
              <small style={{ color: 'var(--muted)' }}>
                Webhook URL: <code>{origin}/api/webhooks/payments/flutterwave</code>
              </small>
            </div>
          </div>

          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>PayPal Orders v2 (PayPal, Venmo, Pay Later, Cards)</strong>
              <span className="admin-chip">{gw.paypal?.configured ? 'Active ✓' : 'Not Connected'}</span>
            </div>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <select
                className="admin-select"
                value={keys.paypalMode}
                onChange={(e) => setKeys((k) => ({ ...k, paypalMode: e.target.value }))}
              >
                <option value="live">PayPal Live</option>
                <option value="sandbox">PayPal Sandbox</option>
              </select>
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.paypal?.clientIdMasked
                    ? `Saved: ${gw.paypal.clientIdMasked}`
                    : 'PayPal Client ID'
                }
                value={keys.paypalClientId}
                onChange={(e) => setKeys((k) => ({ ...k, paypalClientId: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.paypal?.clientSecretMasked
                    ? `Saved: ${gw.paypal.clientSecretMasked}`
                    : 'PayPal Client Secret'
                }
                value={keys.paypalClientSecret}
                onChange={(e) => setKeys((k) => ({ ...k, paypalClientSecret: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder="PayPal Webhook ID (optional)"
                value={keys.paypalWebhookId}
                onChange={(e) => setKeys((k) => ({ ...k, paypalWebhookId: e.target.value }))}
              />
              <small style={{ color: 'var(--muted)' }}>
                Webhook URL: <code>{origin}/api/webhooks/payments/paypal</code>
              </small>
            </div>
          </div>

          <div className="admin-item-card">
            <div className="admin-item-head">
              <strong>Automated Crypto Gateways (Coinbase Commerce / NOWPayments)</strong>
              <span className="admin-chip">
                {gw.coinbase_commerce?.configured || gw.nowpayments?.configured
                  ? 'Active ✓'
                  : 'Optional'}
              </span>
            </div>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.coinbase_commerce?.apiKeyMasked
                    ? `Coinbase Saved: ${gw.coinbase_commerce.apiKeyMasked}`
                    : 'Coinbase Commerce API Key'
                }
                value={keys.coinbaseApiKey}
                onChange={(e) => setKeys((k) => ({ ...k, coinbaseApiKey: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder="Coinbase Commerce Webhook Secret"
                value={keys.coinbaseWebhookSecret}
                onChange={(e) => setKeys((k) => ({ ...k, coinbaseWebhookSecret: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder={
                  gw.nowpayments?.apiKeyMasked
                    ? `NOWPayments Saved: ${gw.nowpayments.apiKeyMasked}`
                    : 'NOWPayments API Key'
                }
                value={keys.nowpaymentsApiKey}
                onChange={(e) => setKeys((k) => ({ ...k, nowpaymentsApiKey: e.target.value }))}
              />
              <input
                type="password"
                className="admin-input"
                placeholder="NOWPayments IPN Secret"
                value={keys.nowpaymentsIpnSecret}
                onChange={(e) => setKeys((k) => ({ ...k, nowpaymentsIpnSecret: e.target.value }))}
              />
            </div>
          </div>
        </div>

        {/* Right Column: Always-On Direct Payout Details Shown at Checkout */}
        <div className="admin-stack">
          <div className="admin-item-card">
            <strong>Direct Bank Transfer &amp; International Wire / Wise</strong>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  placeholder="Local Bank Name (e.g. GTBank / Access / Zenith)"
                  value={dp.bankTransfer.localBankName}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      bankTransfer: { ...d.bankTransfer, localBankName: e.target.value },
                    }))
                  }
                />
                <input
                  className="admin-input"
                  placeholder="Account Number"
                  value={dp.bankTransfer.localAccountNumber}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      bankTransfer: { ...d.bankTransfer, localAccountNumber: e.target.value },
                    }))
                  }
                />
              </div>
              <input
                className="admin-input"
                placeholder="Account Holder Name"
                value={dp.bankTransfer.localAccountName}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    bankTransfer: { ...d.bankTransfer, localAccountName: e.target.value },
                  }))
                }
              />
              <textarea
                className="admin-textarea"
                rows={2}
                placeholder="International Wire / USD / GBP / EUR Domiciliary details (IBAN, Routing, SWIFT)"
                value={dp.bankTransfer.intlBankDetails}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    bankTransfer: { ...d.bankTransfer, intlBankDetails: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="Wise / Payoneer / Revolut tag or email"
                value={dp.bankTransfer.wiseOrPayoneer}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    bankTransfer: { ...d.bankTransfer, wiseOrPayoneer: e.target.value },
                  }))
                }
              />
            </div>
          </div>

          <div className="admin-item-card">
            <strong>Mobile Money &amp; Digital Wallets</strong>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <input
                className="admin-input"
                placeholder="OPay / PalmPay account number & name"
                value={dp.mobileMoney.opayOrPalmpay}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    mobileMoney: { ...d.mobileMoney, opayOrPalmpay: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="Moniepoint / Kuda account"
                value={dp.mobileMoney.moniepointOrKuda}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    mobileMoney: { ...d.mobileMoney, moniepointOrKuda: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="M-Pesa / MTN MoMo / Airtel Money number"
                value={dp.mobileMoney.mpesaOrMomo}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    mobileMoney: { ...d.mobileMoney, mpesaOrMomo: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="Cash App ($tag) / Zelle / Venmo handle"
                value={dp.mobileMoney.cashAppOrZelle}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    mobileMoney: { ...d.mobileMoney, cashAppOrZelle: e.target.value },
                  }))
                }
              />
            </div>
          </div>

          <div className="admin-item-card">
            <strong>Direct PayPal.me &amp; Crypto Wallet Addresses</strong>
            <div className="admin-stack" style={{ marginTop: 10 }}>
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  placeholder="PayPal.me URL (https://paypal.me/...)"
                  value={dp.paypalDirect.paypalMeUrl}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      paypalDirect: { ...d.paypalDirect, paypalMeUrl: e.target.value },
                    }))
                  }
                />
                <input
                  className="admin-input"
                  placeholder="PayPal Email"
                  value={dp.paypalDirect.paypalEmail}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      paypalDirect: { ...d.paypalDirect, paypalEmail: e.target.value },
                    }))
                  }
                />
              </div>
              <input
                className="admin-input"
                placeholder="USDT (TRC20) Wallet Address"
                value={dp.cryptoDirect.usdtTrc20}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    cryptoDirect: { ...d.cryptoDirect, usdtTrc20: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="USDC (ERC20 / Solana) Wallet Address"
                value={dp.cryptoDirect.usdcSolOrErc20}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    cryptoDirect: { ...d.cryptoDirect, usdcSolOrErc20: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="Bitcoin (BTC) Address"
                value={dp.cryptoDirect.btcAddress}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    cryptoDirect: { ...d.cryptoDirect, btcAddress: e.target.value },
                  }))
                }
              />
              <div className="admin-grid-2">
                <input
                  className="admin-input"
                  placeholder="Ethereum (ETH) Address"
                  value={dp.cryptoDirect.ethAddress}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      cryptoDirect: { ...d.cryptoDirect, ethAddress: e.target.value },
                    }))
                  }
                />
                <input
                  className="admin-input"
                  placeholder="Solana (SOL) Address"
                  value={dp.cryptoDirect.solAddress}
                  onChange={(e) =>
                    setDp((d) => ({
                      ...d,
                      cryptoDirect: { ...d.cryptoDirect, solAddress: e.target.value },
                    }))
                  }
                />
              </div>
            </div>
          </div>

          <div className="admin-item-card">
            <strong>Invoice &amp; Customer Payment Help Contact</strong>
            <div className="admin-grid-2" style={{ marginTop: 10 }}>
              <input
                className="admin-input"
                placeholder="Support Email"
                value={dp.invoiceAgreement.supportEmail}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    invoiceAgreement: { ...d.invoiceAgreement, supportEmail: e.target.value },
                  }))
                }
              />
              <input
                className="admin-input"
                placeholder="Support WhatsApp (+234...)"
                value={dp.invoiceAgreement.supportWhatsapp}
                onChange={(e) =>
                  setDp((d) => ({
                    ...d,
                    invoiceAgreement: { ...d.invoiceAgreement, supportWhatsapp: e.target.value },
                  }))
                }
              />
            </div>
          </div>
        </div>
      </div>
    </form>
  )
}
