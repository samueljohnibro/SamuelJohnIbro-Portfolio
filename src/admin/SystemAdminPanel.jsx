import { useCallback, useEffect, useState } from 'react'

export function SystemAdminPanel({ sessionUser, onOpenTab, onNotify }) {
  const [status, setStatus] = useState(null)
  const [auditLogs, setAuditLogs] = useState([])
  const [users, setUsers] = useState([])
  const [newUser, setNewUser] = useState({
    email: '',
    displayName: '',
    role: 'editor',
    password: '',
  })

  const isOwner = sessionUser?.role === 'owner'

  const loadSystem = useCallback(async () => {
    try {
      const reqs = [
        fetch('/api/admin/system/status', { cache: 'no-store' }),
        fetch('/api/admin/audit-logs?limit=60', { cache: 'no-store' }),
      ]
      if (isOwner) {
        reqs.push(fetch('/api/admin/users', { cache: 'no-store' }))
      }
      const [statusRes, logsRes, usersRes] = await Promise.all(reqs)
      if (statusRes.ok) setStatus(await statusRes.json())
      if (logsRes.ok) setAuditLogs((await logsRes.json()).logs || [])
      if (usersRes?.ok) setUsers((await usersRes.json()).users || [])
    } catch (err) {
      onNotify?.(err.message, 'error')
    }
  }, [isOwner, onNotify])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadSystem()
    })
    return () => {
      active = false
    }
  }, [loadSystem])

  const handleDownloadFullBackup = async () => {
    const res = await fetch('/api/admin/system/backup', { cache: 'no-store' })
    if (!res.ok) {
      onNotify?.('Failed to export full database backup.', 'error')
      return
    }
    const blob = new Blob([await res.text()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sji-full-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    onNotify?.('Full database backup exported.', 'success')
  }

  const handleCreateUser = async (e) => {
    e.preventDefault()
    if (!newUser.email.trim().includes('@')) {
      onNotify?.('Please enter a valid email address.', 'error')
      return
    }
    if (!newUser.displayName.trim()) {
      onNotify?.('Please enter a display name.', 'error')
      return
    }
    if (newUser.password.length < 10) {
      onNotify?.('Password must be at least 10 characters.', 'error')
      return
    }
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newUser),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      onNotify?.(data.error || 'Could not create admin user.', 'error')
      return
    }
    setNewUser({ email: '', displayName: '', role: 'editor', password: '' })
    onNotify?.('Admin user created.', 'success')
    await loadSystem()
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-header">
        <div>
          <h2>System Administration, RBAC &amp; Audit Logs</h2>
          <p>
            Integration readiness, database backups, role-based admin accounts,
            and immutable security audit logs.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-gold"
          onClick={handleDownloadFullBackup}
        >
          Export Full DB Backup (JSON)
        </button>
      </div>

      {status && (
        <div className="admin-grid-2" style={{ marginBottom: 18 }}>
          <div className="admin-item-card">
            <strong>Integrations Readiness</strong>
            <ul style={{ paddingLeft: 18, fontSize: '0.82rem', color: '#cfcfcf', marginTop: 8, lineHeight: 1.7 }}>
              <li>Database: {status.integrations?.database?.configured ? 'Cloudflare D1 Ready' : 'Unavailable'}</li>
              <li>
                AI Provider:{' '}
                {status.integrations?.ai?.configured
                  ? `${status.integrations.ai.provider} (${status.integrations.ai.model}) · Gemini: ${
                      status.integrations.ai.geminiConfigured ? 'Connected' : 'None'
                    } · OpenAI: ${
                      status.integrations.ai.openaiConfigured ? 'Connected' : 'None'
                    }`
                  : 'Not configured yet'}
              </li>
              <li>
                Email (Resend):{' '}
                {status.integrations?.email?.configured
                  ? 'Configured'
                  : 'Awaiting RESEND_API_KEY + INVITE_FROM_EMAIL'}
              </li>
              <li>
                Online Payments:{' '}
                {status.integrations?.payments?.anyOnlineGatewayConfigured
                  ? 'Gateway active'
                  : 'Manual payment active; online gateways awaiting secrets'}
              </li>
            </ul>
            {onOpenTab && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-gold"
                  onClick={() => onOpenTab('ai-keys')}
                >
                  Configure Gemini &amp; OpenAI Keys →
                </button>
              </div>
            )}
          </div>

          <div className="admin-item-card">
            <strong>Database Record Counts</strong>
            <ul style={{ paddingLeft: 18, fontSize: '0.82rem', color: '#cfcfcf', marginTop: 8, lineHeight: 1.7 }}>
              <li>Credentials: {status.counts?.credentials ?? 0}</li>
              <li>Services: {status.counts?.services ?? 0}</li>
              <li>Orders: {status.counts?.orders ?? 0}</li>
              <li>Enquiries: {status.counts?.enquiries ?? 0}</li>
              <li>Resources: {status.counts?.resources ?? 0}</li>
              <li>Media Files: {status.counts?.mediaFiles ?? 0}</li>
            </ul>
          </div>
        </div>
      )}

      {isOwner && (
        <div className="admin-item-card" style={{ marginBottom: 18 }}>
          <strong>Administrative Users &amp; Roles (Owner Only)</strong>
          <form className="admin-grid-2" style={{ marginTop: 10 }} onSubmit={handleCreateUser} noValidate>
            <input
              type="email"
              required
              className="admin-input"
              placeholder="Email address"
              value={newUser.email}
              onChange={(e) => setNewUser((u) => ({ ...u, email: e.target.value }))}
            />
            <input
              required
              className="admin-input"
              placeholder="Display name"
              value={newUser.displayName}
              onChange={(e) => setNewUser((u) => ({ ...u, displayName: e.target.value }))}
            />
            <select
              className="admin-select"
              value={newUser.role}
              onChange={(e) => setNewUser((u) => ({ ...u, role: e.target.value }))}
            >
              <option value="manager">Operations Manager</option>
              <option value="editor">Content Editor</option>
              <option value="viewer">Read-Only Reviewer</option>
              <option value="owner">Owner</option>
            </select>
            <div className="admin-inline-add">
              <input
                type="password"
                required
                minLength={10}
                className="admin-input"
                placeholder="Password (min 10 chars)"
                value={newUser.password}
                onChange={(e) => setNewUser((u) => ({ ...u, password: e.target.value }))}
              />
              <button type="submit" className="admin-btn admin-btn-sm admin-btn-primary">
                Add User
              </button>
            </div>
          </form>

          {users.length > 0 && (
            <div className="admin-stack" style={{ marginTop: 12 }}>
              {users.map((u) => (
                <div key={u.id} className="admin-inline-add">
                  <span style={{ flex: 1, fontSize: '0.82rem' }}>
                    {u.displayName} ({u.email}) — <strong>{u.role}</strong> ·{' '}
                    {u.active ? 'Active' : 'Disabled'}
                  </span>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={async () => {
                      await fetch(`/api/admin/users/${u.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ active: !u.active }),
                      })
                      await loadSystem()
                    }}
                  >
                    {u.active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="admin-item-card">
        <strong>Recent Security &amp; Operations Audit Log ({auditLogs.length})</strong>
        {auditLogs.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginTop: 8 }}>
            No audit events recorded yet.
          </p>
        ) : (
          <div className="admin-stack" style={{ marginTop: 10, maxHeight: 340, overflow: 'auto' }}>
            {auditLogs.map((log) => (
              <div
                key={log.id}
                style={{
                  fontSize: '0.78rem',
                  borderBottom: '1px solid rgba(163, 163, 163, 0.1)',
                  paddingBottom: 6,
                }}
              >
                <strong style={{ color: 'var(--accent)' }}>{log.action}</strong> ·{' '}
                <span>{log.summary}</span>
                <div style={{ color: 'var(--muted)' }}>
                  {new Date(log.createdAt).toLocaleString()} · Actor: {log.actorId} (
                  {log.actorRole})
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
