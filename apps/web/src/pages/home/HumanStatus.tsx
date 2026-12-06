import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { fetchStatus, type ServiceState, type StatusResponse, type StatusService } from '@/lib/status-api'
import { BANNER, DOT, StateLabel, SURFACE } from '@/lib/status-display'
import { isoDateTime } from '@/lib/tickets-api'
import { cn } from '@/lib/utils'

const MAX_ROWS = 5
const SKELETON_ROWS = 4

/** Worst first (AC-004-16). An unknown state sorts last. */
const RANK: Record<ServiceState, number> = { outage: 0, degraded: 1, operational: 2 }

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ok'; data: StatusResponse }

/** Worst state first, config order within a state (`sort` is stable), then the first 5. */
function topRows(services: StatusService[]) {
  return [...services].sort((a, b) => (RANK[a.state] ?? 3) - (RANK[b.state] ?? 3)).slice(0, MAX_ROWS)
}

/** The most recent `lastCheckedAt` across services, or `null` when none has been checked. */
function latestCheck(services: StatusService[]) {
  let latest: string | null = null
  for (const s of services) {
    if (s.lastCheckedAt && (latest === null || Date.parse(s.lastCheckedAt) > Date.parse(latest))) latest = s.lastCheckedAt
  }
  return latest
}

function StatusLink() {
  return (
    <Link to="/status" className="self-start text-label text-primary hover:underline">
      Go to System Status
    </Link>
  )
}

function Skeleton() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading human status…
      </p>
      <div aria-hidden className="flex flex-col gap-3">
        <span
          data-testid="home-status-skeleton-banner"
          className="block h-14 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
        />
        <ul className="divide-y rounded-lg border bg-card">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <li
              key={i}
              data-testid="home-status-skeleton-row"
              className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
            >
              <span className="h-4 flex-1 rounded-sm bg-muted" />
              <span className="h-4 w-24 rounded-sm bg-muted" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Loaded({ data }: { data: StatusResponse }) {
  const latest = latestCheck(data.services)
  if (latest === null) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <p className="text-label">No checks have run yet.</p>
        <p className="text-small">The checker probes every service once a minute. Check back shortly.</p>
        <Link to="/status" className="text-label text-primary hover:underline">
          Go to System Status
        </Link>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div
          data-testid="home-status-banner"
          className={cn('flex items-center gap-3 rounded-lg border p-4', SURFACE[data.overall])}
        >
          <span aria-hidden className={cn('size-3 shrink-0 rounded-full', DOT[data.overall])} />
          <p className="text-label">{BANNER[data.overall]}</p>
        </div>
        <p className="mt-1 text-caption text-muted-foreground">
          Last checked{' '}
          <time dateTime={latest} className="text-mono">
            {isoDateTime(latest)}
          </time>
        </p>
      </div>
      <ul className="divide-y rounded-lg border bg-card">
        {topRows(data.services).map((s) => (
          <li key={s.key} data-testid="home-status-row" className="flex items-center justify-between gap-3 px-4 py-3">
            <span data-testid="home-status-name" className="text-body">
              {s.name}
            </span>
            <span data-testid="home-status-state">
              <StateLabel state={s.state} />
            </span>
          </li>
        ))}
      </ul>
      <StatusLink />
    </div>
  )
}

/** Human status on Home (SPEC-004, AC-004-15 to AC-004-18). One request per mount; Retry reloads only this section. */
export function HumanStatus() {
  const headingId = useId()
  const [reload, setReload] = useState(0)
  const [load, setLoad] = useState<Load>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    fetchStatus(ctrl.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch(() => !ctrl.signal.aborted && setLoad({ status: 'error' }))
    return () => ctrl.abort()
  }, [reload])

  let body
  if (load.status === 'loading') {
    body = <Skeleton />
  } else if (load.status === 'error') {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">We couldn’t load the system status.</p>
        <p className="text-small">Check your connection and try again.</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else {
    body = <Loaded data={load.data} />
  }

  return (
    <section aria-labelledby={headingId} className="xl:only:col-span-full xl:[:empty+&]:col-span-full">
      <h2 id={headingId} className="text-h3">
        Human status
      </h2>
      <div className="mt-3">{body}</div>
    </section>
  )
}
