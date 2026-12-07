import { render, screen, waitFor, within } from '@testing-library/react'
import { ModerationNote } from '@/pages/TicketPage'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import { CHAT_DRAFT_NOTE } from '@/lib/chat-to-ticket'
import { priorityFor, type Level } from '@/lib/tickets-api'

const ME = { name: 'Ada Bot', email: 'user@hhd.local', roles: ['user'] }
const TICKET = {
  number: 'INC0000042',
  type: 'incident',
  summary: 'Human unresponsive after 3pm',
  description: 'Stares at the monitor.\n\nCoffee has no effect.',
  affectedHuman: { name: 'Dave', role: 'Senior Engineer', tenureYears: 14 },
  impact: 'high',
  urgency: 'medium',
  priority: 'P2',
  state: 'new',
  moderation: 'pending',
  createdAt: '2026-12-01T09:14:05Z',
  authorName: 'Ada Bot',
}

const DELETED = {
  ...TICKET,
  number: 'INC0000043',
  summary: '',
  description: '',
  affectedHuman: { name: '', role: '', tenureYears: 14 },
  moderation: 'rejected',
  contentDeleted: true,
  replies: [
    {
      id: 7,
      body: '',
      authorName: 'Ada Bot',
      authorRole: 'requester',
      createdAt: '2026-12-01T09:20:00Z',
      moderation: 'rejected',
      contentDeleted: true,
    },
  ],
  canReply: false,
}

const PUBLIC = {
  ...TICKET,
  number: 'INC0000044',
  state: 'waiting_on_human',
  moderation: 'published',
  isPublic: true,
  sla: { targetSeconds: 28800, elapsedSeconds: 3600, pausedNote: null },
}

let me: typeof ME | null
let postResponse: { status: number; body: unknown }
let fetchMock: Mock<typeof fetch>

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  me = ME
  postResponse = { status: 201, body: { number: 'INC0000042' } }
  fetchMock = vi.fn<typeof fetch>((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/me') return me ? json(200, me) : json(401, { error: 'x' })
    if (url === '/api/tickets' && init?.method === 'POST') return json(postResponse.status, postResponse.body)
    if (url === '/api/tickets/INC0000042') return json(200, TICKET)
    if (url === '/api/tickets/INC0000043') return json(200, DELETED)
    if (url === '/api/tickets/INC0000044') return json(200, PUBLIC)
    return json(404, { error: 'not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const form = () => screen.findByRole('button', { name: 'Submit Ticket' })

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /^Incident/ }))
  await user.type(screen.getByLabelText('Name'), 'Dave')
  await user.type(screen.getByLabelText('Role'), 'Senior Engineer')
  await user.type(screen.getByLabelText('Tenure (years)'), '14')
  await user.type(screen.getByLabelText('Summary'), 'Human unresponsive after 3pm')
  await user.type(screen.getByLabelText('Description'), 'Stares at the monitor. Coffee has no effect.')
  await user.selectOptions(screen.getByLabelText('Impact'), 'high')
}

