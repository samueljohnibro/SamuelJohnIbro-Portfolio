/**
 * Skill logo mapping.
 *
 * Maps a normalised skill display name (lowercase, trimmed) → Simple Icons slug.
 * Logo URL is built as: https://cdn.simpleicons.org/{slug}
 *
 * Simple Icons uses the brand's official hex colour automatically.
 * We tint/desaturate in CSS so logos sit consistently inside the dark palette.
 *
 * To add a new skill:
 *   1. Find its slug at https://simpleicons.org  (the page title slug)
 *   2. Add an entry here: 'display name' → 'slug'
 */
const SKILL_SLUG_MAP = {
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
  'c#': 'csharp',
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
  // Simple Icons uses 'css' (new logo) not 'css3' (old shield — may 404 on CDN)
  css: 'css',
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
  nuxt: 'nuxtdotjs',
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
  aws: 'amazonwebservices',
  'amazon web services': 'amazonwebservices',
  gcp: 'googlecloud',
  'google cloud': 'googlecloud',
  azure: 'microsoftazure',
  cloudflare: 'cloudflare',
  'cloudflare workers': 'cloudflareworkers',
  'cloudflare d1': 'cloudflare',
  vercel: 'vercel',
  netlify: 'netlify',
  heroku: 'heroku',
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
  jest: 'jest',
  vitest: 'vitest',
  cypress: 'cypress',
  playwright: 'playwright',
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
  openai: 'openai',
  gemini: 'googlegemini',
  sharp: 'sharp',
  ffmpeg: 'ffmpeg',
  tensorflow: 'tensorflow',
  pytorch: 'pytorch',
  pandas: 'pandas',
  numpy: 'numpy',
}

const CDN_BASE = 'https://cdn.simpleicons.org'

/**
 * Returns the Simple Icons CDN URL for a skill name, or null if unknown.
 *
 * @param {string} skillName - Display name of the skill (any casing).
 * @returns {string|null}
 */
export function getSkillLogoUrl(skillName) {
  if (!skillName) return null
  const slug = SKILL_SLUG_MAP[skillName.toLowerCase().trim()]
  return slug ? `${CDN_BASE}/${slug}` : null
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
