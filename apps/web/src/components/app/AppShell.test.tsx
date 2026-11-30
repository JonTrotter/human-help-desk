import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AppShell } from '@/components/app/AppShell'

function renderShell() {
  return render(
    <MemoryRouter>
      <AppShell active="/">
        <button type="button">Page action</button>
      </AppShell>
    </MemoryRouter>,
  )
}

async function openDrawer() {
  const user = userEvent.setup()
  renderShell()
  const menuButton = screen.getByRole('button', { name: 'Open menu' })
  await user.click(menuButton)
  const drawer = screen.getByRole('dialog', { name: 'Menu' })
  return { user, menuButton, drawer }
}

describe('AppShell nav drawer', () => {
  it('AC-002-5: moves focus into the drawer when it opens', async () => {
    const { drawer } = await openDrawer()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
  })

  it('AC-002-5: closes on Escape and returns focus to the menu button', async () => {
    const { user, menuButton } = await openDrawer()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: closes on a scrim click and returns focus to the menu button', async () => {
    const { user, menuButton } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-scrim'))
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: closes on the close button and returns focus to the menu button', async () => {
    const { user, menuButton, drawer } = await openDrawer()
    await user.click(drawer.querySelector('[data-drawer-close]') as HTMLElement)
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: traps focus inside the drawer with Tab and Shift+Tab', async () => {
    const { user, drawer } = await openDrawer()
    const links = drawer.querySelectorAll('a[href]')
    const last = links[links.length - 1] as HTMLElement
    last.focus()
    await user.tab()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: 'Page action' })).not.toHaveFocus()

    const first = drawer.querySelector('a[href], button') as HTMLElement
    first.focus()
    await user.tab({ shift: true })
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
  })

  it('AC-002-5: still closes on Escape after a click on the panel background', async () => {
    const { user, menuButton } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-panel'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(menuButton).toHaveFocus()
  })

  it('AC-002-5: keeps Tab inside the drawer after a click on the panel background', async () => {
    const { user, drawer } = await openDrawer()
    await user.click(screen.getByTestId('nav-drawer-panel'))
    await user.tab()
    expect(drawer).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: 'Page action' })).not.toHaveFocus()
  })
})
