import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { ThemeToggle } from '@/components/app/ThemeToggle'
import { THEME_KEY } from '@/lib/theme'

function stubSystem(dark: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: dark, addEventListener() {}, removeEventListener() {} }))
}

const button = () => screen.getByRole('button', { name: 'Dark theme' })

describe('ThemeToggle (CHG-055)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('AC-002-30 is a toggle button named Dark theme', () => {
    stubSystem(false)
    for (const variant of ['icon', 'drawer'] as const) {
      const view = render(<ThemeToggle variant={variant} />)
      expect(button()).toHaveAttribute('aria-pressed', 'false')
      expect(button().tagName).toBe('BUTTON')
      view.unmount()
    }
  })

  it('AC-002-30 aria-pressed and the icon follow the theme in effect', () => {
    stubSystem(true)
    const view = render(<ThemeToggle variant="icon" />)
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(button().querySelector('svg.lucide-moon')).toHaveAttribute('aria-hidden', 'true')
    expect(button().querySelector('svg.lucide-sun')).toBeNull()
    view.unmount()

    stubSystem(false)
    render(<ThemeToggle variant="icon" />)
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(button().querySelector('svg.lucide-sun')).toHaveAttribute('aria-hidden', 'true')
    expect(button().querySelector('svg.lucide-moon')).toBeNull()
  })

  it('AC-002-30 pressing switches the theme and keeps focus', async () => {
    stubSystem(false)
    const user = userEvent.setup()
    render(<ThemeToggle variant="drawer" />)
    await user.click(button())
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(button()).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
    await user.keyboard(' ')
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(button()).toHaveFocus()
  })

  it('AC-002-30 makes no request', async () => {
    stubSystem(false)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const beacon = vi.fn()
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    const user = userEvent.setup()
    render(<ThemeToggle variant="icon" />)
    await user.click(button())
    await user.click(button())
    expect(fetchMock).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
  })

  it('AC-002-30 the drawer button is a 44 px target at 390 and 1100 px', () => {
    stubSystem(false)
    for (const width of [390, 1100]) {
      vi.stubGlobal('innerWidth', width)
      const view = render(<ThemeToggle variant="drawer" />)
      // jsdom has no layout: the drawer button's classes give it a 44 px (h-11) minimum height and a full-width row.
      expect(button().className, `width=${width}`).toMatch(/\bmin-h-11\b/)
      expect(button().className).toMatch(/\bw-full\b/)
      expect(button()).toHaveTextContent('Dark theme')
      view.unmount()
    }
  })

  it('AC-002-30 has no axe violations', async () => {
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        stubSystem(false)
        if (dark) document.documentElement.setAttribute('data-theme', 'dark')
        else document.documentElement.removeAttribute('data-theme')
        vi.stubGlobal('innerWidth', width)
        const view = render(
          <main>
            <ThemeToggle variant={width < 1280 ? 'drawer' : 'icon'} />
          </main>,
        )
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
  })
})
