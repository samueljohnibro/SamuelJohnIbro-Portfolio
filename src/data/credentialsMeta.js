export const CREDENTIAL_TYPES = [
  {
    value: 'degree',
    label: 'Academic Degree',
    badgeLabel: 'DEGREE',
  },
  {
    value: 'professional_certification',
    label: 'Professional Certification',
    badgeLabel: 'CERTIFICATION',
  },
  {
    value: 'membership',
    label: 'Professional Membership',
    badgeLabel: 'MEMBERSHIP',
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
    value: 'course_completion',
    label: 'Course Completion Certificate',
    badgeLabel: 'COURSE COMPLETION',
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

const DEFAULT_OWNER_NAME_PATTERNS = [
  'samuel\\s+silachomka\\s+john[\\s_-]*ibro',
  'samuel\\s+s\\.?\\s+john[\\s_-]*ibro',
  'john[\\s_-]*ibro\\s+samuel(?:\\s+silachomka)?',
  'samuel\\s+john[\\s_-]*ibro',
  'john[\\s_-]*ibro',
  'silachomka',
  'samuel',
]

const KNOWN_ISSUERS = [
  { pattern: /\bprogramming[\s_-]*hub\b/i, name: 'Programming Hub' },
  { pattern: /\b(amazon\s+web\s+services|aws)\b/i, name: 'Amazon Web Services (AWS)' },
  { pattern: /\bisc2\b|\(isc\)\s*2|\(isc\)²/i, name: 'ISC2' },
  { pattern: /\bamerican\s+university\s+of\s+nigeria\b|\baun\b/i, name: 'American University of Nigeria' },
  { pattern: /\bmanagement\s+edge\b/i, name: 'Management Edge LTD' },
  { pattern: /\bfreecodecamp\b/i, name: 'freeCodeCamp' },
  { pattern: /\bcoursera\b/i, name: 'Coursera' },
  { pattern: /\budemy\b/i, name: 'Udemy' },
  { pattern: /\bsololearn\b/i, name: 'SoloLearn' },
  { pattern: /\bdatacamp\b/i, name: 'DataCamp' },
  { pattern: /\bgreat\s+learning\b/i, name: 'Great Learning' },
  { pattern: /\bsimplilearn\b/i, name: 'Simplilearn' },
  { pattern: /\blinkedin\s+learning\b/i, name: 'LinkedIn Learning' },
  { pattern: /\bcisco\b/i, name: 'Cisco' },
  { pattern: /\bmicrosoft\b/i, name: 'Microsoft' },
  { pattern: /\bgoogle\b/i, name: 'Google' },
  { pattern: /\bibm\b/i, name: 'IBM' },
  { pattern: /\boracle\b/i, name: 'Oracle' },
  { pattern: /\bmeta\b/i, name: 'Meta' },
  { pattern: /\balx\b/i, name: 'ALX' },
  { pattern: /\balison\b/i, name: 'Alison' },
  { pattern: /\bdeeplearning\.ai\b/i, name: 'DeepLearning.AI' },
]

const TECH_ACRONYM_MAP = {
  ai: 'AI',
  ml: 'ML',
  aws: 'AWS',
  isc2: 'ISC2',
  html: 'HTML',
  css: 'CSS',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  ui: 'UI',
  ux: 'UX',
  it: 'IT',
  sql: 'SQL',
  nosql: 'NoSQL',
  api: 'API',
  rest: 'REST',
  graphql: 'GraphQL',
  qa: 'QA',
  sdlc: 'SDLC',
  php: 'PHP',
  ios: 'iOS',
  devops: 'DevOps',
  'ci/cd': 'CI/CD',
  'c++': 'C++',
  'c#': 'C#',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  reactjs: 'React',
  nextjs: 'Next.js',
}

const LOWER_CONNECTORS = new Set(['and', 'or', 'of', 'for', 'with', 'in', 'on', 'to', 'the', 'a', 'an'])

const MONTH_NAME_MAP = {
  january: '01',
  jan: '01',
  february: '02',
  feb: '02',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  may: '05',
  june: '06',
  jun: '06',
  july: '07',
  jul: '07',
  august: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  october: '10',
  oct: '10',
  november: '11',
  nov: '11',
  december: '12',
  dec: '12',
}

function parseFlexibleDateMatches(text = '') {
  const dates = []
  const str = String(text || '')

  // Match "DD Month YYYY" (e.g. "05 July, 2024")
  const dmyRe = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec),?\s+(20\d{2}|19\d{2})\b/gi
  let m
  while ((m = dmyRe.exec(str)) !== null) {
    const mon = MONTH_NAME_MAP[m[2].toLowerCase()]
    if (mon) dates.push(`${m[3]}-${mon}-${String(m[1]).padStart(2, '0')}`)
  }

  // Match "Month DD, YYYY" (e.g. "June 29, 2024")
  const mdyRe = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(20\d{2}|19\d{2})\b/gi
  while ((m = mdyRe.exec(str)) !== null) {
    const mon = MONTH_NAME_MAP[m[1].toLowerCase()]
    if (mon) dates.push(`${m[3]}-${mon}-${String(m[2]).padStart(2, '0')}`)
  }

  // Match numeric US "M/D/YYYY" (e.g. "7/9/2023" or "5/31/2023")
  const slashRe = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2}|19\d{2})\b/g
  while ((m = slashRe.exec(str)) !== null) {
    const n1 = Number(m[1])
    const n2 = Number(m[2])
    const mon = n1 <= 12 ? n1 : n2 <= 12 ? n2 : 0
    const day = n1 <= 12 ? n2 : n1
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      dates.push(`${m[3]}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
    }
  }

  return [...new Set(dates)].sort()
}

export function isReadableExtractedText(text = '') {
  const s = String(text || '').trim()
  if (s.length < 15) return false
  const total = s.length
  const printableWord = (s.match(/[A-Za-z0-9\s.,:;()/@\-']/g) || []).length
  const weirdSymbols = (s.match(/[\\^~`{}[\]|<>]/g) || []).length
  const alphaWords = (s.match(/\b[A-Za-z]{3,}\b/g) || []).length
  return printableWord / total >= 0.85 && weirdSymbols / total < 0.05 && alphaWords >= 3
}

