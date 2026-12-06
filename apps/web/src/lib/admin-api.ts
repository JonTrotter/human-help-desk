/** Client for Agent access (SPEC-003, CHG-047). Accounts are named by an opaque `id`; no subject or email. */

export type AgentStatus = 'agents' | 'revoked'

/** `postsAs` is the newest content's author name, sent only when it differs from `name` (AC-003-64). */
export type AgentItem = { id: number; name: string | null; postsAs?: string; agentSince: string }
export type RevokedItem = { id: number; name: string | null; postsAs?: string; reason: string; revokedAt: string; revokedBy: string | null }

export type AgentsPage<T> = { items: T[]; total: number; page: number; pageSize: number }

export type ListResult<T> = { ok: true; page: AgentsPage<T> } | { ok: false; status: number; message: string | null }
export type WriteResult = { ok: true } | { ok: false; status: number; message: string | null }

export const PAGE_SIZE = 50

async function errorMessage(res: Response): Promise<string | null> {
  const body: unknown = await res.json().catch(() => null)
  const error = (body as { error?: unknown } | null)?.error
  return typeof error === 'string' && error ? error : null
}

/** The query string for a list (AC-003-57). Defaults stay out of it. */
export function agentsQuery({ status, q, page }: { status: AgentStatus; q: string; page: number }) {
  const params = new URLSearchParams()
  if (status === 'revoked') params.set('status', 'revoked')
  if (q) params.set('q', q)
  if (page > 1) params.set('page', String(page))
  const s = params.toString()
  return s ? `?${s}` : ''
}

/** `GET /api/admin/agents` (AC-003-57). Never throws: a network failure is status `0`. */
export async function listAgents(
  args: { status: 'agents'; q: string; page: number } | { status: 'revoked'; q: string; page: number },
  signal?: AbortSignal,
): Promise<ListResult<AgentItem | RevokedItem>> {
  let res: Response
  try {
    res = await fetch(`/api/admin/agents${agentsQuery(args)}`, { signal, credentials: 'same-origin', headers: { accept: 'application/json' } })
  } catch {
    return { ok: false, status: 0, message: null }
  }
  if (!res.ok) return { ok: false, status: res.status, message: await errorMessage(res) }
  const body = (await res.json().catch(() => null)) as AgentsPage<AgentItem | RevokedItem> | null
  if (!body || !Array.isArray(body.items) || typeof body.total !== 'number') return { ok: false, status: res.status, message: null }
  return { ok: true, page: body }
}

async function post(path: string, body: unknown): Promise<WriteResult> {
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, status: 0, message: null }
  }
  if (res.status === 204) return { ok: true }
  return { ok: false, status: res.status, message: await errorMessage(res) }
}

/** `POST /api/admin/agents/revocations` (AC-003-58). */
export const revokeAgent = (id: number, reason: string) => post('/api/admin/agents/revocations', { id, reason })

/** `POST /api/admin/agents/restorations` (AC-003-59). */
export const restoreAgent = (id: number) => post('/api/admin/agents/restorations', { id })
