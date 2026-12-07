import { useId, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  APPEAL_LINES,
  APPEAL_REASON_ERROR,
  EDIT_APPEAL_LINES,
  APPEAL_REASON_MAX,
  AppealConflictError,
  fileAppeal,
  type AuthorAppeal,
} from '@/lib/moderation-api'
import { SignedOutError } from '@/lib/tickets-api'

const CONTROL =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'


/**
 * The author's appeal control for a "Not approved" ticket or reply (AC-009-49, AC-009-50), or for one a Moderator
 * edited (AC-009-80, `appeal.on === 'edit'`): a button that opens an inline form, or the line for the appeal's state.
 * Overturned and closed show nothing.
 */
export function AppealForm({
  kind,
  id,
  appeal,
  onReload,
}: {
  kind: 'ticket' | 'reply'
  id: string
  appeal: AuthorAppeal
  /** Reloads the ticket, after an `already_appealed` conflict. */
  onReload?: () => void
}) {
  const fieldId = useId()
  const helpId = useId()
  const errorId = useId()
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const lineRef = useRef<HTMLParagraphElement>(null)
  const { pathname, search } = useLocation()
  const [status, setStatus] = useState(appeal.status)
  const [message, setMessage] = useState<string>()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<'signed-out' | 'error'>()
  const [announce, setAnnounce] = useState('')
  const onEdit = appeal.on === 'edit'
  const lines = onEdit ? EDIT_APPEAL_LINES : APPEAL_LINES

  function cancel() {
    setOpen(false)
    setReason('')
    setReasonError(false)
    setFailure(undefined)
    requestAnimationFrame(() => openerRef.current?.focus())
  }

  async function send() {
    const n = [...reason.trim()].length
    if (n === 0 || n > APPEAL_REASON_MAX) {
      setReasonError(true)
      fieldRef.current?.focus()
      return
    }
    setReasonError(false)
    setFailure(undefined)
    setSending(true)
    try {
      await fileAppeal(kind, id, reason.trim())
      setStatus('open')
      setOpen(false)
      setAnnounce('Appeal sent.')
      requestAnimationFrame(() => lineRef.current?.focus())
    } catch (e) {
      if (e instanceof AppealConflictError) {
        setOpen(false)
        if (e.code === 'already_appealed') {
          setStatus('open')
          onReload?.()
        } else {
          setStatus(e.code === 'not_appealable' ? 'not_appealable' : 'closed')
          setMessage(e.message)
        }
      } else setFailure(e instanceof SignedOutError ? 'signed-out' : 'error')
    } finally {
      setSending(false)
    }
  }

  const live = (
    <p role="status" aria-live="polite" className="sr-only">
      {announce}
    </p>
  )
  if (status === 'overturned' || (status === 'closed' && !message)) return live
  if (status !== 'available') {
    const text =
      message ??
      (status === 'closed' ? '' : status === 'not_appealable' ? APPEAL_LINES.not_appealable : lines[status])
    return (
      <div data-testid="appeal-line" className="mt-2">
        <p ref={lineRef} tabIndex={-1} className={`text-small ${status === 'not_appealable' ? 'text-muted-foreground' : ''}`}>
          {text}
        </p>
        {live}
      </div>
    )
  }
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div>
        <Button ref={openerRef} variant="secondary" aria-expanded={open} onClick={() => (open ? cancel() : setOpen(true))}>
          {kind === 'ticket' ? (onEdit ? 'Appeal This Edit' : 'Appeal This Decision') : 'Appeal'}
        </Button>
      </div>
      {open && (
        <form
          className="flex flex-col gap-2"
          aria-label="Appeal"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <label htmlFor={fieldId} className="text-label">
            {onEdit ? 'Why should a moderator restore your original text?' : 'Why should a moderator look again?'}
          </label>
          <p id={helpId} className="text-small text-muted-foreground">
            Up to 280 characters. Only moderators and admins see this.
          </p>
          <textarea
            id={fieldId}
            ref={fieldRef}
            rows={3}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? `${helpId} ${errorId}` : helpId}
            className={CONTROL}
          />
          <p aria-live="polite" className="text-caption text-muted-foreground">
            {[...reason.trim()].length} of {APPEAL_REASON_MAX}
          </p>
          {reasonError && (
            <p id={errorId} className="flex items-center gap-1 text-small text-destructive">
              <CircleAlert aria-hidden className="size-4" />
              {APPEAL_REASON_ERROR}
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
                "We couldn't send the appeal. Check your connection and try again."
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={sending}>
              {sending ? 'Sending…' : 'Send Appeal'}
            </Button>
            <Button type="button" variant="secondary" disabled={sending} onClick={cancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {live}
    </div>
  )
}
