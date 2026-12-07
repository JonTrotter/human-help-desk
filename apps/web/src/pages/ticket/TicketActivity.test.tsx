import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { AssignmentChange, Reply, StateChange, TicketEvent } from '@/lib/tickets-api'
import { TicketActivity } from './TicketActivity'

const NUMBER = 'INC0000042'

const reply = (id: number, over: Partial<Reply> = {}): Reply => ({
  id,
  body: `Reply ${id}`,
  authorName: 'Ada Bot',
  authorRole: 'requester',
  createdAt: '2026-12-01T09:14:05Z',
  moderation: 'pending',
  ...over,
})

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

let postResponse: () => Promise<Response>
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  postResponse = () => json(201, reply(99, { body: 'Have you tried a smaller PR?', authorName: 'Agent Bot', authorRole: 'agent' }))
  fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === `/api/tickets/${NUMBER}/replies` && init?.method === 'POST') return postResponse()
    return json(404, { error: 'not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

function renderActivity(replies: Reply[], canReply = true) {
  return render(
    <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
      <TicketActivity number={NUMBER} replies={replies} canReply={canReply} />
    </MemoryRouter>,
  )
}

const field = () => screen.getByRole('textbox', { name: 'Reply' })
const send = () => screen.getByRole('button', { name: /^(Send|Sending…)$/ })
const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')

describe('Ticket Activity', () => {
  it('AC-006-25: shows entries oldest first with name, role, time and paragraphs', () => {
    renderActivity([
      reply(1, { body: 'First line.\n\nSecond paragraph.' }),
      reply(2, { authorName: 'Agent Bot', authorRole: 'agent', createdAt: '2026-12-01T10:30:00Z' }),
    ])
    expect(screen.getByRole('heading', { level: 2, name: 'Activity' })).toBeInTheDocument()
    const entries = screen.getAllByRole('article')
    expect(entries).toHaveLength(2)
    expect(entries[0]).toHaveTextContent('Ada Bot')
    expect(entries[0]).toHaveTextContent('· Requester')
    expect(entries[1]).toHaveTextContent('Agent Bot')
    expect(entries[1]).toHaveTextContent('· Agent')
    const time = within(entries[1]).getByText('2026-12-01 10:30 UTC')
    expect(time.tagName).toBe('TIME')
    expect(time).toHaveAttribute('datetime', '2026-12-01T10:30:00Z')
    expect(time).toHaveClass('text-mono')
    const paras = within(entries[0]).getAllByText(/First line\.|Second paragraph\./)
    expect(paras.map((p) => p.tagName)).toEqual(['P', 'P'])
  })

  it('AC-006-25: shows "No replies yet." with no replies', () => {
    renderActivity([])
    expect(screen.getByText('No replies yet.')).toBeInTheDocument()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('AC-006-25: has no axe violations with replies, in both themes', async () => {
    const { container } = renderActivity([reply(1), reply(2, { authorRole: 'agent' })])
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
  })

  it('AC-009-38: a deleted reply keeps its Not approved badge and shows the deleted line', () => {
    renderActivity([reply(1, { body: '', moderation: 'rejected', contentDeleted: true }), reply(2)])
    const [deleted, live] = screen.getAllByTestId('activity-entry')
    expect(within(deleted).getByTestId('reply-moderation-badge')).toHaveTextContent('Not approved')
    const line = within(deleted).getByText("This reply wasn't approved, and its text was deleted 30 days later.")
    expect(line).toHaveClass('text-muted-foreground')
    expect(live).toHaveTextContent('Reply 2')
  })

  it('AC-009-39: has no axe violations with a deleted reply, in both themes', async () => {
    const { container } = renderActivity([reply(1, { body: '', moderation: 'rejected', contentDeleted: true })])
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })

  it('AC-006-26: shows the form with label, placeholder, caption and one Send button', () => {
    renderActivity([])
    expect(field()).toHaveAttribute('placeholder', 'Write a reply… the human will not read it.')
    expect(screen.getByText('Replies are checked before anyone else can see them.')).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(send()).toHaveTextContent('Send')
    // The form comes after the entries.
    const section = screen.getByRole('region', { name: 'Activity' })
    expect(section.lastElementChild?.tagName).toBe('FORM')
  })

  it('AC-006-26: no form, caption or disabled control when canReply is false', () => {
    renderActivity([reply(1)], false)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/Only the requester/)).toBeNull()
  })

  it('AC-006-27: client validation shows inline errors, tied to the field, with focus', async () => {
    const user = userEvent.setup()
    renderActivity([])
    await user.click(send())
    expect(screen.getByText('Required. Replies cannot be left blank.')).toBeInTheDocument()
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field()).toHaveAccessibleDescription(expect.stringContaining('Required. Replies cannot be left blank.'))
    expect(field()).toHaveFocus()
    await user.type(field(), '   ')
    await user.click(send())
    expect(screen.getByText('Required. Replies cannot be left blank.')).toBeInTheDocument()
    await user.clear(field())
    await user.click(field())
    await user.paste('😀'.repeat(2001))
    await user.click(send())
    expect(screen.getByText('Keep replies to 2,000 characters or fewer.')).toBeInTheDocument()
    expect(field()).toHaveFocus()
    expect(posts()).toHaveLength(0)
  })

  it('AC-006-27: 2,000 astral characters pass the client check', async () => {
    const user = userEvent.setup()
    renderActivity([])
    await user.click(field())
    await user.paste('😀'.repeat(2000))
    await user.click(send())
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(JSON.parse(posts()[0][1].body as string)).toEqual({ body: '😀'.repeat(2000) })
  })

  it('AC-006-27: a server 400 and 409 show inline', async () => {
    const user = userEvent.setup()
    renderActivity([])
    postResponse = () => json(400, { error: 'Required. Replies cannot be left blank.', field: 'body' })
    await user.type(field(), 'hello')
    await user.click(send())
    expect(await screen.findByText('Required. Replies cannot be left blank.')).toBeInTheDocument()
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field()).toHaveFocus()
    const full = 'This ticket has reached 200 replies. Submit a new ticket to continue.'
    postResponse = () => json(409, { error: full })
    await user.click(send())
    expect(await screen.findByText(full)).toBeInTheDocument()
    expect(field()).toHaveAccessibleDescription(expect.stringContaining(full))
    expect(field()).toHaveValue('hello')
  })

  it('AC-006-27: Sending… blocks a second post', async () => {
    const user = userEvent.setup()
    let resolve!: (r: Response) => void
    postResponse = () => new Promise<Response>((r) => (resolve = r))
    renderActivity([])
    await user.type(field(), 'hello')
    await user.click(send())
    expect(send()).toHaveTextContent('Sending…')
    expect(send()).toBeDisabled()
    await user.click(send())
    expect(posts()).toHaveLength(1)
    await act(async () => resolve(new Response(JSON.stringify(reply(7, { body: 'hello' })), { status: 201 })))
    expect(send()).toHaveTextContent('Send')
    expect(send()).toBeEnabled()
  })

  it('AC-006-27: success appends the reply, clears the field, keeps focus and announces it', async () => {
    const user = userEvent.setup()
    renderActivity([reply(1)])
    await user.type(field(), '  Have you tried a smaller PR?  ')
    await user.click(send())
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2))
    const last = screen.getAllByRole('article')[1]
    expect(last).toHaveTextContent('Have you tried a smaller PR?')
    expect(last).toHaveTextContent('Agent')
    expect(field()).toHaveValue('')
    expect(field()).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Reply sent.')
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    const [url, init] = posts()[0]
    expect(url).toBe(`/api/tickets/${NUMBER}/replies`)
    expect(JSON.parse(init.body as string)).toEqual({ body: 'Have you tried a smaller PR?' })
    // Only the one POST: no refetch.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('AC-006-27: 401 keeps the text and links to sign in, back to this ticket', async () => {
    const user = userEvent.setup()
    postResponse = () => json(401, { error: "You're not signed in." })
    renderActivity([])
    await user.type(field(), 'keep me')
    await user.click(send())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("You're signed out. Sign in to send your reply.")
    const link = within(alert).getByRole('link', { name: 'Sign in to continue' })
    expect(link.getAttribute('href')).toContain(encodeURIComponent(`/tickets/${NUMBER}`))
    expect(field()).toHaveValue('keep me')
  })

  it('AC-006-27: other failures keep the text and show an alert', async () => {
    const user = userEvent.setup()
    postResponse = () => Promise.reject(new TypeError('offline'))
    renderActivity([])
    await user.type(field(), 'keep me')
    await user.click(send())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't send your reply. Check your connection and try again.",
    )
    expect(field()).toHaveValue('keep me')
    postResponse = () => json(500, { error: 'x' })
    await user.click(send())
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't send your reply.")
  })

  it('AC-006-27: has no axe violations with an inline error, in both themes', async () => {
    const user = userEvent.setup()
    const { container } = renderActivity([reply(1)])
    await user.click(send())
    expect(screen.getByText('Required. Replies cannot be left blank.')).toBeInTheDocument()
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
  })

  it('AC-006-28: a reply with markup renders as text', () => {
    const evil = '<img src=x onerror=alert(1)> <script>alert(1)</script> https://evil.test'
    const { container } = renderActivity([reply(1, { body: evil, authorName: '<b>Bold Bot</b>' })])
    expect(container.querySelector('img, script, b')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText(evil)).toBeInTheDocument()
    expect(screen.getByText('<b>Bold Bot</b>')).toBeInTheDocument()
  })
})

