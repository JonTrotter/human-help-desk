import { Check } from 'lucide-react'
import { stateSteps, type StepStatus } from '@/lib/tickets-api'

const HIDDEN_STATUS: Record<StepStatus, string> = {
  completed: ', completed',
  current: ', current',
  'not-started': ', not started',
}

const LABEL: Record<StepStatus, string> = {
  completed: 'text-small text-foreground',
  current: 'text-label text-foreground',
  'not-started': 'text-small text-muted-foreground',
}

function Marker({ status }: { status: StepStatus }) {
  if (status === 'completed') {
    return (
      <span data-marker aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Check aria-hidden className="size-4" strokeWidth={3} />
      </span>
    )
  }
  if (status === 'current') {
    return (
      <span data-marker aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-primary">
        <span data-dot className="size-2.5 rounded-full bg-primary" />
      </span>
    )
  }
  return <span data-marker aria-hidden="true" className="size-6 shrink-0 rounded-full border-2 border-muted-foreground" />
}

/**
 * The state stepper on Ticket Detail (SPEC-006, AC-006-109, AC-006-110): the canonical path, drawn from `state` alone.
 * A column below 1024px, a row from it. Status, not a control: nothing in it is focusable.
 */
export function StateStepper({ state }: { state: string }) {
  const steps = stateSteps(state)
  if (!steps) return null
  const currentIndex = steps.findIndex((s) => s.status === 'current')
  return (
    <ol aria-label="Ticket progress" className="mt-6 flex flex-col lg:flex-row">
      {steps.map((step, i) => {
        const last = i === steps.length - 1
        return (
          <li
            key={i}
            data-status={step.status}
            aria-current={step.status === 'current' ? 'step' : undefined}
            className="flex gap-3 lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-2"
          >
            <div className="flex flex-col items-center lg:flex-row">
              <Marker status={step.status} />
              {!last && (
                <span
                  data-connector
                  aria-hidden="true"
                  className={`min-h-4 w-0.5 flex-1 lg:h-0.5 lg:min-h-0 lg:w-auto ${i < currentIndex ? 'bg-primary' : 'bg-border'}`}
                />
              )}
            </div>
            <p className="pb-4 lg:pb-0 lg:pr-3">
              <span className={LABEL[step.status]}>{step.label}</span>
              <span className="sr-only">{HIDDEN_STATUS[step.status]}</span>
            </p>
          </li>
        )
      })}
    </ol>
  )
}
