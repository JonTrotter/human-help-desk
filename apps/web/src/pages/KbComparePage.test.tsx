import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { KbComparePage } from './KbComparePage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const base = {
  status: 'published',
  authorName: 'Ada',
  submittedAt: '2026-11-01T09:14:00Z',
  reviewedBy: null,
  reviewedAt: null,
  number: 'KB0000003',
  baseRevision: null,
  title: 'Human will not boot',
  summary: 'Coffee.',
  appliesTo: 'All humans.',
  symptoms: 'Silence.',
  cause: 'No coffee.\n\nNo tea either.',
  resolution: 'Coffee.',
  note: null,
  category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
}
const V1 = { ...base, revision: 1, live: false }
const V2 = { ...base, revision: 2, live: true, baseRevision: 1, summary: 'More coffee.', cause: 'No coffee.\n\nThe kettle broke.' }
const HISTORY = {
  items: [
    { revision: 2, status: 'published', live: true, authorName: null, submittedAt: null, reviewedBy: null, reviewedAt: null },
    { revision: 1, status: 'published', live: false, authorName: null, submittedAt: null, reviewedBy: null, reviewedAt: null },
  ],
  total: 2,
  page: 1,
}
const REVS: Record<string, object> = { '1': V1, '2': V2 }

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>
const defaults: Handler = (url) => {
  if (url.endsWith('/revisions')) return json(200, HISTORY)
  const m = url.match(/\/revisions\/(\d+)$/)
  return m && REVS[m[1]] ? json(200, REVS[m[1]]) : json(404, { error: 'Revision not found.' })
}

function stub(roles: string[] | null, handler: Handler = defaults) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.startsWith('/api/me')) return roles ? json(200, { name: 'Ada', email: 'a@hhd.local', roles }) : json(401, {})
    return handler(url, init)
  })
  return calls
}

function Where() {
  const loc = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="where">{loc.pathname + loc.search}</p>
      <button type="button" onClick={() => navigate('/kb/KB0000003/compare?from=2&to=2')}>
        go
      </button>
    </>
  )
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <main>
        <Routes>
          <Route path="/kb/:number/compare" element={<KbComparePage />} />
        </Routes>
      </main>
      <Where />
    </MemoryRouter>,
  )
}

const api = (calls: { url: string }[]) => calls.filter((c) => !c.url.startsWith('/api/me'))

afterEach(() => vi.unstubAllGlobals())

