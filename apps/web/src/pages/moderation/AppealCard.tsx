import { useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { CircleAlert, Flag } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  AlreadyReviewedError,
  AppealForbiddenError,
  decideAppeal,
  NOTE_MAX,
  reasonText,
  type AppealItem,
} from '@/lib/moderation-api'
import { isoDateTime, SignedOutError } from '@/lib/tickets-api'
import { EditReasonLine } from '../ticket/ModeratorEditNote'

const CONTROL =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

export const OWN_DECISION = 'You made this decision. Another moderator or an admin needs to review the appeal.'

export type AppealOutcome = { kind: 'done'; decision: 'overturn' | 'uphold' } | { kind: 'already' }

/** The note and the two appeal decisions (AC-009-52, AC-009-53). */
function AppealDecision({ item, onDone }: { item: AppealItem; onDone: (o: AppealOutcome) => void }) {
  const noteId = useId()
  const helpId = useId()
  const errorId = useId()
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const { pathname, search } = useLocation()
  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState<string>()
  const [busy, setBusy] = useState<'overturn' | 'uphold'>()
  const [failure, setFailure] = useState<string>()
  // An appeal of an edit restores the original or keeps the edit (AC-009-80); the API decisions are the same.
  const onEdit = item.appealOn === 'edit'
  const labels = onEdit
    ? { overturn: ['Restore Original', 'Restoring…'], uphold: ['Keep Edit', 'Keeping…'] }
    : { overturn: ['Overturn and Publish', 'Overturning…'], uphold: ['Uphold Decision', 'Upholding…'] }

  async function submit(decision: 'overturn' | 'uphold') {
    if ([...note.trim()].length > NOTE_MAX) {
      setNoteError('Keep notes to 280 characters or fewer.')
      noteRef.current?.focus()
      return
    }
    setNoteError(undefined)
    setFailure(undefined)
    setBusy(decision)
    try {
      await decideAppeal(item.appealId, decision, note)
      onDone({ kind: 'done', decision })
    } catch (e) {
      if (e instanceof AlreadyReviewedError) onDone({ kind: 'already' })
      else if (e instanceof AppealForbiddenError) setFailure(e.message)
      else setFailure(e instanceof SignedOutError ? 'signed-out' : "We couldn't save the decision. Check your connection and try again.")
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      <label htmlFor={noteId} className="text-label">
        Note (optional)
      </label>
      <p id={helpId} className="text-small text-muted-foreground">
        Only moderators and admins see notes.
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
          ) : (
            failure
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={!!busy} onClick={() => submit('overturn')}>
          {labels.overturn[busy === 'overturn' ? 1 : 0]}
        </Button>
        <Button variant="secondary" disabled={!!busy} onClick={() => submit('uphold')}>
          {labels.uphold[busy === 'uphold' ? 1 : 0]}
        </Button>
      </div>
    </div>
  )
}

function Paragraphs({ text }: { text: string }) {
  return paragraphs(text).map((p, i) => (
    <p key={i} className="whitespace-pre-line text-body">
      {p}
    </p>
  ))
}

/** The item's current text, as the held card shows it (AC-009-15). */
function Content({ item }: { item: AppealItem }) {
  const c = item.content
  return 'summary' in c ? (
    <>
      {item.appealOn === 'edit' && <p className="text-body">{c.summary}</p>}
      <p className="text-small">{c.type}</p>
      <p className="text-small">Affected human: {c.affectedHuman}</p>
      <Paragraphs text={c.description} />
    </>
  ) : (
    <>
      <p className="text-caption text-muted-foreground">{c.ticketSummary}</p>
      <Paragraphs text={c.body} />
    </>
  )
}

/**
 * One open appeal as a card (AC-009-52); an appeal of an edit shows both texts (AC-009-80). Every visitor-written
 * string renders as React text only.
 */
export function AppealCard({ item, onDone }: { item: AppealItem; onDone: (o: AppealOutcome) => void }) {
  const titleId = useId()
  const c = item.content
  const o = item.original
  const decidedAt = o.decidedAt ? (
    <>
      {' '}
      <time dateTime={o.decidedAt} className="text-mono">
        {isoDateTime(o.decidedAt)}
      </time>
    </>
  ) : null
  return (
    <article aria-labelledby={titleId} data-testid="appeal-item" className="rounded-lg border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 rounded-sm bg-warning-subtle px-2 text-caption text-foreground">
          <Flag aria-hidden className="size-3 text-warning" />
          Appeal
        </span>
        <span className="rounded-sm bg-muted px-2 text-caption text-foreground">
          {item.kind === 'ticket' ? 'Ticket' : 'Reply'}
        </span>
        <Link to={`/tickets/${item.ticketNumber}`} className="text-mono text-primary underline">
          {item.ticketNumber}
        </Link>
      </p>
      <h2 id={titleId} tabIndex={-1} className="mt-2 text-h3">
        {'summary' in c ? c.summary : `Reply on ${item.ticketNumber}`}
      </h2>
      <p className="mt-1 text-caption text-muted-foreground">
        {item.authorName} <span aria-hidden>·</span>{' '}
        <time dateTime={item.appealedAt} className="text-mono">
          {isoDateTime(item.appealedAt)}
        </time>
      </p>
      <h3 className="mt-3 text-label">Original decision</h3>
      {o.by === 'classifier' ? (
        <>
          <p className="text-small">Rejected by the Spicy box.{decidedAt}</p>
          <ul className="mt-1 flex flex-col gap-1">
            {item.reasons.map((r, i) => (
              <li key={i} className="text-small">
                {reasonText(r)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="text-small">
            {o.decision === 'take_down' ? 'Taken down by' : o.decision === 'edit_approve' ? 'Edited by' : 'Rejected by'}{' '}
            {o.moderatorName}.{decidedAt}
          </p>
          {o.edit?.reason && (
            <p className="text-small">
              <EditReasonLine reason={o.edit.reason} />
            </p>
          )}
          {o.note && <p className="text-small">Note: {o.note}</p>}
        </>
      )}
      <h3 className="mt-3 text-label">Author's appeal</h3>
      {paragraphs(item.reason).map((p, i) => (
        <p key={i} className="whitespace-pre-line text-body">
          {p}
        </p>
      ))}
      {o.edit ? (
        <>
          <h3 className="mt-3 border-t pt-3 text-label">Edited text</h3>
          <div className="mt-1 flex flex-col gap-2">
            <Content item={item} />
          </div>
          <h3 className="mt-3 text-label">Original text</h3>
          <div className="mt-1 flex flex-col gap-2">
            {o.edit.original ? (
              'body' in o.edit.original ? (
                <Paragraphs text={o.edit.original.body} />
              ) : (
                <>
                  <p className="text-body">{o.edit.original.summary}</p>
                  <Paragraphs text={o.edit.original.description} />
                </>
              )
            ) : (
              <p className="text-small text-muted-foreground">The original text was deleted 30 days after the edit.</p>
            )}
          </div>
        </>
      ) : (
        <div className="mt-3 flex flex-col gap-2 border-t pt-3">
          <Content item={item} />
        </div>
      )}
      {item.isOwn ? (
        <p className="mt-4 text-small">You wrote this. Another moderator needs to review it.</p>
      ) : item.isOwnDecision ? (
        <p className="mt-4 text-small">{OWN_DECISION}</p>
      ) : (
        <AppealDecision item={item} onDone={onDone} />
      )}
    </article>
  )
}
