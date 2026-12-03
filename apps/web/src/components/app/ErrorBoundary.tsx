import { Component, type ReactNode } from 'react'

type Props = {
  /** Rendered in place of `children` after a render error. Fixed content: it never sees the error (AC-002-14). */
  fallback: ReactNode
  /** When this changes, the boundary drops its error and renders `children` again (AC-002-15). */
  resetKey?: unknown
  children: ReactNode
}

type State = { failed: boolean; resetKey: unknown }

/**
 * Catches render errors below it (AC-002-13, AC-002-16). The one class component in the app: React only offers
 * error boundaries as classes. It keeps no copy of the error, so the fallback can't show it. React's default
 * console logging is the only report; nothing goes over the network.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (Object.is(props.resetKey, state.resetKey)) return null
    return { failed: false, resetKey: props.resetKey }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
