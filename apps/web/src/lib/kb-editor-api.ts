/** The KB Editor API (SPEC-001, CHG-021: AC-001-41 to AC-001-47). */
import { SignedOutError } from '@/lib/tickets-api'

export type KbFields = {
  title: string
  category: string | null
  summary: string
  appliesTo: string
  symptoms: string
  cause: string
  resolution: string
  note: string | null
}
export type Draft = KbFields & { lockVersion: number; baseRevision: number | null; savedAt: string }
export type RevisionStatus = 'pending' | 'held' | 'published' | 'rejected'
export type EditorState = {
  number: string
  published: boolean
  liveRevision: number | null
  live: KbFields | null
  draft: Draft | null
  waiting: { revision: number; status: RevisionStatus }[]
}
export type RevisionSummary = {
  revision: number
  status: RevisionStatus
  live: boolean
  /** `null` unless the reader is the author, a Moderator or an Admin (AC-001-47 as modified by CHG-032). */
  authorName: string | null
  submittedAt: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  /** Its text was deleted 30 days after a rejection; the text fields are then `""` (AC-009-37). */
  contentDeleted?: boolean
}

/** What the revision page shows in place of deleted text (AC-009-38). */
export const DELETED_REVISION = {
  title: 'Revision text deleted',
  body: "This revision wasn't approved, and its text was deleted 30 days later.",
} as const
export type RevisionPage = { items: RevisionSummary[]; total: number; page: number }
export type Revision = RevisionSummary &
  Omit<KbFields, 'category'> & { number: string; baseRevision: number | null; category: { slug: string; name: string } | null }

/** Q231's words. Never ticket state labels (AC-001-53). */
export const REVISION_LABEL: Record<RevisionStatus | 'draft', string> = {
  draft: 'Draft',
  pending: 'Checking',
  held: 'Pending review',
  rejected: 'Not approved',
  published: 'Published',
}

export const BLANK: KbFields = {
  title: '',
  category: null,
  summary: '',
  appliesTo: '',
  symptoms: '',
  cause: '',
  resolution: '',
  note: null,
}

export const MAX: Record<keyof KbFields, number> = {
  title: 120,
  category: 64,
  summary: 280,
  appliesTo: 280,
  symptoms: 4000,
  cause: 4000,
  resolution: 4000,
  note: 1000,
}

export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}
/** A `400` with a field, or a `409` with a code. */
export class ApiError extends Error {
  status: number
  field?: keyof KbFields
  code?: string
  liveRevision?: number | null
  constructor(message: string, status: number, field?: keyof KbFields, code?: string, liveRevision?: number | null) {
    super(message)
    this.status = status
    this.field = field
    this.code = code
    this.liveRevision = liveRevision
  }
}

const norm = (s: string) => s.replace(/\r\n?/g, '\n').trim()
const len = (s: string) => [...s].length
/** The API's list (`invisible()` in `kb/editor.rs`): every Default_Ignorable_Code_Point, every other format character, and the separators (AC-001-44). */
const INVISIBLE: [number, number][] = [
  [0xad, 0xad], [0x34f, 0x34f], [0x600, 0x605], [0x61c, 0x61c], [0x6dd, 0x6dd], [0x70f, 0x70f], [0x890, 0x891],
  [0x8e2, 0x8e2], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x2028, 0x202e],
  [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xfffb],
  [0x110bd, 0x110bd], [0x110cd, 0x110cd], [0x13430, 0x1343f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
]
const invisible = (cp: number) => INVISIBLE.some(([lo, hi]) => cp >= lo && cp <= hi)
const control = (cp: number) => cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)

/** Same rule as the API's `hidden()`: emoji keep U+FE0F after, and U+200D between, visible non-ASCII characters. */
function hidden(s: string, multiLine: boolean) {
  const cps = [...s].map((c) => c.codePointAt(0)!)
  const base = (i: number) => i >= 0 && i < cps.length && cps[i] > 0x7f && !control(cps[i]) && !invisible(cps[i])
  return cps.some((cp, i) => {
    if (control(cp)) return !(multiLine && cp === 0x0a)
    if (cp === 0xfe0f) return !base(i - 1)
    if (cp === 0x200d) return !((base(i - 1) || (cps[i - 1] === 0xfe0f && base(i - 2))) && base(i + 1))
    return invisible(cp)
  })
}

