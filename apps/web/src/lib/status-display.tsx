/* eslint-disable react-refresh/only-export-components -- the display maps live beside StateLabel (CHG-013 Design). */
import type { ServiceState } from '@/lib/status-api'
import { cn } from '@/lib/utils'

/** Text for each state. Color always comes with this text (design-spec §8). */
export const STATE_LABEL: Record<ServiceState, string> = {
  operational: 'Operational',
  degraded: 'Degraded',
  outage: 'Outage',
}

/** The overall banner text, shared by the Status page and Home so the two always agree. */
export const BANNER: Record<ServiceState, string> = {
  operational: 'All systems operational',
  degraded: 'Some systems degraded',
  outage: 'Major outage in progress',
}

export const DOT: Record<ServiceState, string> = {
  operational: 'bg-success',
  degraded: 'bg-warning',
  outage: 'bg-danger',
}

export const SURFACE: Record<ServiceState, string> = {
  operational: 'border-success bg-success-subtle',
  degraded: 'border-warning bg-warning-subtle',
  outage: 'border-danger bg-danger-subtle',
}

/** A decorative dot plus the state in text, so state is never color alone. */
export function StateLabel({ state }: { state: ServiceState }) {
  return (
    <span className="inline-flex items-center gap-2 text-label">
      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', DOT[state])} />
      {STATE_LABEL[state]}
    </span>
  )
}
