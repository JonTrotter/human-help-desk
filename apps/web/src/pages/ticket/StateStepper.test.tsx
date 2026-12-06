import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { axe } from 'vitest-axe'
import { StateStepper } from './StateStepper'

afterEach(() => document.documentElement.classList.remove('dark'))

const list = () => screen.getByRole('list', { name: 'Ticket progress' })
const steps = () => within(list()).getAllByRole('listitem')

describe('StateStepper (CHG-048)', () => {
  it('AC-006-109 renders five steps with completed, current and not started', () => {
    render(<StateStepper state="pending_budget" />)
    expect(steps().map((li) => li.textContent)).toEqual([
      'New, completed',
      'Triaged, completed',
      'In Progress, completed',
      'Pending Budget Cycle, current',
      'Resolved, not started',
    ])
    expect(steps().map((li) => li.getAttribute('data-status'))).toEqual([
      'completed',
      'completed',
      'completed',
      'current',
      'not-started',
    ])
  })

  it('AC-006-109 an unknown state renders nothing', () => {
    for (const state of ['rejected', 'mystery', '<script>x</script>']) {
      const { container, unmount } = render(<StateStepper state={state} />)
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })

  it('AC-006-109 shows no times', () => {
    render(<StateStepper state="waiting_on_human" />)
    expect(list().textContent).not.toMatch(/\d/)
    expect(list().querySelector('time')).toBeNull()
  })

  it('AC-006-110 is an ordered list named Ticket progress', () => {
    render(<StateStepper state="new" />)
    expect(list().tagName).toBe('OL')
    expect(steps()).toHaveLength(5)
  })

  it('AC-006-110 the current step has aria-current and each step its hidden status', () => {
    render(<StateStepper state="triaged" />)
    const [first, second, third] = steps()
    expect(second).toHaveAttribute('aria-current', 'step')
    expect(first).not.toHaveAttribute('aria-current')
    expect(third).not.toHaveAttribute('aria-current')
    expect(within(second).getByText('Triaged')).toHaveClass('text-label', 'text-foreground')
    expect(within(first).getByText('New')).toHaveClass('text-small', 'text-foreground')
    expect(within(third).getByText('In Progress')).toHaveClass('text-small', 'text-muted-foreground')
    expect(within(first).getByText(', completed')).toHaveClass('sr-only')
    expect(within(second).getByText(', current')).toHaveClass('sr-only')
    expect(within(third).getByText(', not started')).toHaveClass('sr-only')
  })

  it('AC-006-110 markers differ by shape and are hidden from assistive tech', () => {
    render(<StateStepper state="in_progress" />)
    const markers = steps().map((li) => li.querySelector('[data-marker]') as HTMLElement)
    for (const m of markers) {
      expect(m).toHaveAttribute('aria-hidden', 'true')
      expect(m).toHaveClass('size-6', 'rounded-full')
    }
    expect(markers[0]).toHaveClass('bg-primary')
    expect(markers[0].querySelector('svg')).not.toBeNull()
    expect(markers[2]).toHaveClass('border-primary')
    expect(markers[2].querySelector('svg')).toBeNull()
    expect(markers[2].querySelector('[data-dot]')).toHaveClass('bg-primary')
    expect(markers[3]).toHaveClass('border-muted-foreground')
    expect(markers[3].querySelector('svg, [data-dot]')).toBeNull()
  })

  it('AC-006-110 is a row from 1024px and a stack below', () => {
    render(<StateStepper state="triaged" />)
    expect(list()).toHaveClass('flex', 'flex-col', 'lg:flex-row')
    const connectors = list().querySelectorAll('[data-connector]')
    expect(connectors).toHaveLength(4)
    expect(connectors[0]).toHaveClass('bg-primary', 'w-0.5', 'lg:h-0.5')
    expect(connectors[1]).toHaveClass('bg-border')
    expect(connectors[3]).toHaveClass('bg-border')
    for (const c of connectors) expect(c).toHaveAttribute('aria-hidden', 'true')
  })

  it('AC-006-110 nothing in it is focusable', () => {
    render(<StateStepper state="scheduled" />)
    expect(list().querySelectorAll('a, button, input, [tabindex]')).toHaveLength(0)
  })

  it('AC-006-110 has no axe violations', async () => {
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      const { container, unmount } = render(<StateStepper state="waiting_on_human" />)
      expect((await axe(container)).violations).toEqual([])
      unmount()
    }
  })
})
