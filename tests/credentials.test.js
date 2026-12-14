import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import worker, {
  applyConciseSeoCopyRefreshIfNeeded,
  applyDf1PortfolioRefreshIfNeeded,
} from '../worker/index.js'
import { DEFAULT_PORTFOLIO } from '../src/data/defaultPortfolio.js'
import {
  DEFAULT_GEMINI_MODEL,
  generateCredentialAiProfiles,
  getSanitizedAiStatusForAdmin,
  saveStoredAiVaultConfig,
  testAiProviderConnection,
  validateAndSanitizeAiProfilesPayload,
} from '../worker/ai.js'
import {
  isSafeArchiveEntryPath,
  syncLegacyCredentialAttachments,
  syncPublishedCredentialDocumentsPublic,
  upgradeBoilerplateCredentialDescriptions,
} from '../worker/credentials.js'
import {
  computeCredentialValueScore,
  inferSmartCredentialMetadata,
  isBoilerplateCredentialDescription,
  sortCredentialsByValue,
} from '../src/data/credentialsMeta.js'
import {
  buildSmartCredentialFilters,
  filterCredentialsBySelection,
  getVisibleCredentialsWindow,
  mergeCredentialsWithLegacyAttachments,
} from '../src/data/credentialFilters.js'
import {
  classifyImageAspect,
  resolveCredentialVisualSources,
} from '../src/components/credentialMedia.js'
import {
  buildCompressedPdfFromJpegPages,
  computePdfRenderWidth,
  computeTargetDimensions,
  replaceFilenameExtension,
} from '../src/utils/mediaCompression.js'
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
    // Only the 3 kept legacy credentials (no 27+ placeholder) appear publicly
    expect(pubBefore.credentials.length).toBe(3)
    expect(pubBefore.credentials.some((c) => c.id === 'cred-tech')).toBe(false)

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
    expect(pubAfter.credentials.length).toBe(4)
    const publishedItem = pubAfter.credentials.find((c) => c.id === importedDraft.id)
    expect(publishedItem.attachment.allowDownload).toBe(false) // public_preview != public_download
  })

  it('strips owner names and derives clean titles, issuers, dates & IDs on smart naming', async () => {
    const javaMeta = inferSmartCredentialMetadata({
      filename: 'SAMUEL_JOHN-IBRO_JAVA_(PROGRAMMING_HUB).pdf',
    })
    expect(javaMeta.officialTitle).toBe('Java Programming')
    expect(javaMeta.officialTitle.toLowerCase()).not.toContain('samuel')
    expect(javaMeta.issuingOrganization).toBe('Programming Hub')

    const htmlMeta = inferSmartCredentialMetadata({
      filename: 'SAMUEL_JOHN-IBRO_HTML_ADVANCED_(PROGRAMMING_HUB)(1).pdf',
    })
    expect(htmlMeta.officialTitle).toBe('HTML Advanced')
    expect(htmlMeta.issuingOrganization).toBe('Programming Hub')

    const awsCourseMeta = inferSmartCredentialMetadata({
      filename: 'SAMUEL_JOHN-IBRO_AWS_Course_Completion_Certificate_(AWS).pdf',
      extractedText:
        'Certificate of Completion Samuel John-Ibro successfully completed Getting Started with AWS Cloud Essentials on 7/9/2023 Powered by TCPDF',
    })
    expect(awsCourseMeta.officialTitle).toBe('Getting Started with AWS Cloud Essentials')
    expect(awsCourseMeta.issuingOrganization).toBe('Amazon Web Services (AWS)')
    expect(awsCourseMeta.issueDate).toBe('2023-07-09')

    const isc2Meta = inferSmartCredentialMetadata({
      filename: 'SAMUEL JOHN-IBRO ISC2 CERTIFICATE OF COMPLETION.pdf',
      extractedText:
        'Issued on: 05 July, 2024 Learner ID: 53b17682-492e-42cd-8076-d70e4b18d0c2 Non-transferable, valid for 3 years from the date of issue This certificate validates that Samuel John-Ibro has successfully completed all requirements for Course Pre-assessment',
    })
    expect(isc2Meta.officialTitle).toBe('ISC2 Course Pre-assessment Certificate')
    expect(isc2Meta.issuingOrganization).toBe('ISC2')
    expect(isc2Meta.issueDate).toBe('2024-07-05')
    expect(isc2Meta.credentialId).toBe('53b17682-492e-42cd-8076-d70e4b18d0c2')

    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const rawPdf = makeValidPdfBytes('SAMUEL_JOHN-IBRO_PYTHON_(PROGRAMMING_HUB)')
    const upRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/pdf', {
        method: 'POST',
        cookie,
        body: {
          filename: 'SAMUEL_JOHN-IBRO_PYTHON_(PROGRAMMING_HUB).pdf',
          pdfBase64: Buffer.from(rawPdf).toString('base64'),
          extractedText: '',
        },
      }),
      env,
      ctx
    )
    expect(upRes.status).toBe(201)
    const upJson = await upRes.json()
    expect(upJson.credentialId).toBeTruthy()

    const listRes = await (
      await worker.fetch(makeAdminRequest('/api/admin/credentials', { cookie }), env, ctx)
    ).json()
    const created = listRes.credentials.find((c) => c.id === upJson.credentialId)
    expect(created.officialTitle).toBe('Python Programming')
    expect(created.issuingOrganization).toBe('Programming Hub')
    expect(created.officialTitle.toLowerCase()).not.toContain('samuel')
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

  it('encrypts AI provider API keys at rest and never exposes raw keys in Admin API responses', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const fakeGemini = 'AIzaSyFakeTestKey1234567890wXyZ'
    const fakeOpenai = 'sk-proj-FakeOpenAiTestKey9876543210abcd'

    const saveRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/ai-config', {
        method: 'POST',
        cookie,
        body: {
          preferredProvider: 'gemini',
          geminiApiKey: fakeGemini,
          geminiModel: 'gemini-2.5-flash',
          openaiApiKey: fakeOpenai,
          openaiModel: 'gpt-4o-mini',
        },
      }),
      env,
      ctx
    )
    expect(saveRes.status).toBe(200)
    const saveText = await saveRes.text()
    expect(saveText).not.toContain(fakeGemini)
    expect(saveText).not.toContain(fakeOpenai)

    const saved = JSON.parse(saveText)
    expect(saved.aiStatus.configured).toBe(true)
    expect(saved.aiStatus.provider).toBe('gemini')
    expect(saved.aiStatus.geminiConfigured).toBe(true)
    expect(saved.aiStatus.geminiMasked).toBe('AIza••••wXyZ')
    expect(saved.aiStatus.openaiConfigured).toBe(true)
    expect(saved.aiStatus.openaiMasked).toBe('sk-p••••abcd')

    // System status endpoint must reflect encrypted D1 AI keys without leaking secrets
    const sysRes = await worker.fetch(
      makeAdminRequest('/api/admin/system/status', { cookie }),
      env,
      ctx
    )
    expect(sysRes.status).toBe(200)
    const sysText = await sysRes.text()
    expect(sysText).not.toContain(fakeGemini)
    expect(sysText).not.toContain(fakeOpenai)
    const sysJson = JSON.parse(sysText)
    expect(sysJson.integrations.ai.configured).toBe(true)
    expect(sysJson.integrations.ai.provider).toBe('gemini')
    expect(sysJson.integrations.ai.geminiConfigured).toBe(true)
    expect(sysJson.integrations.ai.openaiConfigured).toBe(true)
    expect(sysJson.integrations.ai.geminiMasked).toBe('AIza••••wXyZ')
    expect(sysJson.integrations.ai.openaiMasked).toBe('sk-p••••abcd')

    // Verify D1 stored value is AES-GCM encrypted, not plaintext
    const rawRow = await env.DB.prepare("SELECT value FROM internal_config WHERE key = 'ai_provider_vault_v1'").first()
    expect(rawRow?.value).toBeTruthy()
    expect(rawRow.value).not.toContain(fakeGemini)
    expect(rawRow.value).not.toContain(fakeOpenai)

    // Clear only Gemini key and confirm OpenAI becomes fallback
    const clearRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/ai-config', {
        method: 'POST',
        cookie,
        body: { clearGeminiKey: true },
      }),
      env,
      ctx
    )
    expect(clearRes.status).toBe(200)
    const cleared = await clearRes.json()
    expect(cleared.aiStatus.geminiConfigured).toBe(false)
    expect(cleared.aiStatus.openaiConfigured).toBe(true)
    expect(cleared.aiStatus.provider).toBe('openai')
  })

  it('safely adds DF1 to legacy D1 portfolio_state while preserving custom projects, credentials attachments, and experience links idempotently', async () => {
    const { env } = createTestEnv()
    const legacyState = {
      ...DEFAULT_PORTFOLIO,
      site: {
        ...DEFAULT_PORTFOLIO.site,
        seo: {
          ...DEFAULT_PORTFOLIO.site.seo,
          description:
            'Samuel Silachomka John-Ibro is a Software Engineer and founder of chomkaTECH™, focused on building practical software, cloud systems, AI-driven solutions, and quality engineering.',
        },
      },
      hero: {
        ...DEFAULT_PORTFOLIO.hero,
        description:
          "I'm Samuel Silachomka John-Ibro, a Software Engineer and AWS-certified developer focused on software development, cloud, AI, backend systems, and quality engineering. I'm also the founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.",
      },
      credentials: DEFAULT_PORTFOLIO.credentials.map((c) =>
        c.id === 'cred-aws'
          ? {
              ...c,
              description:
                'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.',
              attachment: {
                src: '/media/test-aws/aws-cert.png',
                type: 'image',
                shape: 'auto',
                label: 'View Certificate',
              },
            }
          : c
      ),
      projects: [
        {
          id: 'custom-client-app',
          status: 'LIVE',
          isLive: true,
          title: 'Custom Client App',
          description: 'User-authored custom project description.',
          tags: ['Custom'],
          liveUrl: 'https://custom.example.com',
          visible: true,
        },
        ...DEFAULT_PORTFOLIO.projects.filter((p) => p.id !== 'df1'),
      ],
    }

    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS portfolio_state (id INTEGER PRIMARY KEY CHECK (id = 1), data_json TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS internal_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS experiences (id TEXT PRIMARY KEY, skills_json TEXT NOT NULL DEFAULT '[]', detailed_description TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')"
    ).run()
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS experience_projects (experience_id TEXT NOT NULL, project_id TEXT NOT NULL, role_note TEXT NOT NULL DEFAULT '', display_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', PRIMARY KEY (experience_id, project_id))"
    ).run()
    await env.DB.prepare(
      'INSERT INTO portfolio_state (id, data_json, updated_at) VALUES (1, ?, ?)'
    )
      .bind(JSON.stringify(legacyState), '2026-01-01T00:00:00.000Z')
      .run()
    await env.DB.prepare(
      "INSERT INTO experiences (id, skills_json, detailed_description, updated_at) VALUES ('exp-chomkatech-founder', ?, ?, '2026-01-01T00:00:00.000Z')"
    )
      .bind(
        JSON.stringify(['JavaScript', 'React']),
        'Through **chomkaTECH™**, I explore ideas, design and engineer digital products, and build software around real problems and real users across web, cloud, and audio-creative tools.'
      )
      .run()
    await env.DB.prepare(
      "INSERT INTO experience_projects (experience_id, project_id, role_note, display_order, created_at) VALUES ('exp-chomkatech-founder', 'orbit', 'Core product', 0, '2026-01-01T00:00:00.000Z')"
    ).run()

    const firstRan = await applyDf1PortfolioRefreshIfNeeded(env.DB)
    expect(firstRan).toBe(true)

    const rowAfterFirst = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const parsedAfterFirst = JSON.parse(rowAfterFirst.data_json)
    expect(parsedAfterFirst.projects[0].id).toBe('df1')
    expect(parsedAfterFirst.projects.some((p) => p.id === 'custom-client-app')).toBe(true)
    expect(parsedAfterFirst.site.seo.description).toContain('DF1')
    expect(parsedAfterFirst.hero.description).toContain('DF1')

    const awsCred = parsedAfterFirst.credentials.find((c) => c.id === 'cred-aws')
    expect(awsCred.attachment?.src).toBe('/media/test-aws/aws-cert.png')
    expect(awsCred.description).toBe(
      DEFAULT_PORTFOLIO.credentials.find((c) => c.id === 'cred-aws').description
    )

    const expLink = await env.DB.prepare(
      "SELECT project_id, display_order FROM experience_projects WHERE experience_id = 'exp-chomkatech-founder' AND project_id = 'df1'"
    ).first()
    expect(expLink?.project_id).toBe('df1')
    expect(expLink?.display_order).toBe(0)

    const expRow = await env.DB.prepare(
      "SELECT skills_json, detailed_description FROM experiences WHERE id = 'exp-chomkatech-founder'"
    ).first()
    expect(JSON.parse(expRow.skills_json)).toContain('Cloudflare Workers')
    expect(expRow.detailed_description).toContain('DF1')

    // Second run must be a no-op
    const secondRan = await applyDf1PortfolioRefreshIfNeeded(env.DB)
    expect(secondRan).toBe(false)
  })

  it('shortens verbose DF1 description and backfills project subheadings including Fondant Fusion', async () => {
    const { env } = createTestEnv()
    const v2State = {
      ...DEFAULT_PORTFOLIO,
      projects: [
        {
          ...DEFAULT_PORTFOLIO.projects.find((p) => p.id === 'df1'),
          description:
            'A privacy-first, AI-assisted media restoration, enhancement, and utility workspace built around faithful enhancement—improving technical quality without altering the identity, character, or truth of the original media. Designed as a complete multi-medium suite: (1) Image Restoration & Utilities...',
        },
        {
          id: 'project-mwnmzy74-zrw3k',
          status: 'LIVE',
          isLive: true,
          date: '2026-11-19',
          title: 'Fondant Fusion',
          tagline: '',
          description:
            'An online storefront and booking platform that makes it easy for customers to order custom celebration cakes and for the bakery to manage requests from first enquiry to final delivery.',
          tags: ['JavaScript'],
          liveUrl: 'https://fondant-fusion.sjip.workers.dev/',
          visible: true,
        },
        ...DEFAULT_PORTFOLIO.projects
          .filter((p) => p.id !== 'df1')
          .map((p) => ({ ...p, tagline: '' })),
      ],
    }

    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS portfolio_state (id INTEGER PRIMARY KEY CHECK (id = 1), data_json TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS internal_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      'INSERT INTO portfolio_state (id, data_json, updated_at) VALUES (1, ?, ?)'
    )
      .bind(JSON.stringify(v2State), '2026-12-07T00:00:00.000Z')
      .run()

    const ran = await applyDf1PortfolioRefreshIfNeeded(env.DB)
    expect(ran).toBe(true)

    const row = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const parsed = JSON.parse(row.data_json)
    const df1 = parsed.projects.find((p) => p.id === 'df1')
    expect(df1.description).toBe(
      DEFAULT_PORTFOLIO.projects.find((p) => p.id === 'df1').description
    )
    expect(df1.description.length).toBeLessThan(260)

    for (const proj of parsed.projects) {
      expect(proj.tagline).toBeTruthy()
    }
    expect(
      parsed.projects.find((p) => p.id === 'project-mwnmzy74-zrw3k')?.tagline
    ).toBe('Custom celebration cakes. Seamless from enquiry to delivery.')
  })

  it('upgrades verbose production D1 copy to concise SEO write-ups while preserving custom edits, attachments, and idempotency', async () => {
    const { env } = createTestEnv()
    const priorProductionState = {
      ...DEFAULT_PORTFOLIO,
      site: {
        ...DEFAULT_PORTFOLIO.site,
        seo: {
          ...DEFAULT_PORTFOLIO.site.seo,
          title:
            'Samuel John-Ibro — Software Engineer, Cloud & AI Builder | Founder of chomkaTECH™',
          description:
            'Portfolio of Samuel John-Ibro (Samuel Silachomka John-Ibro) — Software Engineer, AWS-certified builder, QA engineer & Founder of chomkaTECH™. Creator of DF1, Fondant Fusion, FixRoomAUN, and silachomka.',
          keywords:
            'Samuel John-Ibro, Samuel Silachomka John-Ibro, chomkaTECH, DF1, Faithful Media Restoration, Software Engineer, Full-Stack Developer, QA Engineer, Quality Engineering, AWS Certified Cloud Practitioner, Cloudflare Workers, Cloudflare D1, TypeScript, React, Hono, AI Engineering, Edge Computing, Flutter, Python, Supabase, FixRoomAUN, silachomka',
          googleSiteVerification: 'google-site-verification: google5b2c29c38d7a2fd8.html',
        },
      },
      hero: {
        ...DEFAULT_PORTFOLIO.hero,
        eyebrow: 'SOFTWARE ENGINEER • FOUNDER • CLOUD & AI BUILDER • QA ENGINEER',
        description:
          "I'm Samuel John-Ibro (Samuel Silachomka John-Ibro), a Software Engineer and AWS-certified developer focused on full-stack web & mobile engineering, Cloudflare edge & AWS cloud architecture, practical AI systems—including **DF1**, my faithful media restoration platform—backend engineering, and quality assurance. I'm also the founder of **chomkaTECH™**, a software and technology company building dependable digital products designed for real users.",
      },
      about: {
        ...DEFAULT_PORTFOLIO.about,
        paragraphs: [
          'I approach software engineering with a focus on practical problem solving, rigorous system design, and building products that respect user trust and deliver measurable real-world value.',
          'I am the founder of **chomkaTECH™**, a software and technology company through which I architect and ship digital products—including **DF1**, a privacy-first AI media restoration and utility platform, **Fondant Fusion** for custom bakery ordering and booking, **FixRoomAUN** for smart campus maintenance operations, **silachomka** for music and interactive commerce, and upcoming creative workspaces like **Studio** and **Orbit**.',
          'My work spans TypeScript, React, Hono, Cloudflare Workers & D1, AWS cloud architecture, Python backend services, Flutter cross-platform development, multimodal AI integration, and security-minded QA engineering—taking products from foundational vision and architecture decisions through automated testing and live edge deployment.',
          'Through both my engineering engagements and the platforms I build, my goal is to craft software that is fast, accessible, transparent, and resilient enough to grow seamlessly from its core workflow into a complete ecosystem.',
        ],
      },
      experienceSection: {
        ...DEFAULT_PORTFOLIO.experienceSection,
        intro:
          'Verified software engineering, product founding at chomkaTECH™, cloud computing instruction, and collaborative builds—alongside upcoming milestones.',
      },
      servicesSection: {
        ...DEFAULT_PORTFOLIO.servicesSection,
        heading: 'Services & engagements.',
        intro:
          'End-to-end full-stack engineering, Cloudflare & AWS cloud architecture, AI integration, QA automation, and technical advisory—configure packages, request custom quotations, book consultations, or track active orders.',
      },
      projects: [
        {
          ...DEFAULT_PORTFOLIO.projects.find((p) => p.id === 'df1'),
          description:
            'A privacy-first, AI-assisted media restoration and utility platform for images, audio, and video—delivering faithful enhancement, interactive before/after comparison, and effortless format tools on the Cloudflare edge.',
        },
        {
          id: 'project-mwnmzy74-zrw3k',
          status: 'LIVE',
          isLive: true,
          date: '2026-11-19',
          title: 'Fondant Fusion',
          tagline: 'Custom celebration cakes. Seamless from enquiry to delivery.',
          description:
            'An online storefront and booking platform that makes it easy for customers to order custom celebration cakes and for the bakery to manage requests from first enquiry to final delivery.',
          tags: ['JavaScript', 'React'],
          liveUrl: 'https://fondant-fusion.sjip.workers.dev/',
          visible: true,
        },
        {
          id: 'custom-user-project',
          status: 'LIVE',
          isLive: true,
          date: '2026-10-01',
          title: 'Custom Project',
          tagline: 'My custom tagline.',
          description: 'My custom Admin Studio write-up must never be overwritten.',
          tags: ['Custom'],
          liveUrl: 'https://custom.example.com/',
          visible: true,
        },
      ],
      skillsSection: {
        ...DEFAULT_PORTFOLIO.skillsSection,
        heading: 'Technical toolkit.',
      },
      skills: DEFAULT_PORTFOLIO.skills.map((g) =>
        g.id === 'skill-quality'
          ? {
              ...g,
              title: 'AI, Media & Quality Engineering',
              description:
                'Multimodal AI workflows, DSP media processing, automated testing, and security QA.',
            }
          : g
      ),
      training: {
        ...DEFAULT_PORTFOLIO.training,
        description:
          'AWS Cloud Computing Training delivered for the staff of Management Edge LTD, bringing practical cloud concepts and AWS-focused knowledge into a professional learning environment.',
      },
      credentialsSection: {
        ...DEFAULT_PORTFOLIO.credentialsSection,
        summary:
          'Continuously expanding engineering depth across software architecture, cloud infrastructure, cybersecurity, and practical product delivery.',
      },
      credentials: DEFAULT_PORTFOLIO.credentials.map((c) =>
        c.id === 'cred-aws'
          ? {
              ...c,
              description:
                'Industry-recognized AWS certification validating core cloud architecture, serverless compute, IAM security, networking, and cost governance.',
              attachment: {
                src: '/media/aws-live-badge/aws.png',
                type: 'image',
                shape: 'auto',
                label: 'View Certificate',
              },
            }
          : c
      ),
      extrasSection: {
        ...DEFAULT_PORTFOLIO.extrasSection,
        intro:
          'Outside of software engineering and cloud systems, I produce music, sound design, and audio-visual creative work as **silachomka**, exploring beats, Afro trap, and Afro highlife within chomkaMUSIC™ and Chomka Nation.',
      },
      reviewsSection: {
        ...DEFAULT_PORTFOLIO.reviewsSection,
        heading: 'Words from collaborators.',
        intro:
          'Ratings and reviews from clients, teammates, training participants, and product users—with tagged profile links so you can verify who wrote each review.',
      },
      contact: {
        ...DEFAULT_PORTFOLIO.contact,
        heading: "Let's build something meaningful.",
        description:
          "I'm open to software engineering, full-stack & edge systems, AI product engineering, cloud architecture, and QA roles or collaborations where I can ship reliable, high-impact software.",
      },
    }

    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS portfolio_state (id INTEGER PRIMARY KEY CHECK (id = 1), data_json TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS internal_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)'
    ).run()
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS experiences (id TEXT PRIMARY KEY, short_description TEXT NOT NULL DEFAULT '', detailed_description TEXT NOT NULL DEFAULT '', responsibilities_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL DEFAULT '')"
    ).run()
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS credentials (id TEXT PRIMARY KEY, short_description TEXT NOT NULL DEFAULT '', full_description TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')"
    ).run()

    await env.DB.prepare(
      'INSERT INTO portfolio_state (id, data_json, updated_at) VALUES (1, ?, ?)'
    )
      .bind(JSON.stringify(priorProductionState), '2026-12-10T00:00:00.000Z')
      .run()
    await env.DB.prepare(
      "INSERT INTO experiences (id, short_description, detailed_description, responsibilities_json, updated_at) VALUES ('exp-chomkatech-founder', ?, ?, ?, '2026-12-10T00:00:00.000Z')"
    )
      .bind(
        'Founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.',
        'Through **chomkaTECH™**, I architect and engineer digital products—including **DF1**, a privacy-first AI media restoration and utility platform—alongside web, cloud, and audio-creative tools designed for real users.',
        JSON.stringify([
          'Concept-to-production software design, development, testing, and iteration.',
          'Architecting digital products within the chomkaTECH™ ecosystem.',
        ])
      )
      .run()
    await env.DB.prepare(
      "INSERT INTO credentials (id, short_description, full_description, updated_at) VALUES ('cred-aws', ?, ?, '2026-12-10T00:00:00.000Z')"
    )
      .bind(
        'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.',
        'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.'
      )
      .run()

    const firstRan = await applyConciseSeoCopyRefreshIfNeeded(env.DB)
    expect(firstRan).toBe(true)

    const row = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    ).first()
    const parsed = JSON.parse(row.data_json)

    expect(parsed.hero.description).toBe(DEFAULT_PORTFOLIO.hero.description)
    expect(parsed.hero.description.length).toBeLessThan(210)
    expect(parsed.site.seo.description).toBe(DEFAULT_PORTFOLIO.site.seo.description)
    expect(parsed.site.seo.description.length).toBeLessThanOrEqual(160)
    expect(parsed.site.seo.googleSiteVerification).toBe(
      'google-site-verification: google5b2c29c38d7a2fd8.html'
    )
    expect(parsed.about.paragraphs).toEqual(DEFAULT_PORTFOLIO.about.paragraphs)
    expect(parsed.about.paragraphs).toHaveLength(3)
    expect(parsed.servicesSection.heading).toBe(DEFAULT_PORTFOLIO.servicesSection.heading)
    expect(parsed.skillsSection.heading).toBe(DEFAULT_PORTFOLIO.skillsSection.heading)
    expect(parsed.skills.find((s) => s.id === 'skill-quality')?.title).toBe(
      'AI, Media & QA Testing'
    )
    expect(parsed.reviewsSection.heading).toBe(DEFAULT_PORTFOLIO.reviewsSection.heading)
    expect(parsed.contact.heading).toBe(DEFAULT_PORTFOLIO.contact.heading)

    const fondant = parsed.projects.find((p) => p.id === 'project-mwnmzy74-zrw3k')
    expect(fondant.tagline).toBe(
      'Custom celebration cakes. Seamless from enquiry to delivery.'
    )
    expect(fondant.description).toContain('online cake store')

    const customProj = parsed.projects.find((p) => p.id === 'custom-user-project')
    expect(customProj.description).toBe(
      'My custom Admin Studio write-up must never be overwritten.'
    )

    const awsCred = parsed.credentials.find((c) => c.id === 'cred-aws')
    expect(awsCred.attachment?.src).toBe('/media/aws-live-badge/aws.png')
    expect(awsCred.description).toBe(
      DEFAULT_PORTFOLIO.credentials.find((c) => c.id === 'cred-aws').description
    )

    const expRow = await env.DB.prepare(
      "SELECT short_description, detailed_description FROM experiences WHERE id = 'exp-chomkatech-founder'"
    ).first()
    expect(expRow.short_description).toContain('chomkaTECH™')
    expect(expRow.short_description.length).toBeLessThan(100)
    expect(expRow.detailed_description).toContain('DF1')

    const credRow = await env.DB.prepare(
      "SELECT short_description FROM credentials WHERE id = 'cred-aws'"
    ).first()
    expect(credRow.short_description).toBe(
      DEFAULT_PORTFOLIO.credentials.find((c) => c.id === 'cred-aws').description
    )

    // Repeat run must be an idempotent no-op
    const secondRan = await applyConciseSeoCopyRefreshIfNeeded(env.DB)
    expect(secondRan).toBe(false)
  })

  it('auto-upgrades retired Gemini models, heals from deprecation errors via live discovery, and persists winning model', async () => {
    const { env, adminPassword } = createTestEnv()
    await loginTestAdmin(worker, env, { password: adminPassword })

    // Saving a retired model must immediately normalize to DEFAULT_GEMINI_MODEL
    const saved = await saveStoredAiVaultConfig(env, {
      preferredProvider: 'gemini',
      geminiApiKey: 'AIzaSyFakeTestKey1234567890wXyZ',
      geminiModel: 'gemini-2.5-flash',
    })
    expect(saved.geminiModel).toBe(DEFAULT_GEMINI_MODEL)

    // Simulate a future configured Gemini model becoming deprecated while live /models suggests a newer one
    await saveStoredAiVaultConfig(env, {
      preferredProvider: 'gemini',
      geminiModel: 'gemini-3.0-deprecated',
    })

    const samplePayload = {
      extractedTextFromOcr: '',
      profileA: {
        officialTitle: 'Programming Fundamentals',
        issuingOrganization: 'Coursera',
        credentialType: 'course_completion',
        supportedSkills: ['Python'],
      },
      profileB: {
        publicTitle: 'Programming Fundamentals',
        description: 'Completed programming fundamentals coursework.',
        summary: 'Programming fundamentals course.',
        relevantSkills: ['Python'],
      },
      profileC: {
        seoTitle: 'Programming Fundamentals | Samuel John-Ibro',
        metaDescription: 'Programming Fundamentals credential.',
        suggestedSlug: 'programming-fundamentals',
      },
    }

    const originalFetch = globalThis.fetch
    const calledUrls = []
    globalThis.fetch = async (url) => {
      const u = String(url)
      calledUrls.push(u)
      if (u.includes('models/gemini-3.0-deprecated:generateContent')) {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'This model models/gemini-3.0-deprecated is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features and improvements.',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/v1beta/models?')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.5-flash-lite',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('models/gemini-3.5-flash-lite:generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(samplePayload) }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      throw new Error(`Unexpected fetch URL: ${u}`)
    }

    try {
      const res = await generateCredentialAiProfiles(env, {
        extractedText: 'Certificate of Completion: Programming Fundamentals',
        filename: 'prog.pdf',
      })
      expect(res.ok).toBe(true)
      expect(res.provider).toBe('gemini')
      expect(res.model).toBe('gemini-3.5-flash-lite')
      expect(res.healedModel).toBe(true)
      expect(res.profileA.officialTitle).toBe('Programming Fundamentals')

      const afterStatus = await getSanitizedAiStatusForAdmin(env)
      expect(afterStatus.geminiModel).toBe('gemini-3.5-flash-lite')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('fails over seamlessly between Gemini and OpenAI on rate limits with persistent cooldown handoff and PDF support', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    await worker.fetch(
      makeAdminRequest('/api/admin/credentials/ai-config', {
        method: 'POST',
        cookie,
        body: {
          preferredProvider: 'auto',
          geminiApiKey: 'AIzaSyFakeTestKey1234567890wXyZ',
          openaiApiKey: 'sk-proj-FakeOpenAiTestKey9876543210abcd',
        },
      }),
      env,
      ctx
    )

    // Create a draft credential via Admin API
    const createRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials', {
        method: 'POST',
        cookie,
        body: { officialTitle: 'AWS Solutions Training', credentialType: 'course_completion' },
      }),
      env,
      ctx
    )
    const { credential } = await createRes.json()

    const profileJson = {
      extractedTextFromOcr: 'AWS Solutions Training issued by AWS',
      profileA: {
        officialTitle: 'AWS Solutions Training',
        issuingOrganization: 'AWS',
        credentialType: 'course_completion',
        supportedSkills: ['AWS'],
      },
      profileB: {
        publicTitle: 'AWS Solutions Training',
        description: 'Cloud training.',
        summary: 'AWS training.',
        relevantSkills: ['AWS'],
      },
      profileC: {
        seoTitle: 'AWS Solutions Training',
        metaDescription: 'AWS credential.',
        suggestedSlug: 'aws-solutions-training',
      },
    }

    const originalFetch = globalThis.fetch
    let geminiCalls = 0
    let openaiCalls = 0
    let sawPdfAttachmentOnOpenAi = false

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('generativelanguage.googleapis.com')) {
        geminiCalls += 1
        // Phase 1: Gemini hits quota/rate limit (429)
        if (geminiCalls === 1) {
          return new Response(
            JSON.stringify({
              error: { message: 'Quota exceeded for quota metric, retry in 120s.' },
            }),
            { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '120' } }
          )
        }
        // Phase 3: Gemini recovered after cooldown cleared
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(profileJson) }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      if (u.includes('api.openai.com/v1/chat/completions')) {
        openaiCalls += 1
        const parsedBody = JSON.parse(init.body || '{}')
        const userParts = parsedBody?.messages?.[1]?.content || []
        if (Array.isArray(userParts) && userParts.some((p) => p?.type === 'file')) {
          sawPdfAttachmentOnOpenAi = true
        }
        // Phase 1 & 2: OpenAI succeeds; Phase 3: OpenAI hits 429
        if (openaiCalls <= 2) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify(profileJson) } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        }
        return new Response(
          JSON.stringify({ error: { message: 'Rate limit reached for requests' } }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } }
        )
      }

      throw new Error(`Unexpected fetch URL: ${u}`)
    }

    try {
      // Request 1 via HTTP endpoint: Gemini 429s -> fails over automatically to OpenAI!
      const genRes1 = await worker.fetch(
        makeAdminRequest(`/api/admin/credentials/${credential.id}/ai-generate`, {
          method: 'POST',
          cookie,
          body: {
            targetProfile: 'all',
            extractedTextOverride: '',
            // Simulate raw PDF base64 passed from client or storage
            pageImageBase64: '',
          },
        }),
        env,
        ctx
      )
      expect(genRes1.status).toBe(200)
      const genJson1 = await genRes1.json()
      expect(genJson1.aiMeta.provider).toBe('openai')
      expect(genJson1.aiMeta.failoverUsed).toBe(true)
      expect(geminiCalls).toBe(1)
      expect(openaiCalls).toBe(1)

      // Verify cooldown is persisted in status
      const midStatus = await getSanitizedAiStatusForAdmin(env)
      expect(midStatus.failoverReady).toBe(true)
      expect(midStatus.geminiCooldownUntil).toBeTruthy()

      // Request 2 (direct PDF attachment): Gemini is cooling down, so OpenAI leads immediately with 0 wasted Gemini calls
      const genRes2 = await generateCredentialAiProfiles(env, {
        extractedText: '',
        filename: 'aws.pdf',
        attachmentBase64: btoa('%PDF-1.4 sample'),
        attachmentMime: 'application/pdf',
      })
      expect(genRes2.ok).toBe(true)
      expect(genRes2.provider).toBe('openai')
      expect(genRes2.failoverUsed).toBe(false)
      expect(sawPdfAttachmentOnOpenAi).toBe(true)
      expect(geminiCalls).toBe(1)
      expect(openaiCalls).toBe(2)

      // Simulate Gemini cooldown expiration, then OpenAI hits 429 -> hands back to Gemini cleanly!
      await env.DB.prepare(
        "UPDATE internal_config SET value = ? WHERE key = 'ai_provider_cooldowns_v1'"
      )
        .bind(
          JSON.stringify({
            gemini: { until: '2020-01-01T00:00:00.000Z', reason: 'expired', status: 429 },
          })
        )
        .run()
      await saveStoredAiVaultConfig(env, { preferredProvider: 'openai' })

      const genRes3 = await generateCredentialAiProfiles(env, {
        extractedText: 'AWS Solutions Training',
        filename: 'aws.pdf',
      })
      expect(genRes3.ok).toBe(true)
      expect(genRes3.provider).toBe('gemini')
      expect(genRes3.failoverUsed).toBe(true)
      expect(geminiCalls).toBe(2)
      expect(openaiCalls).toBe(3)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('independently heals OpenAI models and verifies live inference in testAiProviderConnection', async () => {
    const { env, adminPassword } = createTestEnv()
    await loginTestAdmin(worker, env, { password: adminPassword })

    await saveStoredAiVaultConfig(env, {
      preferredProvider: 'openai',
      openaiApiKey: 'sk-proj-FakeOpenAiTestKey9876543210abcd',
      openaiModel: 'gpt-legacy-retired',
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('api.openai.com/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1-mini' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('api.openai.com/v1/chat/completions')) {
        const body = JSON.parse(init.body || '{}')
        if (body.model === 'gpt-legacy-retired') {
          return new Response(
            JSON.stringify({ error: { message: 'The model gpt-legacy-retired does not exist' } }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          )
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      throw new Error(`Unexpected fetch URL: ${u}`)
    }

    try {
      const testRes = await testAiProviderConnection(env, 'openai')
      expect(testRes.ok).toBe(true)
      expect(testRes.provider).toBe('openai')
      expect(testRes.model).toBe('gpt-4o-mini')
      expect(testRes.healedModel).toBe(true)

      const status = await getSanitizedAiStatusForAdmin(env)
      expect(status.openaiModel).toBe('gpt-4o-mini')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('restores missing AWS badge attachment from portfolio_state and 301-redirects /credentials routes to homepage', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // Simulate legacy state where portfolio_state has cred-aws attachment, while relational cred-aws has blank preview_image_url
    const awsAttachSrc =
      '/media/9687a92758f34e9ebba3f9f8436e30bc/aws-certifiec-cloud-practitioner-foundational.png'
    const seededState = {
      ...DEFAULT_PORTFOLIO,
      credentials: DEFAULT_PORTFOLIO.credentials.map((c) =>
        c.id === 'cred-aws'
          ? {
              ...c,
              attachment: {
                src: awsAttachSrc,
                type: 'image',
                shape: 'auto',
                label: 'View Certificate',
              },
            }
          : c
      ),
    }

    await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    await env.DB.prepare('UPDATE portfolio_state SET data_json = ? WHERE id = 1')
      .bind(JSON.stringify(seededState))
      .run()
    await env.DB.prepare(
      "UPDATE credentials SET preview_image_url = '' WHERE id = 'cred-aws'"
    ).run()
    await env.DB.prepare(
      "DELETE FROM internal_config WHERE key = 'credentials_legacy_media_synced_v1'"
    ).run()

    const didSync = await syncLegacyCredentialAttachments(env.DB)
    expect(didSync).toBe(true)

    const pubRes = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    const syncedAws = pubRes.credentials.find((c) => c.id === 'cred-aws')
    expect(syncedAws?.attachment?.src).toBe(awsAttachSrc)

    // Idempotent second run does nothing
    expect(await syncLegacyCredentialAttachments(env.DB)).toBe(false)

    // Legacy /credentials routes redirect 301 back to the unified homepage section
    const indexRedirect = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/credentials'),
      env,
      ctx
    )
    expect(indexRedirect.status).toBe(301)
    expect(indexRedirect.headers.get('Location')).toBe('https://sji.sjip.workers.dev/#credentials')

    // Published newly added credential redirects /credentials/:slug -> /#credential-:slug
    const createRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials', {
        method: 'POST',
        cookie,
        body: {
          officialTitle: 'Java Certification Course',
          issuingOrganization: 'Programming Hub',
          credentialType: 'course_completion',
          category: 'Programming Languages',
          publicationStatus: 'published',
        },
      }),
      env,
      ctx
    )
    const { credential: newCred } = await createRes.json()
    const detailRedirect = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev/credentials/${newCred.slug}`),
      env,
      ctx
    )
    expect(detailRedirect.status).toBe(301)
    expect(detailRedirect.headers.get('Location')).toBe(
      `https://sji.sjip.workers.dev/#credential-${newCred.slug}`
    )
  })

  it('builds smart zero-empty-state filters, window expand/hide state, legacy merge & adaptive media classification', () => {
    const sampleCreds = [
      {
        id: 'cred-degree',
        title: 'B.Sc. Software Engineering',
        credentialType: 'degree',
        category: 'DEGREE',
      },
      {
        id: 'cred-aws',
        title: 'AWS Certified Cloud Practitioner',
        credentialType: 'professional_certification',
        category: 'CERTIFICATION',
      },
      {
        id: 'cred-isc2',
        title: 'ISC2 Candidate',
        credentialType: 'membership',
        category: 'PROFESSIONAL',
      },
      {
        id: 'cred-java',
        title: 'Java Certification Course',
        credentialType: 'course_completion',
        category: 'Programming Languages',
      },
      {
        id: 'cred-pre',
        title: 'ISC2 Course Pre-assessment Certificate',
        credentialType: 'training_certificate',
        category: 'Cybersecurity',
      },
      {
        id: 'cred-ai',
        title: 'Artificial Intelligence',
        credentialType: 'course_completion',
        category: 'Data & AI',
      },
    ]

    const smart = buildSmartCredentialFilters(sampleCreds)
    // Legacy type-echo categories (DEGREE, CERTIFICATION, PROFESSIONAL) are deduplicated
    expect(smart.categoryFilters.map((c) => c.label)).not.toContain('DEGREE')
    expect(smart.categoryFilters.map((c) => c.label)).not.toContain('CERTIFICATION')
    expect(smart.categoryFilters.map((c) => c.label)).not.toContain('PROFESSIONAL')

    // Every rendered filter option matches at least 1 credential (never shows an empty state)
    expect(smart.options.length).toBeGreaterThan(0)
    for (const opt of smart.options) {
      const matched = filterCredentialsBySelection(sampleCreds, opt.key)
      expect(matched.length).toBe(opt.count)
      expect(matched.length).toBeGreaterThanOrEqual(1)
    }

    // Search-narrowed filters hide categories outside search hits
    const searchScoped = filterCredentialsBySelection(sampleCreds, 'all', 'Programming')
    const narrowedFilters = buildSmartCredentialFilters(searchScoped)
    expect(narrowedFilters.allCount).toBe(1)
    expect(narrowedFilters.shouldShowFilters).toBe(false)

    // Expand / Hide windowing
    const collapsed = getVisibleCredentialsWindow(sampleCreds, {
      expanded: false,
      collapsedLimit: 4,
    })
    expect(collapsed.hasOverflow).toBe(true)
    expect(collapsed.visibleItems).toHaveLength(4)
    expect(collapsed.hiddenCount).toBe(2)

    const expanded = getVisibleCredentialsWindow(sampleCreds, {
      expanded: true,
      collapsedLimit: 4,
    })
    expect(expanded.visibleItems).toHaveLength(6)
    expect(expanded.hiddenCount).toBe(0)

    // Legacy fallback merge restores AWS attachment even before D1 sync
    const merged = mergeCredentialsWithLegacyAttachments(
      [{ id: 'cred-aws', title: 'AWS Certified Cloud Practitioner', attachment: null }],
      [
        {
          id: 'cred-aws',
          title: 'AWS Certified Cloud Practitioner',
          attachment: { src: '/media/aws.png', type: 'image', shape: 'auto' },
        },
      ]
    )
    expect(merged[0].attachment?.src).toBe('/media/aws.png')

    // Adaptive file-dimension aspect classification
    expect(classifyImageAspect(1200, 320).autoShape).toBe('wide')
    expect(classifyImageAspect(1200, 850).autoShape).toBe('landscape')
    expect(classifyImageAspect(600, 600).autoShape).toBe('square')
    expect(classifyImageAspect(700, 1000).autoShape).toBe('portrait')
  })

  it('auto-promotes published credential PDFs to public_preview while keeping drafts private, and backfills existing published PDFs', async () => {
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // Import 2 draft PDFs
    const pdfOne = makeValidPdfBytes('SAMUEL_JOHN-IBRO_JAVA_(PROGRAMMING_HUB)')
    const pdfTwo = makeValidPdfBytes('SAMUEL_JOHN-IBRO_PYTHON_DRAFT')

    const upOne = await (
      await worker.fetch(
        makeAdminRequest('/api/admin/credentials/import/pdf', {
          method: 'POST',
          cookie,
          body: {
            filename: 'java-programming.pdf',
            pdfBase64: Buffer.from(pdfOne).toString('base64'),
          },
        }),
        env,
        ctx
      )
    ).json()
    const upTwo = await (
      await worker.fetch(
        makeAdminRequest('/api/admin/credentials/import/pdf', {
          method: 'POST',
          cookie,
          body: {
            filename: 'python-draft.pdf',
            pdfBase64: Buffer.from(pdfTwo).toString('base64'),
          },
        }),
        env,
        ctx
      )
    ).json()

    // Fetch admin list to verify both start private
    const adminBefore = await (
      await worker.fetch(makeAdminRequest('/api/admin/credentials', { cookie }), env, ctx)
    ).json()
    const credOneBefore = adminBefore.credentials.find((c) => c.id === upOne.credentialId)
    const credTwoBefore = adminBefore.credentials.find((c) => c.id === upTwo.credentialId)
    expect(credOneBefore.documentVisibility).toBe('private')
    expect(credTwoBefore.documentVisibility).toBe('private')

    // Unauthenticated access to draft PDFs must be 403
    const draftTry = await worker.fetch(
      new Request(
        `https://sji.sjip.workers.dev/media/${credTwoBefore.document.mediaId}/${encodeURIComponent(credTwoBefore.document.originalFilename)}`
      ),
      env,
      ctx
    )
    expect(draftTry.status).toBe(403)

    // Publishing credOne automatically makes its uploaded certificate PDF publicly previewable
    const pubRes = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${upOne.credentialId}/publish`, {
        method: 'POST',
        cookie,
      }),
      env,
      ctx
    )
    expect(pubRes.status).toBe(200)
    const pubJson = await pubRes.json()
    expect(pubJson.credential.documentVisibility).toBe('public_preview')
    expect(pubJson.credential.attachment?.type).toBe('pdf')
    expect(pubJson.credential.attachment?.allowDownload).toBe(false)

    // Public API exposes credOne attachment & serves 200 application/pdf
    const publicList = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    const pubOne = publicList.credentials.find((c) => c.id === upOne.credentialId)
    expect(pubOne?.attachment?.src).toBeTruthy()
    const publicPdfRes = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev${pubOne.attachment.src}`),
      env,
      ctx
    )
    expect(publicPdfRes.status).toBe(200)
    expect(publicPdfRes.headers.get('Content-Type')).toBe('application/pdf')

    // Draft credTwo remains strictly 403 even after credOne was published
    const draftStillBlocked = await worker.fetch(
      new Request(
        `https://sji.sjip.workers.dev/media/${credTwoBefore.document.mediaId}/${encodeURIComponent(credTwoBefore.document.originalFilename)}`
      ),
      env,
      ctx
    )
    expect(draftStillBlocked.status).toBe(403)

    // Simulate legacy already-published row stuck at document_visibility = 'private' -> syncPublishedCredentialDocumentsPublic heals it cleanly
    await env.DB.prepare(
      "UPDATE credentials SET document_visibility = 'private' WHERE id = ?"
    )
      .bind(upOne.credentialId)
      .run()
    await env.DB.prepare("UPDATE media_files SET visibility = 'private' WHERE id = ?")
      .bind(credOneBefore.document.mediaId)
      .run()
    await env.DB.prepare(
      "DELETE FROM internal_config WHERE key = 'credentials_published_docs_public_v1'"
    ).run()

    const healed = await syncPublishedCredentialDocumentsPublic(env.DB)
    expect(healed).toBe(true)

    const publicAfterHeal = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    const healedOne = publicAfterHeal.credentials.find((c) => c.id === upOne.credentialId)
    expect(healedOne?.documentVisibility).toBe('public_preview')
    expect(healedOne?.attachment?.src).toContain(`/media/${credOneBefore.document.mediaId}/`)

    // Still 403 on draft credTwo after sync
    const draftAfterSync = await worker.fetch(
      new Request(
        `https://sji.sjip.workers.dev/media/${credTwoBefore.document.mediaId}/${encodeURIComponent(credTwoBefore.document.originalFilename)}`
      ),
      env,
      ctx
    )
    expect(draftAfterSync.status).toBe(403)
  })

  it('parses PDFs cleanly using pdfjs-dist legacy build and cleans up via loadingTask.destroy()', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    // Build minimal structurally valid 1-page PDF for PDF.js parser
    const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
    const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
    const obj3 = '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 432] >>\nendobj\n'
    const header = '%PDF-1.4\n'
    const off1 = header.length
    const off2 = off1 + obj1.length
    const off3 = off2 + obj2.length
    const xrefStart = off3 + obj3.length
    const pad = (n) => String(n).padStart(10, '0')
    const xref =
      `xref\n0 4\n0000000000 65535 f \n${pad(off1)} 00000 n \n${pad(off2)} 00000 n \n${pad(off3)} 00000 n \n` +
      `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
    const validPdfBytes = new TextEncoder().encode(header + obj1 + obj2 + obj3 + xref)

    const loadingTask = pdfjs.getDocument({
      data: validPdfBytes,
      disableWorkerRendering: true,
    })
    const doc = await loadingTask.promise
    expect(doc.numPages).toBe(1)
    const page = await doc.getPage(1)
    const vp = page.getViewport({ scale: 1 })
    expect(Math.round(vp.width)).toBe(612)
    expect(Math.round(vp.height)).toBe(432)
    expect(typeof loadingTask.destroy).toBe('function')
    await loadingTask.destroy()
  })

  it('produces flagship descriptions matching AWS & B.Sc. cards, teaches AI style exemplars, and upgrades boilerplate stubs safely', async () => {
    // 1. Smart naming generates flagship descriptions (no "issued by" stubs, no holder name)
    for (const filename of [
      'SAMUEL_JOHN-IBRO_JAVA_(PROGRAMMING_HUB).pdf',
      'SAMUEL_JOHN-IBRO_ARTIFICIAL_INTELLIGENCE_(PROGRAMMING_HUB).pdf',
      'SAMUEL_JOHN-IBRO_PYTHON_(PROGRAMMING_HUB).pdf',
    ]) {
      const smart = inferSmartCredentialMetadata({ filename })
      expect(isBoilerplateCredentialDescription(smart.shortDescription)).toBe(false)
      expect(smart.shortDescription.toLowerCase()).not.toContain('issued by')
      expect(smart.shortDescription.toLowerCase()).not.toContain('samuel')
      expect(smart.shortDescription.length).toBeGreaterThanOrEqual(80)
      expect(smart.shortDescription.length).toBeLessThanOrEqual(160)
    }

    const isc2Smart = inferSmartCredentialMetadata({
      filename: 'SAMUEL JOHN-IBRO ISC2 CERTIFICATE OF COMPLETION.pdf',
      extractedText:
        'Issued on: 05 July, 2024 Learner ID: 53b17682-492e-42cd-8076-d70e4b18d0c2 This certificate validates that Samuel John-Ibro has successfully completed all requirements for Course Pre-assessment',
    })
    expect(isBoilerplateCredentialDescription(isc2Smart.shortDescription)).toBe(false)
    expect(isc2Smart.shortDescription).toContain('security')

    // 2. AI prompt includes flagship exemplars + existingMetadata, and upgrades robotic "issued by" AI summary
    const { env, adminPassword } = createTestEnv()
    await loginTestAdmin(worker, env, { password: adminPassword })
    await saveStoredAiVaultConfig(env, {
      preferredProvider: 'openai',
      openaiApiKey: 'sk-proj-FakeOpenAiStyleTestKey1234567890abcd',
      openaiModel: 'gpt-4o-mini',
    })

    let capturedPrompt = ''
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('api.openai.com/v1/chat/completions')) {
        capturedPrompt = String(init.body || '')
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    extractedTextFromOcr: '',
                    profileA: {
                      officialTitle: 'Java Programming',
                      issuingOrganization: 'Programming Hub',
                      credentialType: 'course_completion',
                    },
                    profileB: {
                      publicTitle: 'Java Programming',
                      summary: 'Java Programming issued by Programming Hub.', // robotic stub should be auto-upgraded!
                      description: 'Java Programming issued by Programming Hub.',
                      relevantSkills: ['Java', 'Object-Oriented Programming'],
                      suggestedCategory: 'Programming Languages',
                    },
                    profileC: { seoTitle: 'Java Programming', metaDescription: 'Java Programming' },
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      throw new Error(`Unexpected fetch URL: ${u}`)
    }

    try {
      const aiOut = await generateCredentialAiProfiles(env, {
        extractedText: 'Java Certification Course',
        filename: 'java.pdf',
        existingMetadata: {
          officialTitle: 'Java Programming',
          issuingOrganization: 'Programming Hub',
          credentialType: 'course_completion',
          category: 'Programming Languages',
        },
      })
      expect(aiOut.ok).toBe(true)
      expect(capturedPrompt).toContain('Foundational AWS certification covering')
      expect(capturedPrompt).toContain("Bachelor's degree in Software Engineering")
      expect(capturedPrompt).toContain('Programming Hub')
      expect(isBoilerplateCredentialDescription(aiOut.profileB.summary)).toBe(false)
      expect(aiOut.profileB.summary).toContain('Java programming course covering')
    } finally {
      globalThis.fetch = originalFetch
    }

    // 3. D1 backfill upgrades boilerplate rows while preserving cred-degree, cred-aws, cred-isc2 untouched
    await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    await env.DB.prepare(
      `INSERT INTO credentials (
        id, slug, official_title, public_title, issuing_organization, credential_type,
        category, short_description, full_description, publication_status, is_visible, deleted_at,
        created_at, updated_at
      ) VALUES (
        'cred-java-stub', 'java-programming-stub', 'Java Programming', 'Java Programming',
        'Programming Hub', 'course_completion', 'Programming Languages',
        'Java Programming issued by Programming Hub.', 'Java Programming issued by Programming Hub.',
        'published', 1, '', '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'
      )`
    ).run()
    await env.DB.prepare(
      "DELETE FROM internal_config WHERE key = 'credentials_boilerplate_desc_upgrade_v1'"
    ).run()

    const didUpgrade = await upgradeBoilerplateCredentialDescriptions(env.DB)
    expect(didUpgrade).toBe(true)

    const pubAfter = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    const upgradedJava = pubAfter.credentials.find((c) => c.id === 'cred-java-stub')
    expect(upgradedJava?.shortDescription).toContain('Structured Java programming course covering')
    expect(upgradedJava?.shortDescription.toLowerCase()).not.toContain('issued by')

    // Original flagship descriptions stay untouched
    const origAws = pubAfter.credentials.find((c) => c.id === 'cred-aws')
    const defaultAws = DEFAULT_PORTFOLIO.credentials.find((c) => c.id === 'cred-aws')
    expect(origAws?.shortDescription).toBe(defaultAws.description)

    // Idempotent second run does nothing
    expect(await upgradeBoilerplateCredentialDescriptions(env.DB)).toBe(false)
  })

  it('orders credentials strictly from most valuable to least valuable across domain, client, and API layers', async () => {
    const sampleCatalog = [
      {
        id: 'smm',
        title: 'Social Media Marketing',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Digital Marketing',
      },
      {
        id: 'html',
        title: 'HTML',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Web Development',
      },
      {
        id: 'firebase',
        title: 'Firebase',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Cloud & Infrastructure',
      },
      {
        id: 'cpp-adv',
        title: 'C++ Advanced Programming',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Programming Languages',
      },
      {
        id: 'it-basics',
        title: 'IT Basics',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'IT Fundamentals',
      },
      {
        id: 'dm-adv',
        title: 'Digital Marketing Advanced',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Digital Marketing',
      },
      {
        id: 'isc2-pre',
        title: 'ISC2 Course Pre-assessment Certificate',
        issuingOrganization: 'ISC2',
        credentialType: 'training_certificate',
        category: 'Cybersecurity',
        issueDate: '2024-07-05',
        verificationStatus: 'link_only',
      },
      {
        id: 'ml',
        title: 'Machine Learning',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Data & AI',
      },
      {
        id: 'java',
        title: 'Java Programming',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Programming Languages',
      },
      {
        id: 'cred-aws',
        title: 'AWS Certified Cloud Practitioner',
        issuingOrganization: 'Amazon Web Services',
        credentialType: 'professional_certification',
        category: 'CERTIFICATION',
        featured: true,
      },
      {
        id: 'eh',
        title: 'Ethical Hacking',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Cybersecurity',
      },
      {
        id: 'dm',
        title: 'Digital Marketing',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Digital Marketing',
      },
      {
        id: 'cred-degree',
        title: 'B.Sc. Software Engineering',
        issuingOrganization: 'American University of Nigeria',
        credentialType: 'degree',
        category: 'DEGREE',
        featured: true,
      },
      {
        id: 'css',
        title: 'CSS',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Web Development',
      },
      {
        id: 'cred-isc2',
        title: 'ISC2 Candidate',
        issuingOrganization: 'ISC2',
        credentialType: 'membership',
        category: 'MEMBERSHIP',
        featured: true,
      },
      {
        id: 'ds',
        title: 'Data Science',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Data & AI',
      },
      {
        id: 'ai',
        title: 'Artificial Intelligence',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        category: 'Data & AI',
      },
    ]

    const ranked = sortCredentialsByValue(sampleCatalog)
    expect(ranked.map((c) => c.title)).toEqual([
      'B.Sc. Software Engineering',
      'AWS Certified Cloud Practitioner',
      'ISC2 Candidate',
      'ISC2 Course Pre-assessment Certificate',
      'Machine Learning',
      'Artificial Intelligence',
      'Ethical Hacking',
      'Data Science',
      'Firebase',
      'C++ Advanced Programming',
      'Java Programming',
      'CSS',
      'HTML',
      'IT Basics',
      'Digital Marketing Advanced',
      'Digital Marketing',
      'Social Media Marketing',
    ])

    // Expired certification ranks below active equivalent
    const activeCert = {
      title: 'AWS Certified Cloud Practitioner',
      issuingOrganization: 'Amazon Web Services',
      credentialType: 'professional_certification',
      verificationStatus: 'verified',
    }
    const expiredCert = {
      ...activeCert,
      verificationStatus: 'expired',
      expiryDate: '2020-01-01',
    }
    expect(computeCredentialValueScore(expiredCert)).toBeLessThan(
      computeCredentialValueScore(activeCert)
    )

    // Collapsed top-4 window shows top 4 highest-value credentials
    const collapsed = getVisibleCredentialsWindow(ranked, {
      expanded: false,
      collapsedLimit: 4,
    })
    expect(collapsed.visibleItems.map((c) => c.title)).toEqual([
      'B.Sc. Software Engineering',
      'AWS Certified Cloud Practitioner',
      'ISC2 Candidate',
      'ISC2 Course Pre-assessment Certificate',
    ])

    // API /api/credentials returns credentials ordered by value even if a low-value course is published more recently
    const { env } = createTestEnv()
    await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    await env.DB.prepare(
      `INSERT INTO credentials (
        id, slug, official_title, public_title, issuing_organization, credential_type,
        category, short_description, full_description, publication_status, is_visible, deleted_at,
        published_at, created_at, updated_at
      ) VALUES
      ('cred-smm-new', 'smm-new', 'Social Media Marketing', 'Social Media Marketing', 'Programming Hub', 'course_completion', 'Digital Marketing', 'Social media strategy course covering audience engagement, content planning, distribution, and campaign metrics.', 'Social media strategy course.', 'published', 1, '', '2026-12-07T12:00:00Z', '2026-12-07T12:00:00Z', '2026-12-07T12:00:00Z'),
      ('cred-ai-older', 'ai-older', 'Artificial Intelligence', 'Artificial Intelligence', 'Programming Hub', 'course_completion', 'Data & AI', 'Introductory artificial intelligence course covering machine intelligence concepts, search reasoning, and automation.', 'Artificial intelligence course.', 'published', 1, '', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z')`
    ).run()

    const apiRes = await worker.fetch(
      new Request('https://sji.sjip.workers.dev/api/credentials'),
      env,
      ctx
    )
    const apiPayload = await apiRes.json()
    const titles = apiPayload.credentials.map((c) => c.title)
    expect(titles[0]).toBe('B.Sc. Software Engineering')
    expect(titles[1]).toBe('AWS Certified Cloud Practitioner')
    expect(titles.indexOf('Artificial Intelligence')).toBeLessThan(
      titles.indexOf('Social Media Marketing')
    )
  })

  it('automatically classifies, persists D1 display_order, and smart-ranks unseen future credentials', async () => {
    // 1. Generalized smart type inference for future credentials & micro-course guard
    const ckaMeta = inferSmartCredentialMetadata({
      filename: 'CKA_Certified_Kubernetes_Administrator_(CNCF).pdf',
      extractedText: 'Cloud Native Computing Foundation Certified Kubernetes Administrator',
    })
    expect(ckaMeta.credentialType).toBe('professional_certification')

    const secPlusMeta = inferSmartCredentialMetadata({
      filename: 'CompTIA_Security+_ce_Certificate.pdf',
      extractedText: 'CompTIA Security+ Certification',
    })
    expect(secPlusMeta.credentialType).toBe('professional_certification')

    const mscMeta = inferSmartCredentialMetadata({
      filename: 'M.Sc._Computer_Science_University_of_Oxford.pdf',
      extractedText: 'University of Oxford Master of Science in Computer Science',
    })
    expect(mscMeta.credentialType).toBe('degree')

    const deansMeta = inferSmartCredentialMetadata({
      filename: 'Deans_List_Certificate_of_Excellence_AUN.pdf',
      extractedText: 'American University of Nigeria Certificate of Excellence Dean List',
    })
    expect(deansMeta.credentialType).toBe('achievement')

    const microCourseMeta = inferSmartCredentialMetadata({
      filename: 'Java_Certification_Course_(Programming_Hub).pdf',
      extractedText: 'Programming Hub Certifies that Samuel completed Java Certification Course',
    })
    expect(microCourseMeta.credentialType).toBe('course_completion')

    // 2. Future catalog value ordering + bounded hybrid AI score guardrail
    const futureCatalog = sortCredentialsByValue([
      {
        id: 'future-rust',
        title: 'Rust Systems Programming',
        issuingOrganization: 'Coursera',
        credentialType: 'course_completion',
      },
      {
        id: 'future-genai',
        title: 'Generative AI with LLMs',
        issuingOrganization: 'DeepLearning.AI',
        credentialType: 'course_completion',
        aiValueScore: 95,
      },
      {
        id: 'future-istqb',
        title: 'ISTQB Certified Tester Foundation Level',
        issuingOrganization: 'ISTQB',
        credentialType: 'professional_certification',
      },
      {
        id: 'future-isc2-cc',
        title: 'ISC2 Certified in Cybersecurity (CC)',
        issuingOrganization: 'ISC2',
        credentialType: 'professional_certification',
      },
      {
        id: 'future-secplus',
        title: 'CompTIA Security+',
        issuingOrganization: 'CompTIA',
        credentialType: 'professional_certification',
      },
      {
        id: 'future-saa',
        title: 'AWS Certified Solutions Architect – Associate',
        issuingOrganization: 'Amazon Web Services',
        credentialType: 'professional_certification',
      },
      {
        id: 'future-cka',
        title: 'CKA Certified Kubernetes Administrator',
        issuingOrganization: 'Cloud Native Computing Foundation (CNCF)',
        credentialType: 'professional_certification',
      },
      {
        id: 'future-bsc',
        title: 'B.Sc. Software Engineering',
        issuingOrganization: 'American University of Nigeria',
        credentialType: 'degree',
      },
      {
        id: 'future-msc',
        title: 'M.Sc. Computer Science',
        issuingOrganization: 'University of Oxford',
        credentialType: 'degree',
      },
      {
        id: 'future-deans',
        title: "Dean's List Certificate of Excellence",
        issuingOrganization: 'American University of Nigeria',
        credentialType: 'achievement',
      },
      // Course with max AI score=100 still cannot jump over proctored cert or degree
      {
        id: 'future-inflated-course',
        title: 'Introductory HTML Workshop',
        issuingOrganization: 'Programming Hub',
        credentialType: 'course_completion',
        aiValueScore: 100,
      },
    ])

    const futureTitles = futureCatalog.map((c) => c.title)
    expect(futureTitles.indexOf('M.Sc. Computer Science')).toBe(0)
    expect(futureTitles.indexOf('B.Sc. Software Engineering')).toBe(1)
    expect(futureTitles.indexOf('CKA Certified Kubernetes Administrator')).toBeLessThan(
      futureTitles.indexOf('AWS Certified Solutions Architect – Associate')
    )
    expect(futureTitles.indexOf('CompTIA Security+')).toBeLessThan(
      futureTitles.indexOf("Dean's List Certificate of Excellence")
    )
    expect(futureTitles.indexOf("Dean's List Certificate of Excellence")).toBeLessThan(
      futureTitles.indexOf('Generative AI with LLMs')
    )
    expect(futureTitles.indexOf('Generative AI with LLMs')).toBeLessThan(
      futureTitles.indexOf('Rust Systems Programming')
    )
    expect(futureTitles.indexOf('ISTQB Certified Tester Foundation Level')).toBeLessThan(
      futureTitles.indexOf('Introductory HTML Workshop')
    )

    // 3. D1 automatic persistent display_order on import, manual POST, PATCH promotion & publish
    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    // Initial boot syncs sequential display_order (0, 1, 2...)
    const firstPub = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    expect(firstPub.credentials.map((c) => c.displayOrder)).toEqual(
      firstPub.credentials.map((_, idx) => idx)
    )

    // Manual future credential creation (higher than AWS CCP & ISC2) automatically receives exact smart slot!
    const manualRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials', {
        method: 'POST',
        cookie,
        body: {
          officialTitle: 'AWS Certified Solutions Architect – Associate',
          issuingOrganization: 'Amazon Web Services',
          credentialType: 'professional_certification',
          category: 'Cloud & Infrastructure',
          publicationStatus: 'published',
        },
      }),
      env,
      ctx
    )
    expect(manualRes.status).toBe(201)
    const manualJson = await manualRes.json()
    expect(manualJson.credential.displayOrder).toBe(1)

    // Import a future PDF draft and verify D1 automatically places it in smart order (NOT stuck at 99!)
    const futurePdf = makeValidPdfBytes('SAMUEL_JOHN-IBRO_RUST_SYSTEMS_COURSE')
    const pdfImportRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/pdf', {
        method: 'POST',
        cookie,
        body: {
          filename: 'CKA_Certified_Kubernetes_Administrator_(CNCF).pdf',
          pdfBase64: Buffer.from(futurePdf).toString('base64'),
          extractedText: 'Cloud Native Computing Foundation Certified Kubernetes Administrator',
        },
      }),
      env,
      ctx
    )
    expect(pdfImportRes.status).toBe(201)
    const importedCka = await pdfImportRes.json()

    // Admin list has CKA draft automatically placed ahead of SAA and CCP, with clean sequential display_order
    const adminListAfter = await (
      await worker.fetch(makeAdminRequest('/api/admin/credentials', { cookie }), env, ctx)
    ).json()
    const activeIds = adminListAfter.credentials.filter((c) => !c.deletedAt)
    expect(activeIds.map((c) => c.displayOrder)).toEqual(activeIds.map((_, idx) => idx))
    const ckaItem = activeIds.find((c) => c.id === importedCka.credentialId)
    const saaItem = activeIds.find((c) => c.id === manualJson.credential.id)
    expect(ckaItem.credentialType).toBe('professional_certification')
    expect(ckaItem.displayOrder).toBeLessThan(saaItem.displayOrder)

    // Promote a course draft via PATCH to M.Sc. degree -> D1 automatically moves it to #0 above B.Sc.
    const lowDraftRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials', {
        method: 'POST',
        cookie,
        body: {
          officialTitle: 'HTML Intro',
          issuingOrganization: 'Programming Hub',
          credentialType: 'course_completion',
          publicationStatus: 'draft',
        },
      }),
      env,
      ctx
    )
    const lowDraft = (await lowDraftRes.json()).credential
    expect(lowDraft.displayOrder).toBeGreaterThan(2)

    const patchRes = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${lowDraft.id}`, {
        method: 'PATCH',
        cookie,
        body: {
          officialTitle: 'M.Sc. Distributed Cloud Engineering',
          publicTitle: 'M.Sc. Distributed Cloud Engineering',
          issuingOrganization: 'University of Oxford',
          credentialType: 'degree',
        },
      }),
      env,
      ctx
    )
    expect(patchRes.status).toBe(200)
    const promoted = (await patchRes.json()).credential
    expect(promoted.displayOrder).toBe(0)

    // Publish promoted M.Sc. -> live public API returns sequential 0..N without 99 placeholders
    await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${lowDraft.id}/publish`, {
        method: 'POST',
        cookie,
      }),
      env,
      ctx
    )
    const finalPub = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    expect(finalPub.credentials[0].title).toBe('M.Sc. Distributed Cloud Engineering')
    expect(finalPub.credentials[1].title).toBe('B.Sc. Software Engineering')
    expect(finalPub.credentials[2].title).toBe('AWS Certified Solutions Architect – Associate')
    expect(finalPub.credentials[3].title).toBe('AWS Certified Cloud Practitioner')
    expect(finalPub.credentials.map((c) => c.displayOrder)).not.toContain(99)
  })

  it('builds spec-compliant compressed JPEG PDFs, preserves original SHA-256 deduplication, and exposes dual-tier progressive previews cleanly', async () => {
    // 1. Minimal valid 1x1 baseline JPEG bytes for PDF assembly test
    const tinyJpegBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
      0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
      0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
      0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
      0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29,
      0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32,
      0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
      0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x08, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
      0x7f, 0x00, 0xff, 0xd9,
    ])
    const builtPdf = buildCompressedPdfFromJpegPages([
      {
        jpegBytes: tinyJpegBytes,
        imgWidth: 1,
        imgHeight: 1,
        pageWidthPt: 1000,
        pageHeightPt: 707,
      },
    ])
    expect(new TextDecoder().decode(builtPdf.subarray(0, 8))).toBe('%PDF-1.4')

    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = pdfjs.getDocument({ data: new Uint8Array(builtPdf), disableWorkerRendering: true })
    const doc = await task.promise
    expect(doc.numPages).toBe(1)
    const p1 = await doc.getPage(1)
    const vp = p1.getViewport({ scale: 1 })
    expect(Math.round(vp.width)).toBe(1000)
    expect(Math.round(vp.height)).toBe(707)
    await task.destroy()

    // Pure geometry helpers
    expect(computeTargetDimensions(800, 600, 1600)).toEqual({ width: 800, height: 600, scale: 1 })
    expect(computeTargetDimensions(3200, 2400, 1600)).toEqual({ width: 1600, height: 1200, scale: 0.5 })
    expect(computePdfRenderWidth(792, 612, 1440).width).toBe(1440)
    expect(computePdfRenderWidth(1000, 707, 1440).width).toBe(1000)
    expect(replaceFilenameExtension('cert.png', 'webp')).toBe('cert.webp')

    // 2. End-to-end Worker API: dual-tier WebP previews, privacy, originalSha256 dedupe & /optimize-media
    const makeFakeWebpDataUrl = (tag) => {
      const payload = new TextEncoder().encode(`RIFF\x24\x00\x00\x00WEBP${tag}`)
      return `data:image/webp;base64,${Buffer.from(payload).toString('base64')}`
    }

    const { env, adminPassword } = createTestEnv()
    const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

    const rawLargePdf = makeValidPdfBytes(
      'AWS Solutions Architect Certificate ' + 'X'.repeat(4000)
    )
    const compressedPdf = makeValidPdfBytes('AWS Solutions Architect Certificate')
    const origSha = Buffer.from(
      await crypto.subtle.digest('SHA-256', rawLargePdf)
    ).toString('hex')

    const importRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/pdf', {
        method: 'POST',
        cookie,
        body: {
          filename: 'aws-architect.pdf',
          pdfBase64: Buffer.from(compressedPdf).toString('base64'),
          originalSha256: origSha,
          originalByteSize: rawLargePdf.byteLength,
          isCompressed: true,
          previewImageBase64: makeFakeWebpDataUrl('HD-PREVIEW-IMAGE-DATA'),
          thumbnailBase64: makeFakeWebpDataUrl('LOW-THUMB'),
          extractedText: 'AWS Certified Solutions Architect',
          pageCount: 1,
        },
      }),
      env,
      ctx
    )
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    expect(imported.status).toBe('imported')

    // Re-uploading the UNCOMPRESSED original file MUST still be flagged as an exact duplicate via original_sha256!
    const dupRes = await worker.fetch(
      makeAdminRequest('/api/admin/credentials/import/pdf', {
        method: 'POST',
        cookie,
        body: {
          filename: 'aws-architect-copy.pdf',
          pdfBase64: Buffer.from(rawLargePdf).toString('base64'),
        },
      }),
      env,
      ctx
    )
    expect(dupRes.status).toBe(201)
    const dupJson = await dupRes.json()
    expect(dupJson.status).toBe('duplicate')
    expect(dupJson.duplicateReason).toBe('exact_sha256')

    // While still a draft: PDF, HD preview, AND tiny thumbnail MUST all be strictly 403 private!
    const adminCred = (
      await (
        await worker.fetch(
          makeAdminRequest(`/api/admin/credentials/${imported.credentialId}`, { cookie }),
          env,
          ctx
        )
      ).json()
    ).credential
    expect(adminCred.document.isCompressed).toBe(true)
    expect(adminCred.document.originalByteSize).toBe(rawLargePdf.byteLength)
    expect(adminCred.document.previewImageUrl).toMatch(/^\/media\//)
    expect(adminCred.document.thumbnailUrl).toMatch(/^\/media\//)

    for (const privUrl of [
      `/media/${adminCred.document.mediaId}/${encodeURIComponent(adminCred.document.originalFilename)}`,
      adminCred.document.previewImageUrl,
      adminCred.document.thumbnailUrl,
    ]) {
      const blocked = await worker.fetch(
        new Request(`https://sji.sjip.workers.dev${privUrl}`),
        env,
        ctx
      )
      expect(blocked.status).toBe(403)
    }

    // Publish -> PDF, HD preview, and tiny thumbnail all become public (200) and exposed for progressive loading!
    const pubRes = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${imported.credentialId}/publish`, {
        method: 'POST',
        cookie,
      }),
      env,
      ctx
    )
    expect(pubRes.status).toBe(200)

    const pubList = await (
      await worker.fetch(new Request('https://sji.sjip.workers.dev/api/credentials'), env, ctx)
    ).json()
    const pubItem = pubList.credentials.find((c) => c.id === imported.credentialId)
    expect(pubItem.attachment.type).toBe('pdf')
    expect(pubItem.attachment.allowDownload).toBe(false)
    expect(pubItem.attachment.previewSrc).toBe(adminCred.document.previewImageUrl)
    expect(pubItem.attachment.thumbnailSrc).toBe(adminCred.document.thumbnailUrl)

    const resolved = resolveCredentialVisualSources(pubItem)
    expect(resolved.hasProgressiveImage).toBe(true)
    expect(resolved.needsPdfJsFallback).toBe(false)
    expect(resolved.lowSrc).toBe(adminCred.document.thumbnailUrl)
    expect(resolved.highSrc).toBe(adminCred.document.previewImageUrl)

    for (const pubUrl of [
      pubItem.attachment.src,
      pubItem.attachment.previewSrc,
      pubItem.attachment.thumbnailSrc,
    ]) {
      const okRes = await worker.fetch(
        new Request(`https://sji.sjip.workers.dev${pubUrl}`),
        env,
        ctx
      )
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get('CDN-Cache-Control')).toContain('immutable')
    }

    // 3. /optimize-media endpoint compresses an existing unoptimized published PDF & replaces old chunks cleanly
    const legacyRawPdf = makeValidPdfBytes('Legacy Large Cert ' + 'Z'.repeat(8000))
    const legacyUpload = await (
      await worker.fetch(
        makeAdminRequest('/api/admin/credentials/import/pdf', {
          method: 'POST',
          cookie,
          body: {
            filename: 'legacy-cert.pdf',
            pdfBase64: Buffer.from(legacyRawPdf).toString('base64'),
          },
        }),
        env,
        ctx
      )
    ).json()
    await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${legacyUpload.credentialId}/publish`, {
        method: 'POST',
        cookie,
      }),
      env,
      ctx
    )
    const beforeOpt = (
      await (
        await worker.fetch(
          makeAdminRequest(`/api/admin/credentials/${legacyUpload.credentialId}`, { cookie }),
          env,
          ctx
        )
      ).json()
    ).credential
    const oldMediaId = beforeOpt.document.mediaId
    expect(beforeOpt.document.needsOptimization).toBe(true)

    const smallerPdf = makeValidPdfBytes('Legacy Small Cert')
    const optRes = await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${legacyUpload.credentialId}/optimize-media`, {
        method: 'POST',
        cookie,
        body: {
          pdfBase64: Buffer.from(smallerPdf).toString('base64'),
          previewImageBase64: makeFakeWebpDataUrl('OPT-HD'),
          thumbnailBase64: makeFakeWebpDataUrl('OPT-LOW'),
          cardPreviewImageBase64: '',
        },
      }),
      env,
      ctx
    )
    expect(optRes.status).toBe(200)
    const afterOpt = (await optRes.json()).credential
    expect(afterOpt.document.byteSize).toBe(smallerPdf.byteLength)
    expect(afterOpt.document.originalByteSize).toBe(legacyRawPdf.byteLength)
    expect(afterOpt.document.mediaId).not.toBe(oldMediaId)
    expect(afterOpt.document.isCompressed).toBe(true)
    expect(afterOpt.document.needsOptimization).toBe(false)
    expect(afterOpt.documentPreviewUrl).toMatch(/^\/media\//)
    expect(afterOpt.documentThumbnailUrl).toMatch(/^\/media\//)

    // Old unused uncompressed media chunks were cleaned up (404) while new previews are public (200)
    const oldMediaRes = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev/media/${oldMediaId}/legacy-cert.pdf`),
      env,
      ctx
    )
    expect(oldMediaRes.status).toBe(404)
    const newThumbRes = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev${afterOpt.documentThumbnailUrl}`),
      env,
      ctx
    )
    expect(newThumbRes.status).toBe(200)

    // Flipping documentVisibility back to 'private' locks PDF + previews back down to 403
    await worker.fetch(
      makeAdminRequest(`/api/admin/credentials/${legacyUpload.credentialId}`, {
        method: 'PATCH',
        cookie,
        body: { documentVisibility: 'private' },
      }),
      env,
      ctx
    )
    const lockedThumbRes = await worker.fetch(
      new Request(`https://sji.sjip.workers.dev${afterOpt.documentThumbnailUrl}`),
      env,
      ctx
    )
    expect(lockedThumbRes.status).toBe(403)
  })

  it('edge-caches immutable public /media/ assets, never caches private media, and purges on lock/delete', async () => {
    const cacheStore = new Map()
    const deletedKeys = []
    const originalCaches = globalThis.caches
    globalThis.caches = {
      default: {
        async match(req) {
          const hit = cacheStore.get(req.url)
          return hit ? hit.clone() : undefined
        },
        async put(req, res) {
          cacheStore.set(req.url, res.clone())
        },
        async delete(req) {
          deletedKeys.push(req.url)
          return cacheStore.delete(req.url)
        },
      },
    }

    try {
      const { env, adminPassword } = createTestEnv()
      const { cookie } = await loginTestAdmin(worker, env, { password: adminPassword })

      const pdfBytes = makeValidPdfBytes('Edge Cache Test Cert')
      const makeWebp = (label) =>
        `data:image/webp;base64,${Buffer.from(`RIFF\x24\x00\x00\x00WEBP${label}`).toString('base64')}`

      const up = await (
        await worker.fetch(
          makeAdminRequest('/api/admin/credentials/import/pdf', {
            method: 'POST',
            cookie,
            body: {
              filename: 'edge-cache-test.pdf',
              pdfBase64: Buffer.from(pdfBytes).toString('base64'),
              previewImageBase64: makeWebp('HD-EDGE'),
              thumbnailBase64: makeWebp('LOW-EDGE'),
            },
          }),
          env,
          ctx
        )
      ).json()

      const draft = (
        await (
          await worker.fetch(
            makeAdminRequest(`/api/admin/credentials/${up.credentialId}`, { cookie }),
            env,
            ctx
          )
        ).json()
      ).credential

      // Draft media is private -> 403 and NEVER stored in edge cache
      const privRes = await worker.fetch(
        new Request(`https://sji.sjip.workers.dev${draft.document.thumbnailUrl}`),
        env,
        ctx
      )
      expect(privRes.status).toBe(403)
      expect(cacheStore.size).toBe(0)

      // Publish -> public thumbnail GET populates edge cache
      await worker.fetch(
        makeAdminRequest(`/api/admin/credentials/${up.credentialId}/publish`, {
          method: 'POST',
          cookie,
        }),
        env,
        ctx
      )

      const pendingPromises = []
      const waitCtx = { waitUntil: (p) => pendingPromises.push(p) }
      const pubUrl = `https://sji.sjip.workers.dev${draft.document.thumbnailUrl}`

      const firstRes = await worker.fetch(new Request(pubUrl), env, waitCtx)
      await Promise.all(pendingPromises)
      expect(firstRes.status).toBe(200)
      expect(cacheStore.size).toBe(1)

      // Second GET is served directly from edge cache (even if DB chunks weren't queried)
      const secondRes = await worker.fetch(new Request(pubUrl), env, waitCtx)
      expect(secondRes.status).toBe(200)
      expect(secondRes.headers.get('ETag')).toBe(firstRes.headers.get('ETag'))

      // Switching documentVisibility back to 'private' purges edge cache and returns 403
      pendingPromises.length = 0
      await worker.fetch(
        makeAdminRequest(`/api/admin/credentials/${up.credentialId}`, {
          method: 'PATCH',
          cookie,
          body: { documentVisibility: 'private' },
        }),
        env,
        waitCtx
      )
      await Promise.all(pendingPromises)
      expect(deletedKeys.length).toBeGreaterThan(0)
      expect(cacheStore.size).toBe(0)

      const afterLockRes = await worker.fetch(new Request(pubUrl), env, waitCtx)
      expect(afterLockRes.status).toBe(403)
    } finally {
      globalThis.caches = originalCaches
    }
  })
})
