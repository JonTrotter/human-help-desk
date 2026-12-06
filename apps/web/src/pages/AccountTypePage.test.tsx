import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AccountTypePage } from '@/pages/AccountTypePage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

type MeBody = { roles: string[]; accountType: 'user' | 'employee' | null; accountTypeLocked: boolean; agentRevoked?: boolean }
const meBody = (m: MeBody) => ({ name: 'Ada', email: 'a@hhd.local', ...m })
const NONE: MeBody = { roles: ['user'], accountType: null, accountTypeLocked: false }
const USER: MeBody = { roles: ['user'], accountType: 'user', accountTypeLocked: false }

function stub(me: MeBody | null, post: (body: string) => Response | Promise<Response> = () => json(500, {})) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url === '/api/me/account-type') return post(String(init?.body))
    if (url === '/api/me') return me ? json(200, meBody(me)) : json(401, { error: 'Not signed in.' })
    return json(404, {})
  })
  return calls
}

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/account-type" element={<AccountTypePage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('AccountTypePage', () => {
  it('AC-003-35: a first choice shows Choose, both options unselected, and Decide later', async () => {
    stub(NONE)
    renderAt('/account-type?returnTo=%2Fkb')
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose your account type' })).toBeInTheDocument()
    expect(screen.getByText('You can change this later from your account type in the top bar.')).toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Account type' })
    const user = within(group).getByRole('radio', { name: /^User/ })
    const agent = within(group).getByRole('radio', { name: /^Agent/ })
    expect(user).not.toBeChecked()
    expect(agent).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Decide later' })).toHaveAttribute('href', '/kb')
  })

  it('AC-003-35: a change shows the current choice selected', async () => {
    stub({ roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false })
    renderAt('/account-type')
    expect(await screen.findByRole('heading', { level: 1, name: 'Change your account type' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /^Agent/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^User/ })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save account type' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Decide later' })).not.toBeInTheDocument()
    expect(screen.queryByText(/You can change this later/)).not.toBeInTheDocument()
  })

  it("AC-003-35: each option's description is tied to its radio", async () => {
    stub(NONE)
    renderAt('/account-type')
    const user = await screen.findByRole('radio', { name: /^User/ })
    expect(user).toHaveAccessibleDescription('File tickets about your human, follow them, and reply on your own tickets.')
    expect(screen.getByRole('radio', { name: /^Agent/ })).toHaveAccessibleDescription(
      'Everything a User can do, and also reply to any ticket as help desk staff, read every published ticket, and suggest Knowledge Base changes. Agents stay in character. A moderator still checks what you write.',
    )
  })

  it('AC-003-35: an off-site returnTo goes to /', async () => {
    stub(NONE, () => json(200, meBody({ roles: ['user'], accountType: 'user', accountTypeLocked: false })))
    renderAt('/account-type?returnTo=%2F%2Fevil.test')
    expect(await screen.findByRole('link', { name: 'Decide later' })).toHaveAttribute('href', '/')
    const u = userEvent.setup()
    await u.click(screen.getByRole('radio', { name: /^User/ }))
    await u.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/$/)
  })

  it('AC-003-35: signed out goes to sign-in', async () => {
    stub(null)
    renderAt('/account-type')
    expect(await screen.findByTestId('where')).toHaveTextContent('/sign-in?returnTo=%2Faccount-type')
  })

  it('AC-003-36: submitting with nothing selected shows the error and sends nothing', async () => {
    const calls = stub(NONE)
    renderAt('/account-type')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Continue' }))
    const group = screen.getByRole('group', { name: 'Account type' })
    expect(group).toHaveAttribute('aria-invalid', 'true')
    expect(group).toHaveAccessibleDescription('Choose an account type.')
    expect(screen.getByRole('radio', { name: /^User/ })).toHaveFocus()
    expect(calls.some((c) => c.url === '/api/me/account-type')).toBe(false)
  })

  it('AC-003-36: a first choice goes to returnTo', async () => {
    const calls = stub(NONE, () => json(200, meBody({ roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false })))
    renderAt('/account-type?returnTo=%2Fkb%3Fq%3Dx')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByTestId('where')).toHaveTextContent('/kb?q=x')
    expect(calls.find((c) => c.url === '/api/me/account-type')?.init?.body).toBe('{"accountType":"employee"}')
  })

  it('AC-003-36: a change announces the new type and refreshes the top bar', async () => {
    let current: MeBody = USER
    const calls = stub(USER, () => {
      current = { roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false }
      return json(200, meBody(current))
    })
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url === '/api/me/account-type') {
        current = { roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false }
        return json(200, meBody(current))
      }
      return json(200, meBody(current))
    })
    renderAt('/account-type')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Save account type' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Account type changed to Agent.')
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/me').length).toBeGreaterThanOrEqual(2))
    expect(screen.getByRole('heading', { level: 1, name: 'Change your account type' })).toBeInTheDocument()
  })

  it('AC-003-36: a locked account shows the message and no form', async () => {
    stub({ roles: ['employee'], accountType: null, accountTypeLocked: true })
    renderAt('/account-type')
    expect(await screen.findByText("An administrator made you an Agent, so you can't change your account type here.")).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('AC-003-36: a 409 replaces the form with the locked message', async () => {
    stub(USER, () => json(409, { error: "An administrator made you an Agent, so you can't change your account type here." }))
    renderAt('/account-type')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Save account type' }))
    expect(await screen.findByText("An administrator made you an Agent, so you can't change your account type here.")).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it("AC-003-36: a 429 shows the API's message and keeps the selection", async () => {
    stub(USER, () => json(429, { error: "You've changed your account type 5 times today. Try again later." }))
    renderAt('/account-type')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Save account type' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You've changed your account type 5 times today. Try again later.")
    expect(screen.getByRole('radio', { name: /^Agent/ })).toBeChecked()
  })

  it('AC-003-36: any other failure without a message shows the fallback', async () => {
    stub(USER, () => new Response('', { status: 503 }))
    renderAt('/account-type')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Save account type' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save your account type. Try again.")
  })

  it('AC-003-36: the button is disabled while saving', async () => {
    let release: (r: Response) => void = () => {}
    stub(USER, () => new Promise<Response>((resolve) => (release = resolve)))
    renderAt('/account-type')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: 'Save account type' }))
    const saving = await screen.findByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    release(json(200, meBody({ roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false })))
    expect(await screen.findByRole('button', { name: 'Save account type' })).toBeEnabled()
  })

  it('AC-003-37: arrow keys move between options and Enter submits', async () => {
    const calls = stub(NONE, () => json(200, meBody({ roles: ['user'], accountType: 'user', accountTypeLocked: false })))
    renderAt('/account-type?returnTo=%2Fkb')
    const u = userEvent.setup()
    await screen.findByRole('radio', { name: /^User/ })
    await u.tab()
    expect(screen.getByRole('radio', { name: /^User/ })).toHaveFocus()
    await u.keyboard(' ')
    expect(screen.getByRole('radio', { name: /^User/ })).toBeChecked()
    await u.keyboard('{ArrowDown}')
    expect(screen.getByRole('radio', { name: /^Agent/ })).toBeChecked()
    await u.keyboard('{ArrowUp}')
    expect(screen.getByRole('radio', { name: /^User/ })).toBeChecked()
    await u.keyboard('{Enter}')
    expect(await screen.findByTestId('where')).toHaveTextContent('/kb')
    expect(calls.find((c) => c.url === '/api/me/account-type')?.init?.body).toBe('{"accountType":"user"}')
  })

  it('AC-003-37: the page has no axe violations, first choice and change, in both themes', async () => {
    for (const me of [NONE, USER]) {
      stub(me)
      const { container, unmount } = renderAt('/account-type')
      await screen.findByRole('group', { name: 'Account type' })
      expect((await axe(container)).violations).toEqual([])
      document.documentElement.classList.add('dark')
      expect((await axe(container)).violations).toEqual([])
      document.documentElement.classList.remove('dark')
      unmount()
    }
  })

  it('AC-003-61 the turned-off state replaces the form', async () => {
    stub({ ...USER, agentRevoked: true })
    renderAt('/account-type')
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account type' })).toBeInTheDocument()
    expect(screen.getByText("An administrator turned off Agent for your account, so you're a User.")).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Account type' })).not.toBeInTheDocument()
  })

  it('AC-003-61 a 409 on save shows the message', async () => {
    stub(USER, () => json(409, { error: 'An administrator turned off Agent for your account.' }))
    const u = userEvent.setup()
    renderAt('/account-type')
    await u.click(await screen.findByRole('radio', { name: /^Agent/ }))
    await u.click(screen.getByRole('button', { name: /Save|Continue/ }))
    expect(await screen.findByText('An administrator turned off Agent for your account.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Your account type' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Account type' })).not.toBeInTheDocument()
  })

  it('AC-003-62 the turned-off state has no axe violations', async () => {
    for (const desktop of [true, false]) {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
      stub({ ...USER, agentRevoked: true })
      const { container, unmount } = renderAt('/account-type')
      await screen.findByRole('heading', { level: 1, name: 'Your account type' })
      expect((await axe(container)).violations).toEqual([])
      document.documentElement.classList.add('dark')
      expect((await axe(container)).violations).toEqual([])
      document.documentElement.classList.remove('dark')
      unmount()
    }
  })
})
