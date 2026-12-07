/** Client for tickets (SPEC-006). The server validates everything again and calculates priority itself. */

import { TICKET_TYPES } from '@/lib/ticket-types'

/** A ticket's or reply's moderation status (AC-009-5). */
export type Moderation = 'pending' | 'published' | 'held' | 'rejected'

/** Author-facing labels (AC-009-18). They never reuse the ticket state labels. */
export const MODERATION_LABEL: Record<Exclude<Moderation, 'published'>, string> = {
  pending: 'Checking',
  held: 'Pending review',
  rejected: 'Not approved',
}

export type Level = 'high' | 'medium' | 'low'
export type Priority = 'P1' | 'P2' | 'P3' | 'P4'

export type TicketForm = {
  type: string
  name: string
  role: string
  tenureYears: string
  summary: string
  description: string
  impact: Level
  urgency: Level
}

export type FieldName = 'type' | 'name' | 'role' | 'tenureYears' | 'summary' | 'description' | 'impact' | 'urgency'
export type FieldErrors = Partial<Record<FieldName, string>>

export type Ticket = {
  number: string
  type: string
  summary: string
  description: string
  affectedHuman: { name: string; role: string; tenureYears: number }
  impact: Level
  urgency: Level
  priority: Priority
  state: string
  /** The moderation status (AC-009-18). */
  moderation: Moderation
  createdAt: string
  /** `null` for readers who aren't its author or staff (AC-006-41). */
  authorName: string | null
  /** Whether anyone, signed in or not, can read it (AC-009-18). */
  isPublic?: boolean
  /** Its text was deleted 30 days after a rejection; the text fields are then `""` (AC-009-37). */
  contentDeleted?: boolean
  /** The appeal state, for its author only; `null` for everyone else (AC-009-48). */
  appeal?: {
    status: 'available' | 'not_appealable' | 'closed' | 'open' | 'upheld' | 'overturned'
    on?: 'rejection' | 'edit'
    decidedAt: string | null
  } | null
  /** A Moderator's edit (AC-009-77). `reason` and `original` are null for other readers. */
  moderatorEdit?: ModeratorEdit | null
  /** Oldest first (AC-006-23). */
  replies: Reply[]
  /** Whether the visitor may reply (AC-006-20). */
  canReply: boolean
  /** Whether the visitor may add an internal note (AC-006-99). */
  canAddNote?: boolean
  /** Scripted events that are due, in step order (AC-006-33). */
  events?: TicketEvent[]
  /** The SLA snapshot at the server's now (AC-006-33). */
  sla?: Sla
  /** The caller's capacity for state actions, or `null` (AC-006-114). */
  stateActor?: 'agent' | 'requester' | null
  /** The states the caller may move the ticket to, in order (AC-006-113). */
  stateTargets?: string[]
  /** Every recorded state change, oldest first (AC-006-114). */
  stateChanges?: StateChange[]
  /** `"you"`, `"agent"` or `null` when no one holds the ticket (AC-006-133). */
  assignee?: 'you' | 'agent' | null
  /** The assignee's name, only for readers allowed to see it (AC-006-133). */
  assigneeName?: string | null
  /** The latest assignment change's `id`, sent as `from` (AC-006-133). */
  assignmentId?: number | null
  /** The assignment actions the caller may take (AC-006-132). */
  assignTargets?: AssignAction[]
  /** Every assignment change, oldest first (AC-006-133). */
  assignmentChanges?: AssignmentChange[]
}

export type AssignAction = 'take' | 'release'

/** One recorded assignment change (AC-006-133). Fixed labels only, never visitor text. */
export type AssignmentChange = {
  id: number
  action: AssignAction
  /** `null` unless the reader is the actor, a Moderator or an Admin (AC-006-133). */
  actorName: string | null
  at: string
}

/** One recorded state change (AC-006-114). Fixed labels only, never visitor text. */
export type StateChange = {
  id: number
  from: string
  to: string
  /** `null` unless the reader is the actor, a Moderator or an Admin (AC-006-114). */
  actorName: string | null
  actorRole: 'agent' | 'requester'
  at: string
}

/** One scripted system event (AC-006-33). Its text is a fixed line, never visitor text. */
export type TicketEvent = {
  step: number
  kind: 'acknowledged' | 'state_changed' | 'sla_paused' | 'sla_resumed' | 'escalated' | 'sla_breached'
  at: string
  text: string
}

