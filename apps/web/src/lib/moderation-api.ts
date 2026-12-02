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

export type HeldItem = {
  kind: 'ticket' | 'reply' | 'kb_revision'
  id: string
  ticketNumber: string | null
  articleNumber?: string
  revision?: number
  isOwn?: boolean
  authorName: string
  createdAt: string
  content:
    | { type: string; summary: string; description: string; affectedHuman: string }
    | { body: string; ticketSummary: string }
    | KbContent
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
