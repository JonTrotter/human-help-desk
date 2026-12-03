import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { SignInPage } from '@/pages/SignInPage'
import { AppRoutes } from '@/App'

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SignInPage />
    </MemoryRouter>,
  )
}

describe('SignInPage', () => {
  it('AC-003-9: shows a plain heading, an explanation and "Continue to sign in" that returns to the page', () => {
    renderAt('/sign-in?returnTo=%2Fkb%2FKB0000001')
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Human Help Desk' })).toBeInTheDocument()
    expect(screen.getByText(/Sign in to submit tickets/)).toBeInTheDocument()
    const button = screen.getByRole('link', { name: 'Continue to sign in' })
    expect(button).toHaveAttribute('href', '/api/auth/login?returnTo=%2Fkb%2FKB0000001')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('AC-003-9: an unsafe or missing returnTo returns Home instead', () => {
    for (const bad of ['%2F%2Fevil.test', '%2F%5Cevil.test', 'https%3A%2F%2Fevil.test', '']) {
      const { unmount } = renderAt(`/sign-in?returnTo=${bad}`)
      expect(screen.getByRole('link', { name: 'Continue to sign in' })).toHaveAttribute(
        'href',
        '/api/auth/login?returnTo=%2F',
      )
      unmount()
    }
  })

  it('AC-003-11: shows what happened and what to do next when sign-in failed', () => {
    renderAt('/sign-in?error=1')
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("We couldn't sign you in")
    expect(alert).toHaveTextContent('Try again')
    expect(screen.getByRole('link', { name: 'Continue to sign in' })).toBeInTheDocument()
  })

  it('AC-003-11: the error state has no axe violations', async () => {
    const { container } = renderAt('/sign-in?error=1')
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('SignInPage legal line', () => {
  beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
  afterEach(() => vi.unstubAllGlobals())

  for (const url of ['/sign-in', '/sign-in?error=access_denied']) {
    it(`AC-011-10: ${url} shows the terms line after "Continue to sign in", with both links inside main`, () => {
      render(
        <MemoryRouter initialEntries={[url]}>
          <AppRoutes />
        </MemoryRouter>,
      )
      const main = screen.getByRole('main')
      const line = within(main).getByText(/^Signing in means you accept the/)
      expect(line).toHaveTextContent(
        'Signing in means you accept the Terms of Use. The Privacy Policy explains what we store.',
      )
      expect(line.tagName).toBe('P')
      expect(line).toHaveClass('text-small', 'text-muted-foreground')
      const button = within(main).getByRole('link', { name: 'Continue to sign in' })
      expect(button.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(within(line).getByRole('link', { name: 'Terms of Use' })).toHaveAttribute('href', '/legal/terms')
      expect(within(line).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/legal/privacy')
      expect(within(main).queryByRole('checkbox')).not.toBeInTheDocument()
      if (url.includes('error')) expect(within(main).getByRole('alert')).toBeInTheDocument()
    })
  }
})
