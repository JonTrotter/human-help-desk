import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { type AssignAction, assigneeText } from '@/lib/tickets-api'
import { AssignmentControl } from './AssignmentControl'

function setup(targets: AssignAction[] = ['take'], from: number | null = null) {
  const heading = createRef<HTMLHeadingElement>()
  const onChanged = vi.fn(() => Promise.resolve())
  const onReload = vi.fn()
  const utils = render(
    <MemoryRouter initialEntries={['/tickets/INC0000001']}>
      <h2 ref={heading} tabIndex={-1}>
        Details
      </h2>
      <AssignmentControl number="INC0000001" targets={targets} from={from} onChanged={onChanged} onReload={onReload} fallbackFocus={heading} />
    </MemoryRouter>,
  )
  return { ...utils, onChanged, onReload, heading }
}

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const CHANGE = { id: 3, action: 'take', actorName: 'Andy', at: '2026-12-06T10:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

describe('AssignmentControl (CHG-056)', () => {
  it('AC-006-137 the row reads You, a name, An Agent or Unassigned', () => {
    expect(assigneeText({ assignee: 'you', assigneeName: 'Andy Agent' })).toBe('You')
    expect(assigneeText({ assignee: 'agent', assigneeName: 'Andy Agent' })).toBe('Andy Agent')
    expect(assigneeText({ assignee: 'agent', assigneeName: null })).toBe('An Agent')
    expect(assigneeText({ assignee: null, assigneeName: null })).toBe('Unassigned')
    expect(assigneeText({})).toBe('Unassigned')
  })

  it('AC-006-137 take and release send from and reload once', async () => {
    const user = userEvent.setup()
    const fetchMock = respond(200, { assignee: 'you', assignmentChange: CHANGE })
    const { onChanged, unmount } = setup(['take'], 7)
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    const [url, init] = (fetchMock.mock.calls as unknown as [string, RequestInit][])[0]
    expect([url, init.body]).toEqual(['/api/tickets/INC0000001/assignee', '{"action":"take","from":7}'])
    unmount()
    const second = respond(200, { assignee: null, assignmentChange: { ...CHANGE, action: 'release' } })
    setup(['release'], 8)
    await user.click(screen.getByRole('button', { name: 'Unassign' }))
    await waitFor(() => expect(second).toHaveBeenCalledTimes(1))
    expect((second.mock.calls as unknown as [string, RequestInit][])[0][1].body).toBe('{"action":"release","from":8}')
  })

  it('AC-006-137 shows Assigning… while sending', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    setup(['take'])
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    expect(screen.getByRole('button', { name: 'Assigning…' })).toBeDisabled()
  })

  it('AC-006-137 announces and moves focus', async () => {
    const user = userEvent.setup()
    respond(200, { assignee: 'you', assignmentChange: CHANGE })
    setup(['take'])
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    await waitFor(() => expect(screen.getByTestId('assignment-announcement')).toHaveTextContent('Assigned to you.'))
    expect(screen.getByTestId('assignment-announcement')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByRole('button', { name: 'Assign to Me' })).toHaveFocus()
  })

  it('AC-006-137 focus goes to the Details heading when no button is left', async () => {
    const user = userEvent.setup()
    respond(200, { assignee: null, assignmentChange: { ...CHANGE, action: 'release' } })
    const { rerender, onChanged, onReload, heading } = setup(['release'], 3)
    onChanged.mockImplementation(async () => {
      rerender(
        <MemoryRouter initialEntries={['/tickets/INC0000001']}>
          <h2 ref={heading} tabIndex={-1}>
            Details
          </h2>
          <AssignmentControl number="INC0000001" targets={[]} from={4} onChanged={onChanged} onReload={onReload} fallbackFocus={heading} />
        </MemoryRouter>,
      )
    })
    await user.click(screen.getByRole('button', { name: 'Unassign' }))
    await waitFor(() => expect(screen.getByTestId('assignment-announcement')).toHaveTextContent('Unassigned.'))
    expect(screen.getByRole('heading', { name: 'Details' })).toHaveFocus()
  })

  it('AC-006-137 409 shows the message and Reload', async () => {
    const user = userEvent.setup()
    const message = "This ticket's assignee changed while you were looking. Reload to see it."
    respond(409, { error: message })
    const { onReload, onChanged } = setup(['take'])
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('AC-006-137 429, 401 and network errors', async () => {
    const user = userEvent.setup()
    const limit = "You've changed 30 ticket assignees in the last hour. Try again later."
    respond(429, { error: limit })
    const first = setup(['take'])
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(limit)
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull()
    first.unmount()
    respond(401, { error: 'x' })
    const second = setup(['take'])
    await user.click(screen.getByRole('button', { name: 'Assign to Me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You're signed out. Sign in to change the assignee.")
    expect(screen.getByRole('link', { name: 'Sign in to continue' }).getAttribute('href')).toContain(encodeURIComponent('/tickets/INC0000001'))
    second.unmount()
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
    setup(['release'], 1)
    await user.click(screen.getByRole('button', { name: 'Unassign' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't change the assignee. Check your connection and try again.")
  })

  it('AC-006-137 no button without targets', () => {
    setup([])
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('AC-006-137 has no axe violations', async () => {
    const user = userEvent.setup()
    for (const width of [375, 1280]) {
      window.innerWidth = width
      for (const targets of [['take'], ['release']] as AssignAction[][]) {
        respond(409, { error: "This ticket's assignee changed while you were looking. Reload to see it." })
        const { container, unmount } = setup(targets, 1)
        for (const dark of [false, true]) {
          document.documentElement.classList.toggle('dark', dark)
          expect((await axe(container)).violations).toEqual([])
        }
        await user.click(screen.getByRole('button', { name: targets[0] === 'take' ? 'Assign to Me' : 'Unassign' }))
        await screen.findByRole('alert')
        for (const dark of [false, true]) {
          document.documentElement.classList.toggle('dark', dark)
          expect((await axe(container)).violations).toEqual([])
        }
        unmount()
      }
    }
  })
})
