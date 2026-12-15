import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PORTFOLIO } from '../src/data/defaultPortfolio.js'
import { SKILL_SVG_PATHS } from '../src/data/skillLogoPaths.js'
import {
  SKILL_SLUG_MAP,
  SLUG_BRIGHT_COLOR_MAP,
  collectUniqueToolkitLogos,
  getSkillLogo,
  getSkillLogoColor,
  getSkillLogoUrl,
  shuffleWithSeed,
} from '../src/data/skillLogos.js'
import {
  appendSameOriginRetryParam,
  isBrokenImageElement,
  normalizeAssetUrl,
} from '../src/utils/imageFallback.js'

function hexToRelativeLuminance(hex) {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const linearize = (c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  return (
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.7152 * 0 + 0.0722 * linearize(b)
  )
}

function contrastRatio(fgHex, bgHex) {
  const l1 = hexToRelativeLuminance(fgHex)
  const l2 = hexToRelativeLuminance(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function sniffImageMagic(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'PNG'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'JPEG'
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'WEBP'
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return 'ICO'
  const head = buf.subarray(0, 300).toString('utf8').trim()
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return 'SVG'
  return 'UNKNOWN'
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
    expect(slugs.filter((s) => s === 'cloudflare')).toHaveLength(1)
    expect(slugs.filter((s) => s === 'cloudflareworkers')).toHaveLength(1)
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

describe('Bright high-contrast self-hosted skill logos & cross-browser image reliability', () => {
  it('assigns an explicit bright hex color (WCAG contrast >= 6.0:1) and bundled inline SVG path to every mapped slug', () => {
    const uniqueSlugs = [...new Set(Object.values(SKILL_SLUG_MAP))]

    for (const slug of uniqueSlugs) {
      const hex = SLUG_BRIGHT_COLOR_MAP[slug]
      expect(hex, `Missing bright color for slug "${slug}"`).toMatch(
        /^[0-9A-F]{6}$/i
      )
      expect(getSkillLogoColor(slug)).toBe(hex)
      expect(
        SKILL_SVG_PATHS[slug],
        `Missing local bundled SVG path for slug "${slug}"`
      ).toBeTruthy()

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

  it('serves self-contained cross-browser inline SVG data URIs (zero external CDN requests) for formerly dark logos', () => {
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
      expect(logo.url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
      const decodedSvg = decodeURIComponent(
        logo.url.slice('data:image/svg+xml;charset=utf-8,'.length)
      )
      expect(decodedSvg).toContain('xmlns="http://www.w3.org/2000/svg"')
      expect(decodedSvg).toContain('width="24" height="24" viewBox="0 0 24 24"')
      expect(decodedSvg).toContain(`fill="#${logo.color}"`)
      expect(getSkillLogoUrl(skill)).toBe(logo.url)
      expect(contrastRatio(logo.color, '0E0E0E')).toBeGreaterThanOrEqual(6.0)
    }
  })

  it('ensures every public image asset matches its file extension magic bytes for strict nosniff browsers', () => {
    const publicDir = path.resolve(process.cwd(), 'public')
    const walk = (dir) => {
      const out = []
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) out.push(...walk(full))
        else out.push(full)
      }
      return out
    }

    const imageFiles = walk(publicDir).filter((f) =>
      /\.(png|jpe?g|webp|svg|ico)$/i.test(f)
    )
    expect(imageFiles.length).toBeGreaterThan(10)

    for (const file of imageFiles) {
      const ext = path.extname(file).slice(1).toUpperCase()
      const expected = ext === 'JPG' ? 'JPEG' : ext
      const actual = sniffImageMagic(fs.readFileSync(file))
      expect(
        actual,
        `File ${path.relative(publicDir, file)} has extension .${ext} but bytes are ${actual}`
      ).toBe(expected)
    }

    const brandSvg = fs.readFileSync(
      path.join(publicDir, 'assets/chomkatech-logo.svg'),
      'utf8'
    )
    expect(brandSvg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(brandSvg).toMatch(/\bwidth="\d+"/)
    expect(brandSvg).toMatch(/\bheight="\d+"/)
    expect(brandSvg).toMatch(/\bviewBox="/)
  })

  it('normalizes asset URLs with spaces and detects pre-hydration broken images accurately', () => {
    expect(normalizeAssetUrl('/assets/Cloud Computing Training 1.png')).toBe(
      '/assets/Cloud%20Computing%20Training%201.png'
    )
    expect(normalizeAssetUrl('/assets/Cloud%20Computing%20Training%201.png')).toBe(
      '/assets/Cloud%20Computing%20Training%201.png'
    )
    expect(normalizeAssetUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E')).toBe(
      'data:image/svg+xml;charset=utf-8,%3Csvg%3E'
    )
    expect(appendSameOriginRetryParam('/media/abc/cert.webp', 1)).toBe(
      '/media/abc/cert.webp?_img_retry=1'
    )
    expect(appendSameOriginRetryParam('https://example.com/a.png', 1)).toBe(
      'https://example.com/a.png'
    )
    expect(isBrokenImageElement({ complete: true, naturalWidth: 0, naturalHeight: 0 })).toBe(true)
    expect(isBrokenImageElement({ complete: false, naturalWidth: 0, naturalHeight: 0 })).toBe(false)
    expect(isBrokenImageElement({ complete: true, naturalWidth: 300, naturalHeight: 200 })).toBe(false)
    expect(
      isBrokenImageElement(
        { complete: true, naturalWidth: 1, naturalHeight: 1 },
        { rejectTinyPlaceholder: true }
      )
    ).toBe(true)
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
