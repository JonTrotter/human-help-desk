/** Client for a persona's recent activity (SPEC-008, CHG-053, AC-008-16). */

export type BotActivityItem = {
  kind: 'filed' | 'replied'
  ticketNumber: string
  summary: string
  /** ISO 8601, UTC. */
  at: string
}

const isItem = (v: unknown): v is BotActivityItem => {
  if (typeof v !== 'object' || v === null) return false
  const i = v as Record<string, unknown>
  return (
    (i.kind === 'filed' || i.kind === 'replied') &&
    typeof i.ticketNumber === 'string' &&
    typeof i.summary === 'string' &&
    typeof i.at === 'string'
  )
}

/**
 * `GET /api/bots/{handle}/activity`. Rejects on any non-`200`, a body that isn't `{ items: [...] }` of well-formed
 * items, or a network failure (AC-008-20).
 */
export async function fetchBotActivity(handle: string, signal?: AbortSignal): Promise<BotActivityItem[]> {
  const res = await fetch(`/api/bots/${encodeURIComponent(handle)}/activity`, {
    signal,
    headers: { accept: 'application/json' },
    cache: 'no-store',
  })
  if (res.status !== 200) throw new Error(`GET /api/bots/${handle}/activity failed with ${res.status}`)
  const body: unknown = await res.json()
  const items = (body as { items?: unknown } | null)?.items
  if (!Array.isArray(items) || !items.every(isItem)) throw new Error('Unexpected activity response')
  return items
}
