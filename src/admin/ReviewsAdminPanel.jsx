import { useEffect, useMemo, useState } from 'react'
import { useConfirmDialog } from '../components/confirmDialogContext.js'
import {
  readAdminPanelState,
  writeAdminPanelState,
} from './adminLocationState.js'
import {
  MAX_INVITE_EMAIL_LENGTH,
  MAX_INVITE_MESSAGE_LENGTH,
  MAX_INVITE_PHONE_LENGTH,
  MAX_INVITE_RECIPIENT_NAME_LENGTH,
  MAX_INVITE_SERVICE_LENGTH,
  MAX_REVIEWER_ROLE_LENGTH,
  REVIEW_RELATIONSHIPS,
  buildInviteUrl,
  composeReviewInviteMessage,
  formatMailtoUrl,
  formatReviewDate,
  formatSmsUrl,
  formatWhatsappUrl,
} from '../data/reviewsMeta.js'

function broadcastReviewsUpdated() {
  if (typeof BroadcastChannel === 'undefined') return
  const ch = new BroadcastChannel('sji-portfolio-updates')
  ch.postMessage({ type: 'reviews-updated' })
  ch.close()
}

export function ReviewsAdminPanel({
  draft,
  setDraft,
  reviewsState,
  onReloadReviews,
  notify,
}) {
  const [statusFilter, setStatusFilter] = useState(
    () => readAdminPanelState('reviews', { statusFilter: 'all' }).statusFilter || 'all'
  )
  useEffect(() => {
    writeAdminPanelState('reviews', { statusFilter })
  }, [statusFilter])
  const [busyId, setBusyId] = useState('')
  const [settingsBusy, setSettingsBusy] = useState(false)
  const [inviteLabel, setInviteLabel] = useState('Verified Client')
  const [inviteTarget, setInviteTarget] = useState('')
  const [inviteMaxUses, setInviteMaxUses] = useState(1)
  const [recipientName, setRecipientName] = useState('')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [recipientRole, setRecipientRole] = useState('')
  const [serviceOffered, setServiceOffered] = useState('')
  const [inviteRelationship, setInviteRelationship] = useState('Client')
  const [autoSendEmail, setAutoSendEmail] = useState(true)
  const [customInviteMessage, setCustomInviteMessage] = useState('')
  const { confirmDialog } = useConfirmDialog()
  const [hasCustomMessageEdit, setHasCustomMessageEdit] = useState(false)
  const [activeInviteDispatch, setActiveInviteDispatch] = useState(null)
  const [dispatchMessageDraft, setDispatchMessageDraft] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [replyDrafts, setReplyDrafts] = useState({})
  const [openReplyId, setOpenReplyId] = useState('')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://sji.sjip.workers.dev'

  const reviews = reviewsState?.reviews || []
  const counts = reviewsState?.counts || {
    total: 0,
    approved: 0,
    pending: 0,
    hidden: 0,
  }
  const summary = reviewsState?.summary || { averageRating: 0, totalCount: 0 }
  const settings = reviewsState?.settings || {
    moderationMode: 'auto',
    publicSubmissionsEnabled: true,
  }
  const invites = reviewsState?.invites || []
  const emailConfigured = Boolean(reviewsState?.emailConfigured)

  const rawProjects = draft?.projects
  const projectsList = useMemo(
    () => (Array.isArray(rawProjects) ? rawProjects : []),
    [rawProjects]
  )

  const selectedProject = useMemo(
    () => projectsList.find((p) => p.id === inviteTarget) || null,
    [projectsList, inviteTarget]
  )

  const autoComposedPreview = useMemo(() => {
    const targetType =
      inviteTarget === 'overall'
        ? 'overall'
        : inviteTarget
          ? 'project'
          : ''
    const previewUrl = buildInviteUrl(origin, 'INVITE-LINK', inviteTarget)
    return composeReviewInviteMessage({
      recipientName,
      serviceOffered,
      projectTitle: selectedProject?.title || '',
      targetType,
      inviteUrl: previewUrl,
      relationship: inviteRelationship,
    })
  }, [
    inviteTarget,
    origin,
    recipientName,
    serviceOffered,
    selectedProject?.title,
    inviteRelationship,
  ])

  const effectiveDraftMessage = hasCustomMessageEdit
    ? customInviteMessage
    : autoComposedPreview.emailBody

  const reviewsSection = draft.reviewsSection || {
    visible: true,
    label: '07 — REVIEWS',
    heading: 'Words from collaborators.',
    intro: '',
    showProjectBadges: true,
  }

  const updateSection = (patch) => {
    setDraft((d) => ({
      ...d,
      reviewsSection: {
        ...d.reviewsSection,
        ...patch,
      },
    }))
  }

  const filteredReviews = reviews.filter((item) => {
    if (statusFilter === 'all') return true
    if (statusFilter === 'verified') return Boolean(item.verified)
    return item.status === statusFilter
  })

  const handleSavePolicy = async (nextSettings) => {
    setSettingsBusy(true)
    try {
      const res = await fetch('/api/admin/reviews/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSettings),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload.error || 'Could not update review settings.')
      }
      await onReloadReviews()
      broadcastReviewsUpdated()
      notify('Updated live review policy.', 'success')
    } catch (error) {
      notify(error.message || 'Settings update failed.', 'error')
    } finally {
      setSettingsBusy(false)
    }
  }

  const handleCreateInvite = async (event) => {
    event.preventDefault()
    setInviteBusy(true)
    try {
      const targetType =
        inviteTarget === 'overall'
          ? 'overall'
          : inviteTarget
            ? 'project'
            : ''
      const res = await fetch('/api/admin/reviews/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: inviteLabel.trim() || 'Verified Collaborator',
          targetType,
          targetId: inviteTarget,
          maxUses: Number(inviteMaxUses),
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim(),
          recipientPhone: recipientPhone.trim(),
          recipientRole: recipientRole.trim(),
          serviceOffered: serviceOffered.trim(),
          relationship: inviteRelationship.trim(),
          composedMessage: hasCustomMessageEdit ? customInviteMessage.trim() : '',
          sendEmail: Boolean(emailConfigured && autoSendEmail && recipientEmail.trim()),
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload.error || 'Could not create invite link.')
      }
      await onReloadReviews()

      if (payload?.invite) {
        const inv = payload.invite
        const invUrl = buildInviteUrl(origin, inv.code, inv.targetId)
        const invProject = projectsList.find((p) => p.id === inv.targetId)
        const generated = composeReviewInviteMessage({
          recipientName: inv.recipientName,
          serviceOffered: inv.serviceOffered,
          projectTitle: invProject?.title || '',
          targetType: inv.targetType,
          inviteUrl: invUrl,
          relationship: inv.relationship,
        })
        const readyText = inv.composedMessage || generated.emailBody
        setActiveInviteDispatch({
          invite: inv,
          subject: payload?.composed?.subject || generated.subject,
          shortMessage: payload?.composed?.shortMessage || generated.shortMessage,
          inviteUrl: invUrl,
        })
        setDispatchMessageDraft(readyText)

        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard.writeText(readyText).catch(() => {})
        }

        if (payload.emailSent) {
          notify(
            `Invite created & email sent to ${inv.recipientEmail}!`,
            'success'
          )
        } else {
          notify(
            'Verified invite & message composed (copied to clipboard).',
            'success'
          )
        }
      } else {
        notify('Verified invite link created.', 'success')
      }

      setRecipientName('')
      setRecipientEmail('')
      setRecipientPhone('')
      setRecipientRole('')
      setServiceOffered('')
      setCustomInviteMessage('')
      setHasCustomMessageEdit(false)
    } catch (error) {
      notify(error.message || 'Could not generate invite.', 'error')
    } finally {
      setInviteBusy(false)
    }
  }

  const markInviteSentVia = async (invite, sentVia, messageOverride = null) => {
    try {
      const res = await fetch(
        `/api/admin/reviews/invites/${encodeURIComponent(invite.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sentVia,
            markSent: true,
            ...(typeof messageOverride === 'string'
              ? { composedMessage: messageOverride }
              : {}),
          }),
        }
      )
      if (res.ok) {
        await onReloadReviews()
      }
    } catch {
      // non-blocking status log
    }
  }

  const openInviteInDispatcher = (inv) => {
    const invUrl = buildInviteUrl(origin, inv.code, inv.targetId)
    const invProject = projectsList.find((p) => p.id === inv.targetId)
    const generated = composeReviewInviteMessage({
      recipientName: inv.recipientName,
      serviceOffered: inv.serviceOffered,
      projectTitle: invProject?.title || '',
      targetType: inv.targetType,
      inviteUrl: invUrl,
      relationship: inv.relationship,
    })
    setActiveInviteDispatch({
      invite: inv,
      subject: generated.subject,
      shortMessage: generated.shortMessage,
      inviteUrl: invUrl,
    })
    setDispatchMessageDraft(inv.composedMessage || generated.emailBody)
  }

  const handleSendInviteEmailDirect = async (invite, messageText, subjectText) => {
    if (!invite?.recipientEmail) {
      notify('Add a recipient email address first.', 'error')
      return
    }
    setBusyId(invite.id)
    try {
      const res = await fetch(
        `/api/admin/reviews/invites/${encodeURIComponent(invite.id)}/send-email`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipientEmail: invite.recipientEmail,
            subject: subjectText,
            message: messageText,
          }),
        }
      )
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload.error || 'Could not send email.')
      }
      await onReloadReviews()
      if (payload?.invite) {
        setActiveInviteDispatch((prev) =>
          prev && prev.invite?.id === invite.id
            ? { ...prev, invite: payload.invite }
            : prev
        )
      }
      notify(`Email sent to ${invite.recipientEmail}.`, 'success')
    } catch (error) {
      notify(error.message || 'Email delivery failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const copyInviteMessage = async (invite, text) => {
    try {
      await navigator.clipboard.writeText(text)
      notify('Copied invite message & link to clipboard.', 'success')
      await markInviteSentVia(invite, 'copied', text)
    } catch {
      notify(text, 'info')
    }
  }

  const handleDeleteInvite = async (invite) => {
    const confirmed = await confirmDialog({
      kicker: 'Revoke Invite',
      title: `Revoke invite code "${invite.code}"?`,
      message:
        'Recipients using this link will no longer be able to submit a verified review.',
      confirmLabel: 'Revoke Invite',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!confirmed) return
    setBusyId(invite.id)
    try {
      const res = await fetch(
        `/api/admin/reviews/invites/${encodeURIComponent(invite.id)}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Could not revoke invite.')
      await onReloadReviews()
      notify(`Revoked invite "${invite.code}".`, 'info')
    } catch (error) {
      notify(error.message || 'Delete failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const handlePatchReview = async (reviewId, patch, successMsg) => {
    setBusyId(reviewId)
    try {
      const res = await fetch(
        `/api/admin/reviews/${encodeURIComponent(reviewId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      )
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(payload.error || 'Could not update review.')
      }
      await onReloadReviews()
      broadcastReviewsUpdated()
      notify(successMsg || 'Review updated.', 'success')
    } catch (error) {
      notify(error.message || 'Update failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const handleDeleteReview = async (review) => {
    const confirmed = await confirmDialog({
      kicker: 'Delete Review',
      title: `Delete review by "${review.reviewerName}"?`,
      message:
        'This permanently removes the review from your portfolio and database. This cannot be undone.',
      confirmLabel: 'Delete Permanently',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!confirmed) {
      return
    }
    setBusyId(review.id)
    try {
      const res = await fetch(
        `/api/admin/reviews/${encodeURIComponent(review.id)}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Delete failed.')
      await onReloadReviews()
      broadcastReviewsUpdated()
      notify(`Deleted review by ${review.reviewerName}.`, 'info')
    } catch (error) {
      notify(error.message || 'Could not delete review.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const copyInviteUrl = async (invite) => {
    const shareUrl = `${window.location.origin}/?invite=${invite.code}#reviews`
    try {
      await navigator.clipboard.writeText(shareUrl)
      notify('Copied collaborator invite link.', 'success')
    } catch {
      notify(shareUrl, 'info')
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Reviews, Ratings &amp; Collaborator Invites</h2>
          <p>
            Manage section layout, moderate public reviews, generate verified
            one-click invite links (no login required), and reply as Samuel
            John-Ibro.
          </p>
        </div>

        <label className="admin-switch-row">
          <input
            type="checkbox"
            checked={reviewsSection.visible !== false}
            onChange={(e) => updateSection({ visible: e.target.checked })}
          />
          Section Visible
        </label>
      </div>

      <div className="admin-stack">
        <div className="admin-item-card">
          <div className="admin-item-head">
            <strong>Section Presentation (Click Publish Live to save)</strong>
            <span className="admin-item-index">
              Live Avg: {summary.totalCount > 0 ? `${summary.averageRating.toFixed(1)} ★` : '—'} ({counts.approved} published)
            </span>
          </div>

          <div className="admin-grid-2">
            <div className="admin-field">
              <label className="admin-field-label">Section Label</label>
              <input
                className="admin-input"
                value={reviewsSection.label}
                onChange={(e) => updateSection({ label: e.target.value })}
              />
            </div>

            <div className="admin-field">
              <label className="admin-field-label">Section Heading</label>
              <input
                className="admin-input"
                value={reviewsSection.heading}
                onChange={(e) => updateSection({ heading: e.target.value })}
              />
            </div>
          </div>

          <div className="admin-field">
            <label className="admin-field-label">Section Intro</label>
            <textarea
              className="admin-textarea"
              value={reviewsSection.intro}
              onChange={(e) => updateSection({ intro: e.target.value })}
            />
          </div>

          <label className="admin-switch-row">
            <input
              type="checkbox"
              checked={reviewsSection.showProjectBadges !== false}
              onChange={(e) =>
                updateSection({ showProjectBadges: e.target.checked })
              }
            />
            Show star rating &amp; quick review buttons on Project cards
          </label>
        </div>

        <div className="admin-item-card">
          <div className="admin-item-head">
            <strong>Live Moderation &amp; Anti-Spam Policy (Instant D1)</strong>
          </div>

          <div className="admin-grid-2">
            <div className="admin-field">
              <span className="admin-field-label">Public Review Mode</span>
              <div className="admin-media-buttons">
                <button
                  type="button"
                  disabled={settingsBusy}
                  className={`admin-btn admin-btn-sm${settings.moderationMode === 'auto' ? ' admin-btn-gold' : ''}`}
                  onClick={() =>
                    handleSavePolicy({
                      ...settings,
                      moderationMode: 'auto',
                    })
                  }
                >
                  Auto-Publish Immediately
                </button>
                <button
                  type="button"
                  disabled={settingsBusy}
                  className={`admin-btn admin-btn-sm${settings.moderationMode === 'manual' ? ' admin-btn-gold' : ''}`}
                  onClick={() =>
                    handleSavePolicy({
                      ...settings,
                      moderationMode: 'manual',
                    })
                  }
                >
                  Hold for Approval ({counts.pending} pending)
                </button>
              </div>
            </div>

            <div className="admin-field">
              <span className="admin-field-label">Who Can Submit</span>
              <div className="admin-media-buttons">
                <button
                  type="button"
                  disabled={settingsBusy}
                  className={`admin-btn admin-btn-sm${settings.publicSubmissionsEnabled ? ' admin-btn-gold' : ''}`}
                  onClick={() =>
                    handleSavePolicy({
                      ...settings,
                      publicSubmissionsEnabled: true,
                    })
                  }
                >
                  Open Public + Invite Links
                </button>
                <button
                  type="button"
                  disabled={settingsBusy}
                  className={`admin-btn admin-btn-sm${!settings.publicSubmissionsEnabled ? ' admin-btn-gold' : ''}`}
                  onClick={() =>
                    handleSavePolicy({
                      ...settings,
                      publicSubmissionsEnabled: false,
                    })
                  }
                >
                  Invite Links Only
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="admin-item-card">
          <div className="admin-item-head">
            <strong>Invite Clients &amp; Collaborators (Auto-Composed Request)</strong>
            <span className="admin-item-index">
              Zero login · Auto-badges review as Verified
            </span>
          </div>
          <p className="admin-field-hint">
            Enter the client or collaborator&apos;s email, phone number, and the
            service you delivered. The studio automatically composes a
            personalized rating &amp; review invitation with a verified 1-click
            link you can email, WhatsApp, SMS, or copy immediately.
          </p>

          <form className="admin-stack" onSubmit={handleCreateInvite} noValidate>
            <div className="admin-grid-3">
              <div className="admin-field">
                <label className="admin-field-label">Client / Person Name</label>
                <input
                  className="admin-input"
                  maxLength={MAX_INVITE_RECIPIENT_NAME_LENGTH}
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Tunde Adeyemi"
                />
              </div>

              <div className="admin-field">
                <label className="admin-field-label">Email Address</label>
                <input
                  type="email"
                  className="admin-input"
                  maxLength={MAX_INVITE_EMAIL_LENGTH}
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="client@company.com"
                />
              </div>

              <div className="admin-field">
                <label className="admin-field-label">
                  Phone / WhatsApp Number
                </label>
                <input
                  type="tel"
                  className="admin-input"
                  maxLength={MAX_INVITE_PHONE_LENGTH}
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="+234 801 234 5678"
                />
              </div>
            </div>

            <div className="admin-grid-2">
              <div className="admin-field">
                <label className="admin-field-label">
                  Service Offered / Work Summary
                </label>
                <input
                  className="admin-input"
                  maxLength={MAX_INVITE_SERVICE_LENGTH}
                  value={serviceOffered}
                  onChange={(e) => setServiceOffered(e.target.value)}
                  placeholder="e.g. Full-stack web platform build, AWS cloud training, QA audit..."
                />
              </div>

              <div className="admin-field">
                <label className="admin-field-label">
                  Client Role / Company (Optional)
                </label>
                <input
                  className="admin-input"
                  maxLength={MAX_REVIEWER_ROLE_LENGTH}
                  value={recipientRole}
                  onChange={(e) => setRecipientRole(e.target.value)}
                  placeholder="e.g. Founder at StudioX"
                />
              </div>
            </div>

            <div className="admin-grid-3">
              <div className="admin-field">
                <label className="admin-field-label">Project / Review Scope</label>
                <select
                  className="admin-select"
                  value={inviteTarget}
                  onChange={(e) => setInviteTarget(e.target.value)}
                >
                  <option value="">Reviewer chooses</option>
                  <option value="overall">Samuel John-Ibro (Overall)</option>
                  {projectsList.map((project) => (
                    <option key={project.id} value={project.id}>
                      Project: {project.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="admin-field">
                <label className="admin-field-label">Relationship</label>
                <select
                  className="admin-select"
                  value={inviteRelationship}
                  onChange={(e) => setInviteRelationship(e.target.value)}
                >
                  {REVIEW_RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="admin-field">
                <label className="admin-field-label">
                  Verified Badge &amp; Uses
                </label>
                <div className="admin-inline-add">
                  <input
                    className="admin-input"
                    value={inviteLabel}
                    onChange={(e) => setInviteLabel(e.target.value)}
                    placeholder="Verified Client"
                  />
                  <select
                    className="admin-select"
                    style={{ maxWidth: 130 }}
                    value={inviteMaxUses}
                    onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                  >
                    <option value={1}>1 use</option>
                    <option value={5}>5 uses</option>
                    <option value={25}>25 uses</option>
                    <option value={0}>Unlimited</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="admin-field">
              <div className="admin-field-label">
                <span>Auto-Composed Invitation Preview</span>
                {hasCustomMessageEdit && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={() => {
                      setHasCustomMessageEdit(false)
                      setCustomInviteMessage('')
                    }}
                  >
                    Reset to Auto-Draft
                  </button>
                )}
              </div>
              <textarea
                className="admin-textarea"
                rows={5}
                maxLength={MAX_INVITE_MESSAGE_LENGTH}
                value={effectiveDraftMessage}
                onChange={(e) => {
                  setHasCustomMessageEdit(true)
                  setCustomInviteMessage(e.target.value)
                }}
              />
              <span className="admin-field-hint">
                Subject: <code>{autoComposedPreview.subject}</code> — The real
                unique invite link replaces <code>INVITE-LINK</code>{' '}
                automatically when you generate the invite.
              </span>
            </div>

            <div className="admin-media-buttons">
              <button
                type="submit"
                className="admin-btn admin-btn-sm admin-btn-primary"
                disabled={inviteBusy}
              >
                {inviteBusy
                  ? 'Creating Invite...'
                  : '+ Generate Invite & Compose Message'}
              </button>

              {emailConfigured && recipientEmail.trim() && (
                <label className="admin-switch-row">
                  <input
                    type="checkbox"
                    checked={autoSendEmail}
                    onChange={(e) => setAutoSendEmail(e.target.checked)}
                  />
                  Send email automatically on create
                </label>
              )}
            </div>
          </form>

          {activeInviteDispatch?.invite && (
            <div className="admin-dispatch-box">
              <div className="admin-item-head">
                <div>
                  <strong>
                    Ready to Send ·{' '}
                    {activeInviteDispatch.invite.recipientName ||
                      activeInviteDispatch.invite.code}
                  </strong>
                  <p className="admin-field-hint">
                    Verified link:{' '}
                    <code>{activeInviteDispatch.inviteUrl}</code>
                  </p>
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => setActiveInviteDispatch(null)}
                >
                  Close
                </button>
              </div>

              <textarea
                className="admin-textarea"
                rows={6}
                maxLength={MAX_INVITE_MESSAGE_LENGTH}
                value={dispatchMessageDraft}
                onChange={(e) => setDispatchMessageDraft(e.target.value)}
              />

              <div className="admin-media-buttons">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-gold"
                  onClick={() =>
                    copyInviteMessage(
                      activeInviteDispatch.invite,
                      dispatchMessageDraft
                    )
                  }
                >
                  Copy Message &amp; Link
                </button>

                {emailConfigured && activeInviteDispatch.invite.recipientEmail && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-primary"
                    disabled={busyId === activeInviteDispatch.invite.id}
                    onClick={() =>
                      handleSendInviteEmailDirect(
                        activeInviteDispatch.invite,
                        dispatchMessageDraft,
                        activeInviteDispatch.subject
                      )
                    }
                  >
                    {busyId === activeInviteDispatch.invite.id
                      ? 'Sending Email...'
                      : `Auto-Send Email to ${activeInviteDispatch.invite.recipientEmail}`}
                  </button>
                )}

                <a
                  href={formatMailtoUrl({
                    email: activeInviteDispatch.invite.recipientEmail || '',
                    subject: activeInviteDispatch.subject,
                    body: dispatchMessageDraft,
                  })}
                  className="admin-btn admin-btn-sm"
                  onClick={() =>
                    markInviteSentVia(
                      activeInviteDispatch.invite,
                      'email_app',
                      dispatchMessageDraft
                    )
                  }
                >
                  Open in Email App ↗
                </a>

                <a
                  href={formatWhatsappUrl({
                    phone: activeInviteDispatch.invite.recipientPhone || '',
                    message: dispatchMessageDraft,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="admin-btn admin-btn-sm"
                  onClick={() =>
                    markInviteSentVia(
                      activeInviteDispatch.invite,
                      'whatsapp',
                      dispatchMessageDraft
                    )
                  }
                >
                  Send via WhatsApp ↗
                </a>

                {activeInviteDispatch.invite.recipientPhone && (
                  <a
                    href={formatSmsUrl({
                      phone: activeInviteDispatch.invite.recipientPhone,
                      message: activeInviteDispatch.shortMessage || dispatchMessageDraft,
                    })}
                    className="admin-btn admin-btn-sm"
                    onClick={() =>
                      markInviteSentVia(
                        activeInviteDispatch.invite,
                        'sms',
                        dispatchMessageDraft
                      )
                    }
                  >
                    Send via SMS ↗
                  </a>
                )}

                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => copyInviteUrl(activeInviteDispatch.invite)}
                >
                  Copy Link Only
                </button>
              </div>
            </div>
          )}

          {invites.length > 0 && (
            <div className="admin-stack" style={{ marginTop: 10 }}>
              {invites.map((inv) => {
                const shareUrl = buildInviteUrl(origin, inv.code, inv.targetId)
                const invProject = projectsList.find((p) => p.id === inv.targetId)
                return (
                  <div key={inv.id} className="admin-invite-row">
                    <div className="admin-invite-meta">
                      <strong>
                        {inv.recipientName ? `${inv.recipientName} · ` : ''}
                        {inv.code} · {inv.label}
                      </strong>
                      <span>
                        {inv.active ? 'Active' : inv.exhausted ? 'Used up' : 'Inactive'}{' '}
                        • {inv.useCount}
                        {inv.maxUses > 0 ? ` / ${inv.maxUses}` : ''} used
                        {invProject
                          ? ` • Project: ${invProject.title}`
                          : inv.targetId
                            ? ` • Target: ${inv.targetId}`
                            : ''}
                        {inv.sentVia ? ` • Sent via ${inv.sentVia}` : ''}
                      </span>
                      {(inv.recipientEmail || inv.recipientPhone || inv.serviceOffered) && (
                        <div className="admin-chip-list" style={{ marginTop: 4 }}>
                          {inv.recipientEmail && (
                            <span className="admin-chip">✉ {inv.recipientEmail}</span>
                          )}
                          {inv.recipientPhone && (
                            <span className="admin-chip">☎ {inv.recipientPhone}</span>
                          )}
                          {inv.serviceOffered && (
                            <span className="admin-chip">⚙ {inv.serviceOffered}</span>
                          )}
                        </div>
                      )}
                      <code className="admin-invite-url">{shareUrl}</code>
                    </div>

                    <div className="admin-item-actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-primary"
                        onClick={() => openInviteInDispatcher(inv)}
                      >
                        Compose / Send
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-gold"
                        onClick={() => copyInviteUrl(inv)}
                      >
                        Copy Link
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        disabled={busyId === inv.id}
                        onClick={() => handleDeleteInvite(inv)}
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="admin-item-card">
          <div className="admin-item-head">
            <strong>Submitted Reviews ({counts.total})</strong>
            <div className="admin-media-buttons">
              {[
                { id: 'all', label: `All (${counts.total})` },
                { id: 'approved', label: `Published (${counts.approved})` },
                { id: 'pending', label: `Pending (${counts.pending})` },
                { id: 'hidden', label: `Hidden (${counts.hidden})` },
                { id: 'verified', label: 'Verified' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`admin-btn admin-btn-sm${statusFilter === tab.id ? ' admin-btn-gold' : ''}`}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredReviews.length === 0 ? (
            <div className="admin-alert admin-alert-info">
              No reviews in this view yet. Share your portfolio or an invite link
              above to start collecting authentic collaborator reviews.
            </div>
          ) : (
            <div className="admin-stack">
              {filteredReviews.map((review) => {
                const isReplying = openReplyId === review.id
                const replyValue =
                  replyDrafts[review.id] !== undefined
                    ? replyDrafts[review.id]
                    : review.ownerReply || ''

                return (
                  <div key={review.id} className="admin-review-item">
                    <div className="admin-item-head">
                      <div className="admin-review-head-meta">
                        <strong>{review.reviewerName}</strong>
                        <span className="admin-item-index">
                          {'★'.repeat(review.rating)}
                          {'☆'.repeat(5 - review.rating)} ({review.rating}/5)
                        </span>
                        <span className="admin-chip">
                          {review.targetTitle}
                        </span>
                        <span
                          className={`admin-chip admin-status-${review.status}`}
                        >
                          {review.status}
                        </span>
                        {review.verified && (
                          <span className="admin-chip">
                            ✓ {review.verifiedLabel || 'Verified'}
                          </span>
                        )}
                        {review.featured && (
                          <span className="admin-chip">★ Featured</span>
                        )}
                      </div>

                      <span className="admin-field-hint">
                        {formatReviewDate(review.createdAt)}
                      </span>
                    </div>

                    {(review.reviewerRole || review.relationship) && (
                      <p className="admin-field-hint">
                        {[review.reviewerRole, review.relationship]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}

                    <p className="admin-review-comment">{review.comment}</p>

                    {review.profiles?.length > 0 && (
                      <div className="admin-chip-list">
                        {review.profiles.map((prof, idx) => (
                          <a
                            key={`${review.id}-p-${idx}`}
                            href={prof.url}
                            target="_blank"
                            rel="noreferrer"
                            className="admin-chip"
                          >
                            {prof.display || prof.url} ↗
                          </a>
                        ))}
                      </div>
                    )}

                    {review.ownerReply && !isReplying && (
                      <div className="admin-alert admin-alert-info">
                        <strong>Your reply:</strong> {review.ownerReply}
                      </div>
                    )}

                    {isReplying && (
                      <div className="admin-stack">
                        <textarea
                          className="admin-textarea"
                          placeholder="Write an official reply from Samuel John-Ibro (leave empty and save to clear)..."
                          value={replyValue}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [review.id]: e.target.value,
                            }))
                          }
                        />
                        <div className="admin-media-buttons">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-primary"
                            disabled={busyId === review.id}
                            onClick={async () => {
                              await handlePatchReview(
                                review.id,
                                { ownerReply: replyValue },
                                replyValue.trim()
                                  ? 'Saved author reply.'
                                  : 'Cleared author reply.'
                              )
                              setOpenReplyId('')
                            }}
                          >
                            Save Reply
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => setOpenReplyId('')}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="admin-media-buttons">
                      {review.status !== 'approved' && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-primary"
                          disabled={busyId === review.id}
                          onClick={() =>
                            handlePatchReview(
                              review.id,
                              { status: 'approved' },
                              'Review published live.'
                            )
                          }
                        >
                          Approve &amp; Publish
                        </button>
                      )}
                      {review.status === 'approved' && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          disabled={busyId === review.id}
                          onClick={() =>
                            handlePatchReview(
                              review.id,
                              { status: 'hidden' },
                              'Review hidden from public site.'
                            )
                          }
                        >
                          Hide
                        </button>
                      )}
                      <button
                        type="button"
                        className={`admin-btn admin-btn-sm${review.verified ? ' admin-btn-gold' : ''}`}
                        disabled={busyId === review.id}
                        onClick={() =>
                          handlePatchReview(
                            review.id,
                            {
                              verified: !review.verified,
                              verifiedLabel: !review.verified
                                ? review.verifiedLabel || 'Verified Collaborator'
                                : '',
                            },
                            !review.verified
                              ? 'Marked review as Verified.'
                              : 'Removed Verified badge.'
                          )
                        }
                      >
                        {review.verified ? 'Verified ✓' : 'Mark Verified'}
                      </button>
                      <button
                        type="button"
                        className={`admin-btn admin-btn-sm${review.featured ? ' admin-btn-gold' : ''}`}
                        disabled={busyId === review.id}
                        onClick={() =>
                          handlePatchReview(
                            review.id,
                            { featured: !review.featured },
                            !review.featured
                              ? 'Pinned review as Featured.'
                              : 'Unpinned review.'
                          )
                        }
                      >
                        {review.featured ? 'Featured ★' : 'Pin Featured'}
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() =>
                          setOpenReplyId((prev) =>
                            prev === review.id ? '' : review.id
                          )
                        }
                      >
                        {review.ownerReply ? 'Edit Reply' : 'Reply'}
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        disabled={busyId === review.id}
                        onClick={() => handleDeleteReview(review)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