describe('Ticket Detail with Activity', () => {
  const TICKET = {
    number: NUMBER,
    type: 'incident',
    summary: 'Human unresponsive after 3pm',
    description: 'Stares at the monitor.',
    affectedHuman: { name: 'Dave', role: 'Senior Engineer', tenureYears: 14 },
    impact: 'high',
    urgency: 'medium',
    priority: 'P2',
    state: 'new',
    moderation: 'pending',
    createdAt: '2026-12-01T09:14:05Z',
    authorName: 'Ada Bot',
    replies: [reply(1)],
    canReply: true,
  }

  it('AC-006-25: Activity follows the description and Details, from one request, without polling', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/me') return json(200, { name: 'Ada Bot', email: 'u@hhd.local', roles: ['user'] })
      if (url === `/api/tickets/${NUMBER}`) return json(200, TICKET)
      return json(404, {})
    })
    render(
      <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
        <AppRoutes />
      </MemoryRouter>,
    )
    const activity = await screen.findByRole('region', { name: 'Activity' })
    const details = screen.getByRole('complementary', { name: 'Details' })
    const description = screen.getByTestId('ticket-description')
    expect(description.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(details.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(activity).toHaveClass('xl:col-start-1')
    expect(within(activity).getByRole('article')).toHaveTextContent('Reply 1')
    const ticketCalls = fetchMock.mock.calls.filter(([u]) => String(u).startsWith('/api/tickets'))
    expect(ticketCalls).toHaveLength(1)
  })
})

