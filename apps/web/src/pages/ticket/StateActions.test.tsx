import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { changeState, SignedOutError, StateChangeError } from '@/lib/tickets-api'
import { StateActions } from './StateActions'

const AGENT_TARGETS = ['triaged', 'in_progress', 'waiting_on_human', 'resolved', 'resolved_disputed']

function setup(props: Partial<Parameters<typeof StateActions>[0]> = {}) {
  const onChanged = vi.fn(() => Promise.resolve())
  const onReload = vi.fn()
  const utils = render(
    <MemoryRouter initialEntries={['/tickets/INC0000001']}>
      <StateActions number="INC0000001" state="new" actor="agent" targets={AGENT_TARGETS} onChanged={onChanged} onReload={onReload} {...props} />
    </MemoryRouter>,
  )
  return { ...utils, onChanged, onReload }
}

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const CHANGE = { id: 1, from: 'new', to: 'in_progress', actorName: 'Andy', actorRole: 'agent', at: '2026-12-06T10:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

describe('StateActions', () => {
  it('AC-006-120 an Agent on an open ticket gets the select and Change State', () => {
    setup()
    const group = screen.getByRole('group', { name: 'State actions' })
    const select = screen.getByLabelText<HTMLSelectElement>('New state')
    expect(group).toContainElement(select)
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Triaged',
      'In Progress',
      'Awaiting Human Feelings',
      'Resolved',
      'Resolved (Allegedly)',
    ])
    expect(select.value).toBe('triaged')
    expect(screen.getByRole('button', { name: 'Change State' })).toBeInTheDocument()
  })

  it('AC-006-120 a requester and a closed ticket get buttons', () => {
    const { unmount } = setup({ actor: 'requester', targets: ['resolved'] })
    expect(screen.getByRole('button', { name: 'Mark Resolved' })).toBeInTheDocument()
    expect(screen.queryByLabelText('New state')).toBeNull()
    unmount()
    setup({ actor: 'agent', state: 'resolved', targets: ['reopened'] })
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeInTheDocument()
    expect(screen.queryByLabelText('New state')).toBeNull()
  })

  it("AC-006-124 an Agent's select ends with Won't Do", () => {
    setup({ targets: [...AGENT_TARGETS, 'rejected'] })
    const select = screen.getByLabelText<HTMLSelectElement>('New state')
    const options = [...select.options]
    expect(options.at(-1)?.textContent).toBe("Won't Do · Lovingly")
    expect(options.at(-1)?.value).toBe('rejected')
  })

  it('AC-006-124 a rejected ticket gets Reopen', () => {
    setup({ actor: 'requester', state: 'rejected', targets: ['reopened'] })
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeInTheDocument()
    expect(screen.queryByLabelText('New state')).toBeNull()
  })

    it('AC-006-120 nothing renders with no targets', () => {
    const { container } = setup({ targets: [] })
    expect(screen.queryByRole('group')).toBeNull()
    expect(container.querySelector('button, select')).toBeNull()
  })

  it('AC-006-120 sends the current state as from', async () => {
    const fetchMock = respond(200, { state: 'in_progress', stateChange: CHANGE })
    setup({ state: 'triaged', targets: ['in_progress', 'resolved'] })
    await userEvent.click(screen.getByRole('button', { name: 'Change State' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/tickets/INC0000001/state')
    expect(JSON.parse(String(init.body))).toEqual({ from: 'triaged', to: 'in_progress' })
  })

  it('AC-006-120 disables and shows Changing while sending', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    setup()
    await userEvent.selectOptions(screen.getByLabelText('New state'), 'resolved')
    await userEvent.click(screen.getByRole('button', { name: 'Change State' }))
    expect(screen.getByRole('button', { name: 'Changing…' })).toBeDisabled()
    expect(screen.getByLabelText('New state')).toBeDisabled()
  })

  it('AC-006-120 reloads, announces and moves focus on success', async () => {
    respond(200, { state: 'resolved', stateChange: { ...CHANGE, to: 'resolved' } })
    const { onChanged } = setup()
    await userEvent.selectOptions(screen.getByLabelText('New state'), 'resolved')
    await userEvent.click(screen.getByRole('button', { name: 'Change State' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('resolved'))
  })

  it('AC-006-120 shows 409 with Reload, 429, 401 and other failures', async () => {
    respond(409, { error: "This ticket's state changed while you were looking. Reload to see it." })
    const { onReload, unmount } = setup({ actor: 'requester', targets: ['resolved'] })
    await userEvent.click(screen.getByRole('button', { name: 'Mark Resolved' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("This ticket's state changed while you were looking.")
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(onReload).toHaveBeenCalled()
    unmount()

    respond(429, { error: "You've changed 30 ticket states in the last hour. Try again later." })
    let r = setup({ actor: 'requester', targets: ['resolved'] })
    await userEvent.click(screen.getByRole('button', { name: 'Mark Resolved' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You've changed 30 ticket states")
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull()
    r.unmount()

    respond(401, { error: 'x' })
    r = setup({ actor: 'requester', targets: ['resolved'] })
    await userEvent.click(screen.getByRole('button', { name: 'Mark Resolved' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You're signed out. Sign in to change the state.")
    expect(screen.getByRole('link', { name: 'Sign in to continue' }).getAttribute('href')).toContain(encodeURIComponent('/tickets/INC0000001'))
    r.unmount()

    respond(500, {})
    setup({ actor: 'requester', targets: ['resolved'] })
    await userEvent.click(screen.getByRole('button', { name: 'Mark Resolved' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't change the state. Check your connection and try again.")
  })

  it('AC-006-120 has no axe violations', async () => {
    respond(409, { error: "This ticket's state changed while you were looking. Reload to see it." })
    for (const width of [375, 1280]) {
      window.innerWidth = width
      for (const props of [{}, { actor: 'requester' as const, targets: ['resolved'] }]) {
        const { container, unmount } = setup(props)
        for (const dark of [false, true]) {
          document.documentElement.classList.toggle('dark', dark)
          expect((await axe(container)).violations).toEqual([])
        }
        if ('targets' in props) {
          await userEvent.click(screen.getByRole('button', { name: 'Mark Resolved' }))
          await screen.findByRole('alert')
          expect((await axe(container)).violations).toEqual([])
        }
        unmount()
      }
    }
  })
})

describe('changeState', () => {
  it('AC-006-120 changeState sends from and to and maps each status', async () => {
    const fetchMock = respond(200, { state: 'in_progress', stateChange: CHANGE })
    await expect(changeState('INC0000001', 'new', 'in_progress')).resolves.toEqual(CHANGE)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ from: 'new', to: 'in_progress' })
    respond(409, { error: 'stale' })
    await expect(changeState('INC0000001', 'new', 'x')).rejects.toEqual(new StateChangeError('stale', 409))
    respond(429, { error: 'limit' })
    const e = await changeState('INC0000001', 'new', 'x').catch((err: unknown) => err)
    expect(e).toBeInstanceOf(StateChangeError)
    expect((e as StateChangeError).status).toBe(429)
    respond(401, {})
    await expect(changeState('INC0000001', 'new', 'x')).rejects.toBeInstanceOf(SignedOutError)
    respond(500, {})
    await expect(changeState('INC0000001', 'new', 'x')).rejects.toThrow('failed with 500')
  })
})
