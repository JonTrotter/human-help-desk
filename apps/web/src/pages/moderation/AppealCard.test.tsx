import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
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
})