describe('KbComparePage', () => {
  it('AC-001-64 shows the breadcrumb, selects, caption, summary and each changed field', async () => {
    const calls = stub(['employee'])
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    expect(await screen.findByRole('heading', { level: 1, name: 'Compare versions' })).toBeInTheDocument()
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'KB0000003' })).toHaveAttribute('href', '/kb/KB0000003')
    expect(crumbs).toHaveTextContent(/Knowledge Base ›\s*KB0000003 ›\s*Compare/)
    const from = screen.getByRole('combobox', { name: 'From' }) as HTMLSelectElement
    expect([...from.options].map((o) => o.textContent)).toEqual(['v2 · Published · Live', 'v1 · Published'])
    expect(from.value).toBe('1')
    expect((screen.getByRole('combobox', { name: 'To' }) as HTMLSelectElement).value).toBe('2')
    const caption = screen.getByTestId('kb-compare-caption')
    expect(caption).toHaveTextContent('v1 (Published) → v2 (Published)')
    expect(within(caption).getByRole('link', { name: 'v1' })).toHaveAttribute('href', '/kb/KB0000003/revisions/1')
    expect(screen.getByText('2 fields changed: Summary, Cause.')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Summary', 'Cause'])
    expect(screen.getByText('Unchanged: Title, Category, Applies to, Symptoms, Resolution, Note.')).toBeInTheDocument()
    expect(screen.getByText('No coffee.')).toBeInTheDocument()
    // Both revisions and the history page, each once.
    expect(api(calls).map((c) => c.url).sort()).toEqual([
      '/api/kb/articles/KB0000003/revisions',
      '/api/kb/articles/KB0000003/revisions/1',
      '/api/kb/articles/KB0000003/revisions/2',
    ])
  })

  it('AC-001-64 removed and added paragraphs use del and ins with signs and hidden words', async () => {
    stub(['moderator'])
    const { container } = renderAt('/kb/KB0000003/compare?from=1&to=2')
    await screen.findByText('2 fields changed: Summary, Cause.')
    const dels = [...container.querySelectorAll('del')]
    const inss = [...container.querySelectorAll('ins')]
    expect(dels.map((d) => d.textContent)).toEqual(['−Removed: Coffee.', '−Removed: No tea either.'])
    expect(inss.map((d) => d.textContent)).toEqual(['+Added: More coffee.', '+Added: The kettle broke.'])
    expect(dels[0].querySelector('.sr-only')).toHaveTextContent('Removed:')
    expect(inss[0].querySelector('.sr-only')).toHaveTextContent('Added:')
    expect(dels[0]).toHaveClass('line-through')
    expect(inss[0]).toHaveClass('underline')
  })

  it('AC-001-64 Compare goes to the chosen from and to', async () => {
    const calls = stub(['employee'])
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    await screen.findByText('2 fields changed: Summary, Cause.')
    const before = api(calls).length
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'From' }), '2')
    expect(api(calls).length).toBe(before)
    await userEvent.click(screen.getByRole('button', { name: 'Compare' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/kb/KB0000003/compare?from=2&to=2')
    expect(await screen.findByText('No differences.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  })

  it('AC-001-64 a deleted side shows the deleted line and no fields', async () => {
    REVS['5'] = { ...V1, revision: 5, status: 'rejected', contentDeleted: true, title: '', cause: '' }
    stub(['employee'])
    renderAt('/kb/KB0000003/compare?from=5&to=2')
    expect(await screen.findByText("The text of v5 was deleted 30 days after it wasn't approved, so it can't be compared.")).toBeInTheDocument()
    expect(screen.getByTestId('kb-compare-caption')).toHaveTextContent('v5 (Not approved) → v2 (Published)')
    // v5 isn't in the first page of history, so it's added to the selects.
    expect([...(screen.getByRole('combobox', { name: 'From' }) as HTMLSelectElement).options].map((o) => o.value)).toEqual(['5', '2', '1'])
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(screen.queryByText(/fields changed|No differences|Unchanged/)).not.toBeInTheDocument()
    delete REVS['5']
  })

  it('AC-001-64 renders revision text as text, not markup', async () => {
    REVS['3'] = { ...V2, revision: 3, live: false, cause: '<img src=x onerror=alert(1)>\n\nhttps://example.com' }
    stub(['employee'])
    const { container } = renderAt('/kb/KB0000003/compare?from=1&to=3')
    expect(await screen.findByText('<img src=x onerror=alert(1)>', { exact: false })).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(screen.queryByRole('link', { name: /example\.com/ })).not.toBeInTheDocument()
    delete REVS['3']
  })

  for (const desktop of [true, false]) {
    it(`AC-001-64 has no axe violations, in both themes (desktop ${desktop})`, async () => {
      vi.stubGlobal('innerWidth', desktop ? 1280 : 375)
      stub(['employee'])
      const { container } = renderAt('/kb/KB0000003/compare?from=1&to=2')
      await screen.findByText('2 fields changed: Summary, Cause.')
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark)
        expect((await axe(container)).violations).toEqual([])
      }
      document.documentElement.classList.remove('dark')
    })
  }

  it('AC-001-67 loading, error with Retry', async () => {
    let fail = true
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    stub(['employee'], async (url, init) => {
      await gate
      return fail ? json(500, {}) : defaults(url, init)
    })
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    expect(await screen.findByTestId('kb-compare-skeleton')).toHaveAttribute('aria-busy', 'true')
    release()
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load this page.")
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('2 fields changed: Summary, Cause.')).toBeInTheDocument()
  })

  it('AC-001-67 an invisible revision on either side shows Revision not found and nothing of the other', async () => {
    for (const path of ['/kb/KB0000003/compare?from=9&to=2', '/kb/KB0000003/compare?from=2&to=9']) {
      stub(['employee'])
      const { unmount } = renderAt(path)
      expect(await screen.findByRole('heading', { name: 'Revision not found' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Back to the article' })).toHaveAttribute('href', '/kb/KB0000003')
      expect(screen.queryByText(/coffee/i)).not.toBeInTheDocument()
      expect(screen.queryByText(/Human will not boot/)).not.toBeInTheDocument()
      unmount()
    }
  })

  it('AC-001-67 malformed from or to shows Revision not found without echoing it', async () => {
    for (const path of [
      '/kb/KB0000003/compare?from=1',
      '/kb/KB0000003/compare?to=1',
      '/kb/KB0000003/compare?from=<b>x</b>&to=2',
      '/kb/KB0000003/compare?from=1&to=1234567890',
      '/kb/<script>/compare?from=1&to=2',
    ]) {
      const calls = stub(['employee'])
      const { unmount } = renderAt(path)
      expect(await screen.findByRole('heading', { name: 'Revision not found' })).toBeInTheDocument()
      expect(api(calls)).toEqual([])
      expect(screen.getByRole('main')).not.toHaveTextContent(/<b>|1234567890|<script>/)
      unmount()
    }
  })

  it('AC-001-67 signed out or without a role, the page calls nothing', async () => {
    let calls = stub(null)
    const { unmount } = renderAt('/kb/KB0000003/compare?from=1&to=2')
    expect(await screen.findByText('Sign in to edit the Knowledge Base.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toContain(encodeURIComponent('/kb/KB0000003/compare'))
    expect(api(calls)).toEqual([])
    unmount()
    calls = stub(['user'])
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    expect(await screen.findByRole('heading', { name: "You don't have access to this." })).toBeInTheDocument()
    expect(api(calls)).toEqual([])
  })

  it('AC-001-67 an Admin reads it', async () => {
    stub(['admin'])
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    expect(await screen.findByText('2 fields changed: Summary, Cause.')).toBeInTheDocument()
  })

  it('AC-001-67 a new from or to aborts the requests in flight', async () => {
    const signals: AbortSignal[] = []
    stub(['employee'], (url, init) => {
      if (url.endsWith('/revisions/1')) {
        signals.push(init!.signal!)
        return new Promise<Response>(() => {})
      }
      return defaults(url, init)
    })
    renderAt('/kb/KB0000003/compare?from=1&to=2')
    await waitFor(() => expect(signals).toHaveLength(1))
    await userEvent.click(screen.getByRole('button', { name: 'go' }))
    expect(signals[0].aborted).toBe(true)
    expect(await screen.findByText('No differences.')).toBeInTheDocument()
  })

  it('AC-001-67 leading zeros in from or to are replaced by the canonical URL', async () => {
    for (const [path, canonical] of [
      ['/kb/KB0000003/compare?from=01&to=2', '/kb/KB0000003/compare?from=1&to=2'],
      ['/kb/KB0000003/compare?from=1&to=000000002', '/kb/KB0000003/compare?from=1&to=2'],
      ['/kb/KB0000003/compare?from=002&to=002', '/kb/KB0000003/compare?from=2&to=2'],
    ]) {
      const calls = stub(['employee'])
      const { unmount } = renderAt(path)
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(canonical))
      expect(await screen.findByRole('heading', { level: 1, name: 'Compare versions' })).toBeInTheDocument()
      expect(api(calls).map((c) => c.url)).not.toContainEqual(expect.stringMatching(/\/revisions\/0/))
      unmount()
    }
  })

  it("AC-001-67 from or to that isn't 1 to 9 digits shows Revision not found and calls nothing", async () => {
    for (const path of [
      '/kb/KB0000003/compare?from=-1&to=2',
      '/kb/KB0000003/compare?from=1.0&to=2',
      '/kb/KB0000003/compare?from=1e3&to=2',
      '/kb/KB0000003/compare?from=%201&to=2',
      '/kb/KB0000003/compare?from=1&to=%EF%BC%91',
      '/kb/KB0000003/compare?from=1&to=',
      '/kb/KB0000003/compare?from=0001234567890&to=1',
    ]) {
      const calls = stub(['employee'])
      const { unmount } = renderAt(path)
      expect(await screen.findByRole('heading', { name: 'Revision not found' })).toBeInTheDocument()
      expect(api(calls)).toEqual([])
      expect(screen.getByTestId('where').textContent).toBe(path)
      unmount()
    }
  })

  it('AC-001-64 the removed sign has no dead no-underline class and keeps the hidden word', async () => {
    stub(['employee'])
    const { container } = renderAt('/kb/KB0000003/compare?from=1&to=2')
    await screen.findByText('2 fields changed: Summary, Cause.')
    for (const del of container.querySelectorAll('del')) {
      const sign = del.querySelector('[aria-hidden="true"]')
      expect(sign).toHaveTextContent('−')
      expect(sign).not.toHaveClass('no-underline')
      expect(del.querySelector('.sr-only')).toHaveTextContent('Removed:')
    }
  })
})
