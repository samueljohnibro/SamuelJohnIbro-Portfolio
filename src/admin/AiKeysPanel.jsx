import { useCallback, useEffect, useRef, useState } from 'react'

function cleanSingleApiKey(rawValue = '', envNames = []) {
  let text = String(rawValue || '').trim()
  if (!text) return ''

  for (const name of envNames) {
    const lineMatch = text.match(
      new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?${name}\\s*=\\s*([^\\n]+)`, 'i')
    )
    if (lineMatch?.[1]) {
      text = lineMatch[1].trim()
      break
    }
  }

  // Strip surrounding single/double quotes and inline comments
  text = text.replace(/^["'`]+|["'`]+$/g, '').trim()
  return text
}

function extractKeysFromTextOrJson(rawText = '') {
  const text = String(rawText || '').trim()
  if (!text) return { geminiKey: '', openaiKey: '' }

  let geminiKey = ''
  let openaiKey = ''

  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text)
      geminiKey = String(
        obj.GEMINI_API_KEY || obj.geminiApiKey || obj.gemini_api_key || obj.gemini || ''
      ).trim()
      openaiKey = String(
        obj.OPENAI_API_KEY || obj.openaiApiKey || obj.openai_api_key || obj.openai || ''
      ).trim()
    } catch {
      // Fall through to regex extraction
    }
  }

  if (!geminiKey) {
    const named = cleanSingleApiKey(text, ['GEMINI_API_KEY', 'GOOGLE_API_KEY'])
    if (/^AIza[0-9A-Za-z_-]{20,}$/.test(named)) {
      geminiKey = named
    } else {
      const tokenMatch = text.match(/\bAIza[0-9A-Za-z_-]{20,}\b/)
      if (tokenMatch?.[0]) geminiKey = tokenMatch[0]
    }
  }

  if (!openaiKey) {
    const named = cleanSingleApiKey(text, ['OPENAI_API_KEY'])
    if (/^sk-[0-9A-Za-z_-]{16,}$/.test(named)) {
      openaiKey = named
    } else {
      const tokenMatch = text.match(/\bsk-(?:proj-|live-|svcacct-)?[0-9A-Za-z_-]{16,}\b/)
      if (tokenMatch?.[0]) openaiKey = tokenMatch[0]
    }
  }

  return { geminiKey, openaiKey }
}

