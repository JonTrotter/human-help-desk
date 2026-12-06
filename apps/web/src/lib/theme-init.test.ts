import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import script from '../../public/theme-init.js?raw'
import indexHtml from '../../index.html?raw'

// Indirect eval runs it in global scope, as a classic <script> would, so a top-level `var` would leak.
const run = () => (0, eval)(script)
const attr = () => document.documentElement.getAttribute('data-theme')

describe('public/theme-init.js (CHG-055)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('AC-002-29 applies a stored dark or light choice', () => {
    localStorage.setItem('hhd.theme', 'dark')
    run()
    expect(attr()).toBe('dark')
    localStorage.setItem('hhd.theme', 'light')
    run()
    expect(attr()).toBe('light')
  })

  it('AC-002-29 ignores a missing or unknown value', () => {
    run()
    expect(attr()).toBeNull()
    for (const value of ['Dark', 'system', '"><script>', '']) {
      localStorage.setItem('hhd.theme', value)
      run()
      expect(attr()).toBeNull()
    }
  })

  it('AC-002-29 survives storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(run).not.toThrow()
    expect(attr()).toBeNull()
  })

  it('AC-002-29 writes nothing', () => {
    localStorage.setItem('hhd.theme', 'dark')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    const globalsBefore = Object.keys(window).length
    run()
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(Object.keys(window).length).toBe(globalsBefore)
  })

  it('AC-002-29 index.html loads it as a classic script before the module', () => {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
    const init = doc.head.querySelector('script[src="/theme-init.js"]')
    expect(init).not.toBeNull()
    expect(init?.hasAttribute('type')).toBe(false)
    expect(init?.hasAttribute('async')).toBe(false)
    expect(init?.hasAttribute('defer')).toBe(false)
    const module = doc.querySelector('script[type="module"]') as Element
    expect(init!.compareDocumentPosition(module) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No inline script anywhere, so a later script-src 'self' policy allows the page.
    for (const s of doc.querySelectorAll('script')) expect(s.hasAttribute('src')).toBe(true)
  })
})