function smartTitleCase(phrase = '') {
  const normalized = String(phrase || '')
    .replace(/\bui[\s/_-]+ux\b/gi, 'UI/UX')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return ''

  const words = normalized.split(' ')
  return words
    .map((word, idx) => {
      if (word.includes('/')) {
        return word
          .split('/')
          .map((seg) => TECH_ACRONYM_MAP[seg.toLowerCase()] || seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase())
          .join('/')
      }
      const lower = word.toLowerCase()
      if (TECH_ACRONYM_MAP[lower]) return TECH_ACRONYM_MAP[lower]
      if (idx > 0 && idx < words.length - 1 && LOWER_CONNECTORS.has(lower)) {
        return lower
      }
      if (/^[A-Za-z0-9+#.-]+$/.test(word)) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
      }
      return word
    })
    .join(' ')
    .replace(/\bUi\/Ux\b/g, 'UI/UX')
}

function classifyCredentialTopic(title = '') {
  const t = title.toLowerCase()
  if (/cybersecurity|ethical hacking|isc2|security|network security/.test(t)) {
    return {
      category: 'Cybersecurity',
      skills: t.includes('ethical hacking')
        ? ['Ethical Hacking', 'Cybersecurity', 'Vulnerability Assessment']
        : ['Cybersecurity', 'Security Fundamentals', 'Risk & Compliance'],
    }
  }
  if (/\baws\b|cloud|firebase/.test(t)) {
    return {
      category: 'Cloud & Infrastructure',
      skills: t.includes('firebase')
        ? ['Firebase', 'Cloud Backend', 'Realtime Databases']
        : ['AWS', 'Cloud Computing', 'Cloud Architecture'],
    }
  }
  if (/artificial intelligence|\bai\b|machine learning|data science|big data/.test(t)) {
    return {
      category: 'Data & AI',
      skills: t.includes('machine learning')
        ? ['Machine Learning', 'Predictive Modeling', 'Python']
        : t.includes('data science')
          ? ['Data Science', 'Data Analysis', 'Statistics']
          : t.includes('big data')
            ? ['Big Data Analytics', 'Data Processing', 'Analytics']
            : ['Artificial Intelligence', 'AI Concepts', 'Automation'],
    }
  }
  if (/flutter|dart|kotlin|android|ios/.test(t)) {
    return {
      category: 'Mobile Development',
      skills: t.includes('flutter')
        ? ['Flutter', 'Dart', 'Cross-Platform Mobile']
        : t.includes('kotlin')
          ? ['Kotlin', 'Mobile Development', 'JVM']
          : ['Dart', 'Programming', 'Mobile Development'],
    }
  }
  if (/html|css|javascript|react|typescript|ui\/ux|web/.test(t)) {
    return {
      category: t.includes('ui/ux') ? 'Design & Product' : 'Web Development',
      skills: t.includes('ui/ux')
        ? ['UI/UX Design', 'User Experience', 'Interface Prototyping']
        : t.includes('javascript')
          ? ['JavaScript', 'Web Development', 'Frontend Engineering']
          : t.includes('css')
            ? ['CSS', 'Responsive Design', 'Web Styling']
            : ['HTML', 'Web Markup', 'Semantic Web'],
    }
  }
  if (/digital marketing|social media marketing/.test(t)) {
    return {
      category: 'Digital Marketing',
      skills: t.includes('social media')
        ? ['Social Media Marketing', 'Audience Growth', 'Digital Strategy']
        : ['Digital Marketing', 'Campaign Strategy', 'Analytics'],
    }
  }
  if (/\bpython\b|\bjava\b|c\+\+|programming|software engineering|\bit basics\b/.test(t)) {
    return {
      category: t.includes('software engineering')
        ? 'Software Engineering'
        : t.includes('it basics')
          ? 'IT Fundamentals'
          : 'Programming Languages',
      skills: t.includes('python')
        ? ['Python', 'Programming', 'Problem Solving']
        : t.includes('java')
          ? ['Java', 'Object-Oriented Programming']
          : t.includes('c++')
            ? ['C++', 'Memory & Systems Programming']
            : t.includes('software engineering')
              ? ['Software Engineering', 'SDLC', 'Architecture']
              : ['Programming Fundamentals', 'Computer Science Basics'],
    }
  }
  return { category: 'Technical Credentials', skills: [] }
}

export const FLAGSHIP_CREDENTIAL_STYLE_EXAMPLES = [
  {
    title: 'B.Sc. Software Engineering',
    credentialType: 'degree',
    description:
      "Bachelor's degree in Software Engineering with a focus on software development, systems, and engineering fundamentals.",
  },
  {
    title: 'AWS Certified Cloud Practitioner',
    credentialType: 'professional_certification',
    description:
      'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.',
  },
  {
    title: 'ISC2 Candidate',
    credentialType: 'membership',
    description:
      'Professional cybersecurity pathway supporting continued development in security and technology practices.',
  },
  {
    title: 'Java Programming',
    credentialType: 'course_completion',
    description:
      'Structured Java programming course covering object-oriented design, data types, control flow, and core syntax.',
  },
  {
    title: 'ISC2 Course Pre-assessment Certificate',
    credentialType: 'training_certificate',
    description:
      'Foundational cybersecurity readiness training covering security principles, risk concepts, and access control.',
  },
]

const BOILERPLATE_DESC_PATTERNS = [
  /\bissued by\b/i,
  /\bcredential\.?$/i,
  /^(?:this certificate|awarded to|certificate of|validates that|samuel\b)/i,
  /\bsuccessfully completed all requirements\b/i,
]

export function isBoilerplateCredentialDescription(text = '') {
  const s = String(text || '').trim()
  if (!s || s.length < 45) return true
  if (s.length < 130 && /\bissued by\b/i.test(s)) return true
  return BOILERPLATE_DESC_PATTERNS.some((re) => re.test(s))
}

const DOMAIN_FLAGSHIP_DESCRIPTIONS = [
  {
    test: (t) => /isc2.*pre-assessment|pre-assessment.*isc2|\bpre-assessment\b/i.test(t),
    desc: 'Foundational cybersecurity readiness training covering security principles, risk concepts, and access control.',
  },
  {
    test: (t) => /\bethical hacking\b/i.test(t),
    desc: 'Practical cybersecurity course covering reconnaissance, vulnerability assessment, threat vectors, and defense basics.',
  },
  {
    test: (t) => /\bcertified cloud practitioner\b/i.test(t),
    desc: 'Foundational AWS certification covering cloud concepts, services, security, architecture, and pricing.',
  },
  {
    test: (t) => /\baws\b|\bcloud essentials\b/i.test(t),
    desc: 'Introductory AWS cloud course covering core compute, storage, networking, billing, and cloud architecture basics.',
  },
  {
    test: (t) => /\bjava advanced\b/i.test(t),
    desc: 'Advanced Java programming course covering concurrency, collections, generics, and object-oriented system design.',
  },
  {
    test: (t) => /\bjava\b/i.test(t) && !/javascript/i.test(t),
    desc: 'Structured Java programming course covering object-oriented design, data types, control flow, and core syntax.',
  },
  {
    test: (t) => /\bartificial intelligence\b|\bai\b/i.test(t),
    desc: 'Introductory artificial intelligence course covering machine intelligence concepts, search reasoning, and automation.',
  },
  {
    test: (t) => /\bmachine learning\b/i.test(t),
    desc: 'Applied machine learning course covering supervised models, feature engineering, evaluation metrics, and Python.',
  },
  {
    test: (t) => /\bdata science\b/i.test(t),
    desc: 'Foundational data science course covering data wrangling, exploratory analysis, statistics, and predictive insights.',
  },
  {
    test: (t) => /\bbig data\b/i.test(t),
    desc: 'Core big data course covering distributed data processing frameworks, large-scale storage, and analytics pipelines.',
  },
  {
    test: (t) => /\bpython\b/i.test(t),
    desc: 'Foundational Python programming course covering core syntax, data structures, functions, and automation scripting.',
  },
  {
    test: (t) => /\bc\+\+\s*advanced\b/i.test(t),
    desc: 'Advanced C++ programming course covering memory management, templates, pointers, and object-oriented design.',
  },
  {
    test: (t) => /\bc\+\+\b/i.test(t),
    desc: 'Foundational C++ programming course covering structured logic, memory concepts, functions, and standard libraries.',
  },
  {
    test: (t) => /\bflutter\b/i.test(t),
    desc: 'Cross-platform mobile development course covering Dart widgets, reactive UI state, layouts, and app navigation.',
  },
  {
    test: (t) => /\bdart\b/i.test(t),
    desc: 'Structured Dart programming course covering strong typing, asynchronous futures, collections, and application logic.',
  },
  {
    test: (t) => /\bkotlin\b/i.test(t),
    desc: 'Modern Kotlin programming course covering null safety, functional idioms, coroutines, and Android fundamentals.',
  },
  {
    test: (t) => /\bui[\s/]*ux\b/i.test(t),
    desc: 'Product design course covering user research, wireframing, interaction flows, and accessible interface systems.',
  },
  {
    test: (t) => /\bhtml\s*advanced\b/i.test(t),
    desc: 'Advanced HTML course covering semantic markup, accessible forms, media embedding, and modern web structure.',
  },
  {
    test: (t) => /\bhtml\b/i.test(t),
    desc: 'Core HTML course covering semantic document structure, elements, forms, links, and accessible web markup.',
  },
  {
    test: (t) => /\bcss\b/i.test(t),
    desc: 'Structured CSS course covering responsive layouts, flexbox, grid architecture, typography, and modern styling.',
  },
  {
    test: (t) => /\btypescript\b/i.test(t),
    desc: 'Structured TypeScript course covering static typing, interfaces, generics, and maintainable JavaScript architecture.',
  },
  {
    test: (t) => /\bjavascript\b/i.test(t),
    desc: 'Core JavaScript course covering DOM manipulation, asynchronous workflows, functions, and interactive web logic.',
  },
  {
    test: (t) => /\breact\b/i.test(t),
    desc: 'Frontend engineering course covering React components, hooks, state management, and modular UI composition.',
  },
  {
    test: (t) => /\bfirebase\b/i.test(t),
    desc: 'Cloud backend course covering Firebase authentication, realtime NoSQL databases, hosting, and app integration.',
  },
  {
    test: (t) => /\bcybersecurity\b|\bsecurity\b/i.test(t),
    desc: 'Foundational cybersecurity course covering core security controls, threat awareness, networking, and risk mitigation.',
  },
  {
    test: (t) => /\bsql\b|\bdatabase/i.test(t),
    desc: 'Structured database course covering relational schema design, SQL queries, joins, aggregation, and data modeling.',
  },
  {
    test: (t) => /\bsocial media marketing\b/i.test(t),
    desc: 'Social media strategy course covering audience engagement, content planning, distribution, and campaign metrics.',
  },
  {
    test: (t) => /\bdigital marketing\b/i.test(t),
    desc: 'Digital marketing course covering audience strategy, search visibility, campaign analytics, and online growth.',
  },
  {
    test: (t) => /\bit basics\b/i.test(t),
    desc: 'Foundational IT course covering hardware architecture, operating systems, core networking, and troubleshooting.',
  },
  {
    test: (t) => /\bprogramming fundamentals\b/i.test(t),
    desc: 'Core programming course covering computational logic, algorithms, control structures, and problem solving.',
  },
  {
    test: (t) => /\bsoftware engineering\b/i.test(t),
    desc: 'Software engineering program focusing on system design, development workflows, testing, and engineering fundamentals.',
  },
]

export function buildFlagshipCredentialDescription({
  title = '',
  credentialType = 'course_completion',
  category = '',
  skills = [],
} = {}) {
  const cleanTitle = String(title || '').trim()
  for (const entry of DOMAIN_FLAGSHIP_DESCRIPTIONS) {
    if (entry.test(cleanTitle)) {
      return entry.desc
    }
  }

  const subject = cleanTitle
    .replace(/\b(course|certificate|certification|completion|training|foundational|advanced)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim() || category || 'technical'

  const topicList = (Array.isArray(skills) ? skills : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 3)

  const focusPhrase =
    topicList.length >= 2
      ? `${topicList.join(', ')}, and applied fundamentals`
      : category
        ? `${category.toLowerCase()} concepts, workflows, and applied fundamentals`
        : 'core principles, practical techniques, and applied problem solving'

  if (credentialType === 'degree') {
    return `Academic degree in ${subject} with a focus on ${focusPhrase}.`
  }
  if (credentialType === 'professional_certification') {
    return `Industry certification in ${subject} validating ${focusPhrase}.`
  }
  if (credentialType === 'training_certificate') {
    return `Focused ${subject} training covering ${focusPhrase}.`
  }
  if (credentialType === 'membership') {
    return `Professional ${subject} pathway supporting continued growth in ${focusPhrase}.`
  }
  if (credentialType === 'achievement') {
    return `Recognition credential in ${subject} highlighting ${focusPhrase}.`
  }
  return `Structured ${subject} course covering ${focusPhrase}.`
}

/**
 * Cleanly infer title, issuing organization, credential type, category, and grounded dates/IDs
 * from a certificate filename and readable extracted text — without keeping personal owner names
 * or hallucinating unverified metadata.
 */
export function inferSmartCredentialMetadata({
  filename = '',
  extractedText = '',
  ownerNames = [],
} = {}) {
  const readableText = isReadableExtractedText(extractedText) ? String(extractedText).trim() : ''
  const namePatterns = [
    ...DEFAULT_OWNER_NAME_PATTERNS,
    ...ownerNames
      .filter((n) => typeof n === 'string' && n.trim().length >= 3)
      .map((n) => n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')),
  ]

  // 1. Clean raw filename stem
  let stem = String(filename || '')
    .replace(/\.pdf$/i, '')
    .replace(/\s*(?:\(\d+\)|\[\d+\]|[-_]\s*copy)\s*$/gi, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // Strip holder names (case-insensitive)
  for (const pat of namePatterns) {
    stem = stem.replace(new RegExp(`\\b${pat}\\b`, 'gi'), ' ')
  }
  stem = stem
    .replace(/^[\s\-–—_:,|]+/, '')
    .replace(/[\s\-–—_:,|]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()

  // Extract trailing parenthetical issuer marker e.g. "(PROGRAMMING HUB)" or "(AWS)"
  let issuerFromParen = ''
  const parenMatch = stem.match(/\(([^()]{2,60})\)\s*$/)
  if (parenMatch) {
    const inside = parenMatch[1].trim()
    if (!/^\d+$/.test(inside)) {
      issuerFromParen = inside
      stem = stem.slice(0, parenMatch.index).trim()
    }
  }

  // Determine canonical issuer from parenthetical, stem, or readable PDF text
  let issuingOrganization = ''
  const issuerCandidates = [issuerFromParen, stem, readableText].filter(Boolean)
  for (const candidate of issuerCandidates) {
    const matched = KNOWN_ISSUERS.find((entry) => entry.pattern.test(candidate))
    if (matched) {
      issuingOrganization = matched.name
      break
    }
  }
  if (!issuingOrganization && issuerFromParen) {
    issuingOrganization = smartTitleCase(issuerFromParen)
  }

  // Clean trailing filler words when not meaningful title
  stem = stem
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/\s+(certificate|certification)$/i, (full, word, offset, str) => {
      // Keep e.g. "AWS Course Completion Certificate" intact only if nothing more specific in text;
      // strip generic trailing "certificate" after "AWS Certified Cloud Practitioner certificate"
      if (str.slice(0, offset).trim().split(/\s+/).length >= 3) return ''
      return full
    })
    .trim()

  // 2. Check readable PDF text for more authoritative course/certificate titles
  let titleFromText = ''
  if (readableText) {
    if (/aws\s+certified\s+cloud\s+practitioner/i.test(readableText)) {
      titleFromText = 'AWS Certified Cloud Practitioner'
    } else {
      const completedMatch = readableText.match(
        /successfully\s+completed\s+(.{4,100}?)(?:\s+on\s+\d{1,2}\/\d{1,2}\/\d{4}|\s+powered\s+by|[\r\n]|$)/i
      )
      if (completedMatch) {
        let extractedCourse = completedMatch[1].trim()
        if (/^all\s+requirements\s+for\s+/i.test(extractedCourse)) {
          extractedCourse = extractedCourse.replace(/^all\s+requirements\s+for\s+/i, '').trim()
          if (issuingOrganization === 'ISC2' && /^course\s+pre-assessment$/i.test(extractedCourse)) {
            titleFromText = 'ISC2 Course Pre-assessment Certificate'
          } else {
            titleFromText = smartTitleCase(extractedCourse)
          }
        } else {
          titleFromText = extractedCourse
        }
      }
    }
  }

  // 3. Refine cleaned filename stem into authoritative portfolio title
  let cleanTitle = titleFromText || smartTitleCase(stem)

  if (!titleFromText) {
    const lower = cleanTitle.toLowerCase()
    if (lower === 'fundamentals' && issuingOrganization === 'Programming Hub') {
      cleanTitle = 'Programming Fundamentals'
    } else if (lower === 'ui/ux' || lower === 'ui ux') {
      cleanTitle = 'UI/UX Design'
    } else if (['python', 'java', 'dart', 'kotlin'].includes(lower)) {
      cleanTitle = `${smartTitleCase(lower)} Programming`
    } else if (lower === 'java advanced') {
      cleanTitle = 'Java Advanced Programming'
    } else if (lower === 'c++ advanced') {
      cleanTitle = 'C++ Advanced Programming'
    } else if (lower === 'flutter') {
      cleanTitle = 'Flutter App Development'
    } else if (lower === 'isc2 certificate of completion') {
      cleanTitle = 'ISC2 Certificate of Completion'
    } else if (lower === 'aws course completion certificate') {
      cleanTitle = 'AWS Cloud Course Completion Certificate'
    }
  }

  if (!cleanTitle) {
    cleanTitle = issuingOrganization ? `${issuingOrganization} Certificate` : 'Verified Technical Certificate'
  }

  // 4. Determine credential type
  let credentialType = 'course_completion'
  if (/certified\s+cloud\s+practitioner/i.test(cleanTitle)) {
    credentialType = 'professional_certification'
  } else if (/\bb\.?sc\.?\b|\bdegree\b/i.test(cleanTitle)) {
    credentialType = 'degree'
  } else if (/\bpre-assessment\b|\btraining\b/i.test(cleanTitle) || issuingOrganization === 'ISC2') {
    credentialType = 'training_certificate'
  }

  // 5. Grounded dates, credential IDs, and verification URLs from readable text only
  const parsedDates = readableText ? parseFlexibleDateMatches(readableText) : []
  const issueDate = parsedDates[0] || ''
  const expiryDate = parsedDates.length >= 2 ? parsedDates[1] : ''
  const datePrecision = issueDate ? 'day' : 'unknown'

  let credentialId = ''
  if (readableText) {
    const idMatch = readableText.match(
      /(?:Learner\s+ID|Certificate\s+ID|Credential\s+ID)\s*[:#]?\s*([A-Za-z0-9-]{8,64})/i
    )
    if (idMatch) {
      credentialId = idMatch[1].trim()
    } else {
      const hexUuidMatch = readableText.match(/\b([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i)
      if (hexUuidMatch) credentialId = hexUuidMatch[1].trim()
    }
  }

  let verificationUrl = ''
  if (readableText) {
    const urlMatch = readableText.match(/https?:\/\/[^\s"'<>]+/i)
    if (urlMatch && !/tcpdf\.org/i.test(urlMatch[0])) {
      verificationUrl = urlMatch[0].replace(/[.,;)]+$/, '')
    }
  }

  const { category, skills } = classifyCredentialTopic(cleanTitle)
  const shortDescription = buildFlagshipCredentialDescription({
    title: cleanTitle,
    credentialType,
    category,
    skills,
  })

  return {
    officialTitle: cleanTitle,
    publicTitle: cleanTitle,
    issuingOrganization,
    credentialType,
    category,
    skills,
    shortDescription,
    issueDate,
    expiryDate,
    datePrecision,
    credentialId,
    verificationUrl,
    verificationStatus: verificationUrl ? 'link_only' : credentialId ? 'link_only' : 'unverified',
  }
}

const DOMAIN_VALUE_RULES = [
  {
    pattern:
      /\b(cloud\s+architect|solutions\s+architect|devops|kubernetes|docker|terraform|ci\/cd|aws)\b/i,
    bonus: 116,
  },
  {
    pattern:
      /\b(machine\s+learning|deep\s+learning|large\s+language\s+model|llm|generative\s+ai)\b/i,
    bonus: 112,
  },
  {
    pattern: /\b(artificial\s+intelligence|ai)\b/i,
    bonus: 110,
  },
  {
    pattern:
      /\b(cybersecurity|cyber\s+security|ethical\s+hacking|penetration\s+testing|network\s+security|infosec|isc2)\b/i,
    bonus: 106,
  },
  {
    pattern: /\b(data\s+science|data\s+engineering)\b/i,
    bonus: 98,
  },
  {
    pattern: /\b(big\s+data|data\s+analytics|business\s+analytics)\b/i,
    bonus: 94,
  },
  {
    pattern:
      /\b(firebase|supabase|sql|postgresql|nosql|graphql|rest\s+api|microservices)\b/i,
    bonus: 92,
  },
  {
    pattern:
      /\b(software\s+engineering|quality\s+engineering|\bqa\b|software\s+testing|system\s+design|data\s+structures|algorithms)\b/i,
    bonus: 88,
  },
  {
    pattern:
      /\b(typescript|react|next\.js|node\.js|flutter|kotlin|android|ios|swift|angular|vue)\b/i,
    bonus: 82,
  },
  {
    pattern:
      /(?:^|\W)(?:c\+\+|c#)(?=\W|$)|\b(?:rust|golang|python)\b|\bjava\b(?!\s*script)/i,
    bonus: 74,
  },
  {
    pattern: /\b(javascript|dart|php|ruby)\b/i,
    bonus: 72,
  },
  {
    pattern: /\b(ui\s*\/\s*ux|product\s+design|user\s+experience)\b/i,
    bonus: 58,
  },
  {
    pattern: /\bcss\b/i,
    bonus: 50,
  },
  {
    pattern: /\bweb\s+development\b/i,
    bonus: 46,
  },
  {
    pattern: /\bhtml\b/i,
    bonus: 44,
  },
  {
    pattern:
      /\b(programming\s+fundamentals|computer\s+science\s+basics)\b/i,
    bonus: 38,
  },
  {
    pattern: /\b(it\s+basics|computer\s+basics|it\s+fundamentals)\b/i,
    bonus: 32,
  },
  {
    pattern: /\bdigital\s+marketing\b/i,
    bonus: 14,
  },
  {
    pattern: /\bsocial\s+media\s+marketing\b/i,
    bonus: 10,
  },
]

function inferEffectiveCredentialType(cred = {}) {
  const explicit = String(cred?.credentialType || '').trim()
  if (explicit && VALID_CREDENTIAL_TYPES.has(explicit)) {
    return explicit
  }

  const labelAndTitle = `${cred?.label || ''} ${cred?.publicTitle || cred?.officialTitle || cred?.title || ''}`.toLowerCase()
  if (/\b(degree|b\.?sc|m\.?sc|b\.?eng|m\.?eng|ph\.?d|bachelor|master|doctorate)\b/.test(labelAndTitle)) {
    return 'degree'
  }
  if (/\b(certification|certified|AWS\s+Certified|CISSP|CCNA|CompTIA)\b/i.test(labelAndTitle)) {
    return 'professional_certification'
  }
  if (/\b(membership|candidate|member|fellow)\b/.test(labelAndTitle)) {
    return 'membership'
  }
  if (/\b(training|pre-assessment|bootcamp)\b/.test(labelAndTitle)) {
    return 'training_certificate'
  }
  if (/\b(achievement|excellence|award|honors?)\b/.test(labelAndTitle)) {
    return 'achievement'
  }
  if (/\b(course|completion)\b/.test(labelAndTitle)) {
    return 'course_completion'
  }
  return explicit === 'other' ? 'other' : 'course_completion'
}

function getIssuerPrestigeBonus(issuer = '') {
  const s = String(issuer || '').toLowerCase()
  if (!s) return 0

  if (
    /\b(university|polytechnic|college|institute\s+of\s+technology|aun)\b/.test(s) ||
    /\b(amazon\s+web\s+services|aws|isc2|google\s+cloud|microsoft|comptia|cisco|hashicorp|linux\s+foundation|cncf|oracle|isaca)\b/.test(s)
  ) {
    return 45
  }

  if (
    /\b(meta|ibm|nvidia|openai|anthropic|deeplearning\.ai|cloudflare|github|stripe|databricks|snowflake)\b/.test(s)
  ) {
    return 38
  }

  if (
    /\b(coursera|edx|udacity|alx|freecodecamp|management\s+edge|pluralsight|datacamp)\b/.test(s)
  ) {
    return 24
  }

  if (/\b(udemy|linkedin\s+learning|simplilearn|great\s+learning)\b/.test(s)) {
    return 14
  }

  return 0
}

function getTechnicalDomainBonus(titleText = '', fallbackText = '') {
  for (const rule of DOMAIN_VALUE_RULES) {
    if (rule.pattern.test(titleText)) {
      return rule.bonus
    }
  }
  if (fallbackText) {
    for (const rule of DOMAIN_VALUE_RULES) {
      if (rule.pattern.test(fallbackText)) {
        return rule.bonus
      }
    }
  }
  return 40
}

/**
 * Compute deterministic career/engineering value score so credentials always
 * sort strictly from most valuable to least valuable.
 */
export function computeCredentialValueScore(cred = {}) {
  const title = String(
    cred?.publicTitle || cred?.officialTitle || cred?.title || ''
  ).trim()
  const issuer = String(
    cred?.issuingOrganization || cred?.institution || ''
  ).trim()
  const category = String(cred?.category || '').trim()
  const skillsText = [
    ...(Array.isArray(cred?.skills) ? cred.skills : []),
    ...(Array.isArray(cred?.technologies) ? cred.technologies : []),
  ].join(' ')

  const effectiveType = inferEffectiveCredentialType(cred)
  let score

  if (effectiveType === 'degree') {
    score = 1000
    if (/\b(ph\.?d|doctorate|doctoral)\b/i.test(title)) {
      score += 180
    } else if (/\b(m\.?sc|m\.?eng|mba|master'?s|masters)\b/i.test(title)) {
      score += 120
    } else if (/\b(b\.?sc|b\.?eng|b\.?tech|b\.?a|bachelor'?s|bachelors)\b/i.test(title)) {
      score += 60
    } else if (/\b(diploma|associate)\b/i.test(title)) {
      score += 20
    } else {
      score += 40
    }
  } else if (effectiveType === 'professional_certification') {
    score = 840
    if (
      /\b(architect|professional|specialty|expert|cissp|cka|ckad|oscp)\b/i.test(
        title
      )
    ) {
      score += 110
    } else if (
      /\b(associate|developer|sysops|security\+|ccna|\bcc\b)\b/i.test(title)
    ) {
      score += 70
    } else if (/\b(practitioner|foundational|fundamentals)\b/i.test(title)) {
      score += 40
    } else {
      score += 50
    }
  } else if (effectiveType === 'membership') {
    score = 720
  } else if (effectiveType === 'training_certificate') {
    score = 640
  } else if (effectiveType === 'achievement') {
    score = 600
  } else if (effectiveType === 'course_completion') {
    score = 400
  } else {
    score = 360
  }

  score += getIssuerPrestigeBonus(issuer)
  score += getTechnicalDomainBonus(title, `${category} ${skillsText}`.trim())

  // Depth / level modifier (avoid double-counting professional cert titles)
  if (
    effectiveType !== 'professional_certification' &&
    /\b(advanced|expert|mastery|specialization)\b/i.test(title)
  ) {
    score += 12
  } else if (/\bintermediate\b/i.test(title)) {
    score += 6
  } else if (
    effectiveType !== 'professional_certification' &&
    /\b(pre-assessment|basics?|fundamentals?|intro(?:duction)?|101|beginner)\b/i.test(
      title
    )
  ) {
    score -= 4
  }

  // Verification & expiry modifier
  const verificationStatus = String(cred?.verificationStatus || '').trim()
  if (isCredentialExpired(cred) || verificationStatus === 'expired') {
    score -= 60
  } else if (verificationStatus === 'verified') {
    score += 10
  } else if (verificationStatus === 'link_only' || cred?.verificationUrl) {
    score += 4
  }

  return score
}

export function compareCredentialsByValue(a = {}, b = {}) {
  const scoreDiff =
    computeCredentialValueScore(b) - computeCredentialValueScore(a)
  if (scoreDiff !== 0) return scoreDiff

  const featuredDiff = Number(Boolean(b?.featured)) - Number(Boolean(a?.featured))
  if (featuredDiff !== 0) return featuredDiff

  const dateA = String(a?.issueDate || a?.completionDate || '')
  const dateB = String(b?.issueDate || b?.completionDate || '')
  if (dateA !== dateB) return dateB.localeCompare(dateA)

  const orderA = Number.isFinite(Number(a?.displayOrder))
    ? Number(a.displayOrder)
    : 99
  const orderB = Number.isFinite(Number(b?.displayOrder))
    ? Number(b.displayOrder)
    : 99
  if (orderA !== orderB) return orderA - orderB

  const titleA = String(a?.title || a?.publicTitle || a?.officialTitle || '')
  const titleB = String(b?.title || b?.publicTitle || b?.officialTitle || '')
  return titleA.localeCompare(titleB)
}

export function sortCredentialsByValue(list = []) {
  if (!Array.isArray(list) || list.length === 0) return []
  return [...list].sort(compareCredentialsByValue)
}