export function AiKeysPanel({
  initialStatus = null,
  compact = false,
  onStatusChange,
  onOpenFullTab,
  onNotify,
}) {
  const [fetchedStatus, setFetchedStatus] = useState(null)
  const [loading, setLoading] = useState(!initialStatus)

  const aiStatus = fetchedStatus || initialStatus || { configured: false }

  const [geminiInput, setGeminiInput] = useState('')
  const [openaiInput, setOpenaiInput] = useState('')
  const [showGemini, setShowGemini] = useState(false)
  const [showOpenai, setShowOpenai] = useState(false)

  const [preferredProviderOverride, setPreferredProviderOverride] = useState(null)
  const [geminiModelOverride, setGeminiModelOverride] = useState(null)
  const [openaiModelOverride, setOpenaiModelOverride] = useState(null)

  const preferredProvider =
    preferredProviderOverride ?? aiStatus.preferredProvider ?? 'auto'
  const geminiModel =
    geminiModelOverride ?? aiStatus.geminiModel ?? 'gemini-3.5-flash-lite'
  const openaiModel =
    openaiModelOverride ?? aiStatus.openaiModel ?? 'gpt-4o-mini'

  const [busyTarget, setBusyTarget] = useState('')
  const [providerFeedback, setProviderFeedback] = useState({
    gemini: null,
    openai: null,
  })
  const [bulkText, setBulkText] = useState('')
  const [showBulkPaste, setShowBulkPaste] = useState(false)
  const fileInputRef = useRef(null)

  const syncStatus = useCallback(
    (nextStatus) => {
      const normalized = nextStatus || { configured: false }
      setFetchedStatus(normalized)
      setPreferredProviderOverride(null)
      setGeminiModelOverride(null)
      setOpenaiModelOverride(null)
      onStatusChange?.(normalized)
    },
    [onStatusChange]
  )

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/credentials/ai-status', {
        cache: 'no-store',
      })
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        syncStatus(data)
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false)
    }
  }, [syncStatus])

  useEffect(() => {
    if (initialStatus) return undefined
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadStatus()
    })
    return () => {
      active = false
    }
  }, [initialStatus, loadStatus])

  const testProvider = async (provider) => {
    setBusyTarget(`test-${provider}`)
    setProviderFeedback((prev) => ({ ...prev, [provider]: null }))
    try {
      const res = await fetch('/api/admin/credentials/ai-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        const msg = data.error || `${provider.toUpperCase()} verification failed.`
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { type: 'error', text: msg },
        }))
        onNotify?.(msg, 'error')
        return false
      }
      const msg = `Verified · ${data.model || provider}${data.healedModel ? ' (auto-upgraded)' : ''} (${data.latencyMs}ms · ${data.availableModels} models)`
      setProviderFeedback((prev) => ({
        ...prev,
        [provider]: { type: 'success', text: msg },
      }))
      if (data.healedModel) {
        void loadStatus()
      }
      onNotify?.(`${provider.toUpperCase()} verified (${data.model || 'live'}).`, 'success')
      return true
    } catch (err) {
      const msg = err.message || 'Verification failed.'
      setProviderFeedback((prev) => ({
        ...prev,
        [provider]: { type: 'error', text: msg },
      }))
      onNotify?.(msg, 'error')
      return false
    } finally {
      setBusyTarget('')
    }
  }

  const saveAndVerify = async (mode) => {
    const cleanGemini = cleanSingleApiKey(geminiInput, ['GEMINI_API_KEY', 'GOOGLE_API_KEY'])
    const cleanOpenai = cleanSingleApiKey(openaiInput, ['OPENAI_API_KEY'])

    if (mode === 'gemini' && !cleanGemini) {
      onNotify?.('Paste your Gemini API key first.', 'error')
      return
    }
    if (mode === 'openai' && !cleanOpenai) {
      onNotify?.('Paste your OpenAI API key first.', 'error')
      return
    }
    if (mode === 'both' && !cleanGemini && !cleanOpenai) {
      onNotify?.('Paste at least one API key first.', 'error')
      return
    }

    setBusyTarget(`save-${mode}`)
    try {
      const body = {
        preferredProvider,
      }
      if (mode === 'settings' || geminiModelOverride !== null) {
        body.geminiModel = geminiModel.trim()
      }
      if (mode === 'settings' || openaiModelOverride !== null) {
        body.openaiModel = openaiModel.trim()
      }
      if (mode === 'gemini' || (mode === 'both' && cleanGemini)) {
        body.geminiApiKey = cleanGemini
      }
      if (mode === 'openai' || (mode === 'both' && cleanOpenai)) {
        body.openaiApiKey = cleanOpenai
      }

      const res = await fetch('/api/admin/credentials/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Could not save API key.')
      }

      syncStatus(data.aiStatus)
      if (body.geminiApiKey) setGeminiInput('')
      if (body.openaiApiKey) setOpenaiInput('')

      if (mode === 'gemini') {
        await testProvider('gemini')
      } else if (mode === 'openai') {
        await testProvider('openai')
      } else if (mode === 'both') {
        if (body.geminiApiKey) await testProvider('gemini')
        if (body.openaiApiKey) await testProvider('openai')
      } else {
        onNotify?.('Saved AI model and routing settings.', 'success')
      }
    } catch (err) {
      onNotify?.(err.message || 'Failed to save AI configuration.', 'error')
    } finally {
      setBusyTarget('')
    }
  }

  const removeKey = async (provider) => {
    setBusyTarget(`clear-${provider}`)
    try {
      const body =
        provider === 'gemini'
          ? { clearGeminiKey: true }
          : { clearOpenaiKey: true }
      const res = await fetch('/api/admin/credentials/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to remove API key.')
      syncStatus(data.aiStatus)
      setProviderFeedback((prev) => ({ ...prev, [provider]: null }))
      onNotify?.(
        `Removed saved ${provider === 'gemini' ? 'Gemini' : 'OpenAI'} API key.`,
        'info'
      )
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusyTarget('')
    }
  }

  const applyExtractedKeys = (rawText, sourceLabel = 'text') => {
    const { geminiKey, openaiKey } = extractKeysFromTextOrJson(rawText)
    if (!geminiKey && !openaiKey) {
      onNotify?.(
        `No Gemini (AIza...) or OpenAI (sk-...) keys detected in ${sourceLabel}.`,
        'error'
      )
      return
    }
    if (geminiKey) setGeminiInput(geminiKey)
    if (openaiKey) setOpenaiInput(openaiKey)
    const found = [geminiKey ? 'Gemini' : '', openaiKey ? 'OpenAI' : '']
      .filter(Boolean)
      .join(' & ')
    onNotify?.(
      `Loaded ${found} key(s) from ${sourceLabel}. Click Save & Verify to store encrypted.`,
      'success'
    )
    setShowBulkPaste(false)
    setBulkText('')
  }

  const handleKeyFileUpload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      applyExtractedKeys(text, file.name)
    } catch {
      onNotify?.('Could not read uploaded key file.', 'error')
    }
  }

  const handleSingleInputPaste = (provider, rawPasted) => {
    const extracted = extractKeysFromTextOrJson(rawPasted)
    if (extracted.geminiKey && extracted.openaiKey) {
      setGeminiInput(extracted.geminiKey)
      setOpenaiInput(extracted.openaiKey)
      onNotify?.('Detected both Gemini & OpenAI keys and filled both fields.', 'success')
      return true
    }
    if (provider === 'gemini') {
      const cleaned = cleanSingleApiKey(rawPasted, ['GEMINI_API_KEY', 'GOOGLE_API_KEY'])
      if (cleaned !== rawPasted) {
        setGeminiInput(cleaned)
        return true
      }
    } else if (provider === 'openai') {
      const cleaned = cleanSingleApiKey(rawPasted, ['OPENAI_API_KEY'])
      if (cleaned !== rawPasted) {
        setOpenaiInput(cleaned)
        return true
      }
    }
    return false
  }

  const bothInputsFilled = Boolean(geminiInput.trim() && openaiInput.trim())
  const isBusy = Boolean(busyTarget)

  return (
    <div className={`ai-keys-panel${compact ? ' is-compact' : ''}`}>
      {/* Header & Live Connection Summary */}
      <div className="ai-keys-summary-bar">
        <div className="ai-keys-summary-copy">
          <strong>
            {compact
              ? 'Gemini & OpenAI API Keys'
              : 'AI Provider API Keys (Gemini & OpenAI)'}
          </strong>
          <p>
            Paste a key or upload a <code>.env</code> / <code>.json</code> key
            file, then click <strong>Save &amp; Verify</strong>. Keys are
            encrypted with AES-GCM inside Cloudflare D1 and never sent back to
            the browser.
          </p>
        </div>

        <div className="ai-keys-status-pills">
          {aiStatus.failoverReady && (
            <span className="ai-key-badge is-connected">
              Dual-AI Failover Active ✓
            </span>
          )}
          <span
            className={`ai-key-badge ${aiStatus.geminiConfigured ? 'is-connected' : 'is-missing'}`}
          >
            {aiStatus.geminiConfigured
              ? `Gemini ✓ (${aiStatus.geminiMasked})`
              : 'Gemini: Not connected'}
          </span>
          {aiStatus.geminiCooldownUntil && (
            <span
              className="ai-key-badge is-cooldown"
              title={aiStatus.geminiCooldownReason || 'Waiting for quota reset'}
            >
              Gemini resting until{' '}
              {new Date(aiStatus.geminiCooldownUntil).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
          <span
            className={`ai-key-badge ${aiStatus.openaiConfigured ? 'is-connected' : 'is-missing'}`}
          >
            {aiStatus.openaiConfigured
              ? `OpenAI ✓ (${aiStatus.openaiMasked})`
              : 'OpenAI: Not connected'}
          </span>
          {aiStatus.openaiCooldownUntil && (
            <span
              className="ai-key-badge is-cooldown"
              title={aiStatus.openaiCooldownReason || 'Waiting for quota reset'}
            >
              OpenAI resting until{' '}
              {new Date(aiStatus.openaiCooldownUntil).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
          {compact && onOpenFullTab && (
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={onOpenFullTab}
            >
              Open Full Keys Tab →
            </button>
          )}
        </div>
      </div>

      {/* 1-Step Bulk Upload / .env Import Bar */}
      <div className="ai-quick-upload-bar">
        <input
          ref={fileInputRef}
          type="file"
          accept=".env,.txt,.json,text/plain,application/json"
          hidden
          onChange={handleKeyFileUpload}
        />
        <div className="ai-quick-upload-left">
          <span className="ai-quick-upload-label">Fast Upload:</span>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={isBusy || loading}
            onClick={() => fileInputRef.current?.click()}
          >
            Upload .env / Key File
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={isBusy || loading}
            onClick={() => setShowBulkPaste((v) => !v)}
          >
            {showBulkPaste ? 'Close Paste Box' : 'Paste .env Snippet'}
          </button>
        </div>

        {bothInputsFilled && (
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-gold"
            disabled={isBusy}
            onClick={() => saveAndVerify('both')}
          >
            {busyTarget === 'save-both'
              ? 'Saving & Verifying...'
              : 'Save & Verify Both Keys'}
          </button>
        )}
      </div>

      {showBulkPaste && (
        <div className="ai-bulk-paste-box">
          <textarea
            className="admin-textarea"
            rows={3}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={
              'GEMINI_API_KEY=AIza...\nOPENAI_API_KEY=sk-...'
            }
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-gold"
              onClick={() => applyExtractedKeys(bulkText, 'pasted snippet')}
            >
              Detect &amp; Fill Keys
            </button>
          </div>
        </div>
      )}

      {/* Two Clear Side-by-Side Provider Cards */}
      <div className="ai-keys-grid">
        {/* Google Gemini */}
        <div
          className={`ai-key-card${aiStatus.geminiConfigured ? ' is-configured' : ''}`}
        >
          <div className="ai-key-card-head">
            <div>
              <strong>Google Gemini</strong>
              <span className="ai-key-card-sub">
                Recommended for PDF OCR &amp; Credential Drafting
              </span>
            </div>
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="admin-btn admin-btn-sm admin-btn-gold"
              style={{ textDecoration: 'none' }}
            >
              Get Key ↗
            </a>
          </div>

          <div className="admin-field">
            <label className="admin-field-label" htmlFor="sji-gemini-key-input">
              <span>Gemini API Key</span>
              <span className="ai-key-inline-status">
                {aiStatus.geminiConfigured
                  ? `Saved: ${aiStatus.geminiMasked}`
                  : 'Required for Gemini'}
              </span>
            </label>
            <div className="admin-password-wrap">
              <input
                id="sji-gemini-key-input"
                type={showGemini ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                className="admin-input"
                value={geminiInput}
                onChange={(e) => setGeminiInput(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text') || ''
                  if (handleSingleInputPaste('gemini', pasted)) {
                    e.preventDefault()
                  }
                }}
                placeholder={
                  aiStatus.geminiConfigured
                    ? `Saved (${aiStatus.geminiMasked}) — paste new key to replace`
                    : 'Paste Gemini API key (AIza...)'
                }
              />
              <button
                type="button"
                className="admin-password-toggle"
                onClick={() => setShowGemini((v) => !v)}
              >
                {showGemini ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {providerFeedback.gemini && (
            <div
              className={`admin-alert ${
                providerFeedback.gemini.type === 'success'
                  ? 'admin-alert-success'
                  : 'admin-alert-error'
              }`}
            >
              {providerFeedback.gemini.text}
            </div>
          )}

          <div className="ai-key-card-actions">
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-gold"
              disabled={isBusy || !geminiInput.trim()}
              onClick={() => saveAndVerify('gemini')}
            >
              {busyTarget === 'save-gemini' || busyTarget === 'test-gemini'
                ? 'Saving & Verifying...'
                : 'Save & Verify Gemini Key'}
            </button>

            {aiStatus.geminiConfigured && (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={isBusy}
                onClick={() => testProvider('gemini')}
              >
                {busyTarget === 'test-gemini' ? 'Testing...' : 'Test'}
              </button>
            )}

            {aiStatus.geminiConfigured &&
              aiStatus.geminiSource === 'admin_vault' && (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-danger"
                  disabled={isBusy}
                  onClick={() => removeKey('gemini')}
                >
                  Remove
                </button>
              )}
          </div>
        </div>

        {/* OpenAI */}
        <div
          className={`ai-key-card${aiStatus.openaiConfigured ? ' is-configured' : ''}`}
        >
          <div className="ai-key-card-head">
            <div>
              <strong>OpenAI</strong>
              <span className="ai-key-card-sub">
                Vision, OCR &amp; Structured Portfolio Drafting
              </span>
            </div>
            <a
              href="https://platform.openai.com/api-keys"
              target="_blank"
              rel="noopener noreferrer"
              className="admin-btn admin-btn-sm admin-btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Get Key ↗
            </a>
          </div>

          <div className="admin-field">
            <label className="admin-field-label" htmlFor="sji-openai-key-input">
              <span>OpenAI API Key</span>
              <span className="ai-key-inline-status">
                {aiStatus.openaiConfigured
                  ? `Saved: ${aiStatus.openaiMasked}`
                  : 'Required for OpenAI'}
              </span>
            </label>
            <div className="admin-password-wrap">
              <input
                id="sji-openai-key-input"
                type={showOpenai ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                className="admin-input"
                value={openaiInput}
                onChange={(e) => setOpenaiInput(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text') || ''
                  if (handleSingleInputPaste('openai', pasted)) {
                    e.preventDefault()
                  }
                }}
                placeholder={
                  aiStatus.openaiConfigured
                    ? `Saved (${aiStatus.openaiMasked}) — paste new key to replace`
                    : 'Paste OpenAI API key (sk-...)'
                }
              />
              <button
                type="button"
                className="admin-password-toggle"
                onClick={() => setShowOpenai((v) => !v)}
              >
                {showOpenai ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {providerFeedback.openai && (
            <div
              className={`admin-alert ${
                providerFeedback.openai.type === 'success'
                  ? 'admin-alert-success'
                  : 'admin-alert-error'
              }`}
            >
              {providerFeedback.openai.text}
            </div>
          )}

          <div className="ai-key-card-actions">
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-primary"
              disabled={isBusy || !openaiInput.trim()}
              onClick={() => saveAndVerify('openai')}
            >
              {busyTarget === 'save-openai' || busyTarget === 'test-openai'
                ? 'Saving & Verifying...'
                : 'Save & Verify OpenAI Key'}
            </button>

            {aiStatus.openaiConfigured && (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={isBusy}
                onClick={() => testProvider('openai')}
              >
                {busyTarget === 'test-openai' ? 'Testing...' : 'Test'}
              </button>
            )}

            {aiStatus.openaiConfigured &&
              aiStatus.openaiSource === 'admin_vault' && (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-danger"
                  disabled={isBusy}
                  onClick={() => removeKey('openai')}
                >
                  Remove
                </button>
              )}
          </div>
        </div>
      </div>

      {/* Collapsed Advanced Settings (keeps default screen clutter-free) */}
      <details className="ai-advanced-details">
        <summary>Advanced: Preferred Provider &amp; Model Selection</summary>
        <div className="admin-grid-3" style={{ marginTop: 12 }}>
          <div className="admin-field">
            <label className="admin-field-label" htmlFor="sji-ai-preferred">
              Preferred Provider
            </label>
            <select
              id="sji-ai-preferred"
              className="admin-select"
              value={preferredProvider}
              onChange={(e) => setPreferredProviderOverride(e.target.value)}
            >
              <option value="auto">Auto (Prefer Gemini)</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
            </select>
          </div>
          <div className="admin-field">
            <label className="admin-field-label" htmlFor="sji-ai-gemini-model">
              Gemini Model
            </label>
            <input
              id="sji-ai-gemini-model"
              className="admin-input"
              value={geminiModel}
              onChange={(e) => setGeminiModelOverride(e.target.value)}
              placeholder="gemini-3.5-flash-lite"
            />
          </div>
          <div className="admin-field">
            <label className="admin-field-label" htmlFor="sji-ai-openai-model">
              OpenAI Model
            </label>
            <input
              id="sji-ai-openai-model"
              className="admin-input"
              value={openaiModel}
              onChange={(e) => setOpenaiModelOverride(e.target.value)}
              placeholder="gpt-4o-mini"
            />
          </div>
        </div>
        <div style={{ marginTop: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={isBusy}
            onClick={() => saveAndVerify('settings')}
          >
            {busyTarget === 'save-settings'
              ? 'Saving Settings...'
              : 'Save Provider & Model Settings'}
          </button>
        </div>
      </details>
    </div>
  )
}
