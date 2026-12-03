import { Component, type ReactNode } from 'react'

type Props = {
  /** When this changes, the boundary drops its error and renders its children again (AC-002-15). */
  resetKey?: unknown
  /** What to render instead of children that threw. It never sees the error (AC-002-14). */
  fallback: ReactNode
  children: ReactNode
}

type State = { failed: boolean; resetKey: unknown }

/**
 * Catches a render error below it and shows `fallback` instead (AC-002-13, AC-002-16). It's the one class component
 * in the app, because only a class can be an error boundary. It keeps no reference to the error: React's default
 * console logging is the only report, and nothing is sent over the network (AC-002-14).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    // A new key (a new path) clears the error; the same key keeps the fallback, so it can't loop (AC-002-15).
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
