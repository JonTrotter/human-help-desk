import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { formatSlaRemaining, slaStatus, type Sla } from '@/lib/tickets-api'
import { SlaMeter } from './SlaMeter'

const H = 3600
const sla = (elapsedSeconds: number, over: Partial<Sla> = {}): Sla => ({
  targetSeconds: 8 * H,
  elapsedSeconds,
  pausedNote: null,
  ...over,
})

const timer = () => screen.getByTestId('sla-timer')
const bar = () => screen.getByRole('progressbar', { name: 'SLA elapsed' })
const caption = () => screen.getByTestId('sla-caption')
const live = () => screen.getByTestId('sla-announcement')

afterEach(() => {
  vi.useRealTimers()
  document.documentElement.classList.remove('dark')
})

describe('SLA helpers', () => {
  it('AC-006-36: formats the time remaining as HH:MM:SS, Nd HH:MM and negative once breached', () => {
    expect(formatSlaRemaining(0)).toBe('00:00:00')
    expect(formatSlaRemaining(6137)).toBe('01:42:17')
    expect(formatSlaRemaining(24 * H - 1)).toBe('23:59:59')
    expect(formatSlaRemaining(24 * H)).toBe('1d 00:00')
    expect(formatSlaRemaining(3 * 24 * H + 2 * H + 59 * 60 + 59)).toBe('3d 02:59')
    expect(formatSlaRemaining(-(3 * H + 14 * 60 + 9))).toBe('-03:14:09')
    expect(formatSlaRemaining(-(26 * H))).toBe('-1d 02:00')
  })

  it('AC-006-36: status thresholds at 50% and 100%, percentage rounded down and capped for the bar', () => {
    expect(slaStatus(0, 100)).toEqual({ percent: 0, value: 0, status: 'on-track', label: 'on track' })
    expect(slaStatus(49.9, 100).status).toBe('on-track')
    expect(slaStatus(50, 100)).toEqual({ percent: 50, value: 50, status: 'at-risk', label: 'breach expected' })
    expect(slaStatus(99.99, 100).percent).toBe(99)
    expect(slaStatus(250, 100)).toEqual({ percent: 250, value: 100, status: 'breached', label: 'breached' })
  })
})

describe('SLA meter', () => {
  it('AC-006-36: heading, timer, progress bar and caption while on track', () => {
    render(<SlaMeter sla={sla(H)} />)
    const heading = screen.getByRole('heading', { level: 2, name: 'Time to resolution' })
    expect(heading).toHaveClass('text-overline')
    expect(timer()).toHaveTextContent('07:00:00')
    expect(timer()).toHaveClass('text-mono-lg', 'text-success')
    expect(timer()).toHaveAttribute('aria-live', 'off')
    expect(bar()).toHaveAttribute('aria-valuemin', '0')
    expect(bar()).toHaveAttribute('aria-valuemax', '100')
    expect(bar()).toHaveAttribute('aria-valuenow', '12')
    expect(caption()).toHaveTextContent('12% elapsed · on track')
  })

  it('AC-006-36: at risk, breached and paused captions and tones', () => {
    const { rerender } = render(<SlaMeter sla={sla(5.8 * H)} />)
    expect(caption()).toHaveTextContent('72% elapsed · breach expected')
    expect(timer()).toHaveClass('text-warning')
    expect(timer()).toHaveTextContent('02:12:00')

    rerender(<SlaMeter key="b" sla={sla(11 * H + 14 * 60 + 9)} />)
    expect(caption()).toHaveTextContent('140% elapsed · breached')
    expect(timer()).toHaveTextContent('-03:14:09')
    expect(timer()).toHaveClass('text-danger')
    expect(bar()).toHaveAttribute('aria-valuenow', '100')

    rerender(<SlaMeter key="c" sla={sla(2.75 * H, { pausedNote: 'SLA paused: affected human is at lunch.' })} />)
    expect(caption()).toHaveTextContent('34% elapsed · SLA paused: affected human is at lunch.')
    expect(caption()).not.toHaveTextContent('on track')
    expect(timer()).toHaveClass('text-muted-foreground')
  })

  it('AC-006-36: has no axe violations in both themes', async () => {
    const { container } = render(<SlaMeter sla={sla(5.8 * H)} />)
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
  })
})

