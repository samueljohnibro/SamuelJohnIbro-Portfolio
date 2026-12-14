import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PORTFOLIO } from '../src/data/defaultPortfolio.js'
import {
  SKILL_SLUG_MAP,
  SLUG_BRIGHT_COLOR_MAP,
  collectUniqueToolkitLogos,
  getSkillLogo,
  getSkillLogoColor,
  getSkillLogoUrl,
  shuffleWithSeed,
} from '../src/data/skillLogos.js'

function hexToRelativeLuminance(hex) {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const linearize = (c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  return (
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
  )
}

function contrastRatio(fgHex, bgHex) {
  const l1 = hexToRelativeLuminance(fgHex)
  const l2 = hexToRelativeLuminance(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('Core Toolkit logo deduplication', () => {
  it('never repeats a logo even when different skill names map to the same icon', () => {
    const logos = collectUniqueToolkitLogos([
      {
        visible: true,
        items: [
          'Cloudflare',
          'Cloudflare D1',
          'Cloudflare Workers',
          'SQL',
          'PostgreSQL',
          'Postgres',
          'React',
          'React Native',
          'Sass',
          'SCSS',
          'Node.js',
          'NodeJS',
          'Node',
          'Tailwind',
          'TailwindCSS',
          'Next.js',
          'NextJS',
          'Vue',
          'Vue.js',
          'HTML',
          'HTML5',
          'CSS',
          'CSS3',
          'GitHub',
          '  github  ',
        ],
      },
    ])

    const slugs = logos.map((l) => l.slug)
    const urls = logos.map((l) => l.url)

    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(urls).size).toBe(urls.length)

    // Cloudflare & Cloudflare D1 collapse into a single cloudflare logo,
    // while Cloudflare Workers keeps its distinct cloudflareworkers logo.
    expect(slugs.filter((s) => s === 'cloudflare')).toHaveLength(1)
    expect(slugs.filter((s) => s === 'cloudflareworkers')).toHaveLength(1)

    // SQL, PostgreSQL, and Postgres collapse into a single postgresql logo.
    expect(slugs.filter((s) => s === 'postgresql')).toHaveLength(1)
    expect(slugs.filter((s) => s === 'react')).toHaveLength(1)
    expect(slugs.filter((s) => s === 'github')).toHaveLength(1)
  })

  it('deduplicates DEFAULT_PORTFOLIO skills cleanly and ignores hidden groups & unknown skills', () => {
    const logos = collectUniqueToolkitLogos([
      ...DEFAULT_PORTFOLIO.skills,
      {
        visible: false,
        items: ['Docker', 'Kubernetes', 'Rust'],
      },
    ])

    const slugs = logos.map((l) => l.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs.filter((s) => s === 'cloudflare')).toHaveLength(1)
    expect(slugs.filter((s) => s === 'postgresql')).toHaveLength(1)
    expect(slugs).not.toContain('docker')
    expect(slugs).not.toContain('kubernetes')
    expect(slugs).not.toContain('rust')
  })

  it('preserves exact unique items without mutation in shuffleWithSeed', () => {
    const original = collectUniqueToolkitLogos(DEFAULT_PORTFOLIO.skills)
    const snapshot = original.map((l) => l.slug)
    const shuffled = shuffleWithSeed(original, 424242)

    expect(original.map((l) => l.slug)).toEqual(snapshot)
    expect(shuffled).toHaveLength(original.length)
    expect(new Set(shuffled.map((l) => l.slug))).toEqual(new Set(snapshot))
    expect(shuffleWithSeed(original, 424242).map((l) => l.slug)).toEqual(
      shuffled.map((l) => l.slug)
    )
  })
})

describe('Bright high-contrast dark-background skill logos', () => {
  it('assigns an explicit bright hex color (WCAG contrast >= 6.0:1 on dark surfaces) to every mapped slug', () => {
    const uniqueSlugs = [...new Set(Object.values(SKILL_SLUG_MAP))]

    for (const slug of uniqueSlugs) {
      const hex = SLUG_BRIGHT_COLOR_MAP[slug]
      expect(hex, `Missing bright color for slug "${slug}"`).toMatch(
        /^[0-9A-F]{6}$/i
      )
      expect(getSkillLogoColor(slug)).toBe(hex)

      const contrastOnStrip = contrastRatio(hex, '0E0E0E')
      const contrastOnChip = contrastRatio(hex, '121212')
      expect(
        contrastOnStrip,
        `Slug "${slug}" (#${hex}) contrast on #0E0E0E too low: ${contrastOnStrip.toFixed(2)}`
      ).toBeGreaterThanOrEqual(6.0)
      expect(
        contrastOnChip,
        `Slug "${slug}" (#${hex}) contrast on #121212 too low: ${contrastOnChip.toFixed(2)}`
      ).toBeGreaterThanOrEqual(6.0)
    }
  })

  it('serves explicit bright colored CDN URLs for formerly black/dark logos', () => {
    const formerlyDarkSkills = [
      'GitHub',
      'Vercel',
      'Java',
      'Next.js',
      'Express',
      'Rust',
      'Deno',
      'Bun',
      'Notion',
      'Railway',
      'Angular',
      'SQLite',
      'Prisma',
      'Django',
      'Pandas',
      'NumPy',
      'Elixir',
      'Lua',
      'CSS',
      'Flutter',
      'PostgreSQL',
      'Firebase',
    ]

    for (const skill of formerlyDarkSkills) {
      const logo = getSkillLogo(skill)
      expect(logo, `Expected logo metadata for "${skill}"`).not.toBeNull()
      expect(logo.url).toBe(
        `https://cdn.simpleicons.org/${logo.slug}/${logo.color}`
      )
      expect(getSkillLogoUrl(skill)).toBe(logo.url)
      expect(contrastRatio(logo.color, '0E0E0E')).toBeGreaterThanOrEqual(6.0)
    }
  })

  it('keeps HeroSection deduplicated and removes grayscale/dimming filters from toolkit CSS', () => {
    const heroSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/sections/HeroSection.jsx'),
      'utf8'
    )
    expect(heroSource).toMatch(/collectUniqueToolkitLogos/)

    const cssSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.css'),
      'utf8'
    )
    const heroLogoBlock = cssSource.match(
      /\.hero-stack-logo-item\s+img\s*\{[\s\S]*?\}/
    )?.[0]
    expect(heroLogoBlock).toBeTruthy()
    expect(heroLogoBlock).toMatch(/opacity:\s*0\.75\b/)
    expect(heroLogoBlock).not.toMatch(/grayscale\s*\(/i)
    expect(heroLogoBlock).not.toMatch(/brightness\s*\(\s*0?\.\d/i)

    const chipLogoBlock = cssSource.match(/\.skill-chip-logo\s*\{[\s\S]*?\}/)?.[0]
    expect(chipLogoBlock).toBeTruthy()
    expect(chipLogoBlock).toMatch(/opacity:\s*0\.75\b/)
    expect(chipLogoBlock).not.toMatch(/grayscale\s*\(/i)
    expect(chipLogoBlock).not.toMatch(/brightness\s*\(\s*0?\.\d/i)
  })
})
