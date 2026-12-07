import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AccountMenu, initials } from '@/components/app/AccountMenu'
import type { Me } from '@/lib/auth-api'

const ADA: Me = {
  name: 'Ada Lovelace',
  email: 'ada@hhd.local',
  roles: ['user', 'moderator'],
  accountType: 'user',
  accountTypeLocked: false,
  agentRevoked: false,
  signedInRecently: false,
}

function Where() {
  const { pathname } = useLocation()
  return <p data-testid="where">{pathname}</p>
}

function renderMenu(me: Me = ADA, path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <header>
        <AccountMenu me={me} />
      </header>
      <main>
        <button type="button">Outside</button>
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </main>
    </MemoryRouter>,
  )
}

const avatar = (name = 'Ada Lovelace') => screen.getByRole('button', { name: `Account menu: ${name}` })
const panel = (container: HTMLElement) => container.querySelector('[data-account-panel]') as HTMLElement

async function openMenu(me?: Me, path?: string) {
  const user = userEvent.setup()
  const view = renderMenu(me, path)
  await user.click(avatar(me?.name))
  return { user, view, panel: panel(view.container) }
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-theme')
})

describe('AccountMenu avatar (CHG-057)', () => {
  it('AC-003-65 initials from the first and last word', () => {
    expect(initials('Ada Lovelace')).toBe('AL')
    expect(initials('Ada')).toBe('A')
    expect(initials('ada augusta king lovelace')).toBe('AL')
    expect(initials('  Émile   zola ')).toBe('ÉZ')
  })

  it('AC-003-65 initials use letters only and fall back to an icon', () => {
    expect(initials('Ada 42')).toBe('A')
    expect(initials('<b>x</b>')).toBe('B')
    expect(initials('7 8 9')).toBe('')
    expect(initials('')).toBe('')
    const view = renderMenu({ ...ADA, name: '42 !!' })
    const button = avatar('42 !!')
    expect(button.textContent).toBe('')
    expect(button.parentElement!.querySelector('[data-account-initials]')).toBeNull()
    const svg = button.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('aria-hidden')
    view.unmount()
  })

  it('AC-003-65 the avatar is named Account menu with aria-expanded and aria-controls', () => {
    const { container } = renderMenu()
    const button = avatar()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button.getAttribute('aria-controls')).toBe(panel(container).id)
    // The initials sit over the button, not in it, so its name is only "Account menu: …" (label-in-name).
    expect(button.textContent).toBe('')
    const shown = button.parentElement!.querySelector('[data-account-initials]')
    expect(shown).toHaveAttribute('aria-hidden')
    expect(shown).toHaveTextContent('AL')
    expect(shown).toHaveClass('pointer-events-none')
  })

  it('AC-003-65 the avatar is 40 px from 1280px and 44 px below', () => {
    renderMenu()
    const cls = avatar().className
    expect(cls).toMatch(/(^|\s)size-11(\s|$)/)
    expect(cls).toMatch(/(^|\s)xl:size-10(\s|$)/)
    expect(cls).toMatch(/\brounded-full\b/)
    expect(cls).toMatch(/\bbg-secondary\b/)
    expect(cls).toMatch(/\btext-secondary-foreground\b/)
  })
})

