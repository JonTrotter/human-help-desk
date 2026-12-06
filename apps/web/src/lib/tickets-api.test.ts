import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchTicketQueue, QUEUE_SORTS, ReplyFieldError, sendNote, sendReply } from '@/lib/tickets-api'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

const note = { id: 5, body: 'x', authorName: 'A', authorRole: 'agent', internal: true, createdAt: '2026-12-06T00:00:00Z', moderation: 'pending' }

describe('tickets-api', () => {
  it('AC-006-103 sendNote posts to notes', async () => {
    const fetchMock = vi.fn(async () => json(201, note))
    vi.stubGlobal('fetch', fetchMock)
    expect(await sendNote('INC0000001', '  hi  ')).toEqual(note)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/tickets/INC0000001/notes')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ body: 'hi' })
  })

  it('AC-006-103 sendNote turns a 403 into the API message; sendReply still posts to replies', async () => {
    vi.stubGlobal('fetch', async () => json(403, { error: 'No notes for you.' }))
    await expect(sendNote('INC0000001', 'x')).rejects.toEqual(new ReplyFieldError('No notes for you.'))
    const fetchMock = vi.fn(async () => json(201, { ...note, internal: false }))
    vi.stubGlobal('fetch', fetchMock)
    await sendReply('INC0000001', 'x')
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/api/tickets/INC0000001/replies')
  })

  it('AC-006-107 fetchTicketQueue sends sort only when it isn\'t newest', async () => {
    expect(QUEUE_SORTS.map((s) => [s.value, s.label])).toEqual([
      ['newest', 'Newest first'],
      ['oldest', 'Oldest first'],
      ['priority', 'Highest priority'],
    ])
    const page = { tickets: [], total: 0, page: 1, pageSize: 20, counts: { open: 0, resolved: 0, all: 0 } }
    const fetchMock = vi.fn(async () => json(200, page))
    vi.stubGlobal('fetch', fetchMock)
    await fetchTicketQueue({ tab: 'all', page: 1 })
    await fetchTicketQueue({ tab: 'all', page: 1, sort: 'newest' })
    await fetchTicketQueue({ tab: 'all', page: 2, sort: 'oldest' })
    await fetchTicketQueue({ tab: 'open', page: 1, visibility: 'public', sort: 'priority' })
    expect(fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      '/api/tickets?tab=all&page=1',
      '/api/tickets?tab=all&page=1',
      '/api/tickets?tab=all&page=2&sort=oldest',
      '/api/tickets?tab=open&page=1&visibility=public&sort=priority',
    ])
  })
})
