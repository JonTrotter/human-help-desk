import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import type { AppealItem } from '@/lib/moderation-api'
import { AppealCard } from './AppealCard'

const base: AppealItem = {
  appealId: '1',
  kind: 'ticket',
  id: 'INC0000123',
  ticketNumber: 'INC0000123',
  authorName: 'Ada Bot',
  appealedAt: '2026-12-02T09:00:00Z',
  reason: 'It is <b>satire</b>.',
  content: { type: 'incident', summary: 'Human shouts', description: 'Body.', affectedHuman: 'Dave (Engineer, 1 yr)' },
  verdict: null,
  reasons: [{ code: 'spiciness', score: 3.6, threshold: 2.5 }],
  original: { by: 'classifier', decision: 'reject', moderatorName: null, note: null, decidedAt: '2026-12-01T09:00:00Z' },
  isOwn: false,
  isOwnDecision: false,
}
const renderCard = (item: AppealItem) =>
  render(
    <MemoryRouter>
      <AppealCard item={item} onDone={() => {}} />
    </MemoryRouter>,
  )

describe('AppealCard', () => {
  it('AC-009-52: flag, classifier decision, reason as text, content and buttons; axe in both themes', async () => {
    const { container } = renderCard(base)
    expect(screen.getByText('Appeal')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'INC0000123' })).toHaveAttribute('href', '/tickets/INC0000123')
    expect(screen.getByText(/Rejected by the Spicy box\./)).toBeInTheDocument()
    expect(screen.getByText('It is <b>satire</b>.')).toBeInTheDocument()
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByRole('button', { name: 'Overturn and Publish' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Uphold Decision' })).toBeInTheDocument()
    for (const theme of ['light', 'dark']) {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      expect(await axe(container)).toHaveNoViolations()
    }
    document.documentElement.classList.remove('dark')
  })

  it('AC-009-52: a Moderator take down shows name and note; own decision and own content replace the buttons', () => {
    const original = { by: 'moderator', decision: 'take_down', moderatorName: 'Mod', note: 'Too far.', decidedAt: null } as const
    const { unmount } = renderCard({ ...base, original, isOwnDecision: true })
    expect(screen.getByText('Taken down by Mod.')).toBeInTheDocument()
    expect(screen.getByText('Note: Too far.')).toBeInTheDocument()
    expect(screen.getByText('You made this decision. Another moderator or an admin needs to review the appeal.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    unmount()
    renderCard({ ...base, isOwn: true })
    expect(screen.getByText('You wrote this. Another moderator needs to review it.')).toBeInTheDocument()
  })

  const edited: AppealItem = {
    ...base,
    appealOn: 'edit',
    reason: 'My number was fine to share.',
    content: { type: 'incident', summary: 'Human shouts', description: 'Call me on [removed]', affectedHuman: 'Dave' },
    original: {
      by: 'moderator',
      decision: 'edit_approve',
      moderatorName: 'Mod',
      note: 'Phone number.',
      decidedAt: '2026-12-01T09:00:00Z',
      edit: { reason: 'personal_data', original: { summary: 'Human shouts', description: 'Call me on 555-0100' } },
    },
  }

  it('AC-009-80 an edit card shows both texts and Restore Original and Keep Edit', () => {
    renderCard(edited)
    expect(screen.getByText(/^Edited by Mod\./)).toBeInTheDocument()
    expect(screen.getByText('2026-12-01 09:00 UTC')).toHaveAttribute('datetime', '2026-12-01T09:00:00Z')
    expect(screen.getByText('A moderator removed personal details before publishing this.')).toBeInTheDocument()
    expect(screen.getByText('Note: Phone number.')).toBeInTheDocument()
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings).toEqual(['Original decision', "Author's appeal", 'Edited text', 'Original text'])
    expect(screen.getByText('Call me on [removed]')).toBeInTheDocument()
    expect(screen.getByText('Call me on 555-0100')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Restore Original' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep Edit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Overturn and Publish' })).not.toBeInTheDocument()
  })

  it('AC-009-80 a content policy edit links the policy; a reply shows its body; own decision has no buttons', () => {
    const reply: AppealItem = {
      ...edited,
      kind: 'reply',
      id: '7',
      content: { body: 'You are [removed]', ticketSummary: 'Printer on fire' },
      original: { ...edited.original, note: null, edit: { reason: 'content_policy', original: { body: 'You are <i>awful</i>' } } },
      isOwnDecision: true,
    }
    const { container } = renderCard(reply)
    expect(screen.getByRole('link', { name: 'Content Policy' })).toHaveAttribute('href', '/legal/content-policy#held')
    expect(screen.getByText('You are [removed]')).toBeInTheDocument()
    expect(screen.getByText('You are <i>awful</i>')).toBeInTheDocument()
    expect(container.querySelector('i')).toBeNull()
    expect(screen.getByText('You made this decision. Another moderator or an admin needs to review the appeal.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('AC-009-80 deciding shows Restoring… and Keeping… and sends overturn or uphold', async () => {
    let release!: (r: Response) => void
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => new Promise<Response>((r) => (release = r)))
    vi.stubGlobal('fetch', fetch)
    const onDone = vi.fn()
    render(
      <MemoryRouter>
        <AppealCard item={edited} onDone={onDone} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Restore Original' }))
    expect(screen.getByRole('button', { name: 'Restoring…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Keep Edit' })).toBeDisabled()
    expect(fetch.mock.calls[0][0]).toBe('/api/moderation/appeals/1/decision')
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ decision: 'overturn' })
    await act(async () => release(new Response('{}', { status: 200 })))
    expect(onDone).toHaveBeenCalledWith({ kind: 'done', decision: 'overturn' })
    await userEvent.click(screen.getByRole('button', { name: 'Keep Edit' }))
    expect(screen.getByRole('button', { name: 'Keeping…' })).toBeDisabled()
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ decision: 'uphold' })
    await act(async () => release(new Response('{}', { status: 200 })))
    expect(onDone).toHaveBeenLastCalledWith({ kind: 'done', decision: 'uphold' })
    vi.unstubAllGlobals()
  })

  it('AC-009-80 has no axe violations', async () => {
    for (const width of [375, 1280]) {
      window.innerWidth = width
      const { container, unmount } = renderCard(edited)
      for (const theme of ['light', 'dark']) {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        expect(await axe(container)).toHaveNoViolations()
      }
      unmount()
    }
    document.documentElement.classList.remove('dark')
  })
})
