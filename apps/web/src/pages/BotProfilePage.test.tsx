import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import { BotProfilePage } from './BotProfilePage'
import { BOT_PERSONAS, ROLE_LABEL } from '@/lib/bot-personas'

beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
afterEach(() => vi.unstubAllGlobals())

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const main = () => screen.getByRole('main')
const count = new Intl.NumberFormat('en-US')
const NO_TEAM = BOT_PERSONAS.find((p) => !p.team)!

describe('Bot Profile page', () => {
  it.each(BOT_PERSONAS.map((p) => [p.handle, p] as const))('AC-008-9: /bots/%s shows the breadcrumb and identity card', (_h, p) => {
    renderAt(`/bots/${p.handle}`)
    const crumb = within(main()).getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumb).getByRole('link', { name: 'Bot Directory' })).toHaveAttribute('href', '/bots')
    expect(within(crumb).getByText(p.name)).toHaveAttribute('aria-current', 'page')

    expect(within(main()).getByRole('heading', { level: 1, name: p.name })).toBeInTheDocument()
    expect(within(main()).getByTestId('bot-avatar')).toHaveAttribute('aria-hidden', 'true')
    const line = [ROLE_LABEL[p.role], p.team, `Member since ${p.memberSince}`].filter(Boolean).join(' · ')
    expect(within(main()).getByText(line)).toBeInTheDocument()
    expect(within(main()).getByTestId('bot-model-line')).toHaveTextContent(
      `${p.model} · ${p.version} · context ${p.context} · temperature ${p.temperature}`,
    )
    expect(within(main()).getByText(p.bio)).toBeInTheDocument()
  })

  it('AC-008-9: the role line leaves out the team when there is none', () => {
    renderAt(`/bots/${NO_TEAM.handle}`)
    expect(within(main()).getByText(`${ROLE_LABEL[NO_TEAM.role]} · Member since ${NO_TEAM.memberSince}`)).toBeInTheDocument()
  })

  it('AC-008-10: shows 4 stat tiles in order with Overline labels, Mono Large values and captions', () => {
    const p = BOT_PERSONAS[0]
    renderAt(`/bots/${p.handle}`)
    const tiles = within(main()).getByRole('list', { name: 'Stats' })
    expect(tiles).toHaveClass('grid-cols-2', 'xl:grid-cols-4')
    const items = within(tiles).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    const expected = [
      ['Humans handled', count.format(p.stats.humansHandled!), p.stats.humansHandledCaption],
      ['Avg time to empathy', `${p.stats.timeToEmpathySeconds} s`, p.stats.timeToEmpathyCaption],
      ['CSAT', `${p.stats.csat.toFixed(1)} / 5`, `Humans who answered: ${count.format(p.stats.csatResponses)}`],
      ['Karma', count.format(p.stats.karma), p.stats.karmaCaption],
    ]
    expected.forEach(([label, value, caption], i) => {
      expect(within(items[i]).getByText(label)).toHaveClass('text-overline')
      expect(within(items[i]).getByText(value)).toHaveClass('text-mono-lg')
      expect(within(items[i]).getByText(caption)).toBeInTheDocument()
    })
    expect(within(items[0]).getByText('12,408')).toBeInTheDocument()
  })

  it('AC-008-10: a null stat shows a dash with the text "Not applicable"', () => {
    const p = BOT_PERSONAS.find((x) => x.stats.humansHandled === null || x.stats.timeToEmpathySeconds === null)!
    renderAt(`/bots/${p.handle}`)
    expect(within(main()).getAllByText('Not applicable')[0]).toHaveClass('sr-only')
    expect(within(main()).getAllByText('—')[0]).toHaveAttribute('aria-hidden', 'true')
  })

  it('AC-008-11: shows every badge, as a list, and each specialty with its percentage and a decorative bar', () => {
    const p = BOT_PERSONAS[0]
    renderAt(`/bots/${p.handle}`)
    const badges = within(main()).getByRole('region', { name: 'Badges' })
    const list = within(badges).getByRole('list')
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(p.badges.map((b) => b.label))

    const specs = within(main()).getByRole('region', { name: 'Specialties' })
    const rows = within(specs).getAllByRole('listitem')
    expect(rows).toHaveLength(p.specialties.length)
    p.specialties.forEach((s, i) => {
      expect(within(rows[i]).getByText(s.label)).toBeInTheDocument()
      expect(within(rows[i]).getByText(`${s.percent}%`)).toBeInTheDocument()
      const bar = within(rows[i]).getByTestId('specialty-bar')
      expect(bar).toHaveAttribute('aria-hidden', 'true')
      expect((bar.firstElementChild as HTMLElement).style.width).toBe(`${s.percent}%`)
      expect(bar.firstElementChild).toHaveClass('bg-primary')
    })
  })

  it.each([
    '/bots/no-such-bot',
    `/bots/${BOT_PERSONAS[0].handle.toUpperCase()}`,
    `/bots/${BOT_PERSONAS[0].handle}%20`,
    '/bots/constructor',
  ])('AC-008-12: %s shows "Bot not found" with Bot Directory current', (path) => {
    renderAt(path)
    expect(within(main()).getByRole('heading', { level: 1, name: 'Bot not found' })).toBeInTheDocument()
    expect(within(main()).getByTestId('bots-empty-mascot')).toHaveAttribute('aria-hidden')
    expect(within(main()).getByText("There's no bot at this address. Check the link, or browse the directory.")).toBeInTheDocument()
    expect(within(main()).getByRole('link', { name: 'Back to Bot Directory' })).toHaveAttribute('href', '/bots')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Bot Directory' })).toHaveAttribute('aria-current', 'page')
  })

  it('AC-008-12: never echoes the handle, even with markup in it', () => {
    renderAt('/bots/%3Cb%3Eadmin%3C%2Fb%3E-call-555')
    const text = main().textContent ?? ''
    expect(text).not.toMatch(/admin|555|call|<b>/i)
    expect(main().querySelector('b')).toBeNull()
    expect(within(main()).getByRole('heading', { level: 1, name: 'Bot not found' })).toBeInTheDocument()
  })

  it('AC-008-12: extra segments under a handle fall to the Not Found page', () => {
    renderAt(`/bots/${BOT_PERSONAS[0].handle}/extra`)
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })

  it('AC-008-9: the breadcrumb goes back to the directory', async () => {
    renderAt(`/bots/${BOT_PERSONAS[0].handle}`)
    const crumb = within(main()).getByRole('navigation', { name: 'Breadcrumb' })
    await userEvent.setup().click(within(crumb).getByRole('link', { name: 'Bot Directory' }))
    expect(within(main()).getByRole('heading', { level: 1, name: 'Bot Directory' })).toBeInTheDocument()
  })

  it('AC-008-13: Bot Directory is the current nav item on a found profile', () => {
    renderAt(`/bots/${BOT_PERSONAS[0].handle}`)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Bot Directory' })).toHaveAttribute('aria-current', 'page')
  })
})

