import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { CircleAlert, Pencil } from 'lucide-react'
import { EditForm } from './moderation/EditForm'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  AlreadyReviewedError,
  StaleError,
  STALE_MESSAGE,
  type KbContent,
  decideItem,
  fetchModerationQueue,
  NOTE_MAX,
  reasonText,
  type HeldItem,
  type ModerationQueue,
} from '@/lib/moderation-api'
import { isoDateTime, SignedOutError } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { Pagination } from './TicketQueuePage'
import { fetchAppeals, ForbiddenError, type AppealItem, type AppealsPage } from '@/lib/moderation-api'
import { AppealCard, type AppealOutcome } from './moderation/AppealCard'
import { LoadingLine } from '@/components/app/LoadingLine'

/** The page's waiting state: the line after 1 s, and a status for screen readers (AC-002-41). */
function ModerationSkeleton({ status, rows = 3 }: { status: string; rows?: number }) {
  return (
    <>
      <LoadingLine />
      <div data-testid="moderation-skeleton" aria-busy="true" className="flex flex-col gap-4">
        <p className="sr-only" role="status">
          {status}
        </p>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} aria-hidden className="h-40 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    </>
  )
}

const CONTROL =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

/** "Internal note on …" for a held note, "Reply on …" for a reply (AC-009-15). */
const replyLabel = (item: Pick<HeldItem, 'ticketNumber' | 'internal'>) =>
  `${item.internal === true ? 'Internal note' : 'Reply'} on ${item.ticketNumber}`

const itemLabel = (item: Pick<HeldItem, 'kind' | 'ticketNumber' | 'articleNumber' | 'revision' | 'internal'>) =>
  item.kind === 'kb_revision'
    ? `${item.articleNumber} v${item.revision}`
    : item.kind === 'ticket'
      ? item.ticketNumber
      : replyLabel(item)

const FIELD_LABEL: Record<string, string> = {
  title: 'Title',
  category: 'Category',
  summary: 'Summary',
  appliesTo: 'Applies to',
  symptoms: 'Symptoms',
  cause: 'Cause',
  resolution: 'Resolution',
  note: 'Note',
}

function SignInPrompt() {
  const { pathname, search } = useLocation()
  return (
    <div className="rounded-lg border bg-card p-6">
      <p className="text-h3">Sign in to review held content</p>
      <p className="mt-2 text-body">Moderation needs a signed-in account with the Moderator role.</p>
      <Button className="mt-4" asChild>
        <a href={loginUrl(`${pathname}${search}`)}>Sign in</a>
      </Button>
    </div>
  )
}

export function Permission({ appeals = false }: { appeals?: boolean }) {
  return (
    <div data-testid="moderation-permission" className="rounded-lg border bg-card p-6">
      <p className="text-h3">You don't have access to this.</p>
      <p className="mt-2 text-body">
        {appeals ? 'Moderation needs the Moderator or Admin role.' : 'Moderation needs the Moderator role.'}
      </p>
    </div>
  )
}

export function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
      <span aria-hidden data-testid="moderation-empty-mascot" className="size-16 rounded-full border-2 border-primary bg-accent" />
      <p className="text-h3">Nothing to review.</p>
      <p className="text-body">Held tickets, replies and Knowledge Base changes appear here, oldest first.</p>
    </div>
  )
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border bg-card p-6">
      <p className="text-h3">We couldn't load the held items.</p>
      <p className="mt-2 text-body">Check your connection and try again.</p>
      <Button variant="secondary" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

type Outcome = { kind: 'done'; decision: 'approve' | 'reject' | 'edit' } | { kind: 'already' }

