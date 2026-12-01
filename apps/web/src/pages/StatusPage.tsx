import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { fetchStatus, type ServiceState, type StatusResponse, type StatusService } from '@/lib/status-api'
import { cn } from '@/lib/utils'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ok'; data: StatusResponse }

const SKELETON_ROWS = 4

/** Text for each state. Color always comes with this text (design-spec §8). */
const STATE_LABEL: Record<ServiceState, string> = {
  operational: 'Operational',
  degraded: 'Degraded',
  outage: 'Outage',
}

const BANNER: Record<ServiceState, string> = {
  operational: 'All systems operational',
  degraded: 'Some systems degraded',
  outage: 'Major outage in progress',
}

const DOT: Record<ServiceState, string> = {
  operational: 'bg-success',
  degraded: 'bg-warning',
  outage: 'bg-danger',
}

const SURFACE: Record<ServiceState, string> = {
  operational: 'border-success bg-success-subtle',
  degraded: 'border-warning bg-warning-subtle',
  outage: 'border-danger bg-danger-subtle',
}

const pct = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const when = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

/** `Dec 1, 2026, 11:59 UTC` */
const formatTime = (iso: string) => `${when.format(new Date(iso))} UTC`

/** The uptime bar's text alternative (AC-005-7). */
function uptimeText(percent: number | null) {
  return percent === null ? 'No uptime data yet over 90 days' : `${pct.format(percent)}% uptime over 90 days`
}

function duration(startIso: string, endIso: string) {
  const minutes = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000))
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? `${h} h ${m} min` : `${m} min`
}

function dayTone(percent: number | null) {
  if (percent === null) return 'bg-muted'
  if (percent >= 99) return 'bg-success'
  if (percent >= 95) return 'bg-warning'
  return 'bg-danger'
}

function StateLabel({ state }: { state: ServiceState }) {
  return (
    <span className="inline-flex items-center gap-2 text-label">
      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', DOT[state])} />
      {STATE_LABEL[state]}
    </span>
  )
}

/** Status Row (design-spec §11): name, state label, and the 90-day uptime bar with its text alternative. */
function StatusRow({ service }: { service: StatusService }) {
  const text = uptimeText(service.uptimePercent)
  return (
    <li className="flex flex-col gap-3 px-4 py-4" data-testid="status-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-label">{service.name}</h3>
        <StateLabel state={service.state} />
      </div>
      <div role="img" aria-label={text} className="flex h-8 items-stretch gap-px">
        {service.uptime.map((day) => (
          <span key={day.date} className={cn('flex-1 rounded-sm', dayTone(day.percent))} />
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-caption text-muted-foreground">
        <span>90 days ago</span>
        <span>{text}</span>
        <span>
          {service.lastCheckedAt ? (
            <>
              Last checked <time dateTime={service.lastCheckedAt}>{formatTime(service.lastCheckedAt)}</time>
            </>
          ) : (
            'Not checked yet'
          )}
        </span>
      </div>
    </li>
  )
}

function SkeletonRows() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading service status…
      </p>
      <ul aria-hidden className="divide-y rounded-lg border bg-card">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <li
            key={i}
            data-testid="status-skeleton-row"
            className="flex animate-pulse flex-col gap-3 px-4 py-4 motion-reduce:animate-none"
          >
            <span className="h-4 w-40 rounded-sm bg-muted" />
            <span className="h-8 w-full rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <span aria-hidden data-testid="status-empty-mascot" className="size-16 rounded-full border-2 border-primary bg-accent" />
      <p className="text-label">No checks have run yet.</p>
      <p className="text-small">The checker probes every service once a minute. Check back shortly.</p>
      <p className="text-small text-muted-foreground">No news is good news. It’s also no news.</p>
    </div>
  )
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
      <p className="text-label">We couldn’t load the system status.</p>
      <p className="text-small">Check your connection and try again.</p>
      <Button variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

function Incidents({ data }: { data: StatusResponse }) {
  return (
    <>
      {data.activeIncidents.length > 0 && (
        <section aria-labelledby="status-active" className="flex flex-col gap-3">
          <h2 id="status-active" className="text-h3">
            Active incidents
          </h2>
          <ol className="flex flex-col gap-3">
            {data.activeIncidents.map((i) => (
              <li key={`${i.serviceKey}-${i.startedAt}`} className="rounded-lg border border-danger bg-danger-subtle p-4">
                <p className="text-label">{i.title}</p>
                <p className="mt-1 text-small">
                  <span className="text-label">Investigating.</span> {i.serviceName} has failed its last checks.
                  Started <time dateTime={i.startedAt}>{formatTime(i.startedAt)}</time>.
                </p>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section aria-labelledby="status-past" className="flex flex-col gap-3">
        <h2 id="status-past" className="text-h3">
          Past incidents
        </h2>
        {data.pastIncidents.length === 0 ? (
          <p className="text-small text-muted-foreground">No incidents in the last 30 days.</p>
        ) : (
          <ol className="divide-y rounded-lg border bg-card">
            {data.pastIncidents.map((i) => (
              <li key={`${i.serviceKey}-${i.startedAt}`} className="flex flex-col gap-1 px-4 py-3">
                <p className="text-label">{i.title}</p>
                <p className="text-caption text-muted-foreground">
                  Resolved. <time dateTime={i.startedAt}>{formatTime(i.startedAt)}</time> to{' '}
                  <time dateTime={i.resolvedAt}>{formatTime(i.resolvedAt)}</time> ({duration(i.startedAt, i.resolvedAt)})
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}

/** Status page (SPEC-005, AC-005-7). */
export function StatusPage() {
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

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-overline text-primary">Synthetic checks, every minute</p>
        <h1 className="mt-2 text-h1">System Status</h1>
      </div>
      {load.status === 'loading' && <SkeletonRows />}
      {load.status === 'error' && <ErrorState onRetry={() => setReload((n) => n + 1)} />}
      {load.status === 'ok' && (
        <>
          <section
            aria-label="Overall status"
            data-testid="status-banner"
            className={cn('flex items-center gap-3 rounded-lg border p-4', SURFACE[load.data.overall])}
          >
            <span aria-hidden className={cn('size-3 shrink-0 rounded-full', DOT[load.data.overall])} />
            <p className="text-h3">{BANNER[load.data.overall]}</p>
          </section>
          {load.data.services.every((s) => s.lastCheckedAt === null) && <EmptyState />}
          <section aria-labelledby="status-services" className="flex flex-col gap-3">
            <h2 id="status-services" className="text-h3">
              Services
            </h2>
            <ul className="divide-y rounded-lg border bg-card">
              {load.data.services.map((s) => (
                <StatusRow key={s.key} service={s} />
              ))}
            </ul>
          </section>
          <Incidents data={load.data} />
        </>
      )}
    </div>
  )
}
