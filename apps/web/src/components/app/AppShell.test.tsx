import { useEffect, useRef } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { AppShell } from '@/components/app/AppShell'
import { SiteFooter } from '@/components/app/SiteFooter'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { ME_CHANGED_EVENT } from '@/lib/auth-api'
import { setSlashShortcut } from '@/lib/slash-shortcut'
import { NOTIFICATIONS_CHANGED_EVENT } from '@/lib/notifications-api'
import { ServerErrorPage } from '@/pages/ServerErrorPage'
import { drawSpansInline } from '@/test/inline-spans'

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

  it('AC-003-65 the avatar replaces the name, role and Sign out signed in', async () => {
    stubFetch(() => json(200, { name: 'Test Moderator', email: 'moderator@hhd.local', roles: ['user', 'moderator'] }))
    renderShell()
    const banner = screen.getByRole('banner')
    const avatar = await within(banner).findByRole('button', { name: 'Account menu: Test Moderator' })
    expect(avatar.parentElement).toHaveTextContent('TM')
    expect(within(banner).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: /^Your account:/ })).not.toBeInTheDocument()
    // Closed, the name, role and Sign out aren't in the accessibility tree.
    expect(within(banner).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: /^Account type:/ })).not.toBeInTheDocument()
    // It's the top bar's last item.
    expect(avatar.closest('header > div:last-child')?.lastElementChild).toContainElement(avatar)
  })

  it('AC-003-10 the menu holds the display name, role and Sign out', async () => {
    const calls = stubFetch((url) =>
      url === '/api/me'
        ? json(200, { name: 'Test Moderator', email: 'moderator@hhd.local', roles: ['user', 'moderator'] })
        : json(200, { logoutUrl: '/' }),
    )
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    renderShell()
    const banner = screen.getByRole('banner')
    const user = userEvent.setup()
    await user.click(await within(banner).findByRole('button', { name: 'Account menu: Test Moderator' }))
    expect(within(banner).getByText('Test Moderator')).toBeInTheDocument()
    expect(within(banner).getByText('Moderator')).toBeInTheDocument()

    await user.click(within(banner).getByRole('button', { name: 'Sign out' }))
    const logout = calls.find((c) => c.url === '/api/auth/logout')
    expect(logout?.init?.method).toBe('POST')
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  })
})

