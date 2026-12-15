import { SKILL_SVG_PATHS } from './skillLogoPaths.js'

/**
 * Skill logo mapping, bright dark-theme color overrides, inline SVG data URIs,
 * and logo-identity deduplication.
 *
 * Maps a normalised skill display name (lowercase, trimmed) → Simple Icons slug.
 * Uses bundled local SVG path data (data:image/svg+xml) with explicit bright
 * dark-background hex colours so every logo renders instantaneously with zero
 * external CDN failures, rate limits, or broken image placeholders in any browser.
 *
 * Passing an explicit high-contrast hex colour ensures dark/black brand logos
 * (GitHub, Vercel, OpenJDK/Java, Next.js, Express, Rust, SQLite, Prisma, etc.)
 * and deep-toned logos (CSS, Flutter, PostgreSQL, Firebase, Python, etc.)
 * remain vivid and clearly visible on the site's dark background.
 *
 * To add a new skill:
 *   1. Find its slug at https://simpleicons.org (the icon slug)
 *   2. Add an entry to SKILL_SLUG_MAP: 'display name' → 'slug'
 *   3. Add a bright dark-background hex colour (without '#') to SLUG_BRIGHT_COLOR_MAP
 *   4. Add its 24x24 SVG path string to SKILL_SVG_PATHS in skillLogoPaths.js
 */
export const SKILL_SLUG_MAP = {
  // Languages
  javascript: 'javascript',
  typescript: 'typescript',
  python: 'python',
  dart: 'dart',
  // Java: Oracle removed it from Simple Icons due to trademark.
  // 'openjdk' is the accepted replacement slug on Simple Icons.
  java: 'openjdk',
  kotlin: 'kotlin',
  swift: 'swift',
  // Note: C# ('csharp') was removed from Simple Icons; '.net' / 'dotnet' remains supported.
  '.net': 'dotnet',
  dotnet: 'dotnet',
  'c++': 'cplusplus',
  c: 'c',
  go: 'go',
  rust: 'rust',
  ruby: 'ruby',
  php: 'php',
  scala: 'scala',
  r: 'r',
  lua: 'lua',
  elixir: 'elixir',
  haskell: 'haskell',
  // Web fundamentals
  html: 'html5',
  html5: 'html5',
  // Simple Icons uses 'css' (new logo) not 'css3' (old shield — may 404 on CDN)
  css: 'css',
  css3: 'css',
  sass: 'sass',
  scss: 'sass',
  // Frameworks & libraries
  react: 'react',
  'react native': 'react',
  'next.js': 'nextdotjs',
  nextjs: 'nextdotjs',
  hono: 'hono',
  vue: 'vuedotjs',
  'vue.js': 'vuedotjs',
  nuxt: 'nuxt',
  'nuxt.js': 'nuxt',
  angular: 'angular',
  svelte: 'svelte',
  flutter: 'flutter',
  tailwind: 'tailwindcss',
  tailwindcss: 'tailwindcss',
  bootstrap: 'bootstrap',
  'framer motion': 'framer',
  graphql: 'graphql',
  redux: 'redux',
  // Runtimes & server
  'node.js': 'nodedotjs',
  nodejs: 'nodedotjs',
  node: 'nodedotjs',
  deno: 'deno',
  bun: 'bun',
  express: 'express',
  fastapi: 'fastapi',
  django: 'django',
  flask: 'flask',
  spring: 'spring',
  laravel: 'laravel',
  rails: 'rubyonrails',
  // Databases & data
  sql: 'postgresql',
  postgresql: 'postgresql',
  postgres: 'postgresql',
  mysql: 'mysql',
  sqlite: 'sqlite',
  mongodb: 'mongodb',
  redis: 'redis',
  firebase: 'firebase',
  supabase: 'supabase',
  prisma: 'prisma',
  // Cloud & infrastructure
  // Note: AWS ('amazonwebservices'), Azure ('microsoftazure'), and Heroku ('heroku')
  // were removed from Simple Icons CDN (404), so they are omitted to avoid broken requests.
  gcp: 'googlecloud',
  'google cloud': 'googlecloud',
  cloudflare: 'cloudflare',
  'cloudflare workers': 'cloudflareworkers',
  'cloudflare pages': 'cloudflarepages',
  'cloudflare d1': 'cloudflare',
  vercel: 'vercel',
  netlify: 'netlify',
  digitalocean: 'digitalocean',
  railway: 'railway',
  // DevOps & tooling
  docker: 'docker',
  kubernetes: 'kubernetes',
  git: 'git',
  github: 'github',
  gitlab: 'gitlab',
  linux: 'linux',
  nginx: 'nginx',
  terraform: 'terraform',
  'github actions': 'githubactions',
  // Testing
  // Note: Playwright ('playwright') was removed from Simple Icons CDN (404).
  jest: 'jest',
  vitest: 'vitest',
  cypress: 'cypress',
  // Build tools
  vite: 'vite',
  webpack: 'webpack',
  // Other
  figma: 'figma',
  xcode: 'xcode',
  'android studio': 'androidstudio',
  postman: 'postman',
  jira: 'jira',
  notion: 'notion',
  wordpress: 'wordpress',
  shopify: 'shopify',
  stripe: 'stripe',
  // Note: OpenAI ('openai') was removed from Simple Icons CDN (404).
  anthropic: 'anthropic',
  claude: 'claude',
  gemini: 'googlegemini',
  'hugging face': 'huggingface',
  huggingface: 'huggingface',
  sharp: 'sharp',
  ffmpeg: 'ffmpeg',
  tensorflow: 'tensorflow',
  pytorch: 'pytorch',
  pandas: 'pandas',
  numpy: 'numpy',
}