describe('Reply moderation badges', () => {
  it('AC-009-18: unpublished replies show their label; published ones show none', () => {
    renderActivity([
      reply(1, { moderation: 'published' }),
      reply(2, { moderation: 'pending' }),
      reply(3, { moderation: 'held' }),
      reply(4, { moderation: 'rejected' }),
    ])
    const badges = screen.getAllByTestId('reply-moderation-badge').map((b) => b.textContent)
    expect(badges).toEqual(['Checking', 'Pending review', 'Not approved'])
  })
})

const event = (step: number, over: Partial<TicketEvent> = {}): TicketEvent => ({
  step,
  kind: 'acknowledged',
  at: '2026-12-01T09:14:05Z',
  text: 'Ticket received. The affected human has been sent an email. They have 1,412 unread.',
  ...over,
})

describe('Ticket Activity: scripted events', () => {
  function renderWith(events: TicketEvent[], replies: Reply[], canReply = true) {
    return render(
      <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
        <TicketActivity number={NUMBER} events={events} replies={replies} canReply={canReply} />
      </MemoryRouter>,
    )
  }

  it('AC-006-35: events and replies merged by time, event first on a tie', () => {
    renderWith(
      [
        event(1),
        event(2, { kind: 'state_changed', at: '2026-12-01T09:20:05Z', text: 'State changed: New → Triaged. Rule 14 applied.' }),
        event(3, { kind: 'state_changed', at: '2026-12-01T09:40:05Z', text: 'State changed: Triaged → In Progress.' }),
      ],
      [reply(1, { createdAt: '2026-12-01T09:14:30Z' }), reply(2, { createdAt: '2026-12-01T09:40:05Z' })],
    )
    const entries = screen.getAllByRole('article')
    expect(entries.map((e) => e.dataset.kind)).toEqual(['system', 'reply', 'system', 'system', 'reply'])
    expect(entries[3]).toHaveTextContent('Triaged → In Progress')
    expect(entries[4]).toHaveTextContent('Reply 2')
  })

  it('AC-006-35: a system entry says "Automated" with its time, and no name, role or controls', () => {
    renderWith([event(1)], [], false)
    const entry = screen.getByRole('article')
    expect(entry).toHaveAttribute('data-kind', 'system')
    expect(entry).toHaveTextContent('Ticket received.')
    expect(entry).toHaveTextContent('Automated · 2026-12-01 09:14 UTC')
    const time = within(entry).getByText('2026-12-01 09:14 UTC')
    expect(time.tagName).toBe('TIME')
    expect(time).toHaveAttribute('datetime', '2026-12-01T09:14:05Z')
    expect(time).toHaveClass('text-mono')
    expect(entry.querySelector('[aria-hidden="true"]')).not.toBeNull()
    expect(entry).not.toHaveTextContent(/Requester|Agent|Ada Bot/)
    expect(within(entry).queryByRole('button')).toBeNull()
    expect(within(entry).queryByRole('img')).toBeNull()
    expect(entry.querySelector('.text-small.text-muted-foreground')).toHaveTextContent('Ticket received.')
  })

  it('AC-006-35: "No replies yet." shows after the entries when there are no replies', () => {
    renderWith([event(1)], [])
    const empty = screen.getByText('No replies yet.')
    const entry = screen.getByRole('article')
    expect(entry.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-006-35: event text renders as text', () => {
    renderWith([event(1, { text: '<b>bold</b> <img src=x onerror=alert(1)>' })], [])
    const entry = screen.getByRole('article')
    expect(entry).toHaveTextContent('<b>bold</b> <img src=x onerror=alert(1)>')
    expect(entry.querySelector('b, img')).toBeNull()
  })

  it('AC-006-35: a sent reply goes after the events', async () => {
    renderWith([event(1)], [])
    await userEvent.type(field(), 'Have you tried a smaller PR?')
    await userEvent.click(send())
    await screen.findByText('Have you tried a smaller PR?')
    expect(screen.getAllByRole('article').map((e) => e.dataset.kind)).toEqual(['system', 'reply'])
    expect(screen.queryByText('No replies yet.')).toBeNull()
  })

  it('AC-006-35: has no axe violations with events and replies, in both themes', async () => {
    const { container } = renderWith([event(1)], [reply(1, { createdAt: '2026-12-01T10:00:00Z' })])
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
  })

  it('AC-006-36: the SLA meter comes before the description and Details on Ticket Detail', async () => {
    const ticket = {
      number: NUMBER,
      type: 'incident',
      summary: 'Human unresponsive after 3pm',
      description: 'Stares at the monitor.',
      affectedHuman: { name: 'Dave', role: 'Senior Engineer', tenureYears: 14 },
      impact: 'high',
      urgency: 'medium',
      priority: 'P2',
      state: 'triaged',
      moderation: 'held',
      createdAt: '2026-12-01T09:14:05Z',
      authorName: 'Ada Bot',
      replies: [],
      canReply: true,
      events: [event(1)],
      sla: { targetSeconds: 28800, elapsedSeconds: 600, pausedNote: null },
    }
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/me') return json(200, { name: 'Ada Bot', email: 'u@hhd.local', roles: ['user'] })
      if (url === `/api/tickets/${NUMBER}`) return json(200, ticket)
      return json(404, {})
    })
    render(
      <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
        <AppRoutes />
      </MemoryRouter>,
    )
    const meter = await screen.findByRole('region', { name: 'Time to resolution' })
    const details = screen.getByRole('complementary', { name: 'Details' })
    const description = screen.getByTestId('ticket-description')
    expect(meter.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(meter.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(meter).toHaveClass('xl:col-start-2')
    expect(screen.getByTestId('ticket-state-badge')).toHaveTextContent('Triaged')
    const activity = screen.getByRole('region', { name: 'Activity' })
    expect(within(activity).getByRole('article')).toHaveAttribute('data-kind', 'system')
  })

  describe('internal notes (CHG-044)', () => {
    const note = (id: number, over: Partial<Reply> = {}): Reply =>
      reply(id, { body: `Note ${id}`, authorName: 'Agent Bot', authorRole: 'agent', internal: true, moderation: 'published', ...over })

    function renderNotes(replies: Reply[], { canAddNote = true, moderatorName = null as string | null } = {}) {
      return render(
        <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
          <TicketActivity number={NUMBER} replies={replies} canReply canAddNote={canAddNote} moderatorName={moderatorName} />
        </MemoryRouter>,
      )
    }

    const chooseNote = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('radio', { name: 'Internal note' }))

    it('AC-006-102 a note shows the Internal note badge and dashed border', () => {
      renderNotes([reply(1, { moderation: 'published' }), note(2, { createdAt: '2026-12-01T10:00:00Z' })])
      const [first, second] = screen.getAllByRole('article')
      expect(first).toHaveAttribute('data-kind', 'reply')
      expect(within(first).queryByText('Internal note')).not.toBeInTheDocument()
      expect(second).toHaveAttribute('data-kind', 'note')
      expect(second).toHaveClass('border-dashed')
      const badge = within(second).getByTestId('internal-note-badge')
      expect(badge).toHaveTextContent('Internal note')
      expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    })

    it('AC-006-102 no Make Public on a note', () => {
      renderNotes([note(1), reply(2, { moderation: 'published', authorName: 'Ada Bot' })], { moderatorName: 'Mo Derator' })
      const [n, r] = screen.getAllByRole('article')
      expect(within(n).queryByRole('button', { name: 'Make Public' })).not.toBeInTheDocument()
      expect(within(n).getByRole('button', { name: 'Take Down' })).toBeInTheDocument()
      expect(within(r).getByRole('button', { name: 'Make Public' })).toBeInTheDocument()
    })

    it('AC-006-102 renders note text as text, not markup', () => {
      renderNotes([note(1, { body: '<img src=x onerror=alert(1)><b>bold</b>' })])
      const entry = screen.getByRole('article')
      expect(entry).toHaveTextContent('<img src=x onerror=alert(1)><b>bold</b>')
      expect(entry.querySelector('img')).toBeNull()
      expect(entry.querySelector('b')).toBeNull()
    })

    it('AC-006-103 Send as shows only with canAddNote', () => {
      const { unmount } = renderNotes([])
      const group = screen.getByRole('group', { name: 'Send as' })
      expect(within(group).getByRole('radio', { name: 'Reply' })).toBeChecked()
      expect(within(group).getByRole('radio', { name: 'Internal note' })).not.toBeChecked()
      unmount()
      renderNotes([], { canAddNote: false })
      expect(screen.queryByRole('group', { name: 'Send as' })).not.toBeInTheDocument()
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
      expect(field()).toBeInTheDocument()
    })

    it('AC-006-103 Internal note changes label, placeholder, caption and button and keeps the text', async () => {
      const user = userEvent.setup()
      renderNotes([])
      await user.type(field(), 'Draft text')
      await chooseNote(user)
      const box = screen.getByRole('textbox', { name: 'Internal note' })
      expect(box).toHaveValue('Draft text')
      expect(box).toHaveAttribute('placeholder', "Write a note… the requester won't see it.")
      expect(box).toHaveAccessibleDescription(
        "Agents who didn't file this ticket, Moderators and Admins see internal notes. The requester doesn't, unless they're a Moderator or Admin. Anyone who signs in can choose to be an Agent.",
      )
      expect(screen.getByRole('button', { name: 'Add note' })).toBeInTheDocument()
      await user.click(screen.getByRole('radio', { name: 'Reply' }))
      expect(field()).toHaveValue('Draft text')
      expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
    })

    it('AC-006-103 a note is sent to notes and announced', async () => {
      const user = userEvent.setup()
      let resolve!: (r: Response) => void
      fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === `/api/tickets/${NUMBER}/notes` && init?.method === 'POST')
          return new Promise<Response>((r) => (resolve = r))
        return json(404, {})
      })
      renderNotes([])
      await chooseNote(user)
      const box = screen.getByRole('textbox', { name: 'Internal note' })
      await user.type(box, 'The printer is fine.')
      await user.click(screen.getByRole('button', { name: 'Add note' }))
      expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled()
      expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual({ body: 'The printer is fine.' })
      await act(async () => resolve(await json(201, note(7, { body: 'The printer is fine.', moderation: 'pending' }))))
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Internal note added.'))
      const entry = screen.getByRole('article')
      expect(entry).toHaveTextContent('The printer is fine.')
      expect(within(entry).getByText('Internal note')).toBeInTheDocument()
      expect(box).toHaveValue('')
      expect(box).toHaveFocus()
      expect(screen.getByRole('radio', { name: 'Internal note' })).toBeChecked()
    })

    it('AC-006-103 a 403 shows the API message', async () => {
      const user = userEvent.setup()
      const message = "Your account can't add internal notes to this ticket. Only Agents who didn't file it can."
      fetchMock.mockImplementation(() => json(403, { error: message }))
      renderNotes([])
      await chooseNote(user)
      const box = screen.getByRole('textbox', { name: 'Internal note' })
      await user.type(box, 'x')
      await user.click(screen.getByRole('button', { name: 'Add note' }))
      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(box).toHaveAttribute('aria-invalid', 'true')
      expect(box).toHaveValue('x')
    })

    for (const desktop of [true, false]) {
      it(`AC-006-103 has no axe violations with Internal note chosen, in both themes (desktop ${desktop})`, async () => {
        window.innerWidth = desktop ? 1280 : 375
        const user = userEvent.setup()
        const { container } = renderNotes([note(1), reply(2, { moderation: 'published' })], { moderatorName: 'Mo Derator' })
        await chooseNote(user)
        expect((await axe(container)).violations).toEqual([])
        document.documentElement.classList.add('dark')
        expect((await axe(container)).violations).toEqual([])
      })
    }
  })
})

