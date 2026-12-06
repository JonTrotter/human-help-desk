import { afterEach, describe, expect, it, vi } from 'vitest'
import { assignTicket, assigneeText, fetchTicketQueue, QUEUE_ASSIGNEES, QUEUE_PRIORITIES, QUEUE_SORTS, QUEUE_TYPES, ReplyFieldError, sendNote, sendReply, stateLabel, stateSteps, type QueueItem } from '@/lib/tickets-api'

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

  it('AC-006-129 fetchTicketQueue sends type and priority only when set', async () => {
    expect(QUEUE_TYPES.map((t) => [t.value, t.label])).toEqual([
      ['incident', 'Incident'],
      ['request', 'Service Request'],
      ['problem', 'Problem'],
      ['change', 'Change'],
    ])
    expect(QUEUE_PRIORITIES.map((p) => [p.value, p.label])).toEqual([
      ['P1', 'P1 · Critical'],
      ['P2', 'P2 · High'],
      ['P3', 'P3 · Moderate'],
      ['P4', 'P4 · Low'],
    ])
    const page = { tickets: [], total: 0, page: 1, pageSize: 20, counts: { open: 0, resolved: 0, all: 0 } }
    const fetchMock = vi.fn(async () => json(200, page))
    vi.stubGlobal('fetch', fetchMock)
    await fetchTicketQueue({ tab: 'all', page: 1, type: undefined, priority: undefined })
    await fetchTicketQueue({ tab: 'all', page: 1, type: 'change' })
    await fetchTicketQueue({ tab: 'all', page: 1, priority: 'P1' })
    await fetchTicketQueue({ tab: 'open', page: 2, q: 'x', mine: true, sort: 'oldest', type: 'request', priority: 'P4' })
    expect(fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      '/api/tickets?tab=all&page=1',
      '/api/tickets?tab=all&page=1&type=change',
      '/api/tickets?tab=all&page=1&priority=P1',
      '/api/tickets?tab=open&page=2&q=x&mine=true&sort=oldest&type=request&priority=P4',
    ])
  })
})

describe("Won't Do (CHG-052)", () => {
  it('AC-006-124 rejected has its label', () => {
    expect(stateLabel('rejected')).toBe("Won't Do · Lovingly")
  })

  it('AC-006-124 stateSteps still has no stepper for rejected', () => {
    expect(stateSteps('rejected')).toBeNull()
  })
})

