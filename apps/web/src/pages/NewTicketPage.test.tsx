import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

function expectNotOpenYet() {
  expect(screen.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeInTheDocument()
  expect(screen.getByText('Ticket submission isn’t open yet.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Browse the Knowledge Base' })).toHaveAttribute('href', '/kb')
  expect(screen.getByTestId('tickets-new-dry-line')).toHaveTextContent(/\S/)
}

describe('Submit a Ticket placeholder (/tickets/new)', () => {
  it.each([
    ['incident', 'Incident'],
    ['request', 'Service Request'],
    ['problem', 'Problem'],
    ['change', 'Change'],
  ])('AC-004-5: type=%s shows the not-open-yet state and "You picked: %s"', (slug, name) => {
    renderAt(`/tickets/new?type=${slug}`)
    expectNotOpenYet()
    expect(screen.getByText(`You picked: ${name}`)).toBeInTheDocument()
  })

  it('AC-004-5: marks Submit a Ticket as the current nav item', () => {
    renderAt('/tickets/new?type=incident')
    const current = screen.getAllByRole('link', { name: 'Submit a Ticket' })
    expect(current.some((l) => l.getAttribute('aria-current') === 'page')).toBe(true)
  })

  it.each([
    ['missing', '/tickets/new'],
    ['empty', '/tickets/new?type='],
    ['unknown', '/tickets/new?type=outage'],
    ['differently cased', '/tickets/new?type=Incident'],
    ['upper case', '/tickets/new?type=CHANGE'],
    ['padded', '/tickets/new?type=%20problem'],
    ['repeated', '/tickets/new?type=incident&type=incident'],
    ['repeated, mixed', '/tickets/new?type=incident&type=change'],
    ['a display name', '/tickets/new?type=Service%20Request'],
  ])('AC-004-9: type %s shows not-open-yet without "You picked"', (_label, path) => {
    renderAt(path)
    expectNotOpenYet()
    expect(screen.queryByText(/You picked/)).not.toBeInTheDocument()
  })

  it('AC-004-9: never displays the raw type value', () => {
    const raw = '<b>pwned</b>zz-raw-value'
    const { container } = renderAt(`/tickets/new?type=${encodeURIComponent(raw)}`)
    expectNotOpenYet()
    expect(container.textContent).not.toContain('zz-raw-value')
    expect(container.innerHTML).not.toContain('zz-raw-value')
    expect(container.querySelector('b')).toBeNull()
  })

  it('AC-004-5: has no axe violations', async () => {
    const { container } = renderAt('/tickets/new?type=change')
    expect((await axe(container)).violations).toEqual([])
  })
})
