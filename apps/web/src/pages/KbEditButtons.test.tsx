import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import type { KbArticle, KbArticleDetail, KbCategory } from '@/lib/kb-api'

// SPEC-001 (CHG-021): the "Edit Article" and "New Article" entry points follow `useMe()` roles (AC-001-49).

const ARTICLE: KbArticleDetail = {
  number: 'KB0000001',
  title: 'Human will not boot before coffee',
  category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
  summary: 'Apply coffee.',
  appliesTo: 'All humans.',
  symptoms: 'Silence.',
  cause: 'No coffee.',
  resolution: 'Coffee.',
  note: null,
  views: 1,
  helpful: { yes: 0, no: 0 },
  updatedAt: '2026-11-30T09:14:00Z',
  related: [],
}
const CATEGORIES: KbCategory[] = [{ slug: 'power-and-caffeine', name: 'Power & Caffeine', articleCount: 1 }]
const LIST: KbArticle[] = [
  { number: ARTICLE.number, title: ARTICLE.title, category: 'power-and-caffeine', summary: 's', views: 1 },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** `roles` null means signed out. */
function stub(roles: string[] | null) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input), 'http://localhost')
    if (pathname === '/api/me') return roles ? json({ name: 'Ada', email: 'a@hhd.local', roles }) : json({}, 401)
    if (pathname === '/api/kb/categories') return json(CATEGORIES)
    if (pathname === '/api/kb/articles') return json(LIST)
    if (pathname === `/api/kb/articles/${ARTICLE.number}`) return json(ARTICLE)
    return json({ error: 'not found' }, 404)
  })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-001-49: KB edit entry points', () => {
  it.each([['employee'], ['moderator']])('AC-001-49 %s sees Edit Article on the article page', async (role) => {
    stub([role])
    renderAt(`/kb/${ARTICLE.number}`)
    await screen.findByRole('heading', { level: 1, name: ARTICLE.title })
    const edit = await screen.findByRole('link', { name: 'Edit Article' })
    expect(edit).toHaveAttribute('href', `/kb/${ARTICLE.number}/edit`)
  })

  it.each([['employee'], ['moderator']])('AC-001-49 %s sees New Article on /kb', async (role) => {
    stub([role])
    renderAt('/kb')
    await screen.findByRole('heading', { level: 1, name: 'Knowledge Base' })
    const add = await screen.findByRole('link', { name: 'New Article' })
    expect(add).toHaveAttribute('href', '/kb/new')
  })

  it.each([
    ['user', ['user']],
    ['admin', ['admin']],
    ['signed out', null],
  ] as const)('AC-001-49 %s sees neither button', async (_label, roles) => {
    stub(roles ? [...roles] : null)
    const { unmount } = renderAt(`/kb/${ARTICLE.number}`)
    await screen.findByRole('heading', { level: 1, name: ARTICLE.title })
    // Let useMe() settle before asserting absence.
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('link', { name: 'Edit Article' })).not.toBeInTheDocument()
    unmount()

    renderAt('/kb')
    await screen.findByRole('heading', { level: 1, name: 'Knowledge Base' })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('link', { name: 'New Article' })).not.toBeInTheDocument()
  })
})
