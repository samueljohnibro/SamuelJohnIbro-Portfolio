import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExperienceTimelineItem } from '../components/sections/ExperienceTimelineItem.jsx'
import { isProjectLive, resolveProjectLogo } from '../data/defaultPortfolio.js'
import {
  EXPERIENCE_CLASSIFICATIONS,
  EXPERIENCE_ENGAGEMENT_TYPES,
  EXPERIENCE_PUBLICATION_STATUSES,
  EXPERIENCE_WORK_MODES,
  formatExperienceTimelineRange,
  getClassificationMeta,
  getEngagementLabel,
} from '../data/experienceMeta.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { useConfirmDialog } from '../components/confirmDialogContext.js'
import { MediaField } from './MediaField.jsx'
import {
  readAdminPanelState,
  writeAdminPanelState,
} from './adminLocationState.js'

function createBlankExperienceForm(classification = 'past') {
  const isFuture =
    classification === 'planned' || classification === 'milestone'
  return {
    id: null,
    title: '',
    organization: '',
    organizationLogoUrl: '',
    organizationUrl: '',
    engagementType: isFuture ? 'other' : 'employment_full_time',
    rawEngagementLabel: '',
    classification,
    location: '',
    workMode: 'remote',
    startDate: '',
    endDate: '',
    isCurrent: classification === 'current',
    expectedStartDate: '',
    targetDate: '',
    plannedStatusLabel: isFuture ? 'Planned Milestone' : '',
    dateDisplayOverride: '',
    shortDescription: '',
    detailedDescription: '',
    responsibilities: [],
    achievements: [],
    skills: [],
    media: [],
    links: [],
    breaks: [],
    projects: [],
    displayOrder: 0,
    visible: true,
    featured: false,
    publicationStatus: 'draft',
  }
}

function experienceToForm(exp) {
  if (!exp) return createBlankExperienceForm()
  return {
    id: exp.id || null,
    title: exp.title || '',
    organization: exp.organization || '',
    organizationLogoUrl: exp.organizationLogoUrl || '',
    organizationUrl: exp.organizationUrl || '',
    engagementType: exp.engagementType || 'employment_full_time',
    rawEngagementLabel: exp.rawEngagementLabel || '',
    classification: exp.classification || 'past',
    location: exp.location || '',
    workMode: exp.workMode || 'remote',
    startDate: exp.startDate || '',
    endDate: exp.endDate || '',
    isCurrent: Boolean(exp.isCurrent),
    expectedStartDate: exp.expectedStartDate || '',
    targetDate: exp.targetDate || '',
    plannedStatusLabel: exp.plannedStatusLabel || '',
    dateDisplayOverride: exp.dateDisplayOverride || '',
    shortDescription: exp.shortDescription || '',
    detailedDescription: exp.detailedDescription || '',
    responsibilities: Array.isArray(exp.responsibilities) ? [...exp.responsibilities] : [],
    achievements: Array.isArray(exp.achievements) ? [...exp.achievements] : [],
    skills: Array.isArray(exp.skills) ? [...exp.skills] : [],
    media: Array.isArray(exp.media) ? exp.media.map((m) => ({ ...m })) : [],
    links: Array.isArray(exp.links) ? exp.links.map((l) => ({ ...l })) : [],
    breaks: Array.isArray(exp.breaks) ? exp.breaks.map((b) => ({ ...b })) : [],
    projects: Array.isArray(exp.projects)
      ? exp.projects.map((p) => ({
          projectId: p.projectId,
          roleNote: p.roleNote || '',
        }))
      : [],
    displayOrder: Number(exp.displayOrder || 0),
    visible: exp.visible !== false,
    featured: Boolean(exp.featured),
    publicationStatus: exp.publicationStatus || 'draft',
  }
}

function makeTempId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function broadcastExperienceUpdate() {
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel('sji-portfolio-updates')
    ch.postMessage({ type: 'experiences-updated' })
    ch.close()
  }
}

