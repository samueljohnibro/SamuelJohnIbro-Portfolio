import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CREDENTIAL_TYPES,
  CREDENTIAL_VERIFICATION_STATUSES,
  DOCUMENT_VISIBILITIES,
  isReadableExtractedText,
} from '../data/credentialsMeta.js'
import { formatBytes } from './mediaUpload.js'

async function extractPdfMetadataFromBytes(bytes, renderThumb = true) {
  try {
    const pdfjs = await import('pdfjs-dist')
    if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
      // Use inline fake worker fallback when external worker URL isn't bundled
      pdfjs.GlobalWorkerOptions.workerSrc = ''
    }
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    const loadingTask = pdfjs.getDocument({ data: arr, disableWorker: true })
    const doc = await loadingTask.promise
    const pagesText = []
    const maxPages = Math.min(doc.numPages || 1, 8)
    for (let p = 1; p <= maxPages; p += 1) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const line = (content.items || []).map((i) => i.str || '').join(' ').trim()
      if (line) pagesText.push(line)
    }

    let thumbnailBase64 = ''
    if (renderThumb && typeof document !== 'undefined') {
      try {
        const firstPage = await doc.getPage(1)
        const viewport = firstPage.getViewport({ scale: 0.9 })
        const canvas = document.createElement('canvas')
        canvas.width = Math.min(900, Math.max(200, Math.round(viewport.width)))
        canvas.height = Math.round((canvas.width / viewport.width) * viewport.height)
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const scale = canvas.width / viewport.width
          await firstPage.render({
            canvasContext: ctx,
            viewport: firstPage.getViewport({ scale: 0.9 * scale }),
          }).promise
          thumbnailBase64 = canvas.toDataURL('image/png')
        }
      } catch {
        // Optional thumbnail failure is non-fatal
      }
    }

    return {
      pageCount: doc.numPages || 1,
      extractedText: pagesText.join('\n\n'),
      thumbnailBase64,
    }
  } catch {
    return { pageCount: 0, extractedText: '', thumbnailBase64: '' }
  }
}

