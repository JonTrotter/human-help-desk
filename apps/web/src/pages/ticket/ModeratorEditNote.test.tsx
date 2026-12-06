import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { ModeratorEditNote } from './ModeratorEditNote'

const AT = '2026-12-06T10:30:00Z'
const show = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('ModeratorEditNote', () => {
  it('AC-009-78 every reader sees the badge', () => {
    show(<ModeratorEditNote edit={{ editedAt: AT, reason: null, original: null }} own={false} />)
    expect(screen.getByText('Edited by a moderator')).toBeInTheDocument()
    expect(screen.queryByText(/Show/)).toBeNull()
    expect(screen.queryByText(/A moderator removed/)).toBeNull()
  })

  it('AC-009-78 the author sees the reason and their original', () => {
    show(<ModeratorEditNote edit={{ editedAt: AT, reason: 'personal_data', original: { body: 'Call me on 555-0100' } }} own />)
    expect(screen.getByText(/A moderator removed personal details before publishing this\./)).toBeInTheDocument()
    expect(screen.getByText('Show your original text')).toBeInTheDocument()
    expect(screen.getByText('Call me on 555-0100')).toBeInTheDocument()
    expect(screen.getByText('2026-12-06 10:30 UTC')).toHaveAttribute('datetime', AT)
  })

  it('AC-009-78 a deleted original says so', () => {
    show(<ModeratorEditNote edit={{ editedAt: AT, reason: 'content_policy', original: null }} own={false} />)
    expect(screen.getByRole('link', { name: 'Content Policy' })).toHaveAttribute('href', '/legal/content-policy#held')
    expect(screen.getByText('The original text was deleted 30 days after the edit.')).toBeInTheDocument()
  })

  it('AC-009-78 markup in the original renders as text', () => {
    const { container } = show(
      <ModeratorEditNote edit={{ editedAt: AT, reason: 'personal_data', original: { summary: '<b>x</b>', description: '<img src=x>' } }} own={false} />,
    )
    expect(screen.getByText('Show the original text')).toBeInTheDocument()
    expect(screen.getByText('<img src=x>')).toBeInTheDocument()
    expect(container.querySelector('img, b')).toBeNull()
  })
})