describe('AppShell account type (CHG-032)', () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const stubFetch = (handler: () => Response) => vi.stubGlobal('fetch', async () => handler())
  afterEach(() => vi.unstubAllGlobals())

  it('AC-003-10 the role links to /account-type with its accessible name', async () => {
    stubFetch(() => json(200, { name: 'Test Moderator', email: 'm@hhd.local', roles: ['user', 'moderator'], accountType: null, accountTypeLocked: false }))
    renderShell()
    const banner = screen.getByRole('banner')
    await userEvent.setup().click(await within(banner).findByRole('button', { name: /^Account menu:/ }))
    const link = await within(banner).findByRole('link', { name: 'Account type: Moderator. Change it.' })
    expect(link).toHaveAttribute('href', '/account-type')
    expect(link).toHaveTextContent('Moderator')
  })

  it('AC-003-10 employee is labelled Agent', async () => {
    stubFetch(() => json(200, { name: 'Bot', email: 'b@hhd.local', roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false }))
    renderShell()
    const banner = screen.getByRole('banner')
    await userEvent.setup().click(await within(banner).findByRole('button', { name: /^Account menu:/ }))
    const link = await within(banner).findByRole('link', { name: 'Account type: Agent. Change it.' })
    expect(link).toHaveTextContent('Agent')
    expect(within(banner).queryByText('Employee')).not.toBeInTheDocument()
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

  it('AC-009-51: shows Moderation for an admin without the moderator role', async () => {
    vi.stubGlobal('fetch', async () => me(['admin']))
    renderShell()
    const sidebar = screen.getByRole('navigation', { name: 'Main' })
    expect(await within(sidebar).findByRole('link', { name: 'Moderation' })).toHaveAttribute('href', '/moderation')
  })

  it('AC-003-60 Agent access shows only for admin, after Moderation', async () => {
    vi.stubGlobal('fetch', async () => me(['admin']))
    const { unmount } = renderShell()
    const sidebar = screen.getByRole('navigation', { name: 'Main' })
    expect(await within(sidebar).findByRole('link', { name: 'Agent access' })).toHaveAttribute('href', '/admin/agents')
    const labels = within(sidebar).getAllByRole('link').map((a) => a.textContent)
    expect(labels.indexOf('Agent access')).toBe(labels.indexOf('Moderation') + 1)
    unmount()
    for (const roles of [['user'], ['employee'], ['moderator'], ['moderator', 'employee']]) {
      vi.stubGlobal('fetch', async () => me(roles))
      const r = renderShell()
      await within(screen.getByRole('banner')).findByText('Bot')
      expect(screen.queryByRole('link', { name: 'Agent access' })).not.toBeInTheDocument()
      r.unmount()
    }
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    renderShell()
    await waitFor(() => expect(screen.queryByText('Bot')).not.toBeInTheDocument())
    expect(screen.queryByRole('link', { name: 'Agent access' })).not.toBeInTheDocument()
  })

  it.each([[['user']], [['employee']]])(
    'AC-009-14: no Moderation item for %j',
    async (roles) => {
      vi.stubGlobal('fetch', async () => me(roles))
      renderShell()
      await within(screen.getByRole('banner')).findByText('Bot')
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

describe('AppShell footer', () => {
  beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
  afterEach(() => vi.unstubAllGlobals())

  function renderAt(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    )
  }

  for (const path of ['/', '/kb', '/sign-in', '/tickets/new', '/legal/terms', '/no-such-page']) {
    it(`AC-011-9: ${path} has a contentinfo footer after main with the three legal links and the caption`, () => {
      const { unmount } = renderAt(path)
      const footer = screen.getByRole('contentinfo')
      expect(footer.tagName).toBe('FOOTER')
      expect(screen.getByRole('main').compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      const legal = within(footer).getByRole('navigation', { name: 'Legal' })
      expect(within(legal).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
        ['Privacy Policy', '/legal/privacy'],
        ['Terms of Use', '/legal/terms'],
        ['Content Policy', '/legal/content-policy'],
      ])
      expect(within(footer).getAllByRole('link')).toHaveLength(3)
      expect(within(footer).getByText('Human Help Desk is a satire site. Its bots and personas are made up.')).toBeInTheDocument()
      expect(footer).not.toHaveTextContent(/©|copyright/i)
      unmount()
    })
  }

  it('AC-011-9: on a legal page only its own footer link is current, and elsewhere none is', () => {
    for (const [path, current] of [
      ['/legal/privacy', 'Privacy Policy'],
      ['/legal/terms', 'Terms of Use'],
      ['/legal/content-policy', 'Content Policy'],
      ['/kb', null],
    ] as const) {
      const { unmount } = renderAt(path)
      const legal = screen.getByRole('navigation', { name: 'Legal' })
      const marked = within(legal)
        .getAllByRole('link')
        .filter((a) => a.getAttribute('aria-current') === 'page')
        .map((a) => a.textContent)
      expect(marked).toEqual(current ? [current] : [])
      unmount()
    }
  })

  it('AC-011-9: each footer link has a target of at least 24 by 24 pixels', () => {
    renderAt('/')
    for (const a of within(screen.getByRole('navigation', { name: 'Legal' })).getAllByRole('link')) {
      expect(a.className).toMatch(/\bmin-h-6\b/)
      expect(a.className).toMatch(/\bmin-w-6\b/)
    }
  })

  it('AC-011-12: the footer makes no request and touches no storage', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const cookie = document.cookie
    render(
      <MemoryRouter initialEntries={['/legal/privacy']}>
        <SiteFooter />
      </MemoryRouter>,
    )
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookie)
    setItem.mockRestore()
    getItem.mockRestore()
  })
})

describe('AppShell offline banner', () => {
  afterEach(() => vi.restoreAllMocks())

  it('AC-002-17: the status region sits between the top bar and main, sticky below the top bar', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderShell()
    const banner = screen.getByRole('banner')
    const region = screen.getByTestId('offline-region')
    const main = screen.getByRole('main')
    expect(region).toHaveAttribute('role', 'status')
    expect(banner.nextElementSibling).toBe(region)
    expect(region.nextElementSibling).toBe(main)
    expect(region).toHaveClass('sticky', 'top-14', 'xl:top-[var(--layout-topbar-height)]')
    expect(region).toHaveTextContent("You're offline. Pages won't load and changes won't save until you're back.")
  })
})

describe('AppShell search (CHG-049)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const palette = () => screen.queryByRole('dialog', { name: 'Search' })

  it('AC-002-22 the desktop trigger replaces the field and opens the palette', async () => {
    const user = userEvent.setup()
    const { container } = renderShell()
    expect(container.querySelector('header input')).toBeNull()
    const trigger = container.querySelector<HTMLButtonElement>('[data-search-trigger]')!
    expect(trigger.tagName).toBe('BUTTON')
    expect(trigger).toHaveAccessibleName('Search the help desk')
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /')
    const fieldBox = container.querySelector('[data-search-field]')!
    expect(fieldBox).toContainElement(trigger)
    expect(fieldBox).toHaveClass('hidden', 'xl:flex', 'h-9', 'w-[460px]')
    expect(trigger).toHaveClass('absolute', 'inset-0')
    expect(fieldBox).toHaveTextContent('Search tickets, articles and bots…')
    expect(fieldBox.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    await user.click(trigger)
    expect(palette()).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveFocus()
  })

  it('AC-002-22 the mobile icon button opens the palette', async () => {
    const user = userEvent.setup()
    const { container } = renderShell()
    const icon = container.querySelector<HTMLButtonElement>('[data-search-icon]')!
    expect(icon).toHaveAccessibleName('Search the help desk')
    expect(icon).toHaveClass('xl:hidden')
    // It sits in the top bar before the account area.
    expect(icon.parentElement?.lastElementChild).not.toBe(icon)
    expect(screen.getAllByRole('button', { name: 'Search the help desk' })).toHaveLength(2)
    await user.click(icon)
    expect(palette()).toBeInTheDocument()
  })

  it('AC-002-22 Ctrl+K and Meta+K open and close it, also from a text field', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <AppShell>
          <input aria-label="Some field" />
        </AppShell>
      </MemoryRouter>,
    )
    const input = screen.getByRole('textbox', { name: 'Some field' })
    await user.click(input)
    await user.keyboard('{Control>}k{/Control}')
    expect(palette()).toBeInTheDocument()
    expect(input).toHaveValue('')
    await user.keyboard('{Control>}k{/Control}')
    expect(palette()).not.toBeInTheDocument()
    expect(input).toHaveFocus()
    await user.keyboard('{Meta>}k{/Meta}')
    expect(palette()).toBeInTheDocument()
    await user.keyboard('{Meta>}k{/Meta}')
    expect(palette()).not.toBeInTheDocument()
    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}')
    await user.keyboard('{Control>}{Alt>}k{/Alt}{/Control}')
    expect(palette()).not.toBeInTheDocument()

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    input.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeInTheDocument()
  })

  it('AC-002-22 the shortcut is ignored while the drawer or chat panel is open', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await user.keyboard('{Control>}k{/Control}')
    expect(palette()).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    expect(screen.getAllByRole('dialog').length).toBeGreaterThan(0)
    await user.keyboard('{Control>}k{/Control}')
    expect(palette()).not.toBeInTheDocument()
  })

  it('AC-002-22 the shortcut is ignored when already handled or composing', () => {
    renderShell()
    const handled = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    handled.preventDefault()
    document.body.dispatchEvent(handled)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, isComposing: true, bubbles: true }))
    expect(palette()).not.toBeInTheDocument()
  })

  it.each([
    ['MacIntel', '⌘ K'],
    ['iPhone', '⌘ K'],
    ['iPad', '⌘ K'],
    ['Win32', 'Ctrl K'],
    ['Linux x86_64', 'Ctrl K'],
  ])('AC-002-22 the hint says ⌘ K on Apple platforms and Ctrl K elsewhere (%s)', (platform, hint) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    const { container } = renderShell()
    expect(container.querySelector('[data-search-field] kbd')).toHaveTextContent(hint)
  })
})

