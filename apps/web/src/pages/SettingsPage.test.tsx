import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { THEME_KEY, setTheme } from '@/lib/theme'
import { setSlashShortcut, SLASH_SHORTCUT_KEY } from '@/lib/slash-shortcut'
import { SettingsPage } from '@/pages/SettingsPage'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const ME = { name: 'Ada Bot', email: 'ada@hhd.local', roles: ['user', 'moderator'] }

function stubMe(response: () => Response | Promise<Response>) {
  const fetch = vi.fn(async () => response())
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function stubSystem(dark: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: dark, addEventListener() {}, removeEventListener() {} }))
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

function renderAt(path = '/settings') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <main>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </main>
    </MemoryRouter>,
  )
}

const radio = (name: string) => screen.getByRole('radio', { name })
const attr = () => document.documentElement.getAttribute('data-theme')

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})
afterEach(() => {
  act(() => setSlashShortcut(true))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})

describe('SettingsPage (CHG-057)', () => {
  it('AC-003-67 signed out redirects to sign-in with returnTo', async () => {
    stubMe(() => json(401, { error: "You're not signed in." }))
    renderAt()
    expect(await screen.findByTestId('where')).toHaveTextContent('/sign-in?returnTo=%2Fsettings')
  })

  it('AC-003-67 shows Checking your sign-in while pending', () => {
    stubMe(() => new Promise<Response>(() => {}))
    renderAt()
    expect(screen.getByRole('status')).toHaveTextContent('Checking your sign-in…')
  })

  it('AC-003-67 shows the Theme and Account type sections', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    renderAt()
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Theme' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Account type' })).toBeInTheDocument()
    expect(
      screen.getByText("Choose how Human Help Desk looks on this device. Your choice stays in this browser and isn't sent to us."),
    ).toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Theme' })
    expect(group.tagName).toBe('FIELDSET')
    expect(group.querySelector('legend')).toHaveClass('sr-only')
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual(['Match my device', 'Light', 'Dark'])
    for (const r of radios) expect(r.closest('label')?.className).toMatch(/(^|\s)min-h-11(\s|$)/)
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('AC-003-67 the checked option follows the stored choice', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    const first = renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    expect(radio('Match my device')).toBeChecked()
    first.unmount()
    localStorage.setItem(THEME_KEY, 'dark')
    document.documentElement.setAttribute('data-theme', 'dark')
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    expect(radio('Dark')).toBeChecked()
  })

  it('AC-003-67 choosing applies at once and announces it', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    const user = userEvent.setup()
    const live = () => screen.getAllByRole('status').find((s) => s.getAttribute('aria-live') === 'polite')!

    await user.click(radio('Dark'))
    expect(attr()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(live()).toHaveTextContent('Theme set to Dark.')

    await user.click(radio('Light'))
    expect(attr()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(radio('Light')).toBeChecked()
    expect(live()).toHaveTextContent('Theme set to Light.')

    await user.click(radio('Match my device'))
    expect(attr()).toBeNull()
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
    expect(live()).toHaveTextContent('Theme set to match your device.')

    // Arrow keys move and apply as in any radio group.
    await user.keyboard('{ArrowDown}')
    expect(radio('Light')).toBeChecked()
    expect(attr()).toBe('light')
  })

  it('AC-003-67 follows the toggle and another tab', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    const listen = vi.spyOn(window, 'addEventListener')
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    // The page subscribes to the theme in a passive effect, which on a slow machine can run after findByRole resolves.
    // A switch before then would notify no one, so wait until the page is listening (its storage listener is added).
    await waitFor(() => expect(listen).toHaveBeenCalledWith('storage', expect.any(Function)))
    act(() => setTheme('dark'))
    expect(radio('Dark')).toBeChecked()
    act(() => setTheme('light'))
    expect(radio('Match my device')).toBeChecked()
    act(() => {
      localStorage.setItem(THEME_KEY, 'light')
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'light' }))
    })
    expect(radio('Light')).toBeChecked()
  })

  it('AC-003-67 links to /account-type with the role label', async () => {
    stubMe(() => json(200, ME))
    renderAt()
    expect(await screen.findByText('Your account type is Moderator.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Change your account type' })).toHaveAttribute('href', '/account-type')
  })

  it('AC-003-67 makes no request', async () => {
    stubSystem(false)
    const fetch = stubMe(() => json(200, ME))
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    // Only the session read (the shell's in the app).
    expect(fetch.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/api/me'])
    await userEvent.setup().click(radio('Dark'))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('AC-003-67 has no axe violations', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        if (dark) document.documentElement.setAttribute('data-theme', 'dark')
        else document.documentElement.removeAttribute('data-theme')
        vi.stubGlobal('innerWidth', width)
        const view = renderAt()
        await screen.findByRole('heading', { level: 1, name: 'Settings' })
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
  })
})

describe('SettingsPage keyboard shortcuts (CHG-072)', () => {
  const box = () => screen.getByRole('checkbox', { name: 'Open search with /' })
  async function signedIn() {
    stubSystem(false)
    const fetch = stubMe(() => json(200, ME))
    const view = renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    return { fetch, view }
  }

  it('AC-003-69 shows the Keyboard shortcuts section between Theme and Account type', async () => {
    await signedIn()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Theme', 'Keyboard shortcuts', 'Account type'])
    const section = screen.getByRole('region', { name: 'Keyboard shortcuts' })
    expect(section).toHaveTextContent(
      "Press / to open search from any page, unless you're typing in a field. Ctrl K (⌘ K on Apple devices) always opens it too. Your choice stays in this browser and isn't sent to us.",
    )
    expect(within(section).getAllByRole('checkbox')).toEqual([box()])
    expect(box()).toHaveAttribute('type', 'checkbox')
    expect(box()).not.toHaveAttribute('role')
    const label = box().closest('label')!
    expect(label).toHaveClass('min-h-11')
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('AC-003-69 the checkbox follows the stored state', async () => {
    localStorage.setItem(SLASH_SHORTCUT_KEY, 'off')
    const { view } = await signedIn()
    expect(box()).not.toBeChecked()
    view.unmount()
    localStorage.setItem(SLASH_SHORTCUT_KEY, 'OFF')
    await signedIn()
    expect(box()).toBeChecked()
  })

  it('AC-003-69 changing it applies at once', async () => {
    const { fetch } = await signedIn()
    const user = userEvent.setup()
    await user.click(box())
    expect(box()).not.toBeChecked()
    expect(localStorage.getItem(SLASH_SHORTCUT_KEY)).toBe('off')
    expect(Object.keys(localStorage)).toEqual([SLASH_SHORTCUT_KEY])
    await user.click(box())
    expect(box()).toBeChecked()
    expect(localStorage.length).toBe(0)
    // Still only the session read.
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('AC-003-69 follows the palette and another tab', async () => {
    await signedIn()
    act(() => setSlashShortcut(false))
    expect(box()).not.toBeChecked()
    act(() => {
      localStorage.removeItem(SLASH_SHORTCUT_KEY)
      window.dispatchEvent(new StorageEvent('storage', { key: SLASH_SHORTCUT_KEY, newValue: null }))
    })
    expect(box()).toBeChecked()
  })

  it('AC-003-69 has no axe violations', async () => {
    stubSystem(false)
    stubMe(() => json(200, ME))
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        if (dark) document.documentElement.setAttribute('data-theme', 'dark')
        else document.documentElement.removeAttribute('data-theme')
        vi.stubGlobal('innerWidth', width)
        const view = renderAt()
        await screen.findByRole('heading', { level: 1, name: 'Settings' })
        box().focus()
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
  })
})
