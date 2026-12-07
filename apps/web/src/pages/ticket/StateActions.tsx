import { useId, useState } from 'react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { changeState, SignedOutError, STATE_MESSAGES, StateChangeError, stateLabel } from '@/lib/tickets-api'

const CONTROL =
  'h-11 w-full rounded-md border border-input bg-card px-3 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 lg:h-9 lg:w-auto'
const BUTTON = 'h-11 w-full lg:h-9 lg:w-auto'

type Failure = { kind: 'conflict' | 'limit' | 'other'; message: string } | { kind: 'signed-out' }

/**
 * The "State actions" group on Ticket Detail (SPEC-006, AC-006-120). An Agent on an open ticket picks a new state
 * from a select; otherwise each target is a button. On success the page reloads the ticket (`onChanged`).
 */
export function StateActions({
  number,
  state,
  actor,
  targets,
  onChanged,
  onReload,
}: {
  number: string
  /** The ticket's current reported state, sent as `from`. */
  state: string
  actor: 'agent' | 'requester'
  targets: string[]
  /** Reloads the ticket, announces the change and moves focus. */
  onChanged: (to: string) => Promise<void>
  /** Reloads the ticket after a stale `409`. */
  onReload: () => void
}) {
  const selectId = useId()
  const { pathname, search } = useLocation()
  const [choice, setChoice] = useState(targets[0])
  const [sending, setSending] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  if (targets.length === 0) return null
  const useSelect = actor === 'agent' && !(targets.length === 1 && targets[0] === 'reopened')
  const selected = targets.includes(choice) ? choice : targets[0]

  async function send(to: string) {
    setSending(to)
    setFailure(null)
    try {
      await changeState(number, state, to)
      await onChanged(to)
    } catch (e) {
      if (e instanceof StateChangeError) setFailure({ kind: e.status === 409 ? 'conflict' : 'limit', message: e.message })
      else if (e instanceof SignedOutError) setFailure({ kind: 'signed-out' })
      else setFailure({ kind: 'other', message: STATE_MESSAGES.failed })
    } finally {
      setSending(null)
    }
  }

  const disabled = sending !== null
  return (
    <div className="mt-4">
      <div role="group" aria-label="State actions" className="flex flex-col gap-2 lg:flex-row lg:items-end">
        {useSelect ? (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor={selectId} className="text-label">
                New state
              </label>
              <select
                id={selectId}
                value={selected}
                disabled={disabled}
                onChange={(e) => setChoice(e.target.value)}
                className={CONTROL}
              >
                {targets.map((t) => (
                  <option key={t} value={t}>
                    {stateLabel(t)}
                  </option>
                ))}
              </select>
            </div>
            <Button className={BUTTON} disabled={disabled} onClick={() => void send(selected)}>
              {sending ? 'Changing…' : 'Change State'}
            </Button>
          </>
        ) : (
          targets.map((t) => (
            <Button key={t} variant="secondary" className={BUTTON} disabled={disabled} onClick={() => void send(t)}>
              {sending === t ? 'Changing…' : t === 'reopened' ? 'Reopen' : t === 'resolved' ? 'Mark Resolved' : stateLabel(t)}
            </Button>
          ))
        )}
      </div>
      {failure && (
        <div role="alert" className="mt-3 flex flex-col items-start gap-2 rounded-lg border border-danger bg-danger-subtle p-4">
          <p className="text-small">{failure.kind === 'signed-out' ? STATE_MESSAGES.signedOut : failure.message}</p>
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
  )
}
