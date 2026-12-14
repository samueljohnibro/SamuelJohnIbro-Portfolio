import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8')
}

function extractCssBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  return match ? match[1] : ''
}

describe('Consistent card grid spacing across all portfolio sections', () => {
  it('uses uniform 18px gaps and equal-height stretched rows across all multi-column card grids', () => {
    const appCss = readText('src/App.css')
    const commerceCss = readText('src/styles/commerce.css')

    const appGrids = [
      { selector: '.credentials-grid', gapVar: '--credentials-gap' },
      { selector: '.projects-grid', gapVar: '--projects-gap' },
      { selector: '.skills-grid', gapVar: '--skills-gap' },
      { selector: '.reviews-grid', gapVar: '--reviews-gap' },
    ]

    for (const { selector, gapVar } of appGrids) {
      const block = extractCssBlock(appCss, selector)
      expect(block, `${selector} should exist in App.css`).not.toBe('')
      expect(block).toMatch(new RegExp(`${gapVar}:\\s*18px`))
      expect(block).toMatch(/align-items:\s*stretch/)
      expect(block).not.toMatch(/align-items:\s*start/)
    }

    const trainingBlock = extractCssBlock(appCss, '.training-details')
    expect(trainingBlock).toMatch(/gap:\s*18px/)
    expect(trainingBlock).toMatch(/align-items:\s*stretch/)
    expect(trainingBlock).not.toMatch(/align-items:\s*start/)

    const servicesBlock = extractCssBlock(commerceCss, '.services-grid')
    expect(servicesBlock).toMatch(/gap:\s*18px/)
    expect(servicesBlock).toMatch(/align-items:\s*stretch/)

    const extrasBlock = extractCssBlock(appCss, '.extras-grid')
    expect(extrasBlock).toMatch(/gap:\s*18px/)

    const credentialCardBlock = extractCssBlock(appCss, '.credential-card')
    expect(credentialCardBlock).toMatch(/height:\s*100%/)
    expect(credentialCardBlock).not.toMatch(/align-self:\s*start/)
  })

  it('does not apply staggered JS masonry positioning to card grids', () => {
    const gridComponents = [
      'src/components/CredentialsGrid.jsx',
      'src/components/ProjectsGrid.jsx',
      'src/components/sections/SkillsSection.jsx',
      'src/components/ReviewsSection.jsx',
    ]

    for (const relPath of gridComponents) {
      const source = readText(relPath)
      expect(source, `${relPath} must not use useMasonryGrid`).not.toMatch(
        /\buseMasonryGrid\b/
      )
    }
  })
})
