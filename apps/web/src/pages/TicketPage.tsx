import { ModeratorEditNote } from './ticket/ModeratorEditNote'
import { AppealForm } from './ticket/AppealForm'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ticketTypeFor } from '@/lib/ticket-types'
import { SlaMeter } from './ticket/SlaMeter'
import { AssignmentControl } from './ticket/AssignmentControl'
import { StateActions } from './ticket/StateActions'
import { StateStepper } from './ticket/StateStepper'
import { TicketActivity } from './ticket/TicketActivity'
import { ModerationPanel } from './ticket/ModerationPanel'
import { useMe } from '@/lib/use-me'
import { assigneeText, DELETED_TEXT, type Moderation } from '@/lib/tickets-api'
import {
  fetchTicket,
  isoDateTime,
  PRIORITY_BADGE,
  PRIORITY_LABELS,
  stateLabel,
  TicketNotFoundError,
  type Ticket,
} from '@/lib/tickets-api'
import { LoadingLine } from '@/components/app/LoadingLine'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'not-found' } | { status: 'ok'; data: Ticket }

const NUMBER = /^(INC|REQ|PRB|CHG)\d{7}$/


/** Plain-text description: paragraphs are separated by a blank line. No Markdown, no HTML. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

function Badge({ testId, className, children }: { testId: string; className: string; children: ReactNode }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-caption ${className}`}>
      {children}
    </span>
  )
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="text-right text-small">{children}</dd>
    </div>
  )
}

function TicketView({ ticket, refresh }: { ticket: Ticket; refresh: () => Promise<void> }) {
  const titleId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const [announcement, setAnnouncement] = useState('')
  const [focusAfter, setFocusAfter] = useState(0)
  // After a change: focus the new group's first control, or the H1 when there's none (AC-006-120).
  useEffect(() => {
    if (focusAfter === 0) return
    const first = actionsRef.current?.querySelector<HTMLElement>('select, button')
    ;(first ?? titleRef.current)?.focus()
  }, [focusAfter])
  async function changed(to: string) {
    await refresh()
    setAnnouncement(`State changed to ${stateLabel(to)}.`)
    setFocusAfter((n) => n + 1)
  }
  const detailsId = useId()
  const detailsRef = useRef<HTMLHeadingElement>(null)
  const typeName = ticketTypeFor(ticket.type)?.name ?? ticket.type
  const human = ticket.affectedHuman
  const me = useMe()
  // Moderators get Make Public and Take Down, never on their own items (AC-006-46). The API still decides.
  const moderator = me?.roles.includes('moderator') === true
  const ownTicket = ticket.authorName !== null && ticket.authorName === me?.name
  // A rejected ticket's text is deleted after 30 days; only the record is shown (AC-009-38).
  const deleted = ticket.contentDeleted === true
  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
          <li>
            <Link to="/" className="text-primary hover:underline">
              Home
            </Link>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden>›</span>
            <span className="text-mono" aria-current="page">
              {ticket.number}
            </span>
          </li>
        </ol>
      </nav>

      <p data-testid="ticket-number" className="mt-3 text-mono text-muted-foreground">
        {ticket.number}
      </p>
      <h1 id={titleId} ref={titleRef} tabIndex={-1} className={deleted ? 'mt-1 text-h1 text-muted-foreground' : 'mt-1 text-h1'}>
        {deleted ? DELETED_TEXT.ticketTitle : ticket.summary}
      </h1>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge testId="ticket-type-badge" className="bg-accent text-accent-foreground">
          {typeName}
        </Badge>
        <Badge testId="ticket-priority-badge" className={PRIORITY_BADGE[ticket.priority] ?? ''}>
          <span className="text-mono">{ticket.priority}</span> {PRIORITY_LABELS[ticket.priority]}
        </Badge>
        <Badge testId="ticket-state-badge" className="bg-muted text-foreground">
          {stateLabel(ticket.state)}
        </Badge>
      </div>

      <ModerationNote
        moderation={ticket.moderation}
        isPublic={ticket.isPublic === true}
        contentDeleted={deleted}
        appeal={ticket.appeal && ticket.appeal.on !== 'edit' ? <AppealForm kind="ticket" id={ticket.number} appeal={ticket.appeal} /> : null}
      />
      {ticket.moderatorEdit && (
        <ModeratorEditNote
          edit={ticket.moderatorEdit}
          own={ticket.appeal != null}
          appeal={ticket.appeal?.on === 'edit' ? <AppealForm kind="ticket" id={ticket.number} appeal={ticket.appeal} /> : null}
        />
      )}

      {/* After the badges and the moderation note, before the stepper (AC-006-120, design spec §5). */}
      <div ref={actionsRef}>
        {ticket.stateActor && (ticket.stateTargets?.length ?? 0) > 0 && (
          <StateActions
            key={`${ticket.state}-${ticket.stateChanges?.length ?? 0}`}
            number={ticket.number}
            state={ticket.state}
            actor={ticket.stateActor}
            targets={ticket.stateTargets ?? []}
            onChanged={changed}
            onReload={() => void refresh()}
          />
        )}
      </div>
      <p data-testid="state-announcement" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {/* The canonical path from `state` alone; ends the header, before the SLA meter (AC-006-109, AC-006-110). */}
      <StateStepper state={ticket.state} />

      <div className="mt-6 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]">
        {/* After the header below 1280px; the first card in the right rail from 1280px (AC-006-36). */}
        {ticket.sla && <SlaMeter sla={ticket.sla} state={ticket.state} className="xl:col-start-2 xl:row-start-1" />}
        {!deleted && (
          <article aria-labelledby={titleId} className="min-w-0 xl:col-start-1 xl:row-start-1">
            <h2 className="text-h2">Description</h2>
            <div data-testid="ticket-description" className="mt-3 flex flex-col gap-3">
              {paragraphs(ticket.description).map((p, i) => (
                <p key={i} className="whitespace-pre-line text-body">
                  {p}
                </p>
              ))}
            </div>
          </article>
        )}
        <aside
          aria-labelledby={detailsId}
          className={
            ticket.sla
              ? 'h-fit rounded-lg border bg-card p-4 xl:col-start-2 xl:row-span-2 xl:row-start-2'
              : 'h-fit rounded-lg border bg-card p-4 xl:col-start-2 xl:row-span-2 xl:row-start-1'
          }
        >
          <h2 id={detailsId} ref={detailsRef} tabIndex={-1} className="text-overline text-muted-foreground">
            Details
          </h2>
          <dl data-testid="ticket-details" className="mt-3 divide-y">
            <DetailRow label="Affected human">
              {deleted ? (
                <span className="text-muted-foreground">{DELETED_TEXT.affectedHuman}</span>
              ) : (
                <>
                  {human.name} ({human.role}, {human.tenureYears} {human.tenureYears === 1 ? 'yr' : 'yrs'})
                </>
              )}
            </DetailRow>
            <DetailRow label="Priority">
              <span className="text-mono">{ticket.priority}</span> {PRIORITY_LABELS[ticket.priority]}
            </DetailRow>
            <DetailRow label="Type">{typeName}</DetailRow>
            <DetailRow label="Assignee">{assigneeText(ticket)}</DetailRow>
            <DetailRow label="Created">
              <span className="text-mono">{isoDateTime(ticket.createdAt)}</span>
            </DetailRow>
            {/* Left out entirely when the reader may not see the name (AC-006-45). */}
            {ticket.authorName !== null && <DetailRow label="Filed by">{ticket.authorName}</DetailRow>}
          </dl>
          {/* After the panel's rows (AC-006-137). Its own live region and focus handling. */}
          <AssignmentControl
            number={ticket.number}
            targets={ticket.assignTargets ?? []}
            from={ticket.assignmentId ?? null}
            onChanged={refresh}
            onReload={() => void refresh()}
            fallbackFocus={detailsRef}
          />
          {moderator && !ownTicket && (
            <ModerationPanel number={ticket.number} moderation={ticket.moderation} isPublic={ticket.isPublic === true} />
          )}
        </aside>
        {/* After the description at 1280px and up; after Details below it, as the page stacks (AC-006-25). */}
        <TicketActivity
          number={ticket.number}
          events={ticket.events ?? []}
          stateChanges={ticket.stateChanges ?? []}
          assignmentChanges={ticket.assignmentChanges ?? []}
          replies={ticket.replies ?? []}
          canReply={ticket.canReply === true}
          canAddNote={ticket.canAddNote === true}
          ticketPublic={ticket.isPublic === true}
          moderatorName={moderator ? (me?.name ?? null) : null}
          className="xl:col-start-1"
        />
      </div>
    </>
  )
}

