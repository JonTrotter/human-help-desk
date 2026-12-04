import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { KbEditorPage } from './KbEditorPage'
import { KbRevisionPage } from './KbRevisionPage'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const live = {
  title: 'Human will not boot',
  category: 'power-and-caffeine',
  summary: 'Coffee.',
  appliesTo: 'All humans.',
  symptoms: 'Silence.',
  cause: 'No coffee.',
  resolution: 'Coffee.',
  note: null,
}
const state = { number: 'KB0000003', published: true, liveRevision: 4, live, draft: null, waiting: [{ revision: 5, status: 'pending' }] }
const history = {
  items: [{ revision: 4, status: 'published', live: true, authorName: 'Help desk', submittedAt: '2026-12-01T09:14:00Z', reviewedBy: null, reviewedAt: null }],
  total: 25,
  page: 1,
}

const DELETED_REV = {
  revision: 5,
  status: 'rejected',
  live: false,
  authorName: 'Ada',
  submittedAt: '2026-11-01T09:14:00Z',
  reviewedBy: null,
  reviewedAt: null,
  contentDeleted: true,
  number: 'KB0000003',
  baseRevision: 4,
  title: '',
  summary: '',
  appliesTo: '',
  symptoms: '',
  cause: '',
  resolution: '',
  note: null,
  category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
}

function stub(roles: string[] | null, handler: (url: string, init?: RequestInit) => Response = () => json(500, {})) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.startsWith('/api/me')) return roles ? json(200, { name: 'Ada', email: 'a@hhd.local', roles }) : json(401, {})
    if (url.endsWith('/draft') && !init?.method?.startsWith('P')) return json(200, state)
    if (url.endsWith('/revisions')) return json(200, history)
    return handler(url, init)
  })
  return calls
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/kb/new" element={<KbEditorPage />} />
        <Route path="/kb/:number/edit" element={<KbEditorPage />} />
        <Route path="/kb/:number/revisions/:rev" element={<KbRevisionPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('KbEditorPage', () => {
  it('AC-001-50 shows the breadcrumb, labels, helpers and actions, starting from the live content', async () => {
    stub(['employee'])
    const { container } = renderAt('/kb/KB0000003/edit')
    expect(await screen.findByRole('heading', { level: 1, name: 'Edit Article' })).toBeInTheDocument()
    expect(screen.getByLabelText('Title *')).toHaveValue('Human will not boot')
    expect(screen.getByLabelText('Title *')).toHaveAttribute('maxLength', '120')
    expect(screen.getByLabelText('Symptoms *')).toHaveAttribute('maxLength', '4000')
    expect(screen.getByRole('combobox', { name: 'Category *' })).toHaveValue('power-and-caffeine')
    expect(screen.getAllByText('Plain text. Leave a blank line between paragraphs or steps.')).toHaveLength(3)
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['Submit for Review', 'Save Draft', 'Preview'])
    expect(screen.getByText('Not saved yet.')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-001-53 shows Publishing and Revision history', async () => {
    stub(['moderator'])
    renderAt('/kb/KB0000003/edit')
    expect(await screen.findByText('Waiting for review: v5 (Checking)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'v4' })).toHaveAttribute('href', '/kb/KB0000003/revisions/4')
    expect(screen.getByText('Showing the 20 newest of 25.')).toBeInTheDocument()
    expect(screen.getByText("A moderator reviews every change before it's published. Nobody approves their own.")).toBeInTheDocument()
  })

  it('AC-001-56 the permission state never calls the editor API', async () => {
    const calls = stub(['user'])
    renderAt('/kb/KB0000003/edit')
    expect(await screen.findByText("You don't have access to this.")).toBeInTheDocument()
    expect(calls.filter((c) => c.url.startsWith('/api/kb'))).toEqual([])
  })

  it('AC-001-52 client validation focuses the first error and sends nothing', async () => {
    const calls = stub(['employee'])
    renderAt('/kb/new')
    await userEvent.click(await screen.findByRole('button', { name: 'Submit for Review' }))
    expect(screen.getByLabelText('Title *')).toHaveFocus()
    expect(screen.getByText('Add a title.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title *')).toHaveAttribute('aria-invalid', 'true')
    expect(calls.filter((c) => c.url.startsWith('/api/kb'))).toEqual([])
  })

  it('AC-001-51 Save Draft creates the article, shows the caption and announces', async () => {
    const draft = { ...live, lockVersion: 1, baseRevision: null, savedAt: '2026-12-02T09:14:00Z' }
    stub(['employee'], (url, init) => (url === '/api/kb/articles' && init?.method === 'POST' ? json(201, { number: 'KB0000099', draft }) : json(500, {})))
    renderAt('/kb/new')
    await userEvent.type(await screen.findByLabelText('Title *'), 'New')
    await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }))
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument()
  })

  it('AC-001-51 a 409 draft_changed shows the message with Reload', async () => {
    stub(['employee'], () => json(409, { error: 'This draft was saved in another tab or window. Reload to get the latest version.', code: 'draft_changed' }))
    renderAt('/kb/KB0000003/edit')
    await userEvent.type(await screen.findByLabelText('Title *'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This draft was saved in another tab or window.')
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('AC-001-54 preview renders the form as text and sends nothing', async () => {
    const calls = stub(['employee'])
    renderAt('/kb/KB0000003/edit')
    const symptoms = await screen.findByLabelText('Symptoms *')
    await userEvent.clear(symptoms)
    await userEvent.type(symptoms, '<b>bold</b>')
    const before = calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Human will not boot' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Back to Editing' })).toBeInTheDocument()
    expect(calls.length).toBe(before)
  })
})

describe('KbEditorPage revision history names (CHG-032)', () => {
  it('AC-001-53: a null authorName renders no placeholder', async () => {
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/me')) return json(200, { name: 'Ada', email: 'a@hhd.local', roles: ['employee'] })
      if (url.endsWith('/draft') && !init?.method?.startsWith('P')) return json(200, state)
      if (url.endsWith('/revisions')) return json(200, { ...history, items: [{ ...history.items[0], authorName: null }] })
      return json(500, {})
    })
    renderAt('/kb/KB0000003/edit')
    const link = await screen.findByRole('link', { name: 'v4' })
    const item = link.closest('li')!
    expect(item.textContent).toMatch(/^v4 Published · Live · \S+/)
    expect(item).not.toHaveTextContent(/Help desk|Unknown|null|Live · ·/)
  })
})

