import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { AppShell } from '@/components/app/AppShell'

function renderShell() {
  return render(
    <MemoryRouter>
      <AppShell active="/">
        <button type="button">Page action</button>
      </AppShell>
    </MemoryRouter>,
  )
}

async function openDrawer() {
  const user = userEvent.setup()
  renderShell()
  const menuButton = screen.getByRole('button', { name: 'Open menu' })
  await user.click(menuButton)
  const drawer = screen.getByRole('dialog', { name: 'Menu' })
  return { user, menuButton, drawer }
}

describe('AppShell nav drawer', () => {
  it('AC-002-5: moves focus into the drawer when it opens', async () => {
    const { drawer } = await openDrawer()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
  })

  it('AC-002-5: closes on Escape and returns focus to the menu button', async () => {
    const { user, menuButton } = await openDrawer()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: closes on a scrim click and returns focus to the menu button', async () => {
    const { user, menuButton } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-scrim'))
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: closes on the close button and returns focus to the menu button', async () => {
    const { user, menuButton, drawer } = await openDrawer()
    await user.click(drawer.querySelector('[data-drawer-close]') as HTMLElement)
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: traps focus inside the drawer with Tab and Shift+Tab', async () => {
    const { user, drawer } = await openDrawer()
    const links = drawer.querySelectorAll('a[href]')
    const last = links[links.length - 1] as HTMLElement
    last.focus()
    await user.tab()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: 'Page action' })).not.toHaveFocus()

    const first = drawer.querySelector('a[href], button') as HTMLElement
    first.focus()
    await user.tab({ shift: true })
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
  })

  it('AC-002-5: still closes on Escape after a click on the panel background', async () => {
    const { user, menuButton } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-panel'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: keeps Tab inside the drawer after a click on the panel background', async () => {
    const { user, drawer } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-panel'))
    await user.tab()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: 'Page action' })).not.toHaveFocus()
  })
})

describe('AppShell account area', () => {
  function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return handler(url, init)
    })
    return calls
  }
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  afterEach(() => vi.unstubAllGlobals())

  it('AC-003-9: shows "Sign in" while signed out, going to /sign-in with the current page', async () => {
    stubFetch(() => json(401, { error: "You're not signed in." }))
    render(
      <MemoryRouter initialEntries={['/kb?q=coffee']}>
        <AppShell active="/kb">page</AppShell>
      </MemoryRouter>,
    )
    const signIn = await screen.findByRole('link', { name: 'Sign in' })
    expect(signIn).toHaveAttribute('href', '/sign-in?returnTo=%2Fkb%3Fq%3Dcoffee')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('AC-003-10: shows the display name, role and "Sign out" while signed in', async () => {
    const calls = stubFetch((url) =>
      url === '/api/me'
        ? json(200, { name: 'Test Moderator', email: 'moderator@hhd.local', roles: ['user', 'moderator'] })
        : json(200, { logoutUrl: '/' }),
    )
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    renderShell()
    const banner = screen.getByRole('banner')
    expect(await within(banner).findByText('Test Moderator')).toBeInTheDocument()
    expect(within(banner).getByText('Moderator')).toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()

    await userEvent.setup().click(within(banner).getByRole('button', { name: 'Sign out' }))
    const logout = calls.find((c) => c.url === '/api/auth/logout')
    expect(logout?.init?.method).toBe('POST')
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  })
})

describe('AppShell nav list', () => {
  const ROUTED = [
    ['Home', '/'],
    ['Knowledge Base', '/kb'],
    ['Submit a Ticket', '/tickets/new'],
    ['Ticket Queue', '/tickets'],
    ['Status', '/status'],
    ['Bot Directory', '/bots'],
  ]
  const navLinks = (nav: HTMLElement) =>
    within(nav)
      .getAllByRole('link')
      .map((a) => [a.textContent, a.getAttribute('href')])

  beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
  afterEach(() => vi.unstubAllGlobals())

  it('AC-002-9: the sidebar lists only routed pages, in design-spec §4 order', () => {
    renderShell()
    const sidebar = screen.getByRole('navigation', { name: 'Main' })
    expect(navLinks(sidebar)).toEqual(ROUTED)
    expect(within(sidebar).queryByRole('link', { name: 'Built by Bots' })).not.toBeInTheDocument()
  })

  it('AC-002-9: the mobile drawer lists the same routed pages, in the same order', async () => {
    const { drawer } = await openDrawer()
    const nav = within(drawer).getByRole('navigation', { name: 'Main' })
    expect(navLinks(nav)).toEqual(ROUTED)
    expect(within(drawer).queryByRole('link', { name: 'Built by Bots' })).not.toBeInTheDocument()
  })

  it.each(ROUTED)('AC-002-9: the nav item %s (%s) leads to a routed page, not Not Found', (_label, href) => {
    render(
      <MemoryRouter initialEntries={[href]}>
        <AppRoutes />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument()
  })

  it.each(['/bots', '/bots?role=users', '/bots/no-such-bot'])('AC-008-13: Bot Directory is the current nav item on %s', (path) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    )
    const sidebar = screen.getByRole('navigation', { name: 'Main' })
    const current = within(sidebar).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current.map((a) => a.textContent)).toEqual(['Bot Directory'])
  })
})

describe('AppShell Moderation item', () => {
  const me = (roles: string[]) =>
    new Response(JSON.stringify({ name: 'Bot', email: 'bot@hhd.local', roles }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  afterEach(() => vi.unstubAllGlobals())

  it('AC-009-14: shows Moderation right after Ticket Queue for a moderator', async () => {
    vi.stubGlobal('fetch', async () => me(['moderator']))
    renderShell()
    const sidebar = screen.getByRole('navigation', { name: 'Main' })
    const link = await within(sidebar).findByRole('link', { name: 'Moderation' })
    expect(link).toHaveAttribute('href', '/moderation')
    const labels = within(sidebar).getAllByRole('link').map((a) => a.textContent)
    expect(labels.indexOf('Moderation')).toBe(labels.indexOf('Ticket Queue') + 1)
  })

  it.each([[['user']], [['employee']], [['admin']]])(
    'AC-009-14: no Moderation item for %j',
    async (roles) => {
      vi.stubGlobal('fetch', async () => me(roles))
      renderShell()
      await screen.findByText('Bot')
      expect(screen.queryByRole('link', { name: 'Moderation' })).not.toBeInTheDocument()
    },
  )

  it('AC-009-14: no Moderation item signed out', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    renderShell()
    await screen.findByRole('link', { name: 'Sign in' })
    expect(screen.queryByRole('link', { name: 'Moderation' })).not.toBeInTheDocument()
  })
})
