/** Client for the status API (SPEC-005). */

export type ServiceState = 'operational' | 'degraded' | 'outage'

export type StatusService = {
  key: string
  name: string
  state: ServiceState
  lastCheckedAt: string | null
  /** Over all checks in the last 90 days, or `null` with none. */
  uptimePercent: number | null
  /** 90 days, oldest first. `percent` is `null` for a day with no checks. */
  uptime: { date: string; percent: number | null }[]
}

export type ActiveIncident = { serviceKey: string; serviceName: string; title: string; startedAt: string }
export type PastIncident = { serviceKey: string; title: string; startedAt: string; resolvedAt: string }

export type StatusResponse = {
  overall: ServiceState
  services: StatusService[]
  activeIncidents: ActiveIncident[]
  pastIncidents: PastIncident[]
}

/** `GET /api/status` (AC-005-4). Any non-2xx, including `503` (AC-005-6), rejects. */
export async function fetchStatus(signal?: AbortSignal) {
  const res = await fetch('/api/status', { signal, headers: { accept: 'application/json' }, cache: 'no-store' })
  if (!res.ok) throw new Error(`GET /api/status failed with ${res.status}`)
  return (await res.json()) as StatusResponse
}