/**
 * Bright, dark-background-safe hex colour (without '#') for every Simple Icons slug.
 * Every colour is tuned to preserve recognizable brand identity while achieving
 * strong visual luminance & WCAG contrast (>= 6.2:1) on dark surfaces (#0E0E0E–#121212).
 */
export const SLUG_BRIGHT_COLOR_MAP = {
  // Languages
  javascript: 'F7DF1E',
  typescript: '4EA8FF',
  python: '60B0F4',
  dart: '40C4FF',
  openjdk: 'FFA726',
  kotlin: 'A98BFF',
  swift: 'FF6B4A',
  dotnet: 'A78BFA',
  cplusplus: '65B2FF',
  c: 'B8CBE0',
  go: '29C7EE',
  rust: 'FF7847',
  ruby: 'FF6368',
  php: 'A5ACE6',
  scala: 'FF6666',
  r: '60A5FA',
  lua: '60A5FA',
  elixir: 'C084FC',
  haskell: 'B794F4',

  // Web fundamentals
  html5: 'FF7043',
  css: 'B77BFF',
  sass: 'F472B6',

  // Frameworks & libraries
  react: '61DAFB',
  nextdotjs: 'FFFFFF',
  hono: 'FF8524',
  vuedotjs: '5CE0A4',
  nuxt: '2EE699',
  angular: 'FF5C7A',
  svelte: 'FF6B3D',
  flutter: '54C5F8',
  tailwindcss: '38BDF8',
  bootstrap: 'B78BFF',
  framer: '5CA8FF',
  graphql: 'FF5CC8',
  redux: 'B185FF',

  // Runtimes & server
  nodedotjs: '76D463',
  deno: 'FFFFFF',
  bun: 'FBF0DF',
  express: 'F3F4F6',
  fastapi: '2DD4BF',
  django: '44C998',
  flask: '5CC8E0',
  spring: '7ED957',
  laravel: 'FF6459',
  rubyonrails: 'FF6166',

  // Databases & data
  postgresql: '69B4FF',
  mysql: '67B7DC',
  sqlite: '5CC8FF',
  mongodb: '58D669',
  redis: 'FF665C',
  firebase: 'FFCA28',
  supabase: '4AE89F',
  prisma: '4FD1C5',

  // Cloud & infrastructure
  googlecloud: '66A3FF',
  cloudflare: 'FF9436',
  cloudflareworkers: 'FF9436',
  cloudflarepages: 'FF9436',
  vercel: 'FFFFFF',
  netlify: '20DFCF',
  digitalocean: '4DA6FF',
  railway: 'FFFFFF',

  // DevOps & tooling
  docker: '4DB8FF',
  kubernetes: '60A5FA',
  git: 'FF634D',
  github: 'FFFFFF',
  gitlab: 'FF8038',
  linux: 'FCC624',
  nginx: '22D469',
  terraform: 'B882FF',
  githubactions: '58A6FF',

  // Testing
  jest: 'FF6380',
  vitest: '2BFF88',
  cypress: '7CE3B8',

  // Build tools
  vite: 'BD7BFF',
  webpack: '8DD6F9',

  // Other
  figma: 'FF6B4A',
  xcode: '52A8FF',
  androidstudio: '4EE694',
  postman: 'FF7A45',
  jira: '4C9AFF',
  notion: 'FFFFFF',
  wordpress: '56B8E6',
  shopify: '95D66B',
  stripe: '948FFF',
  anthropic: 'F5F5F5',
  claude: 'FF8C66',
  googlegemini: 'B599FF',
  huggingface: 'FFD21E',
  sharp: 'A8E619',
  ffmpeg: '4ADE80',
  tensorflow: 'FF8F1F',
  pytorch: 'FF6B4A',
  pandas: 'A78BFA',
  numpy: '5CC8E6',
}

export const DEFAULT_BRIGHT_LOGO_COLOR = 'F5F5F5'

const CDN_BASE = 'https://cdn.simpleicons.org'
const INLINE_LOGO_URI_CACHE = new Map()

