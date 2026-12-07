import { useEffect, useId, useRef, useState } from 'react'
import { formatSlaRemaining, slaStatus, type Sla, type SlaState } from '@/lib/tickets-api'
import { cn } from '@/lib/utils'

// Plain strings, not cn(): tailwind-merge would drop the `text-mono-lg` size as a `text-*` color conflict.
const TONE: Record<SlaState | 'paused', { text: string; bar: string }> = {
  'on-track': { text: 'text-success', bar: 'bg-success' },
  'at-risk': { text: 'text-warning', bar: 'bg-warning' },
  breached: { text: 'text-danger', bar: 'bg-danger' },
  paused: { text: 'text-muted-foreground', bar: 'bg-muted-foreground' },
}

const ANNOUNCE: Partial<Record<SlaState, string>> = { 'at-risk': 'SLA at risk.', breached: 'SLA breached.' }

/**
 * The SLA meter on Ticket Detail (SPEC-006, AC-006-36, AC-006-37). It counts down once a second from the response's
 * snapshot and never refetches. While the ticket is closed it's stopped: frozen, muted, and silent (AC-006-119), and
 * its caption says "ticket closed" for a `rejected` ticket, else "ticket resolved" (AC-006-125).
 * The timer isn't announced; crossing 50% or 100% is, once, in a polite live region.
 */
export function SlaMeter({ sla, state, className }: { sla: Sla; state?: string; className?: string }) {
  const headingId = useId()
  const stopped = sla.stopped === true
  const paused = stopped || sla.pausedNote !== null
  const stoppedCaption = state === 'rejected' ? 'SLA stopped: ticket closed.' : 'SLA stopped: ticket resolved.'
  const [ticks, setTicks] = useState(0)
  useEffect(() => {
    if (paused) return
    const start = Date.now()
    const id = setInterval(() => setTicks(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(id)
  }, [paused])

  const elapsed = sla.elapsedSeconds + ticks
  const { percent, value, status, label } = slaStatus(elapsed, sla.targetSeconds)
  const tone = TONE[paused ? 'paused' : status]

  // Announce a threshold crossed while the page is open, never the state it loaded in.
  const lastStatus = useRef(status)
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (status === lastStatus.current) return
    lastStatus.current = status
    // A stopped meter announces nothing (AC-006-119).
    if (stopped) return
    const text = ANNOUNCE[status]
    if (text) setAnnouncement(text)
  }, [status, stopped])

  return (
    <section aria-labelledby={headingId} className={cn('h-fit rounded-lg border bg-card p-4', className)}>
      <h2 id={headingId} className="text-overline text-muted-foreground">
        Time to resolution
      </h2>
      <p data-testid="sla-timer" aria-live="off" className={`mt-2 text-mono-lg ${tone.text}`}>
        {formatSlaRemaining(sla.targetSeconds - elapsed)}
      </p>
      <div
        role="progressbar"
        aria-label="SLA elapsed"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${value}%` }} />
      </div>
      <p data-testid="sla-caption" className="mt-2 text-caption text-muted-foreground">
        {percent}% elapsed <span aria-hidden>·</span> {stopped ? stoppedCaption : paused ? sla.pausedNote : label}
      </p>
      <p data-testid="sla-announcement" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </section>
  )
}
