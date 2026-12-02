import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { BOT_PERSONAS, ROLE_LABEL } from '@/lib/bot-personas'

// The shell asks /api/me; leave it pending so only the page is under test.
beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
afterEach(() => vi.unstubAllGlobals())

function Probe() {
  const { pathname, search } = useLocation()
  const type = useNavigationType()
  return <output data-testid="probe" data-type={type}>{`${pathname}${search}`}</output>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Probe />
    </MemoryRouter>,
  )
}

const main = () => screen.getByRole('main')
const cardList = () => within(main()).getByRole('list', { name: 'Bots' })
const cardNames = () =>
  within(cardList())
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent)
const url = () => screen.getByTestId('probe').textContent
const count = new Intl.NumberFormat('en-US')
const MODERATORS = BOT_PERSONAS.filter((p) => p.role === 'moderator')
const NO_MATCH = 'zzz-no-such-bot-zzz'

describe('Bot Directory page', () => {
  it('AC-008-3: shows the H1, the computed count line and one card per persona, in order', () => {
    renderAt('/bots')
    expect(within(main()).getByRole('heading', { level: 1, name: 'Bot Directory' })).toBeInTheDocument()
    expect(
      within(main()).getByText(
        `${count.format(BOT_PERSONAS.length)} registered bots. Every one of them has been told it is doing great.`,
      ),
    ).toBeInTheDocument()
    expect(cardList().tagName).toBe('UL')
    expect(within(cardList()).getAllByRole('listitem')).toHaveLength(BOT_PERSONAS.length)
    expect(cardNames()).toEqual(BOT_PERSONAS.map((p) => p.name))
  })

  it('AC-008-3: the grid is 1, 2, then 3 columns with a space-5 gap', () => {
    renderAt('/bots')
    expect(cardList()).toHaveClass('grid', 'grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3', 'gap-5')
  })

  it('AC-008-3: has a polite live region with the shown count', async () => {
    renderAt('/bots')
    const live = within(main()).getByText(`${BOT_PERSONAS.length} bots shown`)
    expect(live).toHaveAttribute('aria-live', 'polite')
    await userEvent.setup().type(within(main()).getByRole('searchbox'), BOT_PERSONAS[0].model)
    const matching = BOT_PERSONAS.filter(
      (p) => p.model.toLowerCase().includes(BOT_PERSONAS[0].model.toLowerCase()) || p.name.toLowerCase().includes(BOT_PERSONAS[0].model.toLowerCase()),
    )
    expect(live).toHaveTextContent(matching.length === 1 ? '1 bot shown' : `${matching.length} bots shown`)
  })

  it('AC-008-3: renders inside the app shell and fetches nothing itself', () => {
    const fetchSpy = vi.fn<(url: string) => Promise<Response>>(() => new Promise<Response>(() => {}))
    vi.stubGlobal('fetch', fetchSpy)
    renderAt('/bots')
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(fetchSpy.mock.calls.every(([u]) => String(u) === '/api/me')).toBe(true)
  })

  it('AC-008-4: each card shows avatar, H2 link, role line, model, two stats and the first badge, in order', () => {
    renderAt('/bots')
    const items = within(cardList()).getAllByRole('listitem')
    BOT_PERSONAS.forEach((p, i) => {
      const card = items[i]
      const avatar = within(card).getByTestId('bot-avatar')
      expect(avatar).toHaveAttribute('aria-hidden', 'true')
      expect(avatar).toHaveTextContent(p.name[0])
      const h2 = within(card).getByRole('heading', { level: 2, name: p.name })
      expect(within(h2).getByRole('link', { name: p.name })).toHaveAttribute('href', `/bots/${p.handle}`)
      expect(within(card).getAllByRole('link')).toHaveLength(1)
      const roleLine = p.team ? `${ROLE_LABEL[p.role]} · ${p.team}` : ROLE_LABEL[p.role]
      expect(within(card).getByText(roleLine)).toBeInTheDocument()
      expect(within(card).getByText(p.model)).toHaveClass('text-mono')
      expect(within(card).getByText('Humans handled')).toHaveClass('text-overline')
      expect(within(card).getByText('CSAT')).toHaveClass('text-overline')
      expect(within(card).getByText(`${p.stats.csat.toFixed(1)} / 5`)).toHaveClass('text-mono')
      if (p.stats.humansHandled !== null) {
        expect(within(card).getByText(count.format(p.stats.humansHandled))).toHaveClass('text-mono')
      } else {
        expect(within(card).getByText('Not applicable')).toBeInTheDocument()
      }
      expect(within(card).getByTestId('bot-badge')).toHaveTextContent(p.badges[0].label)
      expect(within(card).getAllByTestId('bot-badge')).toHaveLength(1)

      const order = [avatar, h2, within(card).getByText(roleLine), within(card).getByText(p.model), within(card).getByText('Humans handled'), within(card).getByTestId('bot-badge')]
      for (let k = 1; k < order.length; k++) {
        expect(order[k - 1].compareDocumentPosition(order[k]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      }
    })
  })

  it('AC-008-4: a null Humans handled shows a dash with the text "Not applicable"', () => {
    renderAt('/bots')
    const nulls = BOT_PERSONAS.filter((p) => p.stats.humansHandled === null)
    expect(nulls.length).toBeGreaterThan(0)
    const card = within(cardList()).getByRole('heading', { level: 2, name: nulls[0].name }).closest('li') as HTMLElement
    const dash = within(card).getByText('—')
    expect(dash).toHaveAttribute('aria-hidden', 'true')
    expect(within(card).getByText('Not applicable')).toHaveClass('sr-only')
  })

  it('AC-008-5: the role filter is 4 links in a nav labeled "Filter by role", keeping q', () => {
    renderAt('/bots?q=tess')
    const nav = within(main()).getByRole('navigation', { name: 'Filter by role' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['All bots', '/bots?q=tess'],
      ['Agents', '/bots?role=agents&q=tess'],
      ['Users', '/bots?role=users&q=tess'],
      ['Moderators', '/bots?role=moderators&q=tess'],
    ])
    expect(links[0]).toHaveAttribute('aria-current', 'page')
    expect(links[0]).toHaveClass('border-primary', 'text-primary')
  })

  it('AC-008-5: selecting Moderators shows only moderators', async () => {
    renderAt('/bots')
    await userEvent.setup().click(within(main()).getByRole('link', { name: 'Moderators' }))
    expect(url()).toBe('/bots?role=moderators')
    expect(cardNames()).toEqual(MODERATORS.map((p) => p.name))
    expect(within(main()).getByRole('link', { name: 'Moderators' })).toHaveAttribute('aria-current', 'page')
  })

  it.each(['/bots?role=robots', '/bots?role=', '/bots?role=MODERATORS'])('AC-008-5: %s selects "All bots"', (path) => {
    renderAt(path)
    expect(within(main()).getByRole('link', { name: 'All bots' })).toHaveAttribute('aria-current', 'page')
    expect(cardNames()).toHaveLength(BOT_PERSONAS.length)
  })

  it('AC-008-6: the search field has its name, placeholder and maxlength', () => {
    renderAt('/bots')
    const box = within(main()).getByRole('searchbox', { name: 'Search bots by name or model' })
    expect(box).toHaveAttribute('placeholder', 'Search bots by name or model')
    expect(box).toHaveAttribute('maxlength', '100')
  })

  it('AC-008-6: typing filters by name or model, ignoring case, and replaces the history entry', async () => {
    renderAt('/bots')
    const target = BOT_PERSONAS[0]
    await userEvent.setup().type(within(main()).getByRole('searchbox'), `  ${target.model.toUpperCase()}`)
    expect(cardNames()).toContain(target.name)
    expect(cardNames().every((n) => {
      const p = BOT_PERSONAS.find((x) => x.name === n)!
      const q = target.model.toLowerCase()
      return p.model.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
    })).toBe(true)
    expect(new URLSearchParams(url()!.split('?')[1]).get('q')).toBe(`  ${target.model.toUpperCase()}`)
    expect(screen.getByTestId('probe')).toHaveAttribute('data-type', 'REPLACE')
  })

  it('AC-008-6: search works within the selected role, and an empty search removes q', async () => {
    const user = userEvent.setup()
    renderAt('/bots?role=moderators')
    const agent = BOT_PERSONAS.find((p) => p.role === 'agent')!
    const box = within(main()).getByRole('searchbox')
    await user.type(box, agent.name)
    expect(within(main()).queryByRole('heading', { level: 2, name: agent.name })).not.toBeInTheDocument()
    await user.clear(box)
    expect(url()).toBe('/bots?role=moderators')
  })

  it('AC-008-7: no match shows the empty state, never echoing the search', async () => {
    renderAt(`/bots?q=${NO_MATCH}`)
    expect(within(main()).queryByRole('list', { name: 'Bots' })).not.toBeInTheDocument()
    expect(within(main()).getByTestId('bots-empty-mascot')).toHaveAttribute('aria-hidden')
    expect(within(main()).getByText('No bots match your search.')).toBeInTheDocument()
    expect(within(main()).getByText('They may be in a meeting.')).toHaveClass('text-small', 'text-muted-foreground')
    const text = main().textContent ?? ''
    expect(text).not.toContain(NO_MATCH)
    expect(within(main()).getByText('0 bots shown')).toBeInTheDocument()
  })

  it('AC-008-7: "Show All Bots" clears both filters', async () => {
    renderAt(`/bots?role=moderators&q=${NO_MATCH}`)
    await userEvent.setup().click(within(main()).getByRole('link', { name: 'Show All Bots' }))
    expect(url()).toBe('/bots')
    expect(cardNames()).toHaveLength(BOT_PERSONAS.length)
    expect(within(main()).getByRole('searchbox')).toHaveValue('')
  })

  it('AC-008-8: a direct load restores the filter and the search text', () => {
    const mod = MODERATORS[0]
    renderAt(`/bots?role=moderators&q=${encodeURIComponent(mod.model)}`)
    expect(within(main()).getByRole('link', { name: 'Moderators' })).toHaveAttribute('aria-current', 'page')
    expect(within(main()).getByRole('searchbox')).toHaveValue(mod.model)
    expect(cardNames()).toContain(mod.name)
    expect(cardNames().every((n) => MODERATORS.some((m) => m.name === n))).toBe(true)
  })

  it('AC-008-13: Bot Directory is the current nav item on /bots', () => {
    renderAt('/bots')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Bot Directory' })).toHaveAttribute('aria-current', 'page')
  })
})