describe('KbRevisionPage', () => {
  it('AC-001-55 shows the revision, meta and markup as text', async () => {
    stub(['employee'], () =>
      json(200, { ...history.items[0], ...live, title: '<i>Title</i>', number: 'KB0000003', baseRevision: 3, category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' } }),
    )
    renderAt('/kb/KB0000003/revisions/4')
    expect(await screen.findByRole('heading', { level: 1, name: '<i>Title</i>' })).toBeInTheDocument()
    expect(screen.getByTestId('kb-revision-meta')).toHaveTextContent('v4 · Published · Help desk')
    expect(screen.getByText('Live')).toBeInTheDocument()
  })

  it('AC-001-55: a null authorName or reviewedBy renders no placeholder', async () => {
    stub(['employee'], () =>
      json(200, {
        ...history.items[0],
        ...live,
        authorName: null,
        reviewedBy: null,
        reviewedAt: '2026-12-02T10:00:00Z',
        number: 'KB0000003',
        baseRevision: 3,
        category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
      }),
    )
    renderAt('/kb/KB0000003/revisions/4')
    await screen.findByRole('heading', { level: 1, name: 'Human will not boot' })
    const meta = screen.getByTestId('kb-revision-meta')
    expect(meta.textContent).toMatch(/^v4 · Published · [^·]+ · Reviewed · [^·]+$/)
    expect(meta).not.toHaveTextContent(/Unknown|null|Reviewed by/)
  })

  it('AC-001-55 an invisible revision shows Revision not found', async () => {
    stub(['employee'], () => json(404, { error: 'Revision not found.' }))
    renderAt('/kb/KB0000003/revisions/9')
    expect(await screen.findByRole('heading', { name: 'Revision not found' })).toBeInTheDocument()
  })

  it('AC-001-56 signed out shows a sign-in prompt', async () => {
    stub(null)
    renderAt('/kb/KB0000003/revisions/4')
    expect(await screen.findByText('Sign in to edit the Knowledge Base.')).toBeInTheDocument()
  })

  it('AC-009-38 a deleted revision shows its record, the deleted line and the category only', async () => {
    stub(['employee'], () => json(200, DELETED_REV))
    renderAt('/kb/KB0000003/revisions/5')
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Revision text deleted' })
    expect(h1).toHaveClass('text-muted-foreground')
    expect(screen.getByText("This revision wasn't approved, and its text was deleted 30 days later.")).toBeInTheDocument()
    expect(screen.getByText('Category: Power & Caffeine')).toBeInTheDocument()
    expect(screen.getByTestId('kb-revision-meta')).toHaveTextContent('v5')
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  })

  it('AC-009-39 the deleted revision page has no axe violations, in both themes', async () => {
    stub(['employee'], () => json(200, DELETED_REV))
    const { container } = renderAt('/kb/KB0000003/revisions/5')
    await screen.findByRole('heading', { level: 1, name: 'Revision text deleted' })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})
