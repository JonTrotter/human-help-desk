import { describe, expect, it } from 'vitest'
import type { Revision } from '@/lib/kb-editor-api'
import { compareRevisions, DIFF_CELL_LIMIT, diffParagraphs, splitParagraphs } from './kb-diff'

const rev = (over: Partial<Revision> = {}): Revision => ({
  revision: 1,
  status: 'published',
  live: false,
  authorName: null,
  submittedAt: null,
  reviewedBy: null,
  reviewedAt: null,
  number: 'KB0000003',
  baseRevision: null,
  title: 'T',
  category: { slug: 'peripherals', name: 'Peripherals' },
  summary: 'S',
  appliesTo: 'A',
  symptoms: 'Sy',
  cause: 'C',
  resolution: 'R',
  note: null,
  ...over,
})

describe('kb-diff', () => {
  it('AC-001-63 splits paragraphs as the article page does', () => {
    expect(splitParagraphs('one\r\n\r\ntwo\r\rthree\n \n\n  four  \nfive\n\n\n')).toEqual(['one', 'two', 'three', 'four  \nfive'])
    expect(diffParagraphs('a\r\n\r\nb', 'a\n\nb')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'same', text: 'b' },
    ])
  })

  it('AC-001-63 keeps common paragraphs and lists removed before added', () => {
    expect(diffParagraphs('a\n\nb\n\nc\n\nd', 'a\n\nx\n\nc\n\ny\n\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'y' },
      { kind: 'same', text: 'd' },
    ])
    expect(diffParagraphs('a\n\nb', 'c\n\nd')).toEqual([
      { kind: 'removed', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'c' },
      { kind: 'added', text: 'd' },
    ])
  })

  it('AC-001-63 equal and empty texts', () => {
    expect(diffParagraphs('a\n\nb', 'a\n\nb').every((p) => p.kind === 'same')).toBe(true)
    expect(diffParagraphs('', '')).toEqual([])
    expect(diffParagraphs('  \n\n ', 'x')).toEqual([{ kind: 'added', text: 'x' }])
    expect(diffParagraphs('x', '')).toEqual([{ kind: 'removed', text: 'x' }])
  })

  it('AC-001-63 above the cell limit it falls back to removed then added', () => {
    expect(DIFF_CELL_LIMIT).toBe(250_000)
    const a = ['head', ...Array.from({ length: 600 }, (_, i) => `a${i}`), 'shared', 'tail'].join('\n\n')
    const b = ['head', ...Array.from({ length: 600 }, (_, i) => `b${i}`), 'shared', 'tail'].join('\n\n')
    const d = diffParagraphs(a, b)
    expect(d[0]).toEqual({ kind: 'same', text: 'head' })
    expect(d.at(-1)).toEqual({ kind: 'same', text: 'tail' })
    const mid = d.slice(1, -1)
    // 'shared' is a common trailing paragraph too, so it's stripped as same.
    expect(d.at(-2)).toEqual({ kind: 'same', text: 'shared' })
    const changed = mid.slice(0, -1)
    expect(changed).toHaveLength(1200)
    expect(changed.slice(0, 600).every((p) => p.kind === 'removed')).toBe(true)
    expect(changed.slice(600).every((p) => p.kind === 'added')).toBe(true)
    // Under the limit the LCS still finds a common middle paragraph.
    const small = diffParagraphs('a\n\nm\n\nb', 'c\n\nm\n\nd')
    expect(small.map((p) => p.kind)).toEqual(['removed', 'added', 'same', 'removed', 'added'])
  })

  it("AC-001-63 compareRevisions compares the 8 fields in the editor's order, category by slug, null note as empty", () => {
    const from = rev({ cause: 'old', note: null })
    const to = rev({ revision: 2, cause: 'new', note: '', category: { slug: 'peripherals', name: 'Renamed' } })
    const c = compareRevisions(from, to)
    expect(c.deleted).toBeNull()
    expect(c.fields.map((f) => f.label)).toEqual(['Title', 'Category', 'Summary', 'Applies to', 'Symptoms', 'Cause', 'Resolution', 'Note'])
    expect(c.fields.filter((f) => f.changed).map((f) => f.label)).toEqual(['Cause'])
    expect(c.fields[5].diff).toEqual([
      { kind: 'removed', text: 'old' },
      { kind: 'added', text: 'new' },
    ])
    const cat = compareRevisions(from, rev({ category: { slug: 'access-and-badges', name: 'Access & Badges' } })).fields[1]
    expect(cat.changed).toBe(true)
    expect(cat.diff).toEqual([
      { kind: 'removed', text: 'Peripherals' },
      { kind: 'added', text: 'Access & Badges' },
    ])
  })

  it('AC-001-63 compareRevisions reports a deleted side and no fields', () => {
    expect(compareRevisions(rev({ contentDeleted: true }), rev())).toEqual({ deleted: 'from', fields: [] })
    expect(compareRevisions(rev(), rev({ contentDeleted: true }))).toEqual({ deleted: 'to', fields: [] })
  })
})
