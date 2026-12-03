import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OfflineBanner } from '@/components/app/OfflineBanner'

const OFFLINE = "You're offline. Pages won't load and changes won't save until you're back."
const BACK = "You're back online."

function setOnLine(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value)
}

function go(state: 'online' | 'offline') {
  setOnLine(state === 'online')
  act(() => {
    window.dispatchEvent(new Event(state))
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('OfflineBanner', () => {
  it('AC-002-17: the status region is always present and empty while online', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()
  })

  it('AC-002-17: shows the offline text when the browser is offline at mount', () => {
    setOnLine(false)
    render(<OfflineBanner />)
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE)
  })

  it('AC-002-17: shows the offline text when an offline event fires, with a hidden icon and token classes', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    go('offline')
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent(OFFLINE)
    const banner = screen.getByTestId('offline-banner')
    expect(banner).toHaveClass('bg-warning-subtle', 'text-foreground', 'border-b')
    const icon = banner.querySelector('svg')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('AC-002-17: the region sticks below the top bar', () => {
    setOnLine(false)
    render(<OfflineBanner />)
    expect(screen.getByRole('status')).toHaveClass('sticky', 'top-14', 'xl:top-[var(--layout-topbar-height)]')
  })

  it('AC-002-18: back online shows the back-online text for 5 seconds, then empties the region', () => {
    vi.useFakeTimers()
    setOnLine(false)
    render(<OfflineBanner />)
    go('online')
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent(BACK)
    expect(region).not.toHaveTextContent(OFFLINE)
    act(() => vi.advanceTimersByTime(4999))
    expect(region).toHaveTextContent(BACK)
    act(() => vi.advanceTimersByTime(1))
    expect(region).toBeEmptyDOMElement()
  })

  it('AC-002-18: an online event that follows no offline banner shows nothing', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    go('online')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('AC-002-18: an offline event within the 5 seconds shows the offline text again and cancels the timer', () => {
    vi.useFakeTimers()
    setOnLine(false)
    render(<OfflineBanner />)
    go('online')
    act(() => vi.advanceTimersByTime(3000))
    go('offline')
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent(OFFLINE)
    act(() => vi.advanceTimersByTime(10_000))
    expect(region).toHaveTextContent(OFFLINE)
  })

  it('AC-002-18: removes its listeners and timer on unmount', () => {
    vi.useFakeTimers()
    setOnLine(false)
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<OfflineBanner />)
    go('online')
    expect(vi.getTimerCount()).toBe(1)
    const added = add.mock.calls.filter(([type]) => type === 'online' || type === 'offline')
    expect(added.map(([type]) => type).sort()).toEqual(['offline', 'online'])
    unmount()
    for (const [type, listener] of added) {
      expect(remove).toHaveBeenCalledWith(type, listener)
    }
    expect(vi.getTimerCount()).toBe(0)
  })
})
