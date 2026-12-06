/** The Spicy box API (SPEC-009, AC-009-11, AC-009-12). */
import { SignedOutError } from '@/lib/tickets-api'

export { MODERATION_LABEL } from '@/lib/tickets-api'

export type ReasonCode =
  | 'spiciness'
  | 'backstop'
  | 'low_confidence'
  | 'incomplete_verdict'
  | 'real_person'
  | 'personal_data'
  | 'classifier_unavailable'
  | 'kb_review'

export type Reason = { code: ReasonCode; category?: string; score: number | null; threshold: number | null }

export type KbContent = {
  title: string
  category: { slug: string; name: string }
  summary: string
  appliesTo: string
  symptoms: string
  cause: string
  resolution: string
  note: string | null
  isNewArticle: boolean
  changed: string[]
  stale: boolean
}

export type TicketContent = { type: string; summary: string; description: string; affectedHuman: string }
export type ReplyContent = { body: string; ticketSummary: string }

export type HeldItem = {
  kind: 'ticket' | 'reply' | 'kb_revision'
  id: string
  ticketNumber: string | null
  /** A held internal note (AC-009-11). */
  internal?: boolean
  articleNumber?: string
  revision?: number
  isOwn?: boolean
  /** Whether the Moderator can edit it, decided by the API (AC-009-11, AC-009-81). */
  editable?: boolean
  authorName: string
  createdAt: string
  content: TicketContent | ReplyContent | KbContent
  verdict: {
    backend: string
    spiciness: number | null
    confidence: number | null
    categories: { name: string; score: number }[]
    classifiedAt: string
  } | null
  reasons: Reason[]
}

export type ModerationQueue = { items: HeldItem[]; total: number; page: number; pageSize: number }

export class ForbiddenError extends Error {}
export class AlreadyReviewedError extends Error {}
/** A KB approval whose base isn't live any more (AC-009-23). The item stays. */
export class StaleError extends Error {}
/** A `make_public` or `take_down` on an item that changed since the page loaded (AC-009-28). */
export class ChangedError extends Error {}
export type Decision = 'approve' | 'reject' | 'make_public' | 'take_down'
export const STALE_MESSAGE =
  'A newer version of this article was published after this change was submitted. Reject it, and its author can submit again.'

/** `GET /api/moderation/queue?page=N`. */
export async function fetchModerationQueue(page: number, signal?: AbortSignal): Promise<ModerationQueue> {
  const res = await fetch(`/api/moderation/queue?page=${page}`, {
    signal,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 403) throw new ForbiddenError()
  if (!res.ok) throw new Error(`GET /api/moderation/queue failed with ${res.status}`)
  return (await res.json()) as ModerationQueue
}

/** `POST /api/moderation/items/{kind}/{id}/decision`. */
export async function decideItem(item: Pick<HeldItem, 'kind' | 'id'>, decision: Decision, note: string) {
  const res = await fetch(
    `/api/moderation/items/${item.kind}/${encodeURIComponent(item.id)}/decision`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(note.trim() ? { decision, note } : { decision }),
    },
  )
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 409) {
    const b = (await res.json().catch(() => ({}))) as { error?: string }
    if (b.error === STALE_MESSAGE) throw new StaleError(b.error)
    if (decision === 'make_public' || decision === 'take_down') throw new ChangedError()
    throw new AlreadyReviewedError()
  }
  if (!res.ok) throw new Error(`decision failed with ${res.status}`)
}

/** The longest note, in Unicode scalar values (AC-009-12). */
export const NOTE_MAX = 280

const two = (n: number | null) => (n ?? 0).toFixed(2)