describe('AppShell "/" shortcut (CHG-072)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    act(() => setSlashShortcut(true))
    localStorage.clear()
  })

  const palette = () => screen.queryByRole('dialog', { name: 'Search' })
  const searchField = () => screen.getByRole('combobox', { name: 'Search tickets, articles and bots' })

  function slash(target: EventTarget, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true, ...init })
    act(() => {
      target.dispatchEvent(event)
    })
    return event
  }

  function renderWithFields() {
    return render(
      <MemoryRouter>
        <AppShell>
          <a href="#x">A link</a>
          <button type="button">Page action</button>
          <input aria-label="Text field" />
          <input type="checkbox" aria-label="A checkbox" />
          <textarea aria-label="Text area" />
          <select aria-label="A select">
            <option>One</option>
          </select>
          <div data-testid="editable" contentEditable suppressContentEditableWarning>
            <span data-testid="editable-child">Edit me</span>
          </div>
        </AppShell>
      </MemoryRouter>,
    )
  }

  it('AC-002-60 "/" opens the palette from the page and focus returns on Escape', async () => {
    const user = userEvent.setup()
    renderWithFields()
    // From the body: focus returns to the trigger for this width.
    const fromBody = slash(document.body)
    expect(fromBody.defaultPrevented).toBe(true)
    expect(palette()).toBeInTheDocument()
    expect(searchField()).toHaveFocus()
    expect(searchField()).toHaveValue('')
    await user.keyboard('{Escape}')
    expect(palette()).not.toBeInTheDocument()

    for (const name of ['A link', 'Page action']) {
      const el = name === 'A link' ? screen.getByRole('link', { name }) : screen.getByRole('button', { name })
      el.focus()
      await user.keyboard('/')
      expect(palette(), name).toBeInTheDocument()
      expect(searchField()).toHaveValue('')
      await user.keyboard('{Escape}')
      expect(palette()).not.toBeInTheDocument()
      expect(el).toHaveFocus()
    }
  })

  it('AC-002-60 "/" is typed, not caught, in inputs, textareas, selects and contenteditable', async () => {
    const user = userEvent.setup()
    renderWithFields()
    const text = screen.getByRole('textbox', { name: 'Text field' })
    await user.click(text)
    await user.keyboard('a/b')
    expect(text).toHaveValue('a/b')
    expect(palette()).not.toBeInTheDocument()
    const area = screen.getByRole('textbox', { name: 'Text area' })
    await user.click(area)
    await user.keyboard('/')
    expect(area).toHaveValue('/')
    expect(palette()).not.toBeInTheDocument()

    for (const target of [screen.getByRole('checkbox', { name: 'A checkbox' }), screen.getByRole('combobox', { name: 'A select' })]) {
      const event = slash(target)
      expect(event.defaultPrevented).toBe(false)
      expect(palette()).not.toBeInTheDocument()
    }
    for (const id of ['editable', 'editable-child']) {
      const el = screen.getByTestId(id)
      Object.defineProperty(el, 'isContentEditable', { value: true })
      expect(slash(el).defaultPrevented).toBe(false)
      expect(palette()).not.toBeInTheDocument()
    }
  })

  it('AC-002-60 "/" does nothing while the palette, drawer, chat panel or another modal dialog is open', async () => {
    const user = userEvent.setup()
    renderShell()
    // The palette: "/" is typed into its field and never closes it.
    slash(document.body)
    expect(palette()).toBeInTheDocument()
    const field = searchField()
    await user.keyboard('/')
    expect(field).toHaveValue('/')
    expect(palette()).toBeInTheDocument()
    expect(slash(screen.getByTestId('search-scrim')).defaultPrevented).toBe(false)
    expect(palette()).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(slash(document.activeElement!).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    expect(screen.getByRole('dialog', { name: 'Ask an Agent' })).toBeInTheDocument()
    expect(slash(document.body).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Ask an Agent' })).not.toBeInTheDocument()

    const other = document.createElement('div')
    other.setAttribute('role', 'dialog')
    other.setAttribute('aria-modal', 'true')
    document.body.append(other)
    expect(slash(document.body).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
    other.remove()

    const native = document.createElement('dialog')
    native.setAttribute('open', '')
    document.body.append(native)
    expect(slash(document.body).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
    native.remove()

    expect(slash(document.body).defaultPrevented).toBe(true)
    expect(palette()).toBeInTheDocument()
  })

  it('AC-002-60 "/" does nothing with Ctrl, Meta or Alt, on repeat, while composing or when already handled', () => {
    renderShell()
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }, { isComposing: true }]) {
      expect(slash(document.body, init).defaultPrevented, JSON.stringify(init)).toBe(false)
      expect(palette()).not.toBeInTheDocument()
    }
    const handled = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
    handled.preventDefault()
    act(() => {
      document.body.dispatchEvent(handled)
    })
    expect(palette()).not.toBeInTheDocument()
    // Only the "/" key counts: the code for the slash key with another character does nothing.
    expect(slash(document.body, { key: '?', code: 'Slash' }).defaultPrevented).toBe(false)
    expect(slash(document.body, { key: 'Divide' }).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
  })

  it('AC-002-60 Shift with a "/" key still opens it', () => {
    renderShell()
    expect(slash(document.body, { shiftKey: true }).defaultPrevented).toBe(true)
    expect(palette()).toBeInTheDocument()
  })

  it('AC-002-60 "/" does nothing while the shortcut is off', () => {
    renderShell()
    act(() => setSlashShortcut(false))
    expect(slash(document.body).defaultPrevented).toBe(false)
    expect(palette()).not.toBeInTheDocument()
    act(() => setSlashShortcut(true))
    expect(slash(document.body).defaultPrevented).toBe(true)
    expect(palette()).toBeInTheDocument()
  })

  it("AC-002-62 both triggers name \"/\" in aria-keyshortcuts only while it's on", () => {
    const { container } = renderShell()
    const trigger = container.querySelector('[data-search-trigger]')!
    const icon = container.querySelector('[data-search-icon]')!
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /')
    expect(icon).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /')
    act(() => setSlashShortcut(false))
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K')
    expect(icon).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K')
    expect(container.querySelector('[data-search-field] kbd')?.textContent).toMatch(/^(Ctrl|⌘) K$/)
  })
})

