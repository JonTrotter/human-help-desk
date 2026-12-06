import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { KbRevisionPage } from './KbRevisionPage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const REV = {
  revision: 2,
  status: 'published',
  live: false,
  authorName: 'Ada',
  submittedAt: '2026-11-01T09:14:00Z',
  reviewedBy: null,
  reviewedAt: null,
  number: 'KB0000003',
  baseRevision: 1,
  title: 'Old title',
  summary: 'Coffee.',
  appliesTo: 'All humans.',
  symptoms: 'Silence.',
  cause: 'No coffee.',
  resolution: 'Coffee.',
  note: null,
  category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
}
const FIELDS = {
  title: 'Old title',
  category: 'power-and-caffeine',
  summary: 'Coffee.',
  appliesTo: 'All humans.',
  symptoms: 'Silence.',
  cause: 'No coffee.',
  resolution: 'Coffee.',
  note: null,
}
const editor = (draft: unknown) => ({ number: 'KB0000003', published: true, liveRevision: 4, live: FIELDS, draft, waiting: [] })
const DRAFT = { ...FIELDS, title: 'Mine', lockVersion: 7, baseRevision: 4, savedAt: '2026-12-01T09:00:00Z' }

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>
function stub(roles: string[] | null, rev: object, handler: Handler = () => json(500, {})) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.startsWith('/api/me')) return roles ? json(200, { name: 'Ada', email: 'a@hhd.local', roles }) : json(401, {})
    if (/\/revisions\/\d+$/.test(url)) return json(200, rev)
    return handler(url, init)
  })
  return calls
}