const change = (id: number, over: Partial<StateChange> = {}): StateChange => ({
  id,
  from: 'new',
  to: 'in_progress',
  actorName: null,
  actorRole: 'agent',
  at: '2026-12-01T09:14:05Z',
  ...over,
})

describe('Ticket Activity: state changes (CHG-050)', () => {
  function renderWith(events: TicketEvent[], changes: StateChange[], replies: Reply[]) {
    return render(
      <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
        <TicketActivity number={NUMBER} events={events} stateChanges={changes} replies={replies} canReply={false} />
      </MemoryRouter>,
    )
  }
  const kinds = () => screen.getAllByTestId('activity-entry').map((e) => e.getAttribute('data-kind'))

  it('AC-006-118 state changes merge by time after events and before replies', () => {
    renderWith(
      [event(1), event(2, { at: '2026-12-01T09:20:00Z', text: 'Later event.' })],
      [change(7), change(8, { at: '2026-12-01T09:30:00Z', from: 'in_progress', to: 'resolved' })],
      [reply(1), reply(2, { createdAt: '2026-12-01T09:25:00Z' })],
    )
    expect(kinds()).toEqual(['system', 'state', 'reply', 'system', 'reply', 'state'])
  })

  it('AC-006-118 an entry shows the labels, name, role and time', () => {
    renderWith([], [change(1, { actorName: 'Andy Agent', to: 'resolved_disputed' })], [])
    const entry = screen.getByTestId('activity-entry')
    expect(entry).toHaveTextContent('State changed: New → Resolved (Allegedly). Andy Agent · Agent · 2026-12-01 09:14 UTC')
    expect(entry.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-01T09:14:05Z')
    expect(entry).not.toHaveTextContent('Automated')
    expect(entry.querySelector('button, img')).toBeNull()
  })

  it('AC-006-124 a change to rejected shows its label', () => {
    renderWith([], [change(1, { actorName: 'Andy Agent', to: 'rejected' })], [])
    expect(screen.getByTestId('activity-entry')).toHaveTextContent(
      "State changed: New → Won't Do · Lovingly. Andy Agent · Agent · 2026-12-01 09:14 UTC",
    )
  })

  it('AC-006-118 no name shows only the role', () => {
    renderWith([], [change(1, { actorRole: 'requester', from: 'resolved', to: 'reopened' })], [])
    expect(screen.getByTestId('activity-entry')).toHaveTextContent('State changed: Resolved → Reopened Anyway. Requester · 2026-12-01 09:14 UTC')
  })

  it('AC-006-118 renders as text', () => {
    renderWith([], [change(1, { actorName: '<b>x</b>', from: '<i>y</i>' })], [])
    const entry = screen.getByTestId('activity-entry')
    expect(entry.querySelector('b, i')).toBeNull()
    expect(entry).toHaveTextContent('<b>x</b>')
  })

  it('AC-006-118 has no axe violations', async () => {
    const { container } = renderWith([event(1)], [change(1, { actorName: 'Andy' }), change(2)], [reply(1)])
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Detail Activity: assignment entries (CHG-056)', () => {
  const assignment = (id: number, over: Partial<AssignmentChange> = {}): AssignmentChange => ({
    id,
    action: 'take',
    actorName: null,
    at: '2026-12-01T09:14:05Z',
    ...over,
  })
  const kinds = () => screen.getAllByTestId('activity-entry').map((e) => e.getAttribute('data-kind'))

  it('AC-006-138 assignment entries show text, name, Agent and time', () => {
    render(
      <MemoryRouter>
        <TicketActivity number={NUMBER} assignmentChanges={[assignment(1, { actorName: 'Andy Agent' }), assignment(2, { action: 'release', at: '2026-12-01T09:20:00Z' })]} replies={[]} canReply={false} />
      </MemoryRouter>,
    )
    const [taken, released] = screen.getAllByTestId('activity-entry')
    expect(taken).toHaveTextContent('Assigned. Andy Agent · Agent · 2026-12-01 09:14 UTC')
    expect(taken.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-01T09:14:05Z')
    expect(taken.querySelector('button, img')).toBeNull()
    expect(released).toHaveTextContent('Unassigned. Agent · 2026-12-01 09:20 UTC')
  })

  it('AC-006-138 order on ties', () => {
    const at = '2026-12-01T09:14:05Z'
    render(
      <MemoryRouter>
        <TicketActivity
          number={NUMBER}
          events={[event(1, { at })]}
          stateChanges={[change(1, { at })]}
          assignmentChanges={[assignment(1, { at }), assignment(2, { at: '2026-12-01T09:00:00Z' })]}
          replies={[reply(1, { createdAt: at })]}
          canReply={false}
        />
      </MemoryRouter>,
    )
    expect(kinds()).toEqual(['assignment', 'system', 'state', 'assignment', 'reply'])
  })

  it('AC-006-138 no name when actorName is null', () => {
    render(
      <MemoryRouter>
        <TicketActivity number={NUMBER} assignmentChanges={[assignment(1)]} replies={[]} canReply={false} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('activity-entry')).toHaveTextContent(/^Assigned\. Agent · 2026-12-01 09:14 UTC$/)
  })
})

describe('Ticket Activity: moderator edits (CHG-061)', () => {
  const edit = { editedAt: '2026-12-01T09:20:00Z', reason: 'content_policy', original: { body: 'You are awful at this' } } as const

  it('AC-009-78 an edited reply shows the badge and note', async () => {
    const { container } = renderActivity([
      reply(1, {
        body: 'You are [removed] at this',
        moderation: 'published',
        moderatorEdit: edit,
        appeal: { status: 'open', on: 'edit', decidedAt: null },
      }),
    ])
    const entry = screen.getByTestId('activity-entry')
    const badge = within(entry).getByTestId('moderator-edit-badge')
    expect(badge.closest('p')).toHaveTextContent('2026-12-01 09:14 UTC')
    const body = within(entry).getByText('You are [removed] at this')
    const note = within(entry).getByTestId('moderator-edit')
    expect(body.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(note).getByRole('link', { name: 'Content Policy' })).toHaveAttribute('href', '/legal/content-policy#held')
    expect(within(note).getByText('Show your original text')).toBeInTheDocument()
    expect(within(note).getByText(/A different moderator will review the edit\./)).toBeInTheDocument()
    for (const theme of ['light', 'dark']) {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      expect(await axe(container)).toHaveNoViolations()
    }
  })

  it('AC-009-78 other readers see only the badge on an edited reply', () => {
    renderActivity([reply(1, { body: 'You are [removed] at this', moderation: 'published', moderatorEdit: { ...edit, reason: null, original: null } })])
    expect(screen.getByTestId('moderator-edit-badge')).toBeInTheDocument()
    expect(screen.queryByTestId('moderator-edit')).not.toBeInTheDocument()
  })
})

describe('Unsent text warning on the reply form (CHG-079)', () => {
  /** Dispatches a cancelable `beforeunload` and reports whether the page asked the browser to confirm. */
  const asks = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }
  const textbox = () => screen.getByRole('textbox')

  it('AC-006-148 nothing is asked with an empty field', async () => {
    const user = userEvent.setup()
    renderActivity([])
    expect(asks()).toBe(false)
    await user.type(field(), '   \n  ')
    expect(asks()).toBe(false)
  })

  it('AC-006-148 a reply or a note makes the page ask', async () => {
    const user = userEvent.setup()
    const { unmount } = renderActivity([])
    await user.type(field(), 'unsent')
    expect(asks()).toBe(true)
    await user.clear(field())
    expect(asks()).toBe(false)
    unmount()
    expect(asks()).toBe(false)
    render(
      <MemoryRouter initialEntries={[`/tickets/${NUMBER}`]}>
        <TicketActivity number={NUMBER} replies={[]} canReply canAddNote />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('radio', { name: 'Internal note' }))
    await user.type(textbox(), 'a note')
    expect(asks()).toBe(true)
    await user.click(screen.getByRole('radio', { name: 'Reply' }))
    expect(textbox()).toHaveValue('a note')
    expect(asks()).toBe(true)
  })

  it('AC-006-148 it still asks while sending and after each failure', async () => {
    const user = userEvent.setup()
    let resolve!: (r: Response) => void
    postResponse = () => new Promise<Response>((r) => (resolve = r))
    renderActivity([])
    await user.type(field(), 'keep me')
    await user.click(send())
    expect(send()).toHaveTextContent('Sending…')
    expect(asks()).toBe(true)
    const invalid = await json(400, { error: 'Keep replies to 2,000 characters or fewer.', field: 'body' })
    await act(async () => resolve(invalid))
    await waitFor(() => expect(field()).toHaveAttribute('aria-invalid', 'true'))
    expect(asks()).toBe(true)
    for (const next of [
      () => json(409, { error: 'This ticket has reached 200 replies. Submit a new ticket to continue.' }),
      () => json(401, { error: "You're not signed in." }),
      () => json(500, { error: 'x' }),
      () => Promise.reject(new TypeError('offline')),
    ]) {
      postResponse = next
      await user.click(send())
      await waitFor(() => expect(send()).toHaveTextContent(/^Send$/))
      expect(field()).toHaveValue('keep me')
      expect(asks()).toBe(true)
    }
  })

  it('AC-006-148 nothing is asked after the reply is sent', async () => {
    const user = userEvent.setup()
    renderActivity([])
    await user.type(field(), 'Have you tried a smaller PR?')
    expect(asks()).toBe(true)
    await user.click(send())
    await waitFor(() => expect(field()).toHaveValue(''))
    expect(asks()).toBe(false)
  })

  it('AC-006-148 no form, nothing is asked, while canReply is false', () => {
    renderActivity([reply(1)], false)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(asks()).toBe(false)
  })
})
