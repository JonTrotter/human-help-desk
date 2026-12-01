import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { axe } from 'vitest-axe'
import { SignInPage } from '@/pages/SignInPage'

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