/** The note and the two decisions (AC-009-16). */
export function DecisionForm({ item, onDone }: { item: HeldItem; onDone: (outcome: Outcome) => void }) {
  const noteId = useId()
  const helpId = useId()
  const errorId = useId()
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const { pathname, search } = useLocation()
  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState<string>()
  const [busy, setBusy] = useState<'approve' | 'reject'>()
  const [failure, setFailure] = useState<'signed-out' | 'error' | 'stale'>()
  const stale = 'stale' in item.content && item.content.stale
  const [editing, setEditing] = useState(false)
  const editRef = useRef<HTMLButtonElement>(null)

  async function submit(decision: 'approve' | 'reject') {
    if ([...note.trim()].length > NOTE_MAX) {
      setNoteError('Keep notes to 280 characters or fewer.')
      noteRef.current?.focus()
      return
    }
    setNoteError(undefined)
    setFailure(undefined)
    setBusy(decision)
    try {
      await decideItem(item, decision, note)
      onDone({ kind: 'done', decision })
    } catch (e) {
      if (e instanceof AlreadyReviewedError) onDone({ kind: 'already' })
      else if (e instanceof StaleError) setFailure('stale')
      else setFailure(e instanceof SignedOutError ? 'signed-out' : 'error')
    } finally {
      setBusy(undefined)
    }
  }

  if (editing)
    return (
      <EditForm
        item={item}
        note={note}
        setNote={setNote}
        onDone={onDone}
        onCancel={() => {
          setEditing(false)
          requestAnimationFrame(() => editRef.current?.focus())
        }}
      />
    )

  return (
    <div className="mt-4 flex flex-col gap-2">
      <label htmlFor={noteId} className="text-label">
        Note (optional)
      </label>
      <p id={helpId} className="text-small text-muted-foreground">
        Only moderators see notes.
      </p>
      <textarea
        id={noteId}
        ref={noteRef}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-invalid={noteError ? true : undefined}
        aria-describedby={noteError ? `${helpId} ${errorId}` : helpId}
        className={CONTROL}
      />
      {noteError && (
        <p id={errorId} className="flex items-center gap-1 text-small text-destructive">
          <CircleAlert aria-hidden className="size-4" />
          {noteError}
        </p>
      )}
      {failure && (
        <div role="alert" className="rounded-md border border-destructive p-3 text-small">
          {failure === 'signed-out' ? (
            <>
              You're signed out. Sign in to continue.{' '}
              <a className="text-primary underline" href={loginUrl(`${pathname}${search}`)}>
                Sign in
              </a>
            </>
          ) : failure === 'stale' ? (
            STALE_MESSAGE
          ) : (
            "We couldn't save the decision. Check your connection and try again."
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={!!busy || stale} onClick={() => submit('approve')}>
          {busy === 'approve' ? 'Approving…' : 'Approve'}
        </Button>
        <Button variant="destructive" disabled={!!busy} onClick={() => submit('reject')}>
          {busy === 'reject' ? 'Rejecting…' : 'Reject'}
        </Button>
        {item.editable && (
          <Button ref={editRef} variant="secondary" disabled={!!busy} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
            Edit
          </Button>
        )}
      </div>
    </div>
  )
}

/** One held item as a card (AC-009-15). Visitor text renders as React text only. */
export function QueueItem({ item, onDone }: { item: HeldItem; onDone: (outcome: Outcome) => void }) {
  const titleId = useId()
  const c = item.content
  if ('changed' in c) return <KbQueueItem item={item} content={c} onDone={onDone} />
  return (
    <article aria-labelledby={titleId} data-testid="moderation-item" className="rounded-lg border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="rounded-sm bg-muted px-2 text-caption text-foreground">
          {item.kind === 'ticket' ? 'Ticket' : 'Reply'}
        </span>
        <Link to={`/tickets/${item.ticketNumber}`} className="text-mono text-primary underline">
          {item.ticketNumber}
        </Link>
      </p>
      <h2 id={titleId} tabIndex={-1} className="mt-2 text-h3">
        {'summary' in c ? c.summary : replyLabel(item)}
      </h2>
      {item.internal === true && (
        <p className="mt-1 text-small">Approving it keeps it internal. It never becomes public.</p>
      )}
      <p className="mt-1 text-caption text-muted-foreground">
        {item.authorName} <span aria-hidden>·</span>{' '}
        <time dateTime={item.createdAt} className="text-mono">
          {isoDateTime(item.createdAt)}
        </time>
      </p>
      <h3 className="mt-3 text-label">Why it was held</h3>
      <ul className="mt-1 flex flex-col gap-1">
        {item.reasons.map((r, i) => (
          <li key={i} className="text-small">
            {reasonText(r)}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-2 border-t pt-3">
        {'summary' in c ? (
          <>
            <p className="text-small">{c.type}</p>
            <p className="text-small">Affected human: {c.affectedHuman}</p>
            {paragraphs(c.description).map((p, i) => (
              <p key={i} className="whitespace-pre-line text-body">
                {p}
              </p>
            ))}
          </>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">{c.ticketSummary}</p>
            {paragraphs(c.body).map((p, i) => (
              <p key={i} className="whitespace-pre-line text-body">
                {p}
              </p>
            ))}
          </>
        )}
      </div>
      {item.isOwn ? <OwnItem /> : <DecisionForm item={item} onDone={onDone} />}
    </article>
  )
}

function OwnItem() {
  return <p className="mt-4 text-small">You wrote this. Another moderator needs to review it.</p>
}

/** A held KB revision (AC-009-24). Author text renders as React text only. */
function KbQueueItem({ item, content: c, onDone }: { item: HeldItem; content: KbContent; onDone: (outcome: Outcome) => void }) {
  const titleId = useId()
  const fields: [string, string | null][] = [
    ['Category', c.category.name],
    ['Summary', c.summary],
    ['Applies to', c.appliesTo],
    ['Symptoms', c.symptoms],
    ['Cause', c.cause],
    ['Resolution', c.resolution],
    ['Note', c.note],
  ]
  return (
    <article aria-labelledby={titleId} data-testid="moderation-item" className="rounded-lg border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="rounded-sm bg-muted px-2 text-caption text-foreground">{c.isNewArticle ? 'New article' : 'KB edit'}</span>
        <Link to={`/kb/${item.articleNumber}/revisions/${item.revision}`} className="text-mono text-primary underline">
          {item.articleNumber}
        </Link>
        <span className="text-mono">v{item.revision}</span>
      </p>
      <h2 id={titleId} tabIndex={-1} className="mt-2 text-h3">
        {c.title}
      </h2>
      <p className="mt-1 text-caption text-muted-foreground">
        {item.authorName} <span aria-hidden>·</span>{' '}
        <time dateTime={item.createdAt} className="text-mono">
          {isoDateTime(item.createdAt)}
        </time>
      </p>
      <p className="mt-2 text-small">Changed: {c.changed.map((f) => FIELD_LABEL[f] ?? f).join(', ')}.</p>
      <h3 className="mt-3 text-label">Why it was held</h3>
      <ul className="mt-1 flex flex-col gap-1">
        {item.reasons.map((r, i) => (
          <li key={i} className="text-small">
            {reasonText(r)}
          </li>
        ))}
      </ul>
      <dl className="mt-3 flex flex-col gap-2 border-t pt-3">
        {fields
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-label">{label}</dt>
              {paragraphs(value ?? '').map((p, i) => (
                <dd key={i} className="whitespace-pre-line text-body">
                  {p}
                </dd>
              ))}
            </div>
          ))}
      </dl>
      {c.stale && !item.isOwn && (
        <p className="mt-3 text-small font-semibold">
          Based on an older version. Approving is blocked. Reject it, and its author can submit again.
        </p>
      )}
      {item.isOwn ? <OwnItem /> : <DecisionForm item={item} onDone={onDone} />}
    </article>
  )
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'signed-out' } | { status: 'ok'; data: ModerationQueue }

function Queue() {
  const [params] = useSearchParams()
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    fetchModerationQueue(page, controller.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch((e) => {
        if (!controller.signal.aborted) setLoad({ status: e instanceof SignedOutError ? 'signed-out' : 'error' })
      })
    return () => controller.abort()
  }, [page, attempt])

  function onDone(item: HeldItem, outcome: Outcome) {
    if (load.status !== 'ok') return
    const index = load.data.items.indexOf(item)
    const items = load.data.items.filter((i) => i !== item)
    setLoad({ status: 'ok', data: { ...load.data, items, total: Math.max(0, load.data.total - 1) } })
    const label = itemLabel(item)
    setAnnouncement(
      outcome.kind === 'already'
        ? `${label} was already reviewed.`
        : `${label} ${{ approve: 'approved', reject: 'rejected', edit: 'edited and published' }[outcome.decision]}.`,
    )
    requestAnimationFrame(() => {
      const headings = listRef.current?.querySelectorAll<HTMLElement>('article h2')
      const next = headings?.[Math.min(index, (headings?.length ?? 1) - 1)]
      ;(next ?? document.querySelector<HTMLElement>('h1'))?.focus()
    })
  }

  const total = load.status === 'ok' ? load.data.total : 0
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {load.status === 'loading' && <ModerationSkeleton status="Loading the moderation queue…" />}
      {load.status === 'signed-out' && <SignInPrompt />}
      {load.status === 'error' && <ErrorState onRetry={() => setAttempt((n) => n + 1)} />}
      {load.status === 'ok' && (
        <>
          <p className="text-label">
            {total === 1 ? '1 item waiting' : `${total.toLocaleString('en-US')} items waiting`}
          </p>
          {load.data.items.length === 0 ? (
            <div className="mt-4">
              <EmptyState />
            </div>
          ) : (
            <div ref={listRef} className="mt-4 flex flex-col gap-4">
              {load.data.items.map((item) => (
                <QueueItem key={`${item.kind}-${item.id}`} item={item} onDone={(o) => onDone(item, o)} />
              ))}
            </div>
          )}
          <Pagination
            current={page}
            last={Math.max(1, Math.ceil(total / load.data.pageSize))}
            href={(p) => `/moderation?page=${p}`}
          />
        </>
      )}
    </>
  )
}

type AppealsLoad =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'signed-out' }
  | { status: 'forbidden' }
  | { status: 'ok'; data: AppealsPage }

/** The Appeals view (AC-009-51 to AC-009-53): open appeals, oldest first. */
function Appeals() {
  const [params] = useSearchParams()
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const [load, setLoad] = useState<AppealsLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    fetchAppeals(page, controller.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch((e) => {
        if (controller.signal.aborted) return
        setLoad({ status: e instanceof SignedOutError ? 'signed-out' : e instanceof ForbiddenError ? 'forbidden' : 'error' })
      })
    return () => controller.abort()
  }, [page, attempt])

  function onDone(item: AppealItem, outcome: AppealOutcome) {
    if (load.status !== 'ok') return
    const index = load.data.items.indexOf(item)
    const items = load.data.items.filter((i) => i !== item)
    setLoad({ status: 'ok', data: { ...load.data, items, total: Math.max(0, load.data.total - 1) } })
    const label = item.kind === 'ticket' ? item.ticketNumber : `Appeal on reply on ${item.ticketNumber}`
    const subject = item.kind === 'ticket' ? item.ticketNumber : `Reply on ${item.ticketNumber}`
    setAnnouncement(
      outcome.kind === 'already'
        ? 'This appeal was already decided.'
        : item.appealOn === 'edit'
          ? outcome.decision === 'overturn'
            ? `${subject} restored on appeal.`
            : `Edit on ${item.kind === 'ticket' ? item.ticketNumber : `reply on ${item.ticketNumber}`} kept.`
          : outcome.decision === 'overturn'
            ? `${subject} published on appeal.`
            : `${item.kind === 'ticket' ? `Appeal on ${item.ticketNumber}` : label} upheld.`,
    )
    requestAnimationFrame(() => {
      const headings = listRef.current?.querySelectorAll<HTMLElement>('article h2')
      const next = headings?.[Math.min(index, (headings?.length ?? 1) - 1)]
      ;(next ?? document.querySelector<HTMLElement>('h1'))?.focus()
    })
  }

  const total = load.status === 'ok' ? load.data.total : 0
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {load.status === 'loading' && <ModerationSkeleton status="Loading appeals…" />}
      {load.status === 'signed-out' && <SignInPrompt />}
      {load.status === 'forbidden' && <Permission appeals />}
      {load.status === 'error' && <ErrorState onRetry={() => setAttempt((n) => n + 1)} />}
      {load.status === 'ok' && (
        <>
          <p className="text-label">
            {total === 1 ? '1 appeal waiting' : `${total.toLocaleString('en-US')} appeals waiting`}
          </p>
          {load.data.items.length === 0 ? (
            <div data-testid="appeals-empty" className="mt-4 rounded-lg border bg-card p-6">
              <p className="text-h3">No appeals to review.</p>
              <p className="mt-2 text-body">Appeals from authors appear here, oldest first.</p>
            </div>
          ) : (
            <div ref={listRef} className="mt-4 flex flex-col gap-4">
              {load.data.items.map((item) => (
                <AppealCard key={item.appealId} item={item} onDone={(o) => onDone(item, o)} />
              ))}
            </div>
          )}
          <Pagination
            current={page}
            last={Math.max(1, Math.ceil(total / load.data.pageSize))}
            href={(p) => `/moderation?view=appeals&page=${p}`}
          />
        </>
      )}
    </>
  )
}

