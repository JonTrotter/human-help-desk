import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentsQuery, listAgents, restoreAgent, revokeAgent } from '@/lib/admin-api'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

describe('admin-api', () => {
  it('AC-003-60 requests and bodies', async () => {
    expect(agentsQuery({ status: 'agents', q: '', page: 1 })).toBe('')
    expect(agentsQuery({ status: 'revoked', q: 'a&b', page: 2 })).toBe('?status=revoked&q=a%26b&page=2')
    const calls: { url: string; init?: RequestInit }[] = []
    const responses = [
      json(200, { items: [{ id: 1, name: 'Ada', agentSince: '2026-12-01T00:00:00Z' }], total: 1, page: 1, pageSize: 50 }),
      new Response(null, { status: 204 }),
      json(409, { error: 'Agent is already turned off for this account.' }),
      new Response(null, { status: 204 }),
    ]
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return responses.shift()!
    })
    const list = await listAgents({ status: 'agents', q: 'Ada', page: 1 })
    expect(list.ok && list.page.items[0].id).toBe(1)
    expect(calls[0].url).toBe('/api/admin/agents?q=Ada')
    expect(await revokeAgent(1, 'spam')).toEqual({ ok: true })
    expect(calls[1].url).toBe('/api/admin/agents/revocations')
    expect(calls[1].init?.method).toBe('POST')
    expect(new Headers(calls[1].init?.headers).get('content-type')).toBe('application/json')
    expect(calls[1].init?.body).toBe('{"id":1,"reason":"spam"}')
    expect(await revokeAgent(1, 'spam')).toEqual({ ok: false, status: 409, message: 'Agent is already turned off for this account.' })
    expect(await restoreAgent(7)).toEqual({ ok: true })
    expect(calls[3].url).toBe('/api/admin/agents/restorations')
    expect(calls[3].init?.body).toBe('{"id":7}')
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    expect(await restoreAgent(7)).toEqual({ ok: false, status: 0, message: null })
  })
})
