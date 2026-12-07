import { CREDENTIAL_TYPES, sortCredentialsByValue } from './credentialsMeta.js'

export const DEFAULT_COLLAPSED_CREDENTIALS_LIMIT = 4

const TYPE_FILTER_LABELS = {
  professional_certification: 'Certifications',
  degree: 'Degrees',
  course_completion: 'Courses',
  training_certificate: 'Training',
  achievement: 'Achievements',
  membership: 'Memberships',
  other: 'Other',
}

const TYPE_ECHO_CATEGORIES = new Set([
  'degree',
  'degrees',
  'certification',
  'certifications',
  'professional',
  'professional certification',
  'academic degree',
  'membership',
  'memberships',
  'professional membership',
  'training',
  'training certificate',
  'course completion',
  'course completion certificate',
  'achievement',
  'credential',
  'credentials',
  'technical credentials',
  'other',
  'other credential',
])

function normalizeTitleKey(item) {
  return String(item?.publicTitle || item?.officialTitle || item?.title || '')
    .trim()
    .toLowerCase()
}

/**
 * Merge legacy portfolio_state credentials attachments (e.g. cred-aws badge)
 * into relational credentials when relational rows lack preview images,
 * and fall back to visible legacy credentials when relational is empty.
 */
export function mergeCredentialsWithLegacyAttachments(
  relationalCredentials = [],
  legacyCredentials = []
) {
  const legacyList = Array.isArray(legacyCredentials)
    ? legacyCredentials.filter((item) => item && item.visible !== false)
    : []

  if (!Array.isArray(relationalCredentials) || relationalCredentials.length === 0) {
    return sortCredentialsByValue(legacyList)
  }

  const byId = new Map()
  const byTitle = new Map()
  for (const legacy of legacyList) {
    if (legacy.id) byId.set(legacy.id, legacy)
    const titleKey = normalizeTitleKey(legacy)
    if (titleKey) byTitle.set(titleKey, legacy)
  }

  const merged = relationalCredentials
    .filter((item) => item && item.visible !== false)
    .map((cred) => {
      if (cred.attachment?.src) return cred
      const legacyMatch =
        (cred.id && byId.get(cred.id)) || byTitle.get(normalizeTitleKey(cred))
      if (legacyMatch?.attachment?.src) {
        return {
          ...cred,
          attachment: legacyMatch.attachment,
        }
      }
      return cred
    })

  return sortCredentialsByValue(merged)
}

export function filterCredentialsBySearch(credentials = [], searchQuery = '') {
  const list = Array.isArray(credentials) ? credentials : []
  const q = String(searchQuery || '').trim().toLowerCase()
  if (!q) return list

  return list.filter((c) =>
    [
      c.title,
      c.publicTitle,
      c.officialTitle,
      c.institution,
      c.issuingOrganization,
      c.category,
      c.credentialTypeLabel,
      c.description,
      c.shortDescription,
      ...(Array.isArray(c.skills) ? c.skills : []),
      ...(Array.isArray(c.technologies) ? c.technologies : []),
      ...(Array.isArray(c.tags) ? c.tags : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q)
  )
}

/**
 * Compute deduplicated, non-empty smart filters from actual credentials.
 * Guarantees every rendered filter chip matches >= 1 credential.
 */
export function buildSmartCredentialFilters(credentials = []) {
  const list = Array.isArray(credentials) ? credentials : []

  const typeCounts = new Map()
  const categoryEntries = new Map()

  for (const cred of list) {
    const typeVal = String(cred?.credentialType || '').trim()
    if (typeVal) {
      typeCounts.set(typeVal, (typeCounts.get(typeVal) || 0) + 1)
    }

    const rawCat = String(cred?.category || '').trim()
    const catLower = rawCat.toLowerCase()
    if (rawCat && !TYPE_ECHO_CATEGORIES.has(catLower)) {
      const existing = categoryEntries.get(catLower)
      if (existing) {
        existing.count += 1
      } else {
        categoryEntries.set(catLower, {
          key: `category:${catLower}`,
          kind: 'category',
          value: catLower,
          label: rawCat,
          count: 1,
        })
      }
    }
  }

  const typeFilters = []
  for (const t of CREDENTIAL_TYPES) {
    const count = typeCounts.get(t.value) || 0
    if (count >= 1) {
      typeFilters.push({
        key: `type:${t.value}`,
        kind: 'type',
        value: t.value,
        label: TYPE_FILTER_LABELS[t.value] || t.label,
        count,
      })
    }
  }

  const categoryFilters = Array.from(categoryEntries.values())
    .filter((entry) => entry.count >= 1)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))

  const options = [...typeFilters, ...categoryFilters]
  const validKeys = new Set(['all', ...options.map((o) => o.key)])
  const discriminatingOptions = options.filter((o) => o.count < list.length)
  const shouldShowFilters =
    list.length >= 2 && discriminatingOptions.length >= 2

  return {
    allCount: list.length,
    typeFilters,
    categoryFilters,
    options,
    validKeys,
    shouldShowFilters,
  }
}

export function filterCredentialsBySelection(
  credentials = [],
  activeKey = 'all',
  searchQuery = ''
) {
  const searched = filterCredentialsBySearch(credentials, searchQuery)
  const key = String(activeKey || 'all')

  if (key.startsWith('type:')) {
    const targetType = key.slice(5)
    return searched.filter((c) => c.credentialType === targetType)
  }

  if (key.startsWith('category:')) {
    const targetCat = key.slice(9).toLowerCase()
    return searched.filter(
      (c) => String(c.category || '').trim().toLowerCase() === targetCat
    )
  }

  return searched
}

export function getVisibleCredentialsWindow(
  filteredCredentials = [],
  { expanded = false, collapsedLimit = DEFAULT_COLLAPSED_CREDENTIALS_LIMIT } = {}
) {
  const list = Array.isArray(filteredCredentials) ? filteredCredentials : []
  const hasOverflow = list.length > collapsedLimit
  const isExpanded = Boolean(expanded && hasOverflow)
  const visibleItems =
    isExpanded || !hasOverflow ? list : list.slice(0, collapsedLimit)
  const hiddenCount = Math.max(0, list.length - visibleItems.length)

  return {
    visibleItems,
    hasOverflow,
    hiddenCount,
    isExpanded,
    totalCount: list.length,
    collapsedLimit,
  }
}