/** The SLA snapshot (AC-006-33). `pausedNote` is set only while the SLA is paused. */
export type Sla = {
  targetSeconds: number
  elapsedSeconds: number
  pausedNote: string | null
  /** True while the ticket is resolved: the meter doesn't tick (AC-006-117, AC-006-119). */
  stopped?: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Time remaining: `HH:MM:SS` under 24 hours, `Nd HH:MM` from 24 hours, with a leading `-` once breached (AC-006-36). */
export function formatSlaRemaining(seconds: number): string {
  const sign = seconds < 0 ? '-' : ''
  const s = Math.abs(Math.trunc(seconds))
  const [d, h, m] = [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60)]
  return d > 0 ? `${sign}${d}d ${pad(h)}:${pad(m)}` : `${sign}${pad(h)}:${pad(m)}:${pad(s % 60)}`
}

export type SlaState = 'on-track' | 'at-risk' | 'breached'

/** Elapsed percentage (rounded down), the bar value (capped at 100) and the state in words (AC-006-36). */
export function slaStatus(elapsed: number, target: number): { percent: number; value: number; status: SlaState; label: string } {
  const percent = Math.floor((elapsed * 100) / target)
  const status: SlaState = percent >= 100 ? 'breached' : percent >= 50 ? 'at-risk' : 'on-track'
  const label = { 'on-track': 'on track', 'at-risk': 'breach expected', breached: 'breached' }[status]
  return { percent, value: Math.min(Math.max(percent, 0), 100), status, label }
}

/** One reply on a ticket (AC-006-23). Every reply is held until moderation exists (Q203). */
export type Reply = {
  id: number
  body: string
  /** `null` for readers who aren't its author or staff (AC-006-41). */
  authorName: string | null
  authorRole: 'requester' | 'agent'
  /** An internal note, which the requester and the public never get (AC-006-99). */
  internal?: boolean
  /** Whether anyone can read it (AC-009-18). */
  isPublic?: boolean
  /** Its text was deleted 30 days after a rejection; `body` is then `""` (AC-009-37). */
  contentDeleted?: boolean
  /** The appeal state, for its author only; `null` for everyone else (AC-009-48). */
  appeal?: Ticket['appeal']
  moderatorEdit?: ModeratorEdit | null
  createdAt: string
  /** The moderation status (AC-009-18). */
  moderation: Moderation
}