describe('AppShell search palette actions (CHG-068)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'unauthenticated' }), { status: 401 }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  const palette = () => screen.queryByRole('dialog', { name: 'Search' })
  const chat = () => screen.queryByRole('dialog', { name: 'Ask an Agent' })

  function renderAt(width: 'desktop' | 'mobile') {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: width === 'desktop' && query.includes('min-width'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }))
    const user = userEvent.setup()
    const view = render(
      <MemoryRouter initialEntries={['/kb/KB0000001']}>
        <AppShell>
          <button type="button">Page action</button>
          <Where />
        </AppShell>
      </MemoryRouter>,
    )
    return { user, view }
  }

  function Where() {
    const { pathname } = useLocation()
    return <output data-testid="where">{pathname}</output>
  }

  it('AC-002-54 Ask an Agent from the palette opens the chat panel', async () => {
    for (const width of ['desktop', 'mobile'] as const) {
      const { user, view } = renderAt(width)
      const opener = view.container.querySelector<HTMLButtonElement>(width === 'desktop' ? '[data-search-trigger]' : '[data-search-icon]')!
      await user.click(opener)
      await user.type(screen.getByRole('combobox'), 'chat')
      await user.keyboard('{Enter}')
      expect(palette()).not.toBeInTheDocument()
      const dialog = await screen.findByRole('dialog', { name: 'Ask an Agent' })
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement))
      expect(screen.getByTestId('where')).toHaveTextContent('/kb/KB0000001')
      // AC-002-22: the shortcut stays ignored while the panel is open.
      await user.keyboard('{Control>}k{/Control}')
      expect(palette()).not.toBeInTheDocument()
      view.unmount()
    }
  })

  it("AC-002-54 closing the chat returns focus to the palette's opener", async () => {
    const { user, view } = renderAt('desktop')
    const trigger = view.container.querySelector<HTMLButtonElement>('[data-search-trigger]')!
    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'Ask an Agent' }))
    await screen.findByRole('dialog', { name: 'Ask an Agent' })
    await user.keyboard('{Escape}')
    expect(chat()).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    const action = screen.getByRole('button', { name: 'Page action' })
    await user.click(action)
    await user.keyboard('{Control>}k{/Control}')
    await user.click(screen.getByRole('option', { name: 'Ask an Agent' }))
    await screen.findByRole('dialog', { name: 'Ask an Agent' })
    await user.click(screen.getByRole('button', { name: 'Close chat' }))
    expect(chat()).not.toBeInTheDocument()
    expect(action).toHaveFocus()
  })

  it('AC-002-54 from the shortcut on the body, focus returns to the trigger for the width', async () => {
    for (const width of ['desktop', 'mobile'] as const) {
      const { user, view } = renderAt(width)
      ;(document.activeElement as HTMLElement | null)?.blur()
      await user.keyboard('{Control>}k{/Control}')
      await user.click(screen.getByRole('option', { name: 'Ask an Agent' }))
      await screen.findByRole('dialog', { name: 'Ask an Agent' })
      await user.keyboard('{Escape}')
      const target = view.container.querySelector(width === 'desktop' ? '[data-search-trigger]' : '[data-search-icon]')
      expect(target).toHaveFocus()
      view.unmount()
    }
  })

  it('AC-002-54 the theme action returns focus and the toggle follows', async () => {
    const { user, view } = renderAt('desktop')
    const header = view.container.querySelector('header') as HTMLElement
    const toggle = within(header).getByRole('button', { name: 'Dark theme' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    const trigger = view.container.querySelector<HTMLButtonElement>('[data-search-trigger]')!
    await user.click(trigger)
    await user.type(screen.getByRole('combobox'), 'dark')
    await user.keyboard('{Enter}')
    expect(palette()).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('hhd.theme')).toBe('dark')
    await user.click(trigger)
    expect(screen.getByRole('option', { name: 'Switch to light theme' })).toBeInTheDocument()
  })
})