/**
 * Builds a cross-browser-safe inline SVG data URI for a bundled Simple Icons slug.
 *
 * @param {string} slug
 * @param {string} hexColor - 6-char hex color without '#'
 * @returns {string}
 */
export function buildSkillLogoUrl(slug, hexColor) {
  const color = hexColor || DEFAULT_BRIGHT_LOGO_COLOR
  const pathData = SKILL_SVG_PATHS[slug]
  if (!pathData) {
    return `${CDN_BASE}/${slug}/${color}`
  }
  const cacheKey = `${slug}:${color}`
  const cached = INLINE_LOGO_URI_CACHE.get(cacheKey)
  if (cached) return cached

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="#${color}"><path d="${pathData}"/></svg>`
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  INLINE_LOGO_URI_CACHE.set(cacheKey, uri)
  return uri
}

/**
 * Normalise a skill display name for lookup.
 *
 * @param {string} skillName
 * @returns {string}
 */
export function normalizeSkillName(skillName) {
  if (typeof skillName !== 'string') return ''
  return skillName.toLowerCase().trim().replace(/\s+/g, ' ')
}

/**
 * Returns the canonical Simple Icons slug for a skill name, or null if unknown.
 *
 * @param {string} skillName
 * @returns {string|null}
 */
export function getSkillLogoSlug(skillName) {
  const key = normalizeSkillName(skillName)
  if (!key) return null
  return SKILL_SLUG_MAP[key] || null
}

/**
 * Returns the bright dark-background-safe hex colour (without '#') for a slug.
 *
 * @param {string} slug
 * @returns {string}
 */
export function getSkillLogoColor(slug) {
  if (!slug) return DEFAULT_BRIGHT_LOGO_COLOR
  return SLUG_BRIGHT_COLOR_MAP[slug] || DEFAULT_BRIGHT_LOGO_COLOR
}

/**
 * Returns the full bright inline SVG data URI (or CDN fallback) for a skill name, or null if unknown.
 *
 * @param {string} skillName - Display name of the skill (any casing).
 * @returns {string|null}
 */
export function getSkillLogoUrl(skillName) {
  const slug = getSkillLogoSlug(skillName)
  if (!slug) return null
  const color = getSkillLogoColor(slug)
  return buildSkillLogoUrl(slug, color)
}

/**
 * Returns structured logo metadata for a skill name, or null if unknown.
 *
 * @param {string} skillName
 * @returns {{ skill: string, slug: string, color: string, url: string }|null}
 */
export function getSkillLogo(skillName) {
  if (typeof skillName !== 'string') return null
  const cleanSkill = skillName.trim()
  if (!cleanSkill) return null
  const slug = getSkillLogoSlug(cleanSkill)
  if (!slug) return null
  const color = getSkillLogoColor(slug)
  return {
    skill: cleanSkill,
    slug,
    color,
    url: buildSkillLogoUrl(slug, color),
  }
}

/**
 * Collects unique visual toolkit logos from skill groups (or flat skill names).
 *
 * Deduplicates strictly by resolved logo identity (both Simple Icons slug and URL)
 * so different skill names that map to the same icon (e.g. "Cloudflare" and
 * "Cloudflare D1", "SQL" and "PostgreSQL", "React" and "React Native") never
 * repeat a logo in the Core Toolkit strip.
 *
 * @param {Array<{ visible?: boolean, items?: string[] }|string>} skills
 * @returns {Array<{ skill: string, slug: string, color: string, url: string }>}
 */
export function collectUniqueToolkitLogos(skills = []) {
  const uniqueLogos = []
  const seenSlugs = new Set()
  const seenUrls = new Set()

  const addSkill = (rawSkill) => {
    const logo = getSkillLogo(rawSkill)
    if (!logo) return
    if (seenSlugs.has(logo.slug) || seenUrls.has(logo.url)) return
    seenSlugs.add(logo.slug)
    seenUrls.add(logo.url)
    uniqueLogos.push(logo)
  }

  for (const entry of skills || []) {
    if (!entry) continue
    if (typeof entry === 'string') {
      addSkill(entry)
      continue
    }
    if (entry.visible === false) continue
    for (const skill of entry.items || []) {
      addSkill(skill)
    }
  }

  return uniqueLogos
}

/**
 * Fisher-Yates in-place shuffle; returns the same array (mutated).
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * Deterministic Fisher-Yates shuffle returning a new array without mutating input.
 * Uses a fast Mulberry32 PRNG so each visit can shuffle cleanly after hydration
 * without re-shuffling on unrelated re-renders.
 *
 * @template T
 * @param {T[]} arr
 * @param {number} seed
 * @returns {T[]}
 */
export function shuffleWithSeed(arr, seed) {
  const copy = [...arr]
  let state = (Number(seed) >>> 0) || 1
  const nextRandom = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRandom() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
