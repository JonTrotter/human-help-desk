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
