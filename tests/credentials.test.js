import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import worker from '../worker/index.js'
import { validateAndSanitizeAiProfilesPayload } from '../worker/ai.js'
import { isSafeArchiveEntryPath } from '../worker/credentials.js'
import {
  createTestEnv,
  loginTestAdmin,
  makeAdminRequest,
} from './helpers/d1SqliteShim.js'

const ctx = { waitUntil() {} }

function makeValidPdfBytes(label) {
  const body = `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n2 0 obj << /Type /Page >> endobj\nBT (${label} issued by Example Academy) Tj ET\n%%EOF`
  return new TextEncoder().encode(body)
}

describe('Certificates Archive Ingestion, Deduplication, AI Guardrails & Privacy', () => {
  it('blocks ZIP path-traversal entries and ingests 29 unique + 6 duplicate PDFs + 1 Windows system file accurately', async () => {
    expect(isSafeArchiveEntryPath('../../etc/passwd.pdf')).toBe(false)
    expect(isSafeArchiveEntryPath('C:\\Windows\\system32\\evil.pdf')).toBe(false)
    expect(isSafeArchiveEntryPath('certs/aws-cloud.pdf')).toBe(true)

    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // Build archive matching user's exact scenario: 29 unique PDFs, 6 duplicates, 1 desktop.ini
    const entries = {}
    for (let i = 1; i <= 29; i += 1) {
      entries[`certificates/cert-${String(i).padStart(2, '0')}.pdf`] = makeValidPdfBytes(
        `Certificate Number ${i}`
      )
    }
    for (let d = 1; d <= 6; d += 1) {
      entries[`certificates/duplicates/copy-${d}.pdf`] = makeValidPdfBytes(
        `Certificate Number ${d}` // exact byte duplicate of cert-01..06
      )
    }
    entries['certificates/desktop.ini'] = new TextEncoder().encode('[.ShellClassInfo]\r\n')
    const zipBytes = zipSync(entries)

    // 1. Pre-import inspection
    const inspectRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/inspect-zip', {
        method: 'POST',
        cookie,
        body: zipBytes,
        headers: { 'Content-Type': 'application/zip' },
      }),
      env,
      ctx
    )
    expect(inspectRes.status).toBe(200)
    const inspected = await inspectRes.json()
    expect(inspected.uniqueEntries.length).toBe(29)
    expect(inspected.duplicateEntries.length).toBe(6)
    expect(inspected.ignoredSystem.length).toBe(1)

    // 2. Import ZIP
    const importRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/zip?filename=archive.zip', {
        method: 'POST',
        cookie,
        body: zipBytes,
        headers: { 'Content-Type': 'application/zip' },
      }),
      env,
      ctx
    )
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    expect(imported.acceptedFiles).toBe(29)
    expect(imported.duplicateFiles).toBe(6)
    expect(imported.ignoredFiles).toBe(1)

    // 3. Imported credentials MUST stay in draft (never auto-published!)
    const pubBefore = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    // Only the 4 legacy credentials seeded at startup appear publicly, not the 29 drafts
    expect(pubBefore.credentials.length).toBe(4)

    // 4. Unauthenticated visitor MUST NOT access private PDF via /media/:id/:name
    const adminList = await (
      await worker.fetch(makeAdminRequest('/api/admin/credentials', { cookie }), env, ctx)
    ).json()
    const importedDraft = adminList.credentials.find((c) => c.document?.mediaId)
    expect(importedDraft).toBeTruthy()
    expect(importedDraft.documentVisibility).toBe('private')

    const publicMediaTry = await worker.fetch(
      new Request(
        `https://sji.sjip.workers.dev/media/${importedDraft.document.mediaId}/${encodeURIComponent(importedDraft.document.originalFilename)}`
      ),
      env,
      ctx
    )
    expect(publicMediaTry.status).toBe(403)

    // Authenticated admin CAN preview private PDF
    const adminPreviewRes = await worker.fetch(
      makeAdminRequest(importedDraft.document.adminPreviewUrl, { cookie }),
      env,
      ctx
    )
    expect(adminPreviewRes.status).toBe(200)
    expect(adminPreviewRes.headers.get('Content-Type')).toBe('application/pdf')

    // 5. Unconfigured AI returns honest 503
    const aiRes = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${importedDraft.id}/ai-generate`, {
        method: 'POST',
        cookie,
        body: { targetProfile: 'all' },
      }),
      env,
      ctx
    )
    expect(aiRes.status).toBe(503)

    // 6. Human approval & publishing + revision rollback
    await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${importedDraft.id}`, {
        method: 'PATCH',
        cookie,
        body: {
          officialTitle: 'Python Programming Fundamentals',
          issuingOrganization: 'Coursera',
          credentialType: 'course_completion',
          documentVisibility: 'public_preview',
        },
      }),
      env,
      ctx
    )
    const pubAction = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${importedDraft.id}/publish`, {
        method: 'POST',
        cookie,
      }),
      env,
      ctx
    )
    expect(pubAction.status).toBe(200)

    const pubAfter = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    expect(pubAfter.credentials.length).toBe(5)
    const publishedItem = pubAfter.credentials.find((c) => c.id === importedDraft.id)
    expect(publishedItem.attachment.allowDownload).toBe(false) // public_preview != public_download
  })

  it('rejects disguised non-PDF files via magic byte check and sanitizes ungrounded AI URLs', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const fakePdfBase64 = Buffer.from('NOT_A_PDF_EXECUTABLE_PAYLOAD').toString('base64')
    const badRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/pdf', {
        method: 'POST',
        cookie,
        body: { filename: 'malware.pdf', pdfBase64: fakePdfBase64 },
      }),
      env,
      ctx
    )
    expect(badRes.status).toBe(400)

    const sanitized = validateAndSanitizeAiProfilesPayload(
      {
        profileA: {
          officialTitle: 'SQL Basics',
          issuingOrganization: 'Test Org',
          credentialType: 'course_completion',
          verificationUrl: 'https://hallucinated-verifier.example.com/fake-id',
        },
      },
      'Certificate of Completion: SQL Basics issued by Test Org'
    )
    expect(sanitized.profileA.verificationUrl).toBe('')
  })
})
