import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModerationPage } from './ModerationPage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const item = {
  appealId: '9', kind: 'ticket', id: 'INC0000123', ticketNumber: 'INC0000123', authorName: 'Ada', appealedAt: '2026-12-02T09:00:00Z',
  reason: 'Satire.', content: { type: 'incident', summary: 'Human shouts', description: 'Body.', affectedHuman: 'Dave' },
  verdict: null, reasons: [], isOwn: false, isOwnDecision: false,
  original: { by: 'classifier', decision: 'reject', moderatorName: null, note: null, decidedAt: null },
}

function setup(roles: string[], appeals: () => Response, decide: () => Response = () => json(200, {})) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    calls.push(input)
    if (input.startsWith('/api/me')) return json(200, { name: 'Bot', email: 'b@hhd.local', roles })
    if (input.startsWith('/api/moderation/appeals?')) return appeals()
    if (input.includes('/decision')) return decide()
    return json(200, { items: [], total: 0, page: 1, pageSize: 20 })
  })
  return calls
}
const renderAt = (url: string) => render(<MemoryRouter initialEntries={[url]}><ModerationPage /></MemoryRouter>)

describe('ModerationPage Appeals view', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-009-51: view links with aria-current, the caption and the count', async () => {
    setup(['moderator'], () => json(200, { items: [item], total: 1, page: 1, pageSize: 20 }))
    renderAt('/moderation?view=appeals')
    expect(await screen.findByRole('heading', { level: 1, name: 'Appeals' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Moderation views' })
    expect(within(nav).getByRole('link', { name: 'Appeals' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Held' })).not.toHaveAttribute('aria-current')
    expect(await screen.findByText('1 appeal waiting')).toBeInTheDocument()
  })

  it('AC-009-51: an admin without moderator gets Appeals, no Held link, and never requests the held queue', async () => {
    const calls = setup(['admin'], () => json(200, { items: [], total: 0, page: 1, pageSize: 20 }))
    renderAt('/moderation')
    expect(await screen.findByText('No appeals to review.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Held' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.startsWith('/api/moderation/queue'))).toBe(false)
  })

  it('AC-009-51: error with Retry, and the permission text', async () => {
    setup(['moderator'], () => json(500, {}))
    renderAt('/moderation?view=appeals')
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
    vi.unstubAllGlobals()
    setup(['user'], () => json(403, {}))
    renderAt('/moderation?view=appeals')
    expect(await screen.findByText('Moderation needs the Moderator or Admin role.')).toBeInTheDocument()
  })

  it('AC-009-53: overturning announces and removes the card; 409 says already decided', async () => {
    setup(['moderator'], () => json(200, { items: [item], total: 1, page: 1, pageSize: 20 }))
    renderAt('/moderation?view=appeals')
    await userEvent.click(await screen.findByRole('button', { name: 'Overturn and Publish' }))
    expect(await screen.findByText('INC0000123 published on appeal.')).toBeInTheDocument()
    expect(screen.queryByTestId('appeal-item')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
    setup(['moderator'], () => json(200, { items: [item], total: 1, page: 1, pageSize: 20 }), () => json(409, {}))
    renderAt('/moderation?view=appeals')
    const buttons = await screen.findAllByRole('button', { name: 'Uphold Decision' })
    await userEvent.click(buttons[buttons.length - 1])
    expect(await screen.findByText('This appeal was already decided.')).toBeInTheDocument()
  })

  it('AC-009-53: 403 shows the API message in the card alert', async () => {
    const msg = 'You made this decision. Another moderator or an admin needs to review the appeal.'
    setup(['moderator'], () => json(200, { items: [item], total: 1, page: 1, pageSize: 20 }), () => json(403, { error: msg }))
    renderAt('/moderation?view=appeals')
    await userEvent.click(await screen.findByRole('button', { name: 'Uphold Decision' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
  })

  it('AC-009-80 deciding announces restored or kept', async () => {
    const edit = {
      ...item,
      appealOn: 'edit',
      content: { type: 'incident', summary: 'Human shouts', description: 'Call me on [removed]', affectedHuman: 'Dave' },
      original: {
        by: 'moderator', decision: 'edit_approve', moderatorName: 'Mod', note: null, decidedAt: null,
        edit: { reason: 'personal_data', original: { summary: 'Human shouts', description: 'Call me on 555-0100' } },
      },
    }
    const reply = {
      ...edit, appealId: '10', kind: 'reply', id: '7', content: { body: 'You are [removed]', ticketSummary: 'Printer' },
      original: { ...edit.original, edit: { reason: 'content_policy', original: { body: 'You are awful' } } },
    }
    setup(['moderator'], () => json(200, { items: [edit], total: 1, page: 1, pageSize: 20 }))
    renderAt('/moderation?view=appeals')
    await userEvent.click(await screen.findByRole('button', { name: 'Restore Original' }))
    expect(await screen.findByText('INC0000123 restored on appeal.')).toBeInTheDocument()
    vi.unstubAllGlobals()
    setup(['moderator'], () => json(200, { items: [reply], total: 1, page: 1, pageSize: 20 }))
    const { container } = renderAt('/moderation?view=appeals')
    await userEvent.click(await within(container).findByRole('button', { name: 'Keep Edit' }))
    expect(await within(container).findByText('Edit on reply on INC0000123 kept.')).toBeInTheDocument()
  })
})
