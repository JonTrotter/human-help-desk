import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ServerErrorPage } from '@/pages/ServerErrorPage'

afterEach(() => vi.unstubAllGlobals())

function renderPage(path = '/', standalone = false) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ServerErrorPage standalone={standalone} />
    </MemoryRouter>,
  )
}

describe('Something went wrong page', () => {
  it('AC-002-13: shows the mascot, the H1, the fact, both actions and the dry line, in that order', () => {
    const { container } = renderPage()
    const page = container

    const mascot = within(page).getByTestId('server-error-mascot')
    expect(mascot).toHaveAttribute('aria-hidden')

    const h1 = within(page).getByRole('heading', { level: 1, name: 'Something went wrong' })
    expect(within(page).getAllByRole('heading')).toHaveLength(1)
    const fact = within(page).getByText(
      'This page stopped working because of a problem on our side. Reload the page, or go back to Home.',
    )
    const reload = within(page).getByRole('button', { name: 'Reload Page' })
    const home = within(page).getByRole('link', { name: 'Back to Home' })
    expect(home).toHaveAttribute('href', '/')
    const dry = within(page).getByText('Turning it off and on again works on most humans, too.')
    expect(dry).toHaveClass('text-small', 'text-muted-foreground')

    const order = [mascot, h1, fact, reload, home, dry]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('AC-002-13: "Reload Page" reloads the current address', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    renderPage()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload Page' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-002-13: is not a landmark of its own inside the shell', () => {
    renderPage()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('AC-002-14: never repeats the path or query, even with markup in it', () => {
    const { container } = renderPage('/%3Cb%3Eadmin%3C%2Fb%3E/call-555-0100-now?q=%3Ci%3Epwned%3C%2Fi%3E')
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/admin|555|call|pwned|<b>|<i>/i)
    expect(container.querySelector('b, i')).toBeNull()
  })

  it('AC-002-16: the standalone page sits in a main landmark with a plain link to /', () => {
    renderPage('/', true)
    const main = screen.getByRole('main')
    expect(main).toHaveAttribute('id', 'main')
    expect(within(main).getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeInTheDocument()
    expect(within(main).getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
  })

  it('AC-002-16: the standalone page renders without a router', () => {
    render(<ServerErrorPage standalone />)
    expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
  })
})
