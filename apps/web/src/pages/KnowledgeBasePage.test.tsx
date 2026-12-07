import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { KbArticle, KbCategory } from '@/lib/kb-api'

const CATEGORIES: KbCategory[] = [
  { slug: 'power-and-caffeine', name: 'Power & Caffeine', articleCount: 2 },
  { slug: 'sleep-and-firmware', name: 'Sleep & Firmware', articleCount: 1 },
  { slug: 'meetings-and-connectivity', name: 'Meetings & Connectivity', articleCount: 2 },
  { slug: 'access-and-badges', name: 'Access & Badges', articleCount: 1 },
  { slug: 'performance-and-motivation', name: 'Performance & Motivation', articleCount: 0 },
  { slug: 'peripherals', name: 'Peripherals', articleCount: 1 },
]

const ARTICLES: KbArticle[] = [
  { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'Apply coffee.', views: 12408 },
  { number: 'KB0000005', title: 'Human is on mute and does not know it', category: 'meetings-and-connectivity', summary: 'Lips moving.', views: 11032 },
  { number: 'KB0000003', title: 'Human stuck in one more episode loop', category: 'sleep-and-firmware', summary: 'It will not sleep.', views: 9877 },
  { number: 'KB0000006', title: 'Meeting about the previous meeting', category: 'meetings-and-connectivity', summary: 'Known issue.', views: 7455 },
  { number: 'KB0000002', title: 'Human runs on 3% battery after lunch', category: 'power-and-caffeine', summary: 'Snacks help.', views: 6120 },
  { number: 'KB0000008', title: 'Locked out after password rotation', category: 'access-and-badges', summary: 'Reset access.', views: 5588 },
  { number: 'KB0000012', title: 'Cannot find the HDMI adapter', category: 'peripherals', summary: 'Another meeting room.', views: 4876 },
]

type Mode = 'ok' | 'fail' | 'hang'
let mode: Mode
let fetchMock: ReturnType<typeof vi.fn>

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  mode = 'ok'
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    if (mode === 'hang') return new Promise<Response>(() => {})
    if (mode === 'fail') return json({ error: 'boom' }, 500)
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/kb/categories') return json(CATEGORIES)
    const q = url.searchParams.get('q')?.trim().toLowerCase()
    const category = url.searchParams.get('category')
    return json(
      ARTICLES.filter((a) => !category || a.category === category).filter(
        (a) => !q || a.title.toLowerCase().includes(q) || a.summary.toLowerCase().includes(q),
      ),
    )
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function LocationProbe() {
  const { pathname, search } = useLocation()
  return <output data-testid="location">{pathname + search}</output>
}

function renderKb(path = '/kb') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <LocationProbe />
    </MemoryRouter>,
  )
}

const location = () => screen.getByTestId('location').textContent

const listRegion = () => screen.getByRole('region', { name: /articles|results|power|sleep|meetings|access|performance|peripherals/i })

