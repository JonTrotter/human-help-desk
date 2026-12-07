// SPEC-002 (CHG-076): the server tells browsers to keep every file under /assets/ for a year without asking
// (`immutable`, AC-002-69). That's only safe while each name there is Vite's content hash, so this test guards the two
// ways an unhashed file could reach dist/assets/ (AC-002-70).
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const WEB = path.resolve(__dirname, '../..')
const FIX = "Drop the immutable row in apps/api/src/spa.rs (AC-002-69) or keep the file out of assets/."
const NAME_SETTINGS = ['assetsDir', 'entryFileNames', 'chunkFileNames', 'assetFileNames']

describe('dist/assets/ holds only hashed files', () => {
  it('AC-002-70 public has no assets folder', () => {
    const found = path.join(WEB, 'public', 'assets')
    expect(existsSync(found), `found ${found}: Vite copies public/ unhashed. ${FIX}`).toBe(false)
  })

  it("AC-002-70 vite.config.ts keeps Vite's hashed names", () => {
    const source = readFileSync(path.join(WEB, 'vite.config.ts'), 'utf8')
    const found = NAME_SETTINGS.filter((name) => new RegExp(`\\b${name}\\b`).test(source))
    expect(found, `vite.config.ts sets ${found.join(', ')}. ${FIX}`).toEqual([])
  })
})