async function extractPdfClientMetadata(file) {
  try {
    const buf = await file.arrayBuffer()
    return await extractPdfMetadataFromBytes(new Uint8Array(buf), true)
  } catch {
    return { pageCount: 0, extractedText: '', thumbnailBase64: '' }
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function CredentialsAdminPanel({
  sectionConfig,
  onChangeSectionConfig,
  onNotify,
}) {
  const [loading, setLoading] = useState(true)
  const [credentials, setCredentials] = useState([])
  const [duplicateDocs, setDuplicateDocs] = useState([])
  const [batches, setBatches] = useState([])
  const [aiStatus, setAiStatus] = useState({ configured: false })
  const [counts, setCounts] = useState({})
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [editForm, setEditForm] = useState(null)
  const [revisions, setRevisions] = useState([])
  const [activeProfileTab, setActiveProfileTab] = useState('A')
  const [busy, setBusy] = useState(false)

  // AI API key configuration UI state
  const [aiPanelOpen, setAiPanelOpen] = useState(false)
  const [showAiKeys, setShowAiKeys] = useState(false)
  const [aiPreferredProvider, setAiPreferredProvider] = useState('auto')
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('')
  const [geminiModelInput, setGeminiModelInput] = useState('gemini-2.5-flash')
  const [openaiApiKeyInput, setOpenaiApiKeyInput] = useState('')
  const [openaiModelInput, setOpenaiModelInput] = useState('gpt-4o-mini')
  const [aiSaving, setAiSaving] = useState(false)
  const [aiTesting, setAiTesting] = useState(false)

  // ZIP / Batch import state
  const [zipFile, setZipFile] = useState(null)
  const [zipPreview, setZipPreview] = useState(null)
  const [importProgress, setImportProgress] = useState('')
  const pdfInputRef = useRef(null)
  const zipInputRef = useRef(null)

  const loadCredentials = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/credentials', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to load credentials.')
      setCredentials(data.credentials || [])
      setDuplicateDocs(data.duplicateDocuments || [])
      setBatches(data.batches || [])
      const status = data.aiStatus || { configured: false }
      setAiStatus(status)
      setAiPreferredProvider(status.preferredProvider || 'auto')
      if (status.geminiModel) setGeminiModelInput(status.geminiModel)
      if (status.openaiModel) setOpenaiModelInput(status.openaiModel)
      setCounts(data.counts || {})
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [onNotify])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadCredentials()
    })
    return () => {
      active = false
    }
  }, [loadCredentials])

  const selectedCred = useMemo(
    () => credentials.find((c) => c.id === selectedId) || null,
    [credentials, selectedId]
  )

  const selectCredential = async (cred) => {
    setSelectedId(cred.id)
    setEditForm({
      ...cred,
      skillsText: (cred.skills || []).join(', '),
      technologiesText: (cred.technologies || []).join(', '),
      tagsText: (cred.tags || []).join(', '),
      outcomesText: (cred.learningOutcomes || []).join('\n'),
      extractedText: cred.document?.extractedText || '',
    })
    try {
      const res = await fetch(
        `/api/admin/credentials/${encodeURIComponent(cred.id)}/revisions`,
        { cache: 'no-store' }
      )
      if (res.ok) {
        const data = await res.json()
        setRevisions(data.revisions || [])
      }
    } catch {
      setRevisions([])
    }
  }

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase()
    return credentials.filter((c) => {
      if (c.deletedAt) return false
      if (statusFilter !== 'all' && c.publicationStatus !== statusFilter) return false
      if (!q) return true
      return [c.officialTitle, c.publicTitle, c.issuingOrganization, c.category]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [credentials, statusFilter, search])

  const handlePdfFilesUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    setBusy(true)
    let imported = 0
    let dupes = 0
    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i]
        setImportProgress(`Processing ${i + 1}/${files.length}: ${f.name}...`)
        const [buf, meta] = await Promise.all([
          f.arrayBuffer(),
          extractPdfClientMetadata(f),
        ])
        const res = await fetch('/api/admin/credentials/import/pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: f.name,
            pdfBase64: arrayBufferToBase64(buf),
            extractedText: meta.extractedText,
            pageCount: meta.pageCount,
            thumbnailBase64: meta.thumbnailBase64,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          onNotify?.(`${f.name}: ${data.error || 'Import failed'}`, 'error')
        } else if (data.status === 'duplicate') {
          dupes += 1
        } else {
          imported += 1
        }
      }
      onNotify?.(
        `Batch complete: ${imported} draft credential(s) imported, ${dupes} duplicate(s) flagged & skipped from publishing.`,
        'success'
      )
      await loadCredentials()
    } finally {
      setImportProgress('')
      setBusy(false)
    }
  }

  const handleInspectZip = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setZipFile(file)
    setZipPreview(null)
    setBusy(true)
    setImportProgress(`Inspecting ZIP ${file.name}...`)
    try {
      const buf = await file.arrayBuffer()
      const res = await fetch('/api/admin/credentials/import/inspect-zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: buf,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to inspect ZIP.')
      setZipPreview(data)
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setImportProgress('')
      setBusy(false)
    }
  }

  const handleConfirmZipImport = async () => {
    if (!zipFile) return
    setBusy(true)
    setImportProgress(`Importing ZIP ${zipFile.name}...`)
    try {
      const buf = await zipFile.arrayBuffer()
      const res = await fetch(
        `/api/admin/credentials/import/zip?filename=${encodeURIComponent(zipFile.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: buf,
        }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'ZIP import failed.')

      // Client-side pdf.js pass over imported ZIP entries for accurate titles, dates, & IDs
      const importedResults = (data.results || []).filter(
        (r) => r && r.status === 'imported' && r.documentId
      )
      if (importedResults.length > 0) {
        try {
          setImportProgress(`Extracting PDF text & cleaning ${importedResults.length} certificate names...`)
          const { unzipSync } = await import('fflate')
          const entries = unzipSync(new Uint8Array(buf))
          const byBase = new Map()
          for (const [entryPath, entryBytes] of Object.entries(entries)) {
            const base = entryPath.replace(/\\/g, '/').split('/').pop()
            if (base && entryBytes instanceof Uint8Array && entryBytes.byteLength > 0) {
              byBase.set(base.toLowerCase(), entryBytes)
            }
          }
          const documentTexts = {}
          for (const item of importedResults) {
            const pdfBytes = byBase.get(String(item.filename || '').toLowerCase())
            if (pdfBytes) {
              const meta = await extractPdfMetadataFromBytes(pdfBytes, false)
              documentTexts[item.documentId] = {
                extractedText: meta.extractedText || '',
                pageCount: meta.pageCount || 1,
              }
            }
          }
          await fetch('/api/admin/credentials/smart-clean', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ documentTexts }),
          })
        } catch {
          // Worker-side smart clean already populated initial titles on import
        }
      }

      onNotify?.(
        `ZIP imported: ${data.acceptedFiles} unique drafts cleaned, ${data.duplicateFiles} duplicates preserved, ${data.ignoredFiles} system files ignored.`,
        'success'
      )
      setZipFile(null)
      setZipPreview(null)
      await loadCredentials()
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setImportProgress('')
      setBusy(false)
    }
  }

  const handleSmartCleanAll = async () => {
    setBusy(true)
    try {
      const targets = credentials.filter((c) => !c.deletedAt && c.document?.id)
      const documentTexts = {}
      for (let i = 0; i < targets.length; i += 1) {
        const c = targets[i]
        if (!isReadableExtractedText(c.document?.extractedText || '') && c.document?.adminPreviewUrl) {
          setImportProgress(`Inspecting PDF ${i + 1}/${targets.length}: ${c.document.originalFilename || c.officialTitle}...`)
          try {
            const pdfRes = await fetch(c.document.adminPreviewUrl, { cache: 'no-store' })
            if (pdfRes.ok) {
              const pdfBuf = await pdfRes.arrayBuffer()
              const meta = await extractPdfMetadataFromBytes(new Uint8Array(pdfBuf), false)
              documentTexts[c.document.id] = {
                extractedText: meta.extractedText || '',
                pageCount: meta.pageCount || 1,
              }
            }
          } catch {
            // Skip failed preview fetch and rely on filename heuristics
          }
        }
      }
      setImportProgress('Applying smart titles, issuers & categories...')
      const res = await fetch('/api/admin/credentials/smart-clean', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentTexts }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Smart clean failed.')
      onNotify?.(
        `Smart-cleaned ${data.updatedCount} certificate(s) with clean titles, issuers & metadata.`,
        'success'
      )
      await loadCredentials()
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setImportProgress('')
      setBusy(false)
    }
  }

  const handleCreateManual = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          officialTitle: 'New Credential Draft',
          credentialType: 'course_completion',
          publicationStatus: 'draft',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to create credential.')
      await loadCredentials()
      if (data.credential) selectCredential(data.credential)
      onNotify?.('Created draft credential.', 'success')
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveDraft = async () => {
    if (!editForm) return
    setBusy(true)
    try {
      const payload = {
        ...editForm,
        skills: editForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        technologies: editForm.technologiesText.split(',').map((s) => s.trim()).filter(Boolean),
        tags: editForm.tagsText.split(',').map((s) => s.trim()).filter(Boolean),
        learningOutcomes: editForm.outcomesText.split('\n').map((s) => s.trim()).filter(Boolean),
      }
      const res = await fetch(`/api/admin/credentials/${encodeURIComponent(editForm.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to save credential.')
      onNotify?.('Saved credential changes.', 'success')
      await loadCredentials()
      if (data.credential) selectCredential(data.credential)
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handlePublishAction = async (action) => {
    if (!editForm) return
    if (action === 'publish' && !window.confirm('Publish this credential publicly to your portfolio?')) {
      return
    }
    setBusy(true)
    try {
      const res = await fetch(
        `/api/admin/credentials/${encodeURIComponent(editForm.id)}/${action}`,
        { method: 'POST' }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Failed to ${action}.`)
      onNotify?.(`Credential ${action}ed.`, 'success')
      await loadCredentials()
      if (data.credential) selectCredential(data.credential)
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleAiGenerate = async (targetProfile = 'all', targetField = '') => {
    if (!editForm) return
    setBusy(true)
    try {
      const res = await fetch(
        `/api/admin/credentials/${encodeURIComponent(editForm.id)}/ai-generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetProfile,
            targetField,
            extractedTextOverride: editForm.extractedText,
          }),
        }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'AI generation failed.')
      onNotify?.('AI profile(s) generated into draft review.', 'success')
      await loadCredentials()
      if (data.credential) selectCredential(data.credential)
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const applyAiProfile = (profileKey) => {
    if (!editForm || !selectedCred?.aiProfiles?.[profileKey]?.data) return
    const p = selectedCred.aiProfiles[profileKey].data
    if (profileKey === 'A') {
      setEditForm((prev) => ({
        ...prev,
        selectedProfile: 'A',
        officialTitle: p.officialTitle || prev.officialTitle,
        publicTitle: p.officialTitle || prev.publicTitle,
        issuingOrganization: p.issuingOrganization || prev.issuingOrganization,
        credentialType: p.credentialType || prev.credentialType,
        programmeName: p.programmeName || prev.programmeName,
        issueDate: p.issueDate || prev.issueDate,
        completionDate: p.completionDate || prev.completionDate,
        expiryDate: p.expiryDate || prev.expiryDate,
        datePrecision: p.datePrecision || prev.datePrecision,
        credentialId: p.certificateId || prev.credentialId,
        verificationUrl: p.verificationUrl || prev.verificationUrl,
        skillsText: (p.supportedSkills || []).join(', ') || prev.skillsText,
      }))
    } else if (profileKey === 'B') {
      setEditForm((prev) => ({
        ...prev,
        selectedProfile: 'B',
        publicTitle: p.publicTitle || prev.publicTitle,
        shortDescription: p.summary || p.description || prev.shortDescription,
        fullDescription: p.description || prev.fullDescription,
        summary: p.summary || prev.summary,
        professionalRelevance: p.professionalRelevance || prev.professionalRelevance,
        category: p.suggestedCategory || prev.category,
        outcomesText: (p.learningOutcomes || []).join('\n') || prev.outcomesText,
        skillsText: (p.relevantSkills || []).join(', ') || prev.skillsText,
        technologiesText: (p.technologies || []).join(', ') || prev.technologiesText,
        tagsText: (p.suggestedTags || []).join(', ') || prev.tagsText,
      }))
    } else if (profileKey === 'C') {
      setEditForm((prev) => ({
        ...prev,
        selectedProfile: 'C',
        seoTitle: p.seoTitle || prev.seoTitle,
        seoDescription: p.metaDescription || prev.seoDescription,
        socialDescription: p.socialDescription || prev.socialDescription,
        slug: p.suggestedSlug || prev.slug,
      }))
    }
    onNotify?.(`Applied Profile ${profileKey} to draft fields. Review and click Save Draft.`, 'info')
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Credentials Archive &amp; AI Review Studio</h2>
          <p>
            Upload single PDFs, batch PDFs, or ZIP archives. Duplicates and
            system files are detected automatically; AI drafts Profiles A, B,
            and C for human review. Nothing is published without explicit approval.
          </p>
        </div>
        <div className="admin-item-actions">
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf"
            multiple
            hidden
            onChange={handlePdfFilesUpload}
          />
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={handleInspectZip}
          />
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-gold"
            disabled={busy}
            onClick={() => pdfInputRef.current?.click()}
          >
            + Upload PDF(s)
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-primary"
            disabled={busy}
            onClick={() => zipInputRef.current?.click()}
          >
            Import ZIP Archive
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={busy}
            onClick={handleSmartCleanAll}
            title="Strip personal name, extract readable PDF text, detect issuers, and format certificate titles"
          >
            Smart Clean Titles &amp; Text
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={busy}
            onClick={handleCreateManual}
          >
            + Blank Record
          </button>
        </div>
      </div>

      {/* Public Section Header Controls */}
      {sectionConfig && onChangeSectionConfig && (
        <div className="admin-item-card" style={{ marginBottom: 16 }}>
          <div className="admin-grid-3">
            <div className="admin-field">
              <label className="admin-field-label">Homepage Section Label</label>
              <input
                className="admin-input"
                value={sectionConfig.label || ''}
                onChange={(e) =>
                  onChangeSectionConfig({ ...sectionConfig, label: e.target.value })
                }
              />
            </div>
            <div className="admin-field">
              <label className="admin-field-label">Homepage Heading</label>
              <input
                className="admin-input"
                value={sectionConfig.heading || ''}
                onChange={(e) =>
                  onChangeSectionConfig({ ...sectionConfig, heading: e.target.value })
                }
              />
            </div>
            <div className="admin-field" style={{ justifyContent: 'flex-end' }}>
              <label className="admin-switch-row">
                <input
                  type="checkbox"
                  checked={sectionConfig.visible !== false}
                  onChange={(e) =>
                    onChangeSectionConfig({
                      ...sectionConfig,
                      visible: e.target.checked,
                    })
                  }
                />
                Show Credentials Section on Homepage
              </label>
            </div>
          </div>
        </div>
      )}

      {/* AI Provider Integration & Quick API Key Setup */}
      <div
        className="admin-item-card"
        style={{
          marginBottom: 16,
          borderColor: aiStatus.configured ? 'rgba(200, 155, 60, 0.35)' : 'rgba(158, 42, 71, 0.45)',
        }}
      >
        <div className="admin-item-head" style={{ marginBottom: aiStatus.configured && !aiPanelOpen ? 0 : 12 }}>
          <div>
            <strong>
              AI Integration (OCR &amp; 3-Profile Generator)
            </strong>
            <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--muted)' }}>
              {aiStatus.configured
                ? `Active: ${aiStatus.provider.toUpperCase()} (${aiStatus.model}) — encrypted & stored server-side.`
                : 'Not configured yet. Create a free/paid API key using either official link below and paste it here.'}
            </p>
          </div>
          <div className="admin-item-actions">
            {aiStatus.configured && (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={aiTesting}
                onClick={async () => {
                  setAiTesting(true)
                  try {
                    const r = await fetch('/api/admin/credentials/ai-test', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({}),
                    })
                    const d = await r.json().catch(() => ({}))
                    if (!r.ok || !d.ok) throw new Error(d.error || 'Connection test failed.')
                    onNotify?.(
                      `${d.provider.toUpperCase()} verified cleanly (${d.latencyMs}ms, ${d.availableModels} models reachable).`,
                      'success'
                    )
                  } catch (err) {
                    onNotify?.(err.message, 'error')
                  } finally {
                    setAiTesting(false)
                  }
                }}
              >
                {aiTesting ? 'Testing...' : 'Test Connection'}
              </button>
            )}
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => setAiPanelOpen((v) => !v)}
            >
              {!aiStatus.configured ? (aiPanelOpen ? 'Hide Key Form' : 'Configure Keys') : aiPanelOpen ? 'Hide Key Form' : 'Manage API Keys'}
            </button>
          </div>
        </div>

        {(!aiStatus.configured || aiPanelOpen) && (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setAiSaving(true)
              try {
                const res = await fetch('/api/admin/credentials/ai-config', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    preferredProvider: aiPreferredProvider,
                    geminiApiKey: geminiApiKeyInput.trim(),
                    geminiModel: geminiModelInput.trim(),
                    openaiApiKey: openaiApiKeyInput.trim(),
                    openaiModel: openaiModelInput.trim(),
                  }),
                })
                const d = await res.json().catch(() => ({}))
                if (!res.ok) throw new Error(d.error || 'Failed to save AI configuration.')
                setAiStatus(d.aiStatus || { configured: false })
                setGeminiApiKeyInput('')
                setOpenaiApiKeyInput('')
                onNotify?.('AI API keys encrypted & saved server-side cleanly.', 'success')
              } catch (err) {
                onNotify?.(err.message, 'error')
              } finally {
                setAiSaving(false)
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="admin-grid-2">
              {/* Google Gemini Card */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(255,255,255,0.02)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <strong style={{ fontSize: '0.86rem' }}>
                    Google Gemini {aiStatus.geminiConfigured ? '✓' : '(Recommended for PDF/OCR)'}
                  </strong>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn admin-btn-sm admin-btn-gold"
                    style={{ textDecoration: 'none' }}
                  >
                    Get Gemini Key ↗
                  </a>
                </div>
                <div className="admin-field">
                  <label className="admin-field-label" htmlFor="ai-gemini-key">
                    Gemini API Key {aiStatus.geminiConfigured ? `(Saved: ${aiStatus.geminiMasked})` : ''}
                  </label>
                  <input
                    id="ai-gemini-key"
                    type={showAiKeys ? 'text' : 'password'}
                    autoComplete="off"
                    className="admin-input"
                    value={geminiApiKeyInput}
                    onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                    placeholder={
                      aiStatus.geminiConfigured
                        ? `Saved (${aiStatus.geminiMasked}) — paste new key to replace`
                        : 'Paste Gemini API key (AIza...)'
                    }
                  />
                </div>
                <div className="admin-field" style={{ marginTop: 8 }}>
                  <label className="admin-field-label" htmlFor="ai-gemini-model">
                    Gemini Model
                  </label>
                  <input
                    id="ai-gemini-model"
                    className="admin-input"
                    value={geminiModelInput}
                    onChange={(e) => setGeminiModelInput(e.target.value)}
                    placeholder="gemini-2.5-flash"
                  />
                </div>
                {aiStatus.geminiConfigured && aiStatus.geminiSource === 'admin_vault' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-danger"
                    style={{ marginTop: 8 }}
                    disabled={aiSaving}
                    onClick={async () => {
                      const res = await fetch('/api/admin/credentials/ai-config', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ clearGeminiKey: true }),
                      })
                      const d = await res.json().catch(() => ({}))
                      if (res.ok) {
                        setAiStatus(d.aiStatus || { configured: false })
                        onNotify?.('Removed saved Gemini API key.', 'info')
                      }
                    }}
                  >
                    Remove Gemini Key
                  </button>
                )}
              </div>

              {/* OpenAI Card */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(255,255,255,0.02)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <strong style={{ fontSize: '0.86rem' }}>
                    OpenAI {aiStatus.openaiConfigured ? '✓' : '(Vision & Text)'}
                  </strong>
                  <a
                    href="https://platform.openai.com/api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn admin-btn-sm admin-btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    Get OpenAI Key ↗
                  </a>
                </div>
                <div className="admin-field">
                  <label className="admin-field-label" htmlFor="ai-openai-key">
                    OpenAI API Key {aiStatus.openaiConfigured ? `(Saved: ${aiStatus.openaiMasked})` : ''}
                  </label>
                  <input
                    id="ai-openai-key"
                    type={showAiKeys ? 'text' : 'password'}
                    autoComplete="off"
                    className="admin-input"
                    value={openaiApiKeyInput}
                    onChange={(e) => setOpenaiApiKeyInput(e.target.value)}
                    placeholder={
                      aiStatus.openaiConfigured
                        ? `Saved (${aiStatus.openaiMasked}) — paste new key to replace`
                        : 'Paste OpenAI API key (sk-...)'
                    }
                  />
                </div>
                <div className="admin-field" style={{ marginTop: 8 }}>
                  <label className="admin-field-label" htmlFor="ai-openai-model">
                    OpenAI Model
                  </label>
                  <input
                    id="ai-openai-model"
                    className="admin-input"
                    value={openaiModelInput}
                    onChange={(e) => setOpenaiModelInput(e.target.value)}
                    placeholder="gpt-4o-mini"
                  />
                </div>
                {aiStatus.openaiConfigured && aiStatus.openaiSource === 'admin_vault' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-danger"
                    style={{ marginTop: 8 }}
                    disabled={aiSaving}
                    onClick={async () => {
                      const res = await fetch('/api/admin/credentials/ai-config', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ clearOpenaiKey: true }),
                      })
                      const d = await res.json().catch(() => ({}))
                      if (res.ok) {
                        setAiStatus(d.aiStatus || { configured: false })
                        onNotify?.('Removed saved OpenAI API key.', 'info')
                      }
                    }}
                  >
                    Remove OpenAI Key
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--muted)' }}>
                  Preferred Provider:
                  <select
                    className="admin-select"
                    style={{ width: 'auto', padding: '4px 8px' }}
                    value={aiPreferredProvider}
                    onChange={(e) => setAiPreferredProvider(e.target.value)}
                  >
                    <option value="auto">Auto (Prefer Gemini)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </label>
                <label className="admin-switch-row" style={{ fontSize: '0.78rem' }}>
                  <input
                    type="checkbox"
                    checked={showAiKeys}
                    onChange={(e) => setShowAiKeys(e.target.checked)}
                  />
                  Show pasted keys
                </label>
              </div>
              <button
                type="submit"
                className="admin-btn admin-btn-sm admin-btn-gold"
                disabled={aiSaving}
              >
                {aiSaving ? 'Encrypting & Saving...' : 'Save AI Integration'}
              </button>
            </div>
          </form>
        )}
      </div>

      {importProgress && (
        <div className="admin-alert admin-alert-info" style={{ marginBottom: 16 }}>
          {importProgress}
        </div>
      )}

      {/* Pre-Import ZIP Inspection Report */}
      {zipPreview && (
        <div className="admin-item-card" style={{ marginBottom: 18 }}>
          <div className="admin-item-head">
            <strong>ZIP Inspection Report — {zipFile?.name}</strong>
            <div className="admin-item-actions">
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-primary"
                disabled={busy || zipPreview.uniqueEntries?.length === 0}
                onClick={handleConfirmZipImport}
              >
                Confirm Import ({zipPreview.uniqueEntries?.length || 0} Unique PDFs)
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  setZipFile(null)
                  setZipPreview(null)
                }}
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="admin-chip-list">
            <span className="admin-chip">
              ✓ {zipPreview.uniqueEntries?.length || 0} Unique PDFs
            </span>
            <span className="admin-chip">
              ⊘ {zipPreview.duplicateEntries?.length || 0} Duplicate Copies
            </span>
            <span className="admin-chip">
              ⚙ {zipPreview.ignoredSystem?.length || 0} System Files Ignored
            </span>
            <span className="admin-chip">
              ⚠ {zipPreview.rejected?.length || 0} Rejected
            </span>
          </div>
          {zipPreview.duplicateEntries?.length > 0 && (
            <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 8 }}>
              Duplicates detected:{' '}
              {zipPreview.duplicateEntries.map((d) => d.filename).join(', ')}
            </p>
          )}
          {zipPreview.ignoredSystem?.length > 0 && (
            <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 4 }}>
              Ignored system files:{' '}
              {zipPreview.ignoredSystem.map((s) => s.filename).join(', ')}
            </p>
          )}
        </div>
      )}

      {/* Stats + Filters */}
      <div className="admin-chip-list" style={{ marginBottom: 16 }}>
        {['all', 'draft', 'published', 'archived'].map((st) => (
          <button
            key={st}
            type="button"
            className={`admin-btn admin-btn-sm${statusFilter === st ? ' admin-btn-gold' : ''}`}
            onClick={() => setStatusFilter(st)}
          >
            {st.toUpperCase()} ({st === 'all' ? counts.total || 0 : counts[st] || 0})
          </button>
        ))}
        <input
          className="admin-input"
          style={{ maxWidth: 260, marginLeft: 'auto' }}
          placeholder="Search credentials..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <p style={{ color: 'var(--muted)' }}>Loading credentials...</p>
      ) : (
        <div className="admin-grid-2" style={{ alignItems: 'start' }}>
          {/* Left Column: Credential List */}
          <div className="admin-stack">
            {filteredList.map((cred) => (
              <div
                key={cred.id}
                className={`admin-item-card${selectedId === cred.id ? ' is-selected-card' : ''}`}
                style={{
                  borderColor:
                    selectedId === cred.id ? 'var(--accent)' : undefined,
                  cursor: 'pointer',
                }}
                onClick={() => selectCredential(cred)}
              >
                <div className="admin-item-head">
                  <div>
                    <strong>{cred.publicTitle || cred.officialTitle}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {cred.issuingOrganization || 'Issuer pending'} ·{' '}
                      {cred.credentialTypeLabel}
                    </div>
                  </div>
                  <div className="admin-chip-list">
                    <span className="admin-chip">{cred.publicationStatus}</span>
                    {cred.featured && <span className="admin-chip">★ Featured</span>}
                  </div>
                </div>
              </div>
            ))}

            {duplicateDocs.length > 0 && (
              <div className="admin-item-card">
                <strong>
                  Preserved Duplicate Files ({duplicateDocs.length})
                </strong>
                <p style={{ fontSize: '0.78rem', color: 'var(--muted)', margin: '6px 0' }}>
                  Originals retained in private storage without creating duplicate
                  public credentials:
                </p>
                <ul style={{ paddingLeft: 18, fontSize: '0.78rem', color: '#cfcfcf' }}>
                  {duplicateDocs.slice(0, 12).map((d) => (
                    <li key={d.id}>
                      {d.originalFilename} ({d.duplicateReason} · {formatBytes(d.byteSize)})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {batches.length > 0 && (
              <div className="admin-item-card">
                <strong>Recent Import Batches</strong>
                <ul style={{ paddingLeft: 18, fontSize: '0.78rem', color: '#cfcfcf', marginTop: 6 }}>
                  {batches.slice(0, 6).map((b) => (
                    <li key={b.id}>
                      {b.sourceFilename || b.sourceType}: {b.acceptedFiles} unique,{' '}
                      {b.duplicateFiles} duplicates, {b.ignoredFiles} system ignored
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Right Column: Review, PDF Preview & 3-Profile AI Comparison */}
          {editForm ? (
            <div className="admin-item-card">
              <div className="admin-item-head">
                <strong>Review &amp; Publish: {editForm.officialTitle}</strong>
                <div className="admin-item-actions">
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-gold"
                    disabled={busy}
                    onClick={handleSaveDraft}
                  >
                    Save Draft
                  </button>
                  {editForm.publicationStatus !== 'published' ? (
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-primary"
                      disabled={busy}
                      onClick={() => handlePublishAction('publish')}
                    >
                      Approve &amp; Publish
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      disabled={busy}
                      onClick={() => handlePublishAction('archive')}
                    >
                      Archive
                    </button>
                  )}
                </div>
              </div>

              {/* Source PDF Preview */}
              {selectedCred?.document && (
                <div style={{ marginBottom: 16 }}>
                  <div className="admin-item-head" style={{ marginBottom: 8 }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                      Source PDF: {selectedCred.document.originalFilename} (
                      {formatBytes(selectedCred.document.byteSize)} ·{' '}
                      {selectedCred.document.pageCount} pg ·{' '}
                      {selectedCred.document.extractionStatus})
                    </span>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      disabled={busy}
                      onClick={() => handleAiGenerate('all')}
                    >
                      Generate All 3 AI Profiles
                    </button>
                  </div>
                  <iframe
                    src={selectedCred.document.adminPreviewUrl}
                    title="Source PDF preview"
                    style={{
                      width: '100%',
                      height: 300,
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      background: '#111',
                    }}
                  />
                  <div className="admin-field" style={{ marginTop: 10 }}>
                    <label className="admin-field-label">
                      Extracted Text (Editable before AI generation)
                    </label>
                    <textarea
                      className="admin-textarea"
                      rows={4}
                      value={editForm.extractedText || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, extractedText: e.target.value }))
                      }
                    />
                  </div>
                </div>
              )}

              {/* 3-Profile AI Comparison Workspace */}
              <div style={{ marginBottom: 18 }}>
                <div className="admin-chip-list" style={{ marginBottom: 10 }}>
                  {[
                    { k: 'A', label: 'Profile A — Strictly Verified' },
                    { k: 'B', label: 'Profile B — Portfolio' },
                    { k: 'C', label: 'Profile C — SEO' },
                  ].map((tab) => (
                    <button
                      key={tab.k}
                      type="button"
                      className={`admin-btn admin-btn-sm${activeProfileTab === tab.k ? ' admin-btn-gold' : ''}`}
                      onClick={() => setActiveProfileTab(tab.k)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {(() => {
                  const prof = selectedCred?.aiProfiles?.[activeProfileTab]
                  return (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        border: '1px solid rgba(200, 155, 60, 0.25)',
                        background: 'rgba(200, 155, 60, 0.04)',
                      }}
                    >
                      <div className="admin-item-head" style={{ marginBottom: 8 }}>
                        <span style={{ fontSize: '0.78rem', color: '#cfcfcf' }}>
                          {prof?.status === 'ready'
                            ? `Generated via ${prof.provider} (${prof.model})`
                            : 'Not generated yet'}
                        </span>
                        <div className="admin-item-actions">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={busy}
                            onClick={() => handleAiGenerate(activeProfileTab)}
                          >
                            Regenerate {activeProfileTab}
                          </button>
                          {prof?.data && (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-primary"
                              onClick={() => applyAiProfile(activeProfileTab)}
                            >
                              Apply Profile {activeProfileTab} to Draft
                            </button>
                          )}
                        </div>
                      </div>
                      {prof?.data ? (
                        <pre
                          style={{
                            fontSize: '0.75rem',
                            color: '#d4d4d4',
                            whiteSpace: 'pre-wrap',
                            maxHeight: 210,
                            overflow: 'auto',
                          }}
                        >
                          {JSON.stringify(prof.data, null, 2)}
                        </pre>
                      ) : (
                        <p style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          Click &quot;Generate All 3 AI Profiles&quot; or &quot;Regenerate {activeProfileTab}&quot; when an AI provider key is configured.
                        </p>
                      )}
                    </div>
                  )
                })()}
              </div>

              {/* Editable Fields */}
              <div className="admin-stack">
                <div className="admin-grid-2">
                  <div className="admin-field">
                    <label className="admin-field-label">Official Title *</label>
                    <input
                      className="admin-input"
                      value={editForm.officialTitle || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, officialTitle: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Public Display Title</label>
                    <input
                      className="admin-input"
                      value={editForm.publicTitle || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, publicTitle: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="admin-grid-3">
                  <div className="admin-field">
                    <label className="admin-field-label">Credential Type</label>
                    <select
                      className="admin-select"
                      value={editForm.credentialType || 'course_completion'}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, credentialType: e.target.value }))
                      }
                    >
                      {CREDENTIAL_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Issuing Organization</label>
                    <input
                      className="admin-input"
                      value={editForm.issuingOrganization || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          issuingOrganization: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Category</label>
                    <input
                      className="admin-input"
                      value={editForm.category || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, category: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="admin-grid-3">
                  <div className="admin-field">
                    <label className="admin-field-label">Issue Date (YYYY-MM-DD)</label>
                    <input
                      className="admin-input"
                      value={editForm.issueDate || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, issueDate: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Expiry Date</label>
                    <input
                      className="admin-input"
                      value={editForm.expiryDate || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, expiryDate: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Credential / Cert ID</label>
                    <input
                      className="admin-input"
                      value={editForm.credentialId || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, credentialId: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="admin-grid-3">
                  <div className="admin-field">
                    <label className="admin-field-label">Verification Status</label>
                    <select
                      className="admin-select"
                      value={editForm.verificationStatus || 'unverified'}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          verificationStatus: e.target.value,
                        }))
                      }
                    >
                      {CREDENTIAL_VERIFICATION_STATUSES.map((v) => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Verification URL</label>
                    <input
                      className="admin-input"
                      value={editForm.verificationUrl || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, verificationUrl: e.target.value }))
                      }
                      placeholder="https://..."
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">Document Visibility</label>
                    <select
                      className="admin-select"
                      value={editForm.documentVisibility || 'private'}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          documentVisibility: e.target.value,
                        }))
                      }
                    >
                      {DOCUMENT_VISIBILITIES.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="admin-field">
                  <label className="admin-field-label">Short Description</label>
                  <textarea
                    className="admin-textarea"
                    rows={2}
                    value={editForm.shortDescription || ''}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, shortDescription: e.target.value }))
                    }
                  />
                </div>

                <div className="admin-grid-2">
                  <div className="admin-field">
                    <label className="admin-field-label">Skills (comma-separated)</label>
                    <input
                      className="admin-input"
                      value={editForm.skillsText || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, skillsText: e.target.value }))
                      }
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-field-label">SEO Title</label>
                    <input
                      className="admin-input"
                      value={editForm.seoTitle || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, seoTitle: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="admin-item-actions">
                  <label className="admin-switch-row">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.featured)}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, featured: e.target.checked }))
                      }
                    />
                    Featured on Homepage
                  </label>
                  <label className="admin-switch-row">
                    <input
                      type="checkbox"
                      checked={editForm.visible !== false}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, visible: e.target.checked }))
                      }
                    />
                    Publicly Visible when Published
                  </label>
                </div>

                {revisions.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <strong style={{ fontSize: '0.82rem' }}>
                      Revision History ({revisions.length})
                    </strong>
                    <ul style={{ paddingLeft: 18, fontSize: '0.76rem', color: 'var(--muted)', marginTop: 6 }}>
                      {revisions.slice(0, 5).map((rev) => (
                        <li key={rev.id} style={{ marginBottom: 4 }}>
                          {new Date(rev.createdAt).toLocaleString()} — {rev.changeSummary}{' '}
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            style={{ marginLeft: 8, padding: '2px 8px' }}
                            onClick={async () => {
                              const r = await fetch(
                                `/api/admin/credentials/${encodeURIComponent(editForm.id)}/restore-revision/${encodeURIComponent(rev.id)}`,
                                { method: 'POST' }
                              )
                              if (r.ok) {
                                onNotify?.('Restored revision.', 'success')
                                await loadCredentials()
                              }
                            }}
                          >
                            Restore
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="admin-item-card">
              <p style={{ color: 'var(--muted)' }}>
                Select a credential on the left to preview its PDF, generate or
                compare AI Profiles A/B/C, edit fields, and approve for
                publication.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
