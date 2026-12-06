import {
  DEFAULT_PORTFOLIO,
  isProjectLive,
  isSafeMediaOrLinkUrl,
  resolveProjectLogo,
} from '../src/data/defaultPortfolio.js'
import {
  VALID_CLASSIFICATIONS,
  VALID_ENGAGEMENT_TYPES,
  VALID_PUBLICATION_STATUSES,
  VALID_WORK_MODES,
  getEngagementLabel,
  groupExperiencesForPublic,
  isValidPartialDate,
  toComparableDateKey,
} from '../src/data/experienceMeta.js'

const MAX_EXPERIENCE_ITEMS = 25
const MAX_EXPERIENCE_BREAKS = 15
const MAX_EXPERIENCE_LINKS = 10
const MAX_EXPERIENCE_MEDIA = 12
const MAX_EXPERIENCE_SKILLS = 40

function cleanSingleLine(value, maxLen) {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function cleanMultiline(value, maxLen) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen)
}

function parseJsonArraySafe(raw) {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function makeSlugBase(title, organization) {
  const raw = `${title || 'experience'}-${organization || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return raw || 'experience'
}

export async function ensureExperienceSchema(db) {
  if (!db) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS experiences (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        organization TEXT NOT NULL DEFAULT '',
        organization_logo_url TEXT NOT NULL DEFAULT '',
        organization_url TEXT NOT NULL DEFAULT '',
        engagement_type TEXT NOT NULL DEFAULT 'employment_full_time',
        engagement_label TEXT NOT NULL DEFAULT '',
        classification TEXT NOT NULL DEFAULT 'past',
        location TEXT NOT NULL DEFAULT '',
        work_mode TEXT NOT NULL DEFAULT 'unspecified',
        start_date TEXT NOT NULL DEFAULT '',
        end_date TEXT NOT NULL DEFAULT '',
        is_current INTEGER NOT NULL DEFAULT 0,
        expected_start_date TEXT NOT NULL DEFAULT '',
        target_date TEXT NOT NULL DEFAULT '',
        planned_status_label TEXT NOT NULL DEFAULT '',
        date_display_override TEXT NOT NULL DEFAULT '',
        short_description TEXT NOT NULL DEFAULT '',
        detailed_description TEXT NOT NULL DEFAULT '',
        responsibilities_json TEXT NOT NULL DEFAULT '[]',
        achievements_json TEXT NOT NULL DEFAULT '[]',
        skills_json TEXT NOT NULL DEFAULT '[]',
        media_json TEXT NOT NULL DEFAULT '[]',
        links_json TEXT NOT NULL DEFAULT '[]',
        display_order INTEGER NOT NULL DEFAULT 0,
        is_visible INTEGER NOT NULL DEFAULT 1,
        is_featured INTEGER NOT NULL DEFAULT 0,
        publication_status TEXT NOT NULL DEFAULT 'draft',
        deleted_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT NOT NULL DEFAULT ''
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_experiences_pub_vis_del ON experiences (publication_status, is_visible, deleted_at, display_order)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_experiences_classification ON experiences (classification, display_order)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS experience_breaks (
        id TEXT PRIMARY KEY,
        experience_id TEXT NOT NULL,
        label TEXT NOT NULL,
        explanation TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL DEFAULT '',
        end_date TEXT NOT NULL DEFAULT '',
        is_visible INTEGER NOT NULL DEFAULT 1,
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (experience_id) REFERENCES experiences(id) ON DELETE CASCADE
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_experience_breaks_exp ON experience_breaks (experience_id, display_order)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS experience_projects (
        experience_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        role_note TEXT NOT NULL DEFAULT '',
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        PRIMARY KEY (experience_id, project_id),
        FOREIGN KEY (experience_id) REFERENCES experiences(id) ON DELETE CASCADE
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_experience_projects_proj ON experience_projects (project_id, display_order)'
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS experience_revisions (
        id TEXT PRIMARY KEY,
        experience_id TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_experience_revisions_exp ON experience_revisions (experience_id, created_at DESC)'
    ),
  ])
}

/**
 * Seed verified draft starter records ONLY once on a fresh database using
 * strictly verified details already present in DEFAULT_PORTFOLIO.
 * They remain `draft` (never published automatically) so the owner reviews
 * dates and publishes explicitly via Admin Studio.
 */
export async function seedVerifiedDraftExperiencesIfFresh(db) {
  if (!db) return
  const flag = await db
    .prepare('SELECT value FROM internal_config WHERE key = ?')
    .bind('experiences_seeded_v1')
    .first()
  if (flag?.value) return

  const existingCount = await db
    .prepare('SELECT COUNT(*) AS count FROM experiences')
    .first()
  const now = new Date().toISOString()

  if (Number(existingCount?.count || 0) === 0) {
    const chomkaId = 'exp-chomkatech-founder'
    const trainingId = 'exp-management-edge-trainer'

    await db.batch([
      db.prepare(
        `INSERT INTO experiences (
          id, slug, title, organization, organization_logo_url, organization_url,
          engagement_type, engagement_label, classification, location, work_mode,
          start_date, end_date, is_current, expected_start_date, target_date,
          planned_status_label, date_display_override, short_description,
          detailed_description, responsibilities_json, achievements_json,
          skills_json, media_json, links_json, display_order, is_visible,
          is_featured, publication_status, deleted_at, created_at, updated_at,
          published_at
        ) VALUES (?, ?, ?, ?, '', '', 'founder', 'Founder', 'current', '', 'unspecified', '', '', 1, '', '', '', '', ?, ?, ?, '[]', ?, '[]', '[]', 0, 1, 1, 'draft', '', ?, ?, '')`
      ).bind(
        chomkaId,
        'founder-chomkatech',
        'Founder & Software Engineer',
        'chomkaTECH™',
        'Founder of chomkaTECH™, a software and technology company focused on building practical digital products and solutions.',
        'Through **chomkaTECH™**, I explore ideas, design and engineer digital products, and build software around real problems and real users across web, cloud, and audio-creative tools.',
        JSON.stringify([
          'Concept-to-production software design, development, testing, and iteration.',
          'Architecting digital products within the chomkaTECH™ ecosystem, including DF1.',
        ]),
        JSON.stringify([
          'TypeScript',
          'JavaScript',
          'React',
          'Hono',
          'Cloudflare Workers',
          'Cloudflare D1',
          'Flutter',
          'AWS',
          'AI',
          'Supabase',
          'QA',
        ]),
        now,
        now
      ),
      db.prepare(
        `INSERT INTO experience_projects (
          experience_id, project_id, role_note, display_order, created_at
        ) VALUES (?, 'df1', 'Flagship AI media restoration & utility platform', 0, ?)`
      ).bind(chomkaId, now),
      db.prepare(
        `INSERT INTO experience_projects (
          experience_id, project_id, role_note, display_order, created_at
        ) VALUES (?, 'orbit', 'Core ecosystem product in development', 1, ?)`
      ).bind(chomkaId, now),
      db.prepare(
        `INSERT INTO experience_projects (
          experience_id, project_id, role_note, display_order, created_at
        ) VALUES (?, 'studio', 'Cross-platform creative workspace in development', 2, ?)`
      ).bind(chomkaId, now),
      db.prepare(
        `INSERT INTO experiences (
          id, slug, title, organization, organization_logo_url, organization_url,
          engagement_type, engagement_label, classification, location, work_mode,
          start_date, end_date, is_current, expected_start_date, target_date,
          planned_status_label, date_display_override, short_description,
          detailed_description, responsibilities_json, achievements_json,
          skills_json, media_json, links_json, display_order, is_visible,
          is_featured, publication_status, deleted_at, created_at, updated_at,
          published_at
        ) VALUES (?, ?, ?, ?, '', '', 'training', 'Technical Trainer', 'past', '', 'onsite', '', '', 0, '', '', '', '', ?, ?, ?, '[]', ?, '[]', '[]', 1, 1, 0, 'draft', '', ?, ?, '')`
      ).bind(
        trainingId,
        'cloud-computing-trainer-management-edge',
        'Cloud Computing Trainer',
        'Management Edge LTD',
        DEFAULT_PORTFOLIO.training.description,
        'Delivered an AWS-focused cloud computing training session for Management Edge LTD staff, translating technical cloud concepts and AWS services into structured, practical learning material.',
        JSON.stringify([
          'Delivered AWS cloud computing concepts and practical training sessions for staff.',
          'Translated cloud architecture and AWS fundamentals into clear learning material.',
        ]),
        JSON.stringify(['AWS', 'Cloud Computing', 'Technical Communication']),
        now,
        now
      ),
    ])
  }

  await db
    .prepare(
      `INSERT OR IGNORE INTO internal_config (key, value, updated_at)
       VALUES ('experiences_seeded_v1', '1', ?)`
    )
    .bind(now)
    .run()
}

function serializeBreakRow(row) {
  return {
    id: row.id,
    experienceId: row.experience_id,
    label: row.label,
    explanation: row.explanation || '',
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    visible: Boolean(row.is_visible),
    displayOrder: Number(row.display_order || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function buildProjectMap(portfolioProjects = []) {
  const map = new Map()
  for (const p of portfolioProjects || []) {
    if (!p || !p.id) continue
    map.set(p.id, p)
  }
  return map
}

function serializeProjectRelation(relRow, projectMap, includeHiddenProjects = false) {
  const project = projectMap.get(relRow.project_id)
  if (!project) return null
  if (!includeHiddenProjects && project.visible === false) return null

  const liveUrl = project.liveUrl || project.url || ''
  const logo = resolveProjectLogo(project, liveUrl)

  return {
    projectId: relRow.project_id,
    roleNote: relRow.role_note || '',
    displayOrder: Number(relRow.display_order || 0),
    title: project.title,
    status: project.status,
    isLive: isProjectLive(project),
    liveUrl,
    logoSrc: logo?.src || '',
    logoCandidates: Array.isArray(logo?.candidates) ? logo.candidates : [],
    logoAlt: logo?.alt || `${project.title} logo`,
    tags: Array.isArray(project.tags) ? project.tags.slice(0, 4) : [],
  }
}

function serializeExperienceRow(
  row,
  breaks = [],
  projects = [],
  options = { admin: false }
) {
  const base = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    organization: row.organization || '',
    organizationLogoUrl: row.organization_logo_url || '',
    organizationUrl: row.organization_url || '',
    engagementType: row.engagement_type || 'employment_full_time',
    engagementLabel: getEngagementLabel(
      row.engagement_type,
      row.engagement_label
    ),
    rawEngagementLabel: row.engagement_label || '',
    classification: row.classification || 'past',
    location: row.location || '',
    workMode: row.work_mode || 'unspecified',
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    isCurrent: Boolean(row.is_current),
    expectedStartDate: row.expected_start_date || '',
    targetDate: row.target_date || '',
    plannedStatusLabel: row.planned_status_label || '',
    dateDisplayOverride: row.date_display_override || '',
    shortDescription: row.short_description || '',
    detailedDescription: row.detailed_description || '',
    responsibilities: parseJsonArraySafe(row.responsibilities_json),
    achievements: parseJsonArraySafe(row.achievements_json),
    skills: parseJsonArraySafe(row.skills_json),
    media: parseJsonArraySafe(row.media_json),
    links: parseJsonArraySafe(row.links_json),
    displayOrder: Number(row.display_order || 0),
    featured: Boolean(row.is_featured),
    breaks,
    projects,
    publishedAt: row.published_at || '',
  }

  if (options.admin) {
    return {
      ...base,
      visible: Boolean(row.is_visible),
      publicationStatus: row.publication_status || 'draft',
      deletedAt: row.deleted_at || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  return base
}

export async function readPublicExperiences(db, portfolioProjects = []) {
  if (!db) {
    return {
      experiences: [],
      confirmed: [],
      planned: [],
      byProject: {},
    }
  }

  await ensureExperienceSchema(db)

  const [expResult, breaksResult, projectsResult] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM experiences
         WHERE publication_status = 'published'
           AND is_visible = 1
           AND deleted_at = ''
         ORDER BY
           CASE classification
             WHEN 'current' THEN 0
             WHEN 'past' THEN 1
             WHEN 'planned' THEN 2
             ELSE 3
           END ASC,
           display_order ASC,
           start_date DESC,
           created_at DESC`
      )
      .all(),
    db
      .prepare(
        `SELECT b.*
         FROM experience_breaks b
         INNER JOIN experiences e ON e.id = b.experience_id
         WHERE e.publication_status = 'published'
           AND e.is_visible = 1
           AND e.deleted_at = ''
           AND b.is_visible = 1
         ORDER BY b.display_order ASC, b.start_date ASC`
      )
      .all(),
    db
      .prepare(
        `SELECT ep.*
         FROM experience_projects ep
         INNER JOIN experiences e ON e.id = ep.experience_id
         WHERE e.publication_status = 'published'
           AND e.is_visible = 1
           AND e.deleted_at = ''
         ORDER BY ep.display_order ASC`
      )
      .all(),
  ])

  const breaksByExp = new Map()
  for (const row of breaksResult?.results || []) {
    const list = breaksByExp.get(row.experience_id) || []
    list.push(serializeBreakRow(row))
    breaksByExp.set(row.experience_id, list)
  }

  const projectMap = buildProjectMap(portfolioProjects)
  const projectsByExp = new Map()
  for (const rel of projectsResult?.results || []) {
    const resolved = serializeProjectRelation(rel, projectMap, false)
    if (!resolved) continue
    const list = projectsByExp.get(rel.experience_id) || []
    list.push(resolved)
    projectsByExp.set(rel.experience_id, list)
  }

  const experiences = (expResult?.results || []).map((row) =>
    serializeExperienceRow(
      row,
      breaksByExp.get(row.id) || [],
      projectsByExp.get(row.id) || [],
      { admin: false }
    )
  )

  const grouped = groupExperiencesForPublic(experiences)
  return {
    experiences,
    ...grouped,
  }
}