function NotFound() {
  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="text-h1">Ticket not found</h1>
      <p className="text-body text-muted-foreground">
        We couldn't find that ticket. Check the number. If it's your ticket, make sure you're signed in.
      </p>
      <Button variant="secondary" asChild>
        <Link to="/">Back to Home</Link>
      </Button>
    </div>
  )
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
      <p className="text-label">We couldn't load this ticket.</p>
      <p className="text-small">Check your connection and try again.</p>
      <Button variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

function TicketLoader({ number }: { number: string }) {
  const valid = NUMBER.test(number)
  const [reload, setReload] = useState(0)
  const [load, setLoad] = useState<Load>(valid ? { status: 'loading' } : { status: 'not-found' })
  // One GET after a state change, without the loading state, so the page stays put (AC-006-120).
  const refresh = () =>
    fetchTicket(number)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch(() => setReload((n) => n + 1))

  useEffect(() => {
    if (!valid) return
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    fetchTicket(number, ctrl.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setLoad({ status: e instanceof TicketNotFoundError ? 'not-found' : 'error' })
      })
    return () => ctrl.abort()
  }, [number, valid, reload])

  switch (load.status) {
    case 'loading':
      return (
        <>
          <p role="status" className="text-body text-muted-foreground">
            Loading the ticket…
          </p>
          <LoadingLine />
        </>
      )
    case 'not-found':
      return <NotFound />
    case 'error':
      return <ErrorState onRetry={() => setReload((n) => n + 1)} />
    case 'ok':
      return <TicketView ticket={load.data} refresh={refresh} />
  }
}

