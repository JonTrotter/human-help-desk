import { EditedBadge, ModeratorEditNote } from './ModeratorEditNote'
import { AppealForm } from './AppealForm'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { CircleAlert, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { useLeaveWarning } from '@/lib/use-leave-warning'
import { DELETED_TEXT, MODERATION_LABEL } from '@/lib/tickets-api'
import {
  isoDateTime,
  ReplyFieldError,
  sendNote,
  sendReply,
  stateLabel,
  type StateChange,
  type AssignmentChange,
  SignedOutError,
  validateReply,
  type Reply,
  type TicketEvent,
} from '@/lib/tickets-api'
import { cn } from '@/lib/utils'
import { ModerationControl } from './ModerationPanel'

const ROLE_LABELS: Record<Reply['authorRole'], string> = { requester: 'Requester', agent: 'Agent' }

/** Plain text: paragraphs are separated by a blank line, as the description is. No Markdown, no HTML. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

const CONTROL =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-body placeholder:text-placeholder focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

/** One Activity Entry (design-spec §11). Text renders as React text only (AC-006-28). */
function ActivityEntry({
  reply,
  number,
  ticketPublic,
  moderatorName,
}: {
  reply: Reply
  number: string
  ticketPublic: boolean
  moderatorName: string | null
}) {
  const ref = useRef<HTMLElement>(null)
  // A Moderator's control on every reply but their own (AC-006-46).
  const moderate = moderatorName !== null && reply.authorName !== moderatorName
  return (
    <article
      ref={ref}
      tabIndex={-1}
      data-testid="activity-entry"
      data-kind={reply.internal === true ? 'note' : 'reply'}
      className={cn('rounded-lg bg-muted p-4', reply.internal === true && 'border-2 border-dashed border-border')}
    >
      <p className="flex flex-wrap items-baseline gap-x-2">
        {/* Without a name, only the role label shows (AC-006-45). */}
        {reply.authorName !== null ? (
          <>
            <span className="text-label">{reply.authorName}</span>
            <span className="text-caption text-muted-foreground">
              <span aria-hidden>·</span> {ROLE_LABELS[reply.authorRole]}
            </span>
          </>
        ) : (
          <span className="text-label">{ROLE_LABELS[reply.authorRole]}</span>
        )}
        <span className="text-caption text-muted-foreground">
          <span aria-hidden>·</span>{' '}
          <time dateTime={reply.createdAt} className="text-mono">
            {isoDateTime(reply.createdAt)}
          </time>
        </span>
        {/* Marked by text and shape, never by color alone (AC-006-102, WCAG 1.4.1). */}
        {reply.internal === true && (
          <span
            data-testid="internal-note-badge"
            className="inline-flex items-center gap-1 rounded-sm bg-card px-2 text-caption text-foreground"
          >
            <Lock aria-hidden className="size-3" />
            Internal note
          </span>
        )}
        {reply.moderation !== 'published' && (
          <span data-testid="reply-moderation-badge" className="rounded-sm bg-card px-2 text-caption text-foreground">
            {MODERATION_LABEL[reply.moderation]}
          </span>
        )}
        {ticketPublic && reply.moderation === 'published' && reply.isPublic !== true && reply.internal !== true && (
          <span data-testid="reply-not-public-badge" className="rounded-sm bg-card px-2 text-caption text-foreground">
            Not public
          </span>
        )}
        {reply.moderatorEdit && <EditedBadge />}
      </p>
      <div className="mt-2 flex flex-col gap-2">
        {reply.contentDeleted === true ? (
          // Its text was deleted 30 days after the rejection (AC-009-38).
          <p className="text-body text-muted-foreground">{DELETED_TEXT.reply}</p>
        ) : (
          paragraphs(reply.body).map((p, i) => (
            <p key={i} className="whitespace-pre-line text-body">
              {p}
            </p>
          ))
        )}
      </div>
      {reply.moderatorEdit && (
        // The note goes under the reply's body; the badge sits after its time (AC-009-78).
        <ModeratorEditNote
          edit={reply.moderatorEdit}
          own={reply.appeal != null}
          badge={false}
          appeal={reply.appeal?.on === 'edit' ? <AppealForm kind="reply" id={String(reply.id)} appeal={reply.appeal} /> : null}
        />
      )}
      {reply.appeal && reply.moderation === 'rejected' && (
        <AppealForm kind="reply" id={String(reply.id)} appeal={reply.appeal} />
      )}
      {moderate && (
        <div className="mt-3 border-t pt-3">
          <ModerationControl
            kind="reply"
            id={String(reply.id)}
            number={number}
            moderation={reply.moderation}
            isPublic={reply.isPublic === true}
            internal={reply.internal === true}
            onDone={() => ref.current?.focus()}
          />
        </div>
      )}
    </article>
  )
}

/**
 * One scripted system entry (AC-006-35): no card, a decorative dot on a thin rule, the line, then "Automated" and
 * the time. Never a name, role or controls. Text renders as React text only.
 */
function SystemEntry({ event }: { event: TicketEvent }) {
  return (
    <article data-testid="activity-entry" data-kind="system" className="flex gap-3 px-4">
      <div aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center">
        <span className="mt-1.5 size-3 shrink-0 rounded-full bg-muted-foreground" />
        <span className="w-px grow bg-border" />
      </div>
      <p className="min-w-0 pb-1 text-small text-muted-foreground">
        {event.text}{' '}
        <span className="text-caption whitespace-nowrap">
          Automated <span aria-hidden>·</span>{' '}
          <time dateTime={event.at} className="text-mono">
            {isoDateTime(event.at)}
          </time>
        </span>
      </p>
    </article>
  )
}

/**
 * One state change (AC-006-118): drawn like a system entry, with the fixed labels, then the actor's name when the
 * reader may see it, the role and the time. No avatar and no controls: it isn't content. React text only.
 */
function StateChangeEntry({ change }: { change: StateChange }) {
  return (
    <article data-testid="activity-entry" data-kind="state" className="flex gap-3 px-4">
      <div aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center">
        <span className="mt-1.5 size-3 shrink-0 rounded-full bg-muted-foreground" />
        <span className="w-px grow bg-border" />
      </div>
      <p className="min-w-0 pb-1 text-small text-muted-foreground">
        {`State changed: ${stateLabel(change.from)} \u2192 ${stateLabel(change.to)}.`}{' '}
        <span className="text-caption whitespace-nowrap">
          {change.actorName !== null && (
            <>
              {change.actorName} <span aria-hidden>·</span>{' '}
            </>
          )}
          {change.actorRole === 'agent' ? 'Agent' : 'Requester'} <span aria-hidden>·</span>{' '}
          <time dateTime={change.at} className="text-mono">
            {isoDateTime(change.at)}
          </time>
        </span>
      </p>
    </article>
  )
}

/**
 * One assignment change (AC-006-138), drawn like a state change: "Assigned." or "Unassigned.", the actor's name
 * when the reader may see it, "Agent" and the time. No avatar and no controls. React text only.
 */
function AssignmentEntry({ change }: { change: AssignmentChange }) {
  return (
    <article data-testid="activity-entry" data-kind="assignment" className="flex gap-3 px-4">
      <div aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center">
        <span className="mt-1.5 size-3 shrink-0 rounded-full bg-muted-foreground" />
        <span className="w-px grow bg-border" />
      </div>
      <p className="min-w-0 pb-1 text-small text-muted-foreground">
        {change.action === 'take' ? 'Assigned.' : 'Unassigned.'}{' '}
        <span className="text-caption whitespace-nowrap">
          {change.actorName !== null && (
            <>
              {change.actorName} <span aria-hidden>·</span>{' '}
            </>
          )}
          Agent <span aria-hidden>·</span>{' '}
          <time dateTime={change.at} className="text-mono">
            {isoDateTime(change.at)}
          </time>
        </span>
      </p>
    </article>
  )
}

type Entry =
  | { kind: 'system'; event: TicketEvent }
  | { kind: 'state'; change: StateChange }
  | { kind: 'assignment'; change: AssignmentChange }
  | { kind: 'reply'; reply: Reply }

/**
 * Events, state changes, assignment changes and replies in one list, oldest first; on a tie events, then state
 * changes, then assignment changes, then replies (AC-006-35, AC-006-118, AC-006-138).
 */
function merge(events: TicketEvent[], changes: StateChange[], assignments: AssignmentChange[], replies: Reply[]): Entry[] {
  const entries: Entry[] = [
    ...events.map((event) => ({ kind: 'system' as const, event })),
    ...changes.map((change) => ({ kind: 'state' as const, change })),
    ...assignments.map((change) => ({ kind: 'assignment' as const, change })),
    ...replies.map((reply) => ({ kind: 'reply' as const, reply })),
  ]
  const at = (e: Entry) => Date.parse(e.kind === 'system' ? e.event.at : e.kind === 'reply' ? e.reply.createdAt : e.change.at)
  const rank = (e: Entry) => ({ system: 0, state: 1, assignment: 2, reply: 3 })[e.kind]
  // Array.prototype.sort is stable, so events keep step order and replies keep server order.
  return entries.sort((a, b) => at(a) - at(b) || rank(a) - rank(b))
}

type Failure = 'signed-out' | 'error' | null

type SendAs = 'reply' | 'note'

const COPY: Record<SendAs, { label: string; placeholder: string; caption: string; button: string; busy: string; done: string }> = {
  reply: {
    label: 'Reply',
    placeholder: 'Write a reply… the human will not read it.',
    caption: 'Replies are checked before anyone else can see them.',
    button: 'Send',
    busy: 'Sending…',
    done: 'Reply sent.',
  },
  note: {
    label: 'Internal note',
    placeholder: "Write a note… the requester won't see it.",
    caption:
      "Agents who didn't file this ticket, Moderators and Admins see internal notes. The requester doesn't, unless they're a Moderator or Admin. Anyone who signs in can choose to be an Agent.",
    button: 'Add note',
    busy: 'Adding…',
    done: 'Internal note added.',
  },
}

function ReplyForm({ number, canAddNote, onSent }: { number: string; canAddNote: boolean; onSent: (r: Reply) => void }) {
  const { pathname, search } = useLocation()
  const id = useId()
  const [sendAs, setSendAs] = useState<SendAs>('reply')
  // Without `canAddNote` there's no choice, and the form is AC-006-26's (AC-006-103).
  const mode: SendAs = canAddNote ? sendAs : 'reply'
  const copy = COPY[mode]
  const errorId = `${id}-error`
  const captionId = `${id}-caption`
  const field = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [failure, setFailure] = useState<Failure>(null)
  const [sending, setSending] = useState(false)
  const [announce, setAnnounce] = useState('')
  // AC-006-148 (CHG-079): while the field holds text, in either "Send as" choice, leaving the page asks first.
  useLeaveWarning(text.trim() !== '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending) return
    setFailure(null)
    setAnnounce('')
    const invalid = validateReply(text)
    if (invalid) {
      setError(invalid)
      field.current?.focus()
      return
    }
    setError(undefined)
    setSending(true)
    try {
      const reply = mode === 'note' ? await sendNote(number, text) : await sendReply(number, text)
      onSent(reply)
      setText('')
      setAnnounce(copy.done)
      field.current?.focus()
    } catch (err) {
      if (err instanceof ReplyFieldError) {
        setError(err.message)
        field.current?.focus()
      } else {
        setFailure(err instanceof SignedOutError ? 'signed-out' : 'error')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      {canAddNote && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label">Send as</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {(['reply', 'note'] as const).map((value) => (
              <label key={value} className="flex items-center gap-2 text-body">
                <input
                  type="radio"
                  name={`${id}-send-as`}
                  value={value}
                  checked={sendAs === value}
                  onChange={() => setSendAs(value)}
                  className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                />
                {COPY[value].label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label htmlFor={id} className="text-label">
        {copy.label}
      </label>
      <textarea
        ref={field}
        id={id}
        name="body"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={copy.placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${captionId} ${errorId}` : captionId}
        className={CONTROL}
      />
      <p id={captionId} className="text-caption text-muted-foreground">
        {copy.caption}
      </p>
      {error && (
        <p id={errorId} className="text-small text-danger">
          {error}
        </p>
      )}
      {failure === 'signed-out' && (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-md border border-l-4 border-l-destructive bg-card p-4">
          <p className="text-small">You're signed out. Sign in to send your reply.</p>
          <a href={loginUrl(pathname + search)} className="text-small text-primary underline">
            Sign in to continue
          </a>
        </div>
      )}
      {failure === 'error' && (
        <div role="alert" className="flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p className="text-small">We couldn't send your reply. Check your connection and try again.</p>
        </div>
      )}
      <div>
        <Button type="submit" disabled={sending}>
          {sending ? copy.busy : copy.button}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </form>
  )
}

/**
 * The Activity section on Ticket Detail (SPEC-006, AC-006-25 to AC-006-28, AC-006-35). Scripted events and replies
 * in one list, oldest first at every width (Q206).
 * A sent reply is appended in state, with no refetch and no polling.
 */
export function TicketActivity({
  number,
  events = [],
  stateChanges = [],
  assignmentChanges = [],
  replies: initial,
  canReply,
  canAddNote = false,
  ticketPublic = false,
  moderatorName = null,
  className,
}: {
  number: string
  events?: TicketEvent[]
  /** Recorded state changes, oldest first (AC-006-118). */
  stateChanges?: StateChange[]
  /** Recorded assignment changes, oldest first (AC-006-138). */
  assignmentChanges?: AssignmentChange[]
  replies: Reply[]
  canReply: boolean
  /** Whether the visitor may add an internal note, which adds "Send as" to the form (AC-006-103). */
  canAddNote?: boolean
  /** Whether the ticket is public, so published replies that aren't get "Not public" (AC-009-18). */
  ticketPublic?: boolean
  /** The signed-in Moderator's name, for the per-reply control; `null` for everyone else (AC-006-46). */
  moderatorName?: string | null
  className?: string
}) {
  const headingId = useId()
  const [replies, setReplies] = useState(initial)
  return (
    <section aria-labelledby={headingId} className={cn('flex min-w-0 flex-col gap-4', className)}>
      <h2 id={headingId} className="text-h2">
        Activity
      </h2>
      {(events.length > 0 || stateChanges.length > 0 || assignmentChanges.length > 0 || replies.length > 0) && (
        <div data-testid="activity-list" className="flex flex-col gap-3">
          {merge(events, stateChanges, assignmentChanges, replies).map((e) =>
            e.kind === 'system' ? (
              <SystemEntry key={`event-${e.event.step}`} event={e.event} />
            ) : e.kind === 'state' ? (
              <StateChangeEntry key={`state-${e.change.id}`} change={e.change} />
            ) : e.kind === 'assignment' ? (
              <AssignmentEntry key={`assignment-${e.change.id}`} change={e.change} />
            ) : (
              <ActivityEntry
                key={e.reply.id}
                reply={e.reply}
                number={number}
                ticketPublic={ticketPublic}
                moderatorName={moderatorName}
              />
            ),
          )}
        </div>
      )}
      {replies.length === 0 && <p className="text-body text-muted-foreground">No replies yet.</p>}
      {canReply && <ReplyForm number={number} canAddNote={canAddNote} onSent={(r) => setReplies((rs) => [...rs, r])} />}
    </section>
  )
}