/** One "Why it was held" line (AC-009-15). Score parts are returned separately so they render in Mono. */
export function reasonText(r: Reason): string {
  switch (r.code) {
    case 'spiciness':
      return `Spiciness ${(r.score ?? 0).toFixed(1)} of 4. Holds at ${(r.threshold ?? 0).toFixed(1)}.`
    case 'backstop':
      return `Flagged category: ${r.category ?? 'unknown'} ${two(r.score)}.`
    case 'low_confidence':
      return `Classifier unsure: confidence ${two(r.score)}. Holds below ${two(r.threshold)}.`
    case 'incomplete_verdict':
      return "The classifier's answer was incomplete."
    case 'real_person':
      return `Possible harassment of a real person: ${two(r.score)}.`
    case 'personal_data':
      return `Possible personal data: ${two(r.score)}.`
    case 'kb_review':
      return 'Knowledge Base changes always need a moderator.'
    default:
      return 'The classifier was unavailable. Review it by hand.'
  }
}

// ---- Appeals (CHG-027, AC-009-41 to AC-009-53) ----

/** An item's appeal state, for its author only (AC-009-48). */
export type AppealStatus = 'available' | 'not_appealable' | 'closed' | 'open' | 'upheld' | 'overturned'
export type AuthorAppeal = { status: AppealStatus; on?: 'rejection' | 'edit'; decidedAt: string | null }

/** The longest appeal reason, in Unicode scalar values (AC-009-41). */
export const APPEAL_REASON_MAX = 280
export const APPEAL_REASON_ERROR = 'Tell the moderators why, in 280 characters or fewer.'

/** The author's appeal lines (AC-009-49). */
export const APPEAL_LINES = {
  not_appealable: "This decision can't be appealed.",
  open: "Appeal sent. A different moderator will review it. The text won't be deleted while the appeal is open.",
  upheld: 'Appeal reviewed. The decision stands. The text will be deleted 30 days after the appeal was decided.',
} as const

/** The author's lines for an appeal of an edit (AC-009-80). */
export const EDIT_APPEAL_LINES = {
  open: "Appeal sent. A different moderator will review the edit. Your original text won't be deleted while the appeal is open.",
  upheld: 'Appeal reviewed. The edit stands. Your original text will be deleted 30 days after the appeal was decided.',
} as const

/** A filing `409` (AC-009-41 step 8), with its `code` and the API's message. */
export class AppealConflictError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** `POST /api/moderation/items/{kind}/{id}/appeal`. */
export async function fileAppeal(kind: 'ticket' | 'reply', id: string, reason: string): Promise<void> {
  const res = await fetch(`/api/moderation/items/${kind}/${encodeURIComponent(id)}/appeal`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ reason }),
  })
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 409) {
    const b = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
    throw new AppealConflictError(b.code ?? '', b.error ?? '')
  }
  if (!res.ok) throw new Error(`appeal failed with ${res.status}`)
}

export type AppealItem = Omit<HeldItem, 'createdAt' | 'articleNumber' | 'revision' | 'content'> & {
  content: TicketContent | ReplyContent
  appealId: string
  kind: 'ticket' | 'reply'
  appealedAt: string
  reason: string
  /** `rejection` or `edit` (AC-009-79). */
  appealOn?: 'rejection' | 'edit'
  original: {
    by: 'classifier' | 'moderator'
    decision: 'reject' | 'take_down' | 'edit_approve'
    moderatorName: string | null
    note: string | null
    decidedAt: string | null
    /** For an appeal of an edit: the reason and the stored original text. */
    edit?: { reason: EditReason | null; original: EditOriginal | null }
  }
  isOwnDecision: boolean
}
export type AppealsPage = { items: AppealItem[]; total: number; page: number; pageSize: number }

/** `GET /api/moderation/appeals?page=N`. */
export async function fetchAppeals(page: number, signal?: AbortSignal): Promise<AppealsPage> {
  const res = await fetch(`/api/moderation/appeals?page=${page}`, {
    signal,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 403) throw new ForbiddenError()
  if (!res.ok) throw new Error(`GET /api/moderation/appeals failed with ${res.status}`)
  return (await res.json()) as AppealsPage
}

/** A `403` on an appeal decision, with the API's message (AC-009-53). */
export class AppealForbiddenError extends Error {}

/** `POST /api/moderation/appeals/{appealId}/decision`. */
export async function decideAppeal(appealId: string, decision: 'overturn' | 'uphold', note: string) {
  const res = await fetch(`/api/moderation/appeals/${encodeURIComponent(appealId)}/decision`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(note.trim() ? { decision, note } : { decision }),
  })
  if (res.status === 401) throw new SignedOutError()
  if (res.status === 409) throw new AlreadyReviewedError()
  if (res.status === 403) {
    const b = (await res.json().catch(() => ({}))) as { error?: string }
    throw new AppealForbiddenError(b.error ?? 'Appeals need the Moderator or Admin role.')
  }
  if (!res.ok) throw new Error(`appeal decision failed with ${res.status}`)
}

