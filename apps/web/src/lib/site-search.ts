/** Pure helpers for the top bar's search palette (SPEC-002, AC-002-23, AC-002-26). */
import { navFor, type NavItem } from '@/components/app/nav-items'
import { cleanQuery, fetchArticles, type KbArticle } from '@/lib/kb-api'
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
