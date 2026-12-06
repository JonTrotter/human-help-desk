import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppealForm } from './AppealForm'
import { ModerationNote } from '../TicketPage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const renderForm = (status: Parameters<typeof AppealForm>[0]['appeal']['status'], kind: 'ticket' | 'reply' = 'ticket') =>
  render(
    <MemoryRouter>
      <AppealForm kind={kind} id={kind === 'ticket' ? 'INC0000123' : '7'} appeal={{ status, decidedAt: null }} />
    </MemoryRouter>,
  )

describe('AppealForm', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-009-49: each status shows its control or line, with ticket and reply wording', () => {
    const { unmount } = renderForm('available')
    expect(screen.getByRole('button', { name: 'Appeal This Decision' })).toHaveAttribute('aria-expanded', 'false')
    unmount()
    renderForm('available', 'reply').unmount()
    renderForm('available', 'reply')
    expect(screen.getByRole('button', { name: 'Appeal' })).toBeInTheDocument()
  })

  it.each([
    ['not_appealable', "This decision can't be appealed."],
    ['open', 'Appeal sent. A different moderator will review it.'],
    ['upheld', 'Appeal reviewed. The decision stands.'],
  ] as const)('AC-009-49: %s shows its line', (status, text) => {
    renderForm(status)
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each(['closed', 'overturned'] as const)('AC-009-49: %s shows nothing', (status) => {
    renderForm(status)
    expect(screen.queryByTestId('appeal-line')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('AC-009-80 edit appeal button, label and lines', async () => {
    const edit = (status: Parameters<typeof AppealForm>[0]['appeal']['status'], kind: 'ticket' | 'reply' = 'ticket') =>
      render(
        <MemoryRouter>
          <AppealForm kind={kind} id={kind === 'ticket' ? 'INC0000123' : '7'} appeal={{ status, on: 'edit', decidedAt: null }} />
        </MemoryRouter>,
      )
    let r = edit('available')
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Edit' }))
    expect(screen.getByLabelText('Why should a moderator restore your original text?')).toHaveFocus()
    expect(screen.getByText('Up to 280 characters. Only moderators and admins see this.')).toBeInTheDocument()
    r.unmount()
    r = edit('available', 'reply')
    expect(screen.getByRole('button', { name: 'Appeal' })).toBeInTheDocument()
    r.unmount()
    r = edit('open')
    expect(
      screen.getByText("Appeal sent. A different moderator will review the edit. Your original text won't be deleted while the appeal is open."),
    ).toBeInTheDocument()
    r.unmount()
    r = edit('upheld')
    expect(
      screen.getByText('Appeal reviewed. The edit stands. Your original text will be deleted 30 days after the appeal was decided.'),
    ).toBeInTheDocument()
    r.unmount()
    for (const status of ['overturned', 'closed'] as const) {
      r = edit(status)
      expect(screen.queryByTestId('appeal-line')).not.toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
      r.unmount()
    }
  })

  it('AC-009-80 sending an edit appeal shows the edit open line', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(201, { status: 'open' })))
    render(
      <MemoryRouter>
        <AppealForm kind="ticket" id="INC0000123" appeal={{ status: 'available', on: 'edit', decidedAt: null }} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Edit' }))
    await userEvent.type(screen.getByLabelText('Why should a moderator restore your original text?'), 'It was my work number.')
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    expect(await screen.findByText(/A different moderator will review the edit\./)).toBeInTheDocument()
  })

  it('AC-009-49: the form sits inside the Not approved note', () => {
    render(
      <MemoryRouter>
        <ModerationNote moderation="rejected" appeal={<AppealForm kind="ticket" id="INC0000123" appeal={{ status: 'available', decidedAt: null }} />} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('note')).toContainElement(screen.getByRole('button', { name: 'Appeal This Decision' }))
  })

  it('AC-009-50: an empty reason shows the inline error and focuses the field; axe passes', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { container } = renderForm('available')
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Decision' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    const field = screen.getByLabelText('Why should a moderator look again?')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveFocus()
    expect(screen.getByText('Tell the moderators why, in 280 characters or fewer.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    for (const theme of ['light', 'dark']) {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      expect(await axe(container)).toHaveNoViolations()
    }
    document.documentElement.classList.remove('dark')
  })

  it('AC-009-50: sending disables the buttons, then 201 announces and moves focus to the open line', async () => {
    let resolve: (r: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (resolve = r))))
    renderForm('available')
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Decision' }))
    await userEvent.type(screen.getByLabelText('Why should a moderator look again?'), 'It is satire.')
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    resolve(json(201, { kind: 'ticket', id: 'INC0000123', appeal: { status: 'open', createdAt: 'x' } }))
    expect(await screen.findByText('Appeal sent.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/A different moderator will review it/)).toHaveFocus())
  })

  it.each([
    ['closed', 'Appeals close when the text is deleted, 30 days after the decision.'],
    ['not_appealable', "This decision can't be appealed."],
  ])('AC-009-50: 409 %s shows the API message', async (code, error) => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { code, error })))
    renderForm('available')
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Decision' }))
    await userEvent.type(screen.getByLabelText('Why should a moderator look again?'), 'Why')
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    expect(await screen.findByText(error)).toBeInTheDocument()
  })

  it('AC-009-50: 401 keeps the reason and offers sign-in; other failures keep it with an alert', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})))
    renderForm('available')
    await userEvent.click(screen.getByRole('button', { name: 'Appeal This Decision' }))
    const field = screen.getByLabelText('Why should a moderator look again?')
    await userEvent.type(field, 'Why')
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You're signed out. Sign in to continue.")
    expect(field).toHaveValue('Why')
    vi.stubGlobal('fetch', vi.fn(async () => json(500, {})))
    await userEvent.click(screen.getByRole('button', { name: 'Send Appeal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't send the appeal.")
    expect(field).toHaveValue('Why')
  })

  it('AC-009-50: Cancel closes and clears the form and returns focus to the opener', async () => {
    renderForm('available')
    const opener = screen.getByRole('button', { name: 'Appeal This Decision' })
    await userEvent.click(opener)
    await userEvent.type(screen.getByLabelText('Why should a moderator look again?'), 'Why')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Why should a moderator look again?')).not.toBeInTheDocument()
    await waitFor(() => expect(opener).toHaveFocus())
  })
})