describe('stateSteps (CHG-048)', () => {
  const current = (state: string) => stateSteps(state)!.findIndex((s) => s.status === 'current') + 1

  it('AC-006-109 each state maps to its current step', () => {
    expect(current('new')).toBe(1)
    expect(current('triaged')).toBe(2)
    expect(current('in_progress')).toBe(3)
    expect(current('reopened')).toBe(3)
    for (const s of ['waiting_on_human', 'pending_budget', 'root_cause_unknown', 'scheduled']) expect(current(s)).toBe(4)
    expect(current('resolved')).toBe(5)
    expect(current('resolved_disputed')).toBe(5)
    expect(stateSteps('in_progress')!.map((s) => s.status)).toEqual([
      'completed',
      'completed',
      'current',
      'not-started',
      'not-started',
    ])
    expect(stateSteps('resolved')!.map((s) => s.status)).toEqual(['completed', 'completed', 'completed', 'completed', 'current'])
    expect(stateSteps('new')!.map((s) => s.label)).toEqual(['New', 'Triaged', 'In Progress', 'Awaiting Human Feelings', 'Resolved'])
  })

  it('AC-006-109 waiting and resolved steps take the state\'s label', () => {
    const labels = (state: string) => stateSteps(state)!.map((s) => s.label)
    expect(labels('reopened')[2]).toBe('Reopened Anyway')
    expect(labels('waiting_on_human')[3]).toBe('Awaiting Human Feelings')
    expect(labels('pending_budget')[3]).toBe('Pending Budget Cycle')
    expect(labels('root_cause_unknown')[3]).toBe('Root Cause: Unknown')
    expect(labels('scheduled')[3]).toBe('Scheduled · Very Risky')
    expect(labels('resolved_disputed')).toEqual(['New', 'Triaged', 'In Progress', 'Awaiting Human Feelings', 'Resolved (Allegedly)'])
    expect(labels('resolved')[4]).toBe('Resolved')
  })

  it('AC-006-109 rejected and unknown states have no steps', () => {
    for (const s of ['rejected', 'closed', '', '<b>x</b>', 'toString', '__proto__', 'constructor']) expect(stateSteps(s)).toBeNull()
  })

  it('AC-006-109 stateSteps depends on the state alone', () => {
    expect(stateSteps.length).toBe(1)
    expect(stateSteps('triaged')).toEqual(stateSteps('triaged'))
    for (const step of stateSteps('triaged')!) expect(Object.keys(step).sort()).toEqual(['label', 'status'])
  })

  it('AC-006-137 assignTicket posts action and from', async () => {
    const change = { id: 9, action: 'take', actorName: 'Andy', at: '2026-12-06T10:00:00Z' }
    const fetchMock = vi.fn(async () => json(200, { assignee: 'you', assignmentChange: change }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await assignTicket('INC0000001', 'take', null)).toEqual(change)
    await assignTicket('INC0000001', 'release', 9)
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([u, init]) => [u, init.method, init.body])).toEqual([
      ['/api/tickets/INC0000001/assignee', 'POST', '{"action":"take","from":null}'],
      ['/api/tickets/INC0000001/assignee', 'POST', '{"action":"release","from":9}'],
    ])
    expect(assigneeText({ assignee: 'you', assigneeName: 'Andy' })).toBe('You')
    expect(assigneeText({ assignee: 'agent', assigneeName: 'Andy' })).toBe('Andy')
    expect(assigneeText({ assignee: 'agent', assigneeName: null })).toBe('An Agent')
    expect(assigneeText({ assignee: null, assigneeName: null })).toBe('Unassigned')
  })

  it('AC-006-142 assigneeText reads a queue item', () => {
    const base: QueueItem = {
      number: 'INC0000001',
      type: 'incident',
      summary: 's',
      priority: 'P3',
      state: 'new',
      createdAt: '2026-12-01T09:14:05Z',
      affectedHuman: 'Dave (Engineer, 1 yr)',
    }
    expect(assigneeText({ ...base, assignee: 'you', assigneeName: 'Andy' })).toBe('You')
    expect(assigneeText({ ...base, assignee: 'agent', assigneeName: 'Andy' })).toBe('Andy')
    expect(assigneeText({ ...base, assignee: 'agent', assigneeName: null })).toBe('An Agent')
    expect(assigneeText({ ...base, assignee: null, assigneeName: null })).toBe('Unassigned')
    // An older API sends neither field.
    expect(assigneeText(base)).toBe('Unassigned')
  })

  it('AC-006-139 fetchTicketQueue sends assignee only when set', async () => {
    expect(QUEUE_ASSIGNEES.map((a) => [a.value, a.label])).toEqual([
      ['me', 'Assigned to me'],
      ['none', 'Unassigned'],
    ])
    const page = { tickets: [], total: 0, page: 1, pageSize: 20, counts: { open: 0, resolved: 0, all: 0 } }
    const fetchMock = vi.fn(async () => json(200, page))
    vi.stubGlobal('fetch', fetchMock)
    await fetchTicketQueue({ tab: 'all', page: 1 })
    await fetchTicketQueue({ tab: 'all', page: 1, assignee: 'me' })
    await fetchTicketQueue({ tab: 'open', page: 1, type: 'change', assignee: 'none' })
    expect(fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      '/api/tickets?tab=all&page=1',
      '/api/tickets?tab=all&page=1&assignee=me',
      '/api/tickets?tab=open&page=1&type=change&assignee=none',
    ])
  })
})
