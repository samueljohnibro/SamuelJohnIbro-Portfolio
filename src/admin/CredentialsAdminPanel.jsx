import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CREDENTIAL_TYPES,
  CREDENTIAL_VERIFICATION_STATUSES,
  DOCUMENT_VISIBILITIES,
  getCredentialValueTierMeta,
  isBoilerplateCredentialDescription,
  isReadableExtractedText,
  sortCredentialsByValue,
} from '../data/credentialsMeta.js'
import {
  bytesToBase64,
  generateProgressiveImageTiers,
  optimizeCertificatePdf,
} from '../utils/mediaCompression.js'
import { extractPdfTextAndThumbnail } from '../utils/pdfRender.js'
import { useConfirmDialog } from '../components/confirmDialogContext.js'
import { AiKeysPanel } from './AiKeysPanel.jsx'
import {
  readAdminPanelState,
  writeAdminPanelState,
} from './adminLocationState.js'
import {
  formatBytes,
  formatCompressionSummary,
  uploadMediaFile,
} from './mediaUpload.js'

async function extractPdfMetadataFromBytes(bytes, renderThumb = true) {
  return extractPdfTextAndThumbnail(bytes, { renderThumb, maxWidth: 900 })
}

async function blobToDataUrlClient(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return `data:${blob.type || 'image/webp'};base64,${bytesToBase64(bytes)}`
}