describe('AppShell notifications bell (CHG-051)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-014-7 the bell sits after Ask an Agent and the search icon and before the account area', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/notifications/count'
        ? new Response(JSON.stringify({ unread: 2 }), { status: 200 })
        : new Response(JSON.stringify({ name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }), { status: 200 }),
    )
    renderShell()
    const bell = await screen.findByRole('link', { name: 'Notifications, 2 unread' })
    const header = bell.closest('header') as HTMLElement
    const ask = within(header).getByRole('button', { name: 'Ask an Agent' })
    const icon = header.querySelector('[data-search-icon]') as HTMLElement
    const account = await within(header).findByRole('button', { name: 'Account menu: Ada' })
    for (const before of [ask, icon]) {
      expect(before.compareDocumentPosition(bell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(bell.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AppShell theme toggle (CHG-055)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('AC-002-31 the toggle sits after Notifications and before the account area from 1280px', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/notifications/count' ? json({ unread: 2 }) : json({ name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }),
    )
    renderShell()
    const bell = await screen.findByRole('link', { name: 'Notifications, 2 unread' })
    const header = bell.closest('header') as HTMLElement
    const toggle = within(header).getByRole('button', { name: 'Dark theme' })
    const account = await within(header).findByRole('button', { name: 'Account menu: Ada' })
    expect(bell.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(toggle.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Shown from 1280px only: below that it's in the drawer.
    expect(toggle.className).toMatch(/(^|\s)hidden(\s|$)/)
    expect(toggle.className).toMatch(/\bxl:inline-flex\b/)
    expect(toggle).toHaveAttribute('aria-pressed')
  })

  it('AC-002-31 it shows signed out too', async () => {
    vi.stubGlobal('fetch', async () => json({ error: 'unauthenticated' }, 401))
    renderShell()
    const signIn = await screen.findByRole('link', { name: 'Sign in' })
    const header = signIn.closest('header') as HTMLElement
    const toggle = within(header).getByRole('button', { name: 'Dark theme' })
    expect(toggle.compareDocumentPosition(signIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-002-31 below 1280px it’s in the drawer after the nav, inside the focus trap', async () => {
    vi.stubGlobal('fetch', async () => json({ error: 'unauthenticated' }, 401))
    const { user, drawer } = await openDrawer()
    const toggle = within(drawer).getByRole('button', { name: 'Dark theme' })
    expect(toggle).toHaveTextContent('Dark theme')
    const nav = within(drawer).getByRole('navigation', { name: 'Main' })
    expect(nav.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // It's the last focusable item: Tab from it wraps to the first, Shift+Tab from the first comes back to it.
    toggle.focus()
    await user.tab()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
    expect(toggle).not.toHaveFocus()
    await user.tab({ shift: true })
    expect(toggle).toHaveFocus()
  })

  it('AC-002-31 pressing it in the drawer keeps the drawer open', async () => {
    vi.stubGlobal('fetch', async () => json({ error: 'unauthenticated' }, 401))
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const { user, drawer } = await openDrawer()
    const toggle = within(drawer).getByRole('button', { name: 'Dark theme' })
    await user.click(toggle)
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(toggle).toHaveFocus()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })
})

describe('AppShell Settings route (CHG-057)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-003-67 /settings is routed with no nav item', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/me'
        ? new Response(JSON.stringify({ name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }), { status: 200 })
        : new Response(JSON.stringify({ unread: 0 }), { status: 200 }),
    )
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    for (const nav of screen.getAllByRole('navigation', { name: 'Main' })) {
      expect(within(nav).queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
      expect(nav.querySelector('[aria-current="page"]')).toBeNull()
    }
  })
})

describe('AppShell page changes (CHG-062)', () => {
  function Harness() {
    const location = useLocation()
    const navigate = useNavigate()
    const names: Record<string, string> = {
      '/': 'Home',
      '/one': 'Page One',
      '/two': 'Page Two',
      '/focus': 'Focus Page',
      '/same/1': 'Same Page',
      '/same/2': 'Same Page',
    }
    return (
      <AppShell pageName={names[location.pathname] ?? 'Page Not Found'}>
        {location.pathname === '/focus' && <FocusOnMount />}
        {/* Only on Home, so following it removes it and focus falls to <body>, as with a followed link. */}
        {location.pathname === '/' && (
          <button type="button" onClick={() => navigate('/one')}>
            Go one
          </button>
        )}
        <button type="button" onClick={() => navigate('/two', { replace: true })}>
          Replace two
        </button>
        <button type="button" onClick={() => navigate('/two#section')}>
          Hash two
        </button>
        <button type="button" onClick={() => navigate(-1)}>
          Back
        </button>
        <button type="button" onClick={() => navigate('?tab=resolved')}>
          Query
        </button>
        <button type="button" onClick={() => navigate('/focus')}>
          Focus page
        </button>
        <button type="button" onClick={() => navigate('/same/1')}>
          Same one
        </button>
        <button type="button" onClick={() => navigate('/same/2')}>
          Same two
        </button>
        <button type="button" onClick={() => navigate('#other')}>
          Hash only
        </button>
      </AppShell>
    )
  }
  function FocusOnMount() {
    const ref = useRef<HTMLInputElement>(null)
    useEffect(() => ref.current?.focus(), [])
    return <input ref={ref} aria-label="Focused on mount" />
  }

  let scrollTo: ReturnType<typeof vi.fn>
  beforeEach(() => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
  })
  afterEach(() => vi.unstubAllGlobals())

  function renderHarness(entries = ['/']) {
    render(
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Harness />
      </MemoryRouter>,
    )
    return userEvent.setup()
  }
  const announcement = () => screen.getByTestId('page-announcement')
  const main = () => document.getElementById('main') as HTMLElement

  /** A click on a button that the new page removes, so focus falls to <body> as it does after a followed link. */
  async function clickAndDrop(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name }))
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  }

  it('AC-002-33 sets the title for the matched route', () => {
    render(
      <MemoryRouter initialEntries={['/status']}>
        <AppRoutes />
      </MemoryRouter>,
    )
    expect(document.title).toBe('System Status · Human Help Desk')
  })

  it('AC-002-33 an unknown path is Page Not Found', () => {
    render(
      <MemoryRouter initialEntries={['/no-such-page/at-all']}>
        <AppRoutes />
      </MemoryRouter>,
    )
    expect(document.title).toBe('Page Not Found · Human Help Desk')
  })

  it('AC-002-33 a query or hash change keeps the title', async () => {
    const user = renderHarness(['/one'])
    expect(document.title).toBe('Page One · Human Help Desk')
    await user.click(screen.getByRole('button', { name: 'Query' }))
    expect(document.title).toBe('Page One · Human Help Desk')
    expect(announcement()).toHaveTextContent('')
  })

  it("AC-002-34 a ticket page's title is its number, not its summary", async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('/tickets/INC0001234')
        ? new Response(JSON.stringify({ number: 'INC0001234', summary: 'Human keeps rebooting me', state: 'new' }), { status: 200 })
        : new Response('{}', { status: 401 }),
    )
    render(
      <MemoryRouter initialEntries={['/tickets/INC0001234']}>
        <AppRoutes />
      </MemoryRouter>,
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(document.title).toBe('Ticket INC0001234 · Human Help Desk')
    expect(document.title).not.toContain('rebooting')
  })

  it('AC-002-35 a push scrolls to the top', async () => {
    const user = renderHarness()
    await clickAndDrop(user, 'Go one')
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    scrollTo.mockClear()
    await user.click(screen.getByRole('button', { name: 'Replace two' }))
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('AC-002-35 a pop or a hash leaves scroll alone', async () => {
    const user = renderHarness(['/', '/one'])
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(document.title).toBe('Human Help Desk')
    expect(scrollTo).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Hash two' }))
    expect(document.title).toBe('Page Two · Human Help Desk')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('AC-002-35 announces the new page once, and nothing on first load', async () => {
    const user = renderHarness(['/one'])
    const region = announcement()
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveAttribute('aria-atomic', 'true')
    expect(region).not.toHaveAttribute('role')
    expect(region).toHaveTextContent(/^$/)
    await user.click(screen.getByRole('button', { name: 'Replace two' }))
    expect(announcement()).toHaveTextContent(/^Page Two$/)
    await user.click(screen.getByRole('button', { name: 'Query' }))
    expect(announcement()).toHaveTextContent(/^Page Two$/)
    expect(screen.getAllByTestId('page-announcement')).toHaveLength(1)
  })

  it('AC-002-35 the announcement is text', async () => {
    const user = renderHarness()
    await clickAndDrop(user, 'Go one')
    expect(announcement().children).toHaveLength(0)
    expect(announcement().textContent).toBe('Page One')
  })

  it('AC-002-35 focus on body moves to main without scrolling', async () => {
    const user = renderHarness()
    const focus = vi.spyOn(main(), 'focus')
    await clickAndDrop(user, 'Go one')
    expect(main()).toHaveFocus()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('AC-002-35 focus elsewhere stays', async () => {
    const user = renderHarness()
    const button = screen.getByRole('button', { name: 'Replace two' })
    await user.click(button)
    expect(button).toHaveFocus()
    expect(main()).not.toHaveFocus()
  })

  it('AC-002-35 a page that focuses on mount keeps its focus', async () => {
    const user = renderHarness()
    await user.click(screen.getByRole('button', { name: 'Focus page' }))
    expect(screen.getByRole('textbox', { name: 'Focused on mount' })).toHaveFocus()
  })

  it('AC-002-35 query-only changes do nothing', async () => {
    const user = renderHarness(['/one'])
    const query = screen.getByRole('button', { name: 'Query' })
    await user.click(query)
    expect(query).toHaveFocus()
    expect(scrollTo).not.toHaveBeenCalled()
    expect(announcement()).toHaveTextContent(/^$/)
    expect(main()).not.toHaveFocus()
  })

  /** Records every node added to the live region from now on (each is an announcement); `stop` returns their text. */
  function recordAnnouncements() {
    const added: string[] = []
    const collect = (records: MutationRecord[]) => {
      for (const record of records) for (const node of record.addedNodes) added.push(node.textContent ?? '')
    }
    const observer = new MutationObserver(collect)
    observer.observe(announcement(), { childList: true, subtree: true })
    return {
      stop: () => {
        collect(observer.takeRecords())
        observer.disconnect()
        return added
      },
    }
  }

  it('AC-002-35 two pages in a row with the same name are both announced', async () => {
    const user = renderHarness(['/one'])
    const recorder = recordAnnouncements()
    await user.click(screen.getByRole('button', { name: 'Same one' }))
    const first = announcement().firstChild
    await user.click(screen.getByRole('button', { name: 'Same two' }))
    expect(recorder.stop()).toEqual(['Same Page', 'Same Page'])
    expect(announcement().firstChild).not.toBe(first)
    expect(announcement().textContent).toBe('Same Page')
    expect(announcement().children).toHaveLength(0)
  })

  it('AC-002-35 Back and hash links announce as before', async () => {
    const user = renderHarness(['/same/1', '/same/2'])
    const recorder = recordAnnouncements()
    // Back to a page with the same name: announced again, scroll left to the browser.
    await user.click(screen.getByRole('button', { name: 'Back' }))
    // A link with a hash to a new path: announced, scroll left to the page.
    await user.click(screen.getByRole('button', { name: 'Hash two' }))
    // A hash change on the same path: nothing.
    await user.click(screen.getByRole('button', { name: 'Hash only' }))
    expect(recorder.stop()).toEqual(['Same Page', 'Page Two'])
    expect(announcement().textContent).toBe('Page Two')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('AC-002-36 main has tabIndex -1 and no outline class', () => {
    renderShell()
    const m = screen.getByRole('main')
    expect(m).toHaveAttribute('tabindex', '-1')
    expect(m).toHaveClass('focus:outline-none')
  })

  it('AC-002-36 the skip link focuses main', async () => {
    const user = userEvent.setup()
    renderShell()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip).toHaveAttribute('href', '#main')
    main().focus()
    expect(main()).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Page action' })).toHaveFocus()
  })
})

describe('AppShell unread count in the title (CHG-071)', () => {
  const ME = { name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  /** Signed in (or not, or still loading) with the count from `count()`; every other request stays pending. */
  function stub(opts: { me?: 'in' | 'out' | 'loading'; count?: () => Response } = {}) {
    const { me = 'in', count = () => json({ unread: 3 }) } = opts
    const state = { me, count }
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url)
      if (url === '/api/me') {
        if (state.me === 'loading') return new Promise<Response>(() => {})
        return state.me === 'in' ? json(ME) : json({ error: 'x' }, 401)
      }
      if (url === '/api/notifications/count') return state.count()
      return new Promise<Response>(() => {})
    })
    return { calls, state }
  }

  function Thrower(): never {
    throw new Error('boom')
  }

  /** The shell with a page that throws on `/broken`, and links between pages. */
  function Harness() {
    const { pathname } = useLocation()
    const navigate = useNavigate()
    const names: Record<string, string> = { '/': 'Home', '/queue': 'Ticket Queue', '/broken': 'Broken Page' }
    return (
      <AppShell pageName={names[pathname] ?? 'Page Not Found'}>
        <ErrorBoundary resetKey={pathname} fallback={<ServerErrorPage />}>
          {pathname === '/broken' ? <Thrower /> : <p>{names[pathname]}</p>}
        </ErrorBoundary>
        <button type="button" onClick={() => navigate('/')}>
          To home
        </button>
        <button type="button" onClick={() => navigate('/queue')}>
          To queue
        </button>
      </AppShell>
    )
  }

  function renderHarness(path = '/queue') {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Harness />
      </MemoryRouter>,
    )
    return userEvent.setup()
  }

  beforeEach(() => vi.stubGlobal('scrollTo', vi.fn()))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('AC-002-57 signed in with unread items the title starts with the count', async () => {
    stub()
    render(
      <MemoryRouter initialEntries={['/status']}>
        <AppRoutes />
      </MemoryRouter>,
    )
    await waitFor(() => expect(document.title).toBe('(3) System Status · Human Help Desk'))
    expect(screen.getByRole('link', { name: 'Notifications, 3 unread' })).toBeInTheDocument()
  })

  it('AC-002-57 the title follows the count without a path change', async () => {
    const { state } = stub()
    const user = renderHarness('/queue')
    await waitFor(() => expect(document.title).toBe('(3) Ticket Queue · Human Help Desk'))
    state.count = () => json({ unread: 100 })
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    await waitFor(() => expect(document.title).toBe('(99+) Ticket Queue · Human Help Desk'))
    state.count = () => json({ unread: 0 })
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    await waitFor(() => expect(document.title).toBe('Ticket Queue · Human Help Desk'))
    await screen.findByRole('link', { name: 'Notifications' })
    state.count = () => json({ unread: 1 })
    await user.click(screen.getByRole('button', { name: 'To home' }))
    await waitFor(() => expect(document.title).toBe('(1) Human Help Desk'))
  })

  it('AC-002-57 signed out or loading, no prefix and no count request', async () => {
    for (const me of ['out', 'loading'] as const) {
      const { calls } = stub({ me })
      const view = render(
        <MemoryRouter initialEntries={['/queue']}>
          <Harness />
        </MemoryRouter>,
      )
      await new Promise((r) => setTimeout(r, 20))
      expect(document.title, me).toBe('Ticket Queue · Human Help Desk')
      expect(calls, me).not.toContain('/api/notifications/count')
      view.unmount()
    }
  })

  it('AC-002-57 signing out drops the prefix at once', async () => {
    const { state } = stub()
    renderHarness('/queue')
    await waitFor(() => expect(document.title).toBe('(3) Ticket Queue · Human Help Desk'))
    state.me = 'out'
    window.dispatchEvent(new Event(ME_CHANGED_EVENT))
    await waitFor(() => expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull())
    expect(document.title).toBe('Ticket Queue · Human Help Desk')
  })

  it('AC-002-57 the Something went wrong page keeps its title', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { state } = stub()
    const user = renderHarness('/broken')
    await screen.findByRole('heading', { name: 'Something went wrong' })
    await screen.findByRole('link', { name: 'Notifications, 3 unread' })
    expect(document.title).toBe('Something Went Wrong · Human Help Desk')
    state.count = () => json({ unread: 5 })
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    await screen.findByRole('link', { name: 'Notifications, 5 unread' })
    expect(document.title).toBe('Something Went Wrong · Human Help Desk')
    // The next path change sets that path's title, with the prefix.
    await user.click(screen.getByRole('button', { name: 'To queue' }))
    await waitFor(() => expect(document.title).toBe('(5) Ticket Queue · Human Help Desk'))
  })

  it('AC-002-57 the page-change announcement never holds the count', async () => {
    const { state } = stub()
    const user = renderHarness('/queue')
    await waitFor(() => expect(document.title).toBe('(3) Ticket Queue · Human Help Desk'))
    const announcement = screen.getByTestId('page-announcement')
    expect(announcement).toHaveTextContent('')
    state.count = () => json({ unread: 4 })
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    await waitFor(() => expect(document.title).toBe('(4) Ticket Queue · Human Help Desk'))
    expect(announcement).toHaveTextContent('')
    await user.click(screen.getByRole('button', { name: 'To home' }))
    await waitFor(() => expect(document.title).toBe('(4) Human Help Desk'))
    expect(announcement.textContent).toBe('Home')
  })
})

describe('AppShell sidebar identity (CHG-074)', () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const MOD = { name: 'Test Moderator', email: 'moderator@hhd.local', roles: ['user', 'moderator'] }
  function stubMe(handler: () => Response | Promise<Response>) {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url)
      return url === '/api/me' ? handler() : json(200, { items: [], unread: 0, count: 0 })
    })
    return calls
  }
  const sidebar = () => document.querySelector('aside') as HTMLElement
  let restoreSpans: () => void
  beforeAll(() => {
    restoreSpans = drawSpansInline()
  })
  afterAll(() => restoreSpans())
  afterEach(() => vi.unstubAllGlobals())

  it("AC-003-70 sits at the sidebar's foot after the nav", async () => {
    stubMe(() => json(200, MOD))
    renderShell()
    const aside = screen.getByRole('complementary')
    expect(aside).toBe(sidebar())
    const link = await within(aside).findByRole('link', { name: 'Your account: Test Moderator, Moderator' })
    const nav = within(aside).getByRole('navigation', { name: 'Main' })
    expect(nav).not.toContainElement(link)
    expect(nav.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const foot = link.parentElement as HTMLElement
    expect(foot).toHaveClass('mt-auto', 'border-t', 'border-sidebar-border')
    expect(foot).toBe(aside.lastElementChild)
    // The sidebar scrolls when it's taller than the window, so the identity never covers a nav item.
    expect(aside).toHaveClass('overflow-y-auto')
    // The top bar is as before.
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Account menu: Test Moderator' })).toBeInTheDocument()
  })

  it('AC-003-70 nothing signed out or while pending', async () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    const pending = renderShell()
    expect(within(sidebar()).queryByRole('link', { name: /^Your account:/ })).not.toBeInTheDocument()
    expect(sidebar().querySelector('.mt-auto')).toBeNull()
    pending.unmount()
    vi.unstubAllGlobals()

    stubMe(() => json(401, { error: "You're not signed in." }))
    renderShell()
    await screen.findByRole('link', { name: 'Sign in' })
    expect(screen.queryByRole('link', { name: /^Your account:/ })).not.toBeInTheDocument()
    expect(within(sidebar()).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
    expect(sidebar().querySelector('.mt-auto')).toBeNull()
  })

  it('AC-003-70 not in the drawer', async () => {
    stubMe(() => json(200, MOD))
    const { drawer } = await openDrawer()
    await within(sidebar()).findByRole('link', { name: /^Your account:/ })
    expect(within(drawer).queryByRole('link', { name: /^Your account:/ })).not.toBeInTheDocument()
  })

  it('AC-003-71 the sidebar sends no more GET /api/me than before', async () => {
    // Before CHG-074 the shell read the account in the sidebar's nav, the search host, the bell and the top bar's
    // account area: four calls, the sidebar's first. The sidebar now reads it once for its nav and its identity.
    const signedIn = stubMe(() => json(200, MOD))
    const view = renderShell()
    await within(sidebar()).findByRole('link', { name: /^Your account:/ })
    expect(signedIn.filter((u) => u === '/api/me')).toHaveLength(4)
    expect(signedIn[0]).toBe('/api/me')
    view.unmount()
    vi.unstubAllGlobals()

    const signedOut = stubMe(() => json(401, { error: "You're not signed in." }))
    renderShell()
    await screen.findByRole('link', { name: 'Sign in' })
    expect(signedOut.filter((u) => u === '/api/me')).toHaveLength(4)
    expect(signedOut[0]).toBe('/api/me')
  })

  it('AC-003-71 the label follows an account type change', async () => {
    let roles = ['user']
    stubMe(() => json(200, { ...MOD, name: 'Fresh Bot', roles }))
    renderShell()
    await within(sidebar()).findByRole('link', { name: 'Your account: Fresh Bot, User' })
    roles = ['user', 'employee']
    act(() => {
      window.dispatchEvent(new Event(ME_CHANGED_EVENT))
    })
    expect(await within(sidebar()).findByRole('link', { name: 'Your account: Fresh Bot, Agent' })).toBeInTheDocument()
  })
})