async function readAdminExperiences(db, portfolioProjects = []) {
  await ensureExperienceSchema(db)
  await seedVerifiedDraftExperiencesIfFresh(db)

  const [expResult, breaksResult, projectsResult] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM experiences
         ORDER BY
           CASE WHEN deleted_at = '' THEN 0 ELSE 1 END ASC,
           display_order ASC,
           start_date DESC,
           created_at DESC`
      )
      .all(),
    db
      .prepare(
        'SELECT * FROM experience_breaks ORDER BY display_order ASC, start_date ASC'
      )
      .all(),
    db
      .prepare(
        'SELECT * FROM experience_projects ORDER BY display_order ASC'
      )
      .all(),
  ])

  const breaksByExp = new Map()
  for (const row of breaksResult?.results || []) {
    const list = breaksByExp.get(row.experience_id) || []
    list.push(serializeBreakRow(row))
    breaksByExp.set(row.experience_id, list)
  }

  const projectMap = buildProjectMap(portfolioProjects)
  const projectsByExp = new Map()
  for (const rel of projectsResult?.results || []) {
    const resolved = serializeProjectRelation(rel, projectMap, true)
    const fallbackItem = resolved || {
      projectId: rel.project_id,
      roleNote: rel.role_note || '',
      displayOrder: Number(rel.display_order || 0),
      title: `${rel.project_id} (Removed project)`,
      status: 'UNLINKED',
      isLive: false,
      liveUrl: '',
      logoSrc: '',
      logoAlt: '',
      tags: [],
      missing: true,
    }
    const list = projectsByExp.get(rel.experience_id) || []
    list.push(fallbackItem)
    projectsByExp.set(rel.experience_id, list)
  }

  const all = (expResult?.results || []).map((row) =>
    serializeExperienceRow(
      row,
      breaksByExp.get(row.id) || [],
      projectsByExp.get(row.id) || [],
      { admin: true }
    )
  )

  const active = all.filter((e) => !e.deletedAt)
  return {
    experiences: all,
    counts: {
      total: active.length,
      published: active.filter((e) => e.publicationStatus === 'published').length,
      draft: active.filter((e) => e.publicationStatus === 'draft').length,
      archived: active.filter((e) => e.publicationStatus === 'archived').length,
      planned: active.filter(
        (e) => e.classification === 'planned' || e.classification === 'milestone'
      ).length,
      trash: all.filter((e) => Boolean(e.deletedAt)).length,
    },
  }
}

async function readSingleAdminExperience(db, id, portfolioProjects = []) {
  const row = await db
    .prepare('SELECT * FROM experiences WHERE id = ?')
    .bind(id)
    .first()
  if (!row) return null

  const [breaksRes, projectsRes] = await Promise.all([
    db
      .prepare(
        'SELECT * FROM experience_breaks WHERE experience_id = ? ORDER BY display_order ASC, start_date ASC'
      )
      .bind(id)
      .all(),
    db
      .prepare(
        'SELECT * FROM experience_projects WHERE experience_id = ? ORDER BY display_order ASC'
      )
      .bind(id)
      .all(),
  ])

  const projectMap = buildProjectMap(portfolioProjects)
  const breaks = (breaksRes?.results || []).map(serializeBreakRow)
  const projects = (projectsRes?.results || []).map((rel) => {
    const resolved = serializeProjectRelation(rel, projectMap, true)
    return (
      resolved || {
        projectId: rel.project_id,
        roleNote: rel.role_note || '',
        displayOrder: Number(rel.display_order || 0),
        title: rel.project_id,
        status: 'UNLINKED',
        isLive: false,
        liveUrl: '',
        logoSrc: '',
        logoAlt: '',
        tags: [],
        missing: true,
      }
    )
  })

  return serializeExperienceRow(row, breaks, projects, { admin: true })
}

function validateAndNormalizeExperienceInput(body, portfolioProjects = []) {
  if (!body || typeof body !== 'object') {
    throw new Error('Invalid experience payload.')
  }

  const title = cleanSingleLine(body.title, 120)
  if (title.length < 2) {
    throw new Error('Position / role title is required (at least 2 characters).')
  }

  const organization = cleanSingleLine(body.organization, 120)
  const organizationLogoUrl = cleanSingleLine(body.organizationLogoUrl, 400)
  if (organizationLogoUrl && !isSafeMediaOrLinkUrl(organizationLogoUrl, false)) {
    throw new Error('Organization logo URL uses an unsafe protocol.')
  }

  const organizationUrl = cleanSingleLine(body.organizationUrl, 400)
  if (organizationUrl && !isSafeMediaOrLinkUrl(organizationUrl, false)) {
    throw new Error('Organization website URL uses an unsafe protocol.')
  }

  const engagementType = VALID_ENGAGEMENT_TYPES.has(body.engagementType)
    ? body.engagementType
    : 'employment_full_time'
  const rawEngagementLabel = cleanSingleLine(
    body.rawEngagementLabel ?? body.engagementLabel,
    60
  )

  const classification = VALID_CLASSIFICATIONS.has(body.classification)
    ? body.classification
    : 'past'
  const isFutureClassification =
    classification === 'planned' || classification === 'milestone'

  const location = cleanSingleLine(body.location, 100)
  const workMode = VALID_WORK_MODES.has(body.workMode)
    ? body.workMode
    : 'unspecified'

  const startDate = cleanSingleLine(body.startDate, 20)
  const endDate = cleanSingleLine(body.endDate, 20)
  const expectedStartDate = cleanSingleLine(body.expectedStartDate, 20)
  const targetDate = cleanSingleLine(body.targetDate, 20)
  const plannedStatusLabel = cleanSingleLine(body.plannedStatusLabel, 60)
  const dateDisplayOverride = cleanSingleLine(body.dateDisplayOverride, 80)

  for (const [label, dateVal] of [
    ['Start date', startDate],
    ['End date', endDate],
    ['Expected start date', expectedStartDate],
    ['Target date', targetDate],
  ]) {
    if (dateVal && !isValidPartialDate(dateVal)) {
      throw new Error(
        `${label} must use YYYY, YYYY-MM, or YYYY-MM-DD format.`
      )
    }
  }

  const isCurrent =
    !isFutureClassification &&
    (classification === 'current' || Boolean(body.isCurrent))
  const resolvedEndDate = isCurrent ? '' : endDate

  if (startDate && resolvedEndDate) {
    if (
      toComparableDateKey(resolvedEndDate, 'end') <
      toComparableDateKey(startDate, 'start')
    ) {
      throw new Error('End date cannot be earlier than start date.')
    }
  }

  if (expectedStartDate && targetDate) {
    if (
      toComparableDateKey(targetDate, 'end') <
      toComparableDateKey(expectedStartDate, 'start')
    ) {
      throw new Error('Target date cannot be earlier than expected start date.')
    }
  }

  const shortDescription = cleanMultiline(body.shortDescription, 500)
  const detailedDescription = cleanMultiline(body.detailedDescription, 5000)

  const responsibilities = (
    Array.isArray(body.responsibilities) ? body.responsibilities : []
  )
    .map((item) => cleanSingleLine(item, 280))
    .filter(Boolean)
    .slice(0, MAX_EXPERIENCE_ITEMS)

  const achievements = (
    Array.isArray(body.achievements) ? body.achievements : []
  )
    .map((item) => cleanSingleLine(item, 280))
    .filter(Boolean)
    .slice(0, MAX_EXPERIENCE_ITEMS)

  const skills = []
  const seenSkills = new Set()
  for (const rawSkill of Array.isArray(body.skills) ? body.skills : []) {
    const cleaned = cleanSingleLine(rawSkill, 60)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seenSkills.has(key)) continue
    seenSkills.add(key)
    skills.push(cleaned)
    if (skills.length >= MAX_EXPERIENCE_SKILLS) break
  }

  const media = (Array.isArray(body.media) ? body.media : [])
    .filter((m) => m && typeof m === 'object' && cleanSingleLine(m.src, 400))
    .slice(0, MAX_EXPERIENCE_MEDIA)
    .map((m, idx) => {
      const src = cleanSingleLine(m.src, 400)
      if (!isSafeMediaOrLinkUrl(src, false)) {
        throw new Error('Supporting media URL uses an unsafe protocol.')
      }
      const type =
        m.type === 'pdf' || /\.pdf(\?|$|#)/i.test(src) ? 'pdf' : 'image'
      return {
        id: cleanSingleLine(m.id, 60) || `exp-media-${idx + 1}`,
        type,
        src,
        caption: cleanSingleLine(m.caption, 140),
        alt: cleanSingleLine(m.alt, 140) || title,
      }
    })

  const links = (Array.isArray(body.links) ? body.links : [])
    .filter((l) => l && typeof l === 'object' && cleanSingleLine(l.url, 400))
    .slice(0, MAX_EXPERIENCE_LINKS)
    .map((l, idx) => {
      const url = cleanSingleLine(l.url, 400)
      if (!isSafeMediaOrLinkUrl(url, false)) {
        throw new Error('Reference link URL uses an unsafe protocol.')
      }
      return {
        id: cleanSingleLine(l.id, 60) || `exp-link-${idx + 1}`,
        label: cleanSingleLine(l.label, 80) || 'Reference',
        url,
      }
    })

  const rawBreaks = Array.isArray(body.breaks) ? body.breaks : []
  const breaks = rawBreaks
    .filter((b) => b && typeof b === 'object')
    .slice(0, MAX_EXPERIENCE_BREAKS)
    .map((b, idx) => {
      const label = cleanSingleLine(b.label, 80)
      if (!label) {
        throw new Error(`Break period #${idx + 1} requires a label.`)
      }
      const bStart = cleanSingleLine(b.startDate, 20)
      const bEnd = cleanSingleLine(b.endDate, 20)
      if ((bStart && !isValidPartialDate(bStart)) || (bEnd && !isValidPartialDate(bEnd))) {
        throw new Error(`Break "${label}" has an invalid date format.`)
      }
      if (
        bStart &&
        bEnd &&
        toComparableDateKey(bEnd, 'end') < toComparableDateKey(bStart, 'start')
      ) {
        throw new Error(`Break "${label}" end date cannot precede its start date.`)
      }
      if (startDate && bStart) {
        if (
          toComparableDateKey(bStart, 'start') <
          toComparableDateKey(startDate, 'start')
        ) {
          throw new Error(
            `Break "${label}" starts before the parent experience start date.`
          )
        }
      }
      if (resolvedEndDate && bEnd) {
        if (
          toComparableDateKey(bEnd, 'end') >
          toComparableDateKey(resolvedEndDate, 'end')
        ) {
          throw new Error(
            `Break "${label}" ends after the parent experience end date.`
          )
        }
      }
      return {
        id:
          cleanSingleLine(b.id, 64) ||
          crypto.randomUUID().replace(/-/g, ''),
        label,
        explanation: cleanMultiline(b.explanation, 500),
        startDate: bStart,
        endDate: bEnd,
        visible: b.visible !== false,
        displayOrder: idx,
      }
    })

  const validProjectIds = new Set(
    (portfolioProjects || []).map((p) => p?.id).filter(Boolean)
  )
  const rawProjects = Array.isArray(body.projects) ? body.projects : []
  const seenProjects = new Set()
  const projects = []
  for (const item of rawProjects) {
    const projectId = cleanSingleLine(
      typeof item === 'string' ? item : item?.projectId || item?.id,
      80
    )
    if (!projectId || seenProjects.has(projectId)) continue
    if (!validProjectIds.has(projectId)) {
      throw new Error(`Referenced project "${projectId}" does not exist.`)
    }
    seenProjects.add(projectId)
    projects.push({
      projectId,
      roleNote: cleanSingleLine(
        typeof item === 'object' ? item.roleNote : '',
        160
      ),
      displayOrder: projects.length,
    })
  }

  const publicationStatus = VALID_PUBLICATION_STATUSES.has(
    body.publicationStatus
  )
    ? body.publicationStatus
    : 'draft'

  const displayOrder = Number.isFinite(Number(body.displayOrder))
    ? Math.max(0, Math.round(Number(body.displayOrder)))
    : 0

  return {
    title,
    organization,
    organizationLogoUrl,
    organizationUrl,
    engagementType,
    rawEngagementLabel,
    classification,
    location,
    workMode,
    startDate,
    endDate: resolvedEndDate,
    isCurrent,
    expectedStartDate,
    targetDate,
    plannedStatusLabel,
    dateDisplayOverride,
    shortDescription,
    detailedDescription,
    responsibilities,
    achievements,
    skills,
    media,
    links,
    breaks,
    projects,
    displayOrder,
    visible: body.visible !== false,
    featured: Boolean(body.featured),
    publicationStatus,
  }
}

