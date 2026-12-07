// SPEC-002 (CHG-075): the build's size limit on JavaScript files (AC-002-67).
import { describe, expect, it, vi } from 'vitest'
import { budgetMessage, CHUNK_BUDGET_BYTES, chunkBudget, oversizedChunks } from '../../chunk-budget'

type Hook = (this: { error: (message: string) => never }, options: unknown, bundle: Record<string, unknown>) => void

function runPlugin(bundle: Record<string, unknown>) {
  const error = vi.fn((message: string) => {
    throw new Error(message)
  })
  const hook = chunkBudget().generateBundle as unknown as Hook
  hook.call({ error: error as unknown as (message: string) => never }, {}, bundle)
  return error
}

const chunk = (fileName: string, bytes: number) => ({ type: 'chunk', fileName, code: 'x'.repeat(bytes) })
const asset = (fileName: string, bytes: number) => ({ type: 'asset', fileName, source: new Uint8Array(bytes) })

describe('chunkBudget', () => {
  it('AC-002-67 the limit is Vite’s own 500 kB', () => {
    expect(CHUNK_BUDGET_BYTES).toBe(500_000)
    expect(chunkBudget().apply).toBe('build')
  })

  it('AC-002-67 files at the limit pass', () => {
    expect(oversizedChunks([{ fileName: 'assets/index-a.js', size: 500_000 }])).toEqual([])
    expect(oversizedChunks([{ fileName: 'assets/small-a.js', size: 10 }])).toEqual([])
    expect(() => runPlugin({ a: chunk('assets/index-a.js', 500_000) })).not.toThrow()
  })

  it('AC-002-67 a file over 500 kB fails the build', () => {
    const files = [
      { fileName: 'assets/index-a.js', size: 500_001 },
      { fileName: 'assets/StatusPage-b.js', size: 6_000 },
      { fileName: 'assets/TicketPage-c.js', size: 612_345 },
    ]
    expect(oversizedChunks(files)).toEqual([files[0], files[2]])
    expect(budgetMessage(oversizedChunks(files))).toBe(
      'JavaScript files over the 500 kB limit (AC-002-67):\n  assets/index-a.js: 500.0 kB\n  assets/TicketPage-c.js: 612.3 kB',
    )
    expect(() =>
      runPlugin({ a: chunk('assets/index-a.js', 500_001), b: chunk('assets/Other-b.js', 600_000) }),
    ).toThrow(/assets\/index-a\.js: 500\.0 kB\n {2}assets\/Other-b\.js: 600\.0 kB/)
  })

  it('AC-002-67 only JavaScript counts', () => {
    const files = [
      { fileName: 'assets/index-a.css', size: 900_000 },
      { fileName: 'assets/plex-sans.woff2', size: 900_000 },
      { fileName: 'assets/big.svg', size: 900_000 },
    ]
    expect(oversizedChunks(files)).toEqual([])
    expect(() => runPlugin({ a: asset('assets/index-a.css', 900_000), b: asset('assets/font.woff2', 900_000) })).not.toThrow()
  })
})