/** The two view links (AC-009-51). An Admin without `moderator` gets only Appeals. */
function ViewLinks({ appeals, showHeld }: { appeals: boolean; showHeld: boolean }) {
  const link = 'rounded-md px-3 py-1 text-label aria-[current=page]:bg-muted aria-[current=page]:text-foreground text-primary underline-offset-4 hover:underline'
  return (
    <nav aria-label="Moderation views">
      <ul className="flex gap-2">
        {showHeld && (
          <li>
            <Link to="/moderation" aria-current={appeals ? undefined : 'page'} className={link}>
              Held
            </Link>
          </li>
        )}
        <li>
          <Link to="/moderation?view=appeals" aria-current={appeals ? 'page' : undefined} className={link}>
            Appeals
          </Link>
        </li>
      </ul>
    </nav>
  )
}

/** The Spicy box (AC-009-15 to AC-009-17). The nav hides it from non-Moderators; the API still decides. */
export function ModerationPage() {
  const me = useMe()
  const [params] = useSearchParams()
  const moderator = me?.roles.includes('moderator') === true
  const admin = me?.roles.includes('admin') === true
  // An Admin without `moderator` gets the Appeals view, and the held queue is never requested (AC-009-51).
  const appeals = params.get('view') === 'appeals' || (admin && !moderator)
  return (
    <section className="mx-auto flex max-w-[var(--layout-content-max-width)] flex-col gap-4">
      {me && (moderator || admin) && <ViewLinks appeals={appeals} showHeld={moderator} />}
      <h1 tabIndex={-1} className="text-h1">
        {appeals ? 'Appeals' : 'Moderation'}
      </h1>
      <p className="text-body text-muted-foreground">
        {appeals
          ? "Authors' appeals of rejected and taken-down content, oldest first. Overturning publishes the content and makes it public. Upholding keeps the decision, and the text is deleted 30 days later."
          : 'Held by the Spicy box, oldest first. Approved items are published. Rejected items stay visible only to their author and moderators.'}
      </p>
      {me === undefined ? (
        <ModerationSkeleton rows={1} status="Checking your sign-in…" />
      ) : me === null ? (
        <SignInPrompt />
      ) : appeals ? (
        moderator || admin ? <Appeals /> : <Permission appeals />
      ) : !moderator ? (
        <Permission />
      ) : (
        <Queue />
      )}
    </section>
  )
}
