import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { SignedOutError, fetchTicketQueue, type QueueItem } from '@/lib/tickets-api'
import { HomeTicketRow } from '@/pages/home/HomeTicketRow'

/** Up to 5 of page 1, as My open tickets (AC-004-32). */
const ASSIGNED_COUNT = 5
const SKELETON_ROWS = 3

type Assigned = { status: 'loading' } | { status: 'error' } | { status: 'signed-out' } | { status: 'ok'; tickets: QueueItem[]; open: number }

function AssignedSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading your assigned tickets…
      </p>
      <ul aria-hidden className="divide-y rounded-lg border bg-card">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <li
            key={i}
            data-testid="assigned-skeleton-row"
            className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
          >
            <span className="h-4 w-24 rounded-sm bg-muted" />
            <span className="h-4 w-10 rounded-sm bg-muted" />
            <span className="h-4 flex-1 rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Assigned to you (AC-004-32, AC-004-33, CHG-060): an Agent's newest 5 open tickets assigned to them
 * (`assignee=me`, AC-006-136), the same list the queue's "Assigned to me" shows. HomePage renders it only for
 * `employee`. One request per load, no polling. A `401` hides it. Retry reloads only this section.
 */
export function AssignedTickets() {
  const headingId = useId()
  const [reload, setReload] = useState(0)
  const [state, setState] = useState<Assigned>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    fetchTicketQueue({ tab: 'open', page: 1, assignee: 'me' }, ctrl.signal)
      .then((page) => setState({ status: 'ok', tickets: page.tickets.slice(0, ASSIGNED_COUNT), open: page.counts.open }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setState({ status: e instanceof SignedOutError ? 'signed-out' : 'error' })
      })
    return () => ctrl.abort()
  }, [reload])

  if (state.status === 'signed-out') return null

  let body
  if (state.status === 'loading') {
    body = <AssignedSkeleton />
  } else if (state.status === 'error') {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">We couldn’t load your assigned tickets.</p>
        <p className="text-small">Check your connection and try again.</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (state.tickets.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <p className="text-label">No tickets assigned to you. The humans are managing on their own, for now.</p>
        <Button variant="secondary" asChild>
          <Link to="/tickets?assignee=none">Find Unassigned Tickets</Link>
        </Button>
      </div>
    )
  } else {
    body = (
      <ul className="divide-y rounded-lg border bg-card">
        {state.tickets.map((t) => (
          <HomeTicketRow key={t.number} ticket={t} badge />
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h2 id={headingId} className="text-h3">
            Assigned to you
          </h2>
          {state.status === 'ok' && <span className="text-caption tabular-nums text-muted-foreground">{state.open} open</span>}
        </div>
        {/* Opens the queue on the Open tab with "Assigned to me" chosen (AC-006-139), the same tickets. */}
        <Link to="/tickets?assignee=me" className="text-small text-primary hover:underline">
          Go to Ticket Queue
        </Link>
      </div>
      <div className="mt-3">{body}</div>
    </section>
  )
}
