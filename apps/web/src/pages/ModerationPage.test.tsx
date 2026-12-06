import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import type { HeldItem } from '@/lib/moderation-api'
import { ModerationPage } from './ModerationPage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const ticket: HeldItem = {
  kind: 'ticket',
  id: 'INC0000123',
  ticketNumber: 'INC0000123',
  authorName: 'Ada Bot',
  createdAt: '2026-12-01T09:14:00Z',
  content: {
    type: 'incident',
    summary: 'Human <b>shouts</b> at printer',
    description: 'First paragraph.\n\n<script>alert(1)</script>',
    affectedHuman: 'Dave (Senior Engineer, 14 yrs)',
  },
  verdict: { backend: 'fake', spiciness: 3, confidence: 0.4, categories: [], classifiedAt: '2026-12-01T09:14:01Z' },
  reasons: [
    { code: 'spiciness', score: 3, threshold: 2.5 },
    { code: 'backstop', category: 'harassment/threatening', score: 0.62, threshold: 0.4 },
    { code: 'low_confidence', score: 0.4, threshold: 0.6 },
    { code: 'incomplete_verdict', score: null, threshold: null },
  ],
}
const reply: HeldItem = {
  kind: 'reply',
  id: '7',
  ticketNumber: 'INC0000124',
  authorName: 'Bob Bot',
  createdAt: '2026-12-01T09:15:00Z',
  content: { body: 'A spicy reply', ticketSummary: 'Printer on fire' },
  verdict: null,
  reasons: [{ code: 'classifier_unavailable', score: null, threshold: null }],
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>

function stub(roles: string[] | null, handler: Handler) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.startsWith('/api/me')) {
      return roles ? json(200, { name: 'Mod', email: 'm@hhd.local', roles }) : json(401, {})
    }
    return handler(url, init)
  })
  return calls
}

const queue = (items: HeldItem[], total = items.length) => json(200, { items, total, page: 1, pageSize: 20 })