export const LEVELS: readonly { value: Level; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

/** The standard ITSM impact × urgency matrix (AC-006-4). For display only: the server calculates its own. */
const MATRIX: Record<Level, Record<Level, Priority>> = {
  high: { high: 'P1', medium: 'P2', low: 'P3' },
  medium: { high: 'P2', medium: 'P3', low: 'P4' },
  low: { high: 'P3', medium: 'P4', low: 'P4' },
}

export function priorityFor(impact: Level, urgency: Level): Priority {
  return MATRIX[impact][urgency]
}

/** Priority labels (content style guide, Q114). */
export const PRIORITY_LABELS: Record<Priority, string> = {
  P1: 'Critical',
  P2: 'High',
  P3: 'Moderate',
  P4: 'Low',
}

/** Priority badge colors from the `priority-p1`…`priority-p4` tokens. The text always names the priority too. */
export const PRIORITY_BADGE: Record<Priority, string> = {
  P1: 'bg-priority-p1-subtle text-priority-p1',
  P2: 'bg-priority-p2-subtle text-priority-p2',
  P3: 'bg-priority-p3-subtle text-priority-p3',
  P4: 'bg-priority-p4-subtle text-priority-p4',
}

/** `createdAt` is always UTC (`2026-11-30T09:14:00Z`), shown as `2026-11-30 09:14 UTC` (style guide). */
export const isoDateTime = (utc: string) => `${utc.slice(0, 10)} ${utc.slice(11, 16)} UTC`

/** Deadpan state labels (content style guide, Q115). Unknown states show as they are. */
const STATE_LABELS: Record<string, string> = {
  new: 'New',
  triaged: 'Triaged',
  in_progress: 'In Progress',
  waiting_on_human: 'Awaiting Human Feelings',
  pending_budget: 'Pending Budget Cycle',
  root_cause_unknown: 'Root Cause: Unknown',
  scheduled: 'Scheduled · Very Risky',
  resolved: 'Resolved',
  resolved_disputed: 'Resolved (Allegedly)',
  reopened: 'Reopened Anyway',
  rejected: "Won't Do · Lovingly",
}

export function stateLabel(state: string) {
  return STATE_LABELS[state] ?? state
}

export type StepStatus = 'completed' | 'current' | 'not-started'
export type StateStep = { label: string; status: StepStatus }

/** The canonical path's default labels (design-spec §6.1). Steps 3 to 5 take the current state's label when it's on them. */
const STEP_DEFAULTS = ['new', 'triaged', 'in_progress', 'waiting_on_human', 'resolved'] as const

/** Which of the five steps each state sits on. Anything else (`rejected`, an unknown state) is off the path. */
const STEP_OF_STATE: Record<string, number> = {
  new: 0,
  triaged: 1,
  in_progress: 2,
  reopened: 2,
  waiting_on_human: 3,
  pending_budget: 3,
  root_cause_unknown: 3,
  scheduled: 3,
  resolved: 4,
  resolved_disputed: 4,
}

/**
 * The state stepper's five steps from the ticket's `state` alone (SPEC-006, AC-006-109), or `null` for a state off
 * the canonical path, so no stepper is drawn. Labels come from the fixed table, never the raw state string.
 */
export function stateSteps(state: string): StateStep[] | null {
  if (!Object.prototype.hasOwnProperty.call(STEP_OF_STATE, state)) return null
  const current = STEP_OF_STATE[state]
  return STEP_DEFAULTS.map((fallback, i) => ({
    label: STATE_LABELS[i === current ? state : fallback],
    status: i < current ? 'completed' : i === current ? 'current' : 'not-started',
  }))
}

/** The messages match the API's, so a server `400` maps to the same inline message (AC-006-8). */
export const MESSAGES: Record<FieldName, string> = {
  type: 'Choose a ticket type: Incident, Service Request, Problem or Change.',
  name: "Enter the affected human's name, up to 60 characters.",
  role: "Enter the affected human's role, up to 60 characters.",
  tenureYears: 'Enter tenure as a whole number of years from 0 to 80.',
  summary: 'Enter a summary of 5 to 120 characters.',
  description: 'Enter a description of 10 to 4,000 characters.',
  impact: 'Choose an impact: High, Medium or Low.',
  urgency: 'Choose an urgency: High, Medium or Low.',
}

/** The API's field names (AC-006-2) to the form's. */
const API_FIELDS: Record<string, FieldName> = {
  type: 'type',
  'affectedHuman.name': 'name',
  'affectedHuman.role': 'role',
  'affectedHuman.tenureYears': 'tenureYears',
  summary: 'summary',
  description: 'description',
  impact: 'impact',
  urgency: 'urgency',
}

/** Field order on the page. Focus goes to the first invalid one (AC-006-8). */
export const FIELD_ORDER: readonly FieldName[] = ['type', 'name', 'role', 'tenureYears', 'summary', 'description', 'impact', 'urgency']

/** Length in Unicode scalar values, like the API's `chars().count()` (AC-006-2). */
const scalars = (s: string) => [...s].length
const inRange = (s: string, min: number, max: number) => scalars(s.trim()) >= min && scalars(s.trim()) <= max

/** The same rules as the API (AC-006-2), so most mistakes are caught before sending. */
export function validateTicket(form: TicketForm): FieldErrors {
  const errors: FieldErrors = {}
  if (!['incident', 'request', 'problem', 'change'].includes(form.type)) errors.type = MESSAGES.type
  if (!inRange(form.name, 1, 60)) errors.name = MESSAGES.name
  if (!inRange(form.role, 1, 60)) errors.role = MESSAGES.role
  const tenure = form.tenureYears.trim()
  if (!/^\d{1,2}$/.test(tenure) || Number(tenure) > 80) errors.tenureYears = MESSAGES.tenureYears
  if (!inRange(form.summary, 5, 120)) errors.summary = MESSAGES.summary
  if (!inRange(form.description, 10, 4000)) errors.description = MESSAGES.description
  return errors
}

/** A `400` from the API, mapped to the form field it names (AC-006-8). */
export class TicketFieldError extends Error {
  readonly field: FieldName | undefined

  constructor(field: FieldName | undefined, message: string) {
    super(message)
    this.field = field
  }
}

/** `POST /api/tickets` (AC-006-1). Resolves to the new ticket's number. */
export async function createTicket(form: TicketForm): Promise<string> {
  const res = await fetch('/api/tickets', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      type: form.type,
      affectedHuman: { name: form.name.trim(), role: form.role.trim(), tenureYears: Number(form.tenureYears.trim()) },
      summary: form.summary.trim(),
      description: form.description.trim(),
      impact: form.impact,
      urgency: form.urgency,
    }),
  })
  const body = (await res.json().catch(() => ({}))) as { number?: unknown; error?: unknown; field?: unknown }
  if (res.status === 201 && typeof body.number === 'string') return body.number
  if (res.status === 400) {
    const field = typeof body.field === 'string' ? API_FIELDS[body.field] : undefined
    throw new TicketFieldError(field, field ? MESSAGES[field] : 'Check the ticket and try again.')
  }
  throw new Error(typeof body.error === 'string' ? body.error : `POST /api/tickets failed with ${res.status}`)
}