export function CredentialsAdminPanel({
  sectionConfig,
  onChangeSectionConfig,
  onAiStatusChange,
  onOpenAiKeysTab,
  onNotify,
}) {
  const [loading, setLoading] = useState(true)
  const [credentials, setCredentials] = useState([])
  const [duplicateDocs, setDuplicateDocs] = useState([])
  const [batches, setBatches] = useState([])
  const [aiStatus, setAiStatus] = useState({ configured: false })
  const [counts, setCounts] = useState({})
  const [initialSavedCredState] = useState(() =>
    readAdminPanelState('credentials', {
      statusFilter: 'all',
      search: '',
      selectedId: '',
      activeProfileTab: 'A',
    })
  )
  const [statusFilter, setStatusFilter] = useState(
    () => initialSavedCredState.statusFilter || 'all'
  )
  const [search, setSearch] = useState(() => initialSavedCredState.search || '')
  const [selectedId, setSelectedId] = useState(
    () => initialSavedCredState.selectedId || ''
  )
  const [editForm, setEditForm] = useState(null)
  const [revisions, setRevisions] = useState([])
  const [activeProfileTab, setActiveProfileTab] = useState(
    () => initialSavedCredState.activeProfileTab || 'A'
  )
  const [busy, setBusy] = useState(false)
  const selectedIdRef = useRef(selectedId)
  const editFormRef = useRef(editForm)
  const selectCredentialRef = useRef(null)
  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])
  useEffect(() => {
    editFormRef.current = editForm
  }, [editForm])
  useEffect(() => {
    writeAdminPanelState('credentials', {
      statusFilter,
      search,
      selectedId,
      activeProfileTab,
    })
  }, [statusFilter, search, selectedId, activeProfileTab])

  // AI API key configuration UI state
  const [aiPanelOpen, setAiPanelOpen] = useState(false)

  // ZIP / Batch import state
  const [zipFile, setZipFile] = useState(null)
  const [zipPreview, setZipPreview] = useState(null)
  const [importProgress, setImportProgress] = useState('')
  const pdfInputRef = useRef(null)
  const zipInputRef = useRef(null)
  const visualInputRef = useRef(null)
  const [visualUploading, setVisualUploading] = useState(false)
  const { confirmDialog } = useConfirmDialog()

  const loadCredentials = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/credentials', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to load credentials.')
      const loadedCredentials = data.credentials || []
      setCredentials(loadedCredentials)
      setDuplicateDocs(data.duplicateDocuments || [])
      setBatches(data.batches || [])
      const status = data.aiStatus || { configured: false }
      setAiStatus(status)
      onAiStatusChange?.(status)
      setCounts(data.counts || {})
      if (selectedIdRef.current && !editFormRef.current) {
        const matched = loadedCredentials.find(
          (c) => c.id === selectedIdRef.current && !c.deletedAt
        )
        if (matched) {
          void selectCredentialRef.current?.(matched)
        } else {
          setSelectedId('')
        }
      }
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [onAiStatusChange, onNotify])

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

  const selectCredential = useCallback(async (cred) => {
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
  }, [])

  useEffect(() => {
    selectCredentialRef.current = selectCredential
  }, [selectCredential])

  const smartRankedMap = useMemo(() => {
    const active = sortCredentialsByValue(credentials.filter((c) => !c.deletedAt))
    const map = new Map()
    active.forEach((item, index) => {
      const meta = getCredentialValueTierMeta(item)
      map.set(item.id, { rank: index + 1, ...meta })
    })
    return map
  }, [credentials])

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = credentials.filter((c) => {
      if (c.deletedAt) return false
      if (statusFilter !== 'all' && c.publicationStatus !== statusFilter) return false
      if (!q) return true
      return [c.officialTitle, c.publicTitle, c.issuingOrganization, c.category]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
    return sortCredentialsByValue(filtered)
  }, [credentials, statusFilter, search])

  const unoptimizedCredentials = useMemo(
    () =>
      credentials.filter((c) => {
        if (c.deletedAt) return false
        if (c.document?.id && c.document.needsOptimization) return true
        if (
          c.previewImageUrl &&
          !c.thumbnailUrl &&
          !/\.svg(?:[?#]|$)/i.test(c.previewImageUrl)
        ) {
          return true
        }
        return false
      }),
    [credentials]
  )

  const handlePdfFilesUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    setBusy(true)
    let imported = 0
    let dupes = 0
    let totalOrigBytes = 0
    let totalFinalBytes = 0
    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i]
        setImportProgress(
          `Compressing & generating progressive previews (${i + 1}/${files.length}): ${f.name}...`
        )
        const optimized = await optimizeCertificatePdf(f, {
          filename: f.name,
          compressPdf: true,
          generatePreviews: true,
          extractText: true,
        })
        totalOrigBytes += optimized.originalBytes
        totalFinalBytes += optimized.compressedBytes

        const res = await fetch('/api/admin/credentials/import/pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: f.name,
            pdfBase64: bytesToBase64(optimized.pdfBytes),
            originalSha256: optimized.originalSha256,
            originalByteSize: optimized.originalBytes,
            isCompressed: true,
            extractedText: optimized.extractedText,
            pageCount: optimized.pageCount,
            previewImageBase64: optimized.previewImageBase64,
            thumbnailBase64: optimized.thumbnailBase64,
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
      const savings = formatCompressionSummary(totalOrigBytes, totalFinalBytes)
      onNotify?.(
        `Batch complete: ${imported} draft credential(s) imported${savings ? ` (${savings})` : ''}, ${dupes} duplicate(s) flagged & skipped from publishing.`,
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
    setImportProgress(`Compressing PDFs inside ${zipFile.name}...`)
    try {
      const buf = await zipFile.arrayBuffer()
      let uploadZipBytes = new Uint8Array(buf)
      const optimizedByBase = new Map()
      let totalOrigBytes = 0
      let totalFinalBytes = 0

      // Automatically compress every PDF inside the ZIP & build dual-tier WebP previews BEFORE upload
      try {
        const { unzipSync, zipSync } = await import('fflate')
        const entries = unzipSync(new Uint8Array(buf))
        const rebuiltEntries = {}
        const pdfKeys = Object.keys(entries).filter((k) => /\.pdf$/i.test(k))
        let processedPdfs = 0

        for (const [entryPath, entryBytes] of Object.entries(entries)) {
          const base = entryPath.replace(/\\/g, '/').split('/').pop() || ''
          const lowerBase = base.toLowerCase()
          const isPdfEntry =
            /\.pdf$/i.test(base) &&
            !entryPath.toLowerCase().includes('__macosx/') &&
            !base.startsWith('._') &&
            entryBytes instanceof Uint8Array &&
            entryBytes.byteLength > 0

          if (isPdfEntry) {
            processedPdfs += 1
            setImportProgress(
              `Compressing PDF ${processedPdfs}/${pdfKeys.length}: ${base}...`
            )
            const opt = await optimizeCertificatePdf(entryBytes, {
              filename: base,
              compressPdf: true,
              generatePreviews: true,
              extractText: true,
            })
            totalOrigBytes += opt.originalBytes
            totalFinalBytes += opt.compressedBytes
            rebuiltEntries[entryPath] = opt.pdfBytes
            if (!optimizedByBase.has(lowerBase)) {
              optimizedByBase.set(lowerBase, opt)
            }
          } else {
            rebuiltEntries[entryPath] = entryBytes
          }
        }
        uploadZipBytes = zipSync(rebuiltEntries)
      } catch {
        // Fall back to original ZIP bytes if client unzip fails
      }

      setImportProgress(`Uploading compressed ZIP ${zipFile.name}...`)
      const res = await fetch(
        `/api/admin/credentials/import/zip?filename=${encodeURIComponent(zipFile.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: uploadZipBytes,
        }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'ZIP import failed.')

      // Attach dual-tier WebP progressive previews + original hashes + extracted text to each imported credential
      const importedResults = (data.results || []).filter(
        (r) => r && r.status === 'imported' && r.documentId
      )
      if (importedResults.length > 0) {
        try {
          const documentTexts = {}
          for (let idx = 0; idx < importedResults.length; idx += 1) {
            const item = importedResults[idx]
            const opt = optimizedByBase.get(String(item.filename || '').toLowerCase())
            if (!opt) continue
            setImportProgress(
              `Saving progressive previews (${idx + 1}/${importedResults.length}): ${item.filename}...`
            )
            documentTexts[item.documentId] = {
              extractedText: opt.extractedText || '',
              pageCount: opt.pageCount || 1,
            }
            if (item.credentialId) {
              await fetch(
                `/api/admin/credentials/${encodeURIComponent(item.credentialId)}/optimize-media`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    previewImageBase64: opt.previewImageBase64,
                    thumbnailBase64: opt.thumbnailBase64,
                    extractedText: opt.extractedText,
                    pageCount: opt.pageCount,
                    originalSha256: opt.originalSha256,
                    originalByteSize: opt.originalBytes,
                    markCompressed: true,
                  }),
                }
              ).catch(() => {})
            }
          }
          setImportProgress('Applying smart titles, issuers & categories...')
          await fetch('/api/admin/credentials/smart-clean', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ documentTexts }),
          })
        } catch {
          // Worker-side smart clean already populated initial titles on import
        }
      }

      const savings = formatCompressionSummary(totalOrigBytes, totalFinalBytes)
      onNotify?.(
        `ZIP imported: ${data.acceptedFiles} unique compressed drafts${savings ? ` (${savings})` : ''}, ${data.duplicateFiles} duplicates preserved, ${data.ignoredFiles} system files ignored.`,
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

  const handleOptimizeAllCredentials = async () => {
    const targets = unoptimizedCredentials
    if (targets.length === 0) {
      onNotify?.('All credentials are already compressed with instant & HD previews.', 'info')
      return
    }
    setBusy(true)
    let optimizedCount = 0
    let totalOrigBytes = 0
    let totalFinalBytes = 0
    try {
      for (let i = 0; i < targets.length; i += 1) {
        const cred = targets[i]
        const label = cred.publicTitle || cred.officialTitle || cred.id
        setImportProgress(`Compressing ${i + 1}/${targets.length}: ${label}...`)
        const payload = { markCompressed: true }

        if (cred.document?.id && cred.document.adminPreviewUrl && cred.document.needsOptimization) {
          try {
            const pdfRes = await fetch(cred.document.adminPreviewUrl, { cache: 'no-store' })
            if (pdfRes.ok) {
              const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer())
              const opt = await optimizeCertificatePdf(pdfBytes, {
                filename: cred.document.originalFilename || `${cred.slug || 'cert'}.pdf`,
                compressPdf: true,
                generatePreviews: true,
                extractText: !isReadableExtractedText(cred.document.extractedText || ''),
              })
              totalOrigBytes += opt.originalBytes
              totalFinalBytes += opt.compressedBytes
              if (opt.pdfCompressed) {
                payload.pdfBase64 = bytesToBase64(opt.pdfBytes)
              }
              if (opt.previewImageBase64) payload.previewImageBase64 = opt.previewImageBase64
              if (opt.thumbnailBase64) payload.thumbnailBase64 = opt.thumbnailBase64
              if (opt.extractedText) payload.extractedText = opt.extractedText
              if (opt.pageCount) payload.pageCount = opt.pageCount
              payload.originalSha256 = cred.document.originalSha256 || opt.originalSha256
              payload.originalByteSize = cred.document.originalByteSize || opt.originalBytes
            }
          } catch {
            // Skip failed PDF fetch cleanly
          }
        }

        if (
          cred.previewImageUrl &&
          !cred.thumbnailUrl &&
          !/\.svg(?:[?#]|$)/i.test(cred.previewImageUrl)
        ) {
          try {
            const imgRes = await fetch(cred.previewImageUrl, { cache: 'no-store' })
            if (imgRes.ok) {
              const imgBlob = await imgRes.blob()
              const imgFile = new File([imgBlob], `${cred.slug || 'visual'}.png`, {
                type: imgBlob.type || 'image/png',
              })
              const tiers = await generateProgressiveImageTiers(imgFile)
              totalOrigBytes += tiers.originalBytes
              totalFinalBytes += tiers.compressedBytes
              if (tiers.compressed && tiers.previewFile) {
                payload.cardPreviewImageBase64 = await blobToDataUrlClient(tiers.previewFile)
              }
              if (tiers.thumbnailFile) {
                payload.cardThumbnailBase64 = await blobToDataUrlClient(tiers.thumbnailFile)
              }
            }
          } catch {
            // Skip failed image fetch cleanly
          }
        }

        const optRes = await fetch(
          `/api/admin/credentials/${encodeURIComponent(cred.id)}/optimize-media`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        )
        if (optRes.ok) {
          optimizedCount += 1
        }
      }
      const savings = formatCompressionSummary(totalOrigBytes, totalFinalBytes)
      onNotify?.(
        `Compressed & generated progressive previews for ${optimizedCount} credential(s)${savings ? ` (${savings})` : ''}.`,
        'success'
      )
      broadcastCredentialsUpdated()
      await loadCredentials()
    } catch (err) {
      onNotify?.(err.message || 'Optimization failed.', 'error')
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

function broadcastCredentialsUpdated() {
  if (typeof BroadcastChannel === 'undefined') return
  try {
    const ch = new BroadcastChannel('sji-portfolio-updates')
    ch.postMessage({ type: 'credentials-updated' })
    ch.close()
  } catch {
    // Non-fatal in unsupported contexts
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
      broadcastCredentialsUpdated()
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
    if (action === 'publish') {
      const credLabel = editForm.publicTitle || editForm.officialTitle || 'this credential'
      const confirmed = await confirmDialog({
        kicker: 'Publish Credential',
        title: `Publish "${credLabel}" publicly?`,
        message: 'This credential will appear immediately in the live Credentials section of your portfolio.',
        confirmLabel: 'Approve & Publish',
        cancelLabel: 'Cancel',
        tone: 'primary',
      })
      if (!confirmed) return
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
      broadcastCredentialsUpdated()
      await loadCredentials()
      if (data.credential) selectCredential(data.credential)
    } catch (err) {
      onNotify?.(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleVisualImageUpload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editForm) return
    setVisualUploading(true)
    try {
      const tiers = await generateProgressiveImageTiers(file)
      const uploadedPreview = await uploadMediaFile(tiers.previewFile, undefined, {
        autoCompress: false,
      })
      if (!uploadedPreview?.url) {
        throw new Error('Upload succeeded without a media URL.')
      }
      let uploadedThumbUrl = ''
      if (tiers.thumbnailFile) {
        try {
          const uploadedThumb = await uploadMediaFile(tiers.thumbnailFile, undefined, {
            autoCompress: false,
          })
          uploadedThumbUrl = uploadedThumb?.url || ''
        } catch {
          // Non-fatal: high-clarity compressed image is still saved
        }
      }
      setEditForm((f) => ({
        ...f,
        previewImageUrl: uploadedPreview.url,
        thumbnailUrl: uploadedThumbUrl,
        legacyShape: f.legacyShape || 'auto',
      }))
      const savings = formatCompressionSummary(tiers.originalBytes, tiers.compressedBytes)
      onNotify?.(
        `Card visual compressed & uploaded${savings ? ` (${savings})` : ''}${uploadedThumbUrl ? ' with instant preview' : ''}! Click Save Draft to apply.`,
        'success'
      )
    } catch (err) {
      onNotify?.(err.message || 'Could not upload card image.', 'error')
    } finally {
      setVisualUploading(false)
    }
  }

  const handleGenerateVisualFromPdf = async () => {
    if (!editForm || !selectedCred?.document?.adminPreviewUrl) return
    setVisualUploading(true)
    try {
      const pdfRes = await fetch(selectedCred.document.adminPreviewUrl, {
        cache: 'no-store',
      })
      if (!pdfRes.ok) {
        throw new Error('Could not load source PDF to render thumbnail.')
      }
      const pdfBuf = await pdfRes.arrayBuffer()
      const opt = await optimizeCertificatePdf(new Uint8Array(pdfBuf), {
        filename: selectedCred.document.originalFilename || 'certificate.pdf',
        compressPdf: false,
        generatePreviews: true,
        extractText: false,
      })
      if (!opt.previewImageBase64) {
        throw new Error('Could not render PDF page 1 into a compressed image.')
      }
      const baseSlug = String(editForm.slug || editForm.officialTitle || 'certificate')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48)
      const previewBlob = await (await fetch(opt.previewImageBase64)).blob()
      const previewExt = previewBlob.type === 'image/webp' ? 'webp' : 'jpg'
      const previewFile = new File([previewBlob], `${baseSlug || 'certificate'}-card.${previewExt}`, {
        type: previewBlob.type || 'image/webp',
      })
      const uploadedPreview = await uploadMediaFile(previewFile, undefined, {
        autoCompress: false,
      })
      if (!uploadedPreview?.url) {
        throw new Error('Failed to upload rendered certificate image.')
      }
      let uploadedThumbUrl = ''
      if (opt.thumbnailBase64) {
        try {
          const thumbBlob = await (await fetch(opt.thumbnailBase64)).blob()
          const thumbExt = thumbBlob.type === 'image/webp' ? 'webp' : 'jpg'
          const thumbFile = new File([thumbBlob], `${baseSlug || 'certificate'}-thumb.${thumbExt}`, {
            type: thumbBlob.type || 'image/webp',
          })
          const uploadedThumb = await uploadMediaFile(thumbFile, undefined, {
            autoCompress: false,
          })
          uploadedThumbUrl = uploadedThumb?.url || ''
        } catch {
          // Non-fatal
        }
      }
      setEditForm((f) => ({
        ...f,
        previewImageUrl: uploadedPreview.url,
        thumbnailUrl: uploadedThumbUrl,
        legacyShape: 'auto',
      }))
      onNotify?.(
        `Rendered compressed Page 1 (${formatBytes(uploadedPreview.byteSize)}) with instant progressive preview! Click Save Draft to update.`,
        'success'
      )
    } catch (err) {
      onNotify?.(err.message || 'Failed to render certificate image.', 'error')
    } finally {
      setVisualUploading(false)
    }
  }

  const mergeProfileBIntoForm = (prev, p) => ({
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
  })

  const handleAiGenerate = async (
    targetProfile = 'all',
    targetField = '',
    { autoApplyB = false } = {}
  ) => {
    if (!editForm) return
    const prevHadBoilerplateDesc = isBoilerplateCredentialDescription(
      editForm.shortDescription
    )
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
      const via = data.aiMeta?.provider
        ? ` via ${String(data.aiMeta.provider).toUpperCase()} (${data.aiMeta.model})${
            data.aiMeta.failoverUsed ? ' · automatic failover' : ''
          }`
        : ''
      if (targetProfile === 'all' || targetProfile === 'B' || autoApplyB) {
        setActiveProfileTab('B')
      }
      await loadCredentials()
      if (data.credential) {
        await selectCredential(data.credential)
        const profB = data.credential?.aiProfiles?.B?.data
        const shouldAutoApply =
          Boolean(profB) &&
          (autoApplyB ||
            ((targetProfile === 'all' || targetProfile === 'B') &&
              prevHadBoilerplateDesc))
        if (shouldAutoApply) {
          setEditForm((prev) => (prev ? mergeProfileBIntoForm(prev, profB) : prev))
          onNotify?.(
            `AI generated flagship Profile B description & loaded it into the form${via}. Click Save Draft to publish it.`,
            'success'
          )
        } else {
          onNotify?.(`AI profile(s) generated into draft review${via}.`, 'success')
        }
      } else {
        onNotify?.(`AI profile(s) generated into draft review${via}.`, 'success')
      }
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
      setEditForm((prev) => mergeProfileBIntoForm(prev, p))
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

  const applyAllAiProfiles = () => {
    if (!editForm || !selectedCred?.aiProfiles) return
    const pA = selectedCred.aiProfiles.A?.data
    const pB = selectedCred.aiProfiles.B?.data
    const pC = selectedCred.aiProfiles.C?.data
    if (!pA && !pB && !pC) return

    setEditForm((prev) => {
      let next = { ...prev }
      if (pA) {
        next = {
          ...next,
          officialTitle: pA.officialTitle || next.officialTitle,
          issuingOrganization: pA.issuingOrganization || next.issuingOrganization,
          credentialType: pA.credentialType || next.credentialType,
          programmeName: pA.programmeName || next.programmeName,
          issueDate: pA.issueDate || next.issueDate,
          completionDate: pA.completionDate || next.completionDate,
          expiryDate: pA.expiryDate || next.expiryDate,
          datePrecision: pA.datePrecision || next.datePrecision,
          credentialId: pA.certificateId || next.credentialId,
          verificationUrl: pA.verificationUrl || next.verificationUrl,
        }
      }
      if (pB) {
        next = mergeProfileBIntoForm(next, pB)
      }
      if (pC) {
        next = {
          ...next,
          seoTitle: pC.seoTitle || next.seoTitle,
          seoDescription: pC.metaDescription || next.seoDescription,
          socialDescription: pC.socialDescription || next.socialDescription,
        }
      }
      return next
    })
    onNotify?.('Applied best fields from AI Profiles A + B + C. Click Save Draft to update.', 'success')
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
          {unoptimizedCredentials.length > 0 && (
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-gold"
              disabled={busy}
              onClick={handleOptimizeAllCredentials}
              title="Compress certificate PDFs & generate instant + HD progressive WebP previews"
            >
              Optimize Media ({unoptimizedCredentials.length})
            </button>
          )}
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
          borderColor: aiStatus.configured
            ? 'rgba(200, 155, 60, 0.35)'
            : 'rgba(158, 42, 71, 0.45)',
        }}
      >
        <div
          className="admin-item-head"
          style={{ marginBottom: !aiStatus.configured || aiPanelOpen ? 12 : 0 }}
        >
          <div>
            <strong>AI Integration (OCR &amp; 3-Profile Generator)</strong>
            <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--muted)' }}>
              {aiStatus.configured
                ? `Active: ${aiStatus.provider.toUpperCase()} (${aiStatus.model}) — encrypted & stored server-side.`
                : 'Not configured yet. Add your Gemini or OpenAI API key below in 1 step.'}
            </p>
          </div>
          <div className="admin-item-actions">
            {onOpenAiKeysTab && (
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-gold"
                onClick={onOpenAiKeysTab}
              >
                Open AI API Keys Tab →
              </button>
            )}
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => setAiPanelOpen((v) => !v)}
            >
              {!aiStatus.configured
                ? aiPanelOpen
                  ? 'Hide Form'
                  : 'Add Keys Here'
                : aiPanelOpen
                  ? 'Hide Keys'
                  : 'Manage Keys'}
            </button>
          </div>
        </div>

        {(!aiStatus.configured || aiPanelOpen) && (
          <AiKeysPanel
            initialStatus={aiStatus}
            compact
            onStatusChange={(nextStatus) => {
              setAiStatus(nextStatus)
              onAiStatusChange?.(nextStatus)
            }}
            onOpenFullTab={onOpenAiKeysTab}
            onNotify={onNotify}
          />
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
            <div className="admin-alert admin-alert-info">
              <strong>Automatic Smart Value Order:</strong> All existing and
              future credentials (including drafts) are automatically ranked from
              most valuable to least valuable and persisted in D1 on import, edit,
              AI profiling, or publish.
            </div>
            {filteredList.map((cred) => {
              const rankInfo = smartRankedMap.get(cred.id)
              return (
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
                      {rankInfo?.tierLabel ? ` · ${rankInfo.tierLabel}` : ''}
                    </div>
                  </div>
                  <div className="admin-chip-list">
                    {rankInfo?.rank ? (
                      <span className="admin-chip" title={`Value score: ${rankInfo.score}`}>
                        #{rankInfo.rank}
                      </span>
                    ) : null}
                    <span className="admin-chip">{cred.publicationStatus}</span>
                    {cred.featured && <span className="admin-chip">★ Featured</span>}
                  </div>
                </div>
              </div>
              )
            })}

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
                      {formatBytes(selectedCred.document.byteSize)}
                      {selectedCred.document.originalByteSize > selectedCred.document.byteSize
                        ? ` · ${formatCompressionSummary(
                            selectedCred.document.originalByteSize,
                            selectedCred.document.byteSize
                          )}`
                        : ''}{' '}
                      · {selectedCred.document.pageCount} pg ·{' '}
                      {selectedCred.document.extractionStatus}
                      {selectedCred.document.thumbnailUrl && selectedCred.document.previewImageUrl
                        ? ' · Instant + HD WebP ready'
                        : ''}
                      )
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
                <div className="admin-item-head" style={{ marginBottom: 10 }}>
                  <div className="admin-chip-list">
                    {[
                      { k: 'B', label: 'Profile B — Card & Portfolio Copy' },
                      { k: 'A', label: 'Profile A — Verified Facts' },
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
                  <div className="admin-item-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      disabled={busy}
                      onClick={() => handleAiGenerate('all')}
                    >
                      Generate All 3 AI Profiles
                    </button>
                    {(selectedCred?.aiProfiles?.A?.data ||
                      selectedCred?.aiProfiles?.B?.data ||
                      selectedCred?.aiProfiles?.C?.data) && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-primary"
                        disabled={busy}
                        onClick={applyAllAiProfiles}
                      >
                        Apply Best (A + B + C)
                      </button>
                    )}
                  </div>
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
                            : 'Not generated yet — matches your AWS & B.Sc. card style automatically'}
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
                        activeProfileTab === 'B' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem' }}>
                            <div>
                              <strong style={{ color: 'var(--accent)', fontSize: '0.72rem', letterSpacing: '0.06em' }}>
                                FLAGSHIP CARD DESCRIPTION
                              </strong>
                              <p style={{ margin: '3px 0 0', color: '#f5f5f5', lineHeight: 1.55 }}>
                                {prof.data.summary || prof.data.description}
                              </p>
                            </div>
                            {prof.data.description && prof.data.description !== prof.data.summary && (
                              <div>
                                <strong style={{ color: 'var(--accent)', fontSize: '0.72rem', letterSpacing: '0.06em' }}>
                                  DETAIL MODAL OVERVIEW
                                </strong>
                                <p style={{ margin: '3px 0 0', color: '#d4d4d4', lineHeight: 1.55 }}>
                                  {prof.data.description}
                                </p>
                              </div>
                            )}
                            {prof.data.professionalRelevance && (
                              <div>
                                <strong style={{ color: 'var(--accent)', fontSize: '0.72rem', letterSpacing: '0.06em' }}>
                                  RELEVANCE
                                </strong>
                                <p style={{ margin: '3px 0 0', color: '#cfcfcf', lineHeight: 1.5 }}>
                                  {prof.data.professionalRelevance}
                                </p>
                              </div>
                            )}
                            <details style={{ marginTop: 4 }}>
                              <summary style={{ cursor: 'pointer', fontSize: '0.74rem', color: 'var(--muted)' }}>
                                View full Profile B JSON ({prof.data.relevantSkills?.length || 0} skills · {prof.data.learningOutcomes?.length || 0} outcomes)
                              </summary>
                              <pre
                                style={{
                                  fontSize: '0.74rem',
                                  color: '#d4d4d4',
                                  whiteSpace: 'pre-wrap',
                                  maxHeight: 180,
                                  overflow: 'auto',
                                  marginTop: 6,
                                }}
                              >
                                {JSON.stringify(prof.data, null, 2)}
                              </pre>
                            </details>
                          </div>
                        ) : (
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
                        )
                      ) : (
                        <p style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          Click &quot;Generate All 3 AI Profiles&quot; or &quot;AI Write Description&quot; below to craft flagship descriptions matching your AWS &amp; B.Sc. cards.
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

                {/* Card Visual (Badge / Certificate Image / Organization Logo) */}
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid rgba(163, 163, 163, 0.2)',
                    background: 'rgba(255, 255, 255, 0.02)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 14,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <label className="admin-field-label" style={{ display: 'block', marginBottom: 6 }}>
                        Card Visual (Badge, Certificate Image, or Organization Logo)
                      </label>
                      <p style={{ margin: '0 0 10px', fontSize: '0.76rem', color: 'var(--muted)' }}>
                        Displays softly on the right side of the card without any frame, automatically adapting to transparent badges, certificates, and logos on every screen size.
                      </p>
                      <input
                        ref={visualInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/avif,image/gif"
                        hidden
                        onChange={handleVisualImageUpload}
                      />
                      <div className="admin-item-actions" style={{ marginBottom: 8 }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-gold"
                          disabled={busy || visualUploading}
                          onClick={() => visualInputRef.current?.click()}
                        >
                          {visualUploading
                            ? 'Uploading visual...'
                            : editForm.previewImageUrl
                              ? 'Replace Visual'
                              : '+ Upload Badge / Logo / Certificate'}
                        </button>
                        {selectedCred?.document?.adminPreviewUrl && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={busy || visualUploading}
                            onClick={handleGenerateVisualFromPdf}
                          >
                            Use PDF Page 1 as Card Image
                          </button>
                        )}
                        {editForm.previewImageUrl && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={busy || visualUploading}
                            onClick={() =>
                              setEditForm((f) => ({
                                ...f,
                                previewImageUrl: '',
                                thumbnailUrl: '',
                              }))
                            }
                          >
                            Remove Visual
                          </button>
                        )}
                      </div>
                      <input
                        className="admin-input"
                        value={editForm.previewImageUrl || ''}
                        onChange={(e) =>
                          setEditForm((f) => ({
                            ...f,
                            previewImageUrl: e.target.value,
                          }))
                        }
                        placeholder="Image URL (e.g. /media/... or /assets/...)"
                      />
                    </div>

                    {editForm.previewImageUrl && (
                      <div
                        style={{
                          flex: '0 0 auto',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 4,
                        }}
                      >
                        <img
                          src={editForm.previewImageUrl}
                          alt="Credential card visual preview"
                          style={{
                            maxWidth: 132,
                            maxHeight: 112,
                            width: 'auto',
                            height: 'auto',
                            objectFit: 'contain',
                            filter: 'drop-shadow(0 8px 16px rgba(0, 0, 0, 0.5))',
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="admin-field">
                  <div className="admin-item-head" style={{ marginBottom: 6 }}>
                    <label className="admin-field-label" style={{ marginBottom: 0 }}>
                      Card Description (Shown on Homepage Card)
                    </label>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      disabled={busy}
                      onClick={() => handleAiGenerate('B', '', { autoApplyB: true })}
                    >
                      {busy ? 'Writing...' : '✨ AI Write Description'}
                    </button>
                  </div>
                  <textarea
                    className="admin-textarea"
                    rows={2}
                    value={editForm.shortDescription || ''}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, shortDescription: e.target.value }))
                    }
                    placeholder="Concise 1-sentence flagship description matching your AWS & B.Sc. cards..."
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field-label">Full Description (Detail Modal)</label>
                  <textarea
                    className="admin-textarea"
                    rows={3}
                    value={editForm.fullDescription || ''}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, fullDescription: e.target.value }))
                    }
                    placeholder="Expanded 2-sentence overview for the detail modal..."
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
