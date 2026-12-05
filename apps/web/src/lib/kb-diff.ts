/** A paragraph diff of two KB revisions (SPEC-001, CHG-042: AC-001-63). Pure; runs in the browser. */
import type { Revision } from '@/lib/kb-editor-api'

export type DiffKind = 'same' | 'removed' | 'added'
export type DiffParagraph = { kind: DiffKind; text: string }

/** Above this many comparison cells the diff falls back to removed-then-added, so the page never stalls. */
export const DIFF_CELL_LIMIT = 250_000

/** Split as the article page does: CRLF and CR to LF, on runs of blank lines, trimmed, empty ones dropped. */
export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p)
}

export function diffParagraphs(a: string, b: string): DiffParagraph[] {
  const x = splitParagraphs(a)
  const y = splitParagraphs(b)
  let start = 0
  while (start < x.length && start < y.length && x[start] === y[start]) start++
  let endX = x.length
  let endY = y.length
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    endX--
    endY--
  }
  const head = x.slice(0, start).map((text) => ({ kind: 'same' as const, text }))
  const tail = x.slice(endX).map((text) => ({ kind: 'same' as const, text }))
  const xs = x.slice(start, endX)
  const ys = y.slice(start, endY)
  const n = xs.length
  const m = ys.length
  const removed = (t: string) => ({ kind: 'removed' as const, text: t })
  const added = (t: string) => ({ kind: 'added' as const, text: t })
  if (n === 0 || m === 0 || n * m > DIFF_CELL_LIMIT) return [...head, ...xs.map(removed), ...ys.map(added), ...tail]

  // lcs[i][j] = the LCS length of xs[i..] and ys[j..].
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = xs[i] === ys[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const mid: DiffParagraph[] = []
  let rem: DiffParagraph[] = []
  let add: DiffParagraph[] = []
  const flush = () => {
    mid.push(...rem, ...add)
    rem = []
    add = []
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && xs[i] === ys[j]) {
      flush()
      mid.push({ kind: 'same', text: xs[i] })
      i++
      j++
    } else if (j >= m || (i < n && lcs[i + 1][j] >= lcs[i][j + 1])) {
      rem.push(removed(xs[i++]))
    } else {
      add.push(added(ys[j++]))
    }
  }
  flush()
  return [...head, ...mid, ...tail]
}

export type FieldKey = 'title' | 'category' | 'summary' | 'appliesTo' | 'symptoms' | 'cause' | 'resolution' | 'note'
export type FieldDiff = { key: FieldKey; label: string; changed: boolean; diff: DiffParagraph[] }
export type Comparison = { deleted: 'from' | 'to' | 'both' | null; fields: FieldDiff[] }

/** The editor's order and labels. */
export const COMPARE_FIELDS: { key: FieldKey; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'category', label: 'Category' },
  { key: 'summary', label: 'Summary' },
  { key: 'appliesTo', label: 'Applies to' },
  { key: 'symptoms', label: 'Symptoms' },
  { key: 'cause', label: 'Cause' },
  { key: 'resolution', label: 'Resolution' },
  { key: 'note', label: 'Note' },
]

/** Compares by slug for category, shows by name; a `null` note is empty. */
function value(r: Revision, key: FieldKey): { cmp: string; show: string } {
  if (key === 'category') return { cmp: r.category?.slug ?? '', show: r.category?.name ?? '' }
  const v = r[key] ?? ''
  return { cmp: v, show: v }
}

export function compareRevisions(from: Revision, to: Revision): Comparison {
  const df = from.contentDeleted === true
  const dt = to.contentDeleted === true
  if (df || dt) return { deleted: df && dt ? 'both' : df ? 'from' : 'to', fields: [] }
  return {
    deleted: null,
    fields: COMPARE_FIELDS.map(({ key, label }) => {
      const a = value(from, key)
      const b = value(to, key)
      if (key === 'category') {
        const changed = a.cmp !== b.cmp
        const diff: DiffParagraph[] = changed
          ? [...(a.show ? [{ kind: 'removed' as const, text: a.show }] : []), ...(b.show ? [{ kind: 'added' as const, text: b.show }] : [])]
          : b.show
            ? [{ kind: 'same', text: b.show }]
            : []
        return { key, label, changed, diff }
      }
      const diff = diffParagraphs(a.cmp, b.cmp)
      return { key, label, changed: diff.some((p) => p.kind !== 'same'), diff }
    }),
  }
}
