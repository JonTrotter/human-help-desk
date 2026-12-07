/** Pure helpers for the top bar's search palette (SPEC-002, AC-002-23, AC-002-26). */
import { Keyboard, KeyboardOff, MessageSquare, Moon, Sun, type LucideIcon } from 'lucide-react'
import { navFor, type NavItem } from '@/components/app/nav-items'
import { cleanQuery, fetchArticles, type KbArticle } from '@/lib/kb-api'
import type { Theme } from '@/lib/theme'
import { fetchTicketQueue, type QueueItem } from '@/lib/tickets-api'

/** Ticket, article and bot results start from this many characters of query (AC-002-23). */
export const SEARCH_MIN_CHARS = 2
/** At most this many options per group (AC-002-23). */
export const SEARCH_GROUP_LIMIT = 5
/** Requests start this long after the query last changed (AC-002-23). */
export const SEARCH_DEBOUNCE_MS = 250

/** The query the palette searches for: `cleanQuery`'s text; its `cut` flag is ignored (AC-002-23). */
export function searchQuery(raw: string): string {
  return cleanQuery(raw).text
}

/** Whether the query is long enough for tickets, articles and bots (AC-002-23). Counts characters, not code units. */
export function searchesRecords(query: string): boolean {
  return Array.from(query).length >= SEARCH_MIN_CHARS
}

/** The nav's items for these roles whose label contains the query, ignoring case; all of them when it's empty. */
export function matchPages(roles: readonly string[] | undefined, query: string): NavItem[] {
  const needle = query.toLowerCase()
  return navFor(roles).filter((item) => needle === '' || item.label.toLowerCase().includes(needle))
}

/**
 * One of the palette's fixed actions (AC-002-53): it runs something instead of going to a path. `target` is the theme
 * the theme action switches to, or whether the "/" shortcut action turns it on (AC-002-62).
 */
export type PaletteAction =
  | { id: 'ask-agent'; label: string; keywords: readonly string[]; icon: LucideIcon }
  | { id: 'theme'; label: string; keywords: readonly string[]; icon: LucideIcon; target: Theme }
  | { id: 'slash-shortcut'; label: string; keywords: readonly string[]; icon: LucideIcon; target: boolean }

/**
 * The three actions, in order, for the theme in effect and whether the "/" shortcut is on. Fixed here: nothing from a
 * response, the URL or storage.
 */
export function paletteActions(theme: Theme, slashOn = true): PaletteAction[] {
  const target: Theme = theme === 'dark' ? 'light' : 'dark'
  return [
    { id: 'ask-agent', label: 'Ask an Agent', keywords: ['chat'], icon: MessageSquare },
    {
      id: 'theme',
      label: target === 'dark' ? 'Switch to dark theme' : 'Switch to light theme',
      keywords: ['dark theme', 'light theme'],
      icon: target === 'dark' ? Moon : Sun,
      target,
    },
    {
      id: 'slash-shortcut',
      label: slashOn ? 'Turn off the / shortcut' : 'Turn on the / shortcut',
      keywords: ['slash', 'keyboard', 'shortcut'],
      icon: slashOn ? KeyboardOff : Keyboard,
      target: !slashOn,
    },
  ]
}

/** The actions whose label or a keyword contains the query, ignoring case; all of them when it's empty (as `matchPages`). */
export function matchActions(theme: Theme, query: string, slashOn = true): PaletteAction[] {
  const needle = query.toLowerCase()
  return paletteActions(theme, slashOn).filter(
    (a) => needle === '' || a.label.toLowerCase().includes(needle) || a.keywords.some((k) => k.toLowerCase().includes(needle)),
  )
}

/** The first 5 tickets in the queue's order, from `GET /api/tickets?tab=all&q=&page=1` only (AC-002-23). */
export async function searchTickets(query: string, signal?: AbortSignal): Promise<QueueItem[]> {
  const page = await fetchTicketQueue({ tab: 'all', q: query, page: 1 }, signal)
  return page.tickets.slice(0, SEARCH_GROUP_LIMIT)
}

/** The first 5 articles in the API's order, from `GET /api/kb/articles?q=` only (AC-002-23). */
export async function searchArticles(query: string, signal?: AbortSignal): Promise<KbArticle[]> {
  const articles = await fetchArticles({ q: query }, signal)
  return articles.slice(0, SEARCH_GROUP_LIMIT)
}

/** Every path is on this site, from a fixed pattern, with its part encoded (AC-002-26). */
export const searchPaths = {
  ticket: (number: string) => `/tickets/${encodeURIComponent(number)}`,
  article: (number: string) => `/kb/${encodeURIComponent(number)}`,
  bot: (handle: string) => `/bots/${encodeURIComponent(handle)}`,
  allTickets: (query: string) => `/tickets?${new URLSearchParams({ tab: 'all', q: query })}`,
  allArticles: (query: string) => `/kb?${new URLSearchParams({ q: query })}`,
}

/** The palette is a centered panel from this width and fills the viewport below it (AC-002-25). */
export const PALETTE_DESKTOP = '(min-width: 1280px)'

export function isDesktopWidth() {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia(PALETTE_DESKTOP).matches
}