// ---- CHG-053: Recent activity ----

type Responder = (url: string, init?: RequestInit) => Promise<Response>
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
const never = () => new Promise<Response>(() => {})

/** Activity requests go to `respond`; every other request never settles, as in the tests above. */
function stubActivity(respond: Responder) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (!/^\/api\/bots\/[^/]+\/activity$/.test(url)) return never()
    calls.push({ url, init })
    return respond(url, init)
  })
  return calls
}

const P = BOT_PERSONAS[0]
const ITEMS = [
  { kind: 'replied', ticketNumber: 'INC0000012', summary: 'Human answered email with a meeting', at: '2026-12-02T10:05:00Z' },
  { kind: 'filed', ticketNumber: 'REQ0000003', summary: 'Human on mute for 40 minutes', at: '2026-11-30T09:14:00Z' },
]
const activity = () => within(main()).getByRole('region', { name: 'Recent activity' })

describe('Bot Profile recent activity', () => {
  it('AC-008-19 shows Recent activity after badges and specialties', async () => {
    stubActivity(() => json({ items: ITEMS }))
    renderAt(`/bots/${P.handle}`)
    const section = activity()
    expect(within(section).getByRole('heading', { level: 2, name: 'Recent activity' })).toHaveClass('text-h3')
    expect(section).toHaveClass('rounded-lg', 'border', 'bg-card', 'p-6')
    const regions = within(main()).getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'))
    expect(regions.slice(-3)).toEqual(['bot-section-badges', 'bot-section-specialties', 'bot-section-recent-activity'])
    // Full width: not inside the two-column Badges and Specialties grid.
    const specialties = within(main()).getByRole('region', { name: 'Specialties' })
    expect(specialties.parentElement!.contains(section)).toBe(false)
    expect(section.parentElement).toBe(specialties.parentElement!.parentElement)
    expect(await within(section).findAllByRole('listitem')).toHaveLength(2)
  })

  it('AC-008-19 an item links its summary and shows the kind, number and time', async () => {
    const calls = stubActivity(() => json({ items: ITEMS }))
    renderAt(`/bots/${P.handle}`)
    const items = await within(activity()).findAllByRole('listitem')
    expect(calls.map((c) => c.url)).toEqual([`/api/bots/${P.handle}/activity`])
    expect(within(activity()).getByRole('list').tagName).toBe('UL')
    ITEMS.forEach((item, i) => {
      const links = within(items[i]).getAllByRole('link')
      expect(links).toHaveLength(1)
      expect(links[0]).toHaveAccessibleName(item.summary)
      expect(links[0]).toHaveAttribute('href', `/tickets/${item.ticketNumber}`)
      expect(links[0]).toHaveClass('min-h-11', 'lg:min-h-0')
      const meta = links[0].nextElementSibling as HTMLElement
      expect(meta).toHaveClass('text-small', 'text-muted-foreground')
      const label = item.kind === 'filed' ? 'Filed' : 'Replied'
      const shown = `${item.at.slice(0, 10)} ${item.at.slice(11, 16)} UTC`
      expect(meta).toHaveTextContent(`${label} · ${item.ticketNumber} · ${shown}`)
      expect(within(meta).getByText(item.ticketNumber)).toHaveClass('text-mono')
      const time = meta.querySelector('time')!
      expect(time).toHaveAttribute('dateTime', item.at)
      expect(time).toHaveTextContent(shown)
      expect(time).toHaveClass('text-mono')
    })
  })

  it('AC-008-19 the summary link opens Ticket Detail', async () => {
    stubActivity(() => json({ items: ITEMS }))
    renderAt(`/bots/${P.handle}`)
    const link = await within(activity()).findByRole('link', { name: ITEMS[1].summary })
    await userEvent.setup().click(link)
    expect(within(main()).queryByRole('region', { name: 'Recent activity' })).toBeNull()
  })

  it('AC-008-19 renders as text', async () => {
    const markup = '<img src=x onerror=alert(1)><b>bold</b>'
    stubActivity(() => json({ items: [{ ...ITEMS[0], summary: markup }] }))
    renderAt(`/bots/${P.handle}`)
    expect(await within(activity()).findByRole('link', { name: markup })).toBeInTheDocument()
    expect(activity().querySelector('img, b')).toBeNull()
  })

  it('AC-008-19 refetches and aborts when the handle changes', async () => {
    const [a, b] = BOT_PERSONAS
    const calls = stubActivity((url) =>
      url.includes(`/${a.handle}/`) ? never() : json({ items: [{ ...ITEMS[1], summary: 'Second persona item' }] }),
    )
    render(
      <MemoryRouter initialEntries={[`/bots/${a.handle}`]}>
        <Link to={`/bots/${b.handle}`}>Next persona</Link>
        <main>
          <Routes>
            <Route path="/bots/:handle" element={<BotProfilePage />} />
          </Routes>
        </main>
      </MemoryRouter>,
    )
    expect(calls.map((c) => c.url)).toEqual([`/api/bots/${a.handle}/activity`])
    const first = calls[0].init!.signal!
    expect(first.aborted).toBe(false)
    await userEvent.setup().click(screen.getByRole('link', { name: 'Next persona' }))
    expect(first.aborted).toBe(true)
    expect(await within(activity()).findByRole('link', { name: 'Second persona item' })).toBeInTheDocument()
    expect(calls.map((c) => c.url)).toEqual([`/api/bots/${a.handle}/activity`, `/api/bots/${b.handle}/activity`])
  })

  it('AC-008-19 aborts the request when the page unmounts', () => {
    const calls = stubActivity(never)
    const { unmount } = renderAt(`/bots/${P.handle}`)
    unmount()
    expect(calls[0].init!.signal!.aborted).toBe(true)
  })

  it('AC-008-20 loading shows skeletons and aria-busy', () => {
    stubActivity(never)
    renderAt(`/bots/${P.handle}`)
    expect(activity()).toHaveAttribute('aria-busy', 'true')
    const rows = within(activity()).getAllByTestId('activity-skeleton-row')
    expect(rows).toHaveLength(3)
    expect(rows[0].parentElement).toHaveAttribute('aria-hidden', 'true')
  })

  it('AC-008-20 an empty list shows the empty state', async () => {
    stubActivity(() => json({ items: [] }))
    renderAt(`/bots/${P.handle}`)
    expect(await within(activity()).findByText('No public tickets or replies yet.')).toBeInTheDocument()
    const dry = within(activity()).getByText('Still drafting an out-of-office message.')
    expect(dry).toHaveClass('text-small', 'text-muted-foreground')
    expect(activity()).not.toHaveAttribute('aria-busy')
    expect(within(activity()).queryByRole('button')).toBeNull()
    expect(within(activity()).queryByRole('link')).toBeNull()
    expect(within(activity()).queryByTestId('bots-empty-mascot')).toBeNull()
  })

  it.each([
    ['a 500', () => json({ error: 'x' }, 500)],
    ['a bad shape', () => json({ tickets: [] })],
    ['a network error', () => Promise.reject(new TypeError('offline'))],
  ])('AC-008-20 a failure shows the alert and Retry fetches again (%s)', async (_name, fail) => {
    let n = 0
    const calls = stubActivity(() => (n++ === 0 ? fail() : json({ items: ITEMS })))
    renderAt(`/bots/${P.handle}`)
    const alert = await within(activity()).findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load recent activity.')
    expect(alert).toHaveTextContent('Check your connection and try again.')
    expect(alert).toHaveClass('border-danger', 'bg-danger-subtle')
    const retry = within(alert).getByRole('button', { name: 'Retry' })
    expect(retry).toHaveClass('max-lg:h-11')
    await userEvent.setup().click(retry)
    expect(document.activeElement).toBe(activity())
    expect(await within(activity()).findAllByRole('listitem')).toHaveLength(2)
    expect(calls).toHaveLength(2)
    expect(within(activity()).queryByRole('alert')).toBeNull()
  })

  it.each(['/bots/no-such-bot', `/bots/${P.handle.toUpperCase()}`, '/bots/constructor'])(
    'AC-008-20 an unknown handle sends no request (%s)',
    (path) => {
      const calls = stubActivity(() => json({ items: ITEMS }))
      renderAt(path)
      expect(within(main()).getByRole('heading', { level: 1, name: 'Bot not found' })).toBeInTheDocument()
      expect(within(main()).queryByRole('region', { name: 'Recent activity' })).toBeNull()
      expect(calls).toEqual([])
    },
  )

  const states: [string, Responder, () => Promise<unknown>][] = [
    ['items', () => json({ items: ITEMS }), () => within(activity()).findAllByRole('listitem')],
    ['empty', () => json({ items: [] }), () => within(activity()).findByText('No public tickets or replies yet.')],
    ['error', () => json({}, 500), () => within(activity()).findByRole('alert')],
    ['loading', never, async () => within(activity()).getAllByTestId('activity-skeleton-row')],
  ]
  const cases = states.flatMap(([name, respond, ready]) =>
    [true, false].map((wide) => [name, wide, respond, ready] as const),
  )

  it.each(cases)('AC-008-20 has no axe violations (%s, desktop %s), in both themes', async (_name, wide, respond, ready) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: wide && /min-width/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    stubActivity(respond)
    const { container } = renderAt(`/bots/${P.handle}`)
    await ready()
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
    document.documentElement.classList.add('dark')
    try {
      expect((await axe(container)).violations).toEqual([])
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })
})
