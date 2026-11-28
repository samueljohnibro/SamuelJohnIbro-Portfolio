export const EXPERIENCE_CLASSIFICATIONS = [
  {
    value: 'current',
    label: 'Current Experience',
    shortLabel: 'Current',
    isConfirmed: true,
    isFuture: false,
  },
  {
    value: 'past',
    label: 'Past Experience',
    shortLabel: 'Completed',
    isConfirmed: true,
    isFuture: false,
  },
  {
    value: 'planned',
    label: 'Planned Experience',
    shortLabel: 'Planned',
    isConfirmed: false,
    isFuture: true,
  },
  {
    value: 'milestone',
    label: 'Upcoming Milestone',
    shortLabel: 'Milestone',
    isConfirmed: false,
    isFuture: true,
  },
]

export const ENGAGEMENT_TYPES = [
  { value: 'employment_full_time', label: 'Full-Time Employment' },
  { value: 'employment_part_time', label: 'Part-Time Employment' },
  { value: 'contract', label: 'Contract' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'internship', label: 'Internship' },
  { value: 'founder', label: 'Founder / Entrepreneurship' },
  { value: 'collaboration', label: 'Collaboration' },
  { value: 'volunteering', label: 'Volunteering' },
  { value: 'training', label: 'Training / Instruction' },
  { value: 'other', label: 'Other Engagement' },
]

export const WORK_MODES = [
  { value: 'unspecified', label: 'Unspecified' },
  { value: 'onsite', label: 'On-site' },
  { value: 'remote', label: 'Remote' },
  { value: 'hybrid', label: 'Hybrid' },
]

export const PUBLICATION_STATUSES = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
]

export const EXPERIENCE_ENGAGEMENT_TYPES = ENGAGEMENT_TYPES
export const EXPERIENCE_WORK_MODES = WORK_MODES
export const EXPERIENCE_PUBLICATION_STATUSES = PUBLICATION_STATUSES

export const VALID_CLASSIFICATIONS = new Set(
  EXPERIENCE_CLASSIFICATIONS.map((c) => c.value)
)
export const VALID_ENGAGEMENT_TYPES = new Set(
  ENGAGEMENT_TYPES.map((e) => e.value)
)
export const VALID_WORK_MODES = new Set(WORK_MODES.map((w) => w.value))
export const VALID_PUBLICATION_STATUSES = new Set(
  PUBLICATION_STATUSES.map((s) => s.value)
)

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function getClassificationMeta(value) {
  return (
    EXPERIENCE_CLASSIFICATIONS.find((c) => c.value === value) ||
    EXPERIENCE_CLASSIFICATIONS[1]
  )
}

export function getEngagementLabel(value, customLabel = '') {
  const custom = String(customLabel || '').trim()
  if (custom) return custom
  return (
    ENGAGEMENT_TYPES.find((e) => e.value === value)?.label || 'Verified Engagement'
  )
}

export function getWorkModeLabel(value) {
  if (!value || value === 'unspecified') return ''
  return WORK_MODES.find((w) => w.value === value)?.label || ''
}

export function isValidPartialDate(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed) return true
  if (/^\d{4}$/.test(trimmed)) return true
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) return true
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(trimmed)) {
    return true
  }
  return false
}

export function toComparableDateKey(raw, edge = 'start') {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (/^\d{4}$/.test(trimmed)) {
    return edge === 'end' ? `${trimmed}-12-31` : `${trimmed}-01-01`
  }
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    return edge === 'end' ? `${trimmed}-31` : `${trimmed}-01`
  }
  return trimmed
}

export function formatExperienceDate(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (/^\d{4}$/.test(trimmed)) return trimmed
  const ymMatch = trimmed.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
  if (!ymMatch) return trimmed
  const year = ymMatch[1]
  const monthIdx = Number(ymMatch[2]) - 1
  const month = MONTH_NAMES[monthIdx]
  if (!month) return trimmed
  return `${month} ${year}`
}

export function formatExperienceTimelineRange(exp) {
  if (!exp) return ''
  const cls = exp.classification || 'past'
  const isFuture = cls === 'planned' || cls === 'milestone'

  if (exp.dateDisplayOverride) {
    return exp.dateDisplayOverride
  }

  if (isFuture) {
    const expected = formatExperienceDate(exp.expectedStartDate || exp.startDate)
    const target = formatExperienceDate(exp.targetDate || exp.endDate)
    if (expected && target && expected !== target) {
      return `Expected ${expected} · Target ${target}`
    }
    if (expected) {
      return `Expected ${expected}`
    }
    if (target) {
      return `Target ${target}`
    }
    return exp.plannedStatusLabel || (cls === 'milestone' ? 'Upcoming Milestone' : 'Planned')
  }

  const start = formatExperienceDate(exp.startDate)
  const end = exp.isCurrent || cls === 'current'
    ? 'Present'
    : formatExperienceDate(exp.endDate)

  if (start && end) return `${start} – ${end}`
  if (start) return start
  if (end) return end
  return ''
}

export function formatBreakRange(brk) {
  if (!brk) return ''
  const start = formatExperienceDate(brk.startDate)
  const end = formatExperienceDate(brk.endDate)
  if (start && end) return `${start} – ${end}`
  if (start) return `From ${start}`
  if (end) return `Until ${end}`
  return ''
}

export function groupExperiencesForPublic(experiences = []) {
  const confirmed = []
  const planned = []
  const byProject = {}

  for (const exp of experiences) {
    if (!exp) continue
    const cls = exp.classification || 'past'
    if (cls === 'planned' || cls === 'milestone') {
      planned.push(exp)
    } else {
      confirmed.push(exp)
    }

    for (const rel of exp.projects || []) {
      if (!rel?.projectId) continue
      if (!byProject[rel.projectId]) {
        byProject[rel.projectId] = []
      }
      byProject[rel.projectId].push({
        id: exp.id,
        slug: exp.slug,
        title: exp.title,
        organization: exp.organization,
        classification: exp.classification,
        engagementType: exp.engagementType,
        engagementLabel: exp.engagementLabel,
        roleNote: rel.roleNote || '',
      })
    }
  }

  return { confirmed, planned, byProject }
}
