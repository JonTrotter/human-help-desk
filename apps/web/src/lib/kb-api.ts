/** Client for the Knowledge Base API (SPEC-001). */

export type KbArticle = {
  number: string
  title: string
  category: string
  summary: string
  views: number
}

export type KbCategory = {
  slug: string
  name: string
  articleCount: number
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`GET ${url} failed with ${res.status}`)
  return (await res.json()) as T
}

export function fetchCategories(signal?: AbortSignal) {
  return getJson<KbCategory[]>('/api/kb/categories', signal)
}

/** The longest search, in characters, that the page searches for or echoes and the API accepts (AC-001-37, AC-001-38). */
export const MAX_QUERY_LENGTH = 100

/**
 * A search from the URL is untrusted display text (AC-001-37). Strip format and control characters (bidi
 * overrides, zero-width characters), trim it like the API does (AC-001-3), and cut it to MAX_QUERY_LENGTH.
 */
export function cleanQuery(raw: string): { text: string; cut: boolean } {
  const chars = Array.from(raw.replace(/[\p{Cf}\p{Cc}]/gu, '').trim())
  if (chars.length <= MAX_QUERY_LENGTH) return { text: chars.join(''), cut: false }
  return { text: chars.slice(0, MAX_QUERY_LENGTH).join('').trim(), cut: true }
}

export function fetchArticles(params: { q?: string; category?: string }, signal?: AbortSignal) {
  const search = new URLSearchParams()
  if (params.q) search.set('q', params.q)
  if (params.category) search.set('category', params.category)
  const qs = search.toString()
  return getJson<KbArticle[]>(`/api/kb/articles${qs ? `?${qs}` : ''}`, signal)
}

/** `GET /api/kb/articles/:number` (AC-001-21). Body sections are plain text; paragraphs split on blank lines. */
export type KbArticleDetail = {
  number: string
  title: string
  category: { slug: string; name: string }
  summary: string
  appliesTo: string
  symptoms: string
  cause: string
  resolution: string
  note: string | null
  views: number
  helpful: { yes: number; no: number }
  updatedAt: string
  related: { number: string; title: string }[]
}

/** The article doesn't exist (the API answered 404). Any other failure is a plain `Error`. */
export class NotFoundError extends Error {}

export async function fetchArticle(number: string, signal?: AbortSignal) {
  const url = `/api/kb/articles/${encodeURIComponent(number)}`
  const res = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (res.status === 404) throw new NotFoundError(`${number} not found`)
  if (!res.ok) throw new Error(`GET ${url} failed with ${res.status}`)
  return (await res.json()) as KbArticleDetail
}

/**
 * `POST /api/kb/articles/:number/feedback` (AC-001-24). Resolves on `204` only; any other answer is a failure
 * (AC-001-73). Sends no cookie: the count is anonymous, so the vote never carries the session (AC-011-5).
 */
export async function sendFeedback(number: string, helpful: boolean) {
  const url = `/api/kb/articles/${encodeURIComponent(number)}/feedback`
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ helpful }),
  })
  if (res.status !== 204) throw new Error(`POST ${url} failed with ${res.status}`)
}

/** Match requests start from 12 characters of trimmed summary (AC-001-61). */
export const MATCH_MIN_CHARS = 12

/**
 * `POST /api/kb/matches` (AC-001-59): published articles that match a draft ticket summary. Sends only the text,
 * never a cookie (AC-001-61). Resolves to `null` on any non-`200` answer or network error.
 */
export async function fetchMatches(text: string, signal?: AbortSignal): Promise<KbArticle[] | null> {
  try {
    const res = await fetch('/api/kb/matches', {
      method: 'POST',
      credentials: 'omit',
      signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (res.status !== 200) return null
    const body = (await res.json()) as { articles?: KbArticle[] }
    return Array.isArray(body.articles) ? body.articles : null
  } catch {
    return null
  }
}