function EditorProbe() {
  const loc = useLocation()
  return <p data-testid="editor">{(loc.state as { announce?: string } | null)?.announce}</p>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/kb/:number/revisions/:rev" element={<KbRevisionPage />} />
        <Route path="/kb/:number/edit" element={<EditorProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const restoreButton = () => screen.findByRole('button', { name: 'Restore as draft' })
const writes = (calls: { init?: RequestInit }[]) => calls.filter((c) => c.init?.method && c.init.method !== 'GET')

afterEach(() => vi.unstubAllGlobals())

describe('KbRevisionPage compare and restore', () => {
  it('AC-001-65 Compare versions links from the base revision', async () => {
    stub(['employee'], REV)
    const { unmount } = renderAt('/kb/KB0000003/revisions/2')
    expect(await screen.findByRole('link', { name: 'Compare versions' })).toHaveAttribute('href', '/kb/KB0000003/compare?from=1&to=2')
    unmount()
    stub(['admin'], { ...REV, baseRevision: null, revision: 1 })
    renderAt('/kb/KB0000003/revisions/1')
    expect(await screen.findByRole('link', { name: 'Compare versions' })).toHaveAttribute('href', '/kb/KB0000003/compare?from=1&to=1')
  })

  it("AC-001-65 Restore as draft shows only to editors on a published revision that isn't live or deleted", async () => {
    const cases: [string[], object, boolean][] = [
      [['employee'], REV, true],
      [['moderator'], REV, true],
      [['admin'], REV, false],
      [['employee'], { ...REV, live: true }, false],
      [['employee'], { ...REV, status: 'pending' }, false],
      [['employee'], { ...REV, status: 'held' }, false],
      [['employee'], { ...REV, status: 'rejected' }, false],
      [['employee'], { ...REV, contentDeleted: true }, false],
    ]
    for (const [roles, rev, shown] of cases) {
      stub(roles, rev)
      const { unmount } = renderAt('/kb/KB0000003/revisions/2')
      await screen.findByRole('link', { name: 'Compare versions' })
      expect(!!screen.queryByRole('button', { name: 'Restore as draft' })).toBe(shown)
      unmount()
    }
  })

  it('AC-001-66 with no draft, restore saves one with lockVersion null and opens the editor', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const calls = stub(['employee'], REV, async (url, init) => {
      if (url.endsWith('/draft') && init?.method === 'GET') {
        await gate
        return json(200, editor(null))
      }
      if (url.endsWith('/draft') && init?.method === 'PUT') return json(200, { ...DRAFT, lockVersion: 1 })
      return json(500, {})
    })
    renderAt('/kb/KB0000003/revisions/2')
    await userEvent.click(await restoreButton())
    expect(screen.getByRole('button', { name: 'Restoring…' })).toBeDisabled()
    release()
    expect(await screen.findByTestId('editor')).toHaveTextContent('Restored v2 as your draft.')
    const put = calls.find((c) => c.init?.method === 'PUT')!
    expect(put.url).toBe('/api/kb/articles/KB0000003/draft')
    expect(JSON.parse(String(put.init!.body))).toEqual({ ...FIELDS, lockVersion: null })
  })

  it('AC-001-66 with a draft, restore asks first and Cancel sends nothing', async () => {
    const calls = stub(['employee'], REV, (url) => (url.endsWith('/draft') ? json(200, editor(DRAFT)) : json(500, {})))
    renderAt('/kb/KB0000003/revisions/2')
    await userEvent.click(await restoreButton())
    const q = await screen.findByText('You already have a draft of this article. Restoring v2 replaces it.')
    expect(q).toHaveFocus()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/Restoring v2 replaces it/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Restore as draft' })).toHaveFocus()
    expect(writes(calls)).toEqual([])
  })

  it("AC-001-66 Replace my draft sends the draft's lockVersion", async () => {
    const calls = stub(['moderator'], REV, (url, init) =>
      init?.method === 'PUT' ? json(200, DRAFT) : url.endsWith('/draft') ? json(200, editor(DRAFT)) : json(500, {}),
    )
    renderAt('/kb/KB0000003/revisions/2')
    await userEvent.click(await restoreButton())
    await userEvent.click(await screen.findByRole('button', { name: 'Replace my draft' }))
    expect(await screen.findByTestId('editor')).toHaveTextContent('Restored v2 as your draft.')
    expect(JSON.parse(String(writes(calls)[0].init!.body))).toEqual({ ...FIELDS, lockVersion: 7 })
  })

  it('AC-001-66 a draft_changed answer changes nothing and says so', async () => {
    stub(['employee'], REV, (url, init) =>
      init?.method === 'PUT'
        ? json(409, { error: 'Your draft changed in another tab. Reload to see it.', code: 'draft_changed' })
        : url.endsWith('/draft')
          ? json(200, editor(DRAFT))
          : json(500, {}),
    )
    renderAt('/kb/KB0000003/revisions/2')
    await userEvent.click(await restoreButton())
    await userEvent.click(await screen.findByRole('button', { name: 'Replace my draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your draft changed in another tab. Reload to see it.')
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument()
  })

  it('AC-001-66 a 400, a 401 and a network error each show their alert', async () => {
    const cases: [Handler, string][] = [
      [(_u, i) => (i?.method === 'PUT' ? json(400, { error: 'Add a title.', field: 'title' }) : json(200, editor(null))), "We couldn't restore v2: Add a title."],
      [() => json(401, {}), "You're signed out. Sign in to continue."],
      [() => Promise.reject(new TypeError('Failed to fetch')), "We couldn't restore this version. Check your connection and try again."],
    ]
    for (const [handler, text] of cases) {
      stub(['employee'], REV, handler)
      const { unmount } = renderAt('/kb/KB0000003/revisions/2')
      await userEvent.click(await restoreButton())
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      if (text.startsWith("You're signed out")) {
        expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toContain(encodeURIComponent('/kb/KB0000003/revisions/2'))
      }
      expect(screen.getByRole('button', { name: 'Restore as draft' })).toBeEnabled()
      unmount()
    }
  })

  it('AC-001-66 restore never submits', async () => {
    const calls = stub(['employee'], REV, (_url, init) => (init?.method === 'PUT' ? json(200, DRAFT) : json(200, editor(null))))
    renderAt('/kb/KB0000003/revisions/2')
    await userEvent.click(await restoreButton())
    await screen.findByTestId('editor')
    expect(calls.some((c) => c.url.includes('/submit'))).toBe(false)
    expect(writes(calls).map((c) => c.init!.method)).toEqual(['PUT'])
  })

  it('AC-001-66 has no axe violations with the button and with the question, in both themes', async () => {
    stub(['employee'], REV, () => json(200, editor(DRAFT)))
    const { container } = renderAt('/kb/KB0000003/revisions/2')
    await restoreButton()
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    await userEvent.click(screen.getByRole('button', { name: 'Restore as draft' }))
    await screen.findByRole('button', { name: 'Replace my draft' })
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'))
  })

  it('AC-001-55 a revision number with leading zeros is replaced by the canonical URL', async () => {
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>
    }
    const calls = stub(['employee'], REV)
    render(
      <MemoryRouter initialEntries={['/kb/KB0000003/revisions/002']}>
        <Routes>
          <Route path="/kb/:number/revisions/:rev" element={<KbRevisionPage />} />
        </Routes>
        <Where />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/kb/KB0000003/revisions/2'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Old title' })).toBeInTheDocument()
    expect(calls.map((c) => c.url).filter((u) => u.includes('/revisions/'))).toEqual(['/api/kb/articles/KB0000003/revisions/2'])
  })

  it("AC-001-55 a :rev that isn't 1 to 9 digits shows Revision not found, calls nothing and doesn't echo it", async () => {
    for (const rev of ['abc', '1234567890', '-1', '1.0', '1e3', '%3Cb%3Ex', '%EF%BC%91']) {
      const calls = stub(['employee'], REV)
      const { unmount } = renderAt(`/kb/KB0000003/revisions/${rev}`)
      expect(await screen.findByRole('heading', { name: 'Revision not found' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Back to the article' })).toHaveAttribute('href', '/kb/KB0000003')
      expect(calls.filter((c) => !c.url.startsWith('/api/me'))).toEqual([])
      expect(document.body).not.toHaveTextContent(/abc|1234567890|<b>|１/)
      unmount()
    }
  })
})