describe('Submit a Ticket (/tickets/new)', () => {
  it("AC-006-80 the panel follows Summary and submitting doesn't wait", async () => {
    // The suggestions request never answers: submitting still goes straight through.
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/tickets/suggestions' ? new Promise<Response>(() => {}) : inner(input, init),
    )
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    const panel = screen.getByRole('region', { name: 'Suggested fixes' })
    const summary = screen.getByLabelText('Summary')
    const description = screen.getByLabelText('Description')
    expect(summary.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await fillValid(user)
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/tickets/suggestions')).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    expect(await screen.findByRole('heading', { level: 1, name: TICKET.summary })).toBeInTheDocument()
  })

  it("AC-001-61 the section follows Suggested fixes and is absent signed out or for an account that can't file", async () => {
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/kb/matches'
        ? json(200, { articles: [{ number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'Apply coffee.', views: 1 }] })
        : inner(input, init),
    )
    const matchCalls = () => fetchMock.mock.calls.filter(([u]) => String(u) === '/api/kb/matches')
    const user = userEvent.setup()
    const { unmount } = renderAt('/tickets/new')
    await form()
    expect(screen.queryByRole('region', { name: 'From the Knowledge Base' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    const kb = await screen.findByRole('region', { name: 'From the Knowledge Base' }, { timeout: 3000 })
    const fixes = screen.getByRole('region', { name: 'Suggested fixes' })
    expect(fixes.compareDocumentPosition(kb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(kb.compareDocumentPosition(screen.getByLabelText('Description')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(matchCalls()).toHaveLength(1)
    expect(JSON.parse(matchCalls()[0][1]!.body as string)).toEqual({ text: 'My human will not boot before coffee' })
    unmount()
    for (const who of [null, { name: 'Agent Bot', email: 'agent@hhd.local', roles: ['agent'] }]) {
      fetchMock.mockClear()
      me = who
      const r = renderAt('/tickets/new')
      await screen.findByRole('heading', { level: 1 })
      await new Promise((resolve) => setTimeout(resolve, 700))
      expect(screen.queryByRole('region', { name: 'From the Knowledge Base' })).not.toBeInTheDocument()
      expect(matchCalls()).toHaveLength(0)
      r.unmount()
    }
  })

  it('AC-006-7: shows the form with type cards, affected human, summary, description, impact, urgency and priority', async () => {
    renderAt('/tickets/new')
    await form()
    expect(screen.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeInTheDocument()
    const types = within(screen.getByRole('group', { name: 'Ticket type' })).getAllByRole('radio')
    expect(types.map((r) => (r as HTMLInputElement).value)).toEqual(['incident', 'request', 'problem', 'change'])
    expect(types.every((r) => !(r as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByRole('group', { name: 'Affected human' })).toBeInTheDocument()
    for (const label of ['Name', 'Role', 'Tenure (years)', 'Summary', 'Description', 'Impact', 'Urgency']) {
      expect(screen.getByLabelText(label)).toBeVisible()
    }
    expect(screen.getByTestId('calculated-priority')).toHaveTextContent('P3Moderate')
  })

  it.each([
    ['incident', /^Incident/],
    ['request', /^Service Request/],
    ['problem', /^Problem/],
    ['change', /^Change/],
  ])('AC-006-7 / AC-004-5: type=%s pre-selects that card', async (slug, name) => {
    renderAt(`/tickets/new?type=${slug}`)
    await form()
    expect(screen.getByRole('radio', { name })).toBeChecked()
  })

  it.each([
    ['unknown', '/tickets/new?type=outage'],
    ['differently cased', '/tickets/new?type=Incident'],
    ['padded', '/tickets/new?type=%20problem'],
    ['repeated', '/tickets/new?type=incident&type=incident'],
    ['a display name', '/tickets/new?type=Service%20Request'],
  ])('AC-004-9: type %s pre-selects nothing', async (_label, path) => {
    renderAt(path)
    await form()
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
  })

  it('AC-004-9: never displays the raw type value', async () => {
    const raw = '<b>pwned</b>zz-raw-value'
    const { container } = renderAt(`/tickets/new?type=${encodeURIComponent(raw)}`)
    await form()
    expect(container.innerHTML).not.toContain('zz-raw-value')
    expect(container.querySelector('b')).toBeNull()
  })

  it('AC-006-7: the calculated priority follows impact and urgency live', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    const levels: Level[] = ['high', 'medium', 'low']
    const labels = { P1: 'Critical', P2: 'High', P3: 'Moderate', P4: 'Low' }
    for (const impact of levels) {
      for (const urgency of levels) {
        await user.selectOptions(screen.getByLabelText('Impact'), impact)
        await user.selectOptions(screen.getByLabelText('Urgency'), urgency)
        const p = priorityFor(impact, urgency)
        const output = screen.getByTestId('calculated-priority')
        expect(output).toHaveTextContent(`${p}${labels[p]}`)
        expect(within(output).getByText(p)).toHaveClass('text-mono')
      }
    }
    expect(priorityFor('high', 'high')).toBe('P1')
    expect(priorityFor('low', 'low')).toBe('P4')
  })

  it('AC-006-7: signed out, shows a plain sign-in prompt that returns here', async () => {
    me = null
    renderAt('/tickets/new?type=change')
    const link = await screen.findByRole('link', { name: 'Sign in to continue' })
    expect(link).toHaveAttribute('href', `/api/auth/login?returnTo=${encodeURIComponent('/tickets/new?type=change')}`)
    expect(screen.getByRole('heading', { name: 'Sign in to submit a ticket' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit Ticket' })).not.toBeInTheDocument()
    expect(screen.queryByText(/isn’t open yet/)).not.toBeInTheDocument()
  })

  it('AC-006-8: every field has a visible label, and errors are inline, described and focused', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await user.click(await form())
    const firstRadio = screen.getByRole('radio', { name: /^Incident/ })
    await waitFor(() => expect(firstRadio).toHaveFocus())
    expect(screen.getByRole('group', { name: 'Ticket type' })).toHaveAccessibleDescription(/Choose a ticket type/)
    expect(screen.getByLabelText('Summary')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Summary')).toHaveAccessibleDescription(/Enter a summary of 5 to 120 characters/)
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(/Enter the affected human's name/)
    expect(fetchMock).not.toHaveBeenCalledWith('/api/tickets', expect.anything())

    await user.click(firstRadio)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
  })

  it('AC-006-8: a server 400 maps to the same inline message on its field', async () => {
    const user = userEvent.setup()
    postResponse = { status: 400, body: { error: 'Enter a summary of 5 to 120 characters.', field: 'summary' } }
    renderAt('/tickets/new')
    await form()
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    const summary = screen.getByLabelText('Summary')
    await waitFor(() => expect(summary).toHaveFocus())
    expect(summary).toHaveAttribute('aria-invalid', 'true')
    expect(summary).toHaveAccessibleDescription(/Enter a summary of 5 to 120 characters/)
  })

  it('AC-006-9: submitting goes to the new ticket’s page', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    expect(await screen.findByRole('heading', { level: 1, name: TICKET.summary })).toBeInTheDocument()
    const [, init] = fetchMock.mock.calls.find(([u, i]) => u === '/api/tickets' && i?.method === 'POST')!
    expect(JSON.parse(String(init?.body))).toEqual({
      type: 'incident',
      affectedHuman: { name: 'Dave', role: 'Senior Engineer', tenureYears: 14 },
      summary: 'Human unresponsive after 3pm',
      description: 'Stares at the monitor. Coffee has no effect.',
      impact: 'high',
      urgency: 'medium',
    })
  })

  it('AC-006-7: marks Submit a Ticket as the current nav item', async () => {
    renderAt('/tickets/new?type=incident')
    await form()
    const current = screen.getAllByRole('link', { name: 'Submit a Ticket' })
    expect(current.some((l) => l.getAttribute('aria-current') === 'page')).toBe(true)
  })

  it('AC-006-8: has no axe violations, signed in with errors shown and signed out', async () => {
    const user = userEvent.setup()
    const { container, unmount } = renderAt('/tickets/new?type=change')
    await user.click(await form())
    expect((await axe(container)).violations).toEqual([])
    unmount()
    me = null
    const out = renderAt('/tickets/new')
    await screen.findByRole('link', { name: 'Sign in to continue' })
    expect((await axe(out.container)).violations).toEqual([])
  })
})

describe('Submit a Ticket from a chat (CHG-041)', () => {
  const DRAFT = { summary: 'My human reboots the router hourly', description: 'My human reboots the router hourly\n\nIt started on Monday.' }

  /** Shows where the router is and offers a second "Turn into a ticket" while already on the page. */
  function Probe() {
    const loc = useLocation()
    const navigate = useNavigate()
    return (
      <>
        <output data-testid="where">{JSON.stringify({ path: loc.pathname, search: loc.search, state: loc.state })}</output>
        <button
          type="button"
          onClick={() => navigate('/tickets/new', { state: { chatDraft: { summary: 'Second chat', description: 'Second chat text' } } })}
        >
          Again
        </button>
      </>
    )
  }
  const where = () => JSON.parse(screen.getByTestId('where').textContent ?? '{}') as { path: string; search: string; state: unknown }

  function renderWithState(state: unknown, search = '') {
    return render(
      <MemoryRouter initialEntries={['/kb', { pathname: '/tickets/new', search, state }]} initialIndex={1}>
        <AppRoutes />
        <Probe />
      </MemoryRouter>,
    )
  }

  it('AC-010-47 a chat draft fills Summary and Description, shows the note and focuses the first empty field', async () => {
    renderWithState({ chatDraft: DRAFT })
    await form()
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveValue(DRAFT.summary))
    expect(screen.getByLabelText('Description')).toHaveValue(DRAFT.description)
    const note = screen.getByText(CHAT_DRAFT_NOTE)
    expect(note).toHaveAttribute('role', 'status')
    expect(note.compareDocumentPosition(screen.getByRole('group', { name: 'Ticket type' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Type is never chosen from a chat, so the first type card is the first empty field.
    await waitFor(() => expect(screen.getAllByRole('radio')[0]).toHaveFocus())
    expect(screen.getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true)
    // AC-006-7: nothing is filed until the bot submits.
    expect(fetchMock.mock.calls.some(([u, init]) => String(u) === '/api/tickets' && init?.method === 'POST')).toBe(false)
  })

  it('AC-010-47 already on the page, only Summary and Description are replaced', async () => {
    const user = userEvent.setup()
    renderWithState(undefined, '?type=change')
    await form()
    expect(screen.queryByText(CHAT_DRAFT_NOTE)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'Dave')
    await user.type(screen.getByLabelText('Role'), 'CTO')
    await user.type(screen.getByLabelText('Tenure (years)'), '3')
    await user.type(screen.getByLabelText('Summary'), 'Typed by hand')
    await user.type(screen.getByLabelText('Description'), 'Half a description')
    await user.selectOptions(screen.getByLabelText('Impact'), 'high')
    await user.click(screen.getByRole('button', { name: 'Again' }))
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveValue('Second chat'))
    expect(screen.getByLabelText('Description')).toHaveValue('Second chat text')
    expect(screen.getByRole('radio', { name: /^Change/ })).toBeChecked()
    expect(screen.getByLabelText('Name')).toHaveValue('Dave')
    expect(screen.getByLabelText('Impact')).toHaveValue('high')
    expect(screen.getByText(CHAT_DRAFT_NOTE)).toBeInTheDocument()
    // No field is empty, so focus goes to Summary.
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveFocus())
  })

  it('AC-010-47 the draft is cleared from history after use', async () => {
    renderWithState({ chatDraft: DRAFT }, '?type=incident')
    await form()
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveValue(DRAFT.summary))
    await waitFor(() => expect(where()).toEqual({ path: '/tickets/new', search: '?type=incident', state: null }))
    // The draft was read once; the type from the query string is still pre-selected (AC-004-9).
    expect(screen.getByRole('radio', { name: /^Incident/ })).toBeChecked()
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
  })

  it('AC-010-47 a malformed or oversized state is ignored or cut', async () => {
    for (const bad of [{ chatDraft: 'text' }, { chatDraft: { summary: 1, description: 'x' } }, { chatDraft: { summary: 'x' } }, 'chatDraft']) {
      const view = renderWithState(bad)
      await form()
      expect(screen.getByLabelText('Summary')).toHaveValue('')
      expect(screen.getByLabelText('Description')).toHaveValue('')
      expect(screen.queryByText(CHAT_DRAFT_NOTE)).not.toBeInTheDocument()
      view.unmount()
    }
    renderWithState({ chatDraft: { summary: `line one\nline two ${'w'.repeat(200)}`, description: 'd'.repeat(5000) } })
    await form()
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveValue('line one line two…'))
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toHaveLength(4000)
    await waitFor(() => expect(where().state).toBeNull())
  })

  it('AC-010-47 signed out or unable to file, the draft is ignored', async () => {
    me = null
    let view = renderWithState({ chatDraft: DRAFT })
    await screen.findByRole('link', { name: 'Sign in to continue' })
    expect(screen.queryByText(CHAT_DRAFT_NOTE)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(DRAFT.summary)).not.toBeInTheDocument()
    view.unmount()
    me = { ...ME, roles: ['moderator'] }
    view = renderWithState({ chatDraft: DRAFT })
    await screen.findByText("Your account can't submit tickets. Only User and Employee accounts can.")
    expect(screen.queryByText(CHAT_DRAFT_NOTE)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(DRAFT.summary)).not.toBeInTheDocument()
  })

  it('AC-010-47 signed out or unable to file, the draft is still cleared from history', async () => {
    me = null
    let view = renderWithState({ chatDraft: DRAFT }, '?type=incident')
    // While sign-in status loads, the state is left for an account that can file.
    expect(where().state).toEqual({ chatDraft: DRAFT })
    await screen.findByRole('link', { name: 'Sign in to continue' })
    await waitFor(() => expect(where()).toEqual({ path: '/tickets/new', search: '?type=incident', state: null }))
    view.unmount()
    me = { ...ME, roles: ['moderator'] }
    view = renderWithState({ chatDraft: DRAFT })
    await screen.findByText("Your account can't submit tickets. Only User and Employee accounts can.")
    await waitFor(() => expect(where()).toEqual({ path: '/tickets/new', search: '', state: null }))
    expect(screen.queryByText(CHAT_DRAFT_NOTE)).not.toBeInTheDocument()
    view.unmount()
    // Without a draft, nothing is replaced.
    renderWithState({ other: 1 })
    await screen.findByText("Your account can't submit tickets. Only User and Employee accounts can.")
    expect(where().state).toEqual({ other: 1 })
  })

  it.each([true, false])('AC-010-47 has no axe violations with the note, in both themes (desktop %s)', async (desktop) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: desktop && query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { container } = renderWithState({ chatDraft: DRAFT })
    await screen.findByText(CHAT_DRAFT_NOTE)
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Detail (/tickets/:number)', () => {
  it('AC-006-9: shows breadcrumb, number, summary, badges, description, details and the moderation note', async () => {
    renderAt('/tickets/INC0000042')
    expect(await screen.findByRole('heading', { level: 1, name: TICKET.summary })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('INC0000042')).toBeInTheDocument()
    expect(screen.getByTestId('ticket-number')).toHaveTextContent('INC0000042')
    expect(screen.getByTestId('ticket-number')).toHaveClass('text-mono')
    expect(screen.getByTestId('ticket-type-badge')).toHaveTextContent('Incident')
    expect(screen.getByTestId('ticket-priority-badge')).toHaveTextContent('P2 High')
    expect(screen.getByTestId('ticket-state-badge')).toHaveTextContent('New')
    expect(screen.getByTestId('ticket-description')).toHaveTextContent('Stares at the monitor.Coffee has no effect.')
    const details = screen.getByTestId('ticket-details')
    expect(details).toHaveTextContent('Dave (Senior Engineer, 14 yrs)')
    expect(details).toHaveTextContent('2026-12-01 09:14 UTC')
    expect(details).toHaveTextContent('Incident')
    expect(details).toHaveTextContent('P2 High')
    expect(screen.getByRole('note')).toHaveTextContent('Checking this ticket')
    expect(screen.getByRole('note')).toHaveTextContent('Only its author and moderators can see it until the check finishes.')
  })

  it.each(['/tickets/INC9999999', '/tickets/not-a-number', '/tickets/inc0000042'])(
    'AC-006-6: %s shows not found',
    async (path) => {
      renderAt(path)
      expect(await screen.findByRole('heading', { level: 1, name: 'Ticket not found' })).toBeInTheDocument()
    },
  )

  it('AC-006-9: has no axe violations', async () => {
    const { container } = renderAt('/tickets/INC0000042')
    await screen.findByRole('heading', { level: 1, name: TICKET.summary })
    expect((await axe(container)).violations).toEqual([])
  })
})

describe('Ticket Detail with deleted text (CHG-026)', () => {
  it('AC-009-38: shows the deleted heading, the note, no description and a deleted affected human', async () => {
    renderAt('/tickets/INC0000043')
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Ticket text deleted' })
    expect(h1).toHaveClass('text-muted-foreground')
    const note = screen.getAllByRole('note')[0]
    expect(note).toHaveTextContent('Not approved')
    expect(note).toHaveTextContent(
      "This ticket wasn't approved in review, and its text was deleted 30 days later. Only its author and moderators can see this record.",
    )
    expect(screen.queryByTestId('ticket-description')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Description' })).not.toBeInTheDocument()
    expect(screen.getByTestId('ticket-details')).toHaveTextContent('Affected humanDeleted')
    expect(screen.getByText("This reply wasn't approved, and its text was deleted 30 days later.")).toBeInTheDocument()
  })

  it('AC-009-39: has no axe violations with a deleted ticket and reply, in both themes', async () => {
    const { container } = renderAt('/tickets/INC0000043')
    await screen.findByRole('heading', { level: 1, name: 'Ticket text deleted' })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

describe('State stepper on Ticket Detail (CHG-048)', () => {
  const progress = () => screen.getByRole('list', { name: 'Ticket progress' })
  const current = () => progress().querySelector('[aria-current="step"]')

  it('AC-006-109 the stepper shows signed out', async () => {
    me = null
    renderAt('/tickets/INC0000044')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    expect(current()).toHaveTextContent('Awaiting Human Feelings, current')
    expect(screen.getByTestId('ticket-state-badge')).toHaveTextContent('Awaiting Human Feelings')
  })

  it('AC-006-109 the stepper shows on a ticket with deleted text', async () => {
    renderAt('/tickets/INC0000043')
    await screen.findByRole('heading', { level: 1, name: 'Ticket text deleted' })
    expect(current()).toHaveTextContent('New, current')
  })

  it('AC-006-109 a rejected state shows the badge and no stepper', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/me') return json(200, ME)
      if (url === '/api/tickets/INC0000042') return json(200, { ...TICKET, state: 'rejected' })
      return json(404, { error: 'not found' })
    })
    renderAt('/tickets/INC0000042')
    await screen.findByRole('heading', { level: 1, name: TICKET.summary })
    expect(screen.getByTestId('ticket-state-badge')).toHaveTextContent("Won't Do · Lovingly")
    expect(screen.queryByRole('list', { name: 'Ticket progress' })).not.toBeInTheDocument()
  })

  it('AC-006-110 the stepper sits after the moderation note and before the SLA meter', async () => {
    me = null
    renderAt('/tickets/INC0000044')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    const badges = screen.getByTestId('ticket-state-badge')
    const caption = screen.getByText('Public. Anyone can see this ticket.')
    const meter = screen.getByRole('region', { name: 'Time to resolution' })
    const description = screen.getByTestId('ticket-description')
    expect(follows(badges, caption)).toBe(true)
    expect(follows(caption, progress())).toBe(true)
    expect(follows(progress(), meter)).toBe(true)
    expect(follows(progress(), description)).toBe(true)
  })

  it('AC-006-120 the actions sit after the moderation note and before the stepper', async () => {
    me = null
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/tickets/INC0000044'
        ? Promise.resolve(new Response(JSON.stringify({ ...PUBLIC, stateActor: 'requester', stateTargets: ['resolved'] }), { status: 200 }))
        : inner(input, init),
    )
    renderAt('/tickets/INC0000044')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    const caption = screen.getByText('Public. Anyone can see this ticket.')
    const group = screen.getByRole('group', { name: 'State actions' })
    expect(follows(caption, group)).toBe(true)
    expect(follows(group, progress())).toBe(true)
    expect(within(group).getByRole('button', { name: 'Mark Resolved' })).toBeInTheDocument()
  })

  it('AC-006-110 has no axe violations on Ticket Detail with the stepper, in both themes', async () => {
    me = null
    const { container } = renderAt('/tickets/INC0000044')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
  })
})

describe('ModerationNote', () => {
  it.each([
    ['pending', 'Checking this ticket', 'This usually takes a few seconds.'],
    ['held', 'Pending review', 'A moderator will review this ticket.'],
    ['rejected', 'Not approved', "This ticket wasn't approved in review."],
  ] as const)('AC-009-18: %s shows its note', (moderation, title, body) => {
    render(<ModerationNote moderation={moderation} />)
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent(title)
    expect(note).toHaveTextContent(body)
    expect(note).not.toHaveTextContent('Denied')
  })

  it('AC-009-18: published shows the caption and no note', () => {
    render(<ModerationNote moderation="published" />)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByText('Visible to its author and help desk staff.')).toBeInTheDocument()
  })

  it('AC-011-11: the form shows the Content Policy line, inside main, directly before Submit Ticket', async () => {
    renderAt('/tickets/new')
    const submit = await form()
    const main = screen.getByRole('main')
    const line = within(main).getByText(/^Tickets are checked against the/)
    expect(line).toHaveTextContent('Tickets are checked against the Content Policy before anyone else sees them.')
    expect(line).toHaveClass('text-small', 'text-muted-foreground')
    expect(within(line).getByRole('link', { name: 'Content Policy' })).toHaveAttribute('href', '/legal/content-policy')
    expect(line.nextElementSibling).toContainElement(submit)
    expect(line).not.toHaveAttribute('id')
  })

  it('AC-011-11: the Content Policy line is absent on the sign-in prompt and the permission state', async () => {
    me = null
    const { unmount } = renderAt('/tickets/new')
    await screen.findByRole('link', { name: 'Sign in to continue' })
    expect(within(screen.getByRole('main')).queryByText(/Tickets are checked against/)).not.toBeInTheDocument()
    unmount()
    me = { name: 'Agent Bot', email: 'agent@hhd.local', roles: ['agent'] }
    renderAt('/tickets/new')
    await screen.findByText(/Your account can't submit tickets/)
    expect(within(screen.getByRole('main')).queryByText(/Tickets are checked against/)).not.toBeInTheDocument()
  })
})

describe('This fixed it on Submit a Ticket (CHG-045)', () => {
  const COFFEE_MATCH = {
    number: 'KB0000001',
    title: 'Human will not boot before coffee',
    category: 'power-and-caffeine',
    summary: 'Apply coffee.',
    views: 1,
  }
  let match: typeof COFFEE_MATCH

  beforeEach(() => {
    localStorage.clear()
    match = COFFEE_MATCH
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/kb/matches') return json(200, { articles: [match] })
      if (url === `/api/kb/articles/${match.number}/feedback`) return Promise.resolve(new Response(null, { status: 204 }))
      return inner(input, init)
    })
  })

  afterEach(() => localStorage.clear())

  const calls = (path: string) => fetchMock.mock.calls.filter(([u]) => String(u) === path)
  const fixedIt = () => screen.findByRole('button', { name: /^This fixed it ?: / }, { timeout: 3000 })
  const panelHeading = () => screen.findByRole('heading', { level: 2, name: 'No ticket needed' })
  const COUNTING = 'We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.'

  async function pressAfterFilling(user: ReturnType<typeof userEvent.setup>) {
    renderAt('/tickets/new')
    await form()
    await fillValid(user)
    await user.clear(screen.getByLabelText('Summary'))
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    await user.click(await fixedIt())
    return panelHeading()
  }

  it('AC-001-74 the panel replaces the form and keeps every field', async () => {
    const user = userEvent.setup()
    await pressAfterFilling(user)
    expect(screen.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit Ticket' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /^Incident/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Summary')).not.toBeVisible()
    expect(screen.queryByRole('region', { name: 'From the Knowledge Base' })).not.toBeInTheDocument()
    expect(screen.getByText(`Glad “${COFFEE_MATCH.title}” fixed it. Nothing was filed.`)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
    const read = screen.getByRole('link', { name: 'Read the article' })
    expect(read).toHaveAttribute('href', '/kb/KB0000001')
    expect(read).not.toHaveAttribute('target')
    expect(screen.getByRole('button', { name: 'File a ticket anyway' })).toBeInTheDocument()
    // Nothing was filed, and the vote carried nothing from the draft.
    expect(calls('/api/tickets').filter(([, i]) => i?.method === 'POST')).toHaveLength(0)
    const votes = calls('/api/kb/articles/KB0000001/feedback')
    expect(votes).toHaveLength(1)
    expect(votes[0][1]!.body).toBe('{"helpful":true}')
    // The draft is kept in the page (hidden), not thrown away.
    const hidden = document.querySelector('form')!
    expect(hidden).not.toBeVisible()
    expect((hidden.querySelector('[name="name"]') as HTMLInputElement).value).toBe('Dave')
    expect((hidden.querySelector('[name="description"]') as HTMLTextAreaElement).value).toBe('Stares at the monitor. Coffee has no effect.')
  })

  it('AC-001-74 the heading is focused', async () => {
    const user = userEvent.setup()
    const heading = await pressAfterFilling(user)
    expect(heading).toHaveAttribute('tabindex', '-1')
    await waitFor(() => expect(heading).toHaveFocus())
  })

  it('AC-001-74 the counting line shows only when this press voted', async () => {
    const user = userEvent.setup()
    const r = renderAt('/tickets/new')
    await form()
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    await user.click(await fixedIt())
    await panelHeading()
    expect(screen.getByText(COUNTING)).toBeInTheDocument()
    r.unmount()
    // This device has answered now: a second press sends nothing and says nothing about counting.
    renderAt('/tickets/new')
    await form()
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    await user.click(await fixedIt())
    await panelHeading()
    expect(screen.queryByText(COUNTING)).not.toBeInTheDocument()
    expect(calls('/api/kb/articles/KB0000001/feedback')).toHaveLength(1)
  })

  it('AC-001-74 File a ticket anyway restores the form and focuses Summary', async () => {
    const user = userEvent.setup()
    await pressAfterFilling(user)
    const matchCalls = calls('/api/kb/matches').length
    await user.click(screen.getByRole('button', { name: 'File a ticket anyway' }))
    expect(screen.queryByRole('heading', { name: 'No ticket needed' })).not.toBeInTheDocument()
    const summary = screen.getByLabelText('Summary')
    await waitFor(() => expect(summary).toHaveFocus())
    expect(summary).toHaveValue('My human will not boot before coffee')
    expect(screen.getByLabelText('Name')).toHaveValue('Dave')
    expect(screen.getByLabelText('Role')).toHaveValue('Senior Engineer')
    expect(screen.getByLabelText('Tenure (years)')).toHaveValue('14')
    expect(screen.getByLabelText('Description')).toHaveValue('Stares at the monitor. Coffee has no effect.')
    expect(screen.getByLabelText('Impact')).toHaveValue('high')
    expect(screen.getByRole('radio', { name: /^Incident/ })).toBeChecked()
    expect(screen.getByRole('region', { name: 'From the Knowledge Base' })).toBeInTheDocument()
    expect(calls('/api/kb/matches')).toHaveLength(matchCalls)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    expect(await screen.findByRole('heading', { level: 1, name: TICKET.summary })).toBeInTheDocument()
  })

  it('AC-001-74 renders the title as text', async () => {
    match = { ...COFFEE_MATCH, title: '<img src=x onerror=alert(1)> Human' }
    const user = userEvent.setup()
    await pressAfterFilling(user)
    expect(screen.getByText('Glad “<img src=x onerror=alert(1)> Human” fixed it. Nothing was filed.')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it.each([true, false])('AC-001-74 has no axe violations (both themes, desktop %s)', async (desktop) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: desktop && query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const user = userEvent.setup()
    const { container } = renderAt('/tickets/new')
    await form()
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    await user.click(await fixedIt())
    await panelHeading()
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Detail with a moderator edit (CHG-061)', () => {
  const EDITED = {
    ...PUBLIC,
    number: 'INC0000045',
    description: 'Call me on [removed]',
    moderatorEdit: {
      editedAt: '2026-12-01T09:20:00Z',
      reason: 'personal_data',
      original: { summary: PUBLIC.summary, description: 'Call me on 555-0100' },
    },
    appeal: { status: 'available', on: 'edit', decidedAt: null },
  }

  it('AC-009-78 the ticket header shows the badge and note', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/me') return json(200, ME)
      if (url === '/api/tickets/INC0000045') return json(200, EDITED)
      return json(404, { error: 'not found' })
    })
    const user = userEvent.setup()
    renderAt('/tickets/INC0000045')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    const caption = screen.getByText('Public. Anyone can see this ticket.')
    const badge = screen.getByTestId('moderator-edit-badge')
    expect(badge).toHaveTextContent('Edited by a moderator')
    expect(caption.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('A moderator removed personal details before publishing this.')).toBeInTheDocument()
    expect(screen.getByText('Call me on [removed]')).toBeInTheDocument()
    await user.click(screen.getByText('Show your original text'))
    expect(screen.getByText('Call me on 555-0100')).toBeVisible()
    // The author's appeal of the edit sits after the note (AC-009-80).
    expect(screen.getByRole('button', { name: 'Appeal This Edit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Appeal This Decision' })).not.toBeInTheDocument()
  })

  it('AC-009-78 other readers see the badge only', async () => {
    const other = { ...EDITED, moderatorEdit: { ...EDITED.moderatorEdit, reason: null, original: null }, appeal: null }
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/me') return json(401, { error: 'x' })
      if (url === '/api/tickets/INC0000045') return json(200, other)
      return json(404, { error: 'not found' })
    })
    renderAt('/tickets/INC0000045')
    await screen.findByRole('heading', { level: 1, name: PUBLIC.summary })
    expect(screen.getByText('Edited by a moderator')).toBeInTheDocument()
    expect(screen.queryByText(/Show .*original text/)).not.toBeInTheDocument()
    expect(screen.queryByText(/A moderator removed/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Appeal/ })).not.toBeInTheDocument()
  })
})

describe('Unsent text warning on Submit a Ticket (CHG-079)', () => {
  /** Dispatches a cancelable `beforeunload` and reports whether the page asked the browser to confirm. */
  const asks = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('AC-006-147 nothing is asked with no text', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new?type=incident')
    await form()
    expect(screen.getByRole('radio', { name: /^Incident/ })).toBeChecked()
    expect(asks()).toBe(false)
    await user.click(screen.getByRole('radio', { name: /^Problem/ }))
    await user.selectOptions(screen.getByLabelText('Impact'), 'high')
    await user.selectOptions(screen.getByLabelText('Urgency'), 'low')
    expect(asks()).toBe(false)
    for (const label of ['Name', 'Role', 'Tenure (years)', 'Summary', 'Description']) {
      await user.type(screen.getByLabelText(label), '   ')
    }
    expect(asks()).toBe(false)
  })

  it('AC-006-147 any text field makes the page ask', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    for (const label of ['Name', 'Role', 'Tenure (years)', 'Summary', 'Description']) {
      const field = screen.getByLabelText(label)
      await user.type(field, '1x')
      expect(asks()).toBe(true)
      await user.clear(field)
      expect(asks()).toBe(false)
    }
  })

  it('AC-006-147 a chat draft makes the page ask', async () => {
    render(
      <MemoryRouter
        initialEntries={['/kb', { pathname: '/tickets/new', state: { chatDraft: { summary: 'My human reboots the router', description: 'Hourly, since Monday.' } } }]}
        initialIndex={1}
      >
        <AppRoutes />
      </MemoryRouter>,
    )
    await form()
    await waitFor(() => expect(screen.getByLabelText('Summary')).toHaveValue('My human reboots the router'))
    expect(asks()).toBe(true)
  })

  it('AC-006-147 it still asks while sending and after a failure', async () => {
    const user = userEvent.setup()
    let fail: (r: Response) => void = () => {}
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/tickets' && init?.method === 'POST'
        ? new Promise<Response>((resolve) => (fail = resolve))
        : inner(input, init),
    )
    renderAt('/tickets/new')
    await form()
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    expect(await screen.findByRole('button', { name: 'Submitting…' })).toBeDisabled()
    expect(asks()).toBe(true)
    fail(new Response(JSON.stringify({ error: 'x' }), { status: 500, headers: { 'content-type': 'application/json' } }))
    expect(await screen.findByRole('heading', { name: "We couldn't submit your ticket" })).toBeInTheDocument()
    expect(asks()).toBe(true)
  })

  it('AC-006-147 No ticket needed stops it and File a ticket anyway brings it back', async () => {
    const MATCH = { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'Apply coffee.', views: 1 }
    localStorage.clear()
    const inner = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/kb/matches') return json(200, { articles: [MATCH] })
      if (url === `/api/kb/articles/${MATCH.number}/feedback`) return Promise.resolve(new Response(null, { status: 204 }))
      return inner(input, init)
    })
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    await user.type(screen.getByLabelText('Summary'), 'My human will not boot before coffee')
    expect(asks()).toBe(true)
    await user.click(await screen.findByRole('button', { name: /^This fixed it ?: / }, { timeout: 3000 }))
    await screen.findByRole('heading', { level: 2, name: 'No ticket needed' })
    expect(asks()).toBe(false)
    await user.click(screen.getByRole('button', { name: 'File a ticket anyway' }))
    expect(screen.getByLabelText('Summary')).toHaveValue('My human will not boot before coffee')
    expect(asks()).toBe(true)
    localStorage.clear()
  })

  it('AC-006-147 nothing is asked without the form', async () => {
    me = null
    const view = renderAt('/tickets/new')
    await screen.findByRole('link', { name: 'Sign in to continue' })
    expect(asks()).toBe(false)
    view.unmount()
    me = { ...ME, roles: ['moderator'] }
    renderAt('/tickets/new')
    await screen.findByText("Your account can't submit tickets. Only User and Employee accounts can.")
    expect(asks()).toBe(false)
  })

  it('AC-006-147 nothing is asked after the ticket is created', async () => {
    const user = userEvent.setup()
    renderAt('/tickets/new')
    await form()
    await fillValid(user)
    expect(asks()).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Submit Ticket' }))
    expect(await screen.findByRole('heading', { level: 1, name: TICKET.summary })).toBeInTheDocument()
    expect(asks()).toBe(false)
  })
})
