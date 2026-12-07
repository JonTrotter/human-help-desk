import { useSyncExternalStore } from 'react'

/**
 * The "/" shortcut for search (AC-002-60, AC-002-61): on unless this browser stored `"off"` under
 * `hhd.shortcut.slash`. Only that exact string counts, the key exists only while the shortcut is off, and nothing
 * here is sent anywhere, put in a cookie, `sessionStorage` or the URL. Shaped like `lib/theme.ts`.
 */
export const SLASH_SHORTCUT_KEY = 'hhd.shortcut.slash'

/** This page view's choice when storage can't be written; `null` means storage holds it. */
let pageViewChoice: boolean | null = null

/** Whether the shortcut is on. Storage that throws on read is on. */
export function slashShortcutOn(): boolean {
  if (pageViewChoice !== null) return pageViewChoice
  try {
    return localStorage.getItem(SLASH_SHORTCUT_KEY) !== 'off'
  } catch {
    return true
  }
}

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

/** Turns the shortcut on (removes the key) or off (stores `"off"`). If storage throws, it applies for this page view. */
export function setSlashShortcut(on: boolean) {
  try {
    if (on) localStorage.removeItem(SLASH_SHORTCUT_KEY)
    else localStorage.setItem(SLASH_SHORTCUT_KEY, 'off')
    pageViewChoice = null
  } catch {
    // Storage is unavailable (private mode, quota). The next load is on.
    pageViewChoice = on
  }
  notify()
}

function onStorage(event: StorageEvent) {
  // A null key means another tab cleared all of this origin's storage.
  if (event.key !== SLASH_SHORTCUT_KEY && event.key !== null) return
  pageViewChoice = null
  notify()
}

function subscribe(onChange: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage)
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

/** Whether the shortcut is on, kept current with the palette, Settings and other tabs. */
export function useSlashShortcut(): boolean {
  return useSyncExternalStore(subscribe, slashShortcutOn)
}

/** Whether a key pressed with focus on `target` goes into text: any `input`, `textarea`, `select` or contenteditable. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable === true
  )
}