describe('AccountMenu panel (CHG-057)', () => {
  it('AC-003-66 opens with the name, role link, Your account, Settings and Sign out in order', async () => {
    const { panel } = await openMenu()
    expect(avatar()).toHaveAttribute('aria-expanded', 'true')
    expect(panel).toBeVisible()
    const name = within(panel).getByText('Ada Lovelace')
    const role = within(panel).getByRole('link', { name: 'Account type: Moderator. Change it.' })
    const account = within(panel).getByRole('link', { name: 'Your account' })
    const settings = within(panel).getByRole('link', { name: 'Settings' })
    const signOut = within(panel).getByRole('button', { name: 'Sign out' })
    const ordered = [name, role, account, settings, signOut]
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i - 1].compareDocumentPosition(ordered[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(role).toHaveAttribute('href', '/account-type')
    expect(role).toHaveTextContent('Moderator')
    expect(account).toHaveAttribute('href', '/account')
    expect(settings).toHaveAttribute('href', '/settings')
    expect(within(panel).queryByRole('menu')).not.toBeInTheDocument()
    for (const svg of panel.querySelectorAll('svg')) expect(svg).toHaveAttribute('aria-hidden')
    // Focus stays on the avatar.
    expect(avatar()).toHaveFocus()
  })

  it('AC-003-66 shows the name and role, never the email', async () => {
    const { view } = await openMenu()
    expect(view.container.textContent).not.toContain('ada@hhd.local')
  })

  it('AC-003-66 a name with markup renders as text', async () => {
    const name = '<img src=x onerror=alert(1)> Admin'
    const { panel } = await openMenu({ ...ADA, name })
    expect(panel.querySelector('img')).toBeNull()
    expect(within(panel).getByText(name)).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'Account type: Moderator. Change it.' })).toBeInTheDocument()
  })

  it('AC-003-66 the closed panel is hidden', async () => {
    const { container } = renderMenu()
    expect(panel(container)).toHaveAttribute('hidden')
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(avatar())
    await user.click(avatar())
    expect(avatar()).toHaveAttribute('aria-expanded', 'false')
    expect(panel(container)).toHaveAttribute('hidden')
  })

  it('AC-003-66 Escape closes it and returns focus to the avatar', async () => {
    const { user, panel } = await openMenu()
    await user.keyboard('{Escape}')
    expect(panel).toHaveAttribute('hidden')
    expect(avatar()).toHaveFocus()
    await user.click(avatar())
    await user.tab()
    await user.tab()
    expect(within(panel).getByRole('link', { name: 'Your account' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(panel).toHaveAttribute('hidden')
    expect(avatar()).toHaveAttribute('aria-expanded', 'false')
    expect(avatar()).toHaveFocus()
  })

  it('AC-003-66 a pointer outside closes it', async () => {
    const { user, panel } = await openMenu()
    await user.click(within(panel).getByText('Ada Lovelace'))
    expect(panel).not.toHaveAttribute('hidden')
    await user.click(screen.getByTestId('where'))
    expect(panel).toHaveAttribute('hidden')
  })

  it('AC-003-66 focus leaving closes it', async () => {
    const { user, panel } = await openMenu()
    for (let i = 0; i < 4; i++) await user.tab()
    expect(within(panel).getByRole('button', { name: 'Sign out' })).toHaveFocus()
    expect(panel).not.toHaveAttribute('hidden')
    await user.tab()
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
    expect(panel).toHaveAttribute('hidden')
  })

  it('AC-003-66 following a link closes it', async () => {
    const { user, panel } = await openMenu()
    await user.click(within(panel).getByRole('link', { name: 'Settings' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/settings')
    expect(panel).toHaveAttribute('hidden')
    expect(avatar()).toHaveAttribute('aria-expanded', 'false')
  })

  it('AC-003-66 marks the current page', async () => {
    const { panel } = await openMenu(ADA, '/settings')
    expect(within(panel).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
    expect(within(panel).getByRole('link', { name: 'Your account' })).not.toHaveAttribute('aria-current')
  })

  it('AC-003-66 Sign out signs out and is disabled while it runs', async () => {
    let finish: (r: Response) => void = () => {}
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Promise<Response>((resolve) => (finish = resolve))
    })
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const { user, panel } = await openMenu()
    const button = within(panel).getByRole('button', { name: 'Sign out' })
    await user.click(button)
    expect(button).toBeDisabled()
    expect(calls[0].url).toBe('/api/auth/logout')
    expect(calls[0].init?.method).toBe('POST')
    finish(new Response(JSON.stringify({ logoutUrl: '/' }), { status: 200 }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  })

  it('AC-003-66 Sign out still leaves when the request fails', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const { user, panel } = await openMenu()
    await user.click(within(panel).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  })

  it('AC-003-66 items are 44 px targets', async () => {
    const { panel } = await openMenu()
    const items = [...within(panel).getAllByRole('link'), within(panel).getByRole('button', { name: 'Sign out' })]
    expect(items).toHaveLength(4)
    for (const item of items) {
      expect(item.className).toMatch(/(^|\s)min-h-11(\s|$)/)
      expect(item.className).toMatch(/focus-visible:outline-2/)
    }
  })

  it('AC-003-66 opening makes no request', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await openMenu()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('AC-003-66 has no axe violations', async () => {
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        if (dark) document.documentElement.setAttribute('data-theme', 'dark')
        else document.documentElement.removeAttribute('data-theme')
        vi.stubGlobal('innerWidth', width)
        const { view } = await openMenu()
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
  })
})
