import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReplyFieldError, sendNote, sendReply } from '@/lib/tickets-api'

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
})