async function createUniqueSlug(db, title, organization, excludeId = '') {
  const base = makeSlugBase(title, organization)
  let candidate = base
  for (let i = 0; i < 20; i += 1) {
    const row = await db
      .prepare('SELECT id FROM experiences WHERE slug = ?')
      .bind(candidate)
      .first()
    if (!row || row.id === excludeId) return candidate
    candidate = `${base}-${i + 2}`
  }
  return `${base}-${Date.now().toString(36)}`
}

async function recordRevisionSnapshot(db, experienceId, snapshotObj, changeSummary) {
  const revId = crypto.randomUUID().replace(/-/g, '')
  const now = new Date().toISOString()
  await db
    .prepare(
      `INSERT INTO experience_revisions (id, experience_id, snapshot_json, change_summary, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(
      revId,
      experienceId,
      JSON.stringify(snapshotObj),
      cleanSingleLine(changeSummary, 160) || 'Saved update',
      now
    )
    .run()
}

export async function handlePublicExperienceRoutes(request, env, url) {
  if (url.pathname === '/api/experiences' && request.method === 'GET') {
    if (!env.DB) {
      return {
        handled: true,
        status: 200,
        body: {
          experiences: [],
          confirmed: [],
          planned: [],
          byProject: {},
          storageAvailable: false,
        },
      }
    }

    const row = await env.DB.prepare(
      'SELECT data_json FROM portfolio_state WHERE id = 1'
    )
      .first()
      .catch(() => null)
    let projects = DEFAULT_PORTFOLIO.projects
    if (row?.data_json) {
      try {
        const parsed = JSON.parse(row.data_json)
        if (Array.isArray(parsed?.projects)) projects = parsed.projects
      } catch {
        // fallback to default projects
      }
    }

    const result = await readPublicExperiences(env.DB, projects)
    return {
      handled: true,
      status: 200,
      body: {
        ...result,
        storageAvailable: true,
      },
    }
  }

  return { handled: false }
}

export async function handleAdminExperienceRoutes(
  request,
  env,
  url,
  ctx,
  { jsonResponse, readPortfolioFromDb, purgePublicEdgeCache }
) {
  const path = url.pathname

  if (!path.startsWith('/api/admin/experiences')) {
    return null
  }

  const portfolioResult = await readPortfolioFromDb(env)
  const portfolioProjects = portfolioResult?.data?.projects || []

  if (path === '/api/admin/experiences' && request.method === 'GET') {
    const payload = await readAdminExperiences(env.DB, portfolioProjects)
    return jsonResponse(payload)
  }

  if (path === '/api/admin/experiences' && request.method === 'POST') {
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    let data
    try {
      data = validateAndNormalizeExperienceInput(body, portfolioProjects)
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const id = crypto.randomUUID().replace(/-/g, '')
    const slug = await createUniqueSlug(dbOrEnv(env), data.title, data.organization)
    const now = new Date().toISOString()
    const publishedAt = data.publicationStatus === 'published' ? now : ''

    const statements = [
      env.DB.prepare(
        `INSERT INTO experiences (
          id, slug, title, organization, organization_logo_url, organization_url,
          engagement_type, engagement_label, classification, location, work_mode,
          start_date, end_date, is_current, expected_start_date, target_date,
          planned_status_label, date_display_override, short_description,
          detailed_description, responsibilities_json, achievements_json,
          skills_json, media_json, links_json, display_order, is_visible,
          is_featured, publication_status, deleted_at, created_at, updated_at,
          published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
      ).bind(
        id,
        slug,
        data.title,
        data.organization,
        data.organizationLogoUrl,
        data.organizationUrl,
        data.engagementType,
        data.rawEngagementLabel,
        data.classification,
        data.location,
        data.workMode,
        data.startDate,
        data.endDate,
        data.isCurrent ? 1 : 0,
        data.expectedStartDate,
        data.targetDate,
        data.plannedStatusLabel,
        data.dateDisplayOverride,
        data.shortDescription,
        data.detailedDescription,
        JSON.stringify(data.responsibilities),
        JSON.stringify(data.achievements),
        JSON.stringify(data.skills),
        JSON.stringify(data.media),
        JSON.stringify(data.links),
        data.displayOrder,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.publicationStatus,
        now,
        now,
        publishedAt
      ),
      ...data.breaks.map((brk) =>
        env.DB.prepare(
          `INSERT INTO experience_breaks (
            id, experience_id, label, explanation, start_date, end_date,
            is_visible, display_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          brk.id,
          id,
          brk.label,
          brk.explanation,
          brk.startDate,
          brk.endDate,
          brk.visible ? 1 : 0,
          brk.displayOrder,
          now,
          now
        )
      ),
      ...data.projects.map((rel) =>
        env.DB.prepare(
          `INSERT INTO experience_projects (
            experience_id, project_id, role_note, display_order, created_at
          ) VALUES (?, ?, ?, ?, ?)`
        ).bind(id, rel.projectId, rel.roleNote, rel.displayOrder, now)
      ),
    ]

    await env.DB.batch(statements)
    const created = await readSingleAdminExperience(env.DB, id, portfolioProjects)
    await recordRevisionSnapshot(
      env.DB,
      id,
      created,
      `Created (${created.publicationStatus})`
    )

    if (created.publicationStatus === 'published') {
      purgePublicEdgeCache(url.origin, env, ctx)
    }

    return jsonResponse({ ok: true, experience: created }, 201)
  }

  if (path === '/api/admin/experiences/reorder' && request.method === 'PUT') {
    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const orderedIds = Array.isArray(body?.orderedIds)
      ? body.orderedIds.map((id) => cleanSingleLine(id, 64)).filter(Boolean)
      : []

    if (orderedIds.length === 0) {
      return jsonResponse({ error: 'orderedIds array is required.' }, 400)
    }

    const now = new Date().toISOString()
    await env.DB.batch(
      orderedIds.map((id, idx) =>
        env.DB.prepare(
          'UPDATE experiences SET display_order = ?, updated_at = ? WHERE id = ?'
        ).bind(idx, now, id)
      )
    )

    purgePublicEdgeCache(url.origin, env, ctx)
    const payload = await readAdminExperiences(env.DB, portfolioProjects)
    return jsonResponse({ ok: true, ...payload })
  }

  const revListMatch = path.match(
    /^\/api\/admin\/experiences\/([a-zA-Z0-9-]+)\/revisions$/
  )
  if (revListMatch && request.method === 'GET') {
    const expId = revListMatch[1]
    const { results } = await env.DB.prepare(
      `SELECT id, experience_id, snapshot_json, change_summary, created_at
       FROM experience_revisions
       WHERE experience_id = ?
       ORDER BY created_at DESC
       LIMIT 40`
    )
      .bind(expId)
      .all()

    const revisions = (results || []).map((r) => {
      let snapshot
      try {
        snapshot = JSON.parse(r.snapshot_json)
      } catch {
        snapshot = null
      }
      return {
        id: r.id,
        experienceId: r.experience_id,
        changeSummary: r.change_summary,
        createdAt: r.created_at,
        snapshot,
      }
    })

    return jsonResponse({ revisions })
  }

  const restoreMatch = path.match(
    /^\/api\/admin\/experiences\/([a-zA-Z0-9-]+)\/restore\/([a-zA-Z0-9-]+)$/
  )
  if (restoreMatch && request.method === 'POST') {
    const [, expId, revId] = restoreMatch
    const revRow = await env.DB.prepare(
      'SELECT * FROM experience_revisions WHERE id = ? AND experience_id = ?'
    )
      .bind(revId, expId)
      .first()
    if (!revRow) {
      return jsonResponse({ error: 'Revision not found.' }, 404)
    }

    let snapshot
    try {
      snapshot = JSON.parse(revRow.snapshot_json)
    } catch {
      return jsonResponse({ error: 'Corrupt revision snapshot.' }, 400)
    }

    const existing = await readSingleAdminExperience(
      env.DB,
      expId,
      portfolioProjects
    )
    if (!existing) {
      return jsonResponse({ error: 'Experience entry no longer exists.' }, 404)
    }

    const validProjectIds = new Set(
      portfolioProjects.map((p) => p?.id).filter(Boolean)
    )
    const filteredSnapshot = {
      ...snapshot,
      projects: (snapshot.projects || []).filter((p) =>
        validProjectIds.has(p.projectId)
      ),
    }

    let data
    try {
      data = validateAndNormalizeExperienceInput(
        filteredSnapshot,
        portfolioProjects
      )
    } catch (err) {
      return jsonResponse({ error: err.message }, 400)
    }

    const now = new Date().toISOString()
    const publishedAt =
      data.publicationStatus === 'published'
        ? snapshot.publishedAt || now
        : existing.publishedAt || ''

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE experiences
         SET title = ?, organization = ?, organization_logo_url = ?, organization_url = ?,
             engagement_type = ?, engagement_label = ?, classification = ?, location = ?,
             work_mode = ?, start_date = ?, end_date = ?, is_current = ?,
             expected_start_date = ?, target_date = ?, planned_status_label = ?,
             date_display_override = ?, short_description = ?, detailed_description = ?,
             responsibilities_json = ?, achievements_json = ?, skills_json = ?,
             media_json = ?, links_json = ?, display_order = ?, is_visible = ?,
             is_featured = ?, publication_status = ?, deleted_at = '',
             updated_at = ?, published_at = ?
         WHERE id = ?`
      ).bind(
        data.title,
        data.organization,
        data.organizationLogoUrl,
        data.organizationUrl,
        data.engagementType,
        data.rawEngagementLabel,
        data.classification,
        data.location,
        data.workMode,
        data.startDate,
        data.endDate,
        data.isCurrent ? 1 : 0,
        data.expectedStartDate,
        data.targetDate,
        data.plannedStatusLabel,
        data.dateDisplayOverride,
        data.shortDescription,
        data.detailedDescription,
        JSON.stringify(data.responsibilities),
        JSON.stringify(data.achievements),
        JSON.stringify(data.skills),
        JSON.stringify(data.media),
        JSON.stringify(data.links),
        data.displayOrder,
        data.visible ? 1 : 0,
        data.featured ? 1 : 0,
        data.publicationStatus,
        now,
        publishedAt,
        expId
      ),
      env.DB.prepare('DELETE FROM experience_breaks WHERE experience_id = ?').bind(
        expId
      ),
      env.DB.prepare('DELETE FROM experience_projects WHERE experience_id = ?').bind(
        expId
      ),
      ...data.breaks.map((brk) =>
        env.DB.prepare(
          `INSERT INTO experience_breaks (
            id, experience_id, label, explanation, start_date, end_date,
            is_visible, display_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID().replace(/-/g, ''),
          expId,
          brk.label,
          brk.explanation,
          brk.startDate,
          brk.endDate,
          brk.visible ? 1 : 0,
          brk.displayOrder,
          now,
          now
        )
      ),
      ...data.projects.map((rel) =>
        env.DB.prepare(
          `INSERT INTO experience_projects (
            experience_id, project_id, role_note, display_order, created_at
          ) VALUES (?, ?, ?, ?, ?)`
        ).bind(expId, rel.projectId, rel.roleNote, rel.displayOrder, now)
      ),
    ])

    const restored = await readSingleAdminExperience(
      env.DB,
      expId,
      portfolioProjects
    )
    await recordRevisionSnapshot(
      env.DB,
      expId,
      restored,
      `Restored revision from ${revRow.created_at.slice(0, 10)}`
    )

    purgePublicEdgeCache(url.origin, env, ctx)
    return jsonResponse({ ok: true, experience: restored })
  }

  const statusMatch = path.match(
    /^\/api\/admin\/experiences\/([a-zA-Z0-9-]+)\/status$/
  )
  if (statusMatch && request.method === 'PATCH') {
    const expId = statusMatch[1]
    const existing = await readSingleAdminExperience(
      env.DB,
      expId,
      portfolioProjects
    )
    if (!existing) {
      return jsonResponse({ error: 'Experience not found.' }, 404)
    }

    let body
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
    }

    const now = new Date().toISOString()
    let nextStatus = existing.publicationStatus
    let nextVisible = existing.visible
    let nextDeletedAt = existing.deletedAt
    let summary = 'Updated status'

    if (body?.restoreFromTrash === true) {
      nextDeletedAt = ''
      nextStatus = 'draft'
      summary = 'Restored from trash (as draft)'
    }
    if (VALID_PUBLICATION_STATUSES.has(body?.publicationStatus)) {
      nextStatus = body.publicationStatus
      summary = `Status changed to ${nextStatus}`
    }
    if (typeof body?.visible === 'boolean') {
      nextVisible = body.visible
      summary = nextVisible ? 'Marked visible' : 'Marked hidden'
    }

    const publishedAt =
      nextStatus === 'published'
        ? existing.publishedAt || now
        : existing.publishedAt || ''

    await env.DB.prepare(
      `UPDATE experiences
       SET publication_status = ?, is_visible = ?, deleted_at = ?,
           updated_at = ?, published_at = ?
       WHERE id = ?`
    )
      .bind(
        nextStatus,
        nextVisible ? 1 : 0,
        nextDeletedAt,
        now,
        publishedAt,
        expId
      )
      .run()

    const updated = await readSingleAdminExperience(
      env.DB,
      expId,
      portfolioProjects
    )
    await recordRevisionSnapshot(env.DB, expId, updated, summary)
    purgePublicEdgeCache(url.origin, env, ctx)

    return jsonResponse({ ok: true, experience: updated })
  }

  const itemMatch = path.match(/^\/api\/admin\/experiences\/([a-zA-Z0-9-]+)$/)
  if (itemMatch) {
    const expId = itemMatch[1]

    if (request.method === 'GET') {
      const exp = await readSingleAdminExperience(
        env.DB,
        expId,
        portfolioProjects
      )
      if (!exp) {
        return jsonResponse({ error: 'Experience not found.' }, 404)
      }
      return jsonResponse({ experience: exp })
    }

    if (request.method === 'PUT') {
      const existing = await readSingleAdminExperience(
        env.DB,
        expId,
        portfolioProjects
      )
      if (!existing) {
        return jsonResponse({ error: 'Experience not found.' }, 404)
      }

      let body
      try {
        body = await request.json()
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400)
      }

      let data
      try {
        data = validateAndNormalizeExperienceInput(body, portfolioProjects)
      } catch (err) {
        return jsonResponse({ error: err.message }, 400)
      }

      const slug = await createUniqueSlug(
        env.DB,
        data.title,
        data.organization,
        expId
      )
      const now = new Date().toISOString()
      const publishedAt =
        data.publicationStatus === 'published'
          ? existing.publishedAt || now
          : existing.publishedAt || ''

      await env.DB.batch([
        env.DB.prepare(
          `UPDATE experiences
           SET slug = ?, title = ?, organization = ?, organization_logo_url = ?,
               organization_url = ?, engagement_type = ?, engagement_label = ?,
               classification = ?, location = ?, work_mode = ?, start_date = ?,
               end_date = ?, is_current = ?, expected_start_date = ?, target_date = ?,
               planned_status_label = ?, date_display_override = ?, short_description = ?,
               detailed_description = ?, responsibilities_json = ?, achievements_json = ?,
               skills_json = ?, media_json = ?, links_json = ?, display_order = ?,
               is_visible = ?, is_featured = ?, publication_status = ?,
               updated_at = ?, published_at = ?
           WHERE id = ?`
        ).bind(
          slug,
          data.title,
          data.organization,
          data.organizationLogoUrl,
          data.organizationUrl,
          data.engagementType,
          data.rawEngagementLabel,
          data.classification,
          data.location,
          data.workMode,
          data.startDate,
          data.endDate,
          data.isCurrent ? 1 : 0,
          data.expectedStartDate,
          data.targetDate,
          data.plannedStatusLabel,
          data.dateDisplayOverride,
          data.shortDescription,
          data.detailedDescription,
          JSON.stringify(data.responsibilities),
          JSON.stringify(data.achievements),
          JSON.stringify(data.skills),
          JSON.stringify(data.media),
          JSON.stringify(data.links),
          data.displayOrder,
          data.visible ? 1 : 0,
          data.featured ? 1 : 0,
          data.publicationStatus,
          now,
          publishedAt,
          expId
        ),
        env.DB.prepare('DELETE FROM experience_breaks WHERE experience_id = ?').bind(
          expId
        ),
        env.DB.prepare('DELETE FROM experience_projects WHERE experience_id = ?').bind(
          expId
        ),
        ...data.breaks.map((brk) =>
          env.DB.prepare(
            `INSERT INTO experience_breaks (
              id, experience_id, label, explanation, start_date, end_date,
              is_visible, display_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            brk.id,
            expId,
            brk.label,
            brk.explanation,
            brk.startDate,
            brk.endDate,
            brk.visible ? 1 : 0,
            brk.displayOrder,
            now,
            now
          )
        ),
        ...data.projects.map((rel) =>
          env.DB.prepare(
            `INSERT INTO experience_projects (
              experience_id, project_id, role_note, display_order, created_at
            ) VALUES (?, ?, ?, ?, ?)`
          ).bind(expId, rel.projectId, rel.roleNote, rel.displayOrder, now)
        ),
      ])

      const updated = await readSingleAdminExperience(
        env.DB,
        expId,
        portfolioProjects
      )
      await recordRevisionSnapshot(
        env.DB,
        expId,
        updated,
        cleanSingleLine(body.changeSummary, 160) ||
          `Updated (${updated.publicationStatus})`
      )

      if (
        updated.publicationStatus === 'published' ||
        existing.publicationStatus === 'published'
      ) {
        purgePublicEdgeCache(url.origin, env, ctx)
      }

      return jsonResponse({ ok: true, experience: updated })
    }

    if (request.method === 'DELETE') {
      const existing = await readSingleAdminExperience(
        env.DB,
        expId,
        portfolioProjects
      )
      if (!existing) {
        return jsonResponse({ error: 'Experience not found.' }, 404)
      }

      const permanent = url.searchParams.get('permanent') === 'true'
      if (permanent) {
        if (!existing.deletedAt) {
          return jsonResponse(
            { error: 'Move entry to trash before permanently deleting.' },
            400
          )
        }
        await env.DB.batch([
          env.DB.prepare('DELETE FROM experience_breaks WHERE experience_id = ?').bind(
            expId
          ),
          env.DB.prepare('DELETE FROM experience_projects WHERE experience_id = ?').bind(
            expId
          ),
          env.DB.prepare('DELETE FROM experience_revisions WHERE experience_id = ?').bind(
            expId
          ),
          env.DB.prepare('DELETE FROM experiences WHERE id = ?').bind(expId),
        ])
        purgePublicEdgeCache(url.origin, env, ctx)
        return jsonResponse({ ok: true, permanentlyDeleted: true })
      }

      const now = new Date().toISOString()
      await env.DB.prepare(
        `UPDATE experiences
         SET deleted_at = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(now, now, expId)
        .run()

      const updated = await readSingleAdminExperience(
        env.DB,
        expId,
        portfolioProjects
      )
      await recordRevisionSnapshot(env.DB, expId, updated, 'Moved to trash')
      purgePublicEdgeCache(url.origin, env, ctx)

      return jsonResponse({ ok: true, softDeleted: true, experience: updated })
    }
  }

  return jsonResponse({ error: 'Experience API route not found.' }, 404)
}

function dbOrEnv(env) {
  return env.DB
}
