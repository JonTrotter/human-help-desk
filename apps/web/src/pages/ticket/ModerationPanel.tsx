import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { ChangedError, decideItem, NOTE_MAX } from '@/lib/moderation-api'
import { SignedOutError, type Moderation } from '@/lib/tickets-api'

/** The item's visibility in words (AC-006-46). Neutral words, never the state labels. */
function visibilityLabel(moderation: Moderation, isPublic: boolean): string {
  switch (moderation) {
    case 'published':
      return isPublic ? 'Public' : 'Staff only'
    case 'pending':
      return 'Checking'
    case 'held':
      return 'Pending review'
    case 'rejected':
      return 'Not approved'
  }
}

type Failure = 'changed' | 'signed-out' | 'other' | null

const FIELD =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

/**
 * Make Public and Take Down for one ticket or reply (AC-006-46). The API decides (AC-009-28); this only offers what
 * the item's state allows. Copy is plain, with no jokes.
 */
export function ModerationControl({
  kind,
  id,
  number,
  moderation: initialModeration,
  isPublic: initialPublic,
  internal = false,
  onDone,
}: {
  kind: 'ticket' | 'reply'
  id: string
  number: string
  moderation: Moderation
  isPublic: boolean
  /** An internal note: never public, so no Make Public (AC-006-102). */
  internal?: boolean
  /** Moves focus after a `200`: the section's H2, or the entry. */
  onDone?: () => void
}) {
  const location = useLocation()
  const noteId = useId()
  const errorId = useId()
  const takeDownRef = useRef<HTMLButtonElement>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [moderation, setModeration] = useState(initialModeration)
  const [isPublic, setPublic] = useState(initialPublic)
  const [confirming, setConfirming] = useState(false)
  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState(false)
  const [busy, setBusy] = useState<'make_public' | 'take_down' | null>(null)
  const [failure, setFailure] = useState<Failure>(null)
  const [announce, setAnnounce] = useState('')
  const subject = kind === 'ticket' ? number : 'this reply'
  // Cancel returns focus to the button that opened the confirmation, once it's back on the page.
  const refocus = useRef(false)
  useEffect(() => {
    if (!confirming && refocus.current) {
      refocus.current = false
      takeDownRef.current?.focus()
    }
  }, [confirming])

  async function decide(decision: 'make_public' | 'take_down') {
    if (decision === 'take_down' && [...note.trim()].length > NOTE_MAX) {
      setNoteError(true)
      noteRef.current?.focus()
      return
    }
    setNoteError(false)
    setFailure(null)
    setBusy(decision)
    try {
      await decideItem({ kind, id }, decision, decision === 'take_down' ? note : '')
      if (decision === 'make_public') {
        setPublic(true)
        setAnnounce(kind === 'ticket' ? `${number} is public.` : 'Reply is public.')
      } else {
        setModeration('rejected')
        setPublic(false)
        setConfirming(false)
        setNote('')
        setAnnounce(kind === 'ticket' ? `${number} was taken down.` : 'Reply was taken down.')
      }
      onDone?.()
    } catch (e) {
      setFailure(e instanceof ChangedError ? 'changed' : e instanceof SignedOutError ? 'signed-out' : 'other')
    } finally {
      setBusy(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void decide('take_down')
  }

  function cancel() {
    setConfirming(false)
    setNoteError(false)
    refocus.current = true
  }

  const published = moderation === 'published'
  return (
    <div className="flex flex-col gap-3" data-testid={`moderation-control-${kind}`}>
      <p className="text-small">
        <span className="text-muted-foreground">Visibility: </span>
        <span data-testid="visibility" className="rounded-sm bg-muted px-2 text-caption text-foreground">
          {visibilityLabel(moderation, isPublic)}
        </span>
      </p>
      {published && !confirming && (
        <div className="flex flex-wrap gap-2">
          {!isPublic && !internal && (
            <Button variant="secondary" disabled={busy !== null} onClick={() => void decide('make_public')}>
              {busy === 'make_public' ? 'Making public…' : 'Make Public'}
            </Button>
          )}
          <Button ref={takeDownRef} variant="destructive" disabled={busy !== null} onClick={() => setConfirming(true)}>
            Take Down
          </Button>
        </div>
      )}
      {published && confirming && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-lg border p-3">
          <p className="text-body">
            Take down {subject}? Only its author and moderators will see it.
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="text-label">
              Note (optional)
            </label>
            <p id={`${noteId}-help`} className="text-caption text-muted-foreground">
              Only moderators see notes.
            </p>
            <textarea
              id={noteId}
              ref={noteRef}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={noteError || undefined}
              aria-describedby={noteError ? `${noteId}-help ${errorId}` : `${noteId}-help`}
              className={FIELD}
            />
            {noteError && (
              <p id={errorId} className="text-small text-destructive">
                Keep notes to 280 characters or fewer.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={busy !== null}>
              {busy === 'take_down' ? 'Taking down…' : 'Take Down'}
            </Button>
            <Button type="button" variant="secondary" disabled={busy !== null} onClick={cancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {failure === 'changed' && (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-danger bg-danger-subtle p-3">
          <p className="text-small">This item changed since the page loaded. Reload the page and try again.</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      )}
      {failure === 'signed-out' && (
        <p role="alert" className="text-small">
          You're signed out.{' '}
          <a className="text-primary underline" href={loginUrl(location.pathname + location.search)}>
            Sign in to continue.
          </a>
        </p>
      )}
      {failure === 'other' && (
        <p role="alert" className="text-small">
          We couldn't save that. Check your connection and try again.
        </p>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  )
}

/** The "Moderation" section at the end of Ticket Detail's rail, for Moderators only (AC-006-46). */
export function ModerationPanel({
  number,
  moderation,
  isPublic,
}: {
  number: string
  moderation: Moderation
  isPublic: boolean
}) {
  const headingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  return (
    <section aria-labelledby={headingId} className="mt-6 flex flex-col gap-3 border-t pt-4">
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-h2">
        Moderation
      </h2>
      <ModerationControl
        kind="ticket"
        id={number}
        number={number}
        moderation={moderation}
        isPublic={isPublic}
        onDone={() => headingRef.current?.focus()}
      />
    </section>
  )
}
