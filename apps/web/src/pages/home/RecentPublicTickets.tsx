import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { fetchTicketQueue, type QueueItem } from '@/lib/tickets-api'
import { HomeTicketRow } from './HomeTicketRow'

export const RECENT_PUBLIC_COUNT = 5
const SKELETON_ROWS = 3

type State = { status: 'loading' } | { status: 'error' } | { status: 'ok'; tickets: QueueItem[] }

/**
 * Recent public tickets (AC-004-25 to AC-004-27): the 5 newest public tickets, for signed-out Home. Signed out, the
 * list API returns only public tickets (AC-006-39). No count, no author. Retry reloads only this section.
 */
export function RecentPublicTickets() {
  const headingId = useId()
  const [reload, setReload] = useState(0)
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    fetchTicketQueue({ tab: 'all', page: 1 }, ctrl.signal)
      .then((page) => setState({ status: 'ok', tickets: page.tickets.slice(0, RECENT_PUBLIC_COUNT) }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ status: 'error' })
      })
    return () => ctrl.abort()
  }, [reload])

  let body
  if (state.status === 'loading') {
    body = (
      <div aria-busy="true">
        <p className="sr-only" role="status">
          Loading recent public tickets…
        </p>
        <ul aria-hidden className="divide-y rounded-lg border bg-card">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <li
              key={i}
              data-testid="recent-public-skeleton-row"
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
  } else if (state.status === 'error') {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">We couldn't load recent public tickets.</p>
        <p className="text-small">Check your connection and try again.</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (state.tickets.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <p className="text-label">No public tickets yet. The humans are keeping a low profile.</p>
        <Button asChild>
          <Link to="/tickets/new">Submit a Ticket</Link>
        </Button>
      </div>
    )
  } else {
    body = (
      <ul className="divide-y rounded-lg border bg-card">
        {state.tickets.map((t) => (
          <HomeTicketRow key={t.number} ticket={t} />
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-h3">
          Recent public tickets
        </h2>
        <Link to="/tickets" className="text-small text-primary hover:underline">
          Go to Ticket Queue
        </Link>
      </div>
      <div className="mt-3">{body}</div>
    </section>
  )
}
