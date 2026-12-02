import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import type { Reply } from '@/lib/tickets-api'
import { ModerationNote } from '../TicketPage'
import { ModerationPanel } from './ModerationPanel'
import { TicketActivity } from './TicketActivity'

let status: number
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  status = 200
  fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: 'x' }), { status })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const panel = (moderation: 'published' | 'held' | 'pending' | 'rejected' = 'published', isPublic = false) =>
  render(
    <MemoryRouter>
      <ModerationPanel number="INC0000123" moderation={moderation} isPublic={isPublic} />
    </MemoryRouter>,
  )

const reply = (over: Partial<Reply> = {}): Reply => ({
  id: 7,
  body: '<b>not bold</b>',
  authorName: null,
  authorRole: 'requester',
  createdAt: '2026-12-01T09:14:00Z',
  moderation: 'published',
  isPublic: true,
  ...over,
})

describe('Ticket Detail: Moderation (SPEC-006, CHG-022)', () => {
  it('AC-006-46: visibility words per state, and which buttons show', () => {
    const cases = [
      ['published', true, 'Public', ['Take Down']],
      ['published', false, 'Staff only', ['Make Public', 'Take Down']],
      ['pending', false, 'Checking', []],
      ['held', false, 'Pending review', []],
      ['rejected', false, 'Not approved', []],
    ] as const
    for (const [m, pub, words, buttons] of cases) {
      const { unmount } = panel(m, pub)
      expect(screen.getByRole('heading', { level: 2, name: 'Moderation' })).toBeInTheDocument()
      expect(screen.getByTestId('visibility')).toHaveTextContent(words)
      expect(screen.queryAllByRole('button').map((b) => b.textContent)).toEqual(buttons)
      unmount()
    }
  })

  it('AC-006-46: Make Public posts make_public, announces, and focuses the H2', async () => {
    panel()
    await userEvent.click(screen.getByRole('button', { name: 'Make Public' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('INC0000123 is public.'))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/moderation/items/ticket/INC0000123/decision')
    expect(JSON.parse(init.body)).toEqual({ decision: 'make_public' })
    expect(screen.getByTestId('visibility')).toHaveTextContent('Public')
    expect(screen.getByRole('heading', { name: 'Moderation' })).toHaveFocus()
  })

  it('AC-006-46: Take Down confirms first; Cancel returns focus; the note is validated before any request', async () => {
    const { container } = panel('published', true)
    await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
    expect(screen.getByText('Take down INC0000123? Only its author and moderators will see it.')).toBeInTheDocument()
    expect(screen.getByText('Only moderators see notes.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Take Down' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
    const note = screen.getByLabelText('Note (optional)')
    await userEvent.click(note)
    await userEvent.paste('x'.repeat(281))
    await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
    expect(screen.getByText('Keep notes to 280 characters or fewer.')).toBeInTheDocument()
    expect(note).toHaveAttribute('aria-invalid', 'true')
    expect(note).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-006-46: Take Down on 200 announces and shows Not approved', async () => {
    panel('published', true)
    await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
    await userEvent.type(screen.getByLabelText('Note (optional)'), 'Real name')
    await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('INC0000123 was taken down.'))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ decision: 'take_down', note: 'Real name' })
    expect(screen.getByTestId('visibility')).toHaveTextContent('Not approved')
  })

  it('AC-006-46: 409 shows Reload, 401 a sign-in link, other errors keep the note', async () => {
    for (const [code, text] of [
      [409, 'This item changed since the page loaded. Reload the page and try again.'],
      [401, "You're signed out."],
      [500, "We couldn't save that. Check your connection and try again."],
    ] as const) {
      status = code
      const { unmount } = panel('published', true)
      await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
      await userEvent.type(screen.getByLabelText('Note (optional)'), 'keep me')
      await userEvent.click(screen.getByRole('button', { name: 'Take Down' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      expect(screen.getByLabelText('Note (optional)')).toHaveValue('keep me')
      if (code === 409) expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
      if (code === 401) expect(screen.getByRole('link', { name: 'Sign in to continue.' })).toBeInTheDocument()
      unmount()
    }
  })

  it('AC-006-46: each reply gets a control for Moderators, never on their own replies or for others', () => {
    const { unmount } = render(
      <MemoryRouter>
        <TicketActivity number="INC0000123" replies={[reply({ isPublic: false, authorName: 'Ada' })]} canReply={false} moderatorName="Mod" />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('moderation-control-reply')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make Public' })).toBeInTheDocument()
    unmount()
    render(
      <MemoryRouter>
        <TicketActivity number="INC0000123" replies={[reply({ authorName: 'Mod' }), reply({ id: 8 })]} canReply={false} moderatorName={null} />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('moderation-control-reply')).not.toBeInTheDocument()
  })

  it('AC-006-45: role-only entries without a name; markup renders as text', () => {
    render(
      <MemoryRouter>
        <TicketActivity number="INC0000123" replies={[reply()]} canReply={false} />
      </MemoryRouter>,
    )
    const entry = screen.getByTestId('activity-entry')
    // The role label stands where the name and its middle dot were.
    expect(entry).toHaveTextContent(/^Requester· 2026-12-01 09:14 UTC/)
    expect(entry).not.toHaveTextContent('Unknown')
    expect(screen.getByText('<b>not bold</b>')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('AC-009-18: "Not public" shows only on a public ticket for a published, non-public reply', () => {
    const r = reply({ isPublic: false, authorName: 'Ada' })
    const { unmount } = render(
      <MemoryRouter>
        <TicketActivity number="INC0000123" replies={[r]} canReply={false} ticketPublic />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('reply-not-public-badge')).toHaveTextContent('Not public')
    unmount()
    render(
      <MemoryRouter>
        <TicketActivity number="INC0000123" replies={[r]} canReply={false} />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('reply-not-public-badge')).not.toBeInTheDocument()
  })

  it('AC-009-18: the published caption says public or staff only', () => {
    const { unmount } = render(<ModerationNote moderation="published" isPublic />)
    expect(screen.getByText('Public. Anyone can see this ticket.')).toBeInTheDocument()
    unmount()
    render(<ModerationNote moderation="published" />)
    expect(screen.getByText('Visible to its author and help desk staff.')).toBeInTheDocument()
  })
})
