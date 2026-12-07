import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { normalizeDialogRequest } from '../src/components/confirmDialogContext.js'

const SRC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../src'
)

function collectSourceFiles(dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath))
    } else if (entry.isFile() && /\.(js|jsx)$/.test(entry.name)) {
      results.push(fullPath)
    }
  }
  return results
}

describe('Site confirmation modal normalization', () => {
  it('normalizes string shorthand into a confirm dialog payload', () => {
    const res = normalizeDialogRequest('Publish this credential?')
    expect(res).toEqual({
      mode: 'confirm',
      tone: 'primary',
      kicker: 'Confirmation',
      title: 'Are you sure?',
      message: 'Publish this credential?',
      details: '',
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
    })
  })

  it('applies danger tone defaults and custom labels', () => {
    const res = normalizeDialogRequest({
      title: 'Delete file permanently?',
      message: 'Cannot be undone.',
      details: 'D1 attachment ID: 42',
      confirmLabel: 'Delete Permanently',
      cancelLabel: 'Keep File',
      tone: 'danger',
    })
    expect(res).toEqual({
      mode: 'confirm',
      tone: 'danger',
      kicker: 'Confirm Action',
      title: 'Delete file permanently?',
      message: 'Cannot be undone.',
      details: 'D1 attachment ID: 42',
      confirmLabel: 'Delete Permanently',
      cancelLabel: 'Keep File',
    })
  })

  it('normalizes notice mode and unknown tones safely', () => {
    const res = normalizeDialogRequest(
      {
        title: 'All synced',
        message: 'Everything is live.',
        tone: 'unknown-tone',
      },
      'notice'
    )
    expect(res).toEqual({
      mode: 'notice',
      tone: 'primary',
      kicker: 'Notice',
      title: 'All synced',
      message: 'Everything is live.',
      details: '',
      confirmLabel: 'Got it',
      cancelLabel: 'Cancel',
    })
  })
})

describe('Zero native browser popups across public and admin code', () => {
  const sourceFiles = collectSourceFiles(SRC_DIR)

  it('has no window/global alert, confirm, or prompt calls in src/', () => {
    const nativePopupPattern =
      /(?:^|[^\w$.])(?:(?:window|globalThis|self)\.)?(?:alert|confirm|prompt)\s*\(/
    const offenders = []

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      if (nativePopupPattern.test(content)) {
        offenders.push(path.relative(SRC_DIR, filePath))
      }
    }

    expect(offenders).toEqual([])
  })

  it('has no beforeunload browser dialog listeners in src/', () => {
    const offenders = []

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      if (/beforeunload/i.test(content)) {
        offenders.push(path.relative(SRC_DIR, filePath))
      }
    }

    expect(offenders).toEqual([])
  })

  it('marks every <form> element in src/ with noValidate to prevent native browser tooltips', () => {
    const formOpenTagPattern = /<form\b[^>]*>/g
    const missingNoValidate = []

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      const matches = content.match(formOpenTagPattern) || []
      for (const tag of matches) {
        if (!/\bnoValidate\b/.test(tag)) {
          missingNoValidate.push({
            file: path.relative(SRC_DIR, filePath),
            tag,
          })
        }
      }
    }

    expect(missingNoValidate).toEqual([])
  })
})