// ---- Moderation edits (CHG-061, AC-009-72, AC-009-81) ----

/** The marker that replaces each removed part (AC-009-72). */
export const REMOVED = '[removed]'
export type EditReason = 'personal_data' | 'content_policy'
export type EditOriginal = { summary: string; description: string } | { body: string }

/** The edit reasons, in form order, with their labels (AC-009-81). */
export const EDIT_REASONS: { code: EditReason; label: string }[] = [
  { code: 'personal_data', label: 'To remove personal details' },
  { code: 'content_policy', label: 'To remove content that breaks the Content Policy' },
]

export const EDIT_MESSAGES = {
  unchanged: 'Remove something, or approve it as it is.',
  notRedaction: 'You can only remove text. Replace each part you remove with [removed].',
  noReason: "Choose why you're editing it.",
  failed: "We couldn't save the edit. Check your connection and try again.",
} as const

/**
 * Trims the way Rust's `str::trim` does: Unicode `White_Space` only. JavaScript's `trim()` also strips U+FEFF,
 * so it would let the form pass text the API refuses.
 */
export const trimLikeApi = (s: string) => s.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')

/** The same rule as the API's `is_redaction` (AC-009-72): trimmed text, Unicode scalars, leftmost-first. */
export function isRedaction(original: string, edited: string): boolean {
  const o = Array.from(trimLikeApi(original))
  const e = trimLikeApi(edited)
  const segments = e.split(REMOVED).map((s) => Array.from(s))
  if (segments.length === 1) return e === trimLikeApi(original)
  const eq = (at: number, seg: string[]) => seg.every((c, i) => o[at + i] === c)
  const first = segments[0]
  const last = segments[segments.length - 1]
  if (first.length > o.length || !eq(0, first)) return false
  let end = first.length
  for (const seg of segments.slice(1, -1)) {
    let found = -1
    for (let i = end + 1; i + seg.length <= o.length; i++) {
      if (eq(i, seg)) {
        found = i
        break
      }
    }
    if (found < 0) return false
    end = found + seg.length
  }
  return o.length >= last.length && o.length - last.length > end && eq(o.length - last.length, last)
}

/** A `400` on one field, a `409` `not_editable`, or a `429`: the API's message, keeping what was typed. */
export class EditRefusedError extends Error {
  field: string | null
  constructor(message: string, field: string | null) {
    super(message)
    this.field = field
  }
}

export type EditBody =
  | { summary: string; description: string; reason: EditReason; note?: string }
  | { body: string; reason: EditReason; note?: string }

/** `POST /api/moderation/items/{kind}/{id}/edit` (AC-009-73). */
export async function editItem(item: Pick<HeldItem, 'kind' | 'id'>, body: EditBody): Promise<void> {
  const res = await fetch(`/api/moderation/items/${item.kind}/${encodeURIComponent(item.id)}/edit`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.ok) return
  if (res.status === 401) throw new SignedOutError()
  const b = (await res.json().catch(() => ({}))) as { error?: string; field?: string; code?: string }
  if (res.status === 409 && b.code !== 'not_editable') throw new AlreadyReviewedError()
  if ((res.status === 409 || res.status === 429 || (res.status === 400 && b.field)) && b.error) {
    throw new EditRefusedError(b.error, res.status === 400 ? (b.field ?? null) : null)
  }
  throw new Error(`edit failed with ${res.status}`)
}