describe('SLA meter countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('AC-006-37: counts down once a second from the snapshot', () => {
    render(<SlaMeter sla={sla(H)} />)
    expect(timer()).toHaveTextContent('07:00:00')
    act(() => vi.advanceTimersByTime(1000))
    expect(timer()).toHaveTextContent('06:59:59')
    act(() => vi.advanceTimersByTime(61_000))
    expect(timer()).toHaveTextContent('06:58:58')
  })

  it('AC-006-37: doesn’t tick while paused', () => {
    render(<SlaMeter sla={sla(H, { pausedNote: 'SLA paused: affected human is heads down.' })} />)
    act(() => vi.advanceTimersByTime(10_000))
    expect(timer()).toHaveTextContent('07:00:00')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('AC-006-37: announces "SLA at risk." and "SLA breached." once each', () => {
    render(<SlaMeter sla={sla(4 * H - 2)} />)
    expect(live()).toHaveAttribute('aria-live', 'polite')
    expect(live()).toBeEmptyDOMElement()
    act(() => vi.advanceTimersByTime(2000))
    expect(live()).toHaveTextContent('SLA at risk.')
    act(() => vi.advanceTimersByTime(5000))
    expect(live()).toHaveTextContent('SLA at risk.')
    act(() => vi.advanceTimersByTime(4 * H * 1000))
    expect(live()).toHaveTextContent('SLA breached.')
    expect(caption()).toHaveTextContent('100% elapsed · breached')
  })

  it('AC-006-37: a meter that loads already at risk announces nothing', () => {
    render(<SlaMeter sla={sla(5 * H)} />)
    act(() => vi.advanceTimersByTime(3000))
    expect(live()).toBeEmptyDOMElement()
  })

  it('AC-006-37: the interval stops on unmount', () => {
    const { unmount } = render(<SlaMeter sla={sla(H)} />)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('stopped (CHG-050)', () => {
  beforeEach(() => vi.useFakeTimers())

  it("AC-006-119 a stopped meter doesn't tick and says so", () => {
    render(<SlaMeter sla={sla(4 * H, { stopped: true })} />)
    const before = timer().textContent
    act(() => vi.advanceTimersByTime(5000))
    expect(timer().textContent).toBe(before)
    expect(timer().className).toContain('text-muted-foreground')
    expect(caption()).toHaveTextContent('50% elapsed · SLA stopped: ticket resolved.')
    expect(caption()).not.toHaveTextContent('breach expected')
  })

  it('AC-006-119 a stopped breached meter stays negative', () => {
    render(<SlaMeter sla={sla(9 * H, { stopped: true })} />)
    expect(timer()).toHaveTextContent('-01:00:00')
    act(() => vi.advanceTimersByTime(3000))
    expect(timer()).toHaveTextContent('-01:00:00')
    expect(bar().getAttribute('aria-valuenow')).toBe('100')
  })

  it('AC-006-119 nothing is announced while stopped', () => {
    render(<SlaMeter sla={sla(4 * H - 1, { stopped: true })} />)
    act(() => vi.advanceTimersByTime(5000))
    expect(live()).toHaveTextContent('')
  })
})

describe("Won't Do (CHG-052)", () => {
  afterEach(() => document.documentElement.classList.remove('dark'))

  it('AC-006-125 a stopped rejected meter says ticket closed', () => {
    render(<SlaMeter sla={sla(4 * H, { stopped: true })} state="rejected" />)
    expect(caption()).toHaveTextContent('50% elapsed · SLA stopped: ticket closed.')
    expect(caption()).not.toHaveTextContent('resolved')
    expect(timer().className).toContain('text-muted-foreground')
  })

  it('AC-006-125 a stopped resolved meter still says ticket resolved', () => {
    const { unmount } = render(<SlaMeter sla={sla(4 * H, { stopped: true })} state="resolved" />)
    expect(caption()).toHaveTextContent('50% elapsed · SLA stopped: ticket resolved.')
    unmount()
    render(<SlaMeter sla={sla(4 * H, { stopped: true })} state="resolved_disputed" />)
    expect(caption()).toHaveTextContent('50% elapsed · SLA stopped: ticket resolved.')
  })

  it('AC-006-125 has no axe violations', async () => {
    const { container } = render(<SlaMeter sla={sla(4 * H, { stopped: true })} state="rejected" />)
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
  })
})