const MODERATION_NOTES: Record<Exclude<Moderation, 'published'>, { title: string; body: string }> = {
  pending: {
    title: 'Checking this ticket',
    body: 'Only its author and moderators can see it until the check finishes. This usually takes a few seconds.',
  },
  held: {
    title: 'Pending review',
    body: 'A moderator will review this ticket. Until then, only its author and moderators can see it.',
  },
  rejected: {
    title: 'Not approved',
    body: "This ticket wasn't approved in review. Only its author and moderators can see it.",
  },
}

/** The ticket's moderation note, or the published caption: public or staff only (AC-009-18). */
export function ModerationNote({
  moderation,
  isPublic = false,
  contentDeleted = false,
  appeal = null,
}: {
  moderation: Moderation
  isPublic?: boolean
  contentDeleted?: boolean
  /** The author's appeal control, inside the "Not approved" note (AC-009-49). */
  appeal?: ReactNode
}) {
  if (moderation === 'published') {
    return (
      <p className="mt-3 text-caption text-muted-foreground">
        {isPublic ? 'Public. Anyone can see this ticket.' : 'Visible to its author and help desk staff.'}
      </p>
    )
  }
  const note = MODERATION_NOTES[moderation]
  return (
    <div role="note" className="mt-6 flex gap-3 rounded-lg border border-note-border bg-note p-4">
      <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="text-label">{note.title}</p>
        <p className="mt-1 text-small">
          {contentDeleted && moderation === 'rejected' ? DELETED_TEXT.ticketNote : note.body}
        </p>
        {moderation === 'rejected' && appeal}
      </div>
    </div>
  )
}

/** Ticket Detail (SPEC-006, AC-006-9, AC-006-25, AC-006-36, AC-006-110). State stepper, SLA meter, description, Details and Activity. */
export function TicketPage() {
  const { number = '' } = useParams()
  return <TicketLoader key={number} number={number} />
}
