import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ServerErrorPage } from '@/pages/ServerErrorPage'

afterEach(() => vi.unstubAllGlobals())

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ServerErrorPage />
    </MemoryRouter>,
  )
}

describe('Something went wrong page', () => {
  it('AC-002-13: shows the mascot, the H1, the fact, both actions and the dry line, in that order', () => {
    const { container } = renderAt('/kb')
    const mascot = screen.getByTestId('server-error-mascot')
    expect(mascot).toHaveAttribute('aria-hidden')
    const h1 = screen.getByRole('heading', { level: 1, name: 'Something went wrong' })
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    const fact = screen.getByText(
      'This page stopped working because of a problem on our side. Reload the page, or go back to Home.',
    )
    const reload = screen.getByRole('button', { name: 'Reload Page' })
    const home = screen.getByRole('link', { name: 'Back to Home' })
    expect(home).toHaveAttribute('href', '/')
    const dry = screen.getByText('Turning it off and on again works on most humans, too.')
    expect(dry).toHaveClass('text-small', 'text-muted-foreground')

    const order = [mascot, h1, fact, reload, home, dry]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    // The Not Found page's centered card (AC-002-8).
    expect(container.firstElementChild).toHaveClass('rounded-lg', 'border', 'bg-card', 'text-center')
  })

  it('AC-002-13: "Reload Page" reloads the current address', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    renderAt('/kb')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload Page' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-002-14: never repeats the path or query', () => {
    const { container } = renderAt('/%3Cb%3Eadmin%3C%2Fb%3E/call-555-0100-now?q=%3Ci%3Epwned%3C%2Fi%3E')
    expect(container.textContent).not.toMatch(/admin|555|call|pwned|<b>|<i>/i)
    expect(container.querySelector('b, i')).toBeNull()
  })

  it('AC-002-16: standalone, it brings its own main landmark and a plain link Home', () => {
    render(<ServerErrorPage standalone />)
    const main = screen.getByRole('main')
    expect(main).toHaveAttribute('id', 'main')
    expect(within(main).getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeInTheDocument()
    expect(within(main).getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
  })
})