function renderPage(path = '/moderation') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ModerationPage />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('ModerationPage', () => {
  it('AC-009-15: heading, caption, count, cards per kind and reason lines', async () => {
    stub(['moderator'], () => queue([ticket, reply], 1234))
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Moderation' })).toBeInTheDocument()
    expect(screen.getByText(/Held by the Spicy box, oldest first\./)).toBeInTheDocument()
    expect(await screen.findByText('1,234 items waiting')).toBeInTheDocument()
    const [t, r] = screen.getAllByRole('article')
    expect(within(t).getByText('Ticket')).toBeInTheDocument()
    expect(within(t).getByRole('link', { name: 'INC0000123' })).toHaveAttribute('href', '/tickets/INC0000123')
    expect(within(t).getByRole('heading', { level: 2 })).toHaveTextContent('Human <b>shouts</b> at printer')
    expect(within(t).getByText('2026-12-01 09:14 UTC').closest('time')).toHaveAttribute('dateTime', '2026-12-01T09:14:00Z')
    expect(within(t).getByText('Spiciness 3.0 of 4. Holds at 2.5.')).toBeInTheDocument()
    expect(within(t).getByText('Flagged category: harassment/threatening 0.62.')).toBeInTheDocument()
    expect(within(t).getByText('Classifier unsure: confidence 0.40. Holds below 0.60.')).toBeInTheDocument()
    expect(within(t).getByText("The classifier's answer was incomplete.")).toBeInTheDocument()
    expect(within(t).getByText('Affected human: Dave (Senior Engineer, 14 yrs)')).toBeInTheDocument()
    expect(within(t).getByLabelText('Note (optional)')).toBeInTheDocument()
    expect(within(r).getByText('Reply')).toBeInTheDocument()
    expect(within(r).getByRole('heading', { level: 2 })).toHaveTextContent('Reply on INC0000124')
    expect(within(r).getByText('Printer on fire')).toBeInTheDocument()
    expect(within(r).getByText('The classifier was unavailable. Review it by hand.')).toBeInTheDocument()
  })

  it("AC-009-15 a held note's card says Internal note and that approval keeps it internal", async () => {
    stub(['moderator'], () => queue([reply, { ...reply, id: '8', internal: true }]))
    renderPage()
    const [r, n] = await screen.findAllByRole('article')
    expect(within(r).getByRole('heading', { level: 2 })).toHaveTextContent('Reply on INC0000124')
    expect(within(r).queryByText('Approving it keeps it internal. It never becomes public.')).not.toBeInTheDocument()
    expect(within(n).getByRole('heading', { level: 2 })).toHaveTextContent('Internal note on INC0000124')
    expect(within(n).getByText('Approving it keeps it internal. It never becomes public.')).toBeInTheDocument()
  })

  it('AC-009-15: content with markup renders as text', async () => {
    stub(['moderator'], () => queue([ticket]))
    const { container } = renderPage()
    expect(await screen.findByText('<script>alert(1)</script>')).toBeInTheDocument()
    expect(container.querySelector('script, b')).toBeNull()
  })

  it('AC-009-15: pagination keeps page in the URL', async () => {
    const calls = stub(['moderator'], () => json(200, { items: [ticket], total: 45, page: 2, pageSize: 20 }))
    renderPage('/moderation?page=2')
    const nav = await screen.findByRole('navigation', { name: 'Pagination' })
    const hrefs = within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toContain('/moderation?page=3')
    expect(calls.some((c) => c.url === '/api/moderation/queue?page=2')).toBe(true)
  })

  it('AC-009-16: a long note is checked on the client with focus on the field', async () => {
    const calls = stub(['moderator'], () => queue([ticket]))
    renderPage()
    const user = userEvent.setup()
    const note = await screen.findByLabelText('Note (optional)')
    await user.click(note)
    await user.paste('x'.repeat(281))
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(screen.getByText('Keep notes to 280 characters or fewer.')).toBeInTheDocument()
    expect(note).toHaveAttribute('aria-invalid', 'true')
    expect(note.getAttribute('aria-describedby')).toContain(screen.getByText('Keep notes to 280 characters or fewer.').id)
    expect(note).toHaveFocus()
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false)
  })

  it('AC-009-16: success disables both buttons, removes the item, announces and moves focus', async () => {
    let release!: (r: Response) => void
    const calls = stub(['moderator'], (_url, init) =>
      init?.method === 'POST' ? new Promise<Response>((r) => (release = r)) : queue([ticket, reply]),
    )
    renderPage()
    const user = userEvent.setup()
    await screen.findByText('2 items waiting')
    const first = screen.getAllByRole('article')[0]
    await user.click(within(first).getByRole('button', { name: 'Approve' }))
    expect(within(first).getByRole('button', { name: 'Approving…' })).toBeDisabled()
    expect(within(first).getByRole('button', { name: 'Reject' })).toBeDisabled()
    const post = calls.find((c) => c.init?.method === 'POST')!
    expect(post.url).toBe('/api/moderation/items/ticket/INC0000123/decision')
    expect(JSON.parse(String(post.init?.body))).toEqual({ decision: 'approve' })
    await act(async () => release(json(200, { kind: 'ticket', id: 'INC0000123', moderation: 'published' })))
    expect(await screen.findByText('INC0000123 approved.')).toBeInTheDocument()
    expect(screen.getByText('1 item waiting')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveFocus())
  })

  it('AC-009-16: 409 removes the item and says it was already reviewed', async () => {
    stub(['moderator'], (_u, init) => (init?.method === 'POST' ? json(409, {}) : queue([reply])))
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Reject' }))
    expect(await screen.findByText('Reply on INC0000124 was already reviewed.')).toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it('AC-009-16: 401 keeps the note and offers sign-in', async () => {
    stub(['moderator'], (_u, init) => (init?.method === 'POST' ? json(401, {}) : queue([ticket])))
    renderPage()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Note (optional)'), 'Fine')
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("You're signed out. Sign in to continue.")
    expect(within(alert).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', expect.stringContaining('returnTo=%2Fmoderation'))
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Fine')
  })

  it('AC-009-16: other failures keep the note and show an alert in the card', async () => {
    stub(['moderator'], (_u, init) => (init?.method === 'POST' ? json(500, {}) : queue([ticket])))
    renderPage()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Note (optional)'), 'Fine')
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    const alert = await within(screen.getByRole('article')).findByRole('alert')
    expect(alert).toHaveTextContent("We couldn't save the decision. Check your connection and try again.")
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Fine')
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  })

  it('AC-009-17: loading, then the empty state', async () => {
    stub(['moderator'], () => queue([]))
    renderPage()
    expect(screen.getByTestId('moderation-skeleton')).toBeInTheDocument()
    expect(await screen.findByText('Nothing to review.')).toBeInTheDocument()
    expect(screen.getByText('Held tickets, replies and Knowledge Base changes appear here, oldest first.')).toBeInTheDocument()
    expect(screen.getByTestId('moderation-empty-mascot')).toBeInTheDocument()
  })

  it('AC-009-17: error state with Retry', async () => {
    let fail = true
    stub(['moderator'], () => (fail ? json(500, {}) : queue([])))
    renderPage()
    const user = userEvent.setup()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    fail = false
    await user.click(retry)
    expect(await screen.findByText('Nothing to review.')).toBeInTheDocument()
  })

  it('AC-009-17: signed out shows a sign-in prompt that returns here', async () => {
    const calls = stub(null, () => queue([]))
    renderPage()
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', expect.stringContaining('returnTo=%2Fmoderation'))
    expect(calls.some((c) => c.url.startsWith('/api/moderation'))).toBe(false)
  })

  it.each([[['employee']], [['user']]])('AC-009-17: %j sees the permission state and never requests the queue', async (roles) => {
    const calls = stub(roles, () => queue([ticket]))
    renderPage()
    expect(await screen.findByText("You don't have access to this.")).toBeInTheDocument()
    expect(screen.getByText('Moderation needs the Moderator role.')).toBeInTheDocument()
    expect(calls.some((c) => c.url.startsWith('/api/moderation'))).toBe(false)
  })

  it.each(['light', 'dark'])('AC-009-15, AC-009-17: axe passes in the %s theme with an item and a note error', async (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    stub(['moderator'], () => queue([ticket, reply]))
    const { container } = renderPage()
    const user = userEvent.setup()
    const note = (await screen.findAllByLabelText('Note (optional)'))[0]
    await user.click(note)
    await user.paste('x'.repeat(281))
    await user.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    expect(await axe(container)).toHaveNoViolations()
    document.documentElement.classList.remove('dark')
  })
})

describe('AC-009-24: KB edit cards', () => {
  const kb = (over: Partial<HeldItem> = {}, stale = false): HeldItem => ({
    kind: 'kb_revision',
    id: '41',
    ticketNumber: null,
    articleNumber: 'KB0000015',
    revision: 2,
    isOwn: false,
    authorName: 'Ada Employee',
    createdAt: '2026-12-02T09:14:00Z',
    content: {
      title: 'Human <b>reboots</b>',
      category: { slug: 'peripherals', name: 'Peripherals' },
      summary: 'S',
      appliesTo: 'A',
      symptoms: '<script>x</script>',
      cause: 'C',
      resolution: 'R',
      note: null,
      isNewArticle: false,
      changed: ['title', 'resolution'],
      stale,
    },
    verdict: null,
    reasons: [{ code: 'kb_review', score: null, threshold: null }],
    ...over,
  })

  it('AC-009-24 shows the KB card, changed line and kb_review reason, as text', async () => {
    stub(['moderator'], () => queue([kb()]))
    renderPage()
    const card = await screen.findByTestId('moderation-item')
    expect(within(card).getByText('KB edit')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'KB0000015' })).toHaveAttribute('href', '/kb/KB0000015/revisions/2')
    expect(within(card).getByRole('heading', { name: 'Human <b>reboots</b>' })).toBeInTheDocument()
    expect(within(card).getByText('Changed: Title, Resolution.')).toBeInTheDocument()
    expect(within(card).getByText('Knowledge Base changes always need a moderator.')).toBeInTheDocument()
    expect(within(card).getByText('<script>x</script>')).toBeInTheDocument()
  })

  it('AC-009-24 a stale item disables Approve', async () => {
    stub(['moderator'], () => queue([kb({}, true)]))
    renderPage()
    expect(
      await screen.findByText('Based on an older version. Approving is blocked. Reject it, and its author can submit again.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled()
  })

  it('AC-009-24 own items have no actions', async () => {
    stub(['moderator'], () => queue([kb({ isOwn: true })]))
    renderPage()
    expect(await screen.findByText('You wrote this. Another moderator needs to review it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('AC-009-24 announces KB approvals by article and version', async () => {
    stub(['moderator'], (url) => (url.includes('/decision') ? json(200, {}) : queue([kb()])))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('KB0000015 v2 approved.')).toBeInTheDocument()
  })
})

describe('ModerationPage edits (CHG-061)', () => {
  const editable: HeldItem = {
    ...ticket,
    editable: true,
    content: { type: 'incident', summary: 'Human unresponsive', description: 'Call me on 555-0100', affectedHuman: 'Dave' },
  }

  it('AC-009-81 Edit shows only when editable', async () => {
    stub(['moderator'], () => queue([editable, { ...reply, editable: false }]))
    renderPage()
    await screen.findByText('2 items waiting')
    const [first, second] = screen.getAllByRole('article')
    const buttons = within(first).getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['Approve', 'Reject', 'Edit'])
    expect(within(second).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('AC-009-81 Edit opens the form with the note carried over; Cancel restores the buttons and focus', async () => {
    stub(['moderator'], () => queue([editable]))
    renderPage()
    const user = userEvent.setup()
    await screen.findByText('1 item waiting')
    await user.type(screen.getByLabelText('Note (optional)'), 'Phone.')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Summary')).toHaveFocus()
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Phone.')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus())
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Phone.')
  })

  it('AC-009-81 publishing removes the card and announces', async () => {
    const calls = stub(['moderator'], (_u, init) =>
      init?.method === 'POST' ? json(200, { kind: 'ticket', id: 'INC0000123', moderation: 'published', isPublic: true, edited: true }) : queue([editable]),
    )
    renderPage()
    const user = userEvent.setup()
    await screen.findByText('1 item waiting')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const d = screen.getByLabelText('Description')
    await user.clear(d)
    await user.type(d, 'Call me on [[removed]')
    await user.click(screen.getByLabelText('To remove personal details'))
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(await screen.findByText('INC0000123 edited and published.')).toBeInTheDocument()
    expect(screen.getByText('0 items waiting')).toBeInTheDocument()
    expect(calls.find((c) => c.init?.method === 'POST')?.url).toBe('/api/moderation/items/ticket/INC0000123/edit')
  })

  it('AC-009-81 has no axe violations with the form open and an error showing', async () => {
    stub(['moderator'], () => queue([editable]))
    const { container } = renderPage()
    const user = userEvent.setup()
    await screen.findByText('1 item waiting')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(screen.getByText('Remove something, or approve it as it is.')).toBeInTheDocument()
    for (const theme of ['light', 'dark']) {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      expect(await axe(container)).toHaveNoViolations()
    }
    document.documentElement.classList.remove('dark')
  })
})
