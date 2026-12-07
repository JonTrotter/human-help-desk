import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { fetchStatus, type StatusResponse, type StatusService } from '@/lib/status-api'
import { BANNER, DOT, StateLabel, SURFACE } from '@/lib/status-display'
import { useOnline } from '@/lib/use-online'
import { cn } from '@/lib/utils'
import { LoadingLine } from '@/components/app/LoadingLine'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ok'; data: StatusResponse }

const SKELETON_ROWS = 4

/** How often a loaded, visible, online page refreshes itself (AC-005-9). */
export const REFRESH_MS = 60_000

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
    <>
      <LoadingLine />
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
    </>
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

/** Status page (SPEC-005, AC-005-7). Once loaded, it refreshes itself in place (AC-005-9). */
export function StatusPage() {
  const [reload, setReload] = useState(0)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  // When the last successful response arrived (ISO), whether the last refresh failed, and the live region's text.
  const [lastOk, setLastOk] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const online = useOnline()
  const loaded = load.status === 'ok'

  useEffect(() => {
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    fetchStatus(ctrl.signal)
      .then((data) => {
        setLoad({ status: 'ok', data })
        setLastOk(new Date().toISOString())
        setStale(false)
        setAnnouncement('')
      })
      .catch(() => !ctrl.signal.aborted && setLoad({ status: 'error' }))
    return () => ctrl.abort()
  }, [reload])

  const loadRef = useRef(load)
  loadRef.current = load
  const staleRef = useRef(stale)
  staleRef.current = stale
  const onlineRef = useRef(online)
  onlineRef.current = online
  const inFlight = useRef<AbortController | null>(null)

  // One refresh at a time: a new one aborts the old, and an aborted one changes nothing (AC-005-9).
  const refresh = useRef(() => {})
  refresh.current = () => {
    if (!onlineRef.current || document.visibilityState !== 'visible' || loadRef.current.status !== 'ok') return
    inFlight.current?.abort()
    const ctrl = new AbortController()
    inFlight.current = ctrl
    fetchStatus(ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return
        const shown = loadRef.current
        const changed = shown.status === 'ok' && shown.data.overall !== data.overall
        setLoad({ status: 'ok', data })
        setLastOk(new Date().toISOString())
        setStale(false)
        setAnnouncement(changed ? `Status changed: ${BANNER[data.overall]}.` : '')
      })
      .catch(() => {
        if (ctrl.signal.aborted) return
        setAnnouncement(staleRef.current ? '' : 'Couldn’t refresh the status.')
        setStale(true)
      })
      .finally(() => {
        if (inFlight.current === ctrl) inFlight.current = null
      })
  }

  // The timer: every 60 s while loaded, visible and online; at once on becoming visible or coming back online.
  const wasOffline = useRef(false)
  useEffect(() => {
    if (!loaded) return
    if (!online) {
      wasOffline.current = true
      return
    }
    if (wasOffline.current) {
      wasOffline.current = false
      refresh.current()
    }
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => {
      if (timer !== undefined) clearInterval(timer)
      timer = document.visibilityState === 'visible' ? setInterval(() => refresh.current(), REFRESH_MS) : undefined
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh.current()
      start()
    }
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      if (timer !== undefined) clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [loaded, online])

  useEffect(() => () => inFlight.current?.abort(), [])

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-overline text-primary">Synthetic checks, every minute</p>
        <h1 className="mt-2 text-h1">System Status</h1>
        {loaded &&
          (stale && lastOk ? (
            <p className="mt-2 text-small text-muted-foreground">
              Couldn’t refresh. Showing the status from <time dateTime={lastOk}>{formatTime(lastOk)}</time>. Trying again
              every minute.
            </p>
          ) : (
            <p className="mt-2 text-small text-muted-foreground">Updates every minute while this page is open.</p>
          ))}
      </div>
      {load.status === 'loading' && <SkeletonRows />}
      {load.status === 'error' && <ErrorState onRetry={() => setReload((n) => n + 1)} />}
      {load.status === 'ok' && (
        <>
          <p role="status" className="sr-only" data-testid="status-live">
            {announcement}
          </p>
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