export class TicketNotFoundError extends Error {}

/** `GET /api/tickets/:number` (AC-006-6). */
export async function fetchTicket(number: string, signal?: AbortSignal): Promise<Ticket> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(number)}`, {
    signal,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (res.status === 404) throw new TicketNotFoundError()
  if (!res.ok) throw new Error(`GET /api/tickets failed with ${res.status}`)
  return (await res.json()) as Ticket
}

/** Ticket Queue tabs (AC-006-13). */
export type QueueTab = 'open' | 'resolved' | 'all'
export const QUEUE_TABS: readonly { value: QueueTab; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
]
export const QUEUE_PAGE_SIZE = 20
export const QUEUE_MAX_QUERY = 100

export type QueueItem = {
  number: string
  type: string
  summary: string
  priority: Priority
  state: string
  createdAt: string
  /** "Name (Role, N yrs)". */
  affectedHuman: string
  /** Its text was deleted 30 days after a rejection; `summary` and `affectedHuman` are then `""` (AC-009-37). */
  contentDeleted?: boolean
  /** Anyone can read it, signed out included (AC-006-87). */
  isPublic?: boolean
  /** Its moderation status, as on Ticket Detail (AC-006-93). Missing is treated as `published` (AC-006-95). */
  moderation?: Moderation
  /** `you`, `agent` or `null`, as Ticket Detail's `assignee` for the same reader (AC-006-141). Missing reads as `null`. */
  assignee?: 'you' | 'agent' | null
  /** The assignee's name, only where Ticket Detail shows it (AC-006-141). */
  assigneeName?: string | null
}

/** What's shown in place of deleted text (AC-009-38). Never stored, so the words can change without a migration. */
export const DELETED_TEXT = {
  ticketTitle: 'Ticket text deleted',
  ticketNote:
    "This ticket wasn't approved in review, and its text was deleted 30 days later. Only its author and moderators can see this record.",
  affectedHuman: 'Deleted',
  reply: "This reply wasn't approved, and its text was deleted 30 days later.",
} as const

export type QueuePage = {
  tickets: QueueItem[]
  total: number
  page: number
  pageSize: number
  counts: Record<QueueTab, number>
}

/** The queue's `visibility` filter (AC-006-85). */
export type QueueVisibility = 'public' | 'private'

/** The Ticket Queue's "Show" menu, in order (AC-006-89). "All tickets" is the default and stays out of the URL. */
export const QUEUE_SHOWS = [
  { value: 'all', label: 'All tickets' },
  { value: 'mine', label: 'My tickets' },
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Not public' },
] as const

export type QueueShow = (typeof QUEUE_SHOWS)[number]['value']

/** What a Show option asks the API for (AC-006-89). */
export function showParams(show: QueueShow): { mine?: boolean; visibility?: QueueVisibility } {
  if (show === 'mine') return { mine: true }
  if (show === 'public' || show === 'private') return { visibility: show }
  return {}
}

/** The Ticket Queue's "Sort" menu, in order (AC-006-107). "Newest first" is the default and stays out of the URL. */
export const QUEUE_SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'priority', label: 'Highest priority' },
] as const

export type QueueSort = (typeof QUEUE_SORTS)[number]['value']

/** The Ticket Queue's "Type" menu after "All types" (AC-006-129): `TICKET_TYPES`'s slugs, names and order. */
export const QUEUE_TYPES = TICKET_TYPES.map(({ slug, name }) => ({ value: slug, label: name }))

export type QueueType = (typeof TICKET_TYPES)[number]['slug']

/** The Ticket Queue's "Priority" menu after "All priorities" (AC-006-129), with the style guide's labels (Q114). */
export const QUEUE_PRIORITIES = (['P1', 'P2', 'P3', 'P4'] as const).map((value) => ({
  value,
  label: `${value} · ${PRIORITY_LABELS[value]}`,
}))

export type QueuePriority = (typeof QUEUE_PRIORITIES)[number]['value']

/** The Ticket Queue's "Assignee" menu for Agents (AC-006-139). "Anyone" sends nothing. */
export const QUEUE_ASSIGNEES = [
  { value: 'me', label: 'Assigned to me' },
  { value: 'none', label: 'Unassigned' },
] as const

export type QueueAssignee = (typeof QUEUE_ASSIGNEES)[number]['value']

export class SignedOutError extends Error {}

/**
 * `GET /api/tickets` (AC-006-12, AC-006-13). The visitor's own tickets, or every ticket for staff.
 * `mine` narrows any role to the tickets the account filed (AC-006-19); `visibility` to public or non-public
 * tickets within the reader's scope (AC-006-85). `sort` only orders the list, and the default (newest) isn't sent
 * (AC-006-105, AC-006-107). `type` and `priority` only narrow it, and are sent only when set (AC-006-127, AC-006-129).
 */
export async function fetchTicketQueue(
  query: {
    tab: QueueTab
    q?: string
    page: number
    mine?: boolean
    visibility?: QueueVisibility
    sort?: QueueSort
    type?: QueueType
    priority?: QueuePriority
    assignee?: QueueAssignee
  },
  signal?: AbortSignal,
): Promise<QueuePage> {
  const params = new URLSearchParams({ tab: query.tab, page: String(query.page) })
  if (query.q) params.set('q', query.q)
  if (query.mine) params.set('mine', 'true')
  if (query.visibility) params.set('visibility', query.visibility)
  if (query.sort && query.sort !== 'newest') params.set('sort', query.sort)
  if (query.type) params.set('type', query.type)
  if (query.priority) params.set('priority', query.priority)
  if (query.assignee) params.set('assignee', query.assignee)
  const res = await fetch(`/api/tickets?${params}`, {
    signal,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (res.status === 401) throw new SignedOutError()
  if (!res.ok) throw new Error(`GET /api/tickets failed with ${res.status}`)
  return (await res.json()) as QueuePage
}

/** The longest reply, in Unicode scalar values (AC-006-21). */
export const REPLY_MAX = 2000

/** The same messages as the API, so a server `400` maps to the same inline message (AC-006-27). */
export const REPLY_MESSAGES = {
  required: 'Required. Replies cannot be left blank.',
  tooLong: 'Keep replies to 2,000 characters or fewer.',
} as const

/** The API's reply rules (AC-006-21): trimmed, then 1–2,000 Unicode scalar values. Returns an error or `undefined`. */
export function validateReply(body: string): string | undefined {
  const n = scalars(body.trim())
  if (n === 0) return REPLY_MESSAGES.required
  if (n > REPLY_MAX) return REPLY_MESSAGES.tooLong
  return undefined
}

/** A `400` or `409` from the reply endpoint, shown inline under the field (AC-006-27). */
export class ReplyFieldError extends Error {}

/** `POST /api/tickets/:number/replies` (AC-006-20). Resolves to the stored reply. */
export async function sendReply(number: string, body: string): Promise<Reply> {
  return post(number, 'replies', body)
}

/** `POST /api/tickets/:number/notes` (AC-006-100). Resolves to the stored note; a `403` shows the API's message. */
export async function sendNote(number: string, body: string): Promise<Reply> {
  return post(number, 'notes', body)
}

async function post(number: string, route: 'replies' | 'notes', body: string): Promise<Reply> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(number)}/${route}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ body: body.trim() }),
  })
  const json = (await res.json().catch(() => ({}))) as Partial<Reply> & { error?: unknown }
  if (res.status === 201 && typeof json.id === 'number') return json as Reply
  if (res.status === 400) throw new ReplyFieldError(validateReply(body) ?? REPLY_MESSAGES.required)
  if (res.status === 409 && typeof json.error === 'string') throw new ReplyFieldError(json.error)
  if (route === 'notes' && res.status === 403 && typeof json.error === 'string') throw new ReplyFieldError(json.error)
  if (res.status === 401) throw new SignedOutError()
  throw new Error(`POST /api/tickets/${number}/${route} failed with ${res.status}`)
}

export const STATE_MESSAGES = {
  signedOut: "You're signed out. Sign in to change the state.",
  failed: "We couldn't change the state. Check your connection and try again.",
} as const

/** A `409` or `429` from the state route, with the server's message (AC-006-120). */
export class StateChangeError extends Error {
  readonly status: 409 | 429
  constructor(message: string, status: 409 | 429) {
    super(message)
    this.status = status
  }
}

/** `POST /api/tickets/:number/state` (AC-006-115). Sends the state the person saw as `from`. */
export async function changeState(number: string, from: string, to: string): Promise<StateChange> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(number)}/state`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ from, to }),
  })
  const json = (await res.json().catch(() => ({}))) as { stateChange?: StateChange; error?: unknown }
  if (res.status === 200 && json.stateChange) return json.stateChange
  if ((res.status === 409 || res.status === 429) && typeof json.error === 'string') throw new StateChangeError(json.error, res.status)
  if (res.status === 401) throw new SignedOutError()
  throw new Error(`POST /api/tickets/${number}/state failed with ${res.status}`)
}

