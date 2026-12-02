import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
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
