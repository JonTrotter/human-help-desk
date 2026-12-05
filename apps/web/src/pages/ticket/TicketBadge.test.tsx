import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { QueueItem } from '@/lib/tickets-api'
import { StateWithBadge, moderationLabel } from './TicketBadge'

const base: QueueItem = {
  number: 'INC0000001',
  type: 'incident',
  summary: 'Human will not reboot',
  priority: 'P2',
  state: 'new',
  createdAt: '2026-12-01T09:14:00Z',
  affectedHuman: 'Dave (Engineer, 1 yr)',
}

const renderIt = (overrides: Partial<QueueItem>, badge = true) =>
  render(<StateWithBadge item={{ ...base, ...overrides }} badge={badge} />)

describe('TicketBadge (SPEC-004 CHG-040, SPEC-006 CHG-038)', () => {
  it.each([
    ['pending', 'Checking'],
    ['held', 'Pending review'],
    ['rejected', 'Not approved'],
  ] as const)('AC-004-29 AC-006-95 shows Checking, Pending review and Not approved (%s)', (moderation, label) => {
    const { container } = renderIt({ moderation, isPublic: true })
    const badge = screen.getByText(label)
    expect(badge).toHaveClass('rounded-full', 'bg-card', 'text-caption', 'text-foreground')
    // One slot: never both, even if the item claims to be public.
    expect(screen.queryByText('Public')).not.toBeInTheDocument()
    // The badge sits right after the state label.
    expect(container.firstElementChild?.textContent).toBe(`New${label}`)
    expect(moderationLabel({ ...base, moderation })).toBe(label)
  })

  it('AC-004-29 AC-006-95 a public published item shows only Public', () => {
    renderIt({ moderation: 'published', isPublic: true })
    expect(screen.getByText('Public')).toHaveClass('rounded-full', 'bg-accent', 'text-accent-foreground')
    for (const w of ['Checking', 'Pending review', 'Not approved']) expect(screen.queryByText(w)).not.toBeInTheDocument()
  })

  it.each([
    ['missing', undefined],
    ['unknown', 'frozen'],
    ['prototype key', 'toString'],
  ])('AC-004-29 AC-006-95 an unknown or missing moderation shows no moderation badge (%s)', (_name, moderation) => {
    const { container } = renderIt({ moderation: moderation as QueueItem['moderation'], isPublic: false })
    expect(container.textContent).toBe('New')
    expect(moderationLabel({ ...base, moderation: moderation as QueueItem['moderation'] })).toBeNull()
  })

  it('AC-004-29 AC-006-95 badge off shows no badge', () => {
    const { container } = renderIt({ moderation: 'held', isPublic: true }, false)
    expect(container.textContent).toBe('New')
  })
})
