import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'

// The pages behind the nav fetch data; leave every request pending so only the routing is under test.
beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
afterEach(() => vi.unstubAllGlobals())

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const main = () => screen.getByRole('main')

describe('Not Found page (any unknown path)', () => {
  it('AC-002-8: shows the mascot, the H1, the fact, both actions and the dry line, in that order', () => {
    renderAt('/no-such-page/at-all')
    const page = main()

    const mascot = within(page).getByTestId('not-found-mascot')
    expect(mascot).toHaveAttribute('aria-hidden')

    const h1 = within(page).getByRole('heading', { level: 1, name: 'Page not found' })
    expect(within(page).getAllByRole('heading')).toHaveLength(1)
    const fact = within(page).getByText("There's no page at this address. Check the link, or go back to Home.")

    const home = within(page).getByRole('link', { name: 'Back to Home' })
    expect(home).toHaveAttribute('href', '/')
    const kb = within(page).getByRole('link', { name: 'Browse the Knowledge Base' })
    expect(kb).toHaveAttribute('href', '/kb')

    const dry = within(page).getByText('Links like this are maintained by humans.')
    expect(dry).toHaveClass('text-small', 'text-muted-foreground')

    const order = [mascot, h1, fact, home, kb, dry]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('AC-002-8: never repeats the requested path, even one with markup in it', () => {
    renderAt('/%3Cb%3Eadmin%3C%2Fb%3E/call-555-0100-now')
    const text = main().textContent ?? ''
    expect(text).not.toMatch(/admin|555|call|<b>/i)
    expect(main().querySelector('b')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })

  it('AC-002-8: marks no nav item as current', () => {
    renderAt('/no-such-page/at-all')
    expect(document.querySelector('[aria-current]')).toBeNull()
  })

  it.each(['/built-by-bots', '/bots/x/extra', '/kb/KB0000001/extra', '/tickets/new/extra', '/tickets/INC0000001/extra', '/status/extra'])(
    'AC-002-8: renders for %s, with no nav item current',
    (path) => {
      renderAt(path)
      expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
      expect(document.querySelector('[aria-current]')).toBeNull()
    },
  )

  it('AC-002-8: renders inside the app shell', () => {
    renderAt('/no-such-page')
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(main()).toContainElement(screen.getByRole('heading', { level: 1, name: 'Page not found' }))
  })

  it('AC-002-8: "Back to Home" goes Home and marks Home current', async () => {
    renderAt('/no-such-page')
    await userEvent.setup().click(screen.getByRole('link', { name: 'Back to Home' }))
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument()
    const current = document.querySelectorAll('[aria-current="page"]')
    expect(current.length).toBeGreaterThan(0)
    for (const link of current) expect(link).toHaveTextContent('Home')
  })

  it('AC-002-8: an article under /kb/ still marks Knowledge Base current', () => {
    renderAt('/kb/KB0000001')
    const current = document.querySelectorAll('[aria-current="page"]')
    expect(current.length).toBeGreaterThan(0)
    for (const link of current) expect(link).toHaveTextContent('Knowledge Base')
  })
})
