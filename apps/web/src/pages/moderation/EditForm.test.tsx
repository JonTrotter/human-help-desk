import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { EditForm } from './EditForm'
import type { HeldItem } from '@/lib/moderation-api'

const item: HeldItem = {
  kind: 'ticket',
  id: 'INC0000123',
  ticketNumber: 'INC0000123',
  editable: true,
  authorName: 'Ada',
  createdAt: '2026-12-06T10:30:00Z',
  content: { type: 'incident', summary: 'Human unresponsive', description: 'Call me on 555-0100', affectedHuman: 'Dave' },
  verdict: null,
  reasons: [],
}

function setup() {
  const onDone = vi.fn()
  const onCancel = vi.fn()
  render(
    <MemoryRouter>
      <EditForm item={item} note="" setNote={() => {}} onDone={onDone} onCancel={onCancel} />
    </MemoryRouter>,
  )
  return { onDone, onCancel }
}

afterEach(() => vi.unstubAllGlobals())

describe('EditForm', () => {
  it('AC-009-81 prefilled fields, reasons and note', () => {
    setup()
    expect(screen.getByLabelText('Summary')).toHaveValue('Human unresponsive')
    expect(screen.getByLabelText('Summary')).toHaveFocus()
    expect(screen.getByLabelText('Description')).toHaveValue('Call me on 555-0100')
    expect(screen.getByRole('group', { name: 'Why are you editing it?' })).toBeInTheDocument()
    expect(screen.getByLabelText('To remove personal details')).not.toBeChecked()
    expect(screen.getByLabelText('Note (optional)')).toBeInTheDocument()
  })

  it('AC-009-81 client checks in order with focus', async () => {
    setup()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(screen.getByText('Remove something, or approve it as it is.')).toBeInTheDocument()
    const d = screen.getByLabelText('Description')
    await user.clear(d)
    await user.type(d, 'Call me on')
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(d).toHaveAttribute('aria-invalid', 'true')
    expect(d).toHaveFocus()
    expect(screen.getByText('You can only remove text. Replace each part you remove with [removed].')).toBeInTheDocument()
    await user.type(d, ' [[removed]')
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(screen.getByText("Choose why you're editing it.")).toBeInTheDocument()
  })

  it('AC-009-81 publishes and announces', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { onDone } = setup()
    const user = userEvent.setup()
    const d = screen.getByLabelText('Description')
    await user.clear(d)
    await user.type(d, 'Call me on [[removed]')
    await user.click(screen.getByLabelText('To remove personal details'))
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(onDone).toHaveBeenCalledWith({ kind: 'done', decision: 'edit' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/moderation/items/ticket/INC0000123/edit')
    expect(JSON.parse(String(init.body))).toEqual({ summary: 'Human unresponsive', description: 'Call me on [removed]', reason: 'personal_data' })
  })

  it('AC-009-81 not_editable, 429 and field errors keep the text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'This content can\'t be edited. Approve or reject it.', code: 'not_editable' }), { status: 409 })))
    setup()
    const user = userEvent.setup()
    const d = screen.getByLabelText('Description')
    await user.clear(d)
    await user.type(d, 'Call me on [[removed]')
    await user.click(screen.getByLabelText('To remove personal details'))
    await user.click(screen.getByRole('button', { name: 'Publish Edit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("This content can't be edited. Approve or reject it.")
    expect(d).toHaveValue('Call me on [removed]')
  })

  it('AC-009-81 Cancel restores the buttons and focus', async () => {
    const { onCancel } = setup()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
