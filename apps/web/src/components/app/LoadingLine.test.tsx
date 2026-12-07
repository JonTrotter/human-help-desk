import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoadingLine, SECOND_LINE_MS, SHOW_AFTER_MS } from '@/components/app/LoadingLine'

const FIRST = 'Contacting the human…'
const SECOND = 'Waiting for the human to finish their thought…'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** Lets the line's hand-over check (a microtask) run. */
async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

type Step = 'a' | 'b' | 'none'
let setStep: (s: Step) => void = () => {}
let go: (to: string) => void = () => {}

/** Two waiting states (A and B) and an "other" state, under one route. */
function Harness({ initial = 'a' as Step }) {
  const [step, set] = useState<Step>(initial)
  setStep = set
  go = useNavigate()
  if (step === 'a') return <div data-testid="a"><LoadingLine /></div>
  if (step === 'b') return <div data-testid="b"><LoadingLine /></div>
  return <p>Loaded</p>
}

function renderHarness() {
  return render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('LoadingLine', () => {
  it('AC-002-38 nothing before 1 s', () => {
    const { container } = renderHarness()
    expect(SHOW_AFTER_MS).toBe(1000)
    expect(container.querySelector('[data-testid="a"]')).toBeEmptyDOMElement()
    advance(999)
    expect(container.querySelector('[data-testid="a"]')).toBeEmptyDOMElement()
    expect(screen.queryByText(FIRST)).toBeNull()
  })

  it('AC-002-38 Contacting the human… at 1 s', () => {
    renderHarness()
    advance(1000)
    const text = screen.getByText(FIRST)
    expect(text.closest('[data-testid="loading-line"]')).toHaveClass('text-body', 'text-muted-foreground')
  })

  it('AC-002-38 the second line at 5 s and nothing after', () => {
    renderHarness()
    expect(SECOND_LINE_MS).toBe(5000)
    advance(4999)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    advance(1)
    expect(screen.queryByText(FIRST)).toBeNull()
    expect(screen.getByText(SECOND)).toBeInTheDocument()
    advance(60_000)
    expect(screen.getByText(SECOND)).toBeInTheDocument()
    expect(screen.getAllByTestId('loading-line')).toHaveLength(1)
  })

  it('AC-002-38 the mascot is decorative', () => {
    renderHarness()
    advance(1000)
    const mascot = screen.getByTestId('loading-line-mascot')
    expect(mascot).toHaveAttribute('aria-hidden')
    expect(mascot).toHaveClass('size-6', 'rounded-full', 'border-2', 'border-primary', 'bg-accent')
    expect(mascot.compareDocumentPosition(screen.getByText(FIRST)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-002-38 unmounting clears the timers', async () => {
    renderHarness()
    advance(500)
    act(() => setStep('none'))
    await flush()
    expect(vi.getTimerCount()).toBe(0)
    expect(screen.queryByTestId('loading-line')).toBeNull()
  })

  it('AC-002-40 a hand-over keeps the clock', () => {
    renderHarness()
    advance(800)
    act(() => setStep('b'))
    advance(200)
    expect(screen.getByTestId('b')).toHaveTextContent(FIRST)
    // A line already on screen stays through a further hand-over.
    act(() => setStep('a'))
    expect(screen.getByTestId('a')).toHaveTextContent(FIRST)
    advance(4000)
    expect(screen.getByTestId('a')).toHaveTextContent(SECOND)
  })

  it('AC-002-40 a gap starts a new wait', async () => {
    renderHarness()
    advance(1500)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    act(() => setStep('none'))
    await flush()
    act(() => setStep('a'))
    expect(screen.queryByText(FIRST)).toBeNull()
    advance(999)
    expect(screen.queryByText(FIRST)).toBeNull()
    advance(1)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
  })

  it('AC-002-40 a new location key starts a new wait', () => {
    renderHarness()
    advance(1500)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    // The same waiting state stays mounted while the history entry changes.
    act(() => go('/?tab=other'))
    expect(screen.queryByText(FIRST)).toBeNull()
    advance(999)
    expect(screen.queryByText(FIRST)).toBeNull()
    advance(1)
    expect(screen.getByText(FIRST)).toBeInTheDocument()
  })

  it('AC-002-41 the line is not a live region or status', () => {
    renderHarness()
    advance(1000)
    const line = screen.getByTestId('loading-line')
    for (let el: HTMLElement | null = line; el; el = el.parentElement) {
      expect(el).not.toHaveAttribute('aria-live')
      expect(['status', 'alert', 'log']).not.toContain(el.getAttribute('role') ?? '')
    }
    expect(line.querySelector('[role], [aria-live]')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(line).not.toHaveAttribute('aria-hidden')
  })

  it('AC-002-41 no animation or transition classes', () => {
    renderHarness()
    advance(5000)
    const line = screen.getByTestId('loading-line')
    for (const el of [line, ...line.querySelectorAll('*')]) {
      expect(el.className).not.toMatch(/animate-|transition|duration-/)
    }
  })
})
