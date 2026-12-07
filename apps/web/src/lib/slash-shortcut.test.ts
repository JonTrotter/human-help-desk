import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTypingTarget, setSlashShortcut, SLASH_SHORTCUT_KEY, slashShortcutOn, useSlashShortcut } from '@/lib/slash-shortcut'

describe('slash shortcut (SPEC-002, CHG-072)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.restoreAllMocks()
    setSlashShortcut(true)
    localStorage.clear()
    document.body.innerHTML = ''
  })

  it('AC-002-61 on unless the stored value is exactly off', () => {
    expect(SLASH_SHORTCUT_KEY).toBe('hhd.shortcut.slash')
    expect(slashShortcutOn()).toBe(true)
    for (const value of ['OFF', 'false', '', '0', 'Off', ' off', 'on']) {
      localStorage.setItem(SLASH_SHORTCUT_KEY, value)
      expect(slashShortcutOn(), value).toBe(true)
    }
    localStorage.setItem(SLASH_SHORTCUT_KEY, 'off')
    expect(slashShortcutOn()).toBe(false)
  })

  it('AC-002-61 writes only "off" under its key, and removes it to turn on', () => {
    setSlashShortcut(false)
    expect(localStorage.length).toBe(1)
    expect(localStorage.getItem(SLASH_SHORTCUT_KEY)).toBe('off')
    expect(slashShortcutOn()).toBe(false)
    setSlashShortcut(true)
    expect(localStorage.length).toBe(0)
    expect(slashShortcutOn()).toBe(true)
    expect(document.cookie).toBe('')
    expect(sessionStorage.length).toBe(0)
  })

  it('AC-002-61 storage that throws reads as on and still applies a change for the page view', () => {
    const boom = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    expect(slashShortcutOn()).toBe(true)
    setSlashShortcut(false)
    expect(slashShortcutOn()).toBe(false)
    setSlashShortcut(true)
    expect(slashShortcutOn()).toBe(true)
  })

  it('AC-002-61 useSlashShortcut follows this page and other tabs', () => {
    const { result } = renderHook(() => useSlashShortcut())
    expect(result.current).toBe(true)
    act(() => setSlashShortcut(false))
    expect(result.current).toBe(false)
    act(() => setSlashShortcut(true))
    expect(result.current).toBe(true)

    act(() => {
      localStorage.setItem(SLASH_SHORTCUT_KEY, 'off')
      window.dispatchEvent(new StorageEvent('storage', { key: SLASH_SHORTCUT_KEY, newValue: 'off' }))
    })
    expect(result.current).toBe(false)

    // Another key is ignored, even when this key's value has changed underneath.
    localStorage.removeItem(SLASH_SHORTCUT_KEY)
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'hhd.theme', newValue: 'dark' })))
    expect(result.current).toBe(false)

    // A cleared storage (a null key) is read again.
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: null })))
    expect(result.current).toBe(true)
  })

  it('AC-002-60 isTypingTarget covers every field and nothing else', () => {
    const types = ['text', 'search', 'email', 'password', 'number', 'url', 'tel', 'checkbox', 'radio', 'range', 'date', 'file', 'color', 'submit', 'button']
    for (const type of types) {
      const input = document.createElement('input')
      input.type = type
      expect(isTypingTarget(input), type).toBe(true)
    }
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true)
    expect(isTypingTarget(document.createElement('select'))).toBe(true)

    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    const child = document.createElement('span')
    editable.append(child)
    document.body.append(editable)
    // jsdom doesn't compute isContentEditable, so set it as a browser would.
    for (const el of [editable, child]) Object.defineProperty(el, 'isContentEditable', { value: true })
    expect(isTypingTarget(editable)).toBe(true)
    expect(isTypingTarget(child)).toBe(true)

    for (const tag of ['button', 'a', 'main', 'div']) expect(isTypingTarget(document.createElement(tag)), tag).toBe(false)
    expect(isTypingTarget(document.body)).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
    expect(isTypingTarget(window)).toBe(false)
  })
})
