import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BACK_ONLINE_MS, OfflineBanner } from '@/components/app/OfflineBanner'

const OFFLINE_TEXT = "You're offline. Pages won't load and changes won't save until you're back."

function setOnLine(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
}

function fire(type: 'online' | 'offline') {
  setOnLine(type === 'online')
  act(() => {
    window.dispatchEvent(new Event(type))
  })
}

const region = () => screen.getByRole('status')

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('OfflineBanner', () => {
  it('AC-002-17: the status region is always present and empty while online', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    expect(region()).toBeInTheDocument()
    expect(region()).toBeEmptyDOMElement()
  })

  it('AC-002-17: shows the banner when the browser is offline at mount, with the icon hidden', () => {
    setOnLine(false)
    render(<OfflineBanner />)
    expect(region()).toHaveTextContent(OFFLINE_TEXT)
    const icon = region().querySelector('svg')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden')
    expect(region().querySelector('.bg-warning-subtle.text-foreground.border-b')).not.toBeNull()
  })

  it('AC-002-17: shows the banner when an offline event fires', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    fire('offline')
    expect(region()).toHaveTextContent(OFFLINE_TEXT)
  })

  it('AC-002-18: shows "You\'re back online." for 5 seconds, then empties the region', () => {
    vi.useFakeTimers()
    setOnLine(false)
    render(<OfflineBanner />)
    fire('online')
    expect(region()).toHaveTextContent("You're back online.")
    expect(region()).not.toHaveTextContent(OFFLINE_TEXT)
    act(() => vi.advanceTimersByTime(BACK_ONLINE_MS - 1))
    expect(region()).toHaveTextContent("You're back online.")
    act(() => vi.advanceTimersByTime(1))
    expect(region()).toBeEmptyDOMElement()
    expect(BACK_ONLINE_MS).toBe(5000)
  })

  it('AC-002-18: an offline event within the 5 seconds shows the offline text again and cancels the timer', () => {
    vi.useFakeTimers()
    setOnLine(false)
    render(<OfflineBanner />)
    fire('online')
    act(() => vi.advanceTimersByTime(2000))
    fire('offline')
    expect(region()).toHaveTextContent(OFFLINE_TEXT)
    act(() => vi.advanceTimersByTime(BACK_ONLINE_MS * 2))
    expect(region()).toHaveTextContent(OFFLINE_TEXT)
  })

  it('AC-002-18: an online event without an earlier offline state shows nothing', () => {
    setOnLine(true)
    render(<OfflineBanner />)
    fire('online')
    expect(region()).toBeEmptyDOMElement()
  })

  it('AC-002-18: removes its listeners and timer on unmount', () => {
    vi.useFakeTimers()
    setOnLine(false)
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<OfflineBanner />)
    fire('online')
    unmount()
    for (const type of ['online', 'offline']) {
      const added = add.mock.calls.find(([t]) => t === type)?.[1]
      expect(added).toBeDefined()
      expect(remove.mock.calls.some(([t, fn]) => t === type && fn === added)).toBe(true)
    }
    expect(vi.getTimerCount()).toBe(0)
  })
})
