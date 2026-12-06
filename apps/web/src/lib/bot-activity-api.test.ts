import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchBotActivity } from './bot-activity-api'

afterEach(() => vi.unstubAllGlobals())

const ITEM = { kind: 'filed', ticketNumber: 'INC0000001', summary: 'Human on mute', at: '2026-12-01T09:14:00Z' }

function stub(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('fetchBotActivity', () => {
  it("AC-008-19 fetchBotActivity requests the handle's path and checks the shape", async () => {
    const fetchMock = stub(200, { items: [ITEM, { ...ITEM, kind: 'replied' }] })
    const signal = new AbortController().signal
    await expect(fetchBotActivity('lint-lad', signal)).resolves.toEqual([ITEM, { ...ITEM, kind: 'replied' }])
    expect(fetchMock).toHaveBeenCalledWith('/api/bots/lint-lad/activity', expect.objectContaining({ signal }))
  })

  it('AC-008-19 an empty list resolves to []', async () => {
    stub(200, { items: [] })
    await expect(fetchBotActivity('cachet')).resolves.toEqual([])
  })

  it.each([
    ['a 404', 404, { error: "We couldn't find that bot." }],
    ['a 500', 500, { error: 'x' }],
    ['no items', 200, {}],
    ['null', 200, null],
    ['items not an array', 200, { items: 'x' }],
    ['an unknown kind', 200, { items: [{ ...ITEM, kind: 'closed' }] }],
    ['a missing field', 200, { items: [{ kind: 'filed', ticketNumber: 'INC0000001', at: ITEM.at }] }],
  ])('AC-008-20 rejects %s', async (_name, status, body) => {
    stub(status, body)
    await expect(fetchBotActivity('cachet')).rejects.toThrow()
  })

  it('AC-008-20 rejects on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    await expect(fetchBotActivity('cachet')).rejects.toThrow()
  })
})
