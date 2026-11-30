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

/** `POST /api/kb/articles/:number/feedback` (AC-001-24). Resolves on `204`. */
export async function sendFeedback(number: string, helpful: boolean) {
  const url = `/api/kb/articles/${encodeURIComponent(number)}/feedback`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ helpful }),
  })
  if (!res.ok) throw new Error(`POST ${url} failed with ${res.status}`)
}
