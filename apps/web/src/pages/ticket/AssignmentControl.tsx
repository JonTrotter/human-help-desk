import { type RefObject, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { ASSIGN_MESSAGES, type AssignAction, AssignmentChangeError, assignTicket, SignedOutError } from '@/lib/tickets-api'

const BUTTON = 'h-11 w-full lg:h-9 lg:w-auto'

type Failure = { kind: 'conflict' | 'limit' | 'other'; message: string } | { kind: 'signed-out' }

/**
 * The "Assignee" control in Ticket Detail's Details panel (SPEC-006, AC-006-137): "Assign to Me" or "Unassign".
 * On success the page reloads the ticket once (`onChanged`), the change is announced, and focus moves to the new
 * button, or to `fallbackFocus` (the Details heading) when there's none.
 */
export function AssignmentControl({
  number,
  targets,
  from,
  onChanged,
  onReload,
  fallbackFocus,
}: {
  number: string
  targets: AssignAction[]
  /** The latest assignment change's `id` the person saw. */
  from: number | null
  onChanged: () => Promise<void>
  onReload: () => void
  fallbackFocus: RefObject<HTMLElement | null>
}) {
  const { pathname, search } = useLocation()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [focusAfter, setFocusAfter] = useState(0)
  useEffect(() => {
    if (focusAfter === 0) return
    ;(buttonRef.current ?? fallbackFocus.current)?.focus()
  }, [focusAfter, fallbackFocus])
  const action = targets[0]

  async function send(a: AssignAction) {
    setSending(true)
    setFailure(null)
    try {
      await assignTicket(number, a, from)
      await onChanged()
      setAnnouncement(a === 'take' ? 'Assigned to you.' : 'Unassigned.')
      setFocusAfter((n) => n + 1)
    } catch (e) {
      if (e instanceof AssignmentChangeError) setFailure({ kind: e.status === 409 ? 'conflict' : 'limit', message: e.message })
      else if (e instanceof SignedOutError) setFailure({ kind: 'signed-out' })
      else setFailure({ kind: 'other', message: ASSIGN_MESSAGES.failed })
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {action && (
        <div role="group" aria-label="Assignee" className="mt-3">
          <Button ref={buttonRef} variant="secondary" className={BUTTON} disabled={sending} onClick={() => void send(action)}>
            {action === 'take' ? (sending ? 'Assigning…' : 'Assign to Me') : sending ? 'Unassigning…' : 'Unassign'}
          </Button>
          {failure && (
            <div role="alert" className="mt-3 flex flex-col items-start gap-2 rounded-lg border border-danger bg-danger-subtle p-4">
              <p className="text-small">{failure.kind === 'signed-out' ? ASSIGN_MESSAGES.signedOut : failure.message}</p>
              {failure.kind === 'conflict' && (
                <Button variant="secondary" className={BUTTON} onClick={onReload}>
                  Reload
                </Button>
              )}
              {failure.kind === 'signed-out' && (
                <Button asChild className={BUTTON}>
                  <a href={loginUrl(pathname + search)}>Sign in to continue</a>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <p data-testid="assignment-announcement" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  )
}
