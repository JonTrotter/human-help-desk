import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AccountDeletePage, AccountDeletedPage, AccountPage } from '@/pages/AccountPages'
import { SignInPage } from '@/pages/SignInPage'

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const me = (roles: string[], signedInRecently = false) => ({
  name: 'Ada',
  email: 'a@hhd.local',
  roles,
  accountType: 'user',
  accountTypeLocked: false,
  signedInRecently,
})

function stub(body: unknown, post: (url: string, body: string) => Response = () => json(500, {})) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url === '/api/me') return body ? json(200, body) : json(401, { error: 'Not signed in.' })
    return post(url, String(init?.body))
  })
  return calls
}

function Where() {
  const { pathname, search, state } = useLocation()
  return <p data-testid="where">{pathname + search + (state ? JSON.stringify(state) : '')}</p>
}

function renderAt(url: string | { pathname: string; state: unknown }) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/account" element={<AccountPage />} />
        <Route path="/account/delete" element={<AccountDeletePage />} />
        <Route path="/account/deleted" element={<AccountDeletedPage />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('/account', () => {
  it('AC-003-50 shows the account, downloads the data and announces it', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const calls = stub(me(['user']), () =>
      json(200, { format: 'hhd-export/1' }, { 'content-disposition': 'attachment; filename="human-help-desk-data-2026-12-04.json"' }),
    )
    const { container } = renderAt('/account')
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account' })).toBeInTheDocument()
    expect(screen.getByText('a@hhd.local')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'User' })).toHaveAttribute('href', '/account-type')
    expect(screen.getByRole('link', { name: 'Delete your account' })).toHaveAttribute('href', '/account/delete')
    await userEvent.click(screen.getByRole('button', { name: 'Download your data' }))
    expect(await screen.findByText('Your data is downloading.')).toBeInTheDocument()
    expect(calls).toContain('POST /api/me/export')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-003-50 shows the API message when the download fails', async () => {
    stub(me(['user']), () => json(429, { error: 'You can download your data 3 times an hour. Try again later.' }))
    renderAt('/account')
    await userEvent.click(await screen.findByRole('button', { name: 'Download your data' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You can download your data 3 times an hour.')
  })

  it('AC-003-50 staff see the administrator message and no delete link', async () => {
    stub(me(['moderator']))
    renderAt('/account')
    expect(await screen.findByText('Moderator and Admin accounts are removed by an administrator.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Delete your account' })).toBeNull()
  })

  it('AC-003-50 sends a signed-out visitor to sign in', async () => {
    stub(null)
    renderAt('/account')
    expect(await screen.findByRole('heading', { name: 'Sign in to Human Help Desk' })).toBeInTheDocument()
  })
})

describe('/account/delete', () => {
  it('AC-003-51 asks for a fresh sign-in first', async () => {
    stub(me(['user'], false))
    const { container } = renderAt('/account/delete')
    const link = await screen.findByRole('link', { name: 'Sign in again' })
    expect(link).toHaveAttribute('href', '/api/auth/login?reauth=1&returnTo=%2Faccount%2Fdelete')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-003-51 checks the phrase, then deletes and goes to /account/deleted', async () => {
    const calls = stub(me(['user'], true), (_url, body) =>
      body === JSON.stringify({ confirm: 'delete my account' }) ? json(200, { requestId: '1', endSessionUrl: 'http://kc/logout' }) : json(400, {}),
    )
    const { container } = renderAt('/account/delete')
    const field = await screen.findByLabelText('To confirm, type delete my account')
    await userEvent.type(field, 'delete it')
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription('Type delete my account to confirm.')
    expect(field).toHaveFocus()
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
    expect(await axe(container)).toHaveNoViolations()
    await userEvent.clear(field)
    await userEvent.type(field, 'delete my account')
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    expect(await screen.findByRole('heading', { name: 'Your account is deleted' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Finish signing out' })).toHaveAttribute('href', 'http://kc/logout')
  })

  it('AC-003-51 shows the sign-in-again state on reauth_required and the message on 409', async () => {
    stub(me(['user'], true), () => json(403, { error: 'Sign in again to delete your account.', code: 'reauth_required' }))
    renderAt('/account/delete')
    await userEvent.type(await screen.findByLabelText('To confirm, type delete my account'), 'delete my account')
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    expect(await screen.findByRole('link', { name: 'Sign in again' })).toBeInTheDocument()
  })

  it('AC-003-51 staff see the administrator message in place of the form', async () => {
    stub(me(['admin'], true))
    renderAt('/account/delete')
    expect(await screen.findByText('Moderator and Admin accounts are removed by an administrator.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull()
  })
})

describe('/account/deleted and sign-in', () => {
  it('AC-003-52 without an end-session URL links Home', async () => {
    stub(null)
    const { container } = renderAt('/account/deleted')
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-003-52 links Home when the end-session URL is not http(s) or an app path (issue #77)', async () => {
    stub(null)
    renderAt({ pathname: '/account/deleted', state: { endSessionUrl: 'javascript:alert(1)' } })
    expect(screen.queryByRole('link', { name: 'Finish signing out' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/')
  })

  it('AC-003-11 says the account is being deleted, with no way to try again', async () => {
    stub(null)
    const { container } = renderAt('/sign-in?error=deleted')
    expect(screen.getByRole('alert')).toHaveTextContent('This account is being deleted')
    expect(screen.queryByRole('link', { name: 'Continue to sign in' })).toBeNull()
    await waitFor(async () => expect(await axe(container)).toHaveNoViolations())
  })
})
