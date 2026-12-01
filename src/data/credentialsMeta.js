export const CREDENTIAL_TYPES = [
  {
    value: 'professional_certification',
    label: 'Professional Certification',
    badgeLabel: 'CERTIFICATION',
  },
  {
    value: 'degree',
    label: 'Academic Degree',
    badgeLabel: 'DEGREE',
  },
  {
    value: 'course_completion',
    label: 'Course Completion Certificate',
    badgeLabel: 'COURSE COMPLETION',
  },
  {
    value: 'training_certificate',
    label: 'Training Certificate',
    badgeLabel: 'TRAINING',
  },
  {
    value: 'achievement',
    label: 'Certificate of Excellence / Achievement',
    badgeLabel: 'ACHIEVEMENT',
  },
  {
    value: 'membership',
    label: 'Professional Membership',
    badgeLabel: 'MEMBERSHIP',
  },
  {
    value: 'other',
    label: 'Other Credential',
    badgeLabel: 'CREDENTIAL',
  },
]

export const CREDENTIAL_TYPE_MAP = Object.fromEntries(
  CREDENTIAL_TYPES.map((t) => [t.value, t])
)

export const VALID_CREDENTIAL_TYPES = new Set(CREDENTIAL_TYPES.map((t) => t.value))

export const CREDENTIAL_VERIFICATION_STATUSES = [
  { value: 'verified', label: 'Verified' },
  { value: 'link_only', label: 'Verification Link Provided' },
  { value: 'unverified', label: 'Unverified / Pending' },
  { value: 'expired', label: 'Expired' },
]

export const VALID_VERIFICATION_STATUSES = new Set(
  CREDENTIAL_VERIFICATION_STATUSES.map((s) => s.value)
)

export const DOCUMENT_VISIBILITIES = [
  { value: 'private', label: 'Private (Admin Only)' },
  { value: 'public_preview', label: 'Public Preview (Inline View Only)' },
  { value: 'public_download', label: 'Public View & Download' },
]

export const VALID_DOCUMENT_VISIBILITIES = new Set(
  DOCUMENT_VISIBILITIES.map((v) => v.value)
)

export const CREDENTIAL_PUBLICATION_STATUSES = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
]

export const VALID_CREDENTIAL_PUBLICATION_STATUSES = new Set(
  CREDENTIAL_PUBLICATION_STATUSES.map((s) => s.value)
)

export function getCredentialTypeMeta(type) {
  return CREDENTIAL_TYPE_MAP[type] || CREDENTIAL_TYPE_MAP.other
}

export function isCredentialExpired(cred) {
  if (!cred?.expiryDate) return false
  const exp = String(cred.expiryDate).trim()
  if (!exp) return false
  const parsed = Date.parse(exp.length === 4 ? `${exp}-12-31` : exp.length === 7 ? `${exp}-28` : exp)
  if (Number.isNaN(parsed)) return false
  return parsed < Date.now()
}

export function formatCredentialDate(raw = '', precision = 'unknown') {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (/^\d{4}$/.test(trimmed) || precision === 'year') {
    return trimmed.slice(0, 4)
  }
  const match = trimmed.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
  if (!match) return trimmed
  const months = [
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
  const mIdx = Number(match[2]) - 1
  const monthName = months[mIdx] || match[2]
  if (match[3] && precision === 'day') {
    return `${Number(match[3])} ${monthName} ${match[1]}`
  }
  return `${monthName} ${match[1]}`
}
