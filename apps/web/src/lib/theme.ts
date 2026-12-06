import { useSyncExternalStore } from 'react'

/**
 * The site's light or dark theme (AC-002-28). A choice stored on this device under `hhd.theme` wins; otherwise the
 * system setting does, through `tokens.css`'s `prefers-color-scheme` rule. `public/theme-init.js` applies a stored
 * choice before the first paint (AC-002-29). Nothing here is sent anywhere.
 */
export type Theme = 'light' | 'dark'

export const THEME_KEY = 'hhd.theme'

const DARK_QUERY = '(prefers-color-scheme: dark)'

function darkQuery(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
}

/** The theme the system setting gives, and light where `matchMedia` doesn't exist. */
export function systemTheme(): Theme {
  return darkQuery()?.matches ? 'dark' : 'light'
}

/** Only the exact strings count. Anything else, or storage that throws, is no choice. */
function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** `data-theme` is only ever set from one of the two literals, never from the stored string. */
function applyToDocument(theme: Theme | null) {
  const root = document.documentElement
  if (theme === 'dark') root.setAttribute('data-theme', 'dark')
  else if (theme === 'light') root.setAttribute('data-theme', 'light')
  else root.removeAttribute('data-theme')
}

/**
 * The theme in effect on this page. `<html data-theme>` holds this page view's choice, which survives storage that
 * can't be written; then the stored choice; then the system.
 */
export function themeInEffect(): Theme {
  const attr = document.documentElement.getAttribute('data-theme')
  if (attr === 'light' || attr === 'dark') return attr
  return storedTheme() ?? systemTheme()
}

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

/**
 * Switches to `theme`. Choosing the system's own theme clears the choice, so the site follows the system again;
 * choosing the other one stores it. If storage fails, the switch still applies for this page view.
 */
export function setTheme(theme: Theme) {
  const follow = theme === systemTheme()
  try {
    if (follow) localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage is unavailable (private mode, quota). The next load follows the system.
  }
  applyToDocument(follow ? null : theme)
  notify()
}

/** What the reader chose on the Settings page (AC-002-28 as modified by CHG-057): follow the system, or pin a theme. */
export type ThemeChoice = 'system' | Theme

/**
 * `"light"` or `"dark"` when `<html>` carries that `data-theme` (the stored choice, or this page view's when storage
 * can't be written), otherwise `"system"`. Only the two literals count.
 */
export function themeChoice(): ThemeChoice {
  const attr = document.documentElement.getAttribute('data-theme')
  return attr === 'light' || attr === 'dark' ? attr : 'system'
}

/**
 * The Settings page's choice. `"system"` clears it; `"light"` or `"dark"` is stored and applied even when it's the
 * theme the system gives, so it holds if the system changes. Unlike `setTheme`, nothing is cleared for matching.
 */
export function setThemeChoice(choice: ThemeChoice) {
  const pinned: Theme | null = choice === 'dark' ? 'dark' : choice === 'light' ? 'light' : null
  try {
    if (pinned === 'dark') localStorage.setItem(THEME_KEY, 'dark')
    else if (pinned === 'light') localStorage.setItem(THEME_KEY, 'light')
    else localStorage.removeItem(THEME_KEY)
  } catch {
    // Storage is unavailable. The choice still applies for this page view.
  }
  applyToDocument(pinned)
  notify()
}

function onStorage(event: StorageEvent) {
  // A null key means another tab cleared all of this origin's storage.
  if (event.key !== THEME_KEY && event.key !== null) return
  applyToDocument(storedTheme())
  notify()
}

/** Calls `onChange` when the theme in effect may have changed: a switch here, in another tab, or of the system. */
export function subscribeTheme(onChange: () => void): () => void {
  const query = darkQuery()
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage)
    query?.addEventListener('change', notify)
  }
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage)
      query?.removeEventListener('change', notify)
    }
  }
}

/** The theme in effect, kept current. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, themeInEffect)
}

/** The Settings page's choice, kept current with the toggle, other tabs and the system. */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribeTheme, themeChoice)
}
