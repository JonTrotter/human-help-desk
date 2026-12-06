import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_KEY, setTheme, subscribeTheme, themeInEffect } from '@/lib/theme'

type Listener = (event: { matches: boolean }) => void

/** A `matchMedia` whose `prefers-color-scheme: dark` answer the test controls. */
function stubSystem(dark: boolean) {
  const listeners = new Set<Listener>()
  const query = {
    matches: dark,
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
  }
  vi.stubGlobal('matchMedia', () => query)
  return {
    change(next: boolean) {
      query.matches = next
      for (const l of listeners) l({ matches: next })
    },
  }
}

const attr = () => document.documentElement.getAttribute('data-theme')

describe('lib/theme (CHG-055)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('AC-002-28 follows the system setting with no stored choice', () => {
    stubSystem(true)
    expect(themeInEffect()).toBe('dark')
    stubSystem(false)
    expect(themeInEffect()).toBe('light')
    expect(attr()).toBeNull()
  })

  it('AC-002-28 a stored choice overrides the system', () => {
    stubSystem(false)
    localStorage.setItem(THEME_KEY, 'dark')
    expect(themeInEffect()).toBe('dark')
    stubSystem(true)
    localStorage.setItem(THEME_KEY, 'light')
    expect(themeInEffect()).toBe('light')
  })

  it('AC-002-28 choosing the other theme stores it', () => {
    stubSystem(false)
    setTheme('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(attr()).toBe('dark')
    expect(themeInEffect()).toBe('dark')
  })

  it('AC-002-28 choosing the system’s theme clears the stored choice', () => {
    stubSystem(false)
    setTheme('dark')
    setTheme('light')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
    expect(attr()).toBeNull()
    expect(themeInEffect()).toBe('light')
  })

  it('AC-002-28 any other stored value is ignored', () => {
    stubSystem(false)
    for (const value of ['Dark', ' dark', 'x" onload="alert(1)', '', 'system']) {
      localStorage.setItem(THEME_KEY, value)
      expect(themeInEffect()).toBe('light')
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: value }))
      expect(attr()).toBeNull()
    }
  })

  it('AC-002-28 storage that throws still switches for the visit', () => {
    stubSystem(false)
    const boom = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    expect(themeInEffect()).toBe('light')
    expect(() => setTheme('dark')).not.toThrow()
    expect(attr()).toBe('dark')
    expect(themeInEffect()).toBe('dark')
    expect(() => setTheme('light')).not.toThrow()
    expect(attr()).toBeNull()
  })

  it('AC-002-28 follows a system change while no choice is stored', () => {
    const system = stubSystem(false)
    const onChange = vi.fn()
    const unsubscribe = subscribeTheme(onChange)
    system.change(true)
    expect(onChange).toHaveBeenCalled()
    expect(themeInEffect()).toBe('dark')
    unsubscribe()
  })

  it('AC-002-28 applies a choice made in another tab', () => {
    stubSystem(false)
    const onChange = vi.fn()
    const unsubscribe = subscribeTheme(onChange)
    localStorage.setItem(THEME_KEY, 'dark')
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark' }))
    expect(attr()).toBe('dark')
    expect(onChange).toHaveBeenCalledTimes(1)
    localStorage.removeItem(THEME_KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: null }))
    expect(attr()).toBeNull()
    expect(themeInEffect()).toBe('light')
    // Clearing all storage in another tab sends a null key.
    setTheme('dark')
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(attr()).toBeNull()
    unsubscribe()
  })

  it('AC-002-28 no matchMedia means light', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(themeInEffect()).toBe('light')
    setTheme('light')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
    expect(() => subscribeTheme(() => {})()).not.toThrow()
  })
})
