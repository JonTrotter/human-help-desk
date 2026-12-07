// SPEC-002 (CHG-075): the page-loading state on the first page of a visit (AC-002-65).
import { act, render, screen } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoadingLine } from '@/components/app/LoadingLine'
import { PageLoading } from '@/components/app/PageLoading'

const FIRST = 'Contacting the human…'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

let handOver: () => void = () => {}

/** The page-loading state, then a page's own waiting state in its place in one commit. */
function Harness() {
  const [arrived, setArrived] = useState(false)
  handOver = () => setArrived(true)
  if (!arrived) return <PageLoading />
  return (
    <div data-testid="page-skeleton">
      <LoadingLine />
    </div>
  )
}

function renderIn(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('PageLoading', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('AC-002-65 a hidden status says the page is loading', () => {
    const { container } = renderIn(<PageLoading />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(/^Loading the page…$/)
    expect(status).toHaveClass('sr-only')
    expect(screen.queryByRole('heading')).toBeNull()
    expect(container.querySelector('[class*="animate-"], [class*="transition"]')).toBeNull()
  })

  it('AC-002-65 the loading line at 1 s', () => {
    renderIn(<PageLoading />)
    advance(999)
    expect(screen.queryByText(FIRST)).toBeNull()
    advance(1)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
  })

  it("AC-002-65 the hand-over to the page's own wait keeps the clock", () => {
    renderIn(<Harness />)
    advance(1500)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    act(() => handOver())
    expect(screen.getByTestId('page-skeleton')).toBeInTheDocument()
    expect(screen.queryByTestId('page-loading')).toBeNull()
    // Still showing: the page's own line carries on the page-loading state's clock (AC-002-40).
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    advance(3499)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    advance(1)
    expect(screen.getByText('Waiting for the human to finish their thought…')).toBeInTheDocument()
  })
})

describe('PageLoading axe', () => {
  it.each(['light', 'dark'])('AC-002-65 no axe violations in either theme (%s)', async (theme) => {
    document.documentElement.dataset.theme = theme
    vi.useFakeTimers()
    const { container } = renderIn(
      <main>
        <PageLoading />
      </main>,
    )
    advance(1000)
    vi.useRealTimers()
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })
})