function StringListEditor({ label, items = [], onChange, placeholder }) {
  const [draftLine, setDraftLine] = useState('')

  const handleAdd = () => {
    const trimmed = draftLine.trim()
    if (!trimmed) return
    onChange([...items, trimmed])
    setDraftLine('')
  }

  return (
    <div className="admin-field">
      <span className="admin-field-label">{label}</span>
      {items.length > 0 && (
        <div className="admin-stack" style={{ gap: 8 }}>
          {items.map((item, idx) => (
            <div key={idx} className="admin-inline-add">
              <input
                className="admin-input"
                value={item}
                onChange={(e) =>
                  onChange(items.map((row, i) => (i === idx ? e.target.value : row)))
                }
              />
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-danger"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="admin-inline-add">
        <input
          className="admin-input"
          value={draftLine}
          placeholder={placeholder}
          onChange={(e) => setDraftLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleAdd()
            }
          }}
        />
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-gold"
          onClick={handleAdd}
        >
          + Add
        </button>
      </div>
    </div>
  )
}

function SkillsTagsInput({ tags = [], onChange }) {
  const [input, setInput] = useState('')

  const addSkills = () => {
    const parts = input
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    const next = [...tags]
    parts.forEach((p) => {
      if (!next.includes(p)) next.push(p)
    })
    onChange(next)
    setInput('')
  }

  return (
    <div className="admin-field">
      <span className="admin-field-label">Skills &amp; Stack Used</span>
      {tags.length > 0 && (
        <div className="admin-chip-list">
          {tags.map((tag) => (
            <span key={tag} className="admin-chip">
              <span>{tag}</span>
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                onClick={() => onChange(tags.filter((t) => t !== tag))}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="admin-inline-add">
        <input
          className="admin-input"
          value={input}
          placeholder="Add technology/skill (comma-separated)..."
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addSkills()
            }
          }}
        />
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-gold"
          onClick={addSkills}
        >
          Add
        </button>
      </div>
    </div>
  )
}

export function ExperienceAdminPanel({
  draft,
  setDraft,
  experiencesState,
  onReloadExperiences,
  uploadedMedia = [],
  onMediaUploaded,
  notify,
}) {
  const [initialSavedExpState] = useState(() =>
    readAdminPanelState('experience', {
      statusFilter: 'all',
      typeFilter: 'all',
      searchQuery: '',
      editingId: '',
      editorSection: 'core',
    })
  )
  const [statusFilter, setStatusFilter] = useState(
    () => initialSavedExpState.statusFilter || 'all'
  )
  const [typeFilter, setTypeFilter] = useState(
    () => initialSavedExpState.typeFilter || 'all'
  )
  const [searchQuery, setSearchQuery] = useState(
    () => initialSavedExpState.searchQuery || ''
  )
  const [busyId, setBusyId] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorSection, setEditorSection] = useState(
    () => initialSavedExpState.editorSection || 'core'
  )
  const [form, setForm] = useState(() => createBlankExperienceForm())
  const [savingForm, setSavingForm] = useState(false)
  const [previewExpanded, setPreviewExpanded] = useState(true)
  const [revisions, setRevisions] = useState([])
  const [revisionsLoading, setRevisionsLoading] = useState(false)
  const [restoringRevId, setRestoringRevId] = useState('')
  const editorDialogRef = useRef(null)
  const restoredEditorRef = useRef(false)
  const { confirmDialog } = useConfirmDialog()

  useModalFocusTrap(editorOpen, editorDialogRef, () => {
    if (!savingForm) setEditorOpen(false)
  })

  const sectionConfig = draft.experienceSection || {
    visible: true,
    label: '02 — EXPERIENCE',
    heading: 'Professional journey.',
    intro: '',
    showPlanned: true,
    plannedHeading: 'Upcoming & Roadmap',
  }

  const updateSection = (patch) => {
    setDraft((prev) => ({
      ...prev,
      experienceSection: {
        ...(prev.experienceSection || {}),
        ...patch,
      },
    }))
  }

  const rawExperiences = experiencesState?.experiences
  const allExperiences = useMemo(
    () => (Array.isArray(rawExperiences) ? rawExperiences : []),
    [rawExperiences]
  )

  useEffect(() => {
    if (
      restoredEditorRef.current ||
      !Array.isArray(rawExperiences) ||
      rawExperiences.length === 0
    ) {
      return undefined
    }
    restoredEditorRef.current = true
    const targetId = initialSavedExpState.editingId
    if (!targetId) return undefined
    const matched = rawExperiences.find((item) => item.id === targetId)
    if (!matched) {
      writeAdminPanelState('experience', { editingId: '' })
      return undefined
    }
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      setForm(experienceToForm(matched))
      setRevisions([])
      setEditorSection(initialSavedExpState.editorSection || 'core')
      setPreviewExpanded(true)
      setEditorOpen(true)
    })
    return () => {
      active = false
    }
  }, [rawExperiences, initialSavedExpState.editingId, initialSavedExpState.editorSection])

  useEffect(() => {
    writeAdminPanelState('experience', {
      statusFilter,
      typeFilter,
      searchQuery,
      editorSection,
      ...(restoredEditorRef.current || editorOpen
        ? { editingId: editorOpen && form.id ? form.id : '' }
        : {}),
    })
  }, [statusFilter, typeFilter, searchQuery, editorSection, editorOpen, form.id])

  const counts = experiencesState?.counts || {
    total: 0,
    published: 0,
    draft: 0,
    archived: 0,
    planned: 0,
    trash: 0,
  }

  const activeNonTrashList = useMemo(
    () => allExperiences.filter((item) => !item.deletedAt),
    [allExperiences]
  )

  const filteredExperiences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return allExperiences.filter((item) => {
      const inTrash = Boolean(item.deletedAt)
      if (statusFilter === 'trash') {
        if (!inTrash) return false
      } else {
        if (inTrash) return false
        if (statusFilter === 'published' && item.publicationStatus !== 'published') return false
        if (statusFilter === 'draft' && item.publicationStatus !== 'draft') return false
        if (statusFilter === 'archived' && item.publicationStatus !== 'archived') return false
        if (
          statusFilter === 'planned' &&
          item.classification !== 'planned' &&
          item.classification !== 'milestone'
        ) {
          return false
        }
      }

      if (typeFilter !== 'all' && item.engagementType !== typeFilter) return false

      if (q) {
        const haystack = [
          item.title,
          item.organization,
          item.shortDescription,
          item.location,
          ...(item.skills || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(q)) return false
      }

      return true
    })
  }, [allExperiences, searchQuery, statusFilter, typeFilter])

  const loadRevisions = useCallback(async (experienceId) => {
    if (!experienceId) {
      setRevisions([])
      return
    }
    setRevisionsLoading(true)
    try {
      const res = await fetch(
        `/api/admin/experiences/${encodeURIComponent(experienceId)}/revisions`,
        { cache: 'no-store' }
      )
      const payload = await res.json().catch(() => ({}))
      if (res.ok) {
        setRevisions(Array.isArray(payload.revisions) ? payload.revisions : [])
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setRevisionsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (editorOpen && editorSection === 'revisions' && form.id) {
      Promise.resolve().then(() => {
        loadRevisions(form.id)
      })
    }
  }, [editorOpen, editorSection, form.id, loadRevisions])

  const openNewEditor = (classification = 'past') => {
    setForm(createBlankExperienceForm(classification))
    setRevisions([])
    setEditorSection('core')
    setPreviewExpanded(true)
    setEditorOpen(true)
  }

  const openEditEditor = (exp, initialTab = 'core') => {
    setForm(experienceToForm(exp))
    setRevisions([])
    setEditorSection(initialTab)
    setPreviewExpanded(true)
    setEditorOpen(true)
  }

  const handleSaveExperience = async (overrideStatus = null) => {
    if (!form.title.trim()) {
      notify?.('Role or Milestone Title is required.', 'error')
      setEditorSection('core')
      return
    }

    setSavingForm(true)
    try {
      const isFuture =
        form.classification === 'planned' ||
        form.classification === 'milestone'
      const body = {
        ...form,
        isCurrent: !isFuture && (form.classification === 'current' || form.isCurrent),
        publicationStatus: overrideStatus || form.publicationStatus,
      }

      const isEdit = Boolean(form.id)
      const url = isEdit
        ? `/api/admin/experiences/${encodeURIComponent(form.id)}`
        : '/api/admin/experiences'
      const method = isEdit ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload?.error || 'Could not save experience entry.')
      }

      await onReloadExperiences?.()
      broadcastExperienceUpdate()
      if (payload?.experience) {
        setForm(experienceToForm(payload.experience))
        if (editorSection === 'revisions') {
          loadRevisions(payload.experience.id)
        }
      }
      notify?.(
        isEdit
          ? `Saved "${payload?.experience?.title || form.title}".`
          : `Created "${payload?.experience?.title || form.title}".`,
        'success'
      )
    } catch (err) {
      notify?.(err.message || 'Save failed.', 'error')
    } finally {
      setSavingForm(false)
    }
  }

  const handleStatusAction = async (exp, body, successMsg) => {
    setBusyId(exp.id)
    try {
      const res = await fetch(
        `/api/admin/experiences/${encodeURIComponent(exp.id)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      )
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload?.error || 'Status update failed.')
      }
      await onReloadExperiences?.()
      broadcastExperienceUpdate()
      notify?.(successMsg, 'success')
    } catch (err) {
      notify?.(err.message || 'Status update failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const handleDelete = async (exp, permanent = false) => {
    const confirmed = await confirmDialog({
      kicker: permanent ? 'Permanent Delete' : 'Move to Trash',
      title: permanent
        ? `Permanently delete "${exp.title}"?`
        : `Move "${exp.title}" to Trash?`,
      message: permanent
        ? 'This deletes the experience entry and all of its revision history permanently. This cannot be undone.'
        : 'This removes the entry from your live timeline. You can restore it later from the Trash filter.',
      confirmLabel: permanent ? 'Delete Permanently' : 'Move to Trash',
      cancelLabel: 'Cancel',
      tone: permanent ? 'danger' : 'gold',
    })
    if (!confirmed) return

    setBusyId(exp.id)
    try {
      const res = await fetch(
        `/api/admin/experiences/${encodeURIComponent(exp.id)}${permanent ? '?permanent=true' : ''}`,
        { method: 'DELETE' }
      )
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload?.error || 'Delete failed.')
      }
      if (form.id === exp.id) {
        setEditorOpen(false)
      }
      await onReloadExperiences?.()
      broadcastExperienceUpdate()
      notify?.(
        permanent ? `Permanently deleted "${exp.title}".` : `Moved "${exp.title}" to Trash.`,
        'info'
      )
    } catch (err) {
      notify?.(err.message || 'Delete failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const handleReorder = async (expId, delta) => {
    const idx = activeNonTrashList.findIndex((item) => item.id === expId)
    const target = idx + delta
    if (idx < 0 || target < 0 || target >= activeNonTrashList.length) return

    const reordered = [...activeNonTrashList]
    const [moved] = reordered.splice(idx, 1)
    reordered.splice(target, 0, moved)

    setBusyId(expId)
    try {
      const res = await fetch('/api/admin/experiences/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: reordered.map((item) => item.id) }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload?.error || 'Reorder failed.')
      }
      await onReloadExperiences?.()
      broadcastExperienceUpdate()
    } catch (err) {
      notify?.(err.message || 'Reorder failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const handleMoveLinkedProject = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= form.projects.length) return
    setForm((f) => {
      const next = [...f.projects]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return { ...f, projects: next }
    })
  }

  const handleRestoreRevision = async (rev) => {
    if (!form.id || !rev?.id) return
    const confirmed = await confirmDialog({
      kicker: 'Restore Revision',
      title: `Restore "${form.title}"?`,
      message: `Revert this experience entry to the revision saved on ${new Date(rev.createdAt).toLocaleString()}.`,
      confirmLabel: 'Restore Revision',
      cancelLabel: 'Cancel',
      tone: 'gold',
    })
    if (!confirmed) {
      return
    }
    setRestoringRevId(rev.id)
    try {
      const res = await fetch(
        `/api/admin/experiences/${encodeURIComponent(form.id)}/restore/${encodeURIComponent(rev.id)}`,
        { method: 'POST' }
      )
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload?.error || 'Restore failed.')
      }
      await onReloadExperiences?.()
      broadcastExperienceUpdate()
      if (payload?.experience) {
        setForm(experienceToForm(payload.experience))
      }
      await loadRevisions(form.id)
      notify?.('Revision restored cleanly.', 'success')
    } catch (err) {
      notify?.(err.message || 'Could not restore revision.', 'error')
    } finally {
      setRestoringRevId('')
    }
  }

  const previewExperienceModel = useMemo(() => {
    const projectLookup = new Map(
      (draft.projects || []).map((p) => [p.id, p])
    )
    const enrichedProjects = (form.projects || [])
      .map((rel) => {
        const proj = projectLookup.get(rel.projectId)
        if (!proj) return null
        const liveUrl = proj.liveUrl || proj.url || null
        const resolved = resolveProjectLogo(proj, liveUrl || '')
        return {
          projectId: proj.id,
          roleNote: rel.roleNote || '',
          title: proj.title || proj.id,
          status: proj.status || '',
          isLive: isProjectLive(proj),
          logoSrc: resolved?.src || null,
          logoCandidates: resolved?.candidates || [],
          logoAlt: resolved?.alt || proj.title || '',
          liveUrl,
        }
      })
      .filter(Boolean)

    return {
      ...form,
      id: form.id || 'preview-draft',
      engagementLabel: getEngagementLabel(
        form.engagementType,
        form.rawEngagementLabel
      ),
      projects: enrichedProjects,
    }
  }, [draft.projects, form])

  const isFutureForm =
    form.classification === 'planned' ||
    form.classification === 'milestone'

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Professional Experience Studio</h2>
          <p>
            Manage career roles, freelance engagements, training milestones, pause periods,
            future roadmap goals, and bidirectional links to portfolio projects. Entries save
            directly to Cloudflare D1 with full revision history.
          </p>
        </div>

        <div className="admin-item-actions">
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-gold"
            onClick={() => openNewEditor('past')}
          >
            + New Experience
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => openNewEditor('planned')}
          >
            + Planned Milestone
          </button>
        </div>
      </div>

      {/* Section Header & Visibility (saved with portfolio Publish Live) */}
      <div className="admin-item-card" style={{ marginBottom: 18 }}>
        <div className="admin-item-head">
          <strong>Public Experience Section Header &amp; Settings</strong>
          <span className="admin-item-index">
            Saved via top &ldquo;Publish Live&rdquo; button
          </span>
        </div>

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-field-label">Section Label</label>
            <input
              className="admin-input"
              value={sectionConfig.label || ''}
              onChange={(e) => updateSection({ label: e.target.value })}
            />
          </div>
          <div className="admin-field">
            <label className="admin-field-label">Section Heading</label>
            <input
              className="admin-input"
              value={sectionConfig.heading || ''}
              onChange={(e) => updateSection({ heading: e.target.value })}
            />
          </div>
        </div>

        <div className="admin-field">
          <label className="admin-field-label">Section Intro</label>
          <textarea
            className="admin-textarea"
            value={sectionConfig.intro || ''}
            onChange={(e) => updateSection({ intro: e.target.value })}
          />
        </div>

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-field-label">Roadmap Subsection Heading</label>
            <input
              className="admin-input"
              value={sectionConfig.plannedHeading || ''}
              onChange={(e) => updateSection({ plannedHeading: e.target.value })}
            />
          </div>

          <div className="admin-media-buttons" style={{ alignItems: 'center' }}>
            <label className="admin-switch-row">
              <input
                type="checkbox"
                checked={sectionConfig.visible !== false}
                onChange={(e) => updateSection({ visible: e.target.checked })}
              />
              Show Experience Section
            </label>
            <label className="admin-switch-row">
              <input
                type="checkbox"
                checked={sectionConfig.showPlanned !== false}
                onChange={(e) => updateSection({ showPlanned: e.target.checked })}
              />
              Show Upcoming &amp; Roadmap
            </label>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="admin-item-card" style={{ marginBottom: 18 }}>
        <div className="admin-exp-toolbar">
          <div className="admin-media-buttons">
            {[
              { id: 'all', label: `Active (${counts.total})` },
              { id: 'published', label: `Published (${counts.published})` },
              { id: 'draft', label: `Drafts (${counts.draft})` },
              { id: 'planned', label: `Planned (${counts.planned})` },
              { id: 'archived', label: `Archived (${counts.archived})` },
              { id: 'trash', label: `Trash (${counts.trash})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`admin-btn admin-btn-sm${statusFilter === pill.id ? ' admin-btn-gold' : ''}`}
                onClick={() => setStatusFilter(pill.id)}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="admin-exp-search-row">
            <input
              className="admin-input"
              value={searchQuery}
              placeholder="Search title, org, stack..."
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className="admin-input"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              style={{ maxWidth: 200 }}
            >
              <option value="all">All engagement types</option>
              {EXPERIENCE_ENGAGEMENT_TYPES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Entries List */}
      <div className="admin-stack">
        {filteredExperiences.length === 0 ? (
          <div className="admin-item-card">
            <p className="admin-field-hint">
              No experience entries match the current filter. Click &ldquo;+ New Experience&rdquo;
              above to create one.
            </p>
          </div>
        ) : (
          filteredExperiences.map((exp) => {
            const clsMeta = getClassificationMeta(exp.classification)
            const rangeText = formatExperienceTimelineRange(exp)
            const inTrash = Boolean(exp.deletedAt)
            const activeIndex = activeNonTrashList.findIndex((i) => i.id === exp.id)
            const isBusy = busyId === exp.id

            return (
              <div key={exp.id} className="admin-item-card">
                <div className="admin-exp-row-head">
                  <div className="admin-exp-row-title">
                    <div className="admin-exp-badges">
                      <span
                        className={`admin-exp-status-badge is-${inTrash ? 'trash' : exp.publicationStatus}`}
                      >
                        {inTrash ? 'In Trash' : exp.publicationStatus}
                      </span>
                      <span className="admin-exp-class-badge">
                        {clsMeta.shortLabel}
                      </span>
                      <span className="admin-exp-class-badge">
                        {exp.engagementLabel ||
                          getEngagementLabel(exp.engagementType, exp.rawEngagementLabel)}
                      </span>
                      {!exp.visible && (
                        <span className="admin-exp-status-badge is-hidden">Hidden</span>
                      )}
                    </div>
                    <strong>
                      {exp.title}
                      {exp.organization ? ` — ${exp.organization}` : ''}
                    </strong>
                    <span className="admin-field-hint">
                      {rangeText || 'Dates not set'}
                      {exp.breaks?.length ? ` · ${exp.breaks.length} break(s)` : ''}
                      {exp.projects?.length ? ` · ${exp.projects.length} linked project(s)` : ''}
                    </span>
                  </div>

                  <div className="admin-item-actions">
                    {!inTrash && statusFilter === 'all' && typeFilter === 'all' && !searchQuery && (
                      <>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-icon"
                          disabled={isBusy || activeIndex <= 0}
                          aria-label="Move up"
                          onClick={() => handleReorder(exp.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-icon"
                          disabled={
                            isBusy || activeIndex < 0 || activeIndex >= activeNonTrashList.length - 1
                          }
                          aria-label="Move down"
                          onClick={() => handleReorder(exp.id, 1)}
                        >
                          ↓
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-gold"
                      onClick={() => openEditEditor(exp, 'core')}
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => openEditEditor(exp, 'preview')}
                    >
                      Preview
                    </button>

                    {!inTrash ? (
                      <>
                        {exp.publicationStatus !== 'published' ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-primary"
                            disabled={isBusy}
                            onClick={() =>
                              handleStatusAction(
                                exp,
                                { publicationStatus: 'published', visible: true },
                                `Published "${exp.title}".`
                              )
                            }
                          >
                            Publish
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={isBusy}
                            onClick={() =>
                              handleStatusAction(
                                exp,
                                { publicationStatus: 'draft' },
                                `Moved "${exp.title}" to Drafts.`
                              )
                            }
                          >
                            Unpublish
                          </button>
                        )}

                        {exp.publicationStatus !== 'archived' && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={isBusy}
                            onClick={() =>
                              handleStatusAction(
                                exp,
                                { publicationStatus: 'archived' },
                                `Archived "${exp.title}".`
                              )
                            }
                          >
                            Archive
                          </button>
                        )}

                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          disabled={isBusy}
                          onClick={() => handleDelete(exp, false)}
                        >
                          Trash
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-primary"
                          disabled={isBusy}
                          onClick={() =>
                            handleStatusAction(
                              exp,
                              { restoreFromTrash: true },
                              `Restored "${exp.title}" as draft.`
                            )
                          }
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          disabled={isBusy}
                          onClick={() => handleDelete(exp, true)}
                        >
                          Delete Forever
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {exp.shortDescription && (
                  <p className="admin-field-hint" style={{ marginTop: 8 }}>
                    {exp.shortDescription}
                  </p>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Studio Editor Workspace */}
      {editorOpen && (
        <div
          className="admin-exp-editor-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Experience Editor"
        >
          <div ref={editorDialogRef} className="admin-exp-editor-shell" tabIndex={-1}>
            <div className="admin-exp-editor-header">
              <div>
                <span className="admin-exp-editor-kicker">
                  {form.id ? 'EDITING EXPERIENCE' : 'NEW EXPERIENCE ENTRY'}
                </span>
                <h3>{form.title.trim() || 'Untitled Experience'}</h3>
              </div>

              <div className="admin-item-actions">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => setEditorOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-gold"
                  disabled={savingForm}
                  onClick={() => handleSaveExperience()}
                >
                  {savingForm ? 'Saving...' : 'Save Changes'}
                </button>
                {form.publicationStatus !== 'published' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-primary"
                    disabled={savingForm}
                    onClick={() => handleSaveExperience('published')}
                  >
                    Save &amp; Publish
                  </button>
                )}
              </div>
            </div>

            <div className="admin-exp-editor-tabs" role="tablist">
              {[
                { id: 'core', label: '1. Core Info' },
                { id: 'dates', label: '2. Dates & Breaks' },
                { id: 'content', label: '3. Content & Skills' },
                { id: 'relations', label: '4. Projects & Media' },
                { id: 'preview', label: '5. Live Preview' },
                ...(form.id ? [{ id: 'revisions', label: '6. Revision History' }] : []),
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={editorSection === tab.id}
                  className={`admin-btn admin-btn-sm${editorSection === tab.id ? ' admin-btn-gold' : ''}`}
                  onClick={() => setEditorSection(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="admin-exp-editor-body">
              {editorSection === 'core' && (
                <div className="admin-stack">
                  <div className="admin-grid-2">
                    <div className="admin-field">
                      <label className="admin-field-label">Role / Milestone Title *</label>
                      <input
                        className="admin-input"
                        value={form.title}
                        placeholder="e.g. Founder & Principal Software Engineer"
                        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                      />
                    </div>
                    <div className="admin-field">
                      <label className="admin-field-label">Organization / Company</label>
                      <input
                        className="admin-input"
                        value={form.organization}
                        placeholder="e.g. chomkaTECH™"
                        onChange={(e) =>
                          setForm((f) => ({ ...f, organization: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  <div className="admin-grid-3">
                    <div className="admin-field">
                      <label className="admin-field-label">Timeline Classification</label>
                      <select
                        className="admin-input"
                        value={form.classification}
                        onChange={(e) => {
                          const nextCls = e.target.value
                          setForm((f) => ({
                            ...f,
                            classification: nextCls,
                            isCurrent: nextCls === 'current',
                          }))
                        }}
                      >
                        {EXPERIENCE_CLASSIFICATIONS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field">
                      <label className="admin-field-label">Engagement Type</label>
                      <select
                        className="admin-input"
                        value={form.engagementType}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, engagementType: e.target.value }))
                        }
                      >
                        {EXPERIENCE_ENGAGEMENT_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field">
                      <label className="admin-field-label">Custom Type Label (Optional)</label>
                      <input
                        className="admin-input"
                        value={form.rawEngagementLabel}
                        placeholder="Overrides engagement label when set"
                        onChange={(e) =>
                          setForm((f) => ({ ...f, rawEngagementLabel: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  <div className="admin-grid-3">
                    <div className="admin-field">
                      <label className="admin-field-label">Work Mode</label>
                      <select
                        className="admin-input"
                        value={form.workMode}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, workMode: e.target.value }))
                        }
                      >
                        {EXPERIENCE_WORK_MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field">
                      <label className="admin-field-label">Location</label>
                      <input
                        className="admin-input"
                        value={form.location}
                        placeholder="e.g. Abuja, Nigeria"
                        onChange={(e) =>
                          setForm((f) => ({ ...f, location: e.target.value }))
                        }
                      />
                    </div>

                    <div className="admin-field">
                      <label className="admin-field-label">Publication Status</label>
                      <select
                        className="admin-input"
                        value={form.publicationStatus}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, publicationStatus: e.target.value }))
                        }
                      >
                        {EXPERIENCE_PUBLICATION_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="admin-grid-2">
                    <div className="admin-field">
                      <label className="admin-field-label">Organization Website URL</label>
                      <input
                        className="admin-input"
                        value={form.organizationUrl}
                        placeholder="https://..."
                        onChange={(e) =>
                          setForm((f) => ({ ...f, organizationUrl: e.target.value }))
                        }
                      />
                    </div>

                    <MediaField
                      label="Organization Logo (Optional)"
                      value={form.organizationLogoUrl}
                      allowClear
                      placeholder="/assets/... or /media/... or https://..."
                      onChange={(src) =>
                        setForm((f) => ({ ...f, organizationLogoUrl: src }))
                      }
                      uploadedMedia={uploadedMedia}
                      onMediaUploaded={onMediaUploaded}
                      onNotify={notify}
                    />
                  </div>

                  <div className="admin-media-buttons">
                    <label className="admin-switch-row">
                      <input
                        type="checkbox"
                        checked={form.visible !== false}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, visible: e.target.checked }))
                        }
                      />
                      Visible on public timeline (when Published)
                    </label>

                    <label className="admin-switch-row">
                      <input
                        type="checkbox"
                        checked={Boolean(form.featured)}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, featured: e.target.checked }))
                        }
                      />
                      Highlight as ★ Key Role
                    </label>
                  </div>
                </div>
              )}

              {editorSection === 'dates' && (
                <div className="admin-stack">
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>
                        {isFutureForm ? 'Future & Roadmap Schedule' : 'Confirmed Period Dates'}
                      </strong>
                      <span className="admin-item-index">
                        Accepted formats: YYYY, YYYY-MM, or YYYY-MM-DD (never fabricated)
                      </span>
                    </div>

                    {!isFutureForm ? (
                      <>
                        <div className="admin-grid-3">
                          <div className="admin-field">
                            <label className="admin-field-label">Start Date</label>
                            <input
                              className="admin-input"
                              value={form.startDate}
                              placeholder="e.g. 2023-06"
                              onChange={(e) =>
                                setForm((f) => ({ ...f, startDate: e.target.value }))
                              }
                            />
                          </div>
                          <div className="admin-field">
                            <label className="admin-field-label">End Date</label>
                            <input
                              className="admin-input"
                              value={form.isCurrent ? '' : form.endDate}
                              disabled={form.isCurrent}
                              placeholder={form.isCurrent ? 'Ongoing' : 'e.g. 2025-11'}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, endDate: e.target.value }))
                              }
                            />
                          </div>
                          <div className="admin-field">
                            <label className="admin-field-label">
                              Custom Date Label (Optional)
                            </label>
                            <input
                              className="admin-input"
                              value={form.dateDisplayOverride}
                              placeholder="e.g. Summer 2024 Cohort"
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  dateDisplayOverride: e.target.value,
                                }))
                              }
                            />
                          </div>
                        </div>

                        <label className="admin-switch-row" style={{ marginTop: 10 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(form.isCurrent)}
                            onChange={(e) => {
                              const checked = e.target.checked
                              setForm((f) => ({
                                ...f,
                                isCurrent: checked,
                                classification: checked ? 'current' : 'past',
                                endDate: checked ? '' : f.endDate,
                              }))
                            }}
                          />
                          Currently ongoing (displays &ldquo;Present&rdquo;)
                        </label>
                      </>
                    ) : (
                      <div className="admin-grid-2">
                        <div className="admin-field">
                          <label className="admin-field-label">Expected Start Date</label>
                          <input
                            className="admin-input"
                            value={form.expectedStartDate}
                            placeholder="e.g. 2026-09 or 2027"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                expectedStartDate: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="admin-field">
                          <label className="admin-field-label">Target Completion Date</label>
                          <input
                            className="admin-input"
                            value={form.targetDate}
                            placeholder="e.g. 2027-06"
                            onChange={(e) =>
                              setForm((f) => ({ ...f, targetDate: e.target.value }))
                            }
                          />
                        </div>
                        <div className="admin-field">
                          <label className="admin-field-label">Planned Status Label</label>
                          <input
                            className="admin-input"
                            value={form.plannedStatusLabel}
                            placeholder="e.g. Target Q3 · Scheduled"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                plannedStatusLabel: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="admin-field">
                          <label className="admin-field-label">
                            Custom Date Label (Optional)
                          </label>
                          <input
                            className="admin-input"
                            value={form.dateDisplayOverride}
                            placeholder="e.g. Planned 2026"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                dateDisplayOverride: e.target.value,
                              }))
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Break Periods Manager */}
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>Documented Break / Pause Periods ({form.breaks.length})</strong>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-gold"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            breaks: [
                              ...f.breaks,
                              {
                                id: makeTempId('brk'),
                                label: 'Sabbatical / Pause',
                                explanation: '',
                                startDate: '',
                                endDate: '',
                                visible: true,
                              },
                            ],
                          }))
                        }
                      >
                        + Add Break Period
                      </button>
                    </div>
                    <p className="admin-field-hint">
                      Attach multiple distinct pauses or transitions within this single engagement
                      without splitting the role into separate cards.
                    </p>

                    {form.breaks.map((brk, idx) => (
                      <div key={brk.id || idx} className="admin-exp-subcard">
                        <div className="admin-item-head">
                          <strong>Break #{idx + 1}</strong>
                          <div className="admin-item-actions">
                            <label className="admin-switch-row">
                              <input
                                type="checkbox"
                                checked={brk.visible !== false}
                                onChange={(e) =>
                                  setForm((f) => ({
                                    ...f,
                                    breaks: f.breaks.map((b, i) =>
                                      i === idx ? { ...b, visible: e.target.checked } : b
                                    ),
                                  }))
                                }
                              />
                              Visible
                            </label>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-danger"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  breaks: f.breaks.filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              Remove
                            </button>
                          </div>
                        </div>

                        <div className="admin-grid-3">
                          <div className="admin-field">
                            <label className="admin-field-label">Break Label *</label>
                            <input
                              className="admin-input"
                              value={brk.label}
                              placeholder="e.g. Academic Study Break"
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  breaks: f.breaks.map((b, i) =>
                                    i === idx ? { ...b, label: e.target.value } : b
                                  ),
                                }))
                              }
                            />
                          </div>
                          <div className="admin-field">
                            <label className="admin-field-label">Start Date</label>
                            <input
                              className="admin-input"
                              value={brk.startDate}
                              placeholder="YYYY-MM"
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  breaks: f.breaks.map((b, i) =>
                                    i === idx ? { ...b, startDate: e.target.value } : b
                                  ),
                                }))
                              }
                            />
                          </div>
                          <div className="admin-field">
                            <label className="admin-field-label">End Date</label>
                            <input
                              className="admin-input"
                              value={brk.endDate}
                              placeholder="YYYY-MM (or blank)"
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  breaks: f.breaks.map((b, i) =>
                                    i === idx ? { ...b, endDate: e.target.value } : b
                                  ),
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div className="admin-field">
                          <label className="admin-field-label">Explanation</label>
                          <textarea
                            className="admin-textarea"
                            value={brk.explanation}
                            placeholder="Optional factual note explaining this pause..."
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                breaks: f.breaks.map((b, i) =>
                                  i === idx ? { ...b, explanation: e.target.value } : b
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {editorSection === 'content' && (
                <div className="admin-stack">
                  <div className="admin-field">
                    <label className="admin-field-label">
                      Compact Timeline Summary (supports **bold**)
                    </label>
                    <textarea
                      className="admin-textarea"
                      value={form.shortDescription}
                      placeholder="Concise summary shown on the collapsed timeline card..."
                      onChange={(e) =>
                        setForm((f) => ({ ...f, shortDescription: e.target.value }))
                      }
                    />
                  </div>

                  <div className="admin-field">
                    <label className="admin-field-label">
                      Detailed Overview (shown when visitor clicks View details)
                    </label>
                    <textarea
                      className="admin-textarea"
                      style={{ minHeight: 110 }}
                      value={form.detailedDescription}
                      placeholder="Deeper architectural context, scope, and responsibilities..."
                      onChange={(e) =>
                        setForm((f) => ({ ...f, detailedDescription: e.target.value }))
                      }
                    />
                  </div>

                  <StringListEditor
                    label="Key Responsibilities"
                    items={form.responsibilities}
                    placeholder="Add responsibility bullet..."
                    onChange={(responsibilities) =>
                      setForm((f) => ({ ...f, responsibilities }))
                    }
                  />

                  <StringListEditor
                    label="Highlights & Outcomes"
                    items={form.achievements}
                    placeholder="Add concrete outcome or milestone..."
                    onChange={(achievements) =>
                      setForm((f) => ({ ...f, achievements }))
                    }
                  />

                  <SkillsTagsInput
                    tags={form.skills}
                    onChange={(skills) => setForm((f) => ({ ...f, skills }))}
                  />
                </div>
              )}

              {editorSection === 'relations' && (
                <div className="admin-stack">
                  {/* Bidirectional Project Relationships */}
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <div>
                        <strong>Linked Portfolio Projects ({form.projects.length})</strong>
                        <span className="admin-item-index" style={{ display: 'block', marginTop: 3 }}>
                          Arrangeable order — move projects up/down to configure the exact order viewed on the timeline.
                        </span>
                      </div>
                    </div>

                    {(draft.projects || []).length === 0 ? (
                      <p className="admin-field-hint">
                        No projects found in draft. Add projects under the Projects tab first.
                      </p>
                    ) : (
                      <div className="admin-stack" style={{ gap: 14 }}>
                        {form.projects.length > 0 && (
                          <div className="admin-stack" style={{ gap: 8 }}>
                            <span className="admin-field-hint" style={{ fontWeight: 600, color: '#f6e3b3' }}>
                              Arranged Project Order (Viewed Top-to-Bottom):
                            </span>
                            {form.projects.map((rel, idx) => {
                              const proj = (draft.projects || []).find((p) => p.id === rel.projectId)
                              return (
                                <div key={rel.projectId} className="admin-exp-project-reorder-card">
                                  <div className="admin-exp-project-order-controls">
                                    <span className="admin-item-index" style={{ minWidth: 26, textAlign: 'center' }}>
                                      #{idx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      className="admin-btn admin-btn-sm"
                                      disabled={idx === 0}
                                      onClick={() => handleMoveLinkedProject(idx, -1)}
                                      title="Move earlier in view order"
                                    >
                                      ↑
                                    </button>
                                    <button
                                      type="button"
                                      className="admin-btn admin-btn-sm"
                                      disabled={idx === form.projects.length - 1}
                                      onClick={() => handleMoveLinkedProject(idx, 1)}
                                      title="Move later in view order"
                                    >
                                      ↓
                                    </button>
                                  </div>

                                  <div className="admin-exp-project-info" style={{ minWidth: 160 }}>
                                    <strong>{proj?.title || rel.projectId}</strong>
                                    {proj?.status && (
                                      <span className="admin-field-hint" style={{ marginLeft: 6 }}>
                                        ({proj.status})
                                      </span>
                                    )}
                                  </div>

                                  <input
                                    className="admin-input"
                                    style={{ flex: 1, minWidth: 200 }}
                                    value={rel.roleNote || ''}
                                    placeholder="Role on project (e.g. Lead Engineer & Architect)"
                                    onChange={(e) =>
                                      setForm((f) => ({
                                        ...f,
                                        projects: f.projects.map((p, pIdx) =>
                                          pIdx === idx
                                            ? { ...p, roleNote: e.target.value }
                                            : p
                                        ),
                                      }))
                                    }
                                  />

                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-sm admin-btn-danger"
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        projects: f.projects.filter((_, pIdx) => pIdx !== idx),
                                      }))
                                    }
                                    title="Unlink project from this experience"
                                  >
                                    ✕ Unlink
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {(() => {
                          const linkedSet = new Set(form.projects.map((p) => p.projectId))
                          const available = (draft.projects || []).filter((p) => !linkedSet.has(p.id))
                          if (available.length === 0) {
                            return (
                              <p className="admin-field-hint">
                                All {draft.projects.length} portfolio projects are currently linked. Use the ↑ and ↓ arrows above to arrange their order.
                              </p>
                            )
                          }
                          return (
                            <div className="admin-stack" style={{ gap: 8, marginTop: 4, paddingTop: 10, borderTop: '1px solid rgba(163,163,163,0.12)' }}>
                              <span className="admin-field-hint">
                                Add more projects to this experience:
                              </span>
                              <div className="admin-media-buttons" style={{ gap: 6 }}>
                                {available.map((proj) => (
                                  <button
                                    key={proj.id}
                                    type="button"
                                    className="admin-btn admin-btn-sm"
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        projects: [
                                          ...f.projects,
                                          { projectId: proj.id, roleNote: '' },
                                        ],
                                      }))
                                    }
                                  >
                                    + Link {proj.title} ({proj.status})
                                  </button>
                                ))}
                              </div>
                            </div>
                          )
                        })()}
                      </div>
                    )}
                  </div>

                  {/* Supporting Media */}
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>Supporting Media ({form.media.length})</strong>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-gold"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            media: [
                              ...f.media,
                              {
                                id: makeTempId('expmedia'),
                                type: 'image',
                                src: '',
                                caption: '',
                              },
                            ],
                          }))
                        }
                      >
                        + Add Media
                      </button>
                    </div>

                    {form.media.map((item, idx) => (
                      <div key={item.id || idx} className="admin-exp-subcard">
                        <div className="admin-item-head">
                          <strong>Attachment #{idx + 1}</strong>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                media: f.media.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            Remove
                          </button>
                        </div>

                        <div className="admin-grid-2">
                          <div className="admin-field">
                            <label className="admin-field-label">Type</label>
                            <select
                              className="admin-input"
                              value={item.type || 'image'}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  media: f.media.map((m, i) =>
                                    i === idx ? { ...m, type: e.target.value } : m
                                  ),
                                }))
                              }
                            >
                              <option value="image">Image</option>
                              <option value="pdf">PDF Document</option>
                            </select>
                          </div>
                          <div className="admin-field">
                            <label className="admin-field-label">Caption / Label</label>
                            <input
                              className="admin-input"
                              value={item.caption || ''}
                              placeholder="e.g. Training Certificate or Architecture Diagram"
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  media: f.media.map((m, i) =>
                                    i === idx ? { ...m, caption: e.target.value } : m
                                  ),
                                }))
                              }
                            />
                          </div>
                        </div>

                        <MediaField
                          label="Media Source"
                          value={item.src || ''}
                          allowClear
                          placeholder="/media/... or /assets/... or https://..."
                          onChange={(src) =>
                            setForm((f) => ({
                              ...f,
                              media: f.media.map((m, i) =>
                                i === idx ? { ...m, src } : m
                              ),
                            }))
                          }
                          uploadedMedia={uploadedMedia}
                          onMediaUploaded={onMediaUploaded}
                          onNotify={notify}
                        />
                      </div>
                    ))}
                  </div>

                  {/* External Reference Links */}
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>Reference Links ({form.links.length})</strong>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-gold"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            links: [
                              ...f.links,
                              { id: makeTempId('explink'), label: '', url: '' },
                            ],
                          }))
                        }
                      >
                        + Add Reference Link
                      </button>
                    </div>

                    {form.links.map((link, idx) => (
                      <div key={link.id || idx} className="admin-exp-subcard">
                        <div className="admin-grid-3">
                          <input
                            className="admin-input"
                            value={link.label}
                            placeholder="Label (e.g. Press Release)"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                links: f.links.map((l, i) =>
                                  i === idx ? { ...l, label: e.target.value } : l
                                ),
                              }))
                            }
                          />
                          <input
                            className="admin-input"
                            value={link.url}
                            placeholder="https://..."
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                links: f.links.map((l, i) =>
                                  i === idx ? { ...l, url: e.target.value } : l
                                ),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                links: f.links.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            Remove Link
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {editorSection === 'preview' && (
                <div className="admin-stack">
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>Live Public Timeline Preview</strong>
                      <div className="admin-media-buttons">
                        <button
                          type="button"
                          className={`admin-btn admin-btn-sm${!previewExpanded ? ' admin-btn-gold' : ''}`}
                          onClick={() => setPreviewExpanded(false)}
                        >
                          Compact State
                        </button>
                        <button
                          type="button"
                          className={`admin-btn admin-btn-sm${previewExpanded ? ' admin-btn-gold' : ''}`}
                          onClick={() => setPreviewExpanded(true)}
                        >
                          Expanded State
                        </button>
                      </div>
                    </div>
                    <p className="admin-field-hint">
                      Rendered directly using the live public{' '}
                      <code>ExperienceTimelineItem</code> component.
                    </p>
                  </div>

                  <div className="admin-exp-preview-surface">
                    <ExperienceTimelineItem
                      experience={previewExperienceModel}
                      isExpanded={previewExpanded}
                      onToggle={() => setPreviewExpanded((prev) => !prev)}
                      isPreviewMode={true}
                    />
                  </div>
                </div>
              )}

              {editorSection === 'revisions' && form.id && (
                <div className="admin-stack">
                  <div className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>Revision History</strong>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() => loadRevisions(form.id)}
                      >
                        Refresh
                      </button>
                    </div>

                    {revisionsLoading ? (
                      <p className="admin-field-hint">Loading revision snapshots...</p>
                    ) : revisions.length === 0 ? (
                      <p className="admin-field-hint">No revision snapshots recorded yet.</p>
                    ) : (
                      <div className="admin-stack" style={{ gap: 10 }}>
                        {revisions.map((rev) => (
                          <div key={rev.id} className="admin-exp-subcard">
                            <div className="admin-item-head">
                              <div>
                                <strong>{rev.changeSummary || 'Saved snapshot'}</strong>
                                <div className="admin-field-hint">
                                  {new Date(rev.createdAt).toLocaleString()} · Status:{' '}
                                  {rev.snapshot?.publicationStatus || 'draft'}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-gold"
                                disabled={restoringRevId === rev.id}
                                onClick={() => handleRestoreRevision(rev)}
                              >
                                {restoringRevId === rev.id
                                  ? 'Restoring...'
                                  : 'Restore Revision'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