export const ASSIGN_MESSAGES = {
  signedOut: "You're signed out. Sign in to change the assignee.",
  failed: "We couldn't change the assignee. Check your connection and try again.",
} as const

/** The "Assignee" text on the Details panel (AC-006-137) and in the queue (AC-006-142). */
export function assigneeText(ticket: Pick<Ticket, 'assignee' | 'assigneeName'> | Pick<QueueItem, 'assignee' | 'assigneeName'>): string {
  if (ticket.assignee === 'you') return 'You'
  if (ticket.assigneeName) return ticket.assigneeName
  if (ticket.assignee === 'agent') return 'An Agent'
  return 'Unassigned'
}

/** A `409` or `429` from the assignee route, with the server's message (AC-006-137). */
export class AssignmentChangeError extends Error {
  readonly status: 409 | 429
  constructor(message: string, status: 409 | 429) {
    super(message)
    this.status = status
  }
}

/** `POST /api/tickets/:number/assignee` (AC-006-134). Sends the latest change `id` the person saw as `from`. */
export async function assignTicket(number: string, action: AssignAction, from: number | null): Promise<AssignmentChange> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(number)}/assignee`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ action, from }),
  })
  const json = (await res.json().catch(() => ({}))) as { assignmentChange?: AssignmentChange; error?: unknown }
  if (res.status === 200 && json.assignmentChange) return json.assignmentChange
  if ((res.status === 409 || res.status === 429) && typeof json.error === 'string')
    throw new AssignmentChangeError(json.error, res.status)
  if (res.status === 401) throw new SignedOutError()
  throw new Error(`POST /api/tickets/${number}/assignee failed with ${res.status}`)
}

/** One suggested fix (AC-006-75). Plain text, rendered as React text only (AC-006-81). */
export type Suggestion = { title: string; body: string }

/** The closed set of answers (AC-006-71), plus `gone` for `401` and `403`, and `error` for anything else. */
export type SuggestionsAnswer =
  | { status: 'ok'; suggestions: Suggestion[] }
  | { status: 'off' | 'busy' | 'paused' | 'screened' | 'withheld' | 'unavailable' | 'gone' | 'error' }

const SUGGEST_STATUSES = ['off', 'busy', 'paused', 'screened', 'withheld', 'unavailable'] as const

/** `POST /api/tickets/suggestions` (AC-006-70). Sends only the type and the trimmed summary. Never throws. */
export async function fetchSuggestions(type: string, summary: string, signal?: AbortSignal): Promise<SuggestionsAnswer> {
  try {
    const res = await fetch('/api/tickets/suggestions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ type, summary: summary.trim() }),
      signal,
    })
    if (res.status === 401 || res.status === 403) return { status: 'gone' }
    if (!res.ok) return { status: 'error' }
    const body = (await res.json()) as { status?: unknown; suggestions?: unknown }
    if (body.status === 'ok' && Array.isArray(body.suggestions)) {
      const suggestions = body.suggestions
        .filter((s): s is Suggestion => typeof s?.title === 'string' && typeof s?.body === 'string')
        .slice(0, 3)
        .map((s) => ({ title: s.title, body: s.body }))
      return suggestions.length > 0 ? { status: 'ok', suggestions } : { status: 'error' }
    }
    const known = SUGGEST_STATUSES.find((s) => s === body.status)
    return known ? { status: known } : { status: 'error' }
  } catch {
    return { status: 'error' }
  }
}

/** A Moderator's edit as Ticket Detail returns it (AC-009-77). */
export type ModeratorEdit = {
  editedAt: string
  reason: 'personal_data' | 'content_policy' | null
  original: { summary: string; description: string } | { body: string } | null
}