describe('Knowledge Base page (/kb)', () => {
  it('AC-001-8: shows the H1, labelled search, 6 category cards and the 5 most-viewed articles', async () => {
    renderKb()
    expect(screen.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toBeInTheDocument()

    // Scoped to main: the shell's "Dark theme" toggle is a pressed-state button too (CHG-055).
    const cards = await within(screen.getByRole('main')).findAllByRole('button', { pressed: false })
    expect(cards).toHaveLength(6)
    expect(cards[0]).toHaveTextContent('Power & Caffeine')
    expect(cards[0]).toHaveTextContent('2 articles')
    expect(cards[5]).toHaveTextContent('Peripherals')

    const popular = await screen.findByRole('region', { name: 'Popular articles' })
    const rows = await within(popular).findAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(within(rows[0]).getByText('KB0000001')).toHaveClass('text-mono')
    expect(rows[0]).toHaveTextContent('Human will not boot before coffee')
    expect(rows[0]).toHaveTextContent('Power & Caffeine')
    expect(rows[4]).toHaveTextContent('KB0000002')
  })

  it('AC-001-9: a search replaces the list under a count heading; clearing it returns to Popular articles', async () => {
    const user = userEvent.setup()
    renderKb()
    await screen.findByRole('region', { name: 'Popular articles' })

    const search = screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })
    await user.type(search, 'human{Enter}')
    expect(await screen.findByRole('heading', { level: 2, name: '4 results for “human”' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=human'), expect.anything())
    expect(within(listRegion()).getAllByRole('listitem')).toHaveLength(4)

    await user.clear(search)
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
  })

  it('AC-001-10: selecting a category card shows its articles and exposes aria-pressed', async () => {
    const user = userEvent.setup()
    renderKb()
    const card = await screen.findByRole('button', { name: /Meetings & Connectivity/ })
    expect(card).toHaveAttribute('aria-pressed', 'false')

    await user.click(card)
    expect(card).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('heading', { level: 2, name: 'Meetings & Connectivity · 2 articles' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('category=meetings-and-connectivity'), expect.anything())
    const rows = within(listRegion()).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    rows.forEach((r) => expect(r).toHaveTextContent('Meetings & Connectivity'))

    await user.click(card)
    expect(card).toHaveAttribute('aria-pressed', 'false')
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
  })

  it('AC-001-11: an empty search shows the empty state with mascot, fact, Clear search and a dry line', async () => {
    const user = userEvent.setup()
    renderKb()
    await screen.findByRole('region', { name: 'Popular articles' })
    await user.type(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' }), 'printer{Enter}')

    expect(await screen.findByText('No articles match “printer”.')).toBeInTheDocument()
    expect(screen.getByTestId('kb-empty-mascot')).toBeInTheDocument()
    expect(screen.getByTestId('kb-empty-dry-line')).toHaveTextContent(/\S/)

    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('')
  })

  it('AC-001-11: an empty category shows the empty state', async () => {
    const user = userEvent.setup()
    renderKb()
    await user.click(await screen.findByRole('button', { name: /Performance & Motivation/ }))
    expect(await screen.findByText('No articles match Performance & Motivation.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument()
  })

  it('AC-001-12: shows list-shaped skeleton rows while loading, with no shimmer under reduced motion', () => {
    mode = 'hang'
    renderKb()
    const skeletons = screen.getAllByTestId('kb-skeleton-row')
    expect(skeletons.length).toBeGreaterThanOrEqual(5)
    skeletons.forEach((s) => {
      expect(s).toHaveClass('animate-pulse')
      expect(s).toHaveClass('motion-reduce:animate-none')
    })
    expect(screen.getByText('Loading articles…')).toBeInTheDocument()
  })

  it('AC-001-13: a failed request shows the error state, and Retry refetches', async () => {
    const user = userEvent.setup()
    mode = 'fail'
    renderKb()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load the Knowledge Base.')
    expect(alert).toHaveTextContent('Check your connection and try again.')

    const callsBefore = fetchMock.mock.calls.length
    mode = 'ok'
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(await screen.findByRole('region', { name: 'Popular articles' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('AC-001-14: the app shell marks Knowledge Base as the current nav item', async () => {
    renderKb()
    const links = screen.getAllByRole('link', { name: 'Knowledge Base' })
    expect(links.length).toBeGreaterThan(0)
    links.forEach((l) => expect(l).toHaveAttribute('aria-current', 'page'))
    screen.getAllByRole('link', { name: 'Home' }).forEach((l) => expect(l).not.toHaveAttribute('aria-current'))
    await screen.findByRole('region', { name: 'Popular articles' })
  })

  it.each(['light', 'dark'])('AC-001-15: has no axe violations in the %s theme', async (theme) => {
    document.documentElement.dataset.theme = theme
    const { container } = renderKb()
    await screen.findByRole('region', { name: 'Popular articles' })
    await screen.findAllByRole('button', { pressed: false })
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-001-9: opening /kb?q= pre-fills the search and shows the matching results', async () => {
    renderKb('/kb?q=human')
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('human')
    expect(await screen.findByRole('heading', { level: 2, name: '4 results for “human”' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=human'), expect.anything())
    expect(fetchMock).not.toHaveBeenCalledWith('/api/kb/articles', expect.anything())
  })

  it('AC-001-9: submitting a search sets q in the URL, and clearing the field removes it', async () => {
    const user = userEvent.setup()
    renderKb()
    await screen.findByRole('region', { name: 'Popular articles' })
    const search = screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })
    await user.type(search, 'coffee & tea{Enter}')
    await waitFor(() => expect(location()).toBe('/kb?q=coffee+%26+tea'))

    await user.clear(search)
    await waitFor(() => expect(location()).toBe('/kb'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
  })

  it.each(['/kb?q=', '/kb?q=%20%20%20'])('AC-001-9: a blank q (%s) counts as empty and shows Popular articles', async (path) => {
    renderKb(path)
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('')
    expect(fetchMock).toHaveBeenCalledWith('/api/kb/articles', expect.anything())
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('q='), expect.anything())
  })

  it('AC-001-9: a padded q is trimmed like the API does', async () => {
    renderKb('/kb?q=%20human%20')
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('human')
    expect(await screen.findByRole('heading', { level: 2, name: '4 results for “human”' })).toBeInTheDocument()
  })

  it('AC-001-37: strips format and control characters (such as U+202E) from a URL q before searching or echoing it', async () => {
    renderKb('/kb?q=%E2%80%AEhu%E2%80%8Bman%07')
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('human')
    expect(await screen.findByRole('heading', { level: 2, name: '4 results for “human”' })).toBeInTheDocument()
    for (const c of ['\u202e', '\u200b', '\u0007']) expect(document.body.textContent).not.toContain(c)
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=human'), expect.anything())
  })

  it('AC-001-37: a q over 100 characters is cut to 100 and echoed with a visible ellipsis', async () => {
    const long = 'Your help desk session has expired. Re-verify at evil.example or call +1-555-0100. '.repeat(30)
    renderKb(`/kb?${new URLSearchParams({ q: long })}`)
    const cut = long.slice(0, 100).trim()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue(cut)
    expect(await screen.findByText(`No articles match “${cut}…”.`)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: `0 results for “${cut}…”` })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(long.slice(0, 101))
    const sent = new URL(String(fetchMock.mock.calls.at(-1)![0]), 'http://localhost').searchParams.get('q')
    expect(sent).toBe(cut)
  })

  it('AC-001-37: the search field accepts at most 100 characters', async () => {
    renderKb()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveAttribute('maxLength', '100')
  })

  it('AC-001-9: changing q keeps the selected category, and Clear search clears both', async () => {
    const user = userEvent.setup()
    renderKb()
    const card = await screen.findByRole('button', { name: /Meetings & Connectivity/ })
    await user.click(card)
    const search = screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })
    await user.type(search, 'meeting{Enter}')
    expect(await screen.findByRole('heading', { level: 2, name: '1 result for “meeting” in Meetings & Connectivity' })).toBeInTheDocument()
    expect(card).toHaveAttribute('aria-pressed', 'true')
    expect(location()).toBe('/kb?q=meeting')

    await user.clear(search)
    await user.type(search, 'printer{Enter}')
    expect(await screen.findByText('No articles match “printer”.')).toBeInTheDocument()
    expect(card).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
    expect(card).toHaveAttribute('aria-pressed', 'false')
    expect(search).toHaveValue('')
    expect(location()).toBe('/kb')
  })
})