/** The same checks as the API (AC-001-44). `submit` requires every required field. */
export function validateFields(f: KbFields, submit: boolean): { field: keyof KbFields; message: string }[] {
  const errors: { field: keyof KbFields; message: string }[] = []
  const add = (field: keyof KbFields, message: string) => {
    if (!errors.some((e) => e.field === field)) errors.push({ field, message })
  }
  const t = norm(f.title)
  if (!t && submit) add('title', 'Add a title.')
  if (len(t) > 120) add('title', 'Keep the title to 120 characters or fewer.')
  if (!f.category && submit) add('category', 'Choose a category.')
  const s = norm(f.summary)
  if (!s && submit) add('summary', 'Add a summary.')
  if (len(s) > 280) add('summary', 'Keep the summary to 280 characters or fewer.')
  const a = norm(f.appliesTo)
  if (!a && submit) add('appliesTo', 'Add who this applies to.')
  if (len(a) > 280) add('appliesTo', 'Keep this to 280 characters or fewer.')
  for (const [k, missing] of [
    ['symptoms', 'Add the symptoms.'],
    ['cause', 'Add the cause.'],
    ['resolution', 'Add the resolution.'],
  ] as const) {
    const v = norm(f[k])
    if (!v && submit) add(k, missing)
    if (len(v) > 4000) add(k, 'Keep each section to 4,000 characters or fewer.')
  }
  if (len(norm(f.note ?? '')) > 1000) add('note', 'Keep the note to 1,000 characters or fewer.')
  for (const k of ['title', 'summary', 'appliesTo'] as const) {
    if (hidden(norm(f[k]), false)) add(k, 'Remove hidden formatting characters.')
  }
  for (const k of ['symptoms', 'cause', 'resolution', 'note'] as const) {
    if (hidden(norm(f[k] ?? ''), true)) add(k, 'Remove hidden formatting characters.')
  }
  return errors
}

async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method,
    signal,
    credentials: 'same-origin',
    headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 403) throw new ForbiddenError()
  if (res.status === 404) throw new NotFoundError()
  if (res.status === 400 || res.status === 409) {
    const b = (await res.json().catch(() => ({}))) as { error?: string; field?: keyof KbFields; code?: string; liveRevision?: number | null }
    throw new ApiError(b.error ?? 'Request failed', res.status, b.field, b.code, b.liveRevision)
  }
  if (!res.ok) throw new Error(`${method} ${url} failed with ${res.status}`)
  return (await res.json()) as T
}

const base = (number: string) => `/api/kb/articles/${encodeURIComponent(number)}`

export const fetchEditor = (number: string, signal?: AbortSignal) => call<EditorState>('GET', `${base(number)}/draft`, undefined, signal)
export const createArticle = (f: KbFields) => call<{ number: string; draft: Draft }>('POST', '/api/kb/articles', f)
export const saveDraft = (number: string, f: KbFields, lockVersion: number | null) =>
  call<Draft>('PUT', `${base(number)}/draft`, { ...f, lockVersion })
export const submitDraft = (number: string, lockVersion: number, confirmBase: number | null) =>
  call<{ revision: number; status: 'pending' }>('POST', `${base(number)}/draft/submit`, { lockVersion, confirmBase })
export const fetchRevisions = (number: string, signal?: AbortSignal) =>
  call<RevisionPage>('GET', `${base(number)}/revisions`, undefined, signal)
export const fetchRevision = (number: string, rev: string, signal?: AbortSignal) =>
  call<Revision>('GET', `${base(number)}/revisions/${encodeURIComponent(rev)}`, undefined, signal)

/**
 * A revision number from a URL (`:rev`, `from`, `to`; AC-001-55, AC-001-67): 1 to 9 digits, without leading zeros,
 * so each view has one URL. `null` for anything else; `'007'` gives `'7'`.
 */
export function canonicalRev(raw: string): string | null {
  return /^\d{1,9}$/.test(raw) ? String(Number(raw)) : null
}

/** The 6 categories (AC-001-4, Q179). */
export const KB_CATEGORIES: { slug: string; name: string }[] = [
  { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
  { slug: 'sleep-and-firmware', name: 'Sleep & Firmware' },
  { slug: 'meetings-and-connectivity', name: 'Meetings & Connectivity' },
  { slug: 'access-and-badges', name: 'Access & Badges' },
  { slug: 'performance-and-motivation', name: 'Performance & Motivation' },
  { slug: 'peripherals', name: 'Peripherals' },
]

/** Employees and Moderators edit the KB (AC-001-39). */
export const canEditKb = (roles: string[] | undefined) => !!roles && (roles.includes('employee') || roles.includes('moderator'))

/** A revision's 8 fields as a draft body: `category` as its slug, `note` as given (AC-001-66). */
export const revisionFields = (r: Revision): KbFields => ({
  title: r.title,
  category: r.category?.slug ?? null,
  summary: r.summary,
  appliesTo: r.appliesTo,
  symptoms: r.symptoms,
  cause: r.cause,
  resolution: r.resolution,
  note: r.note,
})

/** The copy for "Restore as draft" (AC-001-66). Plain, no jokes. */
export const RESTORE_MESSAGES = {
  button: 'Restore as draft',
  busy: 'Restoring…',
  question: (rev: number) => `You already have a draft of this article. Restoring v${rev} replaces it.`,
  replace: 'Replace my draft',
  cancel: 'Cancel',
  done: (rev: number) => `Restored v${rev} as your draft.`,
  invalid: (rev: number, message: string) => `We couldn't restore v${rev}: ${message}`,
  signedOut: "You're signed out. Sign in to continue.",
  failed: "We couldn't restore this version. Check your connection and try again.",
} as const
