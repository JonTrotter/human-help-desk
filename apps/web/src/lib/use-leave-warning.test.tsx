import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLeaveWarning } from '@/lib/use-leave-warning'

/** Dispatches a cancelable `beforeunload` and reports whether the page asked, and with what message. */
function unload() {
  const e = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent
  window.dispatchEvent(e)
  return { asked: e.defaultPrevented, message: e.returnValue }
}

afterEach(() => vi.restoreAllMocks())

describe('useLeaveWarning (CHG-079)', () => {
  it('AC-006-147 the handler asks without a message', () => {
    renderHook(() => useLeaveWarning(true))
    const { asked, message } = unload()
    expect(asked).toBe(true)
    // `returnValue` carries no text: an empty string, or the event's own boolean in a DOM that coerces it.
    expect(message === '' || typeof message === 'boolean').toBe(true)
  })

  it('AC-006-147 nothing is asked when inactive or after unmount', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const off = renderHook(() => useLeaveWarning(false))
    expect(unload().asked).toBe(false)
    off.unmount()

    const { rerender, unmount } = renderHook(({ active }) => useLeaveWarning(active), { initialProps: { active: true } })
    rerender({ active: true })
    rerender({ active: true })
    expect(add.mock.calls.filter(([t]) => t === 'beforeunload')).toHaveLength(1)
    expect(unload().asked).toBe(true)
    rerender({ active: false })
    expect(unload().asked).toBe(false)
    rerender({ active: true })
    expect(unload().asked).toBe(true)
    unmount()
    expect(unload().asked).toBe(false)
  })
})
